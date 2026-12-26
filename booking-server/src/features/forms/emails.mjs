import { escapeHtml } from '../../templates.mjs';
import { displayValue } from './model.mjs';

/**
 * Emails for a form submission: the owner notification and the optional auto-reply. Every visitor value is
 * HTML-escaped. The notification shows the visitor's email as a mailto link. Neither email sets a reply-to
 * (the mail transport cannot send one), so replying may not reach the visitor: the owner copies the address.
 */

/** Escaped text with line breaks kept. */
const htmlLines = (text) => escapeHtml(text).replace(/\n/g, '<br>');

/** Single line for an email subject: no line breaks, capped. */
const subjectLine = (value, max = 150) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max);

/**
 * @param {{ title: string, fields: any[] }} form
 * @param {Record<string, unknown>} values
 * @param {{ email: string, at: string }} info
 */
export function renderOwnerEmail(form, values, { email, at }) {
  const rows = form.fields
    .map((field) => ({ label: field.label, value: displayValue(field, values[field.id]) }))
    .filter((row) => row.value !== '');
  const subject = subjectLine(`New submission: ${form.title}`);
  const table = rows
    .map((row) => `<tr><th align="left" valign="top" style="padding:4px 12px 4px 0;">${escapeHtml(row.label)}</th><td valign="top" style="padding:4px 0;">${htmlLines(row.value)}</td></tr>`)
    .join('');
  const emailLine = email
    ? `<p>Visitor email: <a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></p>`
    : '';
  const html = [
    `<p>A new submission came in through <strong>${escapeHtml(form.title)}</strong>.</p>`,
    `<table cellpadding="0" cellspacing="0">${table}</table>`,
    emailLine,
    `<p style="color:#666;font-size:12px;">Submitted ${escapeHtml(at)}. It is also on the lead in the CRM.</p>`,
  ].join('\n');
  const text = [
    `A new submission came in through ${form.title}.`,
    '',
    ...rows.map((row) => `${row.label}: ${row.value}`),
    '',
    ...(email ? [`Visitor email: ${email}`] : []),
    `Submitted ${at}. It is also on the lead in the CRM.`,
  ].join('\n');
  return { subject, html, text };
}

/**
 * @param {{ title: string, autoReply: { subject: string, body: string } }} form
 */
export function renderAutoReply(form) {
  const subject = subjectLine(form.autoReply.subject);
  return {
    subject,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;">${htmlLines(form.autoReply.body)}</div>`,
    text: form.autoReply.body,
  };
}
