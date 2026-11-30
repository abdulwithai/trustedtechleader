/**
 * RFC 5545 iCalendar (.ics) builder for booking invitations and cancellations.
 * Output uses CRLF line endings, UTC times, escaped text and lines folded at 75 octets.
 */

const CRLF = '\r\n';

/**
 * Escapes a TEXT value: backslash, semicolon, comma, and newlines. Other control characters are removed.
 * @param {unknown} value
 */
export function escapeText(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Safe value for a parameter such as CN. Quotes, colons and separators become spaces.
 * @param {unknown} value
 */
export function paramValue(value) {
  const cleaned = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f"';:,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Guest';
}

/**
 * Folds one content line so no physical line exceeds 75 octets. Continuation lines start with a space
 * and never split a UTF-8 character.
 * @param {string} line
 */
export function foldLine(line) {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const parts = [];
  let current = '';
  let currentBytes = 0;
  let maxBytes = 75;
  for (const ch of line) {
    const bytes = Buffer.byteLength(ch, 'utf8');
    if (currentBytes + bytes > maxBytes) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      maxBytes = 74; // the continuation's leading space counts toward the 75 octets
    }
    current += ch;
    currentBytes += bytes;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** UTC basic format, e.g. 20261207T100000Z. @param {number} ms */
export function formatUtc(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/**
 * @param {{
 *   method: 'REQUEST' | 'CANCEL' | 'PUBLISH',
 *   uid: string,
 *   sequence: number,
 *   startMs: number,
 *   endMs: number,
 *   summary: string,
 *   description?: string,
 *   location?: string | null,
 *   organizer: { name: string, email: string },
 *   attendee?: { name: string, email: string },   // omitted for owner copies (PUBLISH)
 *   cancelled?: boolean,
 *   stampMs?: number
 * }} input
 * @returns {string} the complete .ics file (CRLF line endings)
 */
export function buildIcs(input) {
  const cancelled = input.cancelled ?? input.method === 'CANCEL';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Trusted Tech Leader//Booking//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${input.method}`,
    'BEGIN:VEVENT',
    `UID:${input.uid}`,
    `DTSTAMP:${formatUtc(input.stampMs ?? Date.now())}`,
    `DTSTART:${formatUtc(input.startMs)}`,
    `DTEND:${formatUtc(input.endMs)}`,
    `SEQUENCE:${input.sequence}`,
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    `SUMMARY:${escapeText(input.summary)}`,
  ];
  if (input.description) lines.push(`DESCRIPTION:${escapeText(input.description)}`);
  if (input.location) lines.push(`LOCATION:${escapeText(input.location)}`);
  lines.push(`ORGANIZER;CN=${paramValue(input.organizer.name)}:mailto:${input.organizer.email}`);
  // Visitor copies carry the attendee. Owner copies (METHOD:PUBLISH) have none: the owner is the organizer.
  if (input.attendee) {
    lines.push(
      `ATTENDEE;CN=${paramValue(input.attendee.name)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=${cancelled ? 'FALSE' : 'TRUE'}:mailto:${input.attendee.email}`,
    );
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.map(foldLine).join(CRLF)}${CRLF}`;
}
