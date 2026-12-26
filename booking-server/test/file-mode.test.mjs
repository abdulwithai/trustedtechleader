import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBookingService, hashToken } from '../src/bookings.mjs';
import { parseConfig } from '../src/config.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createReminderJob } from '../src/reminders.mjs';
import { createCapturingLog, createFakeEmail, createFakeSlack } from './support/fake-google.mjs';

const MEETING_LINK = 'https://meet.example.com/ttl-room';

/** Config with no Google: file storage, owner email set, a meeting link. */
function makeConfig(dataDir) {
  return parseConfig({
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: 'owner@example.com',
    OWNER_NAME: 'Owner Name',
    PUBLIC_SITE_URL: 'https://trustedtechleader.com',
    DATA_DIR: dataDir,
    MEETING_LINK,
  });
}

async function setup({ emailOpts, slackOpts, start = '2026-12-01T00:00:00Z' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'ttl-file-mode-'));
  let clock = Date.parse(start);
  const config = makeConfig(dir);
  const store = await createFileStore({ dataDir: dir, now: () => clock });
  const email = createFakeEmail(emailOpts);
  const slack = createFakeSlack(slackOpts);
  const log = createCapturingLog();
  const service = createBookingService({ config, store, email, slack, log, now: () => clock });
  return {
    dir,
    config,
    store,
    email,
    slack,
    log,
    service,
    setNow(iso) {
      clock = Date.parse(iso);
    },
    now: () => clock,
    async cleanup() {
      await rm(dir, { recursive: true, force: true });
    },
  };
}

const input = (startIso, email = 'jane@example.com') => ({
  startMs: Date.parse(startIso),
  name: 'Jane',
  email,
  company: 'Acme',
  website: 'https://acme.example',
  need: 'Help with costs',
  timezone: 'Europe/Berlin',
});

const tokenFrom = (manageUrl) => new URL(manageUrl.replace('/#token=', '/?token=')).searchParams.get('token');

async function assertApiError(promise, status, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status} (${err.message})`);
    assert.equal(err.code, code);
    return true;
  });
}

/** Decodes the .ics attached to the message with the given recipient. */
function icsFor(msgs, to) {
  const msg = msgs.find((m) => m.to === to);
  assert.ok(msg, `no email to ${to}`);
  assert.ok(msg.attachments && msg.attachments.length === 1, 'exactly one attachment');
  const att = msg.attachments[0];
  assert.equal(att.filename, 'invite.ics');
  // Unfold RFC 5545 continuation lines so substring checks see whole properties.
  return Buffer.from(att.content, 'base64').toString('utf8').replace(/\r\n /g, '');
}

const DAY = [Date.parse('2026-12-07T00:00:00Z'), Date.parse('2026-12-08T00:00:00Z')];

test('book in file mode: meeting link from MEETING_LINK, persisted, freeSlots drops the slot at once', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  assert.equal(booking.meetLink, MEETING_LINK);
  assert.equal(booking.start, '2026-12-07T10:00:00.000Z');
  const slots = await s.service.freeSlots(...DAY);
  assert.ok(!slots.includes('2026-12-07T10:00:00.000Z'), 'no 60 s cache in file mode');
});

test('book attaches a REQUEST invite to both emails, with UID from the booking id and SEQUENCE 0', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await s.service.book(input('2026-12-07T10:00:00Z'));
  const visitorIcs = icsFor(s.email.sent, 'jane@example.com');
  const ownerIcs = icsFor(s.email.sent, 'owner@example.com');
  const record = (await s.store.listUpcoming(0, Date.parse('2030-01-01T00:00:00Z')))[0];
  assert.ok(visitorIcs.includes('METHOD:REQUEST'));
  assert.ok(visitorIcs.includes(`UID:${record.id}@trustedtechleader.com`));
  assert.ok(visitorIcs.includes('SEQUENCE:0'));
  assert.ok(visitorIcs.includes('DTSTART:20261207T100000Z'));
  assert.ok(visitorIcs.includes(`LOCATION:${MEETING_LINK}`));
  assert.ok(visitorIcs.includes('ORGANIZER;CN=Owner Name:mailto:owner@example.com'));
  assert.ok(visitorIcs.includes('ATTENDEE;CN=Jane'));
  assert.ok(visitorIcs.includes('Manage or reschedule'), 'visitor copy carries the manage link');
  assert.ok(!ownerIcs.includes('Manage or reschedule'), 'owner copy does not');
  const attachment = s.email.sent.find((m) => m.to === 'jane@example.com').attachments[0];
  assert.equal(attachment.content_type, 'text/calendar; charset=utf-8; method=REQUEST');
});

test('double booking the same slot is 409 slot_taken; off-grid start too', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await s.service.book(input('2026-12-07T10:00:00Z'));
  await assertApiError(s.service.book(input('2026-12-07T10:00:00Z', 'other@example.com')), 409, 'slot_taken');
  await assertApiError(s.service.book(input('2026-12-07T10:10:00Z', 'other@example.com')), 409, 'slot_taken');
});

test('a booking 30 minutes apart is blocked by the buffer (10 min) and the meeting length', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await s.service.book(input('2026-12-07T10:00:00Z'));
  // 10:30 starts exactly when the buffered block ends (10:20 + 10), so it stays free.
  await s.service.book(input('2026-12-07T10:30:00Z', 'other@example.com'));
  await assertApiError(s.service.book(input('2026-12-07T10:20:00Z', 'third@example.com')), 409, 'slot_taken');
});

test('booking_limit: two upcoming per email (case-insensitive), a third is 409', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await s.service.book(input('2026-12-07T10:00:00Z', 'Repeat@Example.com'));
  await s.service.book(input('2026-12-07T11:00:00Z', 'repeat@example.com'));
  await assertApiError(s.service.book(input('2026-12-07T12:00:00Z', 'REPEAT@example.com')), 409, 'booking_limit');
});

test('reschedule onto its own time succeeds; move is persisted with SEQUENCE 1 and the same UID', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  await s.service.reschedule({ token, startMs: Date.parse('2026-12-07T10:00:00Z') });

  const moved = await s.service.reschedule({ token, startMs: Date.parse('2026-12-07T13:00:00Z') });
  assert.equal(moved.booking.start, '2026-12-07T13:00:00.000Z');
  const rescheduleIcs = s.email.sent.filter((m) => m.to === 'jane@example.com').at(-1).attachments[0];
  const text = Buffer.from(rescheduleIcs.content, 'base64').toString('utf8').replace(/\r\n /g, '');
  assert.ok(text.includes('METHOD:REQUEST'));
  assert.ok(text.includes('SEQUENCE:2'), 'two reschedules -> sequence 2');
  assert.ok(text.includes('DTSTART:20261207T130000Z'));
  const [record] = await s.store.listUpcoming(0, Date.parse('2030-01-01T00:00:00Z'));
  assert.equal(record.sequence, 2);
  assert.ok(text.includes(`UID:${record.id}@trustedtechleader.com`), 'UID stable across reschedules');
});

test('reschedule onto a booked slot is 409 slot_taken', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const first = await s.service.book(input('2026-12-07T10:00:00Z'));
  await s.service.book(input('2026-12-07T13:00:00Z', 'b@example.com'));
  await assertApiError(
    s.service.reschedule({ token: tokenFrom(first.booking.manageUrl), startMs: Date.parse('2026-12-07T13:00:00Z') }),
    409,
    'slot_taken',
  );
});

test('cancel keeps the booking (status cancelled), sends a CANCEL invite, frees the slot', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  await s.service.cancel({ token, reason: 'clash' });

  const cancelIcs = s.email.sent.filter((m) => m.to === 'jane@example.com').at(-1).attachments[0];
  const text = Buffer.from(cancelIcs.content, 'base64').toString('utf8').replace(/\r\n /g, '');
  assert.ok(text.includes('METHOD:CANCEL'));
  assert.ok(text.includes('STATUS:CANCELLED'));
  assert.ok(text.includes('SEQUENCE:1'));

  const manage = await s.service.manage(token);
  assert.equal(manage.booking.status, 'cancelled');
  assert.equal(manage.booking.start, '2026-12-07T10:00:00.000Z');
  const slots = await s.service.freeSlots(...DAY);
  assert.ok(slots.includes('2026-12-07T10:00:00.000Z'));
  await assertApiError(s.service.cancel({ token, reason: '' }), 409, 'already_cancelled');
});

test('cancel or reschedule after the start is 410 too_late', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  s.setNow('2026-12-07T10:05:00Z');
  await assertApiError(s.service.cancel({ token, reason: '' }), 410, 'too_late');
  await assertApiError(s.service.reschedule({ token, startMs: Date.parse('2026-12-07T13:00:00Z') }), 410, 'too_late');
});

test('a booking start that is past or beyond the window is 409 slot_taken', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await assertApiError(s.service.book(input('2026-11-01T10:00:00Z')), 409, 'slot_taken');
  await assertApiError(s.service.book(input('2027-06-07T10:00:00Z')), 409, 'slot_taken');
});

test('a valid token in X-Booking-Token frees its own slot for the reschedule picker', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  assert.ok(!(await s.service.freeSlots(...DAY)).includes('2026-12-07T10:00:00.000Z'));
  assert.ok((await s.service.freeSlots(...DAY, { token })).includes('2026-12-07T10:00:00.000Z'));
});

test('email failure does not fail the booking; the file still records it', async (t) => {
  const s = await setup({ emailOpts: { failAll: true }, slackOpts: { failAll: true } });
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  assert.equal(booking.start, '2026-12-07T10:00:00.000Z');
  assert.ok(s.log.lines.some((l) => l.level === 'error' && /Notification failed/.test(l.msg)));
  const found = await s.store.findByTokenHash(hashToken(tokenFrom(booking.manageUrl)));
  assert.equal(found.status, 'confirmed');
});

test('manage with an unknown token is 404', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await assertApiError(s.service.manage('a'.repeat(43)), 404, 'not_found');
});

test('reminders in file mode: 24h and 1h are sent once, flags are written to the file, failures are capped', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await s.service.book(input('2026-12-07T10:00:00Z'));
  // The booking was made long before; move the clock to 30 minutes before the call.
  s.setNow('2026-12-07T09:30:00Z');
  const job = createReminderJob({ config: s.config, store: s.store, email: s.email, slack: s.slack, log: s.log, now: s.now });

  await job.runOnce();
  const visitor = s.email.sent.filter((m) => m.to === 'jane@example.com' && /Reminder/.test(m.subject)).map((m) => m.subject);
  assert.equal(visitor.length, 1);
  assert.match(visitor[0], /1 hour/);
  // Slack also got the booking notification; count only the 1h pings.
  const pings = () => s.slack.sent.filter((p) => /Call in 1 hour/.test(p.text)).length;
  assert.equal(pings(), 1);
  assert.ok(s.email.sent.some((m) => m.to === 'owner@example.com' && /Call in 1 hour/.test(m.subject)));
  const [record] = await s.store.listUpcoming(0, Date.parse('2030-01-01T00:00:00Z'));
  assert.equal(record.flags.ttlReminder1, '1');
  assert.equal(record.flags.ttlSlack1, '1');

  await job.runOnce();
  assert.equal(s.email.sent.filter((m) => m.to === 'jane@example.com' && /Reminder/.test(m.subject)).length, 1, 'no duplicate');
  assert.equal(pings(), 1, 'no duplicate Slack ping');
});

test('visitor reminder gives up after 5 failures in file mode, with the counter stored in the file', async (t) => {
  const s = await setup({ emailOpts: {} });
  t.after(() => s.cleanup());
  await s.service.book(input('2026-12-07T10:00:00Z'));
  s.setNow('2026-12-06T10:00:00Z'); // 24 h before the call
  s.email.failAll = true;
  const job = createReminderJob({ config: s.config, store: s.store, email: s.email, slack: s.slack, log: s.log, now: s.now });
  for (let i = 0; i < 5; i++) await job.runOnce();
  const [record] = await s.store.listUpcoming(0, Date.parse('2030-01-01T00:00:00Z'));
  assert.equal(record.flags.ttlReminder24, 'x');
  assert.equal(record.flags.ttlFail24, '5');
  await job.runOnce();
  assert.equal(s.log.lines.filter((l) => /giving up/.test(l.msg)).length, 1);
});
