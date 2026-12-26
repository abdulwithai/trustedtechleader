/**
 * Reminder flags kept on every booking, in every storage backend.
 *   ttlReminder24   visitor 24h email sent ("1"), or "x" when given up
 *   ttlReminder1    visitor 1h email sent ("1"), or "x" when given up
 *   ttlSlack1       owner Slack ping at 1h sent
 *   ttlOwnerEmail1  owner 1h email sent
 *   ttlFail24/1     consecutive visitor send failures (counters)
 * The key names match the Google event private extendedProperties.
 */
export const FLAG_KEYS = ['ttlReminder24', 'ttlReminder1', 'ttlSlack1', 'ttlOwnerEmail1', 'ttlFail24', 'ttlFail1'];

const HOUR_MS = 3_600_000;

/**
 * Flags written when a booking is created or rescheduled. A reminder that would already be
 * too late is marked done, so it is never sent.
 * @param {number} startMs
 * @param {number} nowMs
 * @returns {Record<string, string>}
 */
export function initialReminderFlags(startMs, nowMs) {
  const untilMs = startMs - nowMs;
  return {
    ttlReminder24: untilMs <= 24 * HOUR_MS ? '1' : '0',
    ttlReminder1: untilMs <= HOUR_MS ? '1' : '0',
    ttlSlack1: untilMs <= HOUR_MS ? '1' : '0',
    ttlOwnerEmail1: untilMs <= HOUR_MS ? '1' : '0',
  };
}
