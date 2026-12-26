import { visitorZone } from './timezones.mjs';
import { parseStoredSource } from './validate.mjs';
import { callType } from './call-types.mjs';

/**
 * Helpers that turn Google Calendar events into booking data.
 * Booking state lives in each event's private extendedProperties:
 *   ttlBooking, ttlTokenHash, ttlReminder24, ttlReminder1, ttlTimezone, ttlType, ttlSource (attribution JSON)
 */

export const DESCRIPTION_NEED_HEADING = 'What they need help with:';
export const DESCRIPTION_MANAGE_PREFIX = 'Manage or reschedule:';

/** @param {any} event */
export function eventStartMs(event) {
  return Date.parse(event?.start?.dateTime ?? '');
}

/** @param {any} event */
export function eventEndMs(event) {
  return Date.parse(event?.end?.dateTime ?? '');
}

/**
 * Meet link from hangoutLink or the video entry point of conferenceData.
 * @param {any} event
 * @returns {string | null}
 */
export function meetLinkFrom(event) {
  if (!event) return null;
  if (typeof event.hangoutLink === 'string' && event.hangoutLink) return event.hangoutLink;
  const video = event.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video');
  return typeof video?.uri === 'string' ? video.uri : null;
}

/** True while Google is still creating the Meet space. @param {any} event */
export function conferencePending(event) {
  return event?.conferenceData?.createRequest?.status?.statusCode === 'pending';
}

/**
 * The visitor attendee (never the organizer or the owner's own entry).
 * @param {any} event
 */
export function visitorOf(event) {
  return event?.attendees?.find((a) => !a.organizer && !a.self) ?? null;
}

/**
 * Intake answers and manage link are stored in the event description as plain text.
 * @param {string} description
 */
export function parseDescription(description) {
  const lines = String(description ?? '').split('\n');
  /** @param {string} label */
  const field = (label) => {
    const line = lines.find((l) => l.startsWith(`${label}: `));
    const value = line ? line.slice(label.length + 2).trim() : '';
    return value === '-' ? '' : value;
  };
  const needIndex = lines.indexOf(DESCRIPTION_NEED_HEADING);
  let need = '';
  if (needIndex !== -1) {
    const rest = lines.slice(needIndex + 1);
    const stop = rest.findIndex((l) => l.startsWith(DESCRIPTION_MANAGE_PREFIX));
    need = (stop === -1 ? rest : rest.slice(0, stop)).join('\n').trim();
  }
  return {
    company: field('Company'),
    website: field('Website'),
    need,
    timezone: field('Timezone (visitor)'),
  };
}

/**
 * Notification data for one booking event.
 * @param {any} event
 * @param {{ ownerTimezone: string, ownerLocalTimezone?: string | null, ownerName: string, previousStartMs?: number, reason?: string }} ctx
 */
export function eventToData(event, { ownerTimezone, ownerLocalTimezone = null, ownerName, previousStartMs, reason }) {
  const props = event?.extendedProperties?.private ?? {};
  const visitor = visitorOf(event);
  const intake = parseDescription(event?.description);
  // A missing or invalid visitor zone falls back to America/New_York, never the owner's zone.
  const timezone = visitorZone(props.ttlTimezone || intake.timezone);
  return {
    type: callType(props.ttlType),
    startMs: eventStartMs(event),
    endMs: eventEndMs(event),
    name: visitor?.displayName || '',
    email: visitor?.email || '',
    company: intake.company,
    website: intake.website,
    need: intake.need,
    timezone,
    ownerTimezone,
    ownerLocalTimezone,
    ownerName,
    meetLink: meetLinkFrom(event),
    previousStartMs,
    reason: reason || '',
    // Owner-only attribution from the private ttlSource property (never in visitor messages).
    source: parseStoredSource(props.ttlSource),
  };
}

