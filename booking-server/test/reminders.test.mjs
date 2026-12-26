import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReminderJob } from '../src/reminders.mjs';
import { createGoogleStore } from '../src/store-google.mjs';
import { parseConfig } from '../src/config.mjs';
import { createFakeEmail, createFakeGoogle, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-07T09:00:00Z');
const OWNER = 'owner@example.com';

const config = parseConfig({
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  GOOGLE_REFRESH_TOKEN: 'refresh',
  OWNER_TIMEZONE: 'UTC',
  OWNER_EMAIL: OWNER,
  BOOKING_CALENDAR_ID: OWNER,
  BUSY_CALENDAR_IDS: OWNER,
});

/** Seeds a booking event that starts `inMs` after NOW. */
async function seed(google, inMs, email = 'jane@example.com') {
  const start = new Date(NOW + inMs).toISOString();
  const end = new Date(NOW + inMs + 20 * 60_000).toISOString();
  return google.insertEvent(OWNER, {
    summary: 'Discovery call: Jane',
    start: { dateTime: start, timeZone: 'UTC' },
    end: { dateTime: end, timeZone: 'UTC' },
    attendees: [{ email, displayName: 'Jane' }],
    extendedProperties: { private: { ttlBooking: '1', ttlTimezone: 'Europe/Berlin', ttlReminder24: '0', ttlReminder1: '0' } },
  }, { sendUpdates: 'none' });
}

/** Email double that can fail for one recipient and counts attempts. */
function emailDouble({ configured = true, failTo = null, failAll = false } = {}) {
  const sent = [];
  const attempts = [];
  const double = {
    configured,
    sent,
    attempts,
    failTo,
    failAll,
    async send(msg) {
      attempts.push(msg.to);
      if (double.failAll || (double.failTo && msg.to === double.failTo)) throw new Error('Resend responded with HTTP 500');
      sent.push(msg);
      return { ok: true };
    },
  };
  return double;
}

function job({ email, slack, google, log = createCapturingLog() }) {
  let clock = NOW;
  const store = createGoogleStore({ google, config, log, sleep: async () => {} });
  const j = createReminderJob({ config, store, email, slack, log, now: () => clock });
  return { job: j, log, setNow: (ms) => { clock = ms; } };
}

const patchKeys = (google) => google.calls
  .filter((c) => c.op === 'patchEvent')
  .map((c) => Object.keys(c.patch.extendedProperties.private).sort());

test('24h reminder is sent once, and only the changed flag is patched', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  const email = emailDouble();
  const slack = createFakeSlack({ configured: false });
  await seed(google, 20 * HOUR);
  const { job: reminders } = job({ email, slack, google });

  await reminders.runOnce();
  assert.equal(email.sent.length, 1);
  assert.match(email.sent[0].subject, /tomorrow/);
  assert.equal(email.sent[0].to, 'jane@example.com');
  assert.deepEqual(patchKeys(google), [['ttlReminder24']]);

  await reminders.runOnce();
  assert.equal(email.sent.length, 1, 'no duplicate on the next run');
});

test('1h: visitor email, owner Slack ping and owner email all fire; flags are patched; no duplicates on a second run', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  const email = emailDouble();
  const slack = createFakeSlack();
  await seed(google, 30 * 60_000);
  const { job: reminders } = job({ email, slack, google });

  await reminders.runOnce();
  assert.match(email.sent.find((m) => m.to === 'jane@example.com').subject, /1 hour/);
  assert.ok(email.sent.some((m) => m.to === OWNER && /Call in 1 hour/.test(m.subject)));
  assert.equal(slack.sent.length, 1);
  assert.deepEqual(patchKeys(google), [['ttlOwnerEmail1', 'ttlReminder1', 'ttlReminder24', 'ttlSlack1']]);

  await reminders.runOnce();
  assert.equal(email.sent.length, 2);
  assert.equal(slack.sent.length, 1);
});

test('a permanently failing visitor email does not block the owner Slack ping; flags only set after success', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  const email = emailDouble({ failTo: 'jane@example.com' });
  const slack = createFakeSlack();
  await seed(google, 30 * 60_000);
  const { job: reminders, log } = job({ email, slack, google });

  await reminders.runOnce();
  await reminders.runOnce();
  assert.equal(slack.sent.length, 1, 'Slack pinged exactly once');
  assert.equal(email.attempts.filter((t) => t === 'jane@example.com').length, 2, 'visitor email retried on each run');
  // The visitor 1h flag was never written, so it is not marked done.
  for (const keys of patchKeys(google)) assert.ok(!keys.includes('ttlReminder1'));
  assert.ok(log.lines.some((l) => l.level === 'error' && /Visitor 1h reminder failed/.test(l.msg)));
  // The owner email still went out.
  assert.equal(email.sent.filter((m) => m.to === OWNER).length, 1);
});

test('email not configured: the owner still gets the Slack 1h ping; no visitor email is attempted', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  const email = emailDouble({ configured: false });
  const slack = createFakeSlack();
  await seed(google, 30 * 60_000);
  const { job: reminders } = job({ email, slack, google });

  await reminders.runOnce();
  assert.equal(slack.sent.length, 1);
  assert.equal(email.attempts.length, 0);
  assert.ok(patchKeys(google)[0].includes('ttlSlack1'));
});

test('Google alone is enough: the job runs with no email and no Slack and does not throw', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  await seed(google, 30 * 60_000);
  const { job: reminders } = job({
    email: emailDouble({ configured: false }),
    slack: createFakeSlack({ configured: false }),
    google,
  });
  const result = await reminders.runOnce();
  assert.equal(result.processed, 1);
  assert.equal(result.error, undefined);
});

test('24h flag is written without sending when no email is configured (nothing to send)', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  await seed(google, 20 * HOUR);
  const { job: reminders } = job({
    email: emailDouble({ configured: false }),
    slack: createFakeSlack({ configured: false }),
    google,
  });
  await reminders.runOnce();
  assert.deepEqual(patchKeys(google), [['ttlReminder24']]);
});

test('bookings far in the future and cancelled bookings are not reminded', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  const email = emailDouble();
  await seed(google, 3 * 24 * HOUR);
  const cancelled = await seed(google, 30 * 60_000, 'gone@example.com');
  google.events.get(cancelled.id).status = 'cancelled';
  const { job: reminders } = job({ email, slack: createFakeSlack({ configured: false }), google });

  await reminders.runOnce();
  assert.equal(email.sent.length, 0);
  assert.equal(patchKeys(google).length, 0);
});

test('a visitor who books inside the last hour gets no duplicate reminder (flags pre-set at booking)', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  const email = emailDouble();
  const start = NOW + 30 * 60_000;
  await google.insertEvent(OWNER, {
    start: { dateTime: new Date(start).toISOString() },
    end: { dateTime: new Date(start + 20 * 60_000).toISOString() },
    attendees: [{ email: 'late@example.com', displayName: 'Late' }],
    extendedProperties: { private: { ttlBooking: '1', ttlReminder24: '1', ttlReminder1: '1', ttlSlack1: '1', ttlOwnerEmail1: '1' } },
  }, { sendUpdates: 'none' });
  const { job: reminders } = job({ email, slack: createFakeSlack(), google });
  await reminders.runOnce();
  assert.equal(email.sent.length, 0);
});

test('visitor 24h email gives up after 5 consecutive failures: flag "x", error logged once, no further attempts', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  const email = emailDouble({ failTo: 'jane@example.com' });
  await seed(google, 20 * HOUR);
  const { job: reminders, log } = job({ email, slack: createFakeSlack({ configured: false }), google });

  for (let i = 0; i < 5; i++) await reminders.runOnce();
  const event = [...google.events.values()][0];
  assert.equal(event.extendedProperties.private.ttlReminder24, 'x');
  assert.equal(event.extendedProperties.private.ttlFail24, '5');
  assert.equal(email.attempts.filter((t) => t === 'jane@example.com').length, 5);

  const giveUp = () => log.lines.filter((l) => l.level === 'error' && /giving up/.test(l.msg)).length;
  assert.equal(giveUp(), 1);

  await reminders.runOnce();
  await reminders.runOnce();
  assert.equal(email.attempts.filter((t) => t === 'jane@example.com').length, 5, 'no attempts after giving up');
  assert.equal(giveUp(), 1, 'gave-up error logged only once');
});

test('failure counter increases per run and resets to a sent flag on success', async () => {
  const google = createFakeGoogle({ calendarId: OWNER });
  const email = emailDouble({ failTo: 'jane@example.com' });
  await seed(google, 30 * 60_000);
  const { job: reminders } = job({ email, slack: createFakeSlack({ configured: false }), google });

  await reminders.runOnce();
  let priv = [...google.events.values()][0].extendedProperties.private;
  assert.equal(priv.ttlFail1, '1');
  assert.notEqual(priv.ttlReminder1, '1');

  email.failTo = null; // the address recovers before the cap
  await reminders.runOnce();
  priv = [...google.events.values()][0].extendedProperties.private;
  assert.equal(priv.ttlReminder1, '1');
  assert.equal(email.sent.filter((m) => m.to === 'jane@example.com').length, 1);
});
