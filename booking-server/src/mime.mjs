import { randomBytes } from 'node:crypto';

/**
 * Minimal RFC 5322 / MIME message builder for the local mail transport (no dependencies).
 * Every header value has CR/LF stripped, so visitor-supplied text can never inject headers.
 */

const CRLF = '\r\n';

/** @param {unknown} value */
function headerSafe(value) {
  return String(value ?? '').replace(/[\r\n\u0000]+/g, ' ').trim();
}

/** RFC 2047 encoded-word for non-ASCII header text. @param {string} value */
function encodeHeaderText(value) {
  const clean = headerSafe(value);
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

/** Base64 wrapped at 76 columns. @param {string | Buffer} input */
function wrap64(input) {
  const b64 = Buffer.isBuffer(input) ? input.toString('base64') : String(input).replace(/\s+/g, '');
  return (b64.match(/.{1,76}/g) ?? []).join(CRLF);
}

/** Bare address from `Name <addr@host>` or `addr@host`. @param {string} value */
export function bareAddress(value) {
  const text = headerSafe(value);
  const m = /<([^<>\s]+)>/.exec(text);
  return (m ? m[1] : text).trim();
}

/** Display-name part kept, address validated by the caller. @param {string} value */
function formatAddress(value) {
  const text = headerSafe(value);
  const m = /^(.*?)\s*<([^<>\s]+)>$/.exec(text);
  if (!m || !m[1]) return text;
  const name = m[1].replace(/^"|"$/g, '');
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/(["\\])/g, '\\$1')}" <${m[2]}>` : `${encodeHeaderText(name)} <${m[2]}>`;
}

const token = () => randomBytes(12).toString('hex');

/**
 * @param {{
 *   from: string, to: string | string[], subject: string, text: string, html: string, replyTo?: string,
 *   attachments?: { filename: string, content: string, content_type?: string }[],
 *   messageIdHost?: string, date?: Date
 * }} m
 * @returns {string} the full message, CRLF line endings
 */
export function buildMime({ from, to, subject, text, html, replyTo, attachments = [], messageIdHost, date = new Date() }) {
  const recipients = (Array.isArray(to) ? to : [to]).map(formatAddress).filter(Boolean);
  const host = messageIdHost || bareAddress(from).split('@')[1] || 'localhost';
  const headers = [
    `From: ${formatAddress(from)}`,
    `To: ${recipients.join(', ')}`,
    ...(replyTo ? [`Reply-To: ${formatAddress(replyTo)}`] : []),
    `Subject: ${encodeHeaderText(subject)}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${token()}@${host}>`,
    'MIME-Version: 1.0',
  ];

  const altBoundary = `alt_${token()}`;
  const alternative = [
    `--${altBoundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap64(Buffer.from(text ?? '', 'utf8')),
    `--${altBoundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap64(Buffer.from(html ?? '', 'utf8')),
    `--${altBoundary}--`,
    '',
  ].join(CRLF);

  if (!attachments.length) {
    return [...headers, `Content-Type: multipart/alternative; boundary="${altBoundary}"`, '', alternative].join(CRLF);
  }

  const mixedBoundary = `mix_${token()}`;
  const parts = [
    `--${mixedBoundary}`,
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    alternative,
    ...attachments.flatMap((a) => {
      const name = headerSafe(a.filename).replace(/["\\]/g, '_') || 'attachment';
      return [
        `--${mixedBoundary}`,
        `Content-Type: ${headerSafe(a.content_type) || 'application/octet-stream'}; name="${name}"`,
        'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment; filename="${name}"`,
        '',
        wrap64(a.content),
      ];
    }),
    `--${mixedBoundary}--`,
    '',
  ].join(CRLF);
  return [...headers, `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`, '', parts].join(CRLF);
}
