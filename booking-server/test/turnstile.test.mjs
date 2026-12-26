import { test, after } from 'node:test';
import './support/keep-alive.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/server.mjs';
import { ConfigError, describeConfig, parseConfig } from '../src/config.mjs';
import { createBookingService } from '../src/bookings.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createLogger } from '../src/logger.mjs';
import { createTurnstileVerifier, SITEVERIFY_URL } from '../src/turnstile.mjs';

// Nothing here talks to Cloudflare: verifiers are injected or built with a fake fetch.
const SITE_KEY = '1x00000000000000000000AA';
const SECRET_KEY = 'test-secret-key-must-never-leak';
const GOOD = 'good-token-value';
const dirs = [];
const generous = {
  reads: { max: 1000, windowMs: 60_000 },
  writes: { max: 1000, windowMs: 60_000 },
  manage: { max: 1000, windowMs: 60_000 },
  contact: { max: 1000, windowMs: 60_000 },
};

after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

/** Fake verifier: accepts GOOD, records every call. */
function fakeVerifier(verdictFor = (token) => (token === GOOD ? { ok: true } : { ok: false, reason: 'invalid' })) {
  const calls = [];
  return {
    calls,
    verify: async (token, ip) => {
      calls.push({ token, ip });
      return verdictFor(token);
    },
  };
}

/** Starts a booking server on a temp dir. Captures every log line at debug level. */
async function startServer({ env = {}, turnstile = null, limits = {}, slack = null } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'ttl-turnstile-test-'));
  dirs.push(dataDir);
  const config = parseConfig({ ALLOWED_ORIGINS: 'https://trustedtechleader.com', DATA_DIR: dataDir, ...env });
  const logLines = [];
  const log = createLogger({ level: 'debug', write: (line) => logLines.push(String(line)) });
  const store = await createFileStore({ dataDir });
  const email = { configured: false, send: async () => {} };
  const slackStub = slack ?? { configured: false, send: async () => {} };
  const service = createBookingService({ config, store, email, slack: slackStub, log });
  const server = createServer({ config, service, log, limits: { ...generous, ...limits }, turnstile, slack: slackStub });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/booking`;
  return {
    base,
    config,
    logLines,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const json = (body, method = 'POST') => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Free slot start times for the next few days. */
async function freeSlots(base) {
  const from = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  return (await (await fetch(`${base}/slots?from=${from}&to=${to}`)).json()).slots;
}

const bookBody = (start, email, extra = {}) => ({
  start,
  name: 'Turnstile Test',
  email,
  need: 'Testing the CAPTCHA flow',
  timezone: 'Europe/Berlin',
  ...extra,
});

/** Manage token from the manageUrl returned by a booking. */
function tokenFrom(booking) {
  return new URL(booking.manageUrl.replace('/#token=', '/?token=')).searchParams.get('token');
}

// ---- config ---------------------------------------------------------------

test('config: both keys unset means the CAPTCHA is off', () => {
  const cfg = parseConfig({});
  assert.equal(cfg.turnstile.enabled, false);
  assert.equal(cfg.turnstile.siteKey, null);
  assert.equal(cfg.turnstile.secretKey, null);
  assert.equal(describeConfig(cfg).turnstile, false);
});

test('config: both keys set (trimmed) means the CAPTCHA is on', () => {
  const cfg = parseConfig({ TURNSTILE_SITE_KEY: ` ${SITE_KEY} `, TURNSTILE_SECRET_KEY: ` ${SECRET_KEY}\n` });
  assert.equal(cfg.turnstile.enabled, true);
  assert.equal(cfg.turnstile.siteKey, SITE_KEY);
  assert.equal(cfg.turnstile.secretKey, SECRET_KEY);
});

test('config: setting only one of the two keys is a ConfigError (site key alone)', () => {
  assert.throws(() => parseConfig({ TURNSTILE_SITE_KEY: SITE_KEY }), ConfigError);
});

test('config: setting only one of the two keys is a ConfigError (secret alone)', () => {
  assert.throws(() => parseConfig({ TURNSTILE_SECRET_KEY: SECRET_KEY }), (err) => {
    assert.ok(err instanceof ConfigError);
    assert.match(err.message, /TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY/);
    assert.ok(!err.message.includes(SECRET_KEY), 'the error must not echo the secret');
    return true;
  });
});

test('config: a whitespace-only key counts as unset', () => {
  assert.equal(parseConfig({ TURNSTILE_SITE_KEY: '   ', TURNSTILE_SECRET_KEY: '   ' }).turnstile.enabled, false);
  assert.throws(() => parseConfig({ TURNSTILE_SITE_KEY: SITE_KEY, TURNSTILE_SECRET_KEY: '  ' }), ConfigError);
});

// ---- verifier module ------------------------------------------------------

test('verifier posts form-encoded secret, response and remoteip to siteverify', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init, body: new URLSearchParams(init.body) };
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const verifier = createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl });
  assert.deepEqual(await verifier.verify(GOOD, '203.0.113.7'), { ok: true });
  assert.equal(seen.url, SITEVERIFY_URL);
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.body.get('secret'), SECRET_KEY);
  assert.equal(seen.body.get('response'), GOOD);
  assert.equal(seen.body.get('remoteip'), '203.0.113.7');
  assert.ok(seen.init.signal, 'a timeout signal is attached');
});

test('verifier omits remoteip when the IP is unknown', async () => {
  let body;
  const fetchImpl = async (url, init) => {
    body = new URLSearchParams(init.body);
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };
  await createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl }).verify(GOOD, 'unknown');
  assert.equal(body.has('remoteip'), false);
});

test('verifier: success:false with a visitor error code is invalid', async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), { status: 200 });
  assert.deepEqual(await createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl }).verify('bad'), { ok: false, reason: 'invalid' });
});

test('verifier: a bad or reused token (timeout-or-duplicate) is invalid', async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify({ success: false, 'error-codes': ['timeout-or-duplicate'] }), { status: 200 });
  assert.deepEqual(await createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl }).verify('used'), { ok: false, reason: 'invalid' });
});

test('verifier: a server-side error code (bad secret, internal error) is unavailable, not a visitor failure', async () => {
  for (const code of ['invalid-input-secret', 'missing-input-secret', 'internal-error']) {
    const fetchImpl = async () => new Response(JSON.stringify({ success: false, 'error-codes': [code] }), { status: 200 });
    assert.deepEqual(
      await createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl }).verify(GOOD),
      { ok: false, reason: 'unavailable' },
      code,
    );
  }
});

test('verifier: network error, non-2xx and bad JSON are all unavailable', async () => {
  const cases = [
    async () => { throw new TypeError('fetch failed'); },
    async () => new Response('nope', { status: 500 }),
    async () => new Response('<html>not json</html>', { status: 200 }),
  ];
  for (const fetchImpl of cases) {
    assert.deepEqual(await createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl }).verify(GOOD), { ok: false, reason: 'unavailable' });
  }
});

test('verifier: a hung request times out as unavailable', async () => {
  const fetchImpl = (url, { signal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const started = Date.now();
  const result = await createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl, timeoutMs: 20 }).verify(GOOD);
  assert.deepEqual(result, { ok: false, reason: 'unavailable' });
  assert.ok(Date.now() - started < 2000, 'the timeout fires instead of waiting');
});

test('verifier error results never contain the secret or the token', async () => {
  const fetchImpl = async () => { throw new Error(`boom ${SECRET_KEY} ${GOOD}`); };
  const result = await createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl }).verify(GOOD);
  assert.ok(!JSON.stringify(result).includes(SECRET_KEY));
  assert.ok(!JSON.stringify(result).includes(GOOD));
});

// ---- HTTP: disabled -------------------------------------------------------

test('disabled: /config reports turnstileSiteKey null and /book works without a token', async () => {
  const verifier = fakeVerifier();
  const srv = await startServer({ turnstile: verifier });
  try {
    assert.equal((await (await fetch(`${srv.base}/config`)).json()).turnstileSiteKey, null);
    const slots = await freeSlots(srv.base);
    const res = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'off@example.com')));
    assert.equal(res.status, 201);
    assert.equal(verifier.calls.length, 0, 'no verification when the CAPTCHA is off');
  } finally {
    await srv.close();
  }
});

// ---- HTTP: enabled --------------------------------------------------------

const enabledEnv = { TURNSTILE_SITE_KEY: SITE_KEY, TURNSTILE_SECRET_KEY: SECRET_KEY };

test('enabled: /config returns the site key and never the secret', async () => {
  const srv = await startServer({ env: enabledEnv, turnstile: fakeVerifier() });
  try {
    const text = await (await fetch(`${srv.base}/config`)).text();
    const body = JSON.parse(text);
    assert.equal(body.turnstileSiteKey, SITE_KEY);
    assert.ok(!text.includes(SECRET_KEY), 'the secret is never returned');
  } finally {
    await srv.close();
  }
});

test('enabled: a missing or empty token is 400 captcha_failed and is not verified', async () => {
  const verifier = fakeVerifier();
  const srv = await startServer({ env: enabledEnv, turnstile: verifier });
  try {
    const slots = await freeSlots(srv.base);
    for (const extra of [{}, { turnstileToken: '' }, { turnstileToken: '   ' }, { turnstileToken: 'x'.repeat(2049) }]) {
      const res = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'missing@example.com', extra)));
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.error, 'captcha_failed');
      assert.equal(body.message, 'Please complete the security check and try again.');
    }
    assert.equal(verifier.calls.length, 0, 'an empty or oversized token never reaches Cloudflare');
  } finally {
    await srv.close();
  }
});

test('enabled: an invalid token is 400 captcha_failed', async () => {
  const srv = await startServer({ env: enabledEnv, turnstile: fakeVerifier() });
  try {
    const slots = await freeSlots(srv.base);
    const res = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'invalid@example.com', { turnstileToken: 'bad' })));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'captcha_failed');
  } finally {
    await srv.close();
  }
});

test('enabled: an unavailable check is 503 captcha_unavailable with the email fallback (fail closed)', async () => {
  const srv = await startServer({
    env: enabledEnv,
    turnstile: fakeVerifier(() => ({ ok: false, reason: 'unavailable' })),
  });
  try {
    const slots = await freeSlots(srv.base);
    const res = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'down@example.com', { turnstileToken: GOOD })));
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error, 'captcha_unavailable');
    assert.equal(
      body.message,
      'The security check is temporarily unavailable. Please try again in a few minutes or email hello@trustedtechleader.com.',
    );
  } finally {
    await srv.close();
  }
});

test('enabled: a verifier that throws is 503 captcha_unavailable, not a 500', async () => {
  const srv = await startServer({
    env: enabledEnv,
    turnstile: { verify: async () => { throw new Error('unexpected'); } },
  });
  try {
    const slots = await freeSlots(srv.base);
    const res = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'throws@example.com', { turnstileToken: GOOD })));
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'captcha_unavailable');
  } finally {
    await srv.close();
  }
});

test('enabled: Cloudflare 500, network failure and timeout through the real verifier are all 503', async () => {
  const failures = [
    async () => new Response('down', { status: 500 }),
    async () => { throw new TypeError('fetch failed'); },
    (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
  ];
  for (const fetchImpl of failures) {
    const srv = await startServer({
      env: enabledEnv,
      turnstile: createTurnstileVerifier({ secretKey: SECRET_KEY, fetchImpl, timeoutMs: 20 }),
    });
    try {
      const slots = await freeSlots(srv.base);
      const res = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'net@example.com', { turnstileToken: GOOD })));
      assert.equal(res.status, 503);
      assert.equal((await res.json()).error, 'captcha_unavailable');
    } finally {
      await srv.close();
    }
  }
});

test('enabled: a valid token books (201) and the verifier gets the client IP', async () => {
  const verifier = fakeVerifier();
  const srv = await startServer({ env: enabledEnv, turnstile: verifier });
  try {
    const slots = await freeSlots(srv.base);
    const res = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'valid@example.com', { turnstileToken: GOOD })));
    assert.equal(res.status, 201);
    assert.equal((await res.json()).booking.start, slots[0]);
    assert.equal(verifier.calls.length, 1);
    assert.equal(verifier.calls[0].token, GOOD);
    assert.ok(verifier.calls[0].ip && verifier.calls[0].ip !== 'unknown', 'the client IP is passed to the verifier');
  } finally {
    await srv.close();
  }
});

test('enabled: failed verification does not consume the booking cap', async () => {
  // Cap of one booking. Two failed checks first, then a valid one must still get the single slot.
  const srv = await startServer({
    env: enabledEnv,
    turnstile: fakeVerifier(),
    limits: { bookings: { maxPerHour: 1, maxPerDay: 1 } },
  });
  try {
    const slots = await freeSlots(srv.base);
    for (const token of ['bad-1', 'bad-2']) {
      const res = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'cap@example.com', { turnstileToken: token })));
      assert.equal((await res.json()).error, 'captcha_failed');
    }
    const ok = await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'cap@example.com', { turnstileToken: GOOD })));
    assert.equal(ok.status, 201, 'the failed checks did not use the cap');
    // The cap is now full, so a second valid booking is refused by the cap, not by the CAPTCHA.
    const refused = await fetch(`${srv.base}/book`, json(bookBody(slots[1], 'cap2@example.com', { turnstileToken: GOOD })));
    assert.equal(refused.status, 429);
    assert.equal((await refused.json()).error, 'booking_capacity');
  } finally {
    await srv.close();
  }
});

test('enabled: honeypot still returns the fake success and never calls the verifier', async () => {
  const verifier = fakeVerifier();
  const srv = await startServer({ env: enabledEnv, turnstile: verifier });
  try {
    const res = await fetch(`${srv.base}/book`, json({ hp: 'spam', start: '2026-12-07T10:00:00Z' }));
    assert.equal(res.status, 200);
    assert.equal((await res.json()).ok, true);
    assert.equal(verifier.calls.length, 0);
  } finally {
    await srv.close();
  }
});

test('enabled: cancel and reschedule need no CAPTCHA token', async () => {
  const verifier = fakeVerifier();
  const srv = await startServer({ env: enabledEnv, turnstile: verifier });
  try {
    const slots = await freeSlots(srv.base);
    const first = await (await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'manage@example.com', { turnstileToken: GOOD })))).json();
    const token = tokenFrom(first.booking);
    assert.equal(verifier.calls.length, 1);

    const moved = await fetch(`${srv.base}/reschedule`, json({ token, start: slots[3] }));
    assert.equal(moved.status, 200, 'reschedule without a token is allowed');

    const cancelled = await fetch(`${srv.base}/cancel`, json({ token, reason: 'changed plans' }));
    assert.equal(cancelled.status, 200, 'cancel without a token is allowed');
    assert.deepEqual(await cancelled.json(), { ok: true });
    assert.equal(verifier.calls.length, 1, 'manage actions never call the verifier');
  } finally {
    await srv.close();
  }
});

test('enabled: the secret and the token never appear in responses or logs', async () => {
  const srv = await startServer({
    env: enabledEnv,
    turnstile: createTurnstileVerifier({
      secretKey: SECRET_KEY,
      fetchImpl: async () => new Response('down', { status: 500 }),
    }),
  });
  try {
    const slots = await freeSlots(srv.base);
    const responses = [];
    const leakToken = 'leaky-visitor-token-abcdef';
    responses.push(await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'log@example.com', { turnstileToken: leakToken }))));
    responses.push(await fetch(`${srv.base}/book`, json(bookBody(slots[0], 'log2@example.com'))));
    responses.push(await fetch(`${srv.base}/config`));
    const texts = await Promise.all(responses.map((r) => r.text()));
    for (const text of texts) {
      assert.ok(!text.includes(SECRET_KEY), 'secret not in a response');
      assert.ok(!text.includes(leakToken), 'token not in a response');
    }
    const logs = srv.logLines.join('\n');
    assert.ok(logs.length > 0, 'the 503 was logged');
    assert.ok(!logs.includes(SECRET_KEY), 'secret not in logs');
    assert.ok(!logs.includes(leakToken), 'token not in logs');
  } finally {
    await srv.close();
  }
});

// ---- HTTP: contact form and CRM forms -------------------------------------

/** A Slack stub that records each message. Contact is delivered through Slack here (no email, no CRM). */
function fakeSlack() {
  const sent = [];
  return { configured: true, sent, send: async (payload) => { sent.push(payload); return {}; } };
}

const contactBody = (extra = {}) => ({
  name: 'Contact Tester',
  email: 'contact@example.com',
  message: 'Hello, I would like to talk about a project.',
  consent: true,
  ...extra,
});

test('contact, CAPTCHA on: a missing token is 400 captcha_failed and nothing is sent', async () => {
  const verifier = fakeVerifier();
  const slack = fakeSlack();
  const srv = await startServer({ env: enabledEnv, turnstile: verifier, slack });
  try {
    const res = await fetch(`${srv.base}/contact`, json(contactBody()));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'captcha_failed');
    assert.equal(verifier.calls.length, 0, 'no verification without a token');
    assert.equal(slack.sent.length, 0, 'nothing is sent to Slack');
  } finally {
    await srv.close();
  }
});

test('contact, CAPTCHA on: a valid token delivers the message and the verifier gets the token', async () => {
  const verifier = fakeVerifier();
  const slack = fakeSlack();
  const srv = await startServer({ env: enabledEnv, turnstile: verifier, slack });
  try {
    const res = await fetch(`${srv.base}/contact`, json(contactBody({ turnstileToken: GOOD })));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(verifier.calls.length, 1);
    assert.equal(verifier.calls[0].token, GOOD);
    assert.equal(slack.sent.length, 1);
  } finally {
    await srv.close();
  }
});

test('contact, CAPTCHA on: an unavailable check is 503 captcha_unavailable and nothing is sent', async () => {
  const slack = fakeSlack();
  const srv = await startServer({
    env: enabledEnv,
    turnstile: fakeVerifier(() => ({ ok: false, reason: 'unavailable' })),
    slack,
  });
  try {
    const res = await fetch(`${srv.base}/contact`, json(contactBody({ turnstileToken: GOOD })));
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'captcha_unavailable');
    assert.equal(slack.sent.length, 0);
  } finally {
    await srv.close();
  }
});

test('contact, CAPTCHA on: a tripped honeypot gets the fake success and never calls the verifier', async () => {
  const verifier = fakeVerifier();
  const slack = fakeSlack();
  const srv = await startServer({ env: enabledEnv, turnstile: verifier, slack });
  try {
    const res = await fetch(`${srv.base}/contact`, json(contactBody({ hp: 'http://spam.example' })));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(verifier.calls.length, 0);
    assert.equal(slack.sent.length, 0);
  } finally {
    await srv.close();
  }
});

test('contact, CAPTCHA off: the message is delivered without a token and the verifier is never called', async () => {
  const verifier = fakeVerifier();
  const slack = fakeSlack();
  const srv = await startServer({ turnstile: verifier, slack });
  try {
    const res = await fetch(`${srv.base}/contact`, json(contactBody()));
    assert.equal(res.status, 200);
    assert.equal(verifier.calls.length, 0);
    assert.equal(slack.sent.length, 1);
  } finally {
    await srv.close();
  }
});
