import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBookingCap } from '../src/booking-cap.mjs';
import { createServer } from '../src/server.mjs';
import { ConfigError, parseConfig } from '../src/config.mjs';
import { createBookingService } from '../src/bookings.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createLogger } from '../src/logger.mjs';
import { createCapturingLog, createFakeEmail, createFakeSlack } from './support/fake-google.mjs';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const GENEROUS = { max: 1000, windowMs: 60_000 };

// ---- createBookingCap (pure, injected clock) ----

test('under the cap every request is allowed', () => {
  const cap = createBookingCap({ maxPerHour: 3, maxPerDay: 10, now: () => 0 });
  for (let i = 0; i < 3; i++) assert.equal(cap.reserve().allowed, true);
  assert.equal(cap.reserve().allowed, false);
});

test('hourly cap refuses with the wait until the oldest counted booking leaves the hour', () => {
  let t = 0;
  const cap = createBookingCap({ maxPerHour: 2, maxPerDay: 100, now: () => t });
  cap.reserve();
  t = 10_000;
  cap.reserve();
  t = 60_000;
  const refused = cap.reserve();
  assert.equal(refused.allowed, false);
  assert.equal(refused.window, 'hour');
  assert.equal(refused.max, 2);
  assert.equal(refused.firstTrip, true);
  assert.equal(refused.retryAfterSeconds, Math.ceil((HOUR_MS - 60_000) / 1000));
});

test('daily cap refuses even when the hourly cap still has room', () => {
  let t = 0;
  const cap = createBookingCap({ maxPerHour: 10, maxPerDay: 3, now: () => t });
  cap.reserve();
  t = 2 * HOUR_MS;
  cap.reserve();
  t = 5 * HOUR_MS;
  cap.reserve();
  t = 6 * HOUR_MS;
  const refused = cap.reserve();
  assert.equal(refused.allowed, false);
  assert.equal(refused.window, 'day');
  assert.equal(refused.max, 3);
  assert.equal(refused.retryAfterSeconds, Math.ceil((DAY_MS - 6 * HOUR_MS) / 1000));
});

test('window expiry frees capacity in both the hourly and the daily window', () => {
  let t = 0;
  const hourly = createBookingCap({ maxPerHour: 1, maxPerDay: 5, now: () => t });
  assert.equal(hourly.reserve().allowed, true);
  t = HOUR_MS - 1;
  assert.equal(hourly.reserve().allowed, false);
  t = HOUR_MS;
  assert.equal(hourly.reserve().allowed, true);

  t = 0;
  const daily = createBookingCap({ maxPerHour: 5, maxPerDay: 1, now: () => t });
  assert.equal(daily.reserve().allowed, true);
  t = DAY_MS - 1;
  assert.equal(daily.reserve().allowed, false);
  t = DAY_MS;
  assert.equal(daily.reserve().allowed, true);
});

test('release gives the slot back, so a failed booking does not use up the cap', () => {
  const cap = createBookingCap({ maxPerHour: 1, maxPerDay: 5, now: () => 0 });
  const reservation = cap.reserve();
  assert.equal(reservation.allowed, true);
  assert.equal(cap.reserve().allowed, false);
  reservation.release();
  assert.equal(cap.reserve().allowed, true);
});

test('firstTrip is true once per trip and again only after the cap has cleared', () => {
  let t = 0;
  const cap = createBookingCap({ maxPerHour: 1, maxPerDay: 10, now: () => t });
  assert.equal(cap.reserve().allowed, true);
  assert.equal(cap.reserve().firstTrip, true);
  assert.equal(cap.reserve().firstTrip, false);
  t = HOUR_MS;
  assert.equal(cap.reserve().allowed, true, 'the cap has cleared');
  assert.equal(cap.reserve().firstTrip, true, 'a new trip alerts again');
});

test('BOOKING_MAX_PER_HOUR and BOOKING_MAX_PER_DAY default to 10 and 30 and reject bad values', () => {
  assert.deepEqual(parseConfig({}).bookingCap, { maxPerHour: 10, maxPerDay: 30 });
  assert.deepEqual(
    parseConfig({ BOOKING_MAX_PER_HOUR: '4', BOOKING_MAX_PER_DAY: '12' }).bookingCap,
    { maxPerHour: 4, maxPerDay: 12 },
  );
  assert.throws(() => parseConfig({ BOOKING_MAX_PER_HOUR: '0' }), ConfigError);
  assert.throws(() => parseConfig({ BOOKING_MAX_PER_DAY: 'lots' }), ConfigError);
});

// ---- HTTP: POST /book with the cap ----

const silent = createLogger({ level: 'error', write: () => {} });

/**
 * Real file-store service behind a server with a fixed, injectable clock. Slots are read before
 * any booking, so they are free when the test starts.
 * @param {{ caps?: { maxPerHour: number, maxPerDay: number }, slack?: any, log?: any }} [opts]
 */
async function start({ caps = { maxPerHour: 10, maxPerDay: 30 }, slack = createFakeSlack({ configured: false }), log = silent } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'ttl-cap-test-'));
  const config = parseConfig({ DATA_DIR: dataDir, OWNER_TIMEZONE: 'UTC' });
  const store = await createFileStore({ dataDir });
  const service = createBookingService({ config, store, email: createFakeEmail({ configured: false }), slack, log });
  const clock = { t: Date.now() };
  const server = createServer({
    config,
    service,
    log,
    slack,
    now: () => clock.t,
    limits: { reads: GENEROUS, writes: GENEROUS, manage: GENEROUS, bookings: caps },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/booking`;
  const from = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 7 * DAY_MS).toISOString().slice(0, 10);
  const slots = (await (await fetch(`${base}/slots?from=${from}&to=${to}`)).json()).slots;
  return {
    base,
    clock,
    slack,
    log,
    slots,
    slotsQuery: `from=${from}&to=${to}`,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

const post = (url, body) => fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const bookBody = (start, email) => ({ start, name: 'Flow Test', email, need: 'Testing the cap', timezone: 'Europe/Berlin' });
const tokenFrom = (manageUrl) => new URL(manageUrl.replace('/#token=', '/?token=')).searchParams.get('token');
/** Lets fire-and-forget Slack work settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('hourly cap: the request over the limit gets 429 booking_capacity with Retry-After', async (t) => {
  const h = await start({ caps: { maxPerHour: 2, maxPerDay: 30 } });
  t.after(h.close);
  assert.ok(h.slots.length >= 3);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[0], 'a@example.com'))).status, 201);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[1], 'b@example.com'))).status, 201);

  const res = await post(`${h.base}/book`, bookBody(h.slots[2], 'c@example.com'));
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.equal(body.error, 'booking_capacity');
  assert.match(body.message, /hello@trustedtechleader\.com/);
  // The clock is fixed, so the oldest counted booking leaves the hour exactly 3600 s from now.
  assert.equal(res.headers.get('retry-after'), '3600');
});

test('daily cap trips when the hourly cap still has room', async (t) => {
  const h = await start({ caps: { maxPerHour: 10, maxPerDay: 2 } });
  t.after(h.close);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[0], 'a@example.com'))).status, 201);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[1], 'b@example.com'))).status, 201);
  const res = await post(`${h.base}/book`, bookBody(h.slots[2], 'c@example.com'));
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'booking_capacity');
  assert.equal(res.headers.get('retry-after'), '86400');
});

test('window expiry frees capacity on the injected clock', async (t) => {
  const h = await start({ caps: { maxPerHour: 1, maxPerDay: 30 } });
  t.after(h.close);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[0], 'a@example.com'))).status, 201);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[1], 'b@example.com'))).status, 429);
  h.clock.t += HOUR_MS;
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[1], 'b@example.com'))).status, 201);
});

test('concurrent requests cannot overshoot the cap', async (t) => {
  const h = await start({ caps: { maxPerHour: 2, maxPerDay: 30 } });
  t.after(h.close);
  const responses = await Promise.all(
    h.slots.slice(0, 5).map((start, i) => post(`${h.base}/book`, bookBody(start, `c${i}@example.com`))),
  );
  const statuses = responses.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 201, 429, 429, 429]);
});

test('validation errors, slot_taken and the honeypot do not use up the cap', async (t) => {
  const h = await start({ caps: { maxPerHour: 2, maxPerDay: 30 } });
  t.after(h.close);
  assert.equal((await post(`${h.base}/book`, { name: '' })).status, 400);
  assert.equal((await post(`${h.base}/book`, { hp: 'spam', start: h.slots[0] })).status, 200);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[0], 'a@example.com'))).status, 201);

  const taken = await post(`${h.base}/book`, bookBody(h.slots[0], 'b@example.com'));
  assert.equal(taken.status, 409);
  assert.equal((await taken.json()).error, 'slot_taken');

  // One of the two slots is still left: the failed attempts above did not count.
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[1], 'c@example.com'))).status, 201);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[2], 'd@example.com'))).status, 429);
});

test('cancel, reschedule and slots are not limited by the booking cap', async (t) => {
  const h = await start({ caps: { maxPerHour: 1, maxPerDay: 30 } });
  t.after(h.close);
  const created = await post(`${h.base}/book`, bookBody(h.slots[0], 'a@example.com'));
  assert.equal(created.status, 201);
  const token = tokenFrom((await created.json()).booking.manageUrl);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[1], 'b@example.com'))).status, 429, 'cap is full');

  assert.equal((await fetch(`${h.base}/slots?${h.slotsQuery}`)).status, 200);
  const moved = await post(`${h.base}/reschedule`, { token, start: h.slots[1] });
  assert.equal(moved.status, 200);
  const cancelled = await post(`${h.base}/cancel`, { token });
  assert.equal(cancelled.status, 200);
});

test('Slack gets one alert when the cap first trips, and another only after it clears and trips again', async (t) => {
  const slack = createFakeSlack();
  const h = await start({ caps: { maxPerHour: 1, maxPerDay: 30 }, slack });
  t.after(h.close);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[0], 'a@example.com'))).status, 201);
  for (let i = 1; i <= 3; i++) {
    assert.equal((await post(`${h.base}/book`, bookBody(h.slots[i], `x${i}@example.com`))).status, 429);
  }
  await settle();
  // slack.sent also holds the normal "New discovery call" messages, so count only the cap alerts.
  const alerts = () => slack.sent.filter((m) => /Booking cap reached/.test(m.text));
  assert.equal(alerts().length, 1, 'one alert for the whole burst');
  const text = alerts()[0].text;
  assert.doesNotMatch(text, /@|example\.com|Flow Test/, 'the alert has no visitor data');

  h.clock.t += HOUR_MS;
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[4], 'b@example.com'))).status, 201);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[5], 'c@example.com'))).status, 429);
  await settle();
  assert.equal(alerts().length, 2);
});

test('an unconfigured Slack is never called, and the cap still refuses', async (t) => {
  const slack = createFakeSlack({ configured: false });
  const h = await start({ caps: { maxPerHour: 1, maxPerDay: 30 }, slack });
  t.after(h.close);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[0], 'a@example.com'))).status, 201);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[1], 'b@example.com'))).status, 429);
  await settle();
  assert.equal(slack.sent.length, 0);
});

test('a failing Slack webhook does not change the 429 response', async (t) => {
  const log = createCapturingLog();
  const slack = createFakeSlack({ failAll: true });
  const h = await start({ caps: { maxPerHour: 1, maxPerDay: 30 }, slack, log });
  t.after(h.close);
  assert.equal((await post(`${h.base}/book`, bookBody(h.slots[0], 'a@example.com'))).status, 201);
  const res = await post(`${h.base}/book`, bookBody(h.slots[1], 'b@example.com'));
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'booking_capacity');
  await settle();
  assert.ok(log.lines.some((l) => l.level === 'error' && /alert failed/.test(l.msg)), 'the Slack failure is logged');
});
