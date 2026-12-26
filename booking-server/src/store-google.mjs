import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { conferencePending, eventEndMs, eventStartMs, meetLinkFrom, parseDescription, visitorOf } from './events.mjs';
import { FLAG_KEYS } from './flags.mjs';
import { oneLine } from './templates.mjs';
import { visitorZone } from './timezones.mjs';
import { errorText } from './logger.mjs';
import { parseStoredSource, sourceToJson } from './validate.mjs';
import { callTitle, callType } from './call-types.mjs';

const MEET_RETRY_WAIT_MS = 1_500;

/**
 * Google Calendar storage. Google is the source of truth: each booking is an event on the booking
 * calendar with private extendedProperties, and busy time comes from freeBusy plus the calendar's events.
 * Maps Google events to the normalized booking shape used by the service (see store-file.mjs).
 * @param {{
 *   google: any,
 *   config: ReturnType<typeof import('./config.mjs').parseConfig>,
 *   log?: { warn: (msg: string, meta?: unknown) => void, error?: (msg: string, meta?: unknown) => void },
 *   sleep?: (ms: number) => Promise<void>,
 *   uuid?: () => string
 * }} deps
 */
export function createGoogleStore({ google, config, log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), uuid = randomUUID }) {
  const calendarId = config.google.bookingCalendarId;
  const busyIds = () => config.google.busyCalendarIds;
  // Owner-side only: all-day busy blocks are read in the owner's zone. Event times sent to Google use the visitor's zone.
  const tz = config.owner.timezone;
  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
  const isCancelled = (/** @type {any} */ e) => e?.status === 'cancelled';

  /** Normalizes a Google event. A stripped tombstone yields nulls, never NaN. @param {any} event */
  function toBooking(event) {
    if (!event) return null;
    const props = event.extendedProperties?.private ?? {};
    const visitor = visitorOf(event);
    const intake = parseDescription(event.description);
    const startMs = eventStartMs(event);
    const endMs = eventEndMs(event);
    const flags = Object.fromEntries(FLAG_KEYS.filter((k) => props[k] !== undefined).map((k) => [k, props[k]]));
    return {
      id: event.id,
      type: callType(props.ttlType),
      tokenHash: props.ttlTokenHash ?? null,
      startMs: Number.isFinite(startMs) ? startMs : null,
      endMs: Number.isFinite(endMs) ? endMs : null,
      name: visitor?.displayName || null,
      email: visitor?.email || null,
      emailLower: props.ttlEmail ?? (visitor?.email ? visitor.email.toLowerCase() : null),
      company: intake.company,
      website: intake.website,
      need: intake.need,
      timezone: props.ttlTimezone || intake.timezone || null,
      status: isCancelled(event) ? 'cancelled' : 'confirmed',
      meetLink: meetLinkFrom(event),
      sequence: null,
      cancelReason: '',
      createdAt: null,
      updatedAt: null,
      flags,
      source: parseStoredSource(props.ttlSource),
    };
  }

  /**
   * Busy intervals: freeBusy for the other calendars, plus every opaque, non-cancelled event on the
   * booking calendar (minus excludeId). Reading the booking calendar as events lets a reschedule
   * ignore its own event exactly.
   */
  async function listBusy(fromMs, toMs, { excludeId } = {}) {
    const otherIds = busyIds().filter((id) => id !== calendarId);
    const [ranges, events] = await Promise.all([
      otherIds.length ? google.freeBusy(otherIds, fromMs, toMs) : Promise.resolve([]),
      google.listEvents({ calendarId, timeMin: iso(fromMs), timeMax: iso(toMs), singleEvents: true }),
    ]);
    const busy = [...ranges];
    for (const event of events) {
      if (excludeId !== undefined && event.id === excludeId) continue;
      if (isCancelled(event) || event.transparency === 'transparent') continue;
      if (event.attendees?.some((a) => a.self && a.responseStatus === 'declined')) continue;
      let start;
      let end;
      if (event.start?.dateTime) {
        start = eventStartMs(event);
        end = eventEndMs(event);
      } else if (event.start?.date) {
        // All-day events block the whole day in the owner's timezone.
        start = DateTime.fromISO(event.start.date, { zone: tz }).toMillis();
        end = DateTime.fromISO(event.end.date, { zone: tz }).toMillis();
      }
      if (Number.isFinite(start) && Number.isFinite(end)) busy.push({ start, end });
    }
    return busy;
  }

  /** Description shown on the event: intake answers and the manage link. */
  function description(input) {
    return [
      `${callTitle(input.type)} booked via the website.`,
      '',
      `Name: ${input.name}`,
      `Email: ${input.email}`,
      `Company: ${input.company || '-'}`,
      `Website: ${input.website || '-'}`,
      `Timezone (visitor): ${input.timezone}`,
      '',
      'What they need help with:',
      input.need,
      '',
      `Manage or reschedule: ${input.manageUrl}`,
    ].join('\n');
  }

  /** @param {string} id */
  async function findById(id) {
    try {
      return toBooking(await google.getEvent(calendarId, id));
    } catch (err) {
      if (err?.upstreamStatus === 404 || err?.upstreamStatus === 410) return null;
      throw err;
    }
  }

  /** @param {string} id @param {{ startMs?: number, endMs?: number, status?: string, flags?: Record<string, string> }} patch @param {{ notify?: boolean }} [opts]  */
  async function update(id, patch, { notify = false } = {}) {
    const gPatch = {};
    // Google sends its own invite/update emails to the visitor, so the visitor's zone is used, never OWNER_TIMEZONE.
    const zone = visitorZone(patch.timezone);
    if (patch.startMs !== undefined) gPatch.start = { dateTime: iso(patch.startMs), timeZone: zone };
    if (patch.endMs !== undefined) gPatch.end = { dateTime: iso(patch.endMs), timeZone: zone };
    if (patch.status !== undefined) gPatch.status = patch.status;
    const flags = Object.fromEntries(Object.entries(patch.flags ?? {}).filter(([k]) => FLAG_KEYS.includes(k)));
    if (Object.keys(flags).length) gPatch.extendedProperties = { private: flags };
    const event = await google.patchEvent(calendarId, id, gPatch, { sendUpdates: notify ? 'all' : 'none' });
    return toBooking(event);
  }

  return {
    kind: 'google',
    listBusy,
    toBooking,
    findById,
    update,

    /**
     * Writes reminder flags only if the event is still confirmed and still starts at `expectStartMs`.
     * Re-reads the event first. Google has no compare-and-set, so this is best effort. Returns null when skipped.
     * @param {string} id
     * @param {Record<string, string>} flags
     * @param {{ expectStartMs?: number }} [opts]
     */
    async updateFlags(id, flags, { expectStartMs } = {}) {
      const fresh = await findById(id);
      if (!fresh || fresh.status !== 'confirmed') return null;
      if (expectStartMs !== undefined && fresh.startMs !== expectStartMs) return null;
      return update(id, { flags }, { notify: false });
    },

    /**
     * Inserts the event with a Meet link. Re-reads once after a short wait when Meet is still pending.
     * @param {{ startMs: number, endMs: number, name: string, email: string, emailLower: string, company: string, website: string, need: string, timezone: string, tokenHash: string, manageUrl: string, source?: any, flags?: Record<string, string> }} input
     */
    async create(input) {
      const body = {
        summary: oneLine(`${callTitle(input.type)}: ${input.name}${input.company ? ` (${input.company})` : ''}`),
        description: description(input),
        start: { dateTime: iso(input.startMs), timeZone: visitorZone(input.timezone) },
        end: { dateTime: iso(input.endMs), timeZone: visitorZone(input.timezone) },
        attendees: [{ email: input.email, displayName: input.name }],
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
            ttlTokenHash: input.tokenHash,
            ttlEmail: input.emailLower,
            ttlTimezone: input.timezone,
            ttlType: callType(input.type),
            // Owner-only attribution. Private properties are never shown to the invited visitor.
            ...(input.source ? { ttlSource: sourceToJson(input.source) } : {}),
            ...(input.flags ?? {}),
          },
        },
      };
      let event = await google.insertEvent(calendarId, body, { sendUpdates: 'all' });
      if (!meetLinkFrom(event) && conferencePending(event)) {
        await sleep(MEET_RETRY_WAIT_MS);
        try {
          event = await google.getEvent(calendarId, event.id);
        } catch (err) {
          log?.warn('Could not re-read event for Meet link', errorText(err));
        }
      }
      return toBooking(event);
    },

    /** @param {string} tokenHash Cancelled events are returned too (showDeleted). */
    async findByTokenHash(tokenHash) {
      const events = await google.listEvents({
        calendarId,
        privateExtendedProperty: [`ttlTokenHash=${tokenHash}`, 'ttlBooking=1'],
        showDeleted: true,
      });
      const event = events.find((e) => !isCancelled(e)) ?? events[0];
      return toBooking(event ?? null);
    },

    /** Confirmed bookings starting in [fromMs, toMs). */
    async listUpcoming(fromMs, toMs) {
      const events = await google.listEvents({
        calendarId,
        timeMin: iso(fromMs),
        timeMax: iso(toMs),
        singleEvents: true,
        privateExtendedProperty: ['ttlBooking=1'],
      });
      return events.filter((e) => !isCancelled(e)).map(toBooking);
    },

    /** @param {string} emailLower @param {number} nowMs */
    async countUpcomingByEmail(emailLower, nowMs) {
      const events = await google.listEvents({
        calendarId,
        timeMin: iso(nowMs),
        privateExtendedProperty: ['ttlBooking=1', `ttlEmail=${emailLower}`],
      });
      return events.filter((e) => !isCancelled(e) && eventStartMs(e) > nowMs).length;
    },
  };
}
