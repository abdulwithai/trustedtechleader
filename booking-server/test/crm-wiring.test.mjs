import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, createCrmBookingHook } from '../src/server.mjs';
import { parseConfig } from '../src/config.mjs';
import { createBookingService } from '../src/bookings.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import { createCrmHandler } from '../src/crm/handler.mjs';
import { hashPassword } from '../src/crm/auth.mjs';
import { createLogger } from '../src/logger.mjs';
import { createFakeEmail, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

// Nothing leaves the machine: file storage in a temp dir, fake mail/Slack, a fake or in-temp CRM.
const silent = createLogger({ level: 'error', write: () => {} });
const generous = {
  reads: { max: 1000, windowMs: 60_000 },
  writes: { max: 1000, windowMs: 60_000 },
  manage: { max: 1000, windowMs: 60_000 },
  contact: { max: 1000, windowMs: 60_000 },
};
const contactBody = () => ({
  name: 'Dana Example',
  email: 'dana@example.com',
  company: 'Example Plumbing',
  message: 'We need more local leads for our plumbing business.',
  consent: true,
  hp: '',
});

/** Fake CRM: answers under /crm with a marker body, and records recordEvent calls. */
function makeFakeCrm({ failRecord = false } = {}) {
  const events = [];
  return {
    events,
    handler: async (req, res, url) => {
      if (url.pathname !== '/crm' && !url.pathname.startsWith('/crm/')) return false;
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`fake-crm ${req.method} ${url.pathname}`);
      return true;
    },
    leadStore: {
      async recordEvent(input) {
        if (failRecord) throw Object.assign(new Error('Contact text rejected: dana@example.com'), { name: 'ValidationError' });
        events.push(input);
        return { id: 'lead-1' };
      },
    },
  };
}

/** Starts a server on a random port and runs fn(base). */
async function withServer(deps, fn) {
  const server = createServer({ config: parseConfig({ ALLOWED_ORIGINS: 'https://trustedtechleader.com' }), service: {}, log: silent, limits: generous, ...deps });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const postContact = (base, body = contactBody()) => fetch(`${base}/api/booking/contact`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

test('/crm requests are delegated to the CRM handler, without the booking CORS headers', async () => {
  const crm = makeFakeCrm();
  await withServer({ crm }, async (base) => {
    const res = await fetch(`${base}/crm/api/leads`, { headers: { origin: 'https://trustedtechleader.com' } });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'fake-crm GET /crm/api/leads');
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const root = await fetch(`${base}/crm`);
    assert.equal(await root.text(), 'fake-crm GET /crm');
  });
});

test('without a CRM, /crm is a plain 404 and the booking API is unchanged', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(`${base}/crm/`);
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error, 'not_found');
  });
});

test('/api/booking keeps its CORS headers and routes when a CRM is mounted', async () => {
  const crm = makeFakeCrm();
  await withServer({ crm }, async (base) => {
    const res = await fetch(`${base}/api/booking/health`, { headers: { origin: 'https://trustedtechleader.com' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://trustedtechleader.com');
    assert.equal((await res.json()).crm, false);
  });
});

test('a contact message is recorded as a CRM lead when Slack and email are off (200)', async () => {
  const crm = makeFakeCrm();
  const slack = createFakeSlack({ configured: false });
  const email = createFakeEmail({ configured: false });
  await withServer({ crm, slack, email }, async (base) => {
    const res = await postContact(base);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });
  assert.equal(crm.events.length, 1);
  assert.equal(crm.events[0].type, 'contact.message');
  assert.equal(crm.events[0].email, 'dana@example.com');
  assert.equal(crm.events[0].text, contactBody().message);
  assert.equal(slack.sent.length, 0);
});

test('a CRM failure is logged without the message and does not fail a contact that Slack delivered', async () => {
  const crm = makeFakeCrm({ failRecord: true });
  const slack = createFakeSlack({ configured: true });
  const log = createCapturingLog();
  await withServer({ crm, slack, email: createFakeEmail({ configured: false }), log: log }, async (base) => {
    const res = await postContact(base);
    assert.equal(res.status, 200);
  });
  assert.equal(slack.sent.length, 1);
  const logged = JSON.stringify(log.lines);
  assert.match(logged, /Contact form CRM send failed/);
  assert.ok(!logged.includes('dana@example.com'));
  assert.ok(!logged.includes('We need more local leads'));
});

test('when the CRM is the only channel and it fails, the contact is a 502 (nothing was delivered)', async () => {
  const crm = makeFakeCrm({ failRecord: true });
  await withServer({ crm, slack: createFakeSlack({ configured: false }), email: createFakeEmail({ configured: false }) }, async (base) => {
    const res = await postContact(base);
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'contact_failed');
  });
});

test('with no Slack, email or CRM the contact is still a 503 contact_unavailable', async () => {
  await withServer({ slack: createFakeSlack({ configured: false }), email: createFakeEmail({ configured: false }) }, async (base) => {
    const res = await postContact(base);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'contact_unavailable');
  });
});

test('a booking through the service with the CRM hook creates a lead with a booking.booked timeline entry', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ttl-crm-wiring-'));
  try {
    const config = parseConfig({ OWNER_TIMEZONE: 'UTC', OWNER_EMAIL: 'owner@example.com', PUBLIC_SITE_URL: 'https://trustedtechleader.com' });
    const clock = Date.parse('2026-12-01T00:00:00Z');
    const store = await createFileStore({ dataDir, now: () => clock });
    const leadStore = await createLeadStore({ dataDir });
    const service = createBookingService({
      config,
      store,
      email: createFakeEmail({ configured: false }),
      slack: createFakeSlack({ configured: false }),
      log: createCapturingLog(),
      now: () => clock,
      hooks: [createCrmBookingHook(leadStore)],
    });
    await service.book({
      startMs: Date.parse('2026-12-07T14:00:00Z'),
      name: 'Jane Example',
      email: 'jane@example.com',
      company: 'Acme',
      need: 'Help with costs',
      timezone: 'UTC',
    });
    // Hooks are fire-and-forget: wait for the lead to appear.
    let leads = [];
    for (let i = 0; i < 50 && leads.length === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      leads = await leadStore.list({});
    }
    assert.equal(leads.length, 1);
    assert.equal(leads[0].email, 'jane@example.com');
    const lead = await leadStore.get(leads[0].id);
    const booked = lead.timeline.find((item) => item.type === 'booking.booked');
    assert.ok(booked, 'expected a booking.booked timeline entry');
    assert.match(booked.text, /Booked discovery call for 2026-12-07 14:00 UTC/);
    assert.match(booked.text, /Need: Help with costs/);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('the real CRM handler serves the UI, signs in with the CSRF header, and lists leads', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ttl-crm-handler-'));
  try {
    const leadStore = await createLeadStore({ dataDir });
    const crmHandler = createCrmHandler({
      leadStore,
      passwordHash: await hashPassword('correct horse battery'),
      sessionSecret: 'x'.repeat(40),
      cookieSecure: false,
      log: silent,
    });
    await withServer({ crm: { handler: crmHandler, leadStore } }, async (base) => {
      const page = await fetch(`${base}/crm/`);
      assert.equal(page.status, 200);
      assert.match(page.headers.get('content-type'), /text\/html/);

      const noHeader = await fetch(`${base}/crm/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: 'correct horse battery' }),
      });
      assert.equal(noHeader.status, 403);

      const login = await fetch(`${base}/crm/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-crm-request': '1' },
        body: JSON.stringify({ password: 'correct horse battery' }),
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get('set-cookie').split(';')[0];

      const leads = await fetch(`${base}/crm/api/leads`, { headers: { cookie } });
      assert.equal(leads.status, 200);
      assert.deepEqual((await leads.json()).leads, []);

      const anonymous = await fetch(`${base}/crm/api/leads`);
      assert.equal(anonymous.status, 401);
    });
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
