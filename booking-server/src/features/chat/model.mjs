import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { ValidationError } from '../../errors.mjs';

/**
 * Pure rules for the chat feature: limits, text and settings checks, token hashing, bot rule matching,
 * business hours, and pruning. No I/O here, so every rule can be tested directly.
 */

export const FILE_NAME = 'chat.json';
export const VERSION = 1;
export const STATUSES = Object.freeze(['open', 'closed']);
export const LIMITS = Object.freeze({
  message: 2000,
  name: 100,
  email: 254,
  greeting: 500,
  offline: 500,
  rules: 50,
  keywords: 10,
  keyword: 40,
  answer: 1000,
  askEmailMax: 20,
  messages: 200, // per conversation; the oldest are dropped past this
  source: 2048, // bytes of JSON, same cap as lead sources
  after: 64,
});
export const DAY_MS = 86_400_000;
export const PRUNE_AFTER_MS = 180 * DAY_MS;

export const DEFAULT_GREETING = 'Hi, thanks for visiting. Ask us anything here and we will get back to you.';
export const DEFAULT_OFFLINE =
  'Thanks for your message. We are not online right now, but we will reply as soon as we can. Leave your email address if you would like a reply by email.';
export const ASK_EMAIL_MESSAGE = 'Could you leave your email address? Then we can follow up if we are not around when you need us.';

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const RULE_ID_RE = /^[a-z0-9-]{1,40}$/;
const DAY_INDEX = Object.freeze({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 });
const LABEL = Object.freeze({ visitor: 'Visitor', bot: 'Automatic reply', owner: 'Reply from us' });

/** Default bot settings for a fresh file. */
export function defaultSettings() {
  return {
    enabled: true,
    greeting: DEFAULT_GREETING,
    offlineMessage: DEFAULT_OFFLINE,
    askEmailAfter: 3,
    rules: [],
    businessHours: null,
  };
}

export function emptyData() {
  return { version: VERSION, settings: defaultSettings(), conversations: [] };
}

/**
 * Startup and pre-write check. Messages are shown in the startup error, so they carry no personal data.
 * @param {any} data
 */
export function validateData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
  if (data.version !== VERSION) throw new Error('unsupported version');
  if (!data.settings || typeof data.settings !== 'object' || !Array.isArray(data.settings.rules)) throw new Error('settings missing');
  if (!Array.isArray(data.conversations)) throw new Error('conversations must be a list');
  for (const conv of data.conversations) {
    if (typeof conv?.id !== 'string' || typeof conv.visitorTokenHash !== 'string') throw new Error('conversation without id or token hash');
    if (!STATUSES.includes(conv.status) || !Array.isArray(conv.messages)) throw new Error('conversation has an unknown status or no messages');
  }
}

/**
 * Trims and checks a text field. Control characters are removed. Too long is an error, not a cut,
 * so a visitor never sends a message that differs from what they typed.
 * @param {string} field
 * @param {unknown} value
 * @param {number} max
 * @param {{ required?: boolean, multiline?: boolean }} [opts]
 */
export function cleanText(field, value, max, { required = true, multiline = true } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  let out = value.replace(CONTROL_RE, '');
  out = multiline ? out.replace(/\r\n?/g, '\n').trim() : out.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (out.length > max) throw new ValidationError(`${field} must be ${max} characters or fewer`);
  if (required && out === '') throw new ValidationError(`${field} is required`);
  return out;
}

/** @param {unknown} value */
export function cleanEmail(value) {
  const email = cleanText('email', value, LIMITS.email, { multiline: false });
  if (!EMAIL_RE.test(email)) throw new ValidationError('email must be a valid email address');
  return email;
}

/** A random visitor token. Returned to the browser once and never stored. */
export function newToken() {
  return randomBytes(32).toString('base64url');
}

/** @param {string} token */
export function hashToken(token) {
  return createHash('sha256').update(String(token), 'utf8').digest('hex');
}

/**
 * Timing-safe check of a visitor token against the stored hash. Compares the digests, so the length of the
 * raw token cannot leak through timing either.
 * @param {{ visitorTokenHash: string }} conversation
 * @param {unknown} token
 */
export function tokenMatches(conversation, token) {
  if (typeof token !== 'string' || token.length === 0 || token.length > 128) return false;
  const a = Buffer.from(hashToken(token), 'hex');
  const b = Buffer.from(conversation.visitorTokenHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Checks and normalizes bot settings from the CRM. `previous` supplies any field the request leaves out.
 * @param {unknown} input
 * @param {ReturnType<typeof defaultSettings>} [previous]
 */
export function normalizeSettings(input, previous = defaultSettings()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('settings must be an object');
  const src = /** @type {Record<string, unknown>} */ (input);
  const pick = (key) => (src[key] === undefined ? previous[key] : src[key]);

  const enabled = pick('enabled');
  if (typeof enabled !== 'boolean') throw new ValidationError('enabled must be true or false');

  const greeting = cleanText('greeting', pick('greeting'), LIMITS.greeting, { required: false });
  const offlineMessage = cleanText('offlineMessage', pick('offlineMessage'), LIMITS.offline, { required: false });

  const askEmailAfter = pick('askEmailAfter');
  if (!Number.isInteger(askEmailAfter) || askEmailAfter < 0 || askEmailAfter > LIMITS.askEmailMax) {
    throw new ValidationError(`askEmailAfter must be a whole number from 0 to ${LIMITS.askEmailMax} (0 means never ask)`);
  }

  const rawRules = pick('rules');
  if (!Array.isArray(rawRules) || rawRules.length > LIMITS.rules) throw new ValidationError(`rules must be a list of up to ${LIMITS.rules} rules`);
  const seen = new Set();
  const rules = rawRules.map((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ValidationError('each rule must be an object');
    const rule = /** @type {Record<string, unknown>} */ (raw);
    if (!Array.isArray(rule.keywords) || rule.keywords.length < 1 || rule.keywords.length > LIMITS.keywords) {
      throw new ValidationError(`each rule needs 1 to ${LIMITS.keywords} keywords`);
    }
    const keywords = rule.keywords.map((k) => cleanText('keyword', k, LIMITS.keyword, { multiline: false }));
    const answer = cleanText('answer', rule.answer, LIMITS.answer);
    const active = rule.active === undefined ? true : rule.active;
    if (typeof active !== 'boolean') throw new ValidationError('rule active must be true or false');
    let id = typeof rule.id === 'string' && RULE_ID_RE.test(rule.id) ? rule.id : randomUUID();
    if (seen.has(id)) id = randomUUID();
    seen.add(id);
    return { id, keywords, answer, active };
  });

  return {
    enabled,
    greeting,
    offlineMessage,
    askEmailAfter,
    rules,
    businessHours: normalizeHours(pick('businessHours')),
  };
}

/** @param {unknown} hours */
function normalizeHours(hours) {
  if (hours === null || hours === undefined) return null;
  if (typeof hours !== 'object' || Array.isArray(hours)) throw new ValidationError('businessHours must be an object or null');
  const h = /** @type {Record<string, unknown>} */ (hours);
  if (!Array.isArray(h.days) || h.days.length < 1 || h.days.length > 7) throw new ValidationError('businessHours needs one to seven days');
  const days = [...new Set(h.days)].sort((a, b) => a - b);
  if (!days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) throw new ValidationError('businessHours days are 0 (Sun) to 6 (Sat)');
  if (typeof h.start !== 'string' || !TIME_RE.test(h.start) || typeof h.end !== 'string' || !TIME_RE.test(h.end)) {
    throw new ValidationError('businessHours start and end must be HH:MM');
  }
  if (h.start >= h.end) throw new ValidationError('businessHours end must be after start');
  return { days, start: h.start, end: h.end };
}

/**
 * True when `date` falls inside the hours, in the owner's time zone. No hours set means "not known to be open",
 * so the offline message applies.
 * @param {{ days: number[], start: string, end: string } | null} hours
 * @param {Date} date
 * @param {string} timeZone
 */
export function isWithinHours(hours, date, timeZone) {
  if (!hours) return false;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
    const day = DAY_INDEX[/** @type {keyof typeof DAY_INDEX} */ (get('weekday'))];
    const minutes = (Number(get('hour')) % 24) * 60 + Number(get('minute'));
    const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    return hours.days.includes(day) && minutes >= toMinutes(hours.start) && minutes < toMinutes(hours.end);
  } catch {
    return false;
  }
}

/** A whole-word pattern for one keyword: no letter or digit may touch either side of the match. */
function keywordPattern(keyword) {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
}

/** Whole-word, case-insensitive match. "price" matches "What's the price?" but not "pricey". */
export function keywordMatches(keyword, text) {
  return keywordPattern(keyword).test(text);
}

/**
 * The first active rule (in list order) with a keyword in the text, or null.
 * @param {{ id: string, keywords: string[], answer: string, active: boolean }[]} rules
 * @param {string} text
 */
export function matchRule(rules, text) {
  for (const rule of rules) {
    if (!rule.active) continue;
    if (rule.keywords.some((k) => keywordMatches(k, text))) return rule;
  }
  return null;
}

/** Visitor-facing copy of a stored message. */
export function publicMessage(message) {
  return { id: message.id, at: message.at, from: message.from, text: message.text };
}

/** Messages from the visitor since the owner last read the conversation. */
export function unreadCount(conversation) {
  const read = conversation.lastOwnerReadAt ? Date.parse(conversation.lastOwnerReadAt) : 0;
  return conversation.messages.filter((m) => m.from === 'visitor' && Date.parse(m.at) > read).length;
}

/**
 * Plain-text transcript for the CRM timeline. Keeps the newest text when it is longer than `max`.
 * @param {{ from: string, text: string }[]} messages
 * @param {number} [max]
 */
export function transcriptText(messages, max = 4000) {
  let text = messages.map((m) => `${LABEL[/** @type {keyof typeof LABEL} */ (m.from)] ?? 'Message'}: ${m.text}`).join('\n');
  if (text.length > max) text = `(earlier messages omitted)\n${text.slice(text.length - max)}`;
  return text;
}

/**
 * Keeps a source (attribution) object only when its JSON form is small enough. Otherwise null.
 * @param {unknown} source
 */
export function capSource(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  let json;
  try {
    json = JSON.stringify(source);
  } catch {
    return null;
  }
  return Buffer.byteLength(json) <= LIMITS.source ? JSON.parse(json) : null;
}

/**
 * Removes closed conversations whose last activity is older than 180 days. Mutates `data`. Returns the count.
 * @param {{ conversations: { status: string, lastActivityAt: string }[] }} data
 * @param {number} nowMs
 */
export function pruneClosed(data, nowMs) {
  const before = data.conversations.length;
  data.conversations = data.conversations.filter(
    (c) => !(c.status === 'closed' && nowMs - Date.parse(c.lastActivityAt) > PRUNE_AFTER_MS),
  );
  return before - data.conversations.length;
}
