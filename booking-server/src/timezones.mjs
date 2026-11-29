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

/**
 * Owner-facing times. The customer's local time always comes first. The owner's own zone is added
 * as a second value only when its UTC offset differs from the customer's at that instant (so
 * America/Detroit and America/New_York are the same time and get one line).
 * Labels ("When (customer's time)", "Your time") are added by the templates, not here.
 * @param {number} ms
 * @param {unknown} visitorTimezone
 * @param {string} ownerTimezone IANA zone of OWNER_TIMEZONE
 * @returns {{ customer: string, owner: string | null }}
 */
export function formatOwnerWhen(ms, visitorTimezone, ownerTimezone) {
  const zone = visitorZone(visitorTimezone);
  const dt = DateTime.fromMillis(ms, { zone }).setLocale('en-US');
  const customer = `${dt.toFormat('cccc, LLLL d, yyyy')} at ${dt.toFormat('h:mm a')} ${abbreviation(zone, ms)}`;
  if (!ownerTimezone || !isValidTimezone(ownerTimezone)) return { customer, owner: null };
  const odt = DateTime.fromMillis(ms, { zone: ownerTimezone }).setLocale('en-US');
  if (odt.offset === dt.offset) return { customer, owner: null };
  const owner = `${odt.toFormat('cccc, LLLL d, yyyy')} at ${odt.toFormat('h:mm a')} ${abbreviation(ownerTimezone, ms)} (${friendlyZoneName(ownerTimezone, ms)})`;
  return { customer, owner };
}
