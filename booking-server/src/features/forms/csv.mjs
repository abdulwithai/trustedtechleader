import { displayValue } from './model.mjs';

/**
 * CSV for a form's submissions (RFC 4180 quoting, CRLF line ends). Cells that a spreadsheet would read as a
 * formula (leading = + - @ tab or CR) get a leading apostrophe, so a visitor cannot run a formula on the
 * owner's machine. Plain phone-style numbers such as "+1 555 0100" are left alone.
 */

/** A formula starts with = + - @ (after optional blanks), or the cell starts with a tab or carriage return. */
const FORMULA_START = /^([\t\r\n ]*[=+\-@]|[\t\r])/;
const PLAIN_NUMBER = /^\+?[0-9 ()\-.]{3,}$/;

/** @param {unknown} value */
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let out = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (FORMULA_START.test(out) && !PLAIN_NUMBER.test(out)) out = `'${out}`;
  return /[",\r\n]/.test(out) ? `"${out.replace(/"/g, '""')}"` : out;
}

/**
 * @param {{ fields: Array<{ id: string, label: string, type: string }> }} form
 * @param {Array<{ at: string, values: Record<string, unknown>, leadId: string | null, source: { landing?: string } | null }>} submissions
 *   in arrival order (oldest first)
 * @returns {string}
 */
export function submissionsCsv(form, submissions) {
  const header = ['Submitted at', ...form.fields.map((f) => f.label), 'Lead ID', 'Landing page'];
  const rows = submissions.map((s) => [
    s.at,
    ...form.fields.map((f) => displayValue(f, s.values[f.id])),
    s.leadId ?? '',
    s.source?.landing ?? '',
  ]);
  return [header, ...rows].map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
