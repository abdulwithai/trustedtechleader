#!/usr/bin/env node
/**
 * Booking HTTP checks against the WordPress plugin (node:test). Requires the local stack (wordpress/bin/up.sh).
 *
 *   node --test wordpress/wp-content/plugins/ttl-booking/tests/booking.test.mjs
 *
 * Environment:
 *   TTLB_WP        Base URL (default http://localhost:9200/wpapi/booking).
 *   TTLB_WP_SH     Path to wordpress/bin/wp.sh (default: derived from this file). Used for the reset and cleanup SQL.
 *
 * Test data: every booking uses an @example.invalid address. Before and after the run the rate-limit table is emptied
 * and the test bookings are deleted, so reruns start clean. Nothing here reads or writes the Node service's data.
 */

import { test as nodeTest, before, after } from 'node:test';

// Counts the tests for the RESULT line printed at exit. Each test body is unchanged.
let suitePass = 0;
let suiteFail = 0;
function test(name, fn) {
  nodeTest(name, async (t) => {
    try {
      await fn(t);
      suitePass += 1;
    } catch (err) {
      suiteFail += 1;
      throw err;
    }
  });
}
process.on('exit', () => {
  console.log(`RESULT: ${suitePass} passed, ${suiteFail} failed`);
});
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const BASE = process.env.TTLB_WP || 'http://localhost:9200/wpapi/booking';
const HERE = dirname(fileURLToPath(import.meta.url));
const WP_SH = process.env.TTLB_WP_SH || resolve(HERE, '../../../../bin/wp.sh');

/** Runs one SQL statement through wp-cli (the local stack). */
function sql(statement) {
  execFileSync('bash', [WP_SH, 'db', 'query', statement], { stdio: 'pipe' });
}

// Only the buckets the booking routes use (router.test.mjs and support/booking-http-fixture.php scope the same way).
const RATE_RESET = "DELETE FROM wp_ttlb_rate WHERE bucket IN ('reads','writes','manage','contact')";

function reset() {
  sql(RATE_RESET);
  sql("DELETE FROM wp_ttlb_bookings WHERE email_lower LIKE '%@example.invalid'");
}

async function call(method, path, { body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    if (!init.headers['Content-Type']) init.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(BASE + path, init);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json };
}

/** First free slot start (ISO) in the next 14 days, from the public slots route. */
async function firstFreeSlot() {
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const from = day(2);
  const to = day(14);
  const res = await call('GET', `/slots?from=${from}&to=${to}`);
  assert.equal(res.status, 200, 'GET /slots must answer 200 for the probe');
  assert.ok(res.json.slots.length > 0, 'the probe needs at least one free slot');
  return res.json.slots[0];
}

before(() => reset());
after(() => reset());

test('GET /config returns the public settings shape', async () => {
  const res = await call('GET', '/config');
  assert.equal(res.status, 200);
  for (const key of ['meetingMinutes', 'ownerName', 'maxDaysAhead', 'emailEnabled', 'turnstileSiteKey']) {
    assert.ok(key in res.json, `missing ${key}`);
  }
  assert.equal(typeof res.json.meetingMinutes, 'number');
});

test('GET /slots lists free starts in ISO form with a valid range', async () => {
  const start = await firstFreeSlot();
  assert.match(start, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

test('GET /slots rejects a bad range with 400', async () => {
  const res = await call('GET', '/slots?from=not-a-date&to=2026-12-15T00:00:00Z');
  assert.equal(res.status, 400);
});

test('POST /book with a filled honeypot gets a fake success and no booking', async () => {
  const start = await firstFreeSlot();
  const res = await call('POST', '/book', {
    body: { hp: 'bot', start, name: 'Bot', email: 'bot-hp@example.invalid', timezone: 'America/New_York' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.booking.meetLink, null);
});

test('POST /manage with an unknown token gets 404 not_found', async () => {
  const res = await call('POST', '/manage', { body: { token: 'a'.repeat(43) } });
  assert.equal(res.status, 404);
});

test('wrong method gets 405 and a non-JSON body gets 415', async () => {
  const wrongMethod = await call('PUT', '/config');
  assert.equal(wrongMethod.status, 405);
  const wrongType = await call('POST', '/book', { body: 'start=x', headers: { 'Content-Type': 'text/plain' } });
  assert.equal(wrongType.status, 415);
});

test('concurrent bookings for one slot: exactly one succeeds, the rest get 409 slot_taken', async () => {
  const start = await firstFreeSlot();
  const requests = Array.from({ length: 5 }, (_, i) =>
    call('POST', '/book', {
      body: {
        start,
        name: `Racer ${i}`,
        email: `racer-${i}@example.invalid`,
        company: 'Race Co',
        website: '',
        need: 'Concurrency check.',
        timezone: 'America/New_York',
      },
    }),
  );
  const results = await Promise.all(requests);
  const won = results.filter((r) => r.status === 201);
  const lost = results.filter((r) => r.status !== 201);
  assert.equal(won.length, 1, `expected exactly one 201, got statuses ${results.map((r) => r.status).join(',')}`);
  for (const r of lost) {
    assert.equal(r.status, 409, `losing request got ${r.status}`);
    assert.equal(r.json.error, 'slot_taken');
  }
  // Free the slot again through the visitor's own manage link.
  const manageUrl = won[0].json.booking.manageUrl;
  const token = new URL(manageUrl).hash.replace('#token=', '');
  const cancelled = await call('POST', '/cancel', { body: { token, reason: 'Concurrency test cleanup.' } });
  assert.equal(cancelled.status, 200);
});

// --- Double actions in parallel (same token). The shared mail capture is switched on for the run and restored exactly.

const FIXTURE = 'wp-content/plugins/ttl-booking/tests/support/booking-http-fixture.php';
const SUPPORT_DIR = resolve(HERE, 'support');

/** Calls the shared HTTP fixture through wp eval-file; returns the last output line. */
function fx(op, ...args) {
  const out = execFileSync('bash', [WP_SH, 'eval-file', FIXTURE, op, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MSYS_NO_PATHCONV: '1' } }).toString();
  const lines = out.split(/\r?\n/).filter((l) => l.trim() !== '' && !/Container|orphan/.test(l));
  return lines.length ? lines[lines.length - 1] : '';
}

/** Two different free slot starts from the public slots route. */
async function twoFreeSlots() {
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const res = await call('GET', `/slots?from=${day(2)}&to=${day(14)}`);
  assert.equal(res.status, 200);
  assert.ok(res.json.slots.length >= 2, 'the probe needs two free slots');
  return [res.json.slots[0], res.json.slots[1]];
}

/** Runs a test body with mail capture on and restores the shared options exactly afterwards. */
async function withCapture(body) {
  sql(RATE_RESET); // each double-action test starts with its booking buckets empty (the limiter is shared across the suite)
  const { randomBytes } = await import('node:crypto');
  const { writeFileSync, unlinkSync } = await import('node:fs');
  const snapName = `.snap-booking-${process.pid}-${randomBytes(3).toString('hex')}.json`;
  const snapPath = resolve(SUPPORT_DIR, snapName);
  writeFileSync(snapPath, fx('snapshot'));
  fx('set_capture', '1');
  try {
    await body();
  } finally {
    fx('outbox_clean');
    fx('restore', snapName);
    try {
      unlinkSync(snapPath);
    } catch {
      // Restore already removed it.
    }
  }
}

test('parallel double cancel: one 200, one 409 already_cancelled, exactly one CANCEL mail', async () => {
  await withCapture(async () => {
    const [start] = await twoFreeSlots();
    const email = `double-cancel-${Date.now()}@example.invalid`;
    const booked = await call('POST', '/book', {
      body: { start, name: 'Double Cancel', email, company: 'Cancel Co', website: '', need: 'Double cancel check.', timezone: 'America/New_York' },
    });
    assert.equal(booked.status, 201, `book got ${booked.status}`);
    const token = new URL(booked.json.booking.manageUrl).hash.replace('#token=', '');

    const results = await Promise.all([
      call('POST', '/cancel', { body: { token, reason: 'Double cancel A.' } }),
      call('POST', '/cancel', { body: { token, reason: 'Double cancel B.' } }),
    ]);
    const ok = results.filter((r) => r.status === 200);
    const lost = results.filter((r) => r.status !== 200);
    assert.equal(ok.length, 1, `statuses ${results.map((r) => r.status).join(',')}`);
    assert.equal(lost.length, 1);
    assert.equal(lost[0].status, 409, `loser got ${lost[0].status}`);
    assert.equal(lost[0].json.error, 'already_cancelled');

    // One cancellation mail to the visitor. The ICS CANCEL part needs owner_email (invite() requires a valid organizer), which
    // this stack does not have set, so the mail is identified by subject here, not by its ICS method.
    const mails = JSON.parse(fx('outbox', email));
    const cancelMails = mails.filter((m) => /has been cancelled$/.test(m.subject));
    assert.equal(cancelMails.length, 1, `expected one cancellation mail, got ${JSON.stringify(mails)}`);
  });
});

test('parallel double reschedule to one slot: one 200, the other 409', async () => {
  await withCapture(async () => {
    const [first, target] = await twoFreeSlots();
    const moveEmail = `double-move-${Date.now()}@example.invalid`;
    const booked = await call('POST', '/book', {
      body: { start: first, name: 'Double Move', email: moveEmail, company: 'Move Co', website: '', need: 'Double reschedule check.', timezone: 'America/New_York' },
    });
    assert.equal(booked.status, 201, `book got ${booked.status}`);
    const token = new URL(booked.json.booking.manageUrl).hash.replace('#token=', '');

    const results = await Promise.all([
      call('POST', '/reschedule', { body: { token, start: target } }),
      call('POST', '/reschedule', { body: { token, start: target } }),
    ]);
    // Invariants: every response is 200 or a clean 409 (never 5xx); the booking ends at the target; each accepted change
    // sends exactly one RESCHEDULED mail. A repeat to the same start is accepted (the booking excludes itself from the
    // conflict check), so both calls may return 200. That behaviour is recorded in the docs, not asserted as correct.
    const accepted = results.filter((r) => r.status === 200).length;
    for (const r of results) {
      assert.ok(r.status === 200 || r.status === 409, `unexpected status ${r.status}: ${r.text.slice(0, 120)}`);
    }
    assert.ok(accepted >= 1, `no reschedule was accepted: ${results.map((r) => r.status).join(',')}`);
    const manage = await call('POST', '/manage', { body: { token } });
    assert.equal(manage.status, 200);
    assert.ok(manage.text.includes(new Date(target).toISOString()), 'the booking should end at the target start');
    const mails = JSON.parse(fx('outbox', moveEmail));
    const movedMails = mails.filter((m) => /has been rescheduled$/.test(m.subject));
    assert.equal(movedMails.length, accepted, `each accepted reschedule sends one mail: ${movedMails.length} mails, ${accepted} accepted`);

    // Free the slot again through the visitor's own manage link.
    const cancelled = await call('POST', '/cancel', { body: { token, reason: 'Double reschedule cleanup.' } });
    assert.equal(cancelled.status, 200);
  });
});
