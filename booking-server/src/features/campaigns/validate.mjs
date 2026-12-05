import { ApiError } from '../../errors.mjs';
import { STATUSES } from '../../crm/store.mjs';
import { oneLine } from './render.mjs';

/**
 * Input checks for the CRM campaign routes. Each returns clean values or throws ApiError 400 (invalid_input).
 * Messages are safe to show: they never echo a submitted value.
 */

export const TRIGGERS = Object.freeze(['booking', 'form', 'chat', 'contact', 'tag', 'manual']);
/** Sequence trigger -> the timeline event that must be the lead's first real event (after 'created'). */
export const TRIGGER_EVENT = Object.freeze({
  booking: 'booking.booked',
  form: 'form.submitted',
  chat: 'chat.started',
  contact: 'contact.message',
});
export const MAX_STEPS = 10;
export const MAX_DELAY_DAYS = 365;
export const MAX_TAGS = 20;
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

/** @param {string} message */
export const invalid = (message) => new ApiError(400, 'invalid_input', message);

/** @param {unknown} body */
export function requireObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('Request body must be an object.');
  return /** @type {Record<string, any>} */ (body);
}

/**
 * @param {unknown} value
 * @param {string} field
 * @param {number} max
 * @param {{ required?: boolean }} [opts]
 */
export function cleanText(value, field, max, { required = true } = {}) {
  if (value !== undefined && value !== null && typeof value !== 'string') throw invalid(`${field} must be text.`);
  const text = oneLine(value ?? '', max);
  if (required && !text) throw invalid(`${field} is required.`);
  return text;
}

/** @param {unknown} value */
export function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim() : '';
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) throw invalid('Enter a valid email address.');
  return email.toLowerCase();
}

/** Multi-line body text (templates): line endings normalised, control characters removed. Length is checked by templateProblems. */
export function cleanBody(value) {
  if (typeof value !== 'string') throw invalid('Body must be text.');
  return value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
}

/**
 * @param {unknown} value
 * @returns {string | null} ISO instant, or null when empty
 */
export function cleanDateTime(value) {
  if (value === undefined || value === null || value === '') return null;
  const ms = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Date.parse(String(value));
  if (!Number.isFinite(ms)) throw invalid('Enter a valid date.');
  return new Date(ms).toISOString();
}

/**
 * Segment: statuses (any of the lead statuses, empty = all), tags (lead has any of them), createdAfter (optional).
 * @param {unknown} input
 * @returns {{ statuses: string[], tags: string[], createdAfter: string | null }}
 */
export function cleanSegment(input) {
  const seg = input && typeof input === 'object' && !Array.isArray(input) ? /** @type {Record<string, any>} */ (input) : {};
  const statuses = Array.isArray(seg.statuses) ? seg.statuses : [];
  for (const s of statuses) {
    if (!STATUSES.includes(s)) throw invalid(`Status must be one of: ${STATUSES.join(', ')}.`);
  }
  const rawTags = Array.isArray(seg.tags) ? seg.tags : [];
  if (rawTags.length > MAX_TAGS) throw invalid(`Use at most ${MAX_TAGS} tags in a segment.`);
  const tags = [];
  const seen = new Set();
  for (const raw of rawTags) {
    const tag = cleanText(raw, 'Tag', 40, { required: false });
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return {
    statuses: [...new Set(statuses)],
    tags,
    createdAfter: cleanDateTime(seg.createdAfter),
  };
}

/** @param {unknown} trigger @param {unknown} triggerTag */
export function cleanTrigger(trigger, triggerTag) {
  if (!TRIGGERS.includes(/** @type {string} */ (trigger))) throw invalid(`Trigger must be one of: ${TRIGGERS.join(', ')}.`);
  if (trigger === 'tag') {
    const tag = cleanText(triggerTag, 'Tag', 40);
    return { trigger, triggerTag: tag.toLowerCase() };
  }
  return { trigger, triggerTag: null };
}

/**
 * Steps of a sequence. delayDays is the wait after the previous step (or after enrolment for the first step).
 * @param {unknown} steps
 * @returns {{ delayDays: number, templateId: string }[]}
 */
export function cleanSteps(steps) {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_STEPS) {
    throw invalid(`A sequence needs 1 to ${MAX_STEPS} steps.`);
  }
  return steps.map((step) => {
    const s = requireObject(step);
    const delayDays = typeof s.delayDays === 'number' ? s.delayDays : Number(s.delayDays);
    if (!Number.isInteger(delayDays) || delayDays < 0 || delayDays > MAX_DELAY_DAYS) {
      throw invalid(`Each step's delay must be a whole number of days from 0 to ${MAX_DELAY_DAYS}.`);
    }
    if (typeof s.templateId !== 'string' || !s.templateId) throw invalid('Each step needs a template.');
    return { delayDays, templateId: s.templateId };
  });
}
