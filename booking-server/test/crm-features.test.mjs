import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCrmHandler, CRM_PREFIX } from '../src/crm/handler.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import { hashPassword } from '../src/crm/auth.mjs';

const PASSWORD = 'feature crm passphrase 1';
const SECRET = 'c'.repeat(40);
const SILENT = { debug() {}, info() {}, warn() {}, error() {} };

let root;
let uiDir;
let server;
let base;
let warnings;
let cookie;

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'ttl-crm-features-'));
  uiDir = join(root, 'ui');
  await mkdir(uiDir);
  await writeFile(join(uiDir, 'forms.js'), '/* forms */', 'utf8');
  await writeFile(join(uiDir, 'plain.js'), '/* plain */', 'utf8');
  await writeFile(join(uiDir, 'app.css'), 'body {}', 'utf8');
  // A file one level above uiDir: a traversal name must never reach it.
  await writeFile(join(root, 'x.js'), '/* outside */', 'utf8');
  const dataDir = join(root, 'data');
  const leadStore = await createLeadStore({ dataDir });
  warnings = [];
  const log = { ...SILENT, warn: (msg) => warnings.push(msg) };
  const extraRoutes = [
    {
      method: 'GET',
      pattern: /^\/items\/([a-z]+)\.csv$/,
      run: async ({ params }) => ({
        raw: { contentType: 'text/csv; charset=utf-8', body: `name\r\n${params[1]}\r\n`, filename: 'items "x".csv' },
      }),
    },
    {
      method: 'PUT',
      pattern: /^\/items\/([a-z]+)$/,
      run: async ({ params, body }) => ({ status: 201, body: { id: params[1], value: body.value ?? null } }),
    },
    {
      method: 'GET',
      pattern: /^\/status$/,
      run: async () => ({ status: 202, body: { accepted: true } }),
    },
  ];
  const handler = createCrmHandler({
    leadStore,
    passwordHash: await hashPassword(PASSWORD),
    sessionSecret: SECRET,
    log,
    uiDir,
    extraRoutes,
    uiScripts: ['forms.js', '../x.js', 'Bad.js', 'plain.js', 'missing.js', 'forms.js'],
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

describe('uiScripts whitelist', () => {
  test('GET /api/features lists only usable, de-duplicated script names, and needs a session', async () => {
    const anon = await fetch(`${base}/api/features`);
    assert.equal(anon.status, 401);
    const res = await fetch(`${base}/api/features`, { headers: { cookie } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { scripts: ['forms.js', 'plain.js'] });
  });

  test('a listed script is served from assets/, with a JavaScript type', async () => {
    const res = await fetch(`${base}/assets/forms.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/javascript/);
    assert.equal(await res.text(), '/* forms */');
  });

  test('a traversal name such as ../x.js is rejected: it is never served and is logged', async () => {
    assert.ok(warnings.some((w) => w.includes('lowercase-hyphen')), 'rejection logged');
    for (const path of ['/assets/../x.js', '/assets/%2e%2e%2fx.js', '/assets/..%2fx.js']) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(await res.text(), /outside/);
    }
  });

  test('a name that is not lowercase-hyphen .js, or does not exist, is not served', async () => {
    assert.equal((await fetch(`${base}/assets/Bad.js`)).status, 404);
    assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
    assert.ok(warnings.some((w) => w.includes('missing.js not found')));
  });

  test('built-in assets are still served', async () => {
    assert.equal((await fetch(`${base}/assets/app.css`)).status, 200);
  });
});

describe('feature routes', () => {
  test('a GET feature route with a raw result sends the body unchanged, as a download', async () => {
    const res = await fetch(`${base}/api/items/ann.csv`, { headers: { cookie } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="items__x_.csv"');
    assert.equal(await res.text(), 'name\r\nann\r\n');
  });

  test('a feature route needs a session', async () => {
    assert.equal((await fetch(`${base}/api/status`)).status, 401);
    assert.equal((await fetch(`${base}/api/items/ann.csv`)).status, 401);
  });

  test('a non-GET feature route needs the CSRF header, and a JSON body', async () => {
    const noHeader = await fetch(`${base}/api/items/ann`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ value: 1 }),
    });
    assert.equal(noHeader.status, 403);

    const wrongType = await fetch(`${base}/api/items/ann`, {
      method: 'PUT',
      headers: { 'x-crm-request': '1', cookie, 'content-type': 'text/plain' },
      body: 'value=1',
    });
    assert.equal(wrongType.status, 415);

    const ok = await fetch(`${base}/api/items/ann`, {
      method: 'PUT',
      headers: { 'x-crm-request': '1', cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ value: 1 }),
    });
    assert.equal(ok.status, 201);
    assert.deepEqual(await ok.json(), { id: 'ann', value: 1 });
  });

  test('a feature route can set its own status code', async () => {
    const res = await fetch(`${base}/api/status`, { headers: { cookie } });
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { accepted: true });
  });

  test('a path that matches a feature route under another method is 405', async () => {
    const res = await fetch(`${base}/api/status`, { method: 'DELETE', headers: { cookie, 'x-crm-request': '1' } });
    assert.equal(res.status, 405);
  });

  test('an unknown feature path is 404', async () => {
    assert.equal((await fetch(`${base}/api/nothing-here`, { headers: { cookie } })).status, 404);
  });
});

describe('createCrmHandler validation of feature routes', () => {
  test('a feature route without a RegExp pattern or run function throws at startup', async () => {
    const leadStore = await createLeadStore({ dataDir: join(root, 'data-bad') });
    const base = { leadStore, passwordHash: await hashPassword(PASSWORD), sessionSecret: SECRET, log: SILENT, uiDir };
    assert.throws(() => createCrmHandler({ ...base, extraRoutes: [{ method: 'GET', pattern: '/x', run() {} }] }), /Invalid CRM feature route/);
    assert.throws(() => createCrmHandler({ ...base, extraRoutes: [{ method: 'GET', pattern: /^\/x$/ }] }), /Invalid CRM feature route/);
  });
});
