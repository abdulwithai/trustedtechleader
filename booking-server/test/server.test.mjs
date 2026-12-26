import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, clientIp, createRateLimiter } from '../src/server.mjs';
import { parseConfig } from '../src/config.mjs';
import { createBookingService } from '../src/bookings.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createLogger } from '../src/logger.mjs';

// No .env, no Google, Resend or Slack: file storage in a temp dir, nothing leaves the machine.
const dataDir = await mkdtemp(join(tmpdir(), 'ttl-server-test-'));
const config = parseConfig({ ALLOWED_ORIGINS: 'https://trustedtechleader.com,http://localhost:9100', DATA_DIR: dataDir });
const silent = createLogger({ level: 'error', write: () => {} });
const calls = { notify: 0 };
const email = { configured: false, send: async () => { calls.notify += 1; } };
const slack = { configured: false, send: async () => { calls.notify += 1; } };
const store = await createFileStore({ dataDir });
const service = createBookingService({ config, store, email, slack, log: silent });

// Generous limits for the shared server; the rate-limit test below uses its own tight limits.
const generous = {
  reads: { max: 1000, windowMs: 60_000 },
  writes: { max: 1000, windowMs: 60_000 },
  manage: { max: 1000, windowMs: 60_000 },
};

let server;
let base;

before(async () => {
  server = createServer({ config, service, log: silent, limits: generous, googleAuth: () => 'unknown' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/booking`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
});

const json = (body, method = 'POST') => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Next few days, as YYYY-MM-DD (UTC). Always includes at least two weekdays. */
function dayRange() {
  const from = new Date();
  const to = new Date(Date.now() + 3 * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

test('health reports file storage and needs no Google', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    ok: true, google: false, email: false, slack: false, storage: 'file', zohoCalendar: false, crm: false, googleAuth: 'unknown',
  });
});

test('GET /slots returns 200 with slots when Google is not configured', async () => {
  const { from, to } = dayRange();
  const res = await fetch(`${base}/slots?from=${from}&to=${to}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.slots));
  assert.ok(body.slots.length > 0, 'expected at least one slot in the next few days');
});

test('full flow without Google: book (201, persisted), manage, cancel, then manage shows cancelled', async () => {
  const { from, to } = dayRange();
  const slots = (await (await fetch(`${base}/slots?from=${from}&to=${to}`)).json()).slots;
  const booked = await fetch(`${base}/book`, json({
    start: slots[0],
    name: 'Flow Test',
    email: 'flow@example.com',
    need: 'Testing the file mode flow',
    timezone: 'Europe/Berlin',
  }));
  assert.equal(booked.status, 201);
  const { booking } = await booked.json();
  assert.equal(booking.start, slots[0]);
  assert.equal(booking.meetLink, null);
  const token = new URL(booking.manageUrl.replace('/#token=', '/?token=')).searchParams.get('token');

  const persisted = JSON.parse(await readFile(join(dataDir, 'bookings.json'), 'utf8'));
  const record = persisted.bookings.find((r) => r.emailLower === 'flow@example.com');
  assert.ok(record, 'booking persisted to bookings.json');
  assert.equal(record.status, 'confirmed');
  assert.equal(record.tokenHash.length, 64);
  assert.ok(!JSON.stringify(persisted).includes(token), 'raw token is never stored');

  const manage = await fetch(`${base}/manage`, json({ token }));
  assert.equal(manage.status, 200);
  assert.equal((await manage.json()).booking.status, 'confirmed');

  const cancelled = await fetch(`${base}/cancel`, json({ token, reason: 'testing' }));
  assert.equal(cancelled.status, 200);
  assert.deepEqual(await cancelled.json(), { ok: true });

  const after = await (await fetch(`${base}/manage`, json({ token }))).json();
  assert.equal(after.booking.status, 'cancelled');
  assert.equal(after.booking.start, slots[0]);
});

test('GET /manage is gone: the token is no longer accepted in the query string', async () => {
  const res = await fetch(`${base}/manage?token=${'a'.repeat(43)}`);
  assert.equal(res.status, 405);
});

test('manage with an unknown token is 404 not_found', async () => {
  const res = await fetch(`${base}/manage`, json({ token: 'a'.repeat(43) }));
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'not_found');
});

test('manage requires a token in the JSON body', async () => {
  const res = await fetch(`${base}/manage`, json({}));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_input');
});

test('config endpoint exposes only public settings', async () => {
  const body = await (await fetch(`${base}/config`)).json();
  assert.deepEqual(Object.keys(body).sort(), ['auditMinutes', 'emailEnabled', 'maxDaysAhead', 'meetingMinutes', 'ownerName', 'turnstileSiteKey']);
  assert.ok(!('ownerTimezone' in body), 'the owner time zone must not be public');
  assert.ok(!('ownerLocalTimezone' in body), 'the owner local time zone must not be public');
});

async function configBody(env) {
  const cfg = parseConfig({ DATA_DIR: dataDir, ...env });
  const srv = createServer({ config: cfg, service, log: silent, limits: generous, googleAuth: () => 'unknown' });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  try {
    return await (await fetch(`http://127.0.0.1:${srv.address().port}/api/booking/config`)).json();
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
}

test('config reports emailEnabled true only when Resend is configured', async () => {
  assert.equal((await configBody({})).emailEnabled, false);
  assert.equal((await configBody({ RESEND_API_KEY: 're_test' })).emailEnabled, false, 'an API key alone is not enough');
  assert.equal((await configBody({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'Booking <booking@example.com>' })).emailEnabled, true);
});

test('config endpoint never leaks OWNER_LOCAL_TIMEZONE', async () => {
  const body = await configBody({ OWNER_TIMEZONE: 'America/New_York', OWNER_LOCAL_TIMEZONE: 'Asia/Karachi' });
  assert.ok(!JSON.stringify(body).includes('Karachi'));
});

test('honeypot returns a plausible fake success and never touches the service', async () => {
  const res = await fetch(`${base}/book`, json({ hp: 'spam', name: 'x', start: '2026-12-07T10:00:00Z' }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.booking.start, '2026-12-07T10:00:00.000Z');
  assert.equal(body.booking.end, '2026-12-07T10:20:00.000Z');
  assert.equal(body.booking.meetLink, null);
  assert.equal(body.booking.manageUrl, 'https://trustedtechleader.com/book/');
  assert.equal(calls.notify, 0);
});

test('honeypot with no usable start uses now for start', async () => {
  const before = Date.now();
  const body = await (await fetch(`${base}/book`, json({ hp: 'spam', start: 'not a date' }))).json();
  const start = Date.parse(body.booking.start);
  assert.ok(start >= before - 1000 && start <= Date.now() + 1000);
});

test('validation errors are JSON with error and message', async () => {
  const res = await fetch(`${base}/book`, json({ name: '' }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'invalid_input');
  assert.match(body.message, /start/);
});

test('POST requires application/json (blocks cross-site form posts)', async () => {
  const res = await fetch(`${base}/book`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(res.status, 415);
});

test('oversized bodies are rejected with 413', async () => {
  const res = await fetch(`${base}/book`, json({ need: 'x'.repeat(20_000) }));
  assert.equal(res.status, 413);
});

test('invalid JSON is a 400 invalid_json', async () => {
  const res = await fetch(`${base}/book`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_json');
});

test('unknown paths are 404 and wrong methods are 405', async () => {
  assert.equal((await fetch(`${base}/nope`)).status, 404);
  assert.equal((await fetch(`${base}/book`)).status, 405);
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/other`)).status, 404);
});

test('CORS echoes only allowed origins, allows the X-Booking-Token header, and answers preflight', async () => {
  const allowed = await fetch(`${base}/health`, { headers: { origin: 'https://trustedtechleader.com' } });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://trustedtechleader.com');
  const denied = await fetch(`${base}/health`, { headers: { origin: 'https://evil.example' } });
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  const preflight = await fetch(`${base}/slots`, {
    method: 'OPTIONS',
    headers: { origin: 'http://localhost:9100', 'access-control-request-method': 'GET' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:9100');
  assert.match(preflight.headers.get('access-control-allow-headers'), /X-Booking-Token/);
});

test('clientIp trusts X-Forwarded-For only from loopback, last hop', () => {
  const fake = (remote, xff) => ({ socket: { remoteAddress: remote }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  assert.equal(clientIp(fake('127.0.0.1', '203.0.113.5, 10.0.0.1')), '10.0.0.1');
  assert.equal(clientIp(fake('127.0.0.1', 'forged, 203.0.113.7')), '203.0.113.7');
  assert.equal(clientIp(fake('::ffff:127.0.0.1', '203.0.113.6')), '203.0.113.6');
  assert.equal(clientIp(fake('198.51.100.9', '203.0.113.5')), '198.51.100.9');
  assert.equal(clientIp(fake('127.0.0.1', undefined)), '127.0.0.1');
});

test('rate limiter allows max hits per window and recovers after the window', () => {
  let t = 0;
  const limiter = createRateLimiter({ max: 2, windowMs: 1000, now: () => t });
  assert.equal(limiter.take('ip'), true);
  assert.equal(limiter.take('ip'), true);
  assert.equal(limiter.take('ip'), false);
  assert.equal(limiter.take('other'), true);
  t = 1000;
  assert.equal(limiter.take('ip'), true);
  limiter.prune();
});

test('default write limit is 10 per 10 minutes per IP', async () => {
  // No limits passed: the built-in default applies. Each post is rejected by validation, but it still counts.
  const defaults = createServer({ config, service, log: silent });
  await new Promise((resolve) => defaults.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${defaults.address().port}/api/booking/cancel`;
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await fetch(url, json({ token: '' }))).status);
    assert.ok(statuses.slice(0, 10).every((status) => status !== 429), 'first 10 writes are allowed');
    assert.equal(statuses[10], 429, 'the 11th write is limited');
  } finally {
    await new Promise((resolve) => defaults.close(resolve));
  }
});

test('rate limit returns 429 rate_limited for the write bucket after the configured limit', async () => {
  // Separate server so the shared buckets above do not interfere.
  const limited = createServer({ config, service, log: silent, limits: { writes: { max: 5, windowMs: 600_000 } } });
  await new Promise((resolve) => limited.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${limited.address().port}/api/booking/cancel`;
    let last;
    for (let i = 0; i < 6; i++) last = await fetch(url, json({ token: '' }));
    assert.equal(last.status, 429);
    assert.equal((await last.json()).error, 'rate_limited');
    assert.equal(last.headers.get('retry-after'), '600');
  } finally {
    await new Promise((resolve) => limited.close(resolve));
  }
});
