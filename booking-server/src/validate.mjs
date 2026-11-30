import { ApiError, ValidationError } from './errors.mjs';

export const MAX_RANGE_DAYS = 31;
const DAY_MS = 86_400_000;
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/**
 * True when Intl accepts the IANA zone name.
 * @param {unknown} tz
 */
export function isValidTimezone(tz) {
  if (typeof tz !== 'string' || tz.length === 0 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** @param {unknown} value */
export function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 200 && EMAIL_RE.test(value);
}

/** @param {unknown} value */
export function isValidToken(value) {
  return typeof value === 'string' && TOKEN_RE.test(value);
}

/**
 * Removes control characters (except tab and newline) and trims.
 * @param {string} value
 */
export function cleanText(value) {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
}

/**
 * Reads a string field from a request body.
 * @param {Record<string, unknown>} body
 * @param {string} field
 * @param {{ min?: number, max: number, optional?: boolean }} rules
 */
function readString(body, field, { min = 0, max, optional = false, singleLine = false }) {
  const raw = body[field];
  if (raw === undefined || raw === null) {
    if (optional) return '';
    throw new ValidationError(`${field} is required`);
  }
  if (typeof raw !== 'string') throw new ValidationError(`${field} must be a string`);
  let value = cleanText(raw);
  // Single-line fields: line breaks and tabs become spaces, so they cannot inject into headers or Slack blocks.
  if (singleLine) value = value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (value.length === 0 && optional) return '';
  if (value.length < min) throw new ValidationError(`${field} is required`);
  if (value.length > max) throw new ValidationError(`${field} must be at most ${max} characters`);
  return value;
}

/**
 * Parses an ISO 8601 instant. A timezone designator (Z or +hh:mm) is required.
 * @param {unknown} value
 * @param {string} [field]
 * @returns {number} epoch milliseconds
 */
export function parseInstant(value, field = 'start') {
  if (typeof value !== 'string' || value.length > 40 || !INSTANT_RE.test(value)) {
    throw new ValidationError(`${field} must be an ISO 8601 date-time with a timezone, e.g. 2026-12-01T09:00:00Z`);
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new ValidationError(`${field} is not a valid date-time`);
  return ms;
}

/**
 * Parses YYYY-MM-DD as a UTC day start.
 * @param {unknown} value
 * @param {string} field
 * @returns {number} epoch ms of 00:00 UTC
 */
export function parseDateOnly(value, field) {
  const m = typeof value === 'string' ? DATE_RE.exec(value) : null;
  if (!m) throw new ValidationError(`${field} must be a date like 2026-12-01`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    throw new ValidationError(`${field} is not a real calendar date`);
  }
  return ms;
}

/**
 * Validates GET /slots query. `toMs` is exclusive (end of the `to` day, UTC).
 * @param {URLSearchParams} params
 * @returns {{ fromMs: number, toMs: number }}
 */
export function validateSlotsQuery(params) {
  const fromMs = parseDateOnly(params.get('from'), 'from');
  const toMs = parseDateOnly(params.get('to'), 'to') + DAY_MS;
  if (toMs <= fromMs) throw new ValidationError('to must be on or after from');
  if ((toMs - fromMs) / DAY_MS > MAX_RANGE_DAYS) {
    throw new ApiError(400, 'range_too_large', `The date range can be at most ${MAX_RANGE_DAYS} days`);
  }
  return { fromMs, toMs };
}

/**
 * Honeypot: any non-empty `hp` value marks the request as a bot.
 * @param {Record<string, unknown>} body
 */
export function isHoneypotTripped(body) {
  return body.hp !== undefined && body.hp !== null && String(body.hp).trim() !== '';
}

/** @param {unknown} body */
function requireObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Request body must be a JSON object');
  }
  return /** @type {Record<string, unknown>} */ (body);
}

/**
 * Validates POST /book.
 * @param {unknown} input
 */
export function validateBookInput(input) {
  const body = requireObject(input);
  const startMs = parseInstant(body.start, 'start');
  const name = readString(body, 'name', { min: 1, max: 100, singleLine: true });
  const email = readString(body, 'email', { min: 1, max: 200, singleLine: true });
  if (!isValidEmail(email)) throw new ValidationError('email must be a valid email address');
  const company = readString(body, 'company', { max: 150, optional: true, singleLine: true });
  const website = readString(body, 'website', { max: 200, optional: true, singleLine: true });
  const need = readString(body, 'need', { min: 1, max: 1000 });
  const timezone = readString(body, 'timezone', { min: 1, max: 64, singleLine: true });
  if (!isValidTimezone(timezone)) throw new ValidationError('timezone must be a valid IANA timezone, e.g. Europe/Berlin');
  return { startMs, name, email, company, website, need, timezone };
}

/**
 * Validates POST /manage. Token format is checked by the service so unknown tokens return 404.
 * @param {unknown} input
 * @returns {{ token: string }}
 */
export function validateManageInput(input) {
  const body = requireObject(input);
  return { token: readString(body, 'token', { min: 1, max: 200 }) };
}

/**
 * Validates POST /cancel.
 * @param {unknown} input
 * @returns {{ token: string, reason: string }}
 */
export function validateCancelInput(input) {
  const body = requireObject(input);
  const token = readString(body, 'token', { min: 1, max: 200 });
  const reason = readString(body, 'reason', { max: 500, optional: true });
  return { token, reason };
}

/**
 * Validates POST /reschedule.
 * @param {unknown} input
 * @returns {{ token: string, startMs: number }}
 */
export function validateRescheduleInput(input) {
  const body = requireObject(input);
  const token = readString(body, 'token', { min: 1, max: 200 });
  const startMs = parseInstant(body.start, 'start');
  return { token, startMs };
}
