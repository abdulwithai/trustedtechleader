import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, stat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createBookingService, hashToken } from '../src/bookings.mjs';
import { parseConfig, resolveDataDir, SERVER_ROOT } from '../src/config.mjs';
import { renameWithRetry } from '../src/atomic-write.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createReminderJob } from '../src/reminders.mjs';
import { createCapturingLog, createFakeEmail, createFakeSlack } from './support/fake-google.mjs';

const WIN = process.platform === 'win32';
const START = '2026-12-01T00:00:00Z';

async function setup({ emailOpts, slackOpts } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'ttl-hardening-'));
  let clock = Date.parse(START);
  const config = parseConfig({
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: 'owner@example.com',
    OWNER_NAME: 'Owner Name',
    PUBLIC_SITE_URL: 'https://trustedtechleader.com',
    DATA_DIR: dir,
  });
  const store = await createFileStore({ dataDir: dir, now: () => clock });
  const email = createFakeEmail(emailOpts);
  const slack = createFakeSlack(slackOpts);
  const log = createCapturingLog();
  const service = createBookingService({ config, store, email, slack, log, now: () => clock });
  return {
    dir, config, store, email, slack, log, service,
    now: () => clock,
    setNow(iso) { clock = Date.parse(iso); },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

const input = (startIso, email = 'jane@example.com') => ({
  startMs: Date.parse(startIso), name: 'Jane', email, company: '', website: '', need: 'Help', timezone: 'Europe/Berlin',
});
const tokenFrom = (manageUrl) => new URL(manageUrl.replace('/#token=', '/?token=')).searchParams.get('token');
const ICS = (msg) => Buffer.from(msg.attachments[0].content, 'base64').toString('utf8').replace(/\r\n /g, '');

// ---- M1: permissions (POSIX only) ----

test('M1: data dir is 0700 and bookings.json is 0600 (POSIX only)', { skip: WIN ? 'Windows has no POSIX mode bits' : false }, async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await s.service.book(input('2026-12-07T10:00:00Z'));
  assert.equal((await stat(s.dir)).mode & 0o777, 0o700);
  assert.equal((await stat(s.store.file)).mode & 0o777, 0o600);
});

// ---- m1: rename retry ----

test('m1: renameWithRetry retries transient Windows lock errors, then succeeds', async () => {
  let calls = 0;
  const rename = async () => {
    calls += 1;
    if (calls < 3) throw Object.assign(new Error('busy'), { code: 'EPERM' });
  };
  await renameWithRetry('a', 'b', { rename, sleep: async () => {} });
  assert.equal(calls, 3);
});

test('m1: renameWithRetry gives up after 5 attempts and rethrows; non-transient errors fail at once', async () => {
  let calls = 0;
  await assert.rejects(renameWithRetry('a', 'b', {
    rename: async () => { calls += 1; throw Object.assign(new Error('locked'), { code: 'EBUSY' }); },
    sleep: async () => {},
  }), /locked/);
  assert.equal(calls, 5);

  let other = 0;
  await assert.rejects(renameWithRetry('a', 'b', {
    rename: async () => { other += 1; throw Object.assign(new Error('gone'), { code: 'ENOENT' }); },
    sleep: async () => {},
  }), /gone/);
  assert.equal(other, 1);
});

// ---- m3: startup sweep ----

test('m3: leftover bookings.json.*.tmp files are removed on startup', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ttl-sweep-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'bookings.json.123.456.abc.tmp'), 'partial');
  await writeFile(join(dir, 'unrelated.txt'), 'keep me');
  await createFileStore({ dataDir: dir });
  assert.deepEqual((await readdir(dir)).sort(), ['unrelated.txt']);
});

// ---- m5: store-level guards for reminder writes ----

test('m5: updateFlags writes only when confirmed and the start matches; returns null otherwise', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const [rec] = await s.store.listUpcoming(0, Date.parse('2030-01-01T00:00:00Z'));
  assert.equal(await s.store.updateFlags(rec.id, { ttlReminder24: '1' }, { expectStartMs: rec.startMs + 1 }), null);
  const ok = await s.store.updateFlags(rec.id, { ttlReminder24: '1' }, { expectStartMs: rec.startMs });
  assert.equal(ok.flags.ttlReminder24, '1');
  await s.service.cancel({ token: tokenFrom(booking.manageUrl), reason: '' });
  assert.equal(await s.store.updateFlags(rec.id, { ttlReminder1: '1' }, { expectStartMs: rec.startMs }), null);
});

test('findById returns the record or null', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const [rec] = await s.store.listUpcoming(0, Date.parse('2030-01-01T00:00:00Z'));
  assert.equal((await s.store.findById(rec.id)).id, rec.id);
  assert.equal(await s.store.findById('no-such-id'), null);
  assert.ok(booking);
});

// ---- m4: relative DATA_DIR ----

test('m4: a relative DATA_DIR resolves against the booking-server directory, not the cwd', () => {
  assert.equal(resolveDataDir('var/bookings'), resolve(SERVER_ROOT, 'var/bookings'));
  assert.equal(parseConfig({ DATA_DIR: 'var/bookings' }).storage.dataDir, resolve(SERVER_ROOT, 'var/bookings'));
  const abs = resolve(tmpdir(), 'ttl-abs');
  assert.equal(resolveDataDir(abs), abs);
  assert.ok(SERVER_ROOT.endsWith('booking-server'));
});

// ---- M2 / m8: concurrency ----

test('m8: two concurrent book calls on the same slot -> exactly one success and one slot_taken', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const results = await Promise.allSettled([
    s.service.book(input('2026-12-07T10:00:00Z', 'a@example.com')),
    s.service.book(input('2026-12-07T10:00:00Z', 'b@example.com')),
  ]);
  const ok = results.filter((r) => r.status === 'fulfilled');
  const failed = results.filter((r) => r.status === 'rejected');
  assert.equal(ok.length, 1);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].reason.code, 'slot_taken');
  assert.equal(failed[0].reason.status, 409);
});

test('M2: two concurrent cancels -> one {ok:true}, one already_cancelled, and only one CANCEL email to the visitor', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  const results = await Promise.allSettled([
    s.service.cancel({ token, reason: 'one' }),
    s.service.cancel({ token, reason: 'two' }),
  ]);
  const ok = results.filter((r) => r.status === 'fulfilled');
  const failed = results.filter((r) => r.status === 'rejected');
  assert.equal(ok.length, 1);
  assert.deepEqual(ok[0].value, { ok: true });
  assert.equal(failed.length, 1);
  assert.equal(failed[0].reason.code, 'already_cancelled');
  const cancelMails = s.email.sent.filter((m) => m.to === 'jane@example.com' && /cancelled/i.test(m.subject));
  assert.equal(cancelMails.length, 1, 'exactly one cancellation email');
});

test('M2: reschedule racing a cancel never notifies a rescheduled move after the cancellation', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  const results = await Promise.allSettled([
    s.service.cancel({ token, reason: '' }),
    s.service.reschedule({ token, startMs: Date.parse('2026-12-07T13:00:00Z') }),
  ]);
  // Exactly one of the two wins or both win in lock order; a reschedule after a cancel must fail.
  const visitor = s.email.sent.filter((m) => m.to === 'jane@example.com');
  const cancelIdx = visitor.findIndex((m) => /cancelled/i.test(m.subject));
  const moveIdx = visitor.findIndex((m) => /rescheduled/i.test(m.subject));
  if (cancelIdx !== -1) assert.ok(moveIdx === -1 || moveIdx < cancelIdx, 'no rescheduled notice after the cancel');
  const rescheduleResult = results[1];
  if (cancelIdx !== -1 && moveIdx === -1) {
    assert.equal(rescheduleResult.status, 'rejected');
    assert.equal(rescheduleResult.reason.code, 'already_cancelled');
  }
});

// ---- M3: owner ICS variants in service output ----

test('M3: owner copy is METHOD:PUBLISH with no ATTENDEE; visitor copy is REQUEST with PARTSTAT; DTSTAMP is the injected clock', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  await s.service.book(input('2026-12-07T10:00:00Z'));
  const visitor = s.email.sent.find((m) => m.to === 'jane@example.com' && !/cancel|reminder/i.test(m.subject));
  const owner = s.email.sent.find((m) => m.to === 'owner@example.com' && /booked/i.test(m.subject));
  assert.equal(visitor.attachments[0].content_type, 'text/calendar; charset=utf-8; method=REQUEST');
  assert.equal(owner.attachments[0].content_type, 'text/calendar; charset=utf-8; method=PUBLISH');
  assert.ok(ICS(visitor).includes('METHOD:REQUEST'));
  assert.match(ICS(visitor), /ATTENDEE;CN=Jane;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:jane@example\.com/);
  assert.ok(ICS(owner).includes('METHOD:PUBLISH'));
  assert.ok(!ICS(owner).includes('ATTENDEE'));
  assert.ok(ICS(visitor).includes('DTSTAMP:20261201T000000Z'));
});

test('M3: owner cancellation is PUBLISH + STATUS:CANCELLED with a higher SEQUENCE; visitor gets METHOD:CANCEL', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  await s.service.cancel({ token: tokenFrom(booking.manageUrl), reason: '' });
  const ownerCancel = s.email.sent.filter((m) => m.to === 'owner@example.com').at(-1);
  const visitorCancel = s.email.sent.filter((m) => m.to === 'jane@example.com').at(-1);
  assert.ok(ICS(ownerCancel).includes('METHOD:PUBLISH'));
  assert.ok(ICS(ownerCancel).includes('STATUS:CANCELLED'));
  assert.ok(ICS(ownerCancel).includes('SEQUENCE:1'));
  assert.ok(ICS(visitorCancel).includes('METHOD:CANCEL'));
  assert.equal(visitorCancel.attachments[0].content_type, 'text/calendar; charset=utf-8; method=CANCEL');
});

// ---- M2 / m5: reminders re-read before sending ----

test('m5: a booking cancelled after the reminder listing gets no reminder email', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  s.setNow('2026-12-07T09:30:00Z');
  const racing = {
    ...s.store,
    async listUpcoming(from, to) {
      const snapshot = await s.store.listUpcoming(from, to);
      await s.service.cancel({ token, reason: 'race' }); // cancelled between listing and sending
      return snapshot;
    },
  };
  const job = createReminderJob({ config: s.config, store: racing, email: s.email, slack: s.slack, log: s.log, now: s.now });
  await job.runOnce();
  const reminders = s.email.sent.filter((m) => m.to === 'jane@example.com' && /Reminder/.test(m.subject));
  assert.equal(reminders.length, 0);
});

test('m5: a booking moved after the reminder listing is not reminded at the stale time', async (t) => {
  const s = await setup();
  t.after(() => s.cleanup());
  const { booking } = await s.service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  s.setNow('2026-12-07T09:30:00Z');
  const racing = {
    ...s.store,
    async listUpcoming(from, to) {
      const snapshot = await s.store.listUpcoming(from, to);
      await s.service.reschedule({ token, startMs: Date.parse('2026-12-08T11:00:00Z') }); // beyond the 12 h notice
      return snapshot;
    },
  };
  const job = createReminderJob({ config: s.config, store: racing, email: s.email, slack: s.slack, log: s.log, now: s.now });
  await job.runOnce();
  const reminders = s.email.sent.filter((m) => m.to === 'jane@example.com' && /Reminder/.test(m.subject));
  assert.equal(reminders.length, 0, 'start changed since the snapshot: skipped');
  assert.equal(s.log.lines.filter((l) => l.level === 'error').length, 0);
  assert.ok(hashToken(token));
});
