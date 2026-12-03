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

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
const FREEBUSY_PAD_MS = DAY_MS;
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 100;
/** Maximum upcoming, non-cancelled bookings per visitor email. */
export const MAX_UPCOMING_PER_EMAIL = 2;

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
 *   uuid?: () => string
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
   * @param {{ excludeId?: string }} [opts]
   */
  async function assertBookable(startMs, opts = {}) {
    const nowMs = now();
    const window = bookableWindow({
      nowMs,
      fromMs: startMs,
      toMs: startMs + 1,
      minNoticeHours: av.minNoticeHours,
      maxDaysAhead: av.maxDaysAhead,
    });
    if (!window) throw slotTaken();
    const busy = await store.listBusy(startMs - DAY_MS, startMs + DAY_MS + av.meetingMinutes * MIN_MS, opts);
    if (!isBookableStart({ availability: av, timezone: tz, nowMs, startMs, busy })) throw slotTaken();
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
   * Booking id to exclude from busy time for the slot picker, when X-Booking-Token resolves to an
   * upcoming, confirmed booking. Anything else (absent, invalid, past, cancelled) is ignored.
   * @param {string | undefined} token
   * @param {number} nowMs
   */
  async function ownIdForPicker(token, nowMs) {
    if (!token) return undefined;
    let booking;
    try {
      booking = await findByToken(token);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return undefined;
      throw err;
    }
    if (booking.status === 'cancelled' || !(booking.startMs > nowMs)) return undefined;
    return booking.id;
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
      summary: oneLine(`Discovery call: ${data.name || 'Visitor'}`),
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
   * Sends visitor + owner email and the Slack message. Never throws.
   * @param {'booked' | 'rescheduled' | 'cancelled'} kind
   * @param {ReturnType<typeof notificationData> & { manageUrl?: string }} data
   */
  async function notify(kind, data) {
    /** @type {[string, () => Promise<unknown>][]} */
    const tasks = [];
    const attachFiles = store.kind === 'file';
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
        const attachments = attachFiles ? [inviteAttachment(kind, data, false)].filter(Boolean) : undefined;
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

  return {
    /**
     * Free slot starts (UTC ISO strings) in [fromMs, toMs).
     * With a valid X-Booking-Token, that booking is ignored (reschedule picker) and busy data is not cached.
     * @param {number} fromMs
     * @param {number} toMs
     * @param {{ token?: string }} [opts]
     */
    async freeSlots(fromMs, toMs, { token } = {}) {
      const nowMs = now();
      if (!bookableWindow({ nowMs, fromMs, toMs, minNoticeHours: av.minNoticeHours, maxDaysAhead: av.maxDaysAhead })) {
        return [];
      }
      const excludeId = await ownIdForPicker(token, nowMs);
      const busy = excludeId
        ? await store.listBusy(fromMs - FREEBUSY_PAD_MS, toMs + FREEBUSY_PAD_MS, { excludeId })
        : await cachedBusy(fromMs, toMs);
      return computeFreeSlots({ availability: av, timezone: tz, nowMs, fromMs, toMs, busy }).map(iso);
    },

    /**
     * @param {{ startMs: number, name: string, email: string, company: string, website: string, need: string, timezone: string, source?: ReturnType<typeof import('./validate.mjs').normalizeSource> }} input
     */
    async book(input) {
      const { startMs, name, email: visitorEmail, company, website, need, timezone, source } = input;
      const emailLower = visitorEmail.toLowerCase();
      const token = generateManageToken();
      const endMs = startMs + av.meetingMinutes * MIN_MS;
      const manageUrl = manageUrlFor(token);

      const booking = await runExclusive(async () => {
        await assertBookable(startMs);
        await assertUnderEmailLimit(emailLower);
        return store.create({
          startMs,
          endMs,
          name,
          email: visitorEmail,
          emailLower,
          company,
          website,
          need,
          timezone,
          source: source ?? null,
          tokenHash: hashToken(token),
          manageUrl,
          meetLink: config.storage.meetingLink,
          flags: initialReminderFlags(startMs, now()),
          uuid,
        });
      });

      const data = notificationData(booking, { ownerTimezone: tz, ownerLocalTimezone: localTz, ownerName });
      await notify('booked', { ...data, manageUrl });

      return {
        ok: true,
        booking: {
          start: iso(startMs),
          end: iso(endMs),
          meetLink: booking.meetLink ?? null,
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
        return { booking, sequence };
      });
      const data = notificationData(result.booking, { ownerTimezone: tz, ownerLocalTimezone: localTz, ownerName, reason });
      await notify('cancelled', { ...data, sequence: result.sequence });
      return { ok: true };
    },

    /**
     * Moves a booking. Status, start and availability are re-checked under the lock, so a reschedule
     * racing a cancel never notifies a cancelled booking.
     * @param {{ token: string, startMs: number }} input
     */
    async reschedule({ token, startMs }) {
      const snapshot = await findByToken(token);
      const endMs = startMs + av.meetingMinutes * MIN_MS;
      const result = await runExclusive(async () => {
        const before = await refetch(snapshot.id);
        if (before.status === 'cancelled') throw alreadyCancelled('This call is cancelled and cannot be rescheduled.');
        if (before.startMs <= now()) {
          throw tooLate('This call has already started or passed, so it can no longer be rescheduled here.');
        }
        await assertBookable(startMs, { excludeId: before.id });
        const sequence = (before.sequence ?? 0) + 1;
        const updated = await store.update(
          before.id,
          { startMs, endMs, sequence, timezone: before.timezone, flags: initialReminderFlags(startMs, now()) },
          { notify: true },
        );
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
