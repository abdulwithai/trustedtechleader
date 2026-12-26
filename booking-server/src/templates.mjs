import { formatOwnerTimes, formatVisitorWhen } from './timezones.mjs';
import { callLabel, callTitle, callType } from './call-types.mjs';

/**
 * Email and Slack message rendering. Every user-supplied value is escaped for its target.
 */

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/** Slack mrkdwn requires &, <, > to be escaped. @param {unknown} value */
export function escapeSlack(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Slack limits: section text 3000 chars, field text 2000, plain `text` fallback 40000. Kept with headroom. */
export const SLACK_SECTION_MAX = 2900;
export const SLACK_FIELD_MAX = 1900;
export const SLACK_TEXT_MAX = 2900;

/**
 * Escapes for Slack mrkdwn, then clips to at most `max` characters (the result always fits).
 * Clipping happens after escaping, so an entity such as "&amp;" is never cut in half; a clipped
 * value ends with "…". Use only for plain user text, never for text that already has mrkdwn.
 * @param {unknown} value
 * @param {number} max
 */
export function slackText(value, max) {
  const escaped = escapeSlack(value);
  if (escaped.length <= max) return escaped;
  let cut = max - 1; // leave room for the ellipsis
  const head = escaped.slice(0, cut);
  const amp = head.lastIndexOf('&');
  // An entity that starts before the cut and has no ";" yet would be split: drop it entirely.
  if (amp !== -1 && !head.slice(amp).includes(';')) cut = amp;
  return `${escaped.slice(0, cut)}…`;
}

/** Collapses line breaks so a value can be used in an email subject or header. @param {unknown} value */
export function oneLine(value) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/**
 * A single-line address that is safe to show and to use in a mailto link, or null. Same shape as the contact form check.
 * @param {unknown} value
 * @returns {string | null}
 */
export function plainAddress(value) {
  const text = oneLine(value);
  return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(text) ? text : null;
}

/**
 * Returns the URL only when it is http(s); otherwise null (blocks javascript: and similar).
 * @param {unknown} value
 * @returns {string | null}
 */
export function safeHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const u = new URL(value.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** @param {string} title @param {string} inner */
function layout(title, inner) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f5f7fa;font-family:Arial,Helvetica,sans-serif;color:#1d2433;">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;">
${inner}
</div></body></html>`;
}

/** @param {string} label @param {string} value */
function row(label, value) {
  return `<p style="margin:0 0 8px;"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`;
}

/** @param {string} href @param {string} text */
function button(href, text) {
  return `<p style="margin:16px 0;"><a href="${escapeHtml(href)}" style="background:#1d4ed8;color:#ffffff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block;">${escapeHtml(text)}</a></p>`;
}

/** "Add to Google Calendar" link for a booking. Null when the times are unusable. @param {any} d @param {string | null} meet */
function googleCalendarUrl(d, meet) {
  if (!Number.isFinite(d.startMs) || !Number.isFinite(d.endMs) || d.endMs <= d.startMs) return null;
  const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
  const title = `${callTitle(d.type)} with ${d.ownerName || 'Trusted Tech Leader'}`;
  const parts = ['action=TEMPLATE', `text=${encodeURIComponent(title)}`, `dates=${stamp(d.startMs)}/${stamp(d.endMs)}`];
  if (meet) parts.push(`details=${encodeURIComponent(`Join the video call: ${meet}`)}`);
  return `https://calendar.google.com/calendar/render?${parts.join('&')}`;
}

/**
 * Email to the visitor.
 * @param {'confirmed' | 'rescheduled' | 'cancelled' | 'reminder24' | 'reminder1'} kind
 * @param {ReturnType<typeof import('./events.mjs').eventToData>} d
 * @param {{ manageUrl?: string | null }} [extra]
 */
export function renderVisitorEmail(kind, d, extra = {}) {
  const owner = d.ownerName || 'us';
  const greeting = d.name ? `Hi ${d.name},` : 'Hi,';
  // Visitors only ever see times in their own zone, never the owner's.
  const when = formatVisitorWhen(d.startMs, d.timezone);
  const meet = safeHttpUrl(d.meetLink);
  const manage = safeHttpUrl(extra.manageUrl);
  const addToCalendar = kind === 'confirmed' || kind === 'rescheduled' ? googleCalendarUrl(d, meet) : null;
  const copy = {
    confirmed: {
      subject: `Your call with ${owner} is confirmed`,
      intro: `Your ${callLabel(d.type)} with ${owner} is confirmed.`,
    },
    rescheduled: {
      subject: `Your call with ${owner} has been rescheduled`,
      intro: `Your ${callLabel(d.type)} with ${owner} has been moved to a new time.`,
    },
    cancelled: {
      subject: `Your call with ${owner} has been cancelled`,
      intro: `Your ${callLabel(d.type)} with ${owner} has been cancelled.`,
    },
    reminder24: {
      subject: `Reminder: your call with ${owner} is tomorrow`,
      intro: `Friendly reminder: your ${callLabel(d.type)} with ${owner} is in about 24 hours.`,
    },
    reminder1: {
      subject: `Reminder: your call with ${owner} starts in 1 hour`,
      intro: `Your ${callLabel(d.type)} with ${owner} starts in about 1 hour.`,
    },
  }[kind];

  const showTimes = kind !== 'cancelled';
  const textLines = [
    greeting,
    '',
    copy.intro,
    '',
    ...(showTimes ? [`When: ${when}`] : [`Was scheduled for: ${when}`]),
    ...(meet && kind !== 'cancelled' ? ['', `Meeting link: ${meet}`] : []),
    ...(addToCalendar ? ['', `Add to Google Calendar: ${addToCalendar}`] : []),
    ...(manage && (kind === 'confirmed' || kind === 'rescheduled') ? ['', `Need to change it? ${manage}`] : []),
    '',
    `See you there,`,
    d.ownerName || 'Trusted Tech Leader',
  ];

  const htmlInner = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(copy.intro)}</p>`,
    showTimes ? row('When', when) : row('Was scheduled for', when),
    meet && kind !== 'cancelled' ? button(meet, 'Join meeting') : '',
    addToCalendar
      ? `<p style="margin:16px 0 0;font-size:14px;"><a href="${escapeHtml(addToCalendar)}">Add to Google Calendar</a></p>`
      : '',
    manage && (kind === 'confirmed' || kind === 'rescheduled')
      ? `<p style="margin:16px 0 0;font-size:14px;">Need to change it? <a href="${escapeHtml(manage)}">Reschedule or cancel</a>.</p>`
      : '',
    `<p style="margin:24px 0 0;">See you there,<br>${escapeHtml(d.ownerName || 'Trusted Tech Leader')}</p>`,
  ].join('\n');

  return {
    subject: oneLine(copy.subject),
    html: layout(copy.subject, htmlInner),
    text: textLines.join('\n'),
  };
}

/** Owner-facing headlines. Cancellations and reschedules carry the visitor's details too. */
const HEADLINE = {
  booked: (who, company, type) => `New ${callLabel(type)} booked: ${who}${company ? ` (${company})` : ''}`,
  rescheduled: (who, company, type) => `${callTitle(type)} rescheduled: ${who}`,
  cancelled: (who, company, type) => `${callTitle(type)} cancelled: ${who}`,
  reminder1: (who, company, type) => `${callType(type) === 'audit' ? callTitle(type) : 'Call'} in 1 hour: ${who}`,
};

/** Visitor details for owner messages. Empty values are left out entirely (no "-" placeholders). */
function ownerDetails(d) {
  return [
    ['Name', oneLine(d.name)],
    ['Email', oneLine(d.email)],
    ['Company', oneLine(d.company)],
    ['Website', oneLine(d.website)],
  ].filter(([, value]) => value);
}

/** Length-capped single line. Attribution values come from the visitor's browser, so they are always cut. @param {unknown} value @param {number} max */
function clip(value, max) {
  return Array.from(oneLine(value)).slice(0, max).join('');
}

/**
 * Where the visitor came from and what they viewed, for owner messages only. Empty when there is no
 * attribution (older bookings, or the visitor opted out of analytics). `max` caps each value's length.
 * @param {ReturnType<typeof import('./events.mjs').eventToData>} d
 * @returns {{ label: string, text: string, max: number }[]}
 */
function originLines(d) {
  const source = d.source;
  if (!source) return [];
  const campaign = ['source', 'medium', 'campaign'].map((key) => source.utm[key]).filter(Boolean).join(' / ');
  return [
    { label: 'Came from', text: source.referrer || 'Direct', max: 300 },
    { label: 'Landing page', text: source.landing, max: 300 },
    { label: 'Viewed', text: source.pages.join(' > '), max: 1000 },
    { label: 'Campaign', text: campaign, max: 300 },
    { label: 'Link from', text: source.from, max: 100 },
    { label: 'Link ref', text: source.ref, max: 100 },
    { label: 'Click id', text: source.clickId, max: 300 },
  ].filter(({ text }) => text);
}

/**
 * Labelled owner time lines, in display order: Customer, OWNER_TIMEZONE (only when it differs),
 * OWNER_LOCAL_TIMEZONE (only when it differs from both). Owner-only: never used for visitor messages.
 * @param {number} ms
 * @param {ReturnType<typeof import('./events.mjs').eventToData>} d
 * @param {string} [prefix] e.g. "Previously, " for the old time on a reschedule
 * @returns {{ label: string, text: string }[]}
 */
function ownerTimeLines(ms, d, prefix = '') {
  const times = formatOwnerTimes(ms, d.timezone, d.ownerTimezone, d.ownerLocalTimezone);
  return [times.customer, times.owner, times.local]
    .filter(Boolean)
    .map(({ label, text }) => ({ label: `${prefix}${label}`, text }));
}

/**
 * Email to the owner (new / rescheduled / cancelled), with all intake answers.
 * @param {'booked' | 'rescheduled' | 'cancelled' | 'reminder1'} kind
 * @param {ReturnType<typeof import('./events.mjs').eventToData>} d
 */
export function renderOwnerEmail(kind, d) {
  const who = oneLine(d.name) || 'Visitor';
  const headline = HEADLINE[kind](who, oneLine(d.company), d.type);
  const times = [
    ...ownerTimeLines(d.startMs, d),
    ...(d.previousStartMs ? ownerTimeLines(d.previousStartMs, d, 'Previously, ') : []),
  ];
  const mail = plainAddress(d.email);
  const meet = safeHttpUrl(d.meetLink);
  const need = kind === 'booked' || kind === 'rescheduled' ? String(d.need ?? '').trim() : '';
  const reason = oneLine(d.reason);
  const details = ownerDetails(d);
  const origin = kind === 'reminder1' ? [] : originLines(d);

  // Replies to the owner's email are not reliable over every transport (Zoho Mail has no reply-to), so the
  // visitor's address is shown as a link instead.
  const textLines = [
    headline,
    '',
    ...times.map(({ label, text }) => `${label}: ${text}`),
    ...(mail ? [`Email them at ${mail}`] : []),
    ...(kind !== 'cancelled' && meet ? [`Meeting link: ${meet}`] : []),
    ...(reason ? [`Reason given: ${reason}`] : []),
    '',
    ...details.map(([label, value]) => `${label}: ${value}`),
    ...(origin.length ? ['', 'Origin:', ...origin.map(({ label, text, max }) => `${label}: ${clip(text, max)}`)] : []),
    ...(need ? ['', 'What they need help with:', need] : []),
  ];

  const detailHtml = details.map(([label, value]) => {
    const website = label === 'Website' ? safeHttpUrl(value) : null;
    return website
      ? `<p style="margin:0 0 8px;"><strong>Website:</strong> <a href="${escapeHtml(website)}">${escapeHtml(value)}</a></p>`
      : row(label, value);
  });
  const originHtml = origin.length
    ? [
        `<p style="margin:12px 0 4px;"><strong>Origin:</strong></p>`,
        ...origin.map(({ label, text, max }) => row(label, clip(text, max))),
      ]
    : [];
  const htmlInner = [
    `<h2 style="margin:0 0 12px;font-size:18px;">${escapeHtml(headline)}</h2>`,
    ...times.map(({ label, text }) => row(label, text)),
    mail
      ? `<p style="margin:12px 0 0;font-size:16px;"><a href="mailto:${escapeHtml(mail)}" style="color:#1d4ed8;font-weight:bold;">Email them at ${escapeHtml(mail)}</a></p>`
      : '',
    kind !== 'cancelled' && meet ? button(meet, 'Open meeting link') : '',
    reason ? row('Reason given', reason) : '',
    ...detailHtml,
    ...originHtml,
    need
      ? [
          `<p style="margin:12px 0 4px;"><strong>What they need help with:</strong></p>`,
          `<p style="margin:0;white-space:pre-wrap;">${escapeHtml(need)}</p>`,
        ].join('\n')
      : '',
  ].join('\n');

  return {
    subject: oneLine(headline),
    html: layout(headline, htmlInner),
    text: textLines.join('\n'),
  };
}

/**
 * Slack payload ({ text, blocks }) for the owner channel. Each time or detail is a bold label on its own line.
 * @param {'booked' | 'rescheduled' | 'cancelled' | 'reminder1'} kind
 * @param {ReturnType<typeof import('./events.mjs').eventToData>} d
 */
export function renderSlack(kind, d) {
  const who = slackText(oneLine(d.name) || 'Visitor', 300);
  const company = slackText(oneLine(d.company), 300);
  const meet = safeHttpUrl(d.meetLink);
  const headline = {
    booked: `:calendar: New ${callLabel(d.type)}: *${who}*${company ? ` (${company})` : ''}`,
    rescheduled: `:arrows_counterclockwise: Rescheduled: *${who}*`,
    cancelled: `:x: Cancelled: *${who}*`,
    reminder1: `:bell: Call in 1 hour with *${who}*`,
  }[kind];

  /** @param {{ label: string, text: string }[]} lines */
  const slackLines = (lines) => lines.map(({ label, text }) => `*${escapeSlack(label)}:* ${escapeSlack(text)}`).join('\n');
  const fields = [`*When:*\n${slackLines(ownerTimeLines(d.startMs, d))}`];
  if (d.previousStartMs) fields.push(`*Previously:*\n${slackLines(ownerTimeLines(d.previousStartMs, d))}`);
  if (kind !== 'reminder1') {
    // The name is already in the headline, so it is not repeated as a field.
    for (const [label, value] of ownerDetails(d)) {
      if (label !== 'Name') fields.push(`*${label}:*\n${slackText(value, SLACK_FIELD_MAX - 40)}`);
    }
  }

  const blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: headline } },
    { type: 'section', fields: fields.slice(0, 10).map((text) => ({ type: 'mrkdwn', text })) },
  ];
  const need = kind === 'booked' || kind === 'rescheduled' ? String(d.need ?? '').trim() : '';
  if (need) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Needs help with:*\n${slackText(need, SLACK_SECTION_MAX - 40)}` } });
  }
  const reason = oneLine(d.reason);
  if (reason) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Reason given:*\n${slackText(reason, SLACK_SECTION_MAX - 40)}` } });
  }
  const origin = kind === 'reminder1' ? [] : originLines(d);
  if (origin.length) {
    // Each value is clipped to its own limit; the largest total stays well under SLACK_SECTION_MAX.
    const originText = origin.map(({ label, text, max }) => `*${label}:* ${slackText(text, max)}`).join('\n');
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Origin*\n${originText}` } });
  }
  if (meet && kind !== 'cancelled') {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `<${escapeSlack(meet)}|Join meeting>` } });
  }

  const plainLabel = {
    booked: `New ${callLabel(d.type)}`,
    rescheduled: 'Rescheduled',
    cancelled: 'Cancelled',
    reminder1: 'Call in 1 hour',
  }[kind];
  return { text: slackText(oneLine(`${plainLabel}: ${d.name || 'Visitor'}`), SLACK_TEXT_MAX), blocks };
}
