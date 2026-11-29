/**
 * Resolves calendar aliases ("primary") to real calendar ids, so that BOOKING_CALENDAR_ID and
 * BUSY_CALENDAR_IDS can be compared reliably. Falls back to string comparison when the lookup fails.
 * @param {{
 *   google: { getCalendar: (id: string) => Promise<{ id?: string }> } | null,
 *   bookingCalendarId: string,
 *   busyCalendarIds: string[],
 *   log: { warn: (msg: string, meta?: unknown) => void }
 * }} args
 * @returns {Promise<{ bookingCalendarId: string, busyCalendarIds: string[], resolved: boolean }>}
 */
export async function resolveCalendarIds({ google, bookingCalendarId, busyCalendarIds, log }) {
  const dedupe = (ids, booking) => [...new Set(ids)].filter((id) => id !== booking);
  if (!google) {
    return { bookingCalendarId, busyCalendarIds: dedupe(busyCalendarIds, bookingCalendarId), resolved: false };
  }
  try {
    const booking = (await google.getCalendar(bookingCalendarId)).id || bookingCalendarId;
    const busy = [];
    for (const id of busyCalendarIds) {
      busy.push((await google.getCalendar(id)).id || id);
    }
    return { bookingCalendarId: booking, busyCalendarIds: dedupe(busy, booking), resolved: true };
  } catch {
    log.warn(
      'Could not look up calendar ids; comparing them as strings. Use the same id in both BOOKING_CALENDAR_ID and BUSY_CALENDAR_IDS (e.g. your full email address).',
    );
    return { bookingCalendarId, busyCalendarIds: dedupe(busyCalendarIds, bookingCalendarId), resolved: false };
  }
}
