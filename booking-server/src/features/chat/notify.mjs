/**
 * Owner email for a website chat. Every visitor-supplied value is escaped, and the subject is single-line.
 * The visitor's email is shown as a mailto link (the address was checked by cleanEmail before it got here).
 */

const ESCAPES = Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' });

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[/** @type {keyof typeof ESCAPES} */ (ch)]);
}

/** @param {unknown} value @param {number} max */
function oneLine(value, max) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

/**
 * @param {{ kind: 'new' | 'returned', name: string, email: string, text: string }} info
 *   kind 'new': a visitor started a chat. kind 'returned': a visitor wrote again after 10+ minutes of silence.
 * @returns {{ subject: string, html: string, text: string }}
 */
export function renderOwnerChatEmail({ kind, name, email, text }) {
  const who = oneLine(name, 100) || (email ? email : 'a visitor');
  const subject = oneLine(kind === 'new' ? `New website chat from ${who}` : `Website chat resumed: ${who}`, 150);
  const excerpt = oneLine(text, 600);
  const intro = kind === 'new' ? 'A visitor started a chat on the website.' : 'A visitor wrote again in a website chat after a pause.';
  const nameLine = oneLine(name, 100) || '(not given)';
  const emailHtml = email ? `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>` : '(not given yet)';
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#0e1530">',
    `<p>${escapeHtml(intro)}</p>`,
    '<table cellpadding="4" cellspacing="0" style="border-collapse:collapse">',
    `<tr><td><strong>Name</strong></td><td>${escapeHtml(nameLine)}</td></tr>`,
    `<tr><td><strong>Email</strong></td><td>${emailHtml}</td></tr>`,
    `<tr><td valign="top"><strong>Message</strong></td><td style="white-space:pre-wrap">${escapeHtml(excerpt)}</td></tr>`,
    '</table>',
    '<p>Open the Inbox in the CRM to read the whole conversation and reply.</p>',
    '</div>',
  ].join('');
  const plain = [
    intro,
    '',
    `Name: ${nameLine}`,
    `Email: ${email || '(not given yet)'}`,
    '',
    excerpt,
    '',
    'Open the Inbox in the CRM to read the whole conversation and reply.',
  ].join('\n');
  return { subject, html, text: plain };
}
