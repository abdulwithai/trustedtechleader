import { DateTime } from 'luxon';
import { isValidTimezone } from './validate.mjs';

/**
 * Time zone helpers for visitor-facing and owner-facing text.
 * Visitors only ever see times in their own zone (like Calendly). The owner's zone is never shown to visitors.
 */

/** Used when a booking has no valid visitor zone. Never the owner's zone. */
export const VISITOR_FALLBACK_TIMEZONE = 'America/New_York';

/** Friendly names for US zones (exact IANA ids and aliases). */
const US_ZONE_NAMES = {
  'America/New_York': 'Eastern Time',
  'America/Detroit': 'Eastern Time',
  'America/Indianapolis': 'Eastern Time',
  'America/Louisville': 'Eastern Time',
  'US/Eastern': 'Eastern Time',
  'US/Michigan': 'Eastern Time',
  'EST5EDT': 'Eastern Time',
  'America/Chicago': 'Central Time',
  'America/Indiana/Knox': 'Central Time',
  'America/Indiana/Tell_City': 'Central Time',
  'America/Menominee': 'Central Time',
  'US/Central': 'Central Time',
  'CST6CDT': 'Central Time',
  'America/Denver': 'Mountain Time',
  'America/Boise': 'Mountain Time',
  'US/Mountain': 'Mountain Time',
  'MST7MDT': 'Mountain Time',
  'America/Phoenix': 'Arizona Time',
  'US/Arizona': 'Arizona Time',
  'America/Los_Angeles': 'Pacific Time',
  'US/Pacific': 'Pacific Time',
  'PST8PDT': 'Pacific Time',
  'America/Anchorage': 'Alaska Time',
  'America/Juneau': 'Alaska Time',
  'America/Nome': 'Alaska Time',
  'America/Sitka': 'Alaska Time',
  'America/Yakutat': 'Alaska Time',
  'US/Alaska': 'Alaska Time',
  'Pacific/Honolulu': 'Hawaii Time',
  'US/Hawaii': 'Hawaii Time',
};

/** Zone families whose members share one friendly name (checked after the exact list). */
const US_ZONE_PREFIXES = [
  ['America/Indiana/', 'Eastern Time'],
  ['America/Kentucky/', 'Eastern Time'],
  ['America/North_Dakota/', 'Central Time'],
];

/**
 * Returns the visitor zone when it is a valid IANA name, otherwise VISITOR_FALLBACK_TIMEZONE.
 * @param {unknown} zone
 * @returns {string}
 */
export function visitorZone(zone) {
  return typeof zone === 'string' && isValidTimezone(zone) ? zone : VISITOR_FALLBACK_TIMEZONE;
}

/**
 * Friendly long name for a zone: "Eastern Time" for US zones, otherwise the Intl generic name
 * ("Central European Time"), or the city from the IANA id when Intl has no name.
 * @param {string} zone IANA zone (already validated)
 * @param {number} ms instant used to resolve the name
 */
export function friendlyZoneName(zone, ms) {
  const usName = US_ZONE_NAMES[zone] ?? US_ZONE_PREFIXES.find(([prefix]) => zone.startsWith(prefix))?.[1];
  if (usName) return usName;
  const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' })
    .formatToParts(new Date(ms))
    .find((p) => p.type === 'timeZoneName')?.value;
  if (part && !part.startsWith('GMT')) return part;
  return zone.split('/').pop().replace(/_/g, ' ');
}

/**
 * Short abbreviation for a zone at an instant ("EST", "EDT", "GMT+1").
 * @param {string} zone
 * @param {number} ms
 */
function abbreviation(zone, ms) {
  return DateTime.fromMillis(ms, { zone }).setLocale('en-US').toFormat('ZZZZ');
}

/**
 * Visitor-facing time, in the visitor's zone only.
 * "Monday, December 7, 2026 at 5:00 AM Eastern Time (EST)"
 * @param {number} ms
 * @param {unknown} timezone visitor zone; invalid or missing falls back to VISITOR_FALLBACK_TIMEZONE
 */
export function formatVisitorWhen(ms, timezone) {
  const zone = visitorZone(timezone);
  const dt = DateTime.fromMillis(ms, { zone }).setLocale('en-US');
  return `${dt.toFormat('cccc, LLLL d, yyyy')} at ${dt.toFormat('h:mm a')} ${friendlyZoneName(zone, ms)} (${abbreviation(zone, ms)})`;
}

/** Wall-clock text in a zone: "Tuesday, December 1, 2026 at 9:00 AM EST" (no zone name). */
function plainWhen(zone, ms) {
  const dt = DateTime.fromMillis(ms, { zone }).setLocale('en-US');
  return `${dt.toFormat('cccc, LLLL d, yyyy')} at ${dt.toFormat('h:mm a')} ${abbreviation(zone, ms)}`;
}

/** UTC offset in minutes for a zone at an instant. */
function offsetOf(zone, ms) {
  return DateTime.fromMillis(ms, { zone }).offset;
}

/**
 * Short owner label: the friendly zone name without its "Time" suffix ("Eastern", "Pakistan").
 * @param {string} zone
 * @param {number} ms
 */
export function shortZoneName(zone, ms) {
  return friendlyZoneName(zone, ms).replace(/\s+(?:(?:Standard|Daylight)\s+)?Time$/, '');
}

/**
 * Owner-facing times for one instant. Each value is { label, text } or null. Labels are plain text;
 * the templates bold them in Slack and put them on their own line in email.
 *   customer: always present, in the visitor's zone with its friendly name.
 *   owner:    OWNER_TIMEZONE, only when its UTC offset differs from the customer's at that instant.
 *   local:    OWNER_LOCAL_TIMEZONE (owner only), only when its offset differs from both of the above.
 * Owner-only: never call this for visitor emails, ICS or any public response.
 * @param {number} ms
 * @param {unknown} visitorTimezone
 * @param {string} ownerTimezone IANA zone of OWNER_TIMEZONE
 * @param {string | null} [localTimezone] IANA zone of OWNER_LOCAL_TIMEZONE, already validated, or null
 * @returns {{ customer: { label: string, text: string }, owner: { label: string, text: string } | null, local: { label: string, text: string } | null }}
 */
export function formatOwnerTimes(ms, visitorTimezone, ownerTimezone, localTimezone = null) {
  const zone = visitorZone(visitorTimezone);
  const customerOffset = offsetOf(zone, ms);
  const customer = { label: 'Customer', text: `${plainWhen(zone, ms)} (${friendlyZoneName(zone, ms)})` };

  const ownerValid = typeof ownerTimezone === 'string' && isValidTimezone(ownerTimezone);
  const ownerOffset = ownerValid ? offsetOf(ownerTimezone, ms) : customerOffset;
  const owner = ownerValid && ownerOffset !== customerOffset
    ? { label: `${shortZoneName(ownerTimezone, ms)} (your hours)`, text: plainWhen(ownerTimezone, ms) }
    : null;

  const localValid = typeof localTimezone === 'string' && isValidTimezone(localTimezone);
  const localOffset = localValid ? offsetOf(localTimezone, ms) : null;
  const local = localValid && localOffset !== customerOffset && localOffset !== ownerOffset
    ? { label: 'Your local time', text: plainWhen(localTimezone, ms) }
    : null;

  return { customer, owner, local };
}
