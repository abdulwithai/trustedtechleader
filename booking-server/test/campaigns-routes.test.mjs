import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import createFeature from '../src/features/campaigns/index.mjs';
import { createCrmHandler, CRM_PREFIX } from '../src/crm/handler.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import { hashPassword } from '../src/crm/auth.mjs';
import { createCampaignStore } from '../src/features/campaigns/store.mjs';
import { newTokenId, signToken } from '../src/features/campaigns/tokens.mjs';
import { validateFeature } from '../src/features/index.mjs';

const PASSWORD = 'campaign routes passphrase 1';
const SECRET = 'r'.repeat(40);
const ADDRESS = '1 Test Street, Testville, CA 90000';
const SILENT = { debug() {}, info() {}, warn() {}, error() {} };
const shared = {};
const CRM_UI = fileURLToPath(new URL('../crm-ui/', import.meta.url));

/** Sets process.env for one createFeature call, then restores it. */
async function withEnv(vars, fn) {
  const saved = {};
  for (const key of Object.keys(vars)) {
    saved[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

describe('createFeature wiring', () => {
  let root;
  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'ttl-campaigns-wiring-'));
  });
  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test('returns a valid feature: public unsubscribe route, CRM routes, a 1-minute job, the UI script, the booking hook', async () => {
    const dataDir = join(root, 'wiring');
    const leadStore = await createLeadStore({ dataDir });
    const warnings = [];
    const log = { ...SILENT, warn: (m) => warnings.push(m) };
    const feature = await withEnv({ CAMPAIGN_SENDER_ADDRESS_LINE: ADDRESS, REVIEW_REQUEST_URL: 'https://g.page/r/z' }, () =>
      createFeature({ leadStore, email: { configured: true, send: async () => ({}) }, log, dataDir, now: () => Date.now(), publicSiteUrl: 'https://site.test' }),
    );
    const valid = validateFeature(feature, 'campaigns');
    assert.equal(valid.name, 'campaigns');
    assert.equal(valid.uiScript, 'campaigns.js');
    assert.deepEqual(Object.keys(valid.publicRoutes), ['POST /campaigns/unsubscribe']);
    assert.equal(valid.publicRoutes['POST /campaigns/unsubscribe'].limiter, 'contact');
    assert.ok(valid.crmRoutes.length >= 20);
    assert.equal(valid.jobs[0].intervalMs, 60_000);
    assert.equal(typeof valid.bookingHook.onBooked, 'function');
    assert.equal(typeof valid.bookingHook.onCancelled, 'function');
    assert.deepEqual(warnings, [], 'no warnings when the address and review URL are set');
  });

  test('warns at startup when the postal address is missing', async () => {
    const dataDir = join(root, 'no-address');
    const leadStore = await createLeadStore({ dataDir });
    const warnings = [];
    await withEnv({ CAMPAIGN_SENDER_ADDRESS_LINE: undefined, REVIEW_REQUEST_URL: undefined }, () =>
      createFeature({ leadStore, email: { configured: true, send: async () => ({}) }, log: { ...SILENT, warn: (m) => warnings.push(m) }, dataDir, now: () => Date.now(), publicSiteUrl: 'https://site.test' }),
    );
    assert.ok(warnings.some((w) => w.includes('CAMPAIGN_SENDER_ADDRESS_LINE')));
  });

  test('with no lead store or data dir it only registers its name (safe for loadFeatures({}))', async () => {
    assert.deepEqual(await createFeature({}), { name: 'campaigns' });
  });
});

describe('CRM and public routes over HTTP', () => {
  let root;
  let server;
  let base;
  let cookie;
  let dataDir;
  let feature;

  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'ttl-campaigns-http-'));
    dataDir = join(root, 'data');
    const leadStore = await createLeadStore({ dataDir });
    // Pre-create an unsubscribe id for a known address, so a valid token can be tested end to end.
    const seeded = await createCampaignStore({ dataDir });
    const secret = seeded.read().secret;
    const id = newTokenId();
    await seeded.update((d) => {
      d.unsubscribeIds['reader@x.test'] = id;
    });
    feature = await withEnv({ CAMPAIGN_SENDER_ADDRESS_LINE: ADDRESS, REVIEW_REQUEST_URL: undefined }, () =>
      createFeature({ leadStore, email: { configured: true, send: async () => ({}) }, log: SILENT, dataDir, now: () => Date.now(), publicSiteUrl: 'https://site.test' }),
    );
    shared.secret = secret;
    shared.token = signToken(secret, id);

    const handler = createCrmHandler({
      leadStore,
      passwordHash: await hashPassword(PASSWORD),
      sessionSecret: SECRET,
      log: SILENT,
      uiDir: CRM_UI,
      extraRoutes: feature.crmRoutes,
      uiScripts: feature.uiScript ? [feature.uiScript] : [],
    });
    server = http.createServer(async (req, res) => {
      const handled = await handler(req, res, new URL(req.url ?? '/', 'http://localhost'));
      if (!handled) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end('{"error":{"code":"not_found","message":"Not found."}}');
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}${CRM_PREFIX}`;
    const login = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-crm-request': '1' },
      body: JSON.stringify({ password: PASSWORD }),
    });
    cookie = /ttl_crm=[^;]+/.exec(login.headers.get('set-cookie'))[0];
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  const json = (body, extra = {}) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-crm-request': '1', cookie, ...extra },
    body: JSON.stringify(body),
  });

  test('every campaign CRM route needs a signed-in session', async () => {
    const overview = await fetch(`${base}/api/campaigns/overview`);
    assert.equal(overview.status, 401);
    const create = await fetch(`${base}/api/campaigns/templates`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crm-request': '1' }, body: '{}' });
    assert.equal(create.status, 401);
    const suppression = await fetch(`${base}/api/campaigns/suppression`);
    assert.equal(suppression.status, 401);
  });

  test('a write without the CSRF header is refused even with a session', async () => {
    const res = await fetch(`${base}/api/campaigns/templates`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{}' });
    assert.equal(res.status, 403);
  });

  test('overview reports the postal address state and the review setting, with no secrets', async () => {
    const res = await fetch(`${base}/api/campaigns/overview`, { headers: { cookie } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.settings.postalAddressSet, true);
    assert.equal(body.settings.reviewRequests.enabled, false);
    assert.equal(body.settings.maxPerHour, 30);
    assert.equal(JSON.stringify(body).includes(shared.secret), false);
  });

  test('a template with an unknown merge field is refused with invalid_input; a good one is created', async () => {
    const bad = await fetch(`${base}/api/campaigns/templates`, json({ name: 'N', subject: 'Hi {{email}}', body: 'b' }));
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error.code, 'invalid_input');
    const good = await fetch(`${base}/api/campaigns/templates`, json({ name: 'Welcome', subject: 'Hi {{firstName}}', body: 'Hello {{name}} from {{company}}' }));
    assert.equal(good.status, 201);
    const created = (await good.json()).template;
    assert.equal(created.name, 'Welcome');
    const preview = await fetch(`${base}/api/campaigns/templates/preview`, json({ subject: 'Hi {{firstName}}', body: 'Hello <b>{{name}}</b>' }));
    assert.equal(preview.status, 200);
    const pv = await preview.json();
    assert.equal(pv.subject, 'Hi Jane');
    assert.match(pv.text, /Hello <b>Jane Example<\/b>/, 'plain text keeps the markup as text; the UI shows it with textContent');
    assert.ok(pv.text.includes(ADDRESS));
  });

  test('scheduling a broadcast over a segment with nobody in it is refused', async () => {
    const tpl = await (await fetch(`${base}/api/campaigns/templates`, json({ name: 'T', subject: 's', body: 'b' }))).json();
    const bc = await (await fetch(`${base}/api/campaigns/broadcasts`, json({ name: 'B', templateId: tpl.template.id, segment: { statuses: ['won'] } }))).json();
    const res = await fetch(`${base}/api/campaigns/broadcasts/${bc.broadcast.id}/schedule`, json({ sendNow: true }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, 'invalid_input');
  });

  test('a bad segment status is refused', async () => {
    const res = await fetch(`${base}/api/campaigns/segment-count`, json({ segment: { statuses: ['vip'] } }));
    assert.equal(res.status, 400);
  });

  test('suppression takes the address in the body, and removing it works', async () => {
    const add = await fetch(`${base}/api/campaigns/suppression`, json({ email: 'Blocked@X.test' }));
    assert.equal(add.status, 201);
    const list = await (await fetch(`${base}/api/campaigns/suppression`, { headers: { cookie } })).json();
    assert.ok(list.suppression.some((s) => s.email === 'blocked@x.test' && s.reason === 'manual'));
    const removed = await (await fetch(`${base}/api/campaigns/suppression/remove`, json({ email: 'blocked@x.test' }))).json();
    assert.equal(removed.removed, true);
  });

  test('the UI script is listed for the CRM page and served from assets/', async () => {
    const features = await (await fetch(`${base}/api/features`, { headers: { cookie } })).json();
    assert.ok(features.scripts.includes('campaigns.js'));
    const script = await fetch(`${base}/assets/campaigns.js`);
    assert.equal(script.status, 200);
  });

  test('unsubscribe: a valid token gets the same answer every time; a forged one gets 400', async () => {
    const route = feature.publicRoutes['POST /campaigns/unsubscribe'];
    const first = await route.run({ body: { t: shared.token } });
    assert.equal(first.status, undefined, 'valid token: default success status');
    assert.equal(first.body.ok, true);
    const again = await route.run({ body: { t: shared.token } });
    assert.deepEqual(again, first, 'repeat answers the same');
    const forged = await route.run({ body: { t: `${shared.token.slice(0, -2)}AA` } });
    assert.equal(forged.status, 400);
    assert.equal(forged.body.error, 'invalid_token');
    const junk = await route.run({ body: { t: 12 } });
    assert.equal(junk.status, 400);
  });

  test('the unsubscribe response never includes the address', async () => {
    const route = feature.publicRoutes['POST /campaigns/unsubscribe'];
    const out = await route.run({ body: { t: shared.token } });
    assert.doesNotMatch(JSON.stringify(out), /@/);
  });
});
