import { ApiError, ValidationError } from './errors.mjs';
import { DEFAULT_CALL_TYPE, isCallType } from './call-types.mjs';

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
 * Optional call type. Missing or empty means the intro call; anything unknown is refused, so a typo never books the wrong length.
 * @param {unknown} value
 */
export function parseCallType(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_CALL_TYPE;
  if (!isCallType(value)) throw new ValidationError('type must be intro or audit');
  return /** @type {'intro' | 'audit'} */ (value);
}

/**
 * Validates GET /slots query. `toMs` is exclusive (end of the `to` day, UTC).
 * @param {URLSearchParams} params
 * @returns {{ fromMs: number, toMs: number, type: 'intro' | 'audit' }}
 */
export function validateSlotsQuery(params) {
  const fromMs = parseDateOnly(params.get('from'), 'from');
  const toMs = parseDateOnly(params.get('to'), 'to') + DAY_MS;
  if (toMs <= fromMs) throw new ValidationError('to must be on or after from');
  if ((toMs - fromMs) / DAY_MS > MAX_RANGE_DAYS) {
    throw new ApiError(400, 'range_too_large', `The date range can be at most ${MAX_RANGE_DAYS} days`);
  }
  return { fromMs, toMs, type: parseCallType(params.get('type')) };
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

const SOURCE_PATH_MAX = 200;
const SOURCE_UTM_MAX = 100;
const SOURCE_PAGES_MAX = 10;
/** Stored source JSON must fit the Google private property limit (1024 characters) with headroom. */
export const SOURCE_JSON_MAX = 900;
const SOURCE_UTM_KEYS = ['source', 'medium', 'campaign', 'term', 'content'];
const SOURCE_CLICK_IDS = ['gclid', 'fbclid', 'msclkid'];
/** Free-form tags from the booking link: `from` (where the link was placed) and `ref` (campaign or partner tag). */
export const SOURCE_TAG_MAX = 100;

/**
 * Single-line text: control characters and line breaks removed, trimmed, cut to `max` characters.
 * Non-strings give ''.
 * @param {unknown} value
 * @param {number} max
 */
function sourceText(value, max) {
  if (typeof value !== 'string') return '';
  const text = cleanText(value).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  return Array.from(text).slice(0, max).join('');
}

/**
 * Visitor attribution from POST /book (sent by src/lib/attribution.ts). Only the known keys are read.
 * Malformed parts are dropped silently: attribution never rejects a booking. Returns null when nothing is left.
 * @param {unknown} raw
 * @returns {{ landing: string, referrer: string, bookFrom: string, from: string, ref: string, utm: Record<string, string>, clickId: string, pages: string[] } | null}
 */
export function normalizeSource(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const body = /** @type {Record<string, unknown>} */ (raw);
  const utmRaw = body.utm && typeof body.utm === 'object' && !Array.isArray(body.utm)
    ? /** @type {Record<string, unknown>} */ (body.utm)
    : {};
  /** @type {Record<string, string>} */
  const utm = {};
  for (const key of SOURCE_UTM_KEYS) {
    const value = sourceText(utmRaw[key], SOURCE_UTM_MAX);
    if (value) utm[key] = value;
  }
  const pages = Array.isArray(body.pages)
    ? body.pages.map((p) => sourceText(p, SOURCE_PATH_MAX)).filter(Boolean).slice(0, SOURCE_PAGES_MAX)
    : [];
  const clickId = SOURCE_CLICK_IDS.includes(/** @type {string} */ (body.clickId)) ? /** @type {string} */ (body.clickId) : '';
  const source = {
    landing: sourceText(body.landing, SOURCE_PATH_MAX),
    referrer: sourceText(body.referrer, SOURCE_PATH_MAX),
    bookFrom: sourceText(body.bookFrom, SOURCE_PATH_MAX),
    from: sourceText(body.from, SOURCE_TAG_MAX),
    ref: sourceText(body.ref, SOURCE_TAG_MAX),
    utm,
    clickId,
    pages,
  };
  const hasContent = source.landing || source.referrer || source.bookFrom || source.from || source.ref || clickId || pages.length || Object.keys(utm).length;
  return hasContent ? source : null;
}

/**
 * Compact JSON for the Google private property ttlSource. When too long, the oldest pages go first,
 * then utm, then the referrer, landing and bookFrom text, then the from and ref tags, so the result always
 * fits SOURCE_JSON_MAX.
 * @param {NonNullable<ReturnType<typeof normalizeSource>>} source
 * @returns {string}
 */
export function sourceToJson(source) {
  const s = { ...source, utm: { ...source.utm }, pages: [...source.pages] };
  const fits = () => JSON.stringify(s).length <= SOURCE_JSON_MAX;
  while (!fits() && s.pages.length) s.pages.shift();
  if (!fits()) s.utm = {};
  if (!fits()) {
    s.referrer = '';
    s.landing = '';
    s.bookFrom = '';
  }
  // Last resort: the two tags are at most 200 characters, so this never removes them in practice.
  if (!fits()) {
    s.from = '';
    s.ref = '';
  }
  return JSON.stringify(s);
}

/**
 * Reads a stored source: a JSON string (Google private property) or an object (file store).
 * Anything invalid gives null, so old or damaged records still load.
 * @param {unknown} raw
 */
export function parseStoredSource(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return normalizeSource(value);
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
  const type = parseCallType(body.type);
  const source = normalizeSource(body.source);
  return source
    ? { startMs, name, email, company, website, need, timezone, type, source }
    : { startMs, name, email, company, website, need, timezone, type };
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
