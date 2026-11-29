import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, clientIp, createRateLimiter } from '../src/server.mjs';
import { parseConfig } from '../src/config.mjs';
import { createBookingService } from '../src/bookings.mjs';
import { createLogger } from '../src/logger.mjs';

// No Google, Resend or Slack configured: everything runs locally with no network calls.
const config = parseConfig({ ALLOWED_ORIGINS: 'https://trustedtechleader.com,http://localhost:9100' });
const silent = createLogger({ level: 'error', write: () => {} });
const calls = { notify: 0 };
const email = { configured: false, send: async () => { calls.notify += 1; } };
const slack = { configured: false, send: async () => { calls.notify += 1; } };
const service = createBookingService({ config, google: null, email, slack, log: silent });

let server;
let base;

// Generous limits here: the rate-limit test below uses its own server with tight limits.
const generous = { reads: { max: 1000, windowMs: 60_000 }, writes: { max: 1000, windowMs: 60_000 } };

before(async () => {
  server = createServer({ config, service, log: silent, limits: generous });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/booking`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const json = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('health works without any integration configured', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, google: false, email: false, slack: false });
});

test('slots returns 503 not_configured when Google is missing', async () => {
  const res = await fetch(`${base}/slots?from=2026-12-01&to=2026-12-02`);
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error, 'not_configured');
  assert.equal(typeof body.message, 'string');
});

test('book, manage, cancel and reschedule return 503 when Google is missing', async () => {
  const bookBody = {
    start: '2026-12-07T10:00:00Z',
    name: 'Jane',
    email: 'jane@example.com',
    need: 'Help',
    timezone: 'Europe/Berlin',
  };
  assert.equal((await fetch(`${base}/book`, json(bookBody))).status, 503);
  assert.equal((await fetch(`${base}/manage?token=${'a'.repeat(43)}`)).status, 503);
  assert.equal((await fetch(`${base}/cancel`, json({ token: 'a'.repeat(43) }))).status, 503);
  assert.equal((await fetch(`${base}/reschedule`, json({ token: 'a'.repeat(43), start: '2026-12-07T10:00:00Z' }))).status, 503);
});

test('config endpoint exposes only public settings', async () => {
  const body = await (await fetch(`${base}/config`)).json();
  assert.deepEqual(Object.keys(body).sort(), ['maxDaysAhead', 'meetingMinutes', 'ownerName', 'ownerTimezone']);
});

test('honeypot returns a fake 200 and never touches the service', async () => {
  const res = await fetch(`${base}/book`, json({ hp: 'spam', name: 'x' }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  assert.equal(calls.notify, 0);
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

test('CORS echoes only allowed origins and answers preflight', async () => {
  const allowed = await fetch(`${base}/health`, { headers: { origin: 'https://trustedtechleader.com' } });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://trustedtechleader.com');
  const denied = await fetch(`${base}/health`, { headers: { origin: 'https://evil.example' } });
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  const preflight = await fetch(`${base}/book`, {
    method: 'OPTIONS',
    headers: { origin: 'http://localhost:9100', 'access-control-request-method': 'POST' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:9100');
});

test('clientIp trusts X-Forwarded-For only from loopback, first hop', () => {
  const fake = (remote, xff) => ({ socket: { remoteAddress: remote }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  assert.equal(clientIp(fake('127.0.0.1', '203.0.113.5, 10.0.0.1')), '203.0.113.5');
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
});

test('rate limit returns 429 rate_limited for the write bucket after 5 posts', async () => {
  // Separate server so the shared write bucket of the tests above does not interfere.
  const limited = createServer({ config, service, log: silent, limits: { writes: { max: 5, windowMs: 600_000 } } });
  await new Promise((resolve) => limited.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${limited.address().port}/api/booking/cancel`;
    let last;
    for (let i = 0; i < 6; i++) last = await fetch(url, json({ token: '' }));
    assert.equal(last.status, 429);
    assert.equal((await last.json()).error, 'rate_limited');
  } finally {
    await new Promise((resolve) => limited.close(resolve));
  }
});
