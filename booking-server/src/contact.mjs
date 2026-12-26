import { ValidationError } from './errors.mjs';
import { cleanText } from './validate.mjs';
import { escapeHtml, oneLine, plainAddress, slackText, SLACK_FIELD_MAX, SLACK_SECTION_MAX, SLACK_TEXT_MAX } from './templates.mjs';

/**
 * Contact form (POST /api/booking/contact). Submissions go to Slack and to the owner notification emails; nothing is stored.
 */

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const EMAIL_MAX = 254;

/**
 * Reads a string field. Control characters are removed; single-line fields have line breaks collapsed.
 * @param {Record<string, unknown>} body
 * @param {string} field
 * @param {{ min?: number, max: number, required?: boolean, singleLine?: boolean }} rules
 * @returns {string}
 */
function readField(body, field, { min = 0, max, required = false, singleLine = false }) {
  const raw = body[field];
  if (raw === undefined || raw === null) {
    if (required) throw new ValidationError(`${field} is required`);
    return '';
  }
  if (typeof raw !== 'string') throw new ValidationError(`${field} must be a string`);
  let value = cleanText(raw);
  if (singleLine) value = value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (value.length === 0) {
    if (required) throw new ValidationError(`${field} is required`);
    return '';
  }
  if (value.length < min) throw new ValidationError(`${field} must be at least ${min} characters`);
  if (value.length > max) throw new ValidationError(`${field} must be at most ${max} characters`);
  return value;
}

/**
 * Validates POST /contact.
 * @param {unknown} input
 * @returns {{ name: string, email: string, phone: string, company: string, message: string }}
 */
export function validateContactInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Request body must be a JSON object');
  }
  const body = /** @type {Record<string, unknown>} */ (input);
  const name = readField(body, 'name', { min: 2, max: 100, required: true, singleLine: true });
  const email = readField(body, 'email', { max: EMAIL_MAX, required: true, singleLine: true });
  if (!EMAIL_RE.test(email)) throw new ValidationError('email must be a valid email address');
  const phone = readField(body, 'phone', { max: 40, singleLine: true });
  const company = readField(body, 'company', { max: 120, singleLine: true });
  const message = readField(body, 'message', { min: 10, max: 2000, required: true });
  if (body.consent !== true) throw new ValidationError('consent is required');
  return { name, email, phone, company, message };
}

/**
 * Slack payload ({ text, blocks }) for a contact form message. Every visitor value is escaped for
 * Slack mrkdwn, so it cannot mention channels or users, or create links.
 * @param {ReturnType<typeof validateContactInput>} data
 */
export function renderContactSlack(data) {
  const name = slackText(oneLine(data.name), 300);
  const company = slackText(oneLine(data.company), 300);
  const headline = `:incoming_envelope: New contact form message: *${name}*${company ? ` (${company})` : ''}`;

  const fields = [
    ['Name', data.name],
    ['Email', data.email],
    ['Phone', data.phone],
    ['Company', data.company],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `*${label}:*\n${slackText(oneLine(value), SLACK_FIELD_MAX - 40)}`);

  const blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: headline } },
    { type: 'section', fields: fields.slice(0, 10).map((text) => ({ type: 'mrkdwn', text })) },
    { type: 'section', text: { type: 'mrkdwn', text: `*Message:*\n${slackText(data.message, SLACK_SECTION_MAX - 40)}` } },
  ];

  return {
    text: slackText(oneLine(`New contact form message from ${data.name}`), SLACK_TEXT_MAX),
    blocks,
  };
}

/**
 * Plain-text + HTML email for a contact form message, sent to the owner notification addresses.
 * Every visitor value is HTML-escaped. Single-line fields are collapsed so they cannot break headers or layout.
 * @param {ReturnType<typeof validateContactInput>} data
 */
export function renderContactEmail(data) {
  const subject = oneLine(`New contact form message from ${data.name}`).slice(0, 200);
  const rows = [
    ['Name', data.name],
    ['Email', data.email],
    ['Phone', data.phone],
    ['Company', data.company],
  ].filter(([, value]) => value);
  // Replies to this email are not reliable over every transport (Zoho Mail has no reply-to), so the address is shown as a link.
  const mail = plainAddress(data.email);
  const text = [
    'New contact form message',
    '',
    ...rows.map(([label, value]) => `${label}: ${oneLine(value)}`),
    '',
    'Message:',
    data.message,
    ...(mail ? ['', `Email them at ${mail}`] : []),
  ].join(String.fromCharCode(10));
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;">',
    '<h2 style="margin:0 0 12px;font-size:18px;">New contact form message</h2>',
    ...rows.map(([label, value]) => `<p style="margin:4px 0;"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(oneLine(value))}</p>`),
    `<p style="margin:16px 0 4px;"><strong>Message:</strong></p>`,
    `<p style="margin:0;white-space:pre-wrap;">${escapeHtml(data.message)}</p>`,
    mail
      ? `<p style="margin:16px 0 0;font-size:16px;"><a href="mailto:${escapeHtml(mail)}" style="color:#1d4ed8;font-weight:bold;">Email them at ${escapeHtml(mail)}</a></p>`
      : '',
    '</div>',
  ].join(String.fromCharCode(10));
  return { subject, text, html };
}
