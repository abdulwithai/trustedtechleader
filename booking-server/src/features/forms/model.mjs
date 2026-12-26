import { ValidationError } from '../../errors.mjs';

/**
 * Forms feature: pure rules. Form definitions, visitor submissions, the public (rendering) view, lead text,
 * CSV export and the owner and auto-reply emails. No I/O here, so every rule can be tested directly.
 */

export const FIELD_TYPES = Object.freeze(['text', 'email', 'phone', 'textarea', 'select', 'checkbox', 'number', 'date']);
const TEXT_TYPES = Object.freeze(['text', 'email', 'phone', 'textarea']);
export const SUBMISSIONS_PER_FORM = 5000;
export const MAX_FORMS = 200;
export const MAX_FIELDS = 20;
export const MAX_OPTIONS = 50;
export const SOURCE_JSON_MAX = 2048;
export const SLUG_MAX = 60;
export const DEFAULT_SUCCESS = 'Thanks, we have your details and will be in touch.';
export const DEFAULT_SUBMIT = 'Send';
/** Largest maxLength an owner may set, per text type. */
const CAPS = Object.freeze({ text: 500, textarea: 2000, email: 254, phone: 40 });
/** maxLength when the owner leaves it blank. */
const DEFAULTS = Object.freeze({ text: 200, textarea: 2000, email: 254, phone: 40 });

/** A new field id: "f" and eight hex characters. */
const newFieldId = (randomHex) => `f${randomHex(4)}`;

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
export const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const FIELD_ID_RE = /^[a-z][a-z0-9_]{0,39}$/;
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const PHONE_RE = /^\+?[0-9 ()\-.]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** @param {unknown} value */
export const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Cleans a text value: strips control characters, trims, and (single-line) collapses line breaks.
 * Throws a ValidationError when required and empty, or longer than max.
 * @param {unknown} value
 * @param {number} max
 * @param {string} label
 * @param {{ multiline?: boolean, required?: boolean }} [opts]
 */
export function cleanText(value, max, label, { multiline = false, required = false } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new ValidationError(`${label} must be text`);
  let out = value.replace(CONTROL_RE, '');
  out = multiline ? out.replace(/\r\n?/g, '\n').trim() : out.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (!out && required) throw new ValidationError(`${label} is required`);
  if (out.length > max) throw new ValidationError(`${label} must be at most ${max} characters`);
  return out;
}

/**
 * A redirect after submit: an https address, or a path on this site. Never "//host" or "/\host",
 * which browsers read as another site.
 * @param {string} redirect
 */
export function isAllowedRedirect(redirect) {
  if (/\s/.test(redirect)) return false;
  if (redirect.startsWith('/')) return !/^\/[/\\]/.test(redirect);
  try {
    return new URL(redirect).protocol === 'https:';
  } catch {
    return false;
  }
}

/** @param {unknown} value */
export function normalizeSlug(value) {
  const slug = cleanText(value, SLUG_MAX, 'slug', { required: true }).toLowerCase();
  if (!SLUG_RE.test(slug)) {
    throw new ValidationError('slug must use lowercase letters, numbers and hyphens (1 to 60 characters, not starting or ending with a hyphen)');
  }
  return slug;
}

/**
 * Validates one field. The id is returned as given (null when absent); normalizeForm fills it in.
 * @param {unknown} raw
 * @param {number} index zero-based, for messages
 * @param {Set<string>} seenIds
 */
function normalizeField(raw, index, seenIds) {
  const n = index + 1;
  if (!isPlainObject(raw)) throw new ValidationError(`Field ${n} must be an object`);
  const source = /** @type {Record<string, unknown>} */ (raw);
  const type = source.type;
  if (typeof type !== 'string' || !FIELD_TYPES.includes(type)) {
    throw new ValidationError(`Field ${n} type must be one of: ${FIELD_TYPES.join(', ')}`);
  }
  const label = cleanText(source.label, 120, `Field ${n} label`, { required: true });
  let id = null;
  if (source.id !== undefined && source.id !== null && source.id !== '') {
    if (typeof source.id !== 'string' || !FIELD_ID_RE.test(source.id)) throw new ValidationError(`Field "${label}" has an invalid id`);
    if (seenIds.has(source.id)) throw new ValidationError(`Field "${label}" has a duplicate id`);
    seenIds.add(source.id);
    id = source.id;
  }
  // An email field identifies the lead, so it is always required.
  const required = type === 'email' ? true : source.required === true;
  const placeholder = cleanText(source.placeholder, 120, `Field "${label}" placeholder`);

  /** @type {string[]} */
  let options = [];
  if (type === 'select') {
    const list = Array.isArray(source.options)
      ? source.options
      : typeof source.options === 'string' ? source.options.split(/\r?\n/) : [];
    if (list.length > MAX_OPTIONS) throw new ValidationError(`Field "${label}" can have at most ${MAX_OPTIONS} options`);
    for (const option of list) {
      const text = cleanText(option, 120, `An option of "${label}"`);
      if (text && !options.includes(text)) options.push(text);
    }
    if (options.length === 0) throw new ValidationError(`Dropdown "${label}" needs at least one option`);
  }

  /** @type {number | null} */
  let maxLength = null;
  if (TEXT_TYPES.includes(type)) {
    const requested = source.maxLength;
    if (requested === undefined || requested === null || requested === '') {
      maxLength = DEFAULTS[/** @type {keyof typeof DEFAULTS} */ (type)];
    } else {
      const cap = CAPS[/** @type {keyof typeof CAPS} */ (type)];
      maxLength = Number(requested);
      if (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > cap) {
        throw new ValidationError(`Field "${label}" maximum length must be a whole number from 1 to ${cap}`);
      }
    }
  }

  return { id, type, label, required, placeholder, options, maxLength };
}

/**
 * Validates a form definition (create or update). Returns the cleaned definition, without slug, id or
 * timestamps (the caller owns those). Missing field ids are filled from `randomHex`.
 * @param {unknown} input
 * @param {{ randomHex: (bytes: number) => string }} opts
 */
export function normalizeForm(input, { randomHex }) {
  if (!isPlainObject(input)) throw new ValidationError('Request body must be a JSON object');
  const body = /** @type {Record<string, unknown>} */ (input);
  const title = cleanText(body.title, 120, 'Title', { required: true });
  const description = cleanText(body.description, 500, 'Description', { multiline: true });
  const submitLabel = cleanText(body.submitLabel, 40, 'Button label') || DEFAULT_SUBMIT;
  const successMessage = cleanText(body.successMessage, 300, 'Success message', { multiline: true }) || DEFAULT_SUCCESS;

  if (!Array.isArray(body.fields) || body.fields.length === 0) throw new ValidationError('fields must be a list with at least one field');
  if (body.fields.length > MAX_FIELDS) throw new ValidationError(`A form can have at most ${MAX_FIELDS} fields`);
  const seen = new Set();
  const fields = body.fields.map((raw, i) => normalizeField(raw, i, seen));
  for (const field of fields) {
    if (field.id === null) {
      field.id = newFieldId(randomHex);
      // A collision needs a 1 in 4 billion draw; refusing is simpler than retrying.
      if (seen.has(field.id)) throw new ValidationError('Could not create a field id. Save the form again.');
      seen.add(field.id);
    }
  }

  const emails = fields.filter((f) => f.type === 'email').length;
  if (emails > 1) throw new ValidationError('A form can have at most one email field');
  const active = body.active === true;
  if (active && emails !== 1) {
    throw new ValidationError('An active form needs exactly one email field (it identifies the lead). Add one, or save the form as inactive.');
  }

  const ar = isPlainObject(body.autoReply) ? /** @type {Record<string, unknown>} */ (body.autoReply) : {};
  const autoReply = {
    enabled: ar.enabled === true,
    subject: cleanText(ar.subject, 150, 'Auto-reply subject'),
    body: cleanText(ar.body, 5000, 'Auto-reply message', { multiline: true }),
  };
  if (autoReply.enabled) {
    if (emails !== 1) throw new ValidationError('The auto-reply needs an email field on the form');
    if (!autoReply.subject) throw new ValidationError('Auto-reply subject is required when the auto-reply is on');
    if (!autoReply.body) throw new ValidationError('Auto-reply message is required when the auto-reply is on');
  }

  const redirect = cleanText(body.redirectUrl, 500, 'Redirect URL');
  if (redirect && !isAllowedRedirect(redirect)) {
    throw new ValidationError('Redirect URL must be an https address or a path on this site, such as /thank-you/');
  }

  return {
    title,
    description,
    submitLabel,
    successMessage,
    fields: /** @type {Array<ReturnType<typeof normalizeField>>} */ (fields),
    notifyOwner: body.notifyOwner !== false,
    autoReply,
    redirectUrl: redirect || null,
    active,
  };
}

/**
 * What the public page needs to render a form. Nothing internal (no notify settings, no auto-reply text).
 * @param {{ slug: string, title: string, description: string, submitLabel: string, successMessage: string, redirectUrl: string | null, fields: any[] }} form
 */
export function publicForm(form) {
  return {
    slug: form.slug,
    title: form.title,
    description: form.description,
    submitLabel: form.submitLabel,
    successMessage: form.successMessage,
    redirectUrl: form.redirectUrl,
    fields: form.fields.map((f) => ({
      id: f.id,
      type: f.type,
      label: f.label,
      required: f.required,
      placeholder: f.placeholder,
      options: f.options,
      maxLength: f.maxLength,
    })),
  };
}

/**
 * One submitted value, checked against its field. Returns the value to store.
 * @param {any} field
 * @param {unknown} raw
 */
function normalizeValue(field, raw) {
  const name = field.label;
  if (field.type === 'checkbox') {
    let checked;
    if (raw === undefined || raw === null || raw === '') checked = false;
    else if (typeof raw === 'boolean') checked = raw;
    else if (raw === 'true' || raw === 'false') checked = raw === 'true';
    else throw new ValidationError(`${name} must be checked or unchecked`);
    if (field.required && !checked) throw new ValidationError(`${name} must be checked`);
    return checked;
  }
  if (field.type === 'number') {
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      if (field.required) throw new ValidationError(`${name} is required`);
      return null;
    }
    const isNumeric = typeof raw === 'string' && /^-?\d+(\.\d+)?$/.test(raw.trim());
    const n = typeof raw === 'number' ? raw : isNumeric ? Number(raw.trim()) : NaN;
    if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw new ValidationError(`${name} must be a number`);
    return n;
  }
  const max = field.maxLength ?? DEFAULTS[/** @type {keyof typeof DEFAULTS} */ (field.type)] ?? 200;
  const value = cleanText(raw, max, name, { multiline: field.type === 'textarea' });
  if (!value) {
    if (field.required) throw new ValidationError(`${name} is required`);
    return '';
  }
  if (field.type === 'email' && !EMAIL_RE.test(value)) throw new ValidationError(`${name} must be a valid email address`);
  if (field.type === 'phone') {
    const digits = value.replace(/\D/g, '').length;
    if (!PHONE_RE.test(value) || digits < 7 || digits > 15) throw new ValidationError(`${name} must be a phone number`);
  }
  if (field.type === 'date') {
    const probe = new Date(`${value}T00:00:00Z`);
    if (!DATE_RE.test(value) || Number.isNaN(probe.getTime()) || probe.toISOString().slice(0, 10) !== value) {
      throw new ValidationError(`${name} must be a valid date (YYYY-MM-DD)`);
    }
  }
  if (field.type === 'select' && !field.options.includes(value)) throw new ValidationError(`${name} must be one of the listed options`);
  return value;
}

/**
 * Checks every submitted value against the form and returns { fieldId: value }. Problems are reported
 * together (up to five) so the visitor can fix them in one go.
 * @param {{ fields: any[] }} form
 * @param {unknown} values
 * @returns {Record<string, unknown>}
 */
export function normalizeValues(form, values) {
  if (!isPlainObject(values)) throw new ValidationError('values must be an object');
  const input = /** @type {Record<string, unknown>} */ (values);
  /** @type {Record<string, unknown>} */
  const out = {};
  /** @type {string[]} */
  const problems = [];
  for (const field of form.fields) {
    try {
      out[field.id] = normalizeValue(field, input[field.id]);
    } catch (err) {
      if (err instanceof ValidationError) problems.push(err.message);
      else throw err;
    }
  }
  if (problems.length) throw new ValidationError(problems.slice(0, 5).join(' '));
  return out;
}

/**
 * Lead details from the form's fields: the email field, and name, company and phone found by label or type.
 * @param {{ fields: any[] }} form
 * @param {Record<string, unknown>} values
 */
export function leadFields(form, values) {
  const text = (/** @type {any} */ field) => (field && typeof values[field.id] === 'string' ? /** @type {string} */ (values[field.id]) : '');
  const emailField = form.fields.find((f) => f.type === 'email');
  const companyField = form.fields.find((f) => f.type === 'text' && /company|business|organi[sz]ation/i.test(f.label));
  const nameField = form.fields.find((f) => f.type === 'text' && /\bname\b/i.test(f.label) && f !== companyField);
  const phoneField = form.fields.find((f) => f.type === 'phone');
  return {
    email: text(emailField),
    name: text(nameField).slice(0, 200),
    company: text(companyField).slice(0, 200),
    phone: text(phoneField).slice(0, 50),
  };
}

/**
 * Text of one answer for display and CSV: checkboxes read Yes or No, unanswered reads empty.
 * @param {any} field
 * @param {unknown} value
 */
export function displayValue(field, value) {
  if (field.type === 'checkbox') return value ? 'Yes' : 'No';
  if (value === null || value === undefined || value === '') return '';
  return String(value);
}

/**
 * Timeline text for the lead: the form title, then each answer on its own line. Capped for the lead store.
 * @param {{ title: string, fields: any[] }} form
 * @param {Record<string, unknown>} values
 */
export function leadText(form, values) {
  const lines = [`Form: ${form.title}`];
  for (const field of form.fields) {
    const shown = displayValue(field, values[field.id]);
    if (shown) lines.push(`${field.label}: ${shown}`);
  }
  return lines.join('\n').slice(0, 4000);
}

/**
 * Keeps at most SUBMISSIONS_PER_FORM submissions for one form. The oldest go first (the list is in arrival order).
 * @param {any[]} submissions
 * @param {string} formId
 * @returns {any[]}
 */
export function capSubmissions(submissions, formId) {
  const mine = submissions.filter((s) => s.formId === formId);
  if (mine.length <= SUBMISSIONS_PER_FORM) return submissions;
  const drop = new Set(mine.slice(0, mine.length - SUBMISSIONS_PER_FORM).map((s) => s.id));
  return submissions.filter((s) => !drop.has(s.id));
}

/** Keeps the source object only when its JSON form fits SOURCE_JSON_MAX bytes. */
export function fitSource(source) {
  if (!isPlainObject(source)) return null;
  return Buffer.byteLength(JSON.stringify(source)) <= SOURCE_JSON_MAX ? source : null;
}
