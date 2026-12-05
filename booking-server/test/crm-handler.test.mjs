import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCrmHandler, crmEventFromBooking, crmEventFromContact, CRM_PREFIX } from '../src/crm/handler.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import { hashPassword } from '../src/crm/auth.mjs';

const SECRET = 's'.repeat(40);
const PASSWORD = 'owner passphrase 123';
const CSRF = { 'x-crm-request': '1' };
const SILENT = { debug() {}, info() {}, warn() {}, error() {} };
let HASH;

before(async () => {
  HASH = await hashPassword(PASSWORD);
});

/** Starts the CRM handler on an ephemeral port with a temp data dir. */
async function startCrm(overrides = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'crm-http-'));
  const leadStore = await createLeadStore({ dataDir: dir });
  const handler = createCrmHandler({
    leadStore, passwordHash: HASH, sessionSecret: SECRET, log: SILENT, ...overrides,
  });
  const server = http.createServer(async (req, res) => {
    const handled = await handler(req, res, new URL(req.url ?? '/', 'http://localhost'));
    if (!handled) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{"error":{"code":"not_found","message":"Not found."}}');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    dir,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/** Raw HTTP request (lets tests set Origin, Host and content types exactly). */
function call(base, method, path, { headers = {}, body, rawBody } = {}) {
  return new Promise((resolve, reject) => {
    const payload = rawBody !== undefined ? rawBody : body === undefined ? null : JSON.stringify(body);
    const sendHeaders = { ...headers };
    if (payload !== null) {
      if (!sendHeaders['content-type']) sendHeaders['content-type'] = 'application/json';
      sendHeaders['content-length'] = Buffer.byteLength(payload);
    }
    // agent: false gives every request its own connection, so a server-closed socket is never reused.
    const req = http.request(new URL(path, base), { method, headers: sendHeaders, agent: false }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text,
        json: () => JSON.parse(text),
      }));
    });
    req.on('error', reject);
    if (payload !== null) req.end(payload);
    else req.end();
  });
}

/** Returns a Cookie header value for a fresh successful login. */
async function signIn(base) {
  const res = await call(base, 'POST', `${CRM_PREFIX}/api/login`, { headers: CSRF, body: { password: PASSWORD } });
  assert.equal(res.status, 200, res.text);
  const match = /ttl_crm=([^;]+)/.exec(res.headers['set-cookie'][0]);
  assert.ok(match, 'session cookie set');
  return `ttl_crm=${match[1]}`;
}

describe('CRM handler: static files and routing', () => {
  let crm;
  before(async () => { crm = await startCrm(); });
  after(async () => { await crm.close(); });

  test('/crm redirects to /crm/', async () => {
    const res = await call(crm.base, 'GET', '/crm');
    assert.equal(res.status, 301);
    assert.equal(res.headers.location, '/crm/');
  });

  test('/crm/ serves index.html with the CSP and other security headers', async () => {
    const res = await call(crm.base, 'GET', '/crm/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/html/);
    assert.match(res.text, /assets\/app\.js/);
    assert.equal(res.headers['content-security-policy'],
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['cache-control'], 'no-store');
  });

  test('whitelisted assets are served with their content types', async () => {
    const js = await call(crm.base, 'GET', '/crm/assets/app.js');
    assert.equal(js.status, 200);
    assert.match(js.headers['content-type'], /javascript/);
    const css = await call(crm.base, 'GET', '/crm/assets/app.css');
    assert.equal(css.status, 200);
    assert.match(css.headers['content-type'], /text\/css/);
  });

  test('favicon and brand mark are served without a session, with their content types and security headers', async () => {
    const cases = [
      ['/crm/favicon.ico', /image\/x-icon/],
      ['/crm/favicon.svg', /image\/svg\+xml/],
      ['/crm/apple-touch-icon.png', /image\/png/],
      ['/crm/assets/ttl-mark.svg', /image\/svg\+xml/],
    ];
    for (const [path, type] of cases) {
      const res = await call(crm.base, 'GET', path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers['content-type'], type, path);
      assert.ok(res.text.length > 0, `${path} has a body`);
      assert.equal(res.headers['x-content-type-options'], 'nosniff', path);
      assert.equal(res.headers['cache-control'], 'no-store', path);
    }
  });

  test('path traversal and unlisted files are 404, never package.json or other project files', async () => {
    for (const path of [
      '/crm/assets/../../package.json',
      '/crm/assets/%2e%2e%2f%2e%2e%2fpackage.json',
      '/crm/assets/..%2fpackage.json',
      '/crm/../package.json',
      '/crm/index.html.bak',
      '/crm/assets/app.js/../../.env',
    ]) {
      const res = await call(crm.base, 'GET', path);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(res.text, /"name"|dependencies|LEAD_SECRET|SECRET/, path);
    }
  });

  test('unknown /crm paths return a JSON 404', async () => {
    const res = await call(crm.base, 'GET', '/crm/nope');
    assert.equal(res.status, 404);
    assert.equal(res.json().error.code, 'not_found');
  });

  test('paths outside /crm are not handled', async () => {
    const handler = createCrmHandler({
      leadStore: await createLeadStore({ dataDir: await mkdtemp(join(tmpdir(), 'crm-x-')) }),
      passwordHash: HASH, sessionSecret: SECRET, log: SILENT,
    });
    const res = { setHeader() {}, writeHead() {}, end() {}, headersSent: false };
    assert.equal(await handler({ method: 'GET', headers: {} }, res, new URL('http://x/api/booking/health')), false);
  });

  test('constructor refuses a missing password hash or a short session secret', async () => {
    const leadStore = await createLeadStore({ dataDir: await mkdtemp(join(tmpdir(), 'crm-y-')) });
    assert.throws(() => createCrmHandler({ leadStore, passwordHash: '', sessionSecret: SECRET }), /passwordHash/);
    assert.throws(() => createCrmHandler({ leadStore, passwordHash: HASH, sessionSecret: 'short' }), /at least 32/);
  });
});

describe('CRM handler: login, sessions and throttle', () => {
  test('session check reports unauthenticated, and protected routes return 401 JSON without a cookie', async () => {
    const crm = await startCrm();
    try {
      const session = await call(crm.base, 'GET', '/crm/api/session');
      assert.equal(session.status, 200);
      assert.deepEqual(session.json(), { authenticated: false });
      const list = await call(crm.base, 'GET', '/crm/api/leads');
      assert.equal(list.status, 401);
      assert.equal(list.json().error.code, 'unauthorized');
      const counts = await call(crm.base, 'GET', '/crm/api/leads/counts');
      assert.equal(counts.status, 401);
      const csv = await call(crm.base, 'GET', '/crm/api/leads.csv');
      assert.equal(csv.status, 401);
    } finally {
      await crm.close();
    }
  });

  test('a wrong password is 401 with no cookie; the right one sets a hardened cookie', async () => {
    const crm = await startCrm();
    try {
      const bad = await call(crm.base, 'POST', '/crm/api/login', { headers: CSRF, body: { password: 'wrong password!!' } });
      assert.equal(bad.status, 401);
      assert.equal(bad.json().error.code, 'invalid_credentials');
      assert.equal(bad.headers['set-cookie'], undefined);

      const good = await call(crm.base, 'POST', '/crm/api/login', { headers: CSRF, body: { password: PASSWORD } });
      assert.equal(good.status, 200);
      const cookie = good.headers['set-cookie'][0];
      assert.match(cookie, /^ttl_crm=v1\./);
      assert.match(cookie, /; HttpOnly/);
      assert.match(cookie, /; SameSite=Strict/);
      assert.match(cookie, /; Path=\//);
      assert.match(cookie, /; Max-Age=43200/);
      assert.match(cookie, /; Secure/);
      const session = await call(crm.base, 'GET', '/crm/api/session', { headers: { cookie: cookie.split(';')[0] } });
      assert.equal(session.json().authenticated, true);
    } finally {
      await crm.close();
    }
  });

  test('cookieSecure false omits the Secure flag', async () => {
    const crm = await startCrm({ cookieSecure: false });
    try {
      const good = await call(crm.base, 'POST', '/crm/api/login', { headers: CSRF, body: { password: PASSWORD } });
      assert.doesNotMatch(good.headers['set-cookie'][0], /Secure/);
    } finally {
      await crm.close();
    }
  });

  test('five failures from one IP block further attempts, even with the right password (429)', async () => {
    const crm = await startCrm();
    try {
      for (let i = 0; i < 5; i++) {
        const res = await call(crm.base, 'POST', '/crm/api/login', { headers: CSRF, body: { password: 'nope nope nope' } });
        assert.equal(res.status, 401);
      }
      const blocked = await call(crm.base, 'POST', '/crm/api/login', { headers: CSRF, body: { password: PASSWORD } });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.json().error.code, 'rate_limited');
      assert.ok(Number(blocked.headers['retry-after']) > 0);
    } finally {
      await crm.close();
    }
  });

  test('logout clears the cookie', async () => {
    const crm = await startCrm();
    try {
      const cookie = await signIn(crm.base);
      const res = await call(crm.base, 'POST', '/crm/api/logout', { headers: { ...CSRF, cookie } });
      assert.equal(res.status, 200);
      assert.match(res.headers['set-cookie'][0], /^ttl_crm=;.*Max-Age=0/);
    } finally {
      await crm.close();
    }
  });
});

describe('CRM handler: CSRF and body rules', () => {
  let crm;
  let cookie;
  before(async () => {
    crm = await startCrm();
    cookie = await signIn(crm.base);
  });
  after(async () => { await crm.close(); });

  test('a non-GET without X-CRM-Request is 403, even when signed in', async () => {
    const res = await call(crm.base, 'POST', '/crm/api/leads', { headers: { cookie }, body: { name: 'A', email: 'a@example.com' } });
    assert.equal(res.status, 403);
    assert.equal(res.json().error.code, 'csrf_rejected');
  });

  test('a foreign Origin is 403; an Origin matching Host is accepted', async () => {
    const foreign = await call(crm.base, 'POST', '/crm/api/leads', {
      headers: { ...CSRF, cookie, origin: 'https://evil.example' },
      body: { name: 'A', email: 'a@example.com' },
    });
    assert.equal(foreign.status, 403);
    const host = new URL(crm.base).host;
    const same = await call(crm.base, 'POST', '/crm/api/leads', {
      headers: { ...CSRF, cookie, origin: `http://${host}`, host },
      body: { name: 'Same Origin', email: 'same@example.com' },
    });
    assert.equal(same.status, 201);
  });

  test('a body must be application/json', async () => {
    const res = await call(crm.base, 'POST', '/crm/api/leads', {
      headers: { ...CSRF, cookie, 'content-type': 'text/plain' },
      rawBody: '{"name":"x","email":"x@example.com"}',
    });
    assert.equal(res.status, 415);
  });

  test('invalid JSON and non-object bodies are 400', async () => {
    const broken = await call(crm.base, 'POST', '/crm/api/leads', { headers: { ...CSRF, cookie }, rawBody: '{nope' });
    assert.equal(broken.status, 400);
    const array = await call(crm.base, 'POST', '/crm/api/leads', { headers: { ...CSRF, cookie }, body: [1, 2] });
    assert.equal(array.status, 400);
  });

  test('a body over 64 KB is 413', async () => {
    const huge = JSON.stringify({ name: 'x'.repeat(70 * 1024), email: 'big@example.com' });
    const res = await call(crm.base, 'POST', '/crm/api/leads', { headers: { ...CSRF, cookie }, rawBody: huge });
    assert.equal(res.status, 413);
  });

  test('unsupported methods are 405 and unknown lead filters are 400', async () => {
    const put = await call(crm.base, 'PUT', '/crm/api/leads/abc', { headers: { ...CSRF, cookie }, body: {} });
    assert.equal(put.status, 405);
    const badStatus = await call(crm.base, 'GET', '/crm/api/leads?status=nope', { headers: { cookie } });
    assert.equal(badStatus.status, 400);
  });
});

describe('CRM handler: lead CRUD over HTTP', () => {
  let crm;
  let cookie;
  before(async () => {
    crm = await startCrm();
    cookie = await signIn(crm.base);
  });
  after(async () => { await crm.close(); });

  test('create, list, get, patch, note, counts, duplicate and delete', async () => {
    const created = await call(crm.base, 'POST', '/crm/api/leads', {
      headers: { ...CSRF, cookie }, body: { name: 'Priya Shah', email: 'priya@example.com', company: 'Shah & Co', tags: ['seo'] },
    });
    assert.equal(created.status, 201);
    const lead = created.json().lead;
    assert.equal(lead.status, 'new');
    assert.equal(lead.timeline[0].type, 'created');

    const dup = await call(crm.base, 'POST', '/crm/api/leads', {
      headers: { ...CSRF, cookie }, body: { name: 'Again', email: 'PRIYA@example.com' },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json().error.code, 'duplicate');

    const list = await call(crm.base, 'GET', '/crm/api/leads?q=shah', { headers: { cookie } });
    assert.equal(list.json().leads.length, 1);
    assert.equal(list.json().leads[0].timeline, undefined);

    const got = await call(crm.base, 'GET', `/crm/api/leads/${lead.id}`, { headers: { cookie } });
    assert.equal(got.json().lead.timeline.length, 1);

    const patched = await call(crm.base, 'PATCH', `/crm/api/leads/${lead.id}`, {
      headers: { ...CSRF, cookie }, body: { status: 'qualified', value: 4500, nextFollowUp: '2026-12-15', id: 'nope' },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json().lead.status, 'qualified');
    assert.equal(patched.json().lead.id, lead.id);

    const noted = await call(crm.base, 'POST', `/crm/api/leads/${lead.id}/notes`, {
      headers: { ...CSRF, cookie }, body: { text: 'Wants a proposal by Friday.' },
    });
    assert.equal(noted.status, 201);
    assert.equal(noted.json().lead.timeline.at(-1).text, 'Wants a proposal by Friday.');

    const emptyNote = await call(crm.base, 'POST', `/crm/api/leads/${lead.id}/notes`, {
      headers: { ...CSRF, cookie }, body: { text: '   ' },
    });
    assert.equal(emptyNote.status, 400);

    const counts = await call(crm.base, 'GET', '/crm/api/leads/counts', { headers: { cookie } });
    assert.equal(counts.json().counts.total, 1);
    assert.equal(counts.json().counts.qualified, 1);

    const del = await call(crm.base, 'DELETE', `/crm/api/leads/${lead.id}`, { headers: { ...CSRF, cookie } });
    assert.equal(del.status, 200);
    const gone = await call(crm.base, 'GET', `/crm/api/leads/${lead.id}`, { headers: { cookie } });
    assert.equal(gone.status, 404);
    assert.equal(gone.json().error.code, 'not_found');
  });

  test('CSV export is an attachment with formula-safe cells', async () => {
    await call(crm.base, 'POST', '/crm/api/leads', {
      headers: { ...CSRF, cookie }, body: { name: '=cmd|calc', email: 'formula@example.com' },
    });
    const res = await call(crm.base, 'GET', '/crm/api/leads.csv', { headers: { cookie } });
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/csv/);
    assert.match(res.headers['content-disposition'], /^attachment; filename=/);
    assert.match(res.text, /^id,name,email,/);
    assert.ok(res.text.includes("'=cmd|calc"));
    assert.equal(res.headers['cache-control'], 'no-store');
  });

  test('API responses carry the security headers and no-store', async () => {
    const res = await call(crm.base, 'GET', '/crm/api/leads', { headers: { cookie } });
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.ok(res.headers['content-security-policy'].includes("frame-ancestors 'none'"));
  });

  test('error responses never include a stack trace', async () => {
    const res = await call(crm.base, 'GET', '/crm/api/leads/does-not-exist', { headers: { cookie } });
    assert.equal(res.status, 404);
    assert.doesNotMatch(res.text, /at \w+ \(|\.mjs:\d+/);
  });
});

describe('CRM handler: hardening', () => {
  const WRONG = 'nope nope nope';

  test('parallel bad logins from one IP: only 5 reach the password check, the other 5 get 429', async () => {
    const crm = await startCrm();
    try {
      const results = await Promise.all(Array.from({ length: 10 }, () =>
        call(crm.base, 'POST', `${CRM_PREFIX}/api/login`, { headers: CSRF, body: { password: WRONG } })));
      const statuses = results.map((r) => r.status);
      assert.equal(statuses.filter((s) => s === 401).length, 5);
      assert.equal(statuses.filter((s) => s === 429).length, 5);
      const limited = results.find((r) => r.status === 429);
      assert.ok(Number(limited.headers['retry-after']) > 0);
    } finally {
      await crm.close();
    }
  });

  test('the limit keys on the last X-Forwarded-For hop, so a forged first hop gets no fresh bucket', async () => {
    const crm = await startCrm();
    try {
      for (let i = 0; i < 5; i++) {
        const res = await call(crm.base, 'POST', `${CRM_PREFIX}/api/login`, {
          headers: { ...CSRF, 'x-forwarded-for': `forged-${i}, 203.0.113.7` }, body: { password: WRONG },
        });
        assert.equal(res.status, 401);
      }
      const blocked = await call(crm.base, 'POST', `${CRM_PREFIX}/api/login`, {
        headers: { ...CSRF, 'x-forwarded-for': '198.51.100.1, 203.0.113.7' }, body: { password: PASSWORD },
      });
      assert.equal(blocked.status, 429, 'same last hop is blocked whatever the first hop says');
      const otherClient = await call(crm.base, 'POST', `${CRM_PREFIX}/api/login`, {
        headers: { ...CSRF, 'x-forwarded-for': '203.0.113.99' }, body: { password: WRONG },
      });
      assert.equal(otherClient.status, 401, 'a different real client is not blocked');
    } finally {
      await crm.close();
    }
  });

  test('logout revokes the token: a copied cookie stops working', async () => {
    const crm = await startCrm();
    try {
      const cookie = await signIn(crm.base);
      const out = await call(crm.base, 'POST', `${CRM_PREFIX}/api/logout`, { headers: { ...CSRF, cookie } });
      assert.equal(out.status, 200);
      const session = await call(crm.base, 'GET', `${CRM_PREFIX}/api/session`, { headers: { cookie } });
      assert.deepEqual(session.json(), { authenticated: false });
      const list = await call(crm.base, 'GET', `${CRM_PREFIX}/api/leads`, { headers: { cookie } });
      assert.equal(list.status, 401);
      const fresh = await signIn(crm.base);
      const again = await call(crm.base, 'GET', `${CRM_PREFIX}/api/leads`, { headers: { cookie: fresh } });
      assert.equal(again.status, 200, 'a new sign-in still works after a logout');
    } finally {
      await crm.close();
    }
  });

  test('an expired token gets 401 through the handler', async () => {
    let clock = Date.parse('2026-12-05T10:00:00Z');
    const crm = await startCrm({ now: () => clock });
    try {
      const cookie = await signIn(crm.base);
      clock += 12 * 60 * 60 * 1000 - 1000;
      assert.equal((await call(crm.base, 'GET', `${CRM_PREFIX}/api/leads`, { headers: { cookie } })).status, 200);
      clock += 2000;
      const res = await call(crm.base, 'GET', `${CRM_PREFIX}/api/leads`, { headers: { cookie } });
      assert.equal(res.status, 401);
      assert.equal(res.json().error.code, 'unauthorized');
    } finally {
      await crm.close();
    }
  });

  test('a token with a bad signature gets 401 through the handler', async () => {
    const crm = await startCrm();
    try {
      const cookie = await signIn(crm.base);
      const forged = cookie.slice(0, -1) + (cookie.endsWith('A') ? 'B' : 'A');
      const res = await call(crm.base, 'GET', `${CRM_PREFIX}/api/leads`, { headers: { cookie: forged } });
      assert.equal(res.status, 401);
      assert.equal(res.json().error.code, 'unauthorized');
    } finally {
      await crm.close();
    }
  });

  test('an Origin whose host differs from the Host header gets 403', async () => {
    const crm = await startCrm();
    try {
      const cookie = await signIn(crm.base);
      const res = await call(crm.base, 'POST', `${CRM_PREFIX}/api/leads`, {
        headers: { ...CSRF, cookie, origin: 'https://crm.trustedtechleader.com', host: 'crm.example.test' },
        body: { name: 'Mismatch', email: 'mismatch@example.com' },
      });
      assert.equal(res.status, 403);
      assert.equal(res.json().error.code, 'csrf_rejected');
    } finally {
      await crm.close();
    }
  });

  test('a chunked body over 64 KB (no Content-Length) gets 413 and the server stops reading it', async () => {
    const crm = await startCrm();
    try {
      const cookie = await signIn(crm.base);
      const res = await new Promise((resolve, reject) => {
        const req = http.request(new URL(`${CRM_PREFIX}/api/leads`, crm.base), {
          method: 'POST',
          headers: { ...CSRF, cookie, 'content-type': 'application/json', 'transfer-encoding': 'chunked' },
          agent: false,
        }, (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => { text += chunk; });
          response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
        });
        req.on('error', reject);
        req.write('{"name":"');
        for (let i = 0; i < 8; i++) req.write('x'.repeat(16 * 1024));
        req.end('"}');
      });
      assert.equal(res.status, 413);
      assert.equal(JSON.parse(res.text).error.code, 'payload_too_large');
    } finally {
      await crm.close();
    }
  });
});

describe('CRM booking and contact mappers', () => {
  const startMs = Date.parse('2026-12-10T15:00:00Z');
  const previousStartMs = Date.parse('2026-12-08T09:30:00Z');
  const source = { landing: '/services/seo/', utm_source: 'newsletter' };

  test('booked event has readable text and includes the need', () => {
    const event = crmEventFromBooking('booked', {
      name: 'Ana', email: 'ana@example.com', company: 'Acme', need: 'Improve trust signals', startMs, timezone: 'Europe/London', source,
    });
    assert.equal(event.type, 'booking.booked');
    assert.match(event.text, /^Booked discovery call for 2026-12-10 15:00 UTC/);
    assert.match(event.text, /Need: Improve trust signals/);
    assert.equal(event.email, 'ana@example.com');
    assert.deepEqual(event.source, source);
  });

  test('booked and rescheduled events show the meeting link when it is an https URL', () => {
    const meetLink = 'https://meet.example.com/ttl-abc';
    const booked = crmEventFromBooking('booked', { email: 'a@example.com', startMs, need: 'Costs', meetLink });
    assert.equal(booked.text, 'Booked discovery call for 2026-12-10 15:00 UTC\nNeed: Costs\nMeeting: https://meet.example.com/ttl-abc');
    const moved = crmEventFromBooking('rescheduled', { email: 'a@example.com', startMs, previousStartMs, meetLink });
    assert.equal(moved.text, 'Rescheduled discovery call from 2026-12-08 09:30 UTC to 2026-12-10 15:00 UTC\nMeeting: https://meet.example.com/ttl-abc');
  });

  test('no meeting line for a missing, non-https or malformed link, or for a cancelled booking', () => {
    const bad = ['', '   ', null, 'http://meet.example.com/x', 'javascript:alert(1)', 'not a url', 42];
    for (const meetLink of bad) {
      const event = crmEventFromBooking('booked', { email: 'a@example.com', startMs, meetLink });
      assert.equal(event.text, 'Booked discovery call for 2026-12-10 15:00 UTC', `skips ${String(meetLink)}`);
    }
    const none = crmEventFromBooking('booked', { email: 'a@example.com', startMs });
    assert.doesNotMatch(none.text, /Meeting:/);
    const cancelled = crmEventFromBooking('cancelled', { email: 'a@example.com', startMs, meetLink: 'https://meet.example.com/x' });
    assert.doesNotMatch(cancelled.text, /Meeting:/);
  });

  test('a meeting link with a line break cannot add lines to the timeline entry', () => {
    // The URL parser drops the newline, so the forged text stays inside the one Meeting line.
    const event = crmEventFromBooking('booked', { email: 'a@example.com', startMs, meetLink: 'https://meet.example.com/x\nNeed: forged' });
    const lines = event.text.split('\n');
    assert.equal(lines.length, 2, 'only the Meeting line is added');
    assert.ok(lines[1].startsWith('Meeting: https://meet.example.com/x'));
    assert.ok(!lines.some((line) => line.startsWith('Need:')), 'no forged Need line');
  });

  test('rescheduled and cancelled events describe the change', () => {
    const moved = crmEventFromBooking('rescheduled', { email: 'a@example.com', startMs, previousStartMs });
    assert.equal(moved.type, 'booking.rescheduled');
    assert.equal(moved.text, 'Rescheduled discovery call from 2026-12-08 09:30 UTC to 2026-12-10 15:00 UTC');
    const cancelled = crmEventFromBooking('cancelled', { email: 'a@example.com', startMs, reason: 'Travelling' });
    assert.equal(cancelled.type, 'booking.cancelled');
    assert.equal(cancelled.text, 'Cancelled discovery call for 2026-12-10 15:00 UTC. Reason: Travelling');
    assert.throws(() => crmEventFromBooking('bogus', { email: 'a@example.com' }), /Unknown booking event/);
  });

  test('contact event maps to contact.message with the message as text', () => {
    const event = crmEventFromContact({ name: 'Bo', email: 'bo@example.com', phone: '555', company: 'Co', message: 'Can we talk about GEO?' });
    assert.equal(event.type, 'contact.message');
    assert.equal(event.text, 'Can we talk about GEO?');
    assert.equal(event.phone, '555');
    assert.equal(event.name, 'Bo');
  });
});
