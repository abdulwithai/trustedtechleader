import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ApiError } from './errors.mjs';
import { bookableWindow, computeFreeSlots, isBookableStart } from './slots.mjs';
import { renderOwnerEmail, renderSlack, renderVisitorEmail, oneLine } from './templates.mjs';
import { isValidToken } from './validate.mjs';
import { visitorZone } from './timezones.mjs';
import { errorText } from './logger.mjs';
import { initialReminderFlags } from './flags.mjs';
import { buildIcs } from './ics.mjs';
import { ownerRecipients } from './config.mjs';
import { availabilityFor, callTitle, callType } from './call-types.mjs';

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
const FREEBUSY_PAD_MS = DAY_MS;
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 100;
/** Maximum upcoming, non-cancelled bookings per visitor email. */
export const MAX_UPCOMING_PER_EMAIL = 2;
/** ZOHO_MEETING_LINKS: longest wait for Zoho before a booking goes out with MEETING_LINK instead. */
export const MEETING_LINK_TIMEOUT_MS = 8_000;

/** Manage token: 32 random bytes, base64url (43 chars). The raw token is never stored. */
export function generateManageToken() {
  return randomBytes(32).toString('base64url');
}

/** @param {string} token */
export function hashToken(token) {
  return createHash('sha256').update(String(token), 'utf8').digest('hex');
}

/**
 * Serializes async critical sections (in-process mutex).
 * @returns {<T>(fn: () => Promise<T>) => Promise<T>}
 */
export function createMutex() {
  let tail = Promise.resolve();
  return function runExclusive(fn) {
    const previous = tail;
    let release = () => {};
    tail = new Promise((resolve) => {
      release = resolve;
    });
    return previous.then(async () => {
      try {
        return await fn();
      } finally {
        release();
      }
    });
  };
}

/** Error name and short code only, for logs. The message is left out because it may contain visitor data. @param {unknown} reason */
function hookErrorSummary(reason) {
  const name = reason instanceof Error ? reason.name : 'non-Error rejection';
  const code = typeof reason?.code === 'string' && /^[\w.-]{1,60}$/.test(reason.code) ? ` ${reason.code}` : '';
  return `${name}${code}`;
}

const VISITOR_KIND = { booked: 'confirmed', rescheduled: 'rescheduled', cancelled: 'cancelled' };
const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();

/**
 * Data used by email, Slack and ICS for one booking (normalized booking from any store).
 * @param {any} b
 * @param {{ ownerTimezone: string, ownerLocalTimezone?: string | null, ownerName: string, previousStartMs?: number, reason?: string }} ctx
 */
export function notificationData(b, { ownerTimezone, ownerLocalTimezone = null, ownerName, previousStartMs, reason }) {
  return {
    id: b.id,
    type: callType(b.type),
    sequence: b.sequence ?? 0,
    startMs: b.startMs,
    endMs: b.endMs,
    name: b.name ?? '',
    email: b.email ?? '',
    company: b.company ?? '',
    website: b.website ?? '',
    need: b.need ?? '',
    timezone: visitorZone(b.timezone),
    ownerTimezone,
    ownerLocalTimezone,
    ownerName,
    meetLink: b.meetLink ?? null,
    previousStartMs,
    reason: reason || '',
    // Owner-only attribution (see templates.mjs). Never used for visitor emails, ICS or API responses.
    source: b.source ?? null,
  };
}

/**
 * Side-effect hook for booking changes (Zoho Calendar sync, CRM, ...). Register hooks in createBookingService({ hooks }).
 *
 * Contract:
 * - Each method is optional. It is called as hook.onBooked(bookingId, data) (also onRescheduled, onCancelled).
 * - `bookingId` is the booking id (booking.id). `data` is a shallow copy of notificationData() (see above) plus
 *   `sequence` for reschedule and cancel. It never contains the manage token or manage URL.
 * - Hooks run after the change is saved and after notifications were attempted. They are fire-and-forget:
 *   the API response does not wait for them, and a throw or rejection never changes the result.
 *   Failures are logged with log.error (method name and error text only).
 * - A hook must not assume ordering between hooks or between two changes to the same booking. Keep work idempotent
 *   where it can (for example, keep the mapping of bookingId to external id, and update it on each call).
 *
 * @typedef {{
 *   onBooked?: (bookingId: string, data: object) => unknown,
 *   onRescheduled?: (bookingId: string, data: object) => unknown,
 *   onCancelled?: (bookingId: string, data: object) => unknown,
 * }} BookingHook
 */

/**
 * Booking use cases. Storage is either Google Calendar or the local file store (see store-*.mjs).
 * Every state change (book, cancel, reschedule) re-reads the booking inside the in-process lock,
 * so two concurrent requests cannot both succeed.
 * @param {{
 *   config: ReturnType<typeof import('./config.mjs').parseConfig>,
 *   store: any,
 *   email: { configured: boolean, send: (msg: any) => Promise<unknown> },
 *   slack: { configured: boolean, send: (payload: any) => Promise<unknown> },
 *   log: ReturnType<typeof import('./logger.mjs').createLogger>,
 *   now?: () => number,
 *   uuid?: () => string,
 *   hooks?: BookingHook[],
 *   meetingLinkTimeoutMs?: number
 * }} deps
 */
export function createBookingService({
  config,
  store,
  email,
  slack,
  log,
  now = () => Date.now(),
  uuid = randomUUID,
  hooks = [],
  meetingLinkTimeoutMs = MEETING_LINK_TIMEOUT_MS,
}) {
  const av = config.availability;
  const tz = config.owner.timezone;
  const localTz = config.owner.localTimezone;
  const ownerName = config.owner.name;
  const runExclusive = createMutex();
  const cacheable = store.kind === 'google';
  const host = new URL(config.publicSiteUrl).hostname;
  /** @type {Map<string, { at: number, busy: { start: number, end: number }[] }>} */
  const busyCache = new Map();
  // ZOHO_MEETING_LINKS: the Zoho Calendar sync hook is the one with createNow. Found by that marker, so server.mjs
  // needs no change. Without it, bookings keep MEETING_LINK.
  const meetingSync = config.zohoCalendar?.meetingLinks ? (hooks.find((h) => typeof h?.createNow === 'function') ?? null) : null;
  if (config.zohoCalendar?.meetingLinks && !meetingSync) {
    log.warn('ZOHO_MEETING_LINKS is on but no Zoho Calendar sync is registered; visitors get MEETING_LINK');
  }
  meetingSync?.enableMeetingLinks?.();

  const notFound = () => new ApiError(404, 'not_found', 'We could not find that booking. The link may be incorrect.');
  const slotTaken = () => new ApiError(409, 'slot_taken', 'Sorry, that time is no longer available. Please choose another slot.');
  const alreadyCancelled = (/** @type {string} */ text) => new ApiError(409, 'already_cancelled', text);
  const tooLate = (/** @type {string} */ text) => new ApiError(410, 'too_late', text);

  /** Busy data for a public slot query. Cached 60 s on Google only; the file store is always current. */
  async function cachedBusy(fromMs, toMs) {
    if (!cacheable) return store.listBusy(fromMs - FREEBUSY_PAD_MS, toMs + FREEBUSY_PAD_MS);
    const key = `${fromMs}:${toMs}`;
    const hit = busyCache.get(key);
    if (hit && now() - hit.at < CACHE_TTL_MS) return hit.busy;
    const busy = await store.listBusy(fromMs - FREEBUSY_PAD_MS, toMs + FREEBUSY_PAD_MS);
    if (busyCache.size >= CACHE_MAX_ENTRIES) busyCache.clear();
    busyCache.set(key, { at: now(), busy });
    return busy;
  }

  /**
   * Fresh (uncached) check that one start is still bookable. Any failure is a 409 slot_taken.
   * Must run inside the lock.
   * @param {number} startMs
   * @param {unknown} type call type, which sets the length
   * @param {{ excludeId?: string }} [opts]
   */
  async function assertBookable(startMs, type, opts = {}) {
    const availability = availabilityFor(av, type);
    const nowMs = now();
    const window = bookableWindow({
      nowMs,
      fromMs: startMs,
      toMs: startMs + 1,
      minNoticeHours: av.minNoticeHours,
      maxDaysAhead: av.maxDaysAhead,
    });
    if (!window) throw slotTaken();
    const busy = await store.listBusy(startMs - DAY_MS, startMs + DAY_MS + availability.meetingMinutes * MIN_MS, opts);
    if (!isBookableStart({ availability, timezone: tz, nowMs, startMs, busy })) throw slotTaken();
  }

  /** @param {string} emailLower */
  async function assertUnderEmailLimit(emailLower) {
    const upcoming = await store.countUpcomingByEmail(emailLower, now());
    if (upcoming >= MAX_UPCOMING_PER_EMAIL) {
      throw new ApiError(
        409,
        'booking_limit',
        `You already have ${MAX_UPCOMING_PER_EMAIL} upcoming calls booked. Reply to our email if you need more.`,
      );
    }
  }

  /** @param {string} token */
  function manageUrlFor(token) {
    return `${config.publicSiteUrl}/book/manage/#token=${token}`;
  }

  /** Finds the booking for a manage token. Cancelled bookings are returned too. @param {string} token */
  async function findByToken(token) {
    if (!isValidToken(token)) throw notFound();
    const booking = await store.findByTokenHash(hashToken(token));
    if (!booking) throw notFound();
    return booking;
  }

  /** Re-reads a booking by id, for use inside the lock. @param {string} id */
  async function refetch(id) {
    const booking = await store.findById(id);
    if (!booking) throw notFound();
    return booking;
  }

  /**
   * The visitor's own booking, for the slot picker: its time is not counted as busy and its type sets the length. Used when X-Booking-Token resolves to an
   * upcoming, confirmed booking. Anything else (absent, invalid, past, cancelled) is ignored.
   * @param {string | undefined} token
   * @param {number} nowMs
   */
  async function ownBookingForPicker(token, nowMs) {
    if (!token) return undefined;
    let booking;
    try {
      booking = await findByToken(token);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return undefined;
      throw err;
    }
    if (booking.status === 'cancelled' || !(booking.startMs > nowMs)) return undefined;
    return booking;
  }

  /**
   * Visitor-facing view. Unknown fields (stripped Google tombstones) become null.
   * @param {any} b
   */
  function publicBooking(b) {
    return {
      start: Number.isFinite(b.startMs) ? iso(b.startMs) : null,
      end: Number.isFinite(b.endMs) ? iso(b.endMs) : null,
      name: b.name || null,
      email: b.email || null,
      meetLink: b.meetLink ?? null,
      status: b.status === 'cancelled' ? 'cancelled' : 'confirmed',
      type: callType(b.type),
    };
  }

  /**
   * Calendar invite for file mode (Google sends its own invites, so none is attached there).
   *   Visitor copy: METHOD:REQUEST (booked, rescheduled) or METHOD:CANCEL (cancelled). Has ATTENDEE and the manage link.
   *   Owner copy:   METHOD:PUBLISH. No ATTENDEE. Cancellations are PUBLISH with STATUS:CANCELLED and a higher SEQUENCE.
   *                 PUBLISH is what calendar clients add as an event to the owner's calendar. CANCEL is only
   *                 defined for attendees, so an organizer copy uses PUBLISH.
   * @param {'booked' | 'rescheduled' | 'cancelled'} kind
   * @param {ReturnType<typeof notificationData> & { manageUrl?: string }} data
   * @param {boolean} forVisitor
   */
  function inviteAttachment(kind, data, forVisitor) {
    if (!config.owner.email) return null;
    if (forVisitor && !data.email) return null;
    const cancelled = kind === 'cancelled';
    const method = forVisitor ? (cancelled ? 'CANCEL' : 'REQUEST') : 'PUBLISH';
    const lines = [
      `Name: ${data.name || '-'}`,
      `Email: ${data.email || '-'}`,
      `Company: ${data.company || '-'}`,
      `Website: ${data.website || '-'}`,
      '',
      'What they need help with:',
      data.need || '-',
    ];
    if (forVisitor && data.manageUrl && !cancelled) lines.push('', `Manage or reschedule: ${data.manageUrl}`);
    const content = buildIcs({
      method,
      uid: `${data.id}@${host}`,
      sequence: data.sequence,
      startMs: data.startMs,
      endMs: data.endMs,
      summary: oneLine(`${callTitle(data.type)}: ${data.name || 'Visitor'}`),
      description: lines.join('\n'),
      location: data.meetLink,
      organizer: { name: ownerName, email: config.owner.email },
      attendee: forVisitor ? { name: data.name || 'Guest', email: data.email } : undefined,
      cancelled,
      stampMs: now(),
    });
    return {
      filename: 'invite.ics',
      content: Buffer.from(content, 'utf8').toString('base64'),
      content_type: `text/calendar; charset=utf-8; method=${method}`,
    };
  }

  /**
   * Runs one hook method on every hook that has it. Not awaited by callers; never throws.
   * @param {'onBooked' | 'onRescheduled' | 'onCancelled'} method
   * @param {string} bookingId
   * @param {object} data
   */
  function fireHooks(method, bookingId, data) {
    const tasks = [];
    for (const hook of hooks) {
      if (typeof hook?.[method] !== 'function') continue;
      tasks.push(Promise.resolve().then(() => hook[method](bookingId, { ...data })));
    }
    if (!tasks.length) return;
    Promise.allSettled(tasks).then((results) => {
      for (const result of results) {
        // Name and code only: a hook error message may contain visitor data.
        if (result.status === 'rejected') log.error(`Booking hook failed (${method}): ${hookErrorSummary(result.reason)}`);
      }
    });
  }

  /**
   * Sends visitor + owner email and the Slack message. Never throws.
   * @param {'booked' | 'rescheduled' | 'cancelled'} kind
   * @param {ReturnType<typeof notificationData> & { manageUrl?: string }} data
   */
  async function notify(kind, data) {
    /** @type {[string, () => Promise<unknown>][]} */
    const tasks = [];
    const attachFiles = store.kind === 'file';
    // With Zoho Calendar sync on, the owner's event is created through the API; Zoho Mail also auto-adds emailed .ics
    // invites (verified live), so attaching the owner copy too would put each booking on the calendar twice.
    const ownerCalendarViaZoho = Boolean(config.zohoCalendar?.enabled);
    if (email.configured) {
      if (data.email) {
        const attachments = attachFiles ? [inviteAttachment(kind, data, true)].filter(Boolean) : undefined;
        tasks.push(['email:visitor', () => email.send({
          to: data.email,
          ...renderVisitorEmail(VISITOR_KIND[kind], data, { manageUrl: data.manageUrl ?? null }),
          replyTo: config.owner.email || undefined,
          attachments,
        })]);
      }
      const recipients = ownerRecipients(config);
      if (recipients.length) {
        const attachments = attachFiles && !ownerCalendarViaZoho ? [inviteAttachment(kind, data, false)].filter(Boolean) : undefined;
        tasks.push(['email:owner', () => email.send({
          to: recipients.length === 1 ? recipients[0] : recipients,
          ...renderOwnerEmail(kind, data),
          replyTo: data.email || undefined,
          attachments,
        })]);
      }
    } else {
      log.warn('Email not configured; skipping booking emails', { kind });
    }
    if (slack.configured) tasks.push(['slack', () => slack.send(renderSlack(kind, data))]);
    const results = await Promise.allSettled(tasks.map(([, fn]) => fn()));
    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        log.error(`Notification failed (${tasks[i][0]}, ${kind})`, result.reason instanceof Error ? result.reason : errorText(result.reason));
      }
    });
  }

  /**
   * ZOHO_MEETING_LINKS: creates the booking's Zoho Calendar event (with its Zoho Meeting) and returns the guest link.
   * Waits at most meetingLinkTimeoutMs. On timeout or error returns null, so the caller keeps MEETING_LINK, and logs
   * a warning without personal data. The sync records a late result but never creates the event a second time.
   * @param {string} bookingId @param {ReturnType<typeof notificationData>} data
   * @returns {Promise<string | null>}
   */
  async function zohoMeetingLink(bookingId, data) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'timeout' })), meetingLinkTimeoutMs);
      timer.unref?.();
    });
    try {
      const { meetLink } = await Promise.race([meetingSync.createNow(bookingId, data), timeout]);
      if (meetLink) return meetLink;
      log.warn('Zoho Meeting link missing from the Zoho response; visitors get MEETING_LINK');
    } catch (err) {
      log.warn(`Zoho Meeting link unavailable (${hookErrorSummary(err)}); visitors get MEETING_LINK`);
    } finally {
      clearTimeout(timer);
    }
    return null;
  }

  return {
    /**
     * Free slot starts (UTC ISO strings) in [fromMs, toMs).
     * With a valid X-Booking-Token, that booking is ignored (reschedule picker) and busy data is not cached.
     * @param {number} fromMs
     * @param {number} toMs
     * The booking's own type then sets the length, whatever `type` says.
     * @param {{ token?: string, type?: string }} [opts]
     */
    async freeSlots(fromMs, toMs, { token, type } = {}) {
      const nowMs = now();
      if (!bookableWindow({ nowMs, fromMs, toMs, minNoticeHours: av.minNoticeHours, maxDaysAhead: av.maxDaysAhead })) {
        return [];
      }
      const own = await ownBookingForPicker(token, nowMs);
      const excludeId = own?.id;
      const busy = excludeId
        ? await store.listBusy(fromMs - FREEBUSY_PAD_MS, toMs + FREEBUSY_PAD_MS, { excludeId })
        : await cachedBusy(fromMs, toMs);
      return computeFreeSlots({ availability: availabilityFor(av, own ? own.type : type), timezone: tz, nowMs, fromMs, toMs, busy }).map(iso);
    },

    /**
     * @param {{ startMs: number, name: string, email: string, company: string, website: string, need: string, timezone: string, type?: string, source?: ReturnType<typeof import('./validate.mjs').normalizeSource> }} input
     */
    async book(input) {
      const { startMs, name, email: visitorEmail, company, website, need, timezone, source } = input;
      const type = callType(input.type);
      const emailLower = visitorEmail.toLowerCase();
      const token = generateManageToken();
      const endMs = startMs + availabilityFor(av, type).meetingMinutes * MIN_MS;
      const manageUrl = manageUrlFor(token);

      const booking = await runExclusive(async () => {
        await assertBookable(startMs, type);
        await assertUnderEmailLimit(emailLower);
        const created = await store.create({
          startMs,
          endMs,
          name,
          email: visitorEmail,
          emailLower,
          company,
          website,
          need,
          timezone,
          type,
          source: source ?? null,
          tokenHash: hashToken(token),
          manageUrl,
          meetLink: config.storage.meetingLink,
          flags: initialReminderFlags(startMs, now()),
          uuid,
        });
        store.invalidate?.();
        return created;
      });

      // The Zoho Meeting link must exist before the emails go out, so the event is created first (see zohoMeetingLink).
      const zohoLink = meetingSync
        ? await zohoMeetingLink(booking.id, notificationData(booking, { ownerTimezone: tz, ownerLocalTimezone: localTz, ownerName }))
        : null;
      if (zohoLink) {
        // Best effort: the booking must not fail over the link. Emails already carry the Zoho link either way.
        await store.update(booking.id, { meetLink: zohoLink }).catch(() => {
          log.warn('Could not save the Zoho Meeting link on the booking; reminders may show MEETING_LINK');
        });
      }
      const meetLink = zohoLink ?? booking.meetLink ?? null;
      const data = notificationData({ ...booking, meetLink }, { ownerTimezone: tz, ownerLocalTimezone: localTz, ownerName });
      await notify('booked', { ...data, manageUrl });
      fireHooks('onBooked', booking.id, data);

      return {
        ok: true,
        booking: {
          start: iso(startMs),
          end: iso(endMs),
          meetLink,
          manageUrl,
        },
      };
    },

    /** @param {string} token */
    async manage(token) {
      const booking = await findByToken(token);
      return { booking: publicBooking(booking) };
    },

    /**
     * Cancels. The booking is kept (status cancelled) so manage can show it. Status is re-checked
     * under the lock, so concurrent cancels yield one success and one already_cancelled.
     * @param {{ token: string, reason?: string }} input
     */
    async cancel({ token, reason }) {
      const snapshot = await findByToken(token);
      const result = await runExclusive(async () => {
        const booking = await refetch(snapshot.id);
        if (booking.status === 'cancelled') throw alreadyCancelled('This call is already cancelled.');
        if (booking.startMs <= now()) {
          throw tooLate('This call has already started or passed, so it can no longer be cancelled here.');
        }
        const sequence = (booking.sequence ?? 0) + 1;
        await store.update(booking.id, { status: 'cancelled', cancelReason: reason || '', sequence }, { notify: true });
        store.invalidate?.();
        return { booking, sequence };
      });
      const data = notificationData(result.booking, { ownerTimezone: tz, ownerLocalTimezone: localTz, ownerName, reason });
      await notify('cancelled', { ...data, sequence: result.sequence });
      fireHooks('onCancelled', snapshot.id, { ...data, sequence: result.sequence });
      return { ok: true };
    },

    /**
     * Moves a booking. Status, start and availability are re-checked under the lock, so a reschedule
     * racing a cancel never notifies a cancelled booking.
     * @param {{ token: string, startMs: number }} input
     */
    async reschedule({ token, startMs }) {
      const snapshot = await findByToken(token);
      const endMs = startMs + availabilityFor(av, snapshot.type).meetingMinutes * MIN_MS;
      const result = await runExclusive(async () => {
        const before = await refetch(snapshot.id);
        if (before.status === 'cancelled') throw alreadyCancelled('This call is cancelled and cannot be rescheduled.');
        if (before.startMs <= now()) {
          throw tooLate('This call has already started or passed, so it can no longer be rescheduled here.');
        }
        await assertBookable(startMs, before.type, { excludeId: before.id });
        const sequence = (before.sequence ?? 0) + 1;
        const updated = await store.update(
          before.id,
          { startMs, endMs, sequence, timezone: before.timezone, flags: initialReminderFlags(startMs, now()) },
          { notify: true },
        );
        store.invalidate?.();
        return { before, updated, sequence };
      });
      const manageUrl = manageUrlFor(token);
      const data = notificationData(result.updated, {
        ownerTimezone: tz,
        ownerLocalTimezone: localTz,
        ownerName,
        previousStartMs: result.before.startMs,
      });
      await notify('rescheduled', { ...data, manageUrl, sequence: result.sequence });
      fireHooks('onRescheduled', result.before.id, { ...data, sequence: result.sequence });
      return {
        ok: true,
        booking: {
          start: iso(startMs),
          end: iso(endMs),
          meetLink: result.updated.meetLink ?? result.before.meetLink ?? null,
          manageUrl,
        },
      };
    },
  };
}
