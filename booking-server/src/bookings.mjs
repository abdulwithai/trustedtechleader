import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { ApiError } from './errors.mjs';
import { conferencePending, eventEndMs, eventStartMs, eventToData, meetLinkFrom, visitorOf } from './events.mjs';
import { bookableWindow, computeFreeSlots, isBookableStart } from './slots.mjs';
import { renderOwnerEmail, renderSlack, renderVisitorEmail } from './templates.mjs';
import { isValidToken } from './validate.mjs';
import { errorText } from './logger.mjs';

const MIN_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const FREEBUSY_PAD_MS = DAY_MS;
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 100;
const MEET_RETRY_WAIT_MS = 1_500;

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

/**
 * Booking use cases. Google Calendar is the only store.
 * @param {{
 *   config: ReturnType<typeof import('./config.mjs').parseConfig>,
 *   google: ReturnType<typeof import('./google.mjs').createGoogleClient> | null,
 *   email: ReturnType<typeof import('./notify-email.mjs').createEmailNotifier>,
 *   slack: ReturnType<typeof import('./notify-slack.mjs').createSlackNotifier>,
 *   log: ReturnType<typeof import('./logger.mjs').createLogger>,
 *   now?: () => number,
 *   uuid?: () => string,
 *   sleep?: (ms: number) => Promise<void>
 * }} deps
 */
export function createBookingService({
  config,
  google,
  email,
  slack,
  log,
  now = () => Date.now(),
  uuid = randomUUID,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const av = config.availability;
  const tz = config.owner.timezone;
  const calendarId = config.google.bookingCalendarId;
  const runExclusive = createMutex();
  /** @type {Map<string, { at: number, busy: { start: number, end: number }[] }>} */
  const busyCache = new Map();

  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();

  function requireGoogle() {
    if (!google) throw new ApiError(503, 'not_configured', 'Online booking is not configured yet. Please email us instead.');
    return google;
  }

  const notFound = () =>
    new ApiError(404, 'not_found', 'We could not find that booking. The link may be incorrect or the booking was cancelled.');

  /**
   * Busy intervals: freeBusy for other calendars, plus every (non-cancelled, opaque) event on the
   * booking calendar, minus `excludeEventId`. Reading the booking calendar as events (instead of
   * freeBusy) lets a reschedule ignore its own event exactly.
   * @param {number} fromMs
   * @param {number} toMs
   * @param {{ excludeEventId?: string }} [opts]
   */
  async function fetchBusy(fromMs, toMs, { excludeEventId } = {}) {
    const client = requireGoogle();
    const otherIds = config.google.busyCalendarIds.filter((id) => id !== calendarId);
    const [ranges, events] = await Promise.all([
      otherIds.length ? client.freeBusy(otherIds, fromMs, toMs) : Promise.resolve([]),
      client.listEvents({
        calendarId,
        timeMin: iso(fromMs),
        timeMax: iso(toMs),
        singleEvents: true,
      }),
    ]);
    const busy = [...ranges];
    for (const event of events) {
      if (event.id === excludeEventId || event.status === 'cancelled' || event.transparency === 'transparent') continue;
      if (event.attendees?.some((a) => a.self && a.responseStatus === 'declined')) continue;
      let start;
      let end;
      if (event.start?.dateTime) {
        start = eventStartMs(event);
        end = eventEndMs(event);
      } else if (event.start?.date) {
        start = DateTime.fromISO(event.start.date, { zone: tz }).toMillis();
        end = DateTime.fromISO(event.end.date, { zone: tz }).toMillis();
      }
      if (Number.isFinite(start) && Number.isFinite(end)) busy.push({ start, end });
    }
    return busy;
  }

  /** Busy data for a public slot query, cached for 60 seconds per requested range. */
  async function cachedBusy(fromMs, toMs) {
    const key = `${fromMs}:${toMs}`;
    const hit = busyCache.get(key);
    if (hit && now() - hit.at < CACHE_TTL_MS) return hit.busy;
    const busy = await fetchBusy(fromMs - FREEBUSY_PAD_MS, toMs + FREEBUSY_PAD_MS);
    if (busyCache.size >= CACHE_MAX_ENTRIES) busyCache.clear();
    busyCache.set(key, { at: now(), busy });
    return busy;
  }

  /**
   * Fresh (uncached) check that one start is still bookable.
   * @param {number} startMs
   * @param {{ excludeEventId?: string }} [opts]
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
    if (!window) {
      throw new ApiError(400, 'invalid_start', 'That time is outside the bookable window.');
    }
    const busy = await fetchBusy(startMs - DAY_MS, startMs + DAY_MS + av.meetingMinutes * MIN_MS, opts);
    if (!isBookableStart({ availability: av, timezone: tz, nowMs, startMs, busy })) {
      throw new ApiError(409, 'slot_taken', 'Sorry, that time is no longer available. Please choose another slot.');
    }
  }

  /** @param {number} startMs */
  function reminderFlags(startMs) {
    const untilMs = startMs - now();
    return {
      // Booked less than 24h (or 1h) ahead: that reminder is pointless, mark it as done.
      ttlReminder24: untilMs <= 24 * HOUR_MS ? '1' : '0',
      ttlReminder1: untilMs <= HOUR_MS ? '1' : '0',
    };
  }

  /**
   * Sends visitor + owner email and the Slack message. Never throws.
   * @param {'booked' | 'rescheduled' | 'cancelled'} kind
   * @param {ReturnType<typeof eventToData>} data
   */
  async function notify(kind, data) {
    /** @type {[string, () => Promise<unknown>][]} */
    const tasks = [];
    if (email.configured) {
      if (data.email) {
        tasks.push(['email:visitor', () => email.send({
          to: data.email,
          ...renderVisitorEmail(VISITOR_KIND[kind], data, { manageUrl: data.manageUrl ?? null }),
          replyTo: config.owner.email || undefined,
        })]);
      }
      if (config.owner.email) {
        tasks.push(['email:owner', () => email.send({
          to: config.owner.email,
          ...renderOwnerEmail(kind, data),
          replyTo: data.email || undefined,
        })]);
      }
    } else {
      log.warn('Email not configured; skipping booking emails', { kind });
    }
    if (slack.configured) tasks.push(['slack', () => slack.send(renderSlack(kind, data))]);
    const results = await Promise.allSettled(tasks.map(([, fn]) => fn()));
    results.forEach((result, i) => {
      if (result.status === 'rejected') log.error(`Notification failed (${tasks[i][0]}, ${kind})`, result.reason instanceof Error ? result.reason : errorText(result.reason));
    });
  }

  /** @param {string} token */
  function manageUrlFor(token) {
    return `${config.publicSiteUrl}/book/manage/?token=${token}`;
  }

  /** Looks up a booking by manage token. @param {string} token */
  async function findEvent(token) {
    const client = requireGoogle();
    if (!isValidToken(token)) throw notFound();
    const events = await client.listEvents({
      calendarId,
      privateExtendedProperty: [`ttlTokenHash=${hashToken(token)}`, 'ttlBooking=1'],
    });
    const event = events.find((e) => e.status !== 'cancelled');
    if (!event) throw notFound();
    return event;
  }

  /** @param {any} event */
  function publicBooking(event) {
    const visitor = visitorOf(event);
    return {
      start: iso(eventStartMs(event)),
      end: iso(eventEndMs(event)),
      name: visitor?.displayName ?? '',
      email: visitor?.email ?? '',
      meetLink: meetLinkFrom(event),
      status: event.status === 'cancelled' ? 'cancelled' : 'confirmed',
    };
  }

  return {
    /**
     * Free slot starts (UTC ISO strings) in [fromMs, toMs).
     * @param {number} fromMs
     * @param {number} toMs
     */
    async freeSlots(fromMs, toMs) {
      requireGoogle();
      const nowMs = now();
      if (!bookableWindow({ nowMs, fromMs, toMs, minNoticeHours: av.minNoticeHours, maxDaysAhead: av.maxDaysAhead })) {
        return [];
      }
      const busy = await cachedBusy(fromMs, toMs);
      return computeFreeSlots({ availability: av, timezone: tz, nowMs, fromMs, toMs, busy }).map(iso);
    },

    /**
     * @param {{ startMs: number, name: string, email: string, company: string, website: string, need: string, timezone: string }} input
     */
    async book(input) {
      const client = requireGoogle();
      const { startMs, name, email: visitorEmail, company, website, need, timezone } = input;
      const token = generateManageToken();
      const tokenHash = hashToken(token);
      const endMs = startMs + av.meetingMinutes * MIN_MS;
      const manageUrl = manageUrlFor(token);

      let event = await runExclusive(async () => {
        await assertBookable(startMs);
        const body = {
          summary: `Discovery call: ${name}${company ? ` (${company})` : ''}`,
          description: [
            'Discovery call booked via the website.',
            '',
            `Name: ${name}`,
            `Email: ${visitorEmail}`,
            `Company: ${company || '-'}`,
            `Website: ${website || '-'}`,
            `Timezone (visitor): ${timezone}`,
            '',
            'What they need help with:',
            need,
            '',
            `Manage or reschedule: ${manageUrl}`,
          ].join('\n'),
          start: { dateTime: iso(startMs), timeZone: tz },
          end: { dateTime: iso(endMs), timeZone: tz },
          attendees: [{ email: visitorEmail, displayName: name }],
          conferenceData: {
            createRequest: {
              requestId: uuid(),
              conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
          },
          reminders: { useDefault: true },
          extendedProperties: {
            private: {
              ttlBooking: '1',
              ttlTokenHash: tokenHash,
              ttlTimezone: timezone,
              ...reminderFlags(startMs),
            },
          },
        };
        return client.insertEvent(calendarId, body, { sendUpdates: 'all' });
      });

      if (!meetLinkFrom(event) && conferencePending(event)) {
        await sleep(MEET_RETRY_WAIT_MS);
        try {
          event = await client.getEvent(calendarId, event.id);
        } catch (err) {
          log.warn('Could not re-read event for Meet link', err instanceof Error ? err : errorText(err));
        }
      }

      const data = eventToData(event, {
        ownerTimezone: tz,
        ownerName: config.owner.name,
      });
      await notify('booked', { ...data, manageUrl });

      return {
        ok: true,
        booking: {
          start: iso(startMs),
          end: iso(endMs),
          meetLink: meetLinkFrom(event),
          manageUrl,
        },
      };
    },

    /** @param {string} token */
    async manage(token) {
      const event = await findEvent(token);
      return { booking: publicBooking(event) };
    },

    /**
     * @param {{ token: string, reason?: string }} input
     */
    async cancel({ token, reason }) {
      const event = await findEvent(token);
      if (eventStartMs(event) <= now()) {
        throw new ApiError(410, 'too_late', 'This call has already started or passed, so it can no longer be cancelled here.');
      }
      const client = requireGoogle();
      const data = eventToData(event, { ownerTimezone: tz, ownerName: config.owner.name, reason });
      await client.deleteEvent(calendarId, event.id, { sendUpdates: 'all' });
      await notify('cancelled', data);
      return { ok: true };
    },

    /**
     * @param {{ token: string, startMs: number }} input
     */
    async reschedule({ token, startMs }) {
      const event = await findEvent(token);
      const oldStartMs = eventStartMs(event);
      if (oldStartMs <= now()) {
        throw new ApiError(410, 'too_late', 'This call has already started or passed, so it can no longer be rescheduled here.');
      }
      const client = requireGoogle();
      const endMs = startMs + av.meetingMinutes * MIN_MS;
      const updated = await runExclusive(async () => {
        await assertBookable(startMs, { excludeEventId: event.id });
        return client.patchEvent(
          calendarId,
          event.id,
          {
            start: { dateTime: iso(startMs), timeZone: tz },
            end: { dateTime: iso(endMs), timeZone: tz },
            extendedProperties: {
              private: { ...(event.extendedProperties?.private ?? {}), ...reminderFlags(startMs) },
            },
          },
          { sendUpdates: 'all' },
        );
      });
      const manageUrl = manageUrlFor(token);
      const data = eventToData(updated, {
        ownerTimezone: tz,
        ownerName: config.owner.name,
        previousStartMs: oldStartMs,
      });
      await notify('rescheduled', { ...data, manageUrl });
      return {
        ok: true,
        booking: {
          start: iso(startMs),
          end: iso(endMs),
          meetLink: meetLinkFrom(updated),
          manageUrl,
        },
      };
    },

    /** Exposed for tests and the reminder job. */
    notify,
    fetchBusy,
  };
}
