import { DateTime } from 'luxon';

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

/** Collapses line breaks so a value can be used in an email subject or header. @param {unknown} value */
export function oneLine(value) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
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

/**
 * "Tuesday, December 1, 2026 at 9:00 AM (EST)"
 * @param {number} ms
 * @param {string} timezone IANA zone (already validated)
 */
export function formatWhen(ms, timezone) {
  const dt = DateTime.fromMillis(ms, { zone: timezone }).setLocale('en-US');
  return `${dt.toFormat('cccc, LLLL d, yyyy')} at ${dt.toFormat('h:mm a')} (${dt.toFormat('ZZZZ')})`;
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

/**
 * Email to the visitor.
 * @param {'confirmed' | 'rescheduled' | 'cancelled' | 'reminder24' | 'reminder1'} kind
 * @param {ReturnType<typeof import('./events.mjs').eventToData>} d
 * @param {{ manageUrl?: string | null }} [extra]
 */
export function renderVisitorEmail(kind, d, extra = {}) {
  const owner = d.ownerName || 'us';
  const greeting = d.name ? `Hi ${d.name},` : 'Hi,';
  const when = formatWhen(d.startMs, d.timezone);
  const ownerWhen = formatWhen(d.startMs, d.ownerTimezone);
  const meet = safeHttpUrl(d.meetLink);
  const manage = safeHttpUrl(extra.manageUrl);
  const copy = {
    confirmed: {
      subject: `Your call with ${owner} is confirmed`,
      intro: `Your discovery call with ${owner} is confirmed.`,
    },
    rescheduled: {
      subject: `Your call with ${owner} has been rescheduled`,
      intro: `Your discovery call with ${owner} has been moved to a new time.`,
    },
    cancelled: {
      subject: `Your call with ${owner} has been cancelled`,
      intro: `Your discovery call with ${owner} has been cancelled.`,
    },
    reminder24: {
      subject: `Reminder: your call with ${owner} is tomorrow`,
      intro: `Friendly reminder: your discovery call with ${owner} is in about 24 hours.`,
    },
    reminder1: {
      subject: `Reminder: your call with ${owner} starts in 1 hour`,
      intro: `Your discovery call with ${owner} starts in about 1 hour.`,
    },
  }[kind];

  const showTimes = kind !== 'cancelled';
  const textLines = [
    greeting,
    '',
    copy.intro,
    '',
    ...(showTimes ? [`When: ${when}`, `${d.ownerName || 'Owner'} time: ${ownerWhen}`] : [`Was scheduled for: ${when}`]),
    ...(meet && kind !== 'cancelled' ? ['', `Meeting link: ${meet}`] : []),
    ...(manage && (kind === 'confirmed' || kind === 'rescheduled') ? ['', `Need to change it? ${manage}`] : []),
    '',
    `See you there,`,
    d.ownerName || 'Trusted Tech Leader',
  ];

  const htmlInner = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(copy.intro)}</p>`,
    showTimes ? row('When', when) : row('Was scheduled for', when),
    showTimes ? row(`${d.ownerName || 'Owner'} time`, ownerWhen) : '',
    meet && kind !== 'cancelled' ? button(meet, 'Join meeting') : '',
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

/**
 * Email to the owner (new / rescheduled / cancelled), with all intake answers.
 * @param {'booked' | 'rescheduled' | 'cancelled' | 'reminder1'} kind
 * @param {ReturnType<typeof import('./events.mjs').eventToData>} d
 */
export function renderOwnerEmail(kind, d) {
  const who = oneLine(d.name) || 'Visitor';
  const company = oneLine(d.company);
  const headline = {
    booked: `New discovery call booked: ${who}${company ? ` (${company})` : ''}`,
    rescheduled: `Discovery call rescheduled: ${who}`,
    cancelled: `Discovery call cancelled: ${who}`,
    reminder1: `Call in 1 hour: ${who}`,
  }[kind];
  const when = formatWhen(d.startMs, d.ownerTimezone);
  const meet = safeHttpUrl(d.meetLink);
  const website = safeHttpUrl(d.website);
  const intake = [
    ['Name', d.name],
    ['Email', d.email],
    ['Company', d.company],
    ['Website', d.website],
    ['Visitor timezone', d.timezone],
  ];
  const textLines = [
    headline,
    '',
    `When (owner time): ${when}`,
    ...(d.previousStartMs ? [`Previously: ${formatWhen(d.previousStartMs, d.ownerTimezone)}`] : []),
    ...(kind !== 'cancelled' && meet ? [`Meeting link: ${meet}`] : []),
    ...(d.reason ? ['', `Reason given: ${d.reason}`] : []),
    ...(kind !== 'cancelled' ? ['', ...intake.map(([k, v]) => `${k}: ${v || '-'}`), '', 'What they need help with:', d.need || '-'] : []),
  ];
  const htmlInner = [
    `<h2 style="margin:0 0 12px;font-size:18px;">${escapeHtml(headline)}</h2>`,
    row('When (owner time)', when),
    d.previousStartMs ? row('Previously', formatWhen(d.previousStartMs, d.ownerTimezone)) : '',
    kind !== 'cancelled' && meet ? button(meet, 'Open meeting link') : '',
    d.reason ? row('Reason given', d.reason) : '',
    kind !== 'cancelled'
      ? [
          row('Name', d.name),
          row('Email', d.email),
          row('Company', d.company || '-'),
          website ? `<p style="margin:0 0 8px;"><strong>Website:</strong> <a href="${escapeHtml(website)}">${escapeHtml(d.website)}</a></p>` : row('Website', d.website || '-'),
          row('Visitor timezone', d.timezone),
          `<p style="margin:12px 0 4px;"><strong>What they need help with:</strong></p>`,
          `<p style="margin:0;white-space:pre-wrap;">${escapeHtml(d.need || '-')}</p>`,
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
 * Slack payload ({ text, blocks }) for the owner channel.
 * @param {'booked' | 'rescheduled' | 'cancelled' | 'reminder1'} kind
 * @param {ReturnType<typeof import('./events.mjs').eventToData>} d
 */
export function renderSlack(kind, d) {
  const who = escapeSlack(oneLine(d.name) || 'Visitor');
  const company = escapeSlack(oneLine(d.company));
  const when = escapeSlack(formatWhen(d.startMs, d.ownerTimezone));
  const meet = safeHttpUrl(d.meetLink);
  const website = safeHttpUrl(d.website);
  const headline = {
    booked: `:calendar: New discovery call: *${who}*${company ? ` (${company})` : ''}`,
    rescheduled: `:arrows_counterclockwise: Rescheduled: *${who}*`,
    cancelled: `:x: Cancelled: *${who}*`,
    reminder1: `:bell: Call in 1 hour with *${who}*`,
  }[kind];

  const fields = [
    `*When (owner time):*\n${when}`,
    ...(d.previousStartMs ? [`*Previously:*\n${escapeSlack(formatWhen(d.previousStartMs, d.ownerTimezone))}`] : []),
  ];
  if (kind !== 'cancelled' && kind !== 'reminder1') {
    fields.push(`*Email:*\n${escapeSlack(d.email) || '-'}`);
    fields.push(`*Company:*\n${company || '-'}`);
    fields.push(`*Website:*\n${website ? escapeSlack(website) : escapeSlack(d.website) || '-'}`);
    fields.push(`*Visitor timezone:*\n${escapeSlack(d.timezone)}`);
  }

  const blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: headline } },
    { type: 'section', fields: fields.slice(0, 10).map((text) => ({ type: 'mrkdwn', text })) },
  ];
  if (kind !== 'cancelled' && kind !== 'reminder1') {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Needs help with:*\n${escapeSlack(d.need) || '-'}` } });
  }
  if (d.reason) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Reason given:*\n${escapeSlack(d.reason)}` } });
  }
  if (meet) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `<${escapeSlack(meet)}|Join meeting>` } });
  }

  const plainLabel = {
    booked: 'New discovery call',
    rescheduled: 'Rescheduled',
    cancelled: 'Cancelled',
    reminder1: 'Call in 1 hour',
  }[kind];
  return { text: escapeSlack(oneLine(`${plainLabel}: ${d.name || 'Visitor'}`)), blocks };
}
