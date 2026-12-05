/**
 * Campaign settings, read from process.env with safe parsing. A bad value falls back to the default and adds a
 * startup warning (the value itself is never logged). Out-of-range numbers are clamped.
 *
 *   CAMPAIGN_MAX_PER_HOUR          emails sent per rolling hour (default 30, 1..300)
 *   CAMPAIGN_SENDER_ADDRESS_LINE   postal address for the email footer (CAN-SPAM). Empty = sending is held.
 *   REVIEW_REQUEST_URL             https link to leave a review. Empty = review requests are off.
 *   REVIEW_REQUEST_DELAY_HOURS     hours after the call ends (default 2, 0..720)
 */

export const DEFAULT_MAX_PER_HOUR = 30;
export const MAX_PER_HOUR_RANGE = Object.freeze([1, 300]);
export const DEFAULT_REVIEW_DELAY_HOURS = 2;
export const REVIEW_DELAY_RANGE = Object.freeze([0, 720]);
export const ADDRESS_MAX = 300;

const CONTROL_RE = /[\u0000-\u001f\u007f]/g;

/**
 * @param {string | undefined} raw
 * @param {{ fallback: number, min: number, max: number }} range
 * @returns {{ value: number, ok: boolean }}
 */
export function parseWholeNumber(raw, { fallback, min, max }) {
  if (raw === undefined || String(raw).trim() === '') return { value: fallback, ok: true };
  const text = String(raw).trim();
  if (!/^-?\d+$/.test(text)) return { value: fallback, ok: false };
  const n = Number(text);
  if (n < min) return { value: min, ok: false };
  if (n > max) return { value: max, ok: false };
  return { value: n, ok: true };
}

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {{
 *   maxPerHour: number,
 *   senderAddressLine: string,
 *   reviewUrl: string,
 *   reviewDelayHours: number,
 *   warnings: string[],
 * }}
 */
export function readCampaignSettings(env = process.env) {
  /** @type {string[]} */
  const warnings = [];

  const maxParsed = parseWholeNumber(env.CAMPAIGN_MAX_PER_HOUR, { fallback: DEFAULT_MAX_PER_HOUR, min: MAX_PER_HOUR_RANGE[0], max: MAX_PER_HOUR_RANGE[1] });
  if (!maxParsed.ok) warnings.push(`CAMPAIGN_MAX_PER_HOUR must be a whole number from ${MAX_PER_HOUR_RANGE[0]} to ${MAX_PER_HOUR_RANGE[1]}; using ${maxParsed.value}`);

  const delayParsed = parseWholeNumber(env.REVIEW_REQUEST_DELAY_HOURS, { fallback: DEFAULT_REVIEW_DELAY_HOURS, min: REVIEW_DELAY_RANGE[0], max: REVIEW_DELAY_RANGE[1] });
  if (!delayParsed.ok) warnings.push(`REVIEW_REQUEST_DELAY_HOURS must be a whole number from ${REVIEW_DELAY_RANGE[0]} to ${REVIEW_DELAY_RANGE[1]}; using ${delayParsed.value}`);

  const senderAddressLine = String(env.CAMPAIGN_SENDER_ADDRESS_LINE ?? '').replace(CONTROL_RE, ' ').replace(/ {2,}/g, ' ').trim().slice(0, ADDRESS_MAX);
  if (!senderAddressLine) {
    warnings.push('CAMPAIGN_SENDER_ADDRESS_LINE is not set: campaign and review emails are held until a postal address is set (CAN-SPAM)');
  }

  let reviewUrl = String(env.REVIEW_REQUEST_URL ?? '').trim();
  if (reviewUrl) {
    try {
      const parsed = new URL(reviewUrl);
      if (parsed.protocol !== 'https:') throw new Error('not https');
    } catch {
      warnings.push('REVIEW_REQUEST_URL must be an https URL; review requests are off');
      reviewUrl = '';
    }
  }

  return {
    maxPerHour: maxParsed.value,
    senderAddressLine,
    reviewUrl,
    reviewDelayHours: delayParsed.value,
    warnings,
  };
}
