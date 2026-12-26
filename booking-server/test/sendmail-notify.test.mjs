import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { buildMime, bareAddress } from '../src/mime.mjs';
import { createEmailNotifier } from '../src/notify-email.mjs';
import { parseConfig, ownerRecipients } from '../src/config.mjs';
import { createServer } from '../src/server.mjs';
import { createLogger } from '../src/logger.mjs';
import { renderVisitorEmail } from '../src/templates.mjs';
import { renderContactEmail } from '../src/contact.mjs';

const silent = createLogger({ level: 'error', write: () => {} });

/** Fake spawn: records args and what was written to stdin, then exits with `code`. */
function fakeSpawn(code = 0) {
  const calls = [];
  const spawnImpl = (cmd, args) => {
    const child = new EventEmitter();
    const stdin = new PassThrough();
    let raw = '';
    stdin.on('data', (c) => { raw += c; });
    stdin.on('end', () => setImmediate(() => child.emit('close', code)));
    child.stdin = stdin;
    child.kill = () => {};
    calls.push({ cmd, args, get raw() { return raw; } });
    return child;
  };
  return { calls, spawnImpl };
}

test('buildMime: headers, multipart/alternative and no header injection', () => {
  const raw = buildMime({
    from: 'Trusted Tech Leader <booking@trustedtechleader.com>',
    to: ['a@example.com', 'b@example.com'],
    subject: 'Hello\r\nBcc: evil@example.com',
    text: 'plain body',
    html: '<p>html body</p>',
    replyTo: 'visitor@example.com\r\nX-Evil: 1',
  });
  const head = raw.split('\r\n\r\n')[0];
  assert.match(head, /^From: "Trusted Tech Leader" <booking@trustedtechleader\.com>/m);
  assert.match(head, /^To: a@example\.com, b@example\.com$/m);
  assert.match(head, /^Content-Type: multipart\/alternative; boundary="alt_/m);
  assert.doesNotMatch(head, /^Bcc:/m, 'a CRLF in the subject cannot start a new header');
  assert.doesNotMatch(head, /^X-Evil:/m, 'a CRLF in reply-to cannot start a new header');
  assert.ok(raw.includes(Buffer.from('plain body').toString('base64')));
});

test('buildMime: attachment makes multipart/mixed and non-ASCII subject is encoded', () => {
  const raw = buildMime({
    from: 'booking@trustedtechleader.com',
    to: 'a@example.com',
    subject: 'Café call',
    text: 't',
    html: 'h',
    attachments: [{ filename: 'invite.ics', content: Buffer.from('BEGIN:VCALENDAR').toString('base64'), content_type: 'text/calendar; method=REQUEST' }],
  });
  assert.match(raw, /^Subject: =\?UTF-8\?B\?/m);
  assert.match(raw, /Content-Type: multipart\/mixed/);
  assert.match(raw, /Content-Disposition: attachment; filename="invite\.ics"/);
  assert.match(raw, /Content-Type: text\/calendar; method=REQUEST; name="invite\.ics"/);
});

test('bareAddress strips the display name', () => {
  assert.equal(bareAddress('Name <a@b.com>'), 'a@b.com');
  assert.equal(bareAddress('a@b.com'), 'a@b.com');
});

test('sendmail transport: needs only EMAIL_FROM and pipes a message with -t -i -f', async () => {
  const { calls, spawnImpl } = fakeSpawn(0);
  const email = createEmailNotifier({ from: 'Booking <booking@trustedtechleader.com>', transport: 'sendmail', spawnImpl });
  assert.equal(email.configured, true);
  const res = await email.send({ to: ['a@example.com', 'b@example.com'], subject: 'S', html: '<b>x</b>', text: 'x' });
  assert.deepEqual(res, { ok: true });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['-t', '-i', '-f', 'booking@trustedtechleader.com']);
  assert.match(calls[0].raw, /^To: a@example\.com, b@example\.com$/m);
});

test('sendmail transport: non-zero exit rejects with the status only', async () => {
  const { spawnImpl } = fakeSpawn(75);
  const email = createEmailNotifier({ from: 'booking@trustedtechleader.com', transport: 'sendmail', spawnImpl });
  await assert.rejects(email.send({ to: 'a@example.com', subject: 'S', html: 'h', text: 't' }), /sendmail exited with status 75/);
});

test('resend transport still needs an API key', () => {
  assert.equal(createEmailNotifier({ from: 'x@y.com', transport: 'resend' }).configured, false);
  assert.equal(createEmailNotifier({ from: 'x@y.com', apiKey: 're_1' }).configured, true);
});

test('config: sendmail transport enables email without a key; NOTIFY_EMAILS joins OWNER_EMAIL, deduped', () => {
  const c = parseConfig({
    EMAIL_FROM: 'Booking <booking@trustedtechleader.com>',
    EMAIL_TRANSPORT: 'sendmail',
    OWNER_EMAIL: 'owner@gmail.com',
    NOTIFY_EMAILS: 'abdul@trustedtechleader.com, OWNER@gmail.com',
  });
  assert.equal(c.email.configured, true);
  assert.deepEqual(ownerRecipients(c), ['owner@gmail.com', 'abdul@trustedtechleader.com']);
  assert.throws(() => parseConfig({ EMAIL_TRANSPORT: 'smtp' }), /EMAIL_TRANSPORT/);
  assert.throws(() => parseConfig({ NOTIFY_EMAILS: 'not-an-email' }), /NOTIFY_EMAILS/);
  assert.equal(parseConfig({ EMAIL_FROM: 'a@b.com' }).email.configured, false, 'default transport still needs a Resend key');
});

test('visitor confirmation has an Add to Google Calendar link; cancellations and reminders do not', () => {
  const d = {
    name: 'Dana',
    ownerName: 'Abdul',
    startMs: Date.UTC(2026, 11, 10, 15, 0),
    endMs: Date.UTC(2026, 11, 10, 15, 20),
    timezone: 'America/New_York',
    meetLink: 'https://meet.google.com/abc',
  };
  const booked = renderVisitorEmail('confirmed', d);
  assert.match(booked.text, /https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=.*&dates=20261210T150000Z\/20261210T152000Z/);
  assert.match(booked.html, /Add to Google Calendar/);
  assert.doesNotMatch(renderVisitorEmail('cancelled', d).text, /Add to Google Calendar/);
  assert.doesNotMatch(renderVisitorEmail('reminder1', d).text, /Add to Google Calendar/);
});

test('contact email escapes visitor HTML', () => {
  const m = renderContactEmail({ name: 'A<script>', email: 'a@b.com', phone: '', company: '', message: '<img src=x onerror=1>\nhi' });
  assert.doesNotMatch(m.html, /<script>|<img/);
  assert.match(m.text, /Message:\n<img src=x onerror=1>\nhi/);
});

/** Contact form -> Slack AND email to every notify address; either channel alone is enough. */
async function postContact({ slack, email }) {
  const config = parseConfig({
    ALLOWED_ORIGINS: 'https://trustedtechleader.com',
    OWNER_EMAIL: 'owner@gmail.com',
    NOTIFY_EMAILS: 'abdul@trustedtechleader.com',
  });
  const server = createServer({ config, service: {}, log: silent, limits: { writes: { max: 1000, windowMs: 60_000 } }, slack, email });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    return await fetch(`http://127.0.0.1:${server.address().port}/api/booking/contact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Dana', email: 'dana@example.com', message: 'We need more local leads please.', consent: true, hp: '' }),
    });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('contact form: sends Slack and one email to both addresses with reply-to set to the visitor', async () => {
  const slackSent = [];
  const mails = [];
  const res = await postContact({
    slack: { configured: true, send: async (p) => { slackSent.push(p); } },
    email: { configured: true, send: async (m) => { mails.push(m); } },
  });
  assert.equal(res.status, 200);
  assert.equal(slackSent.length, 1);
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, ['owner@gmail.com', 'abdul@trustedtechleader.com']);
  assert.equal(mails[0].replyTo, 'dana@example.com');
});

test('contact form: email still works when Slack fails, and fails only when both fail', async () => {
  const okEmail = { configured: true, send: async () => {} };
  const badSlack = { configured: true, send: async () => { throw new Error('boom'); } };
  const badEmail = { configured: true, send: async () => { throw new Error('boom'); } };
  assert.equal((await postContact({ slack: badSlack, email: okEmail })).status, 200);
  assert.equal((await postContact({ slack: badSlack, email: badEmail })).status, 502);
  assert.equal((await postContact({ slack: { configured: false }, email: { configured: false } })).status, 503);
});
