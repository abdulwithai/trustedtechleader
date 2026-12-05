/**
 * Merge fields and email rendering. Every value is HTML-escaped, and the template's own text is escaped too,
 * so a merge value can never add markup. Plain text is produced from the same template without escaping.
 */

export const MERGE_FIELDS = Object.freeze(['name', 'firstName', 'company']);
const MERGE_RE = /\{\{\s*([A-Za-z]+)\s*\}\}/g;
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
export const SUBJECT_MAX = 200;
export const BODY_MAX = 10_000;

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Single-line text: control characters removed, whitespace collapsed. */
export function oneLine(value, max) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Merge values for one lead. name is '' when empty (leads always have a name); firstName falls back to 'there'.
 * @param {{ name?: string, company?: string }} lead
 * @returns {Record<'name' | 'firstName' | 'company', string>}
 */
export function mergeValues(lead = {}) {
  const name = oneLine(lead.name, 200);
  const firstName = name.split(' ')[0] || 'there';
  return { name, firstName, company: oneLine(lead.company, 200) };
}

/**
 * Merge fields used in a text that are not supported. Empty array when the text is fine.
 * @param {unknown} text
 * @returns {string[]}
 */
export function unknownMergeFields(text) {
  const unknown = new Set();
  for (const match of String(text ?? '').matchAll(MERGE_RE)) {
    if (!MERGE_FIELDS.includes(match[1])) unknown.add(match[1]);
  }
  return [...unknown];
}

/**
 * Template text with merge values. Escaped when html is true; plain text otherwise.
 * @param {unknown} text
 * @param {Record<string, string>} values
 * @param {{ html?: boolean }} [opts]
 */
export function renderInline(text, values, { html = false } = {}) {
  const src = String(text ?? '');
  const out = [];
  let last = 0;
  for (const match of src.matchAll(MERGE_RE)) {
    const literal = src.slice(last, match.index);
    out.push(html ? escapeHtml(literal) : literal);
    const value = values[match[1]] ?? '';
    out.push(html ? escapeHtml(value) : value);
    last = match.index + match[0].length;
  }
  const rest = src.slice(last);
  out.push(html ? escapeHtml(rest) : rest);
  return out.join('');
}

/** Paragraphs are separated by blank lines; single line breaks inside a paragraph become <br>. */
function paragraphsOf(body) {
  return String(body ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * Builds the email parts for one recipient. The footer always has the unsubscribe link and the postal address.
 * @param {{ body: string, subject: string, values: Record<string, string>, unsubscribeUrl: string, address: string }} input
 * @returns {{ subject: string, html: string, text: string }}
 */
export function renderEmail({ body, subject, values, unsubscribeUrl, address }) {
  if (!address) throw new Error('A postal address is required to render campaign email');
  const paragraphs = paragraphsOf(body);
  const htmlBody = paragraphs
    .map((p) => `<p>${p.split('\n').map((line) => renderInline(line, values, { html: true })).join('<br>')}</p>`)
    .join('\n');
  const textBody = paragraphs.map((p) => renderInline(p, values)).join('\n\n');
  const url = escapeHtml(unsubscribeUrl);
  const html = [
    '<!doctype html>',
    '<html><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a">',
    htmlBody,
    '<hr style="border:none;border-top:1px solid #ddd;margin:24px 0">',
    '<p style="font-size:12px;color:#555">You are receiving this because you contacted TrustedTechLeader. ',
    `To stop receiving these emails, <a href="${url}">unsubscribe</a>.</p>`,
    `<p style="font-size:12px;color:#555">${escapeHtml(address)}</p>`,
    '</body></html>',
  ].join('\n');
  const text = [
    textBody,
    '',
    '--',
    'You are receiving this because you contacted TrustedTechLeader.',
    `To stop receiving these emails, unsubscribe here: ${unsubscribeUrl}`,
    address,
  ].join('\n');
  return { subject: renderInline(oneLine(subject, SUBJECT_MAX), values).slice(0, SUBJECT_MAX), html, text };
}

/**
 * Problems with a template's subject and body (empty array when valid).
 * @param {{ subject: string, body: string }} template
 * @returns {string[]}
 */
export function templateProblems({ subject, body }) {
  const problems = [];
  const bad = [...new Set([...unknownMergeFields(subject), ...unknownMergeFields(body)])];
  if (bad.length) {
    problems.push(`Unknown merge field${bad.length > 1 ? 's' : ''}: ${bad.map((f) => `{{${f}}}`).join(', ')}. Use {{name}}, {{firstName}} or {{company}}.`);
  }
  if (String(subject ?? '').length > SUBJECT_MAX) problems.push(`Subject must be ${SUBJECT_MAX} characters or fewer.`);
  if (String(body ?? '').length > BODY_MAX) problems.push(`Body must be ${BODY_MAX} characters or fewer.`);
  return problems;
}
