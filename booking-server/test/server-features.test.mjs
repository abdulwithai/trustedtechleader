import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, createHandler } from '../src/server.mjs';
import { parseConfig } from '../src/config.mjs';
import { createBookingService } from '../src/bookings.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import { createCrmHandler, CRM_PREFIX } from '../src/crm/handler.mjs';
import { hashPassword } from '../src/crm/auth.mjs';
import { startFeatureJobs, validateFeature } from '../src/features/index.mjs';
import { createFakeEmail, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

// Fake feature: one public route per limiter flavour, one CRM route, a booking hook and a job. Nothing leaves the machine.
const PASSWORD = 'fake feature passphrase 1';
const SECRET = 'f'.repeat(40);
const ORIGIN = 'https://trustedtechleader.com';
const generous = {
  reads: { max: 1000, windowMs: 60_000 },
  writes: { max: 1000, windowMs: 60_000 },
  manage: { max: 1000, windowMs: 60_000 },
  contact: { max: 1000, windowMs: 60_000 },
};
const silent = { debug() {}, info() {}, warn() {}, error() {} };
const input = {
  startMs: Date.parse('2026-12-07T14:00:00Z'),
  name: 'Jane',
  email: 'jane@example.com',
  company: 'Acme',
  website: 'https://acme.example',
  need: 'Help with costs',
  timezone: 'UTC',
};

/** Builds a feature-shaped object (validated like a real feature) and the hook/job it carries. */
function makeFakeFeature(hookCalls, jobRuns) {
  return validateFeature({
    name: 'fake',
    publicRoutes: {
      'POST /fake/echo': { limiter: 'none', body: true, run: async ({ body }) => ({ body: { echoed: body.value ?? null } }) },
      'GET /fake/limited': { limiter: 'writes', run: async () => ({ body: { ok: true } }) },
      'POST /fake/chat': { limiter: 'chat', body: true, run: async () => ({ body: { ok: true } }) },
      'GET /fake/poll': { limiter: 'chatPoll', run: async () => ({ body: { ok: true } }) },
      'POST /fake/forms': { limiter: 'forms', body: true, run: async () => ({ body: { ok: true } }) },
    },
    crmRoutes: [
      { method: 'GET', pattern: /^\/fake\/ping$/, run: async () => ({ body: { pong: true } }) },
      { method: 'POST', pattern: /^\/fake\/echo$/, run: async ({ body }) => ({ body: { got: body.value ?? null } }) },
    ],
    bookingHook: { onBooked: (id) => { hookCalls.push(id); } },
    jobs: [{ name: 'tick', intervalMs: 5, run: () => { jobRuns.push(Date.now()); } }],
  }, 'fake');
}

let dataDir;
let server;
let base;
let bookingCalls;
let jobRuns;
let service;
let feature;

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'ttl-features-server-'));
  const config = parseConfig({
    ALLOWED_ORIGINS: `${ORIGIN},http://localhost:9100`,
    DATA_DIR: dataDir,
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: 'owner@example.com',
    PUBLIC_SITE_URL: ORIGIN,
  });
  bookingCalls = [];
  jobRuns = [];
  feature = makeFakeFeature(bookingCalls, jobRuns);
  const clock = () => Date.parse('2026-12-01T00:00:00Z'); // fixed, so the test booking stays in the future
  const store = await createFileStore({ dataDir, now: clock });
  const email = createFakeEmail();
  const slack = createFakeSlack({ configured: false });
  service = createBookingService({
    config, store, email, slack, log: createCapturingLog(), now: clock, hooks: [feature.bookingHook],
  });
  const leadStore = await createLeadStore({ dataDir });
  const crm = {
    leadStore,
    handler: createCrmHandler({
      leadStore,
      passwordHash: await hashPassword(PASSWORD),
      sessionSecret: SECRET,
      log: silent,
      extraRoutes: feature.crmRoutes,
      uiScripts: [],
    }),
  };
  const featureRoutes = {};
  for (const [key, def] of Object.entries(feature.publicRoutes)) featureRoutes[key] = def;
  server = createServer({ config, service, log: silent, limits: generous, featureRoutes, crm, googleAuth: () => 'unknown' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
});

test('a feature public route is reachable under /api/booking, with CORS for allowed origins', async () => {
  const res = await fetch(`${base}/api/booking/fake/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ value: 'hi' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  assert.deepEqual(await res.json(), { echoed: 'hi' });

  const denied = await fetch(`${base}/api/booking/fake/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({}),
  });
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
});

test('a feature public route rejects non-JSON bodies like built-in routes', async () => {
  const res = await fetch(`${base}/api/booking/fake/echo`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  assert.equal(res.status, 415);
});

test('a feature public route with the writes limiter is rate limited', async () => {
  const cfg = parseConfig({ ALLOWED_ORIGINS: ORIGIN, DATA_DIR: dataDir });
  const limited = createServer({
    config: cfg,
    service,
    log: silent,
    limits: { ...generous, writes: { max: 1, windowMs: 600_000 } },
    featureRoutes: feature.publicRoutes,
  });
  await new Promise((resolve) => limited.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${limited.address().port}/api/booking/fake/limited`;
  try {
    assert.equal((await fetch(url)).status, 200);
    const second = await fetch(url);
    assert.equal(second.status, 429);
    assert.equal(second.headers.get('retry-after'), '600');
  } finally {
    limited.closeAllConnections();
    await new Promise((resolve) => limited.close(resolve));
  }
});

/** A server with the fake feature routes and the given limit overrides, closed by the returned function. */
async function startLimited(limits) {
  const limited = createServer({
    config: parseConfig({ ALLOWED_ORIGINS: ORIGIN, DATA_DIR: dataDir }),
    service,
    log: silent,
    limits: { ...generous, ...limits },
    featureRoutes: feature.publicRoutes,
  });
  await new Promise((resolve) => limited.listen(0, '127.0.0.1', resolve));
  const root = `http://127.0.0.1:${limited.address().port}/api/booking`;
  const close = async () => {
    limited.closeAllConnections();
    await new Promise((resolve) => limited.close(resolve));
  };
  return { root, close };
}

const postJson = (url) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });

test('the chat limiter is overridable through limits and does not use up the forms limiter', async () => {
  const { root, close } = await startLimited({ chat: { max: 1, windowMs: 600_000 } });
  try {
    assert.equal((await postJson(`${root}/fake/chat`)).status, 200);
    const second = await postJson(`${root}/fake/chat`);
    assert.equal(second.status, 429);
    assert.equal(second.headers.get('retry-after'), '600');
    assert.equal((await postJson(`${root}/fake/forms`)).status, 200, 'forms has its own bucket');
  } finally {
    await close();
  }
});

test('the forms limiter defaults to 10 submissions per 10 minutes per IP', async () => {
  const { root, close } = await startLimited({});
  try {
    for (let i = 0; i < 10; i += 1) assert.equal((await postJson(`${root}/fake/forms`)).status, 200);
    const eleventh = await postJson(`${root}/fake/forms`);
    assert.equal(eleventh.status, 429);
    assert.equal(eleventh.headers.get('retry-after'), '600');
  } finally {
    await close();
  }
});

test('the chat poll limiter defaults to 40 per minute, with a 60 second retry-after', async () => {
  const { root, close } = await startLimited({});
  try {
    for (let i = 0; i < 40; i += 1) assert.equal((await fetch(`${root}/fake/poll`)).status, 200);
    const fortyFirst = await fetch(`${root}/fake/poll`);
    assert.equal(fortyFirst.status, 429);
    assert.equal(fortyFirst.headers.get('retry-after'), '60');
  } finally {
    await close();
  }
});

test('a feature crm route needs a session, and non-GET needs the CSRF header', async () => {
  const anon = await fetch(`${base}${CRM_PREFIX}/api/fake/ping`);
  assert.equal(anon.status, 401);

  const login = await fetch(`${base}${CRM_PREFIX}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-crm-request': '1' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  const cookie = /ttl_crm=[^;]+/.exec(login.headers.get('set-cookie'))[0];

  const ping = await fetch(`${base}${CRM_PREFIX}/api/fake/ping`, { headers: { cookie } });
  assert.equal(ping.status, 200);
  assert.deepEqual(await ping.json(), { pong: true });

  const noCsrf = await fetch(`${base}${CRM_PREFIX}/api/fake/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ value: 'x' }),
  });
  assert.equal(noCsrf.status, 403);

  const ok = await fetch(`${base}${CRM_PREFIX}/api/fake/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie, 'x-crm-request': '1' },
    body: JSON.stringify({ value: 'x' }),
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { got: 'x' });
});

test('a feature booking hook is called when a booking is made', async () => {
  const before = bookingCalls.length;
  await service.book(input);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(bookingCalls.length, before + 1);
});

test('a feature job runs on its interval and stops when stopped', async () => {
  const jobs = startFeatureJobs([feature], { log: silent });
  assert.equal(jobs.count, 1);
  await new Promise((resolve) => setTimeout(resolve, 30));
  jobs.stop();
  const atStop = jobRuns.length;
  assert.ok(atStop >= 1, 'job ran');
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(jobRuns.length, atStop);
});

describe('feature route wiring', () => {
  const config = parseConfig({ ALLOWED_ORIGINS: ORIGIN, DATA_DIR: tmpdir() });
  const handlerDeps = () => ({ config, service, log: silent, limits: generous });

  test('a feature key that collides with a built-in route throws at startup', () => {
    assert.throws(
      () => createHandler({ ...handlerDeps(), featureRoutes: { 'GET /health': { limiter: 'none', run: async () => ({ body: {} }) } } }),
      /collides with a built-in route: GET \/health/,
    );
  });

  test('an unknown limiter name throws at startup', () => {
    assert.throws(
      () => createHandler({ ...handlerDeps(), featureRoutes: { 'GET /x': { limiter: 'open', run: async () => ({ body: {} }) } } }),
      /unknown limiter/,
    );
  });
});
