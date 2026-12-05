import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/server.mjs';
import { parseConfig } from '../src/config.mjs';
import { ApiError } from '../src/errors.mjs';
import { createBookingService } from '../src/bookings.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import { createCrmHandler, CRM_PREFIX } from '../src/crm/handler.mjs';
import { hashPassword } from '../src/crm/auth.mjs';
import { validateFeature } from '../src/features/index.mjs';
import createFeature from '../src/features/chat/index.mjs';
import { createFakeEmail, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

const PASSWORD = 'chat routes passphrase 1';
const SECRET = 'r'.repeat(40);
const ORIGIN = 'https://trustedtechleader.com';
const SILENT = { debug() {}, info() {}, warn() {}, error() {} };
const generous = {
  reads: { max: 1000, windowMs: 60_000 },
  writes: { max: 1000, windowMs: 60_000 },
  manage: { max: 1000, windowMs: 60_000 },
  contact: { max: 1000, windowMs: 60_000 },
};

let dataDir;
let server;
let base;
let cookie;
let leadStore;
let mailer;
let feature;

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'ttl-chat-routes-'));
  const config = parseConfig({
    ALLOWED_ORIGINS: ORIGIN,
    DATA_DIR: dataDir,
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: 'owner@example.com',
    PUBLIC_SITE_URL: ORIGIN,
  });
  const clock = () => Date.parse('2026-12-07T12:00:00Z');
  const store = await createFileStore({ dataDir, now: clock });
  mailer = createFakeEmail();
  const slack = createFakeSlack({ configured: false });
  const log = createCapturingLog();
  const service = createBookingService({ config, store, email: mailer, slack, log, now: clock, hooks: [] });
  leadStore = await createLeadStore({ dataDir });
  feature = validateFeature(await createFeature({
    config,
    leadStore,
    email: mailer,
    log,
    dataDir,
    now: Date.now,
    publicSiteUrl: ORIGIN,
  }), 'chat');
  const crm = {
    leadStore,
    handler: createCrmHandler({
      leadStore,
      passwordHash: await hashPassword(PASSWORD),
      sessionSecret: SECRET,
      log: SILENT,
      extraRoutes: feature.crmRoutes,
      uiScripts: ['chat.js'],
    }),
  };
  server = createServer({
    config,
    service,
    log: SILENT,
    slack,
    email: mailer,
    crm,
    googleAuth: () => 'unknown',
    limits: generous,
    featureRoutes: feature.publicRoutes,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}${CRM_PREFIX}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-crm-request': '1' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  cookie = /ttl_crm=[^;]+/.exec(login.headers.get('set-cookie'))[0];
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
});

/** Visitor-side call. Extra headers (for example X-Chat-Token) are added as given. */
const visitor = (method, path, body, extraHeaders = {}) =>
  fetch(`${base}/api/booking${path}`, {
    method,
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...extraHeaders },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** Poll with the token in the X-Chat-Token header (never in the URL). */
const pollWith = (id, token, after = '') =>
  visitor('GET', `/chat/poll?id=${encodeURIComponent(id)}${after ? `&after=${encodeURIComponent(after)}` : ''}`, undefined, token === undefined ? {} : { 'x-chat-token': token });

/** CRM call: signed-in cookie plus the CSRF header on writes. */
const crm = (method, path, body) =>
  fetch(`${base}${CRM_PREFIX}/api${path}`, {
    method,
    headers: {
      cookie,
      'x-crm-request': '1',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function startChat(text = 'Hello, I have a question') {
  const res = await visitor('POST', '/chat/start', { text });
  assert.equal(res.status, 201);
  return res.json();
}

describe('public routes', () => {
  test('start returns id, token and the greeting, and the token is not stored raw', async () => {
    const body = await startChat('Hello, first question');
    assert.ok(body.id && body.token);
    assert.ok(body.messages.some((m) => m.from === 'bot'), 'greeting from the bot');
    assert.ok(body.messages.some((m) => m.from === 'visitor' && m.text === 'Hello, first question'));
    assert.equal(body.visitorTokenHash, undefined, 'no internal fields leak');
    const raw = await readFile(join(dataDir, 'chat.json'), 'utf8');
    assert.equal(raw.includes(body.token), false);
  });

  test('a filled honeypot gets a plausible answer and stores nothing', async () => {
    const before = await (await crm('GET', '/chat/conversations?status=all')).json();
    const res = await visitor('POST', '/chat/start', { text: 'spam', hp: 'http://spam.example' });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.ok(body.token);
    const after = await (await crm('GET', '/chat/conversations?status=all')).json();
    assert.equal(after.conversations.length, before.conversations.length);
  });

  test('poll with the right X-Chat-Token header returns messages; a wrong token is 403 with the public error shape', async () => {
    const started = await startChat();
    const ok = await pollWith(started.id, started.token);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).messages.length, started.messages.length);

    const bad = await pollWith(started.id, 'wrong-token-value');
    assert.equal(bad.status, 403);
    const err = await bad.json();
    assert.equal(err.error, 'forbidden');
  });

  test('poll does not accept the token in the query string, or no token at all', async () => {
    const started = await startChat();
    const inQuery = await visitor('GET', `/chat/poll?id=${started.id}&token=${encodeURIComponent(started.token)}`);
    assert.equal(inQuery.status, 403, 'a query token is ignored');
    const none = await pollWith(started.id, undefined);
    assert.equal(none.status, 403);
  });

  test('the poll token header is allowed by CORS preflight for allowed origins only', async () => {
    const pre = await fetch(`${base}/api/booking/chat/poll`, {
      method: 'OPTIONS',
      headers: { origin: ORIGIN, 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-chat-token' },
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(pre.headers.get('access-control-allow-headers') ?? '', /X-Chat-Token/);
  });

  test('send with a wrong token is 403 and adds nothing', async () => {
    const started = await startChat();
    const res = await visitor('POST', '/chat/send', { id: started.id, token: 'nope', text: 'sneaky' });
    assert.equal(res.status, 403);
    const crmDetail = await (await crm('GET', `/chat/conversations/${started.id}`)).json();
    assert.ok(!crmDetail.messages.some((m) => m.text === 'sneaky'));
  });

  test('a keyword rule set in the CRM answers the visitor over HTTP', async () => {
    const saved = await crm('PUT', '/chat/settings', {
      enabled: true,
      greeting: 'Hi there.',
      offlineMessage: 'We are away.',
      askEmailAfter: 0,
      rules: [{ keywords: ['refund'], answer: 'Refunds are handled within five working days.', active: true }],
      businessHours: null,
    });
    assert.equal(saved.status, 200);
    const started = await startChat('How long does a refund take?');
    assert.ok(started.messages.some((m) => m.text === 'Refunds are handled within five working days.'));
  });

  test('the visitor sends and polls; an owner reply shows up in the poll after the last id seen', async () => {
    const started = await startChat('Can you send me a quote?');
    const seen = started.messages[started.messages.length - 1].id;
    const sent = await visitor('POST', '/chat/send', { id: started.id, token: started.token, text: 'Thanks, and one more thing.' });
    assert.equal(sent.status, 200);
    const reply = await crm('POST', `/chat/conversations/${started.id}/reply`, { text: 'Yes, quote sent to your inbox.' });
    assert.equal(reply.status, 201);
    const poll = await pollWith(started.id, started.token, seen);
    const body = await poll.json();
    const owner = body.messages.filter((m) => m.from === 'owner');
    assert.equal(owner.length, 1);
    assert.equal(owner[0].text, 'Yes, quote sent to your inbox.');
  });

  test('identify with an email creates a lead, and the CRM conversation links to it', async () => {
    const started = await startChat('Please call me about the project');
    const res = await visitor('POST', '/chat/identify', {
      id: started.id,
      token: started.token,
      name: 'Jane Visitor',
      email: 'jane.visitor@example.com',
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).emailKnown, true);
    const detail = await (await crm('GET', `/chat/conversations/${started.id}`)).json();
    assert.ok(detail.leadId, 'leadId set');
    assert.equal(detail.email, 'jane.visitor@example.com');
    const lead = await leadStore.get(detail.leadId);
    assert.ok(lead.timeline.some((e) => e.type === 'chat.started'));
  });

  test('the public CORS rule applies to chat routes too', async () => {
    const res = await pollWith('x', 'y');
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  });

  test('a non-JSON start body is refused like every other public POST', async () => {
    const res = await fetch(`${base}/api/booking/chat/start`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(res.status, 415);
  });
});

describe('CAPTCHA on POST /chat/start (route run, stubbed check)', () => {
  // Looked up inside each test: the feature is only created in before(), after describe bodies run.
  const startRun = (/** @type {object} */ ctx) => feature.publicRoutes['POST /chat/start'].run(ctx);
  const captchaFailed = () => new ApiError(400, 'captcha_failed', 'The CAPTCHA check failed. Please try again.');

  test('a failed check rejects the start with captcha_failed and stores nothing', async () => {
    const beforeList = await (await crm('GET', '/chat/conversations?status=all')).json();
    const beforeMails = mailer.sent.length;
    await assert.rejects(
      startRun({ body: { text: 'captcha should stop this', turnstileToken: 'bad' }, verifyCaptcha: async () => { throw captchaFailed(); } }),
      (err) => err.status === 400 && err.code === 'captcha_failed',
    );
    const afterList = await (await crm('GET', '/chat/conversations?status=all')).json();
    assert.equal(afterList.conversations.length, beforeList.conversations.length);
    assert.equal(mailer.sent.length, beforeMails, 'no owner email');
  });

  test('a passing check gets the whole body, including turnstileToken, and the start succeeds', async () => {
    let seen = null;
    const out = await startRun({
      body: { text: 'with a token', turnstileToken: 'good-token' },
      verifyCaptcha: async (b) => { seen = b; },
    });
    assert.equal(out.status, 201);
    assert.ok(out.body.id && out.body.token);
    assert.equal(seen.turnstileToken, 'good-token');
  });

  test('a honeypot hit is answered without calling the check', async () => {
    let calls = 0;
    const out = await startRun({
      body: { text: 'spam', hp: 'http://spam.example' },
      verifyCaptcha: async () => { calls += 1; },
    });
    assert.equal(out.status, 201);
    assert.ok(out.body.token);
    assert.equal(calls, 0);
  });

  test('invalid input is refused before the check runs (empty text)', async () => {
    let calls = 0;
    await assert.rejects(
      startRun({ body: { text: '' }, verifyCaptcha: async () => { calls += 1; } }),
      (err) => err.status === 400,
    );
    assert.equal(calls, 0);
  });

  test('with no check in ctx (CAPTCHA off), start works as before', async () => {
    const out = await startRun({ body: { text: 'no captcha configured' } });
    assert.equal(out.status, 201);
    assert.ok(out.body.id && out.body.token);
  });
});

describe('CRM routes', () => {
  test('CRM chat routes need a signed-in session', async () => {
    const res = await fetch(`${base}${CRM_PREFIX}/api/chat/conversations`);
    assert.equal(res.status, 401);
    const settings = await fetch(`${base}${CRM_PREFIX}/api/chat/settings`);
    assert.equal(settings.status, 401);
  });

  test('writes need the CSRF header', async () => {
    const started = await startChat();
    const res = await fetch(`${base}${CRM_PREFIX}/api/chat/conversations/${started.id}/reply`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'no csrf header' }),
    });
    assert.equal(res.status, 403);
  });

  test('the list filters by status and marks unread; opening a conversation clears it', async () => {
    const started = await startChat('unread check');
    const list = await (await crm('GET', '/chat/conversations?status=open')).json();
    const row = list.conversations.find((c) => c.id === started.id);
    assert.ok(row && row.unread >= 1);

    const detail = await (await crm('GET', `/chat/conversations/${started.id}`)).json();
    assert.equal(detail.unread >= 1, true);
    const again = await (await crm('GET', '/chat/conversations?status=open')).json();
    assert.equal(again.conversations.find((c) => c.id === started.id).unread, 0);

    const bad = await crm('GET', '/chat/conversations?status=deleted');
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error.code, 'invalid_input');
  });

  test('close, then a visitor message reopens the conversation', async () => {
    const started = await startChat('close me');
    const closed = await crm('PATCH', `/chat/conversations/${started.id}`, { status: 'closed' });
    assert.equal(closed.status, 200);
    assert.equal((await closed.json()).status, 'closed');
    const reply = await crm('POST', `/chat/conversations/${started.id}/reply`, { text: 'hello?' });
    assert.equal(reply.status, 409);
    const sent = await visitor('POST', '/chat/send', { id: started.id, token: started.token, text: 'back' });
    assert.equal((await sent.json()).status, 'open');
  });

  test('bad bot settings are a 400 with the invalid_input code', async () => {
    const res = await crm('PUT', '/chat/settings', { enabled: 'yes' });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, 'invalid_input');
  });

  test('an unknown conversation is 404', async () => {
    const res = await crm('GET', '/chat/conversations/does-not-exist');
    assert.equal(res.status, 404);
  });

  test('the chat UI script is listed for the CRM to load', async () => {
    const res = await crm('GET', '/features');
    assert.equal(res.status, 200);
    assert.ok((await res.json()).scripts.includes('chat.js'));
  });

  test('the feature declares a prune job and the chat UI script', () => {
    assert.equal(feature.name, 'chat');
    assert.equal(feature.uiScript, 'chat.js');
    assert.equal(feature.jobs[0].name, 'prune');
    assert.ok(feature.jobs[0].intervalMs >= 60_000);
  });
});
