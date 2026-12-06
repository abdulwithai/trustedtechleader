import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { parseConfig } from '../src/config.mjs';
import { ApiError } from '../src/errors.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import createFeature from '../src/features/chat/index.mjs';
import { createChatStore } from '../src/features/chat/store.mjs';
import { createChatCore } from '../src/features/chat/core.mjs';
import {
  createAiProvider,
  createAiSettings,
  decryptKey,
  encryptKey,
  FILE_NAME,
  TEST_PER_MINUTE,
} from '../src/features/chat/ai-settings.mjs';
import { createCrmHandler, CRM_PREFIX } from '../src/crm/handler.mjs';
import { hashPassword } from '../src/crm/auth.mjs';
import { createCapturingLog, createFakeEmail } from './support/fake-google.mjs';

const PASSWORD = 'ai settings passphrase 1';
const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';

// Test values only. They match the key shape but are not real keys.
const SECRET = 's'.repeat(40);
const OTHER_SECRET = 't'.repeat(40);
const KEY_A = 'AIzaFAKE_test_key_AAAA1111';
const KEY_B = 'AIzaFAKE_test_key_BBBB2222';
const ENV_KEY = 'ENVFAKE_test_key_ZZZZ9999';
const START = Date.parse('2026-12-07T12:00:00Z');

const dirs = [];
const restores = [];
const closers = [];

afterEach(async () => {
  while (closers.length) await closers.pop()();
  while (restores.length) restores.pop()();
  while (dirs.length) await rm(dirs.pop(), { recursive: true, force: true });
});

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'ttl-ai-settings-'));
  dirs.push(dir);
  return dir;
}

/** Swaps global fetch for a fake. The Gemini client picks up global fetch when it is created, so stub before use. */
function stubFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith(GEMINI_ORIGIN)) return original(url, init);
    calls.push({ url: String(url), init });
    return handler(calls.length, url, init);
  };
  restores.push(() => { globalThis.fetch = original; });
  return calls;
}

const geminiOk = (reply = 'Hello from the assistant.') =>
  new Response(JSON.stringify({
    candidates: [{
      content: { parts: [{ text: JSON.stringify({ reply, lead: { name: '', email: '', phone: '', company: '', requirements: '' }, stage: 'gathering' }) }] },
      finishReason: 'STOP',
    }],
  }), { status: 200, headers: { 'content-type': 'application/json' } });

const geminiStatus = (status) => new Response('{"error":"PROVIDER_BODY_SHOULD_NOT_LEAK"}', { status, headers: { 'content-type': 'application/json' } });

/** Config for the feature: a CRM session secret plus env AI values. */
function makeConfig(dataDir, { envKey = null, envEnabled = true } = {}) {
  const base = parseConfig({
    DATA_DIR: dataDir,
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: 'owner@example.com',
    PUBLIC_SITE_URL: 'https://trustedtechleader.com',
  });
  return {
    ...base,
    crm: { ...base.crm, sessionSecret: SECRET },
    chatAi: { enabled: Boolean(envKey) && envEnabled, apiKey: envKey, model: 'gemini-3.8-flash', envEnabled },
  };
}

async function makeFeature(dataDir, { envKey = null, envEnabled = true, secret } = {}) {
  const config = makeConfig(dataDir, { envKey, envEnabled });
  if (secret !== undefined) config.crm = { ...config.crm, sessionSecret: secret };
  const leadStore = await createLeadStore({ dataDir, now: () => START });
  const log = createCapturingLog();
  const feature = await createFeature({
    config,
    leadStore,
    email: createFakeEmail(),
    log,
    dataDir,
    now: () => START,
    publicSiteUrl: 'https://trustedtechleader.com',
  });
  return { feature, log, config, leadStore };
}

/** Calls a CRM route the way the server does: match the pattern, pass the parsed body. Returns the body or throws. */
async function call(feature, method, path, body) {
  const route = feature.crmRoutes.find((r) => r.method === method && r.pattern.test(path));
  assert.ok(route, `route ${method} ${path} exists`);
  const params = path.match(route.pattern);
  const out = await route.run({ req: {}, url: new URL(`https://crm.test/crm/api${path}`), params, body: body ?? {} });
  return out.body;
}

const expectInvalid = (promise) => assert.rejects(promise, (err) => err instanceof ApiError && err.status === 400 && err.code === 'invalid_input');

test('encryptKey / decryptKey round-trip; IV is random per write; wrong secret and tampering give null', () => {
  const a = encryptKey(KEY_A, SECRET);
  const b = encryptKey(KEY_A, SECRET);
  assert.notEqual(a, b, 'a fresh IV on every write');
  assert.ok(!a.includes(KEY_A), 'ciphertext does not contain the plain key');
  assert.equal(decryptKey(a, SECRET), KEY_A);
  assert.equal(decryptKey(a, OTHER_SECRET), null, 'wrong secret does not decrypt');
  assert.equal(decryptKey(a, null), null);
  const parts = a.split('.');
  const flipped = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3].slice(0, -2)}AA`;
  assert.equal(decryptKey(flipped, SECRET), null, 'tampered ciphertext is rejected');
  assert.equal(decryptKey('not-a-cipher', SECRET), null);
});

test('saved key is stored encrypted, in an owner-only file', { skip: process.platform === 'win32' }, async () => {
  const dir = await tempDir();
  const settings = await createAiSettings({ dataDir: dir, secret: SECRET });
  await settings.save({ apiKey: KEY_A });
  const file = join(dir, FILE_NAME);
  const raw = await readFile(file, 'utf8');
  assert.ok(!raw.includes(KEY_A), 'plain key is not on disk');
  const data = JSON.parse(raw);
  assert.deepEqual(Object.keys(data).sort(), ['enabled', 'keyCipher', 'model', 'version']);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
});

test('GET returns only the last 4 characters, and no route answer contains the key', async () => {
  const dir = await tempDir();
  const { feature, log } = await makeFeature(dir);
  const outputs = [];
  outputs.push(await call(feature, 'GET', '/chat/ai-settings'));
  outputs.push(await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A, model: 'gemini-3.8-flash', enabled: true }));
  outputs.push(await call(feature, 'GET', '/chat/ai-settings'));
  stubFetch(() => geminiStatus(403));
  outputs.push(await call(feature, 'POST', '/chat/ai-settings/test'));
  outputs.push(await call(feature, 'DELETE', '/chat/ai-settings/key'));
  const status = await call(feature, 'GET', '/chat/ai-settings');
  assert.deepEqual(Object.keys(status).sort(), ['active', 'configured', 'enabled', 'last4', 'model', 'needsReentry', 'source']);
  assert.equal(status.configured, false);

  const saved = await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_B });
  assert.equal(saved.last4, KEY_B.slice(-4));
  assert.equal(saved.source, 'ui');
  assert.equal(saved.active, true);
  const dump = JSON.stringify([outputs, saved, log.lines]);
  assert.ok(!dump.includes(KEY_A) && !dump.includes(KEY_B), 'no key in any answer or log');
  assert.ok(!dump.includes('PROVIDER_BODY_SHOULD_NOT_LEAK'), 'provider text never reaches the answer');
  assert.equal(outputs[1].last4, KEY_A.slice(-4));
  assert.ok(!('keyCipher' in outputs[2]));
});

test('PUT validation: key shape, model id, types and unknown fields are refused, and the key is never echoed', async () => {
  const dir = await tempDir();
  const { feature } = await makeFeature(dir);
  const put = (body) => call(feature, 'PUT', '/chat/ai-settings', body);
  await expectInvalid(put({ apiKey: 'short' }));
  await expectInvalid(put({ apiKey: 'a'.repeat(201) }));
  await expectInvalid(put({ apiKey: 'AIza has spaces in it 12345' }));
  await expectInvalid(put({ apiKey: 'AIzaFAKE_bad_char_here_é_12' }));
  await expectInvalid(put({ apiKey: 12345 }));
  await expectInvalid(put({ model: 'bad model!' }));
  await expectInvalid(put({ model: 'm'.repeat(101) }));
  await expectInvalid(put({ enabled: 'yes' }));
  await expectInvalid(put({ apiKey: KEY_A, extra: 1 }));
  await expectInvalid(put(['not', 'an', 'object']));
  await assert.rejects(put({ apiKey: 'AIza has spaces in it 12345' }), (err) => !err.message.includes('AIza has spaces'));
  const status = await call(feature, 'GET', '/chat/ai-settings');
  assert.equal(status.configured, false, 'invalid input saves nothing');
});

test('PUT: apiKey omitted or empty keeps the key; model empty resets to the default; enabled is saved', async () => {
  const dir = await tempDir();
  const { feature } = await makeFeature(dir, { envKey: ENV_KEY });
  await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A, model: 'gemini-x-1', enabled: false });
  let s = await call(feature, 'PUT', '/chat/ai-settings', { model: 'gemini-y-2' });
  assert.equal(s.last4, KEY_A.slice(-4), 'key kept when apiKey is omitted');
  assert.equal(s.model, 'gemini-y-2');
  assert.equal(s.enabled, false);
  s = await call(feature, 'PUT', '/chat/ai-settings', { apiKey: '', model: '' });
  assert.equal(s.last4, KEY_A.slice(-4), 'empty apiKey keeps the key');
  assert.equal(s.model, 'gemini-3.8-flash', 'empty model falls back to the env model');
});

test('DELETE removes the saved key and falls back to GEMINI_API_KEY when it is set', async () => {
  const dir = await tempDir();
  const { feature } = await makeFeature(dir, { envKey: ENV_KEY });
  let s = await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A });
  assert.equal(s.source, 'ui');
  s = await call(feature, 'DELETE', '/chat/ai-settings/key');
  assert.equal(s.source, 'env');
  assert.equal(s.last4, ENV_KEY.slice(-4));
  assert.equal(s.configured, true);
  assert.equal(s.active, true);
  const again = await call(feature, 'DELETE', '/chat/ai-settings/key');
  assert.equal(again.source, 'env', 'removing twice is harmless');
});

test('DELETE without env leaves AI unconfigured and inactive', async () => {
  const dir = await tempDir();
  const { feature } = await makeFeature(dir);
  await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A });
  const s = await call(feature, 'DELETE', '/chat/ai-settings/key');
  assert.deepEqual([s.configured, s.source, s.last4, s.active], [false, 'none', null, false]);
});

test('precedence: saved key wins over env; CHAT_AI_ENABLED=false or enabled=false switches AI off', async () => {
  const dir = await tempDir();
  const { feature } = await makeFeature(dir, { envKey: ENV_KEY });
  let s = await call(feature, 'GET', '/chat/ai-settings');
  assert.equal(s.source, 'env');
  assert.equal(s.enabled, true, 'UI switch defaults to on');
  s = await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A });
  assert.equal(s.source, 'ui');
  s = await call(feature, 'PUT', '/chat/ai-settings', { enabled: false });
  assert.equal(s.active, false);

  const dir2 = await tempDir();
  const off = await makeFeature(dir2, { envKey: ENV_KEY, envEnabled: false });
  s = await call(off.feature, 'GET', '/chat/ai-settings');
  assert.equal(s.source, 'env');
  assert.equal(s.active, false, 'CHAT_AI_ENABLED=false wins over a key');
});

test('wrong secret (rotated): the saved key counts as not set, needsReentry is true, and env applies', async () => {
  const dir = await tempDir();
  const first = await makeFeature(dir);
  await call(first.feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A });

  const rotated = await makeFeature(dir, { secret: OTHER_SECRET });
  let s = await call(rotated.feature, 'GET', '/chat/ai-settings');
  assert.equal(s.needsReentry, true);
  assert.equal(s.configured, false);
  assert.equal(s.source, 'none');
  assert.equal(s.last4, null);
  assert.equal(s.active, false);

  const envBacked = await makeFeature(dir, { secret: OTHER_SECRET, envKey: ENV_KEY });
  s = await call(envBacked.feature, 'GET', '/chat/ai-settings');
  assert.equal(s.needsReentry, true);
  assert.equal(s.source, 'env', 'env is the fallback while the saved key is unreadable');

  s = await call(envBacked.feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_B });
  assert.equal(s.needsReentry, false, 'entering the key again clears the flag');
  assert.equal(s.source, 'ui');
  const back = await makeFeature(dir, { secret: OTHER_SECRET });
  assert.equal((await call(back.feature, 'GET', '/chat/ai-settings')).last4, KEY_B.slice(-4));
});

test('test route: OK on success; AiError code on failure; 409 without a key; 5 per minute', async () => {
  const dir = await tempDir();
  const { feature } = await makeFeature(dir);
  await assert.rejects(call(feature, 'POST', '/chat/ai-settings/test'), (err) => err.status === 409 && err.code === 'no_key');

  await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A });
  const calls = stubFetch(() => geminiOk());
  assert.deepEqual(await call(feature, 'POST', '/chat/ai-settings/test'), { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers['x-goog-api-key'], KEY_A, 'the test uses the current key');
  assert.ok(!calls[0].url.includes(KEY_A), 'the key is not in the URL');

  restores.pop()();
  stubFetch(() => geminiStatus(403));
  assert.deepEqual(await call(feature, 'POST', '/chat/ai-settings/test'), { ok: false, code: 'ai_http_403' });

  restores.pop()();
  stubFetch(() => { throw new TypeError('socket closed'); });
  assert.deepEqual(await call(feature, 'POST', '/chat/ai-settings/test'), { ok: false, code: 'ai_network' });

  restores.pop()();
  stubFetch(() => geminiOk());
  // Three calls have reached the rate check so far; two more fill the minute.
  for (let i = 0; i < TEST_PER_MINUTE - 3; i += 1) await call(feature, 'POST', '/chat/ai-settings/test');
  await assert.rejects(call(feature, 'POST', '/chat/ai-settings/test'), (err) => err.status === 429 && err.code === 'rate_limited');
});

test('hot reload: a key saved in the CRM is used on the next chat turn, with no restart', async () => {
  const dir = await tempDir();
  const log = createCapturingLog();
  const config = makeConfig(dir);
  const settings = await createAiSettings({ dataDir: dir, secret: SECRET, env: {}, now: () => START });
  const store = await createChatStore({ dataDir: dir });
  const leadStore = await createLeadStore({ dataDir: dir, now: () => START });
  const core = createChatCore({
    store,
    leadStore,
    mailer: createFakeEmail(),
    config,
    log,
    now: () => START,
    getAi: createAiProvider(settings),
  });

  const calls = stubFetch(() => geminiOk('Hello from the assistant.'));
  const started = await core.start({ text: 'I need a website' });
  assert.equal(calls.length, 0, 'no key yet: the rule bot answers, no model call');

  await settings.save({ apiKey: KEY_A });
  const first = await core.send({ id: started.id, token: started.token, text: 'Tell me more' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers['x-goog-api-key'], KEY_A);
  assert.ok(first.messages.some((m) => m.from === 'bot' && m.text === 'Hello from the assistant.'));

  await settings.save({ apiKey: KEY_B });
  await core.send({ id: started.id, token: started.token, text: 'And the price?' });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].init.headers['x-goog-api-key'], KEY_B, 'a replaced key is used on the next call');

  await settings.save({ enabled: false });
  await core.send({ id: started.id, token: started.token, text: 'Still there?' });
  assert.equal(calls.length, 2, 'switched off: no model call');

  assert.ok(!JSON.stringify(log.lines).includes(KEY_A) && !JSON.stringify(log.lines).includes(KEY_B), 'key not logged');
});

test('core accepts a fixed ai client too (backward compatible)', async () => {
  const dir = await tempDir();
  const log = createCapturingLog();
  const store = await createChatStore({ dataDir: dir });
  const leadStore = await createLeadStore({ dataDir: dir, now: () => START });
  let seen = 0;
  const ai = { async reply() { seen += 1; return { reply: 'Fixed client.', lead: {}, stage: 'gathering' }; } };
  const core = createChatCore({ store, leadStore, mailer: createFakeEmail(), config: makeConfig(dir), log, now: () => START, ai });
  const started = await core.start({ text: 'Hi' });
  await core.send({ id: started.id, token: started.token, text: 'Hello' });
  assert.equal(seen, 2, 'one model call on start and one on send');
});

/** Real CRM handler on a local HTTP server, with the chat feature's CRM routes, signed in with the test password. */
async function startCrm(feature, leadStore) {
  const handler = createCrmHandler({
    leadStore,
    passwordHash: await hashPassword(PASSWORD),
    sessionSecret: SECRET,
    log: createCapturingLog(),
    extraRoutes: feature.crmRoutes,
    uiScripts: [],
  });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    handler(req, res, url).then((handled) => {
      if (!handled && !res.headersSent) {
        res.statusCode = 404;
        res.end();
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}${CRM_PREFIX}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-crm-request': '1' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  const cookie = /ttl_crm=[^;]+/.exec(login.headers.get('set-cookie'))[0];
  return { base, cookie };
}

test('CRM handler: 401 without a session, 403 without the CSRF header, 200 with both; raw text never has the key', async () => {
  const dir = await tempDir();
  const { feature, leadStore } = await makeFeature(dir);
  const { base, cookie } = await startCrm(feature, leadStore);
  const path = `${CRM_PREFIX}/api/chat/ai-settings`;
  const put = (headers) => fetch(`${base}${path}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ apiKey: KEY_A }),
  });

  assert.equal((await put({ 'x-crm-request': '1' })).status, 401, 'no session cookie');
  assert.equal((await fetch(`${base}${path}`)).status, 401, 'GET without a session');
  assert.equal((await put({ cookie })).status, 403, 'no CSRF header');
  assert.equal((await put({ cookie, 'x-crm-request': '1' })).status, 200);

  const putText = await (await put({ cookie, 'x-crm-request': '1' })).text();
  const getRes = await fetch(`${base}${path}`, { headers: { cookie } });
  const getText = await getRes.text();
  assert.equal(getRes.status, 200);
  assert.ok(!putText.includes(KEY_A) && !getText.includes(KEY_A), 'raw response text never contains the key');
  assert.equal(JSON.parse(getText).last4, KEY_A.slice(-4));

  const del = await fetch(`${base}${path}/key`, { method: 'DELETE', headers: { cookie, 'x-crm-request': '1' } });
  assert.equal(del.status, 200);
  const noKey = await fetch(`${base}${path}/test`, { method: 'POST', headers: { cookie, 'x-crm-request': '1' } });
  assert.equal(noKey.status, 409);

  assert.ok(!Object.keys(feature.publicRoutes ?? {}).some((k) => k.includes('ai-settings')), 'no public route for AI settings');
});

test('CRM handler: the 6th connection test in a minute gets 429 with retry-after', async () => {
  const dir = await tempDir();
  const { feature, leadStore } = await makeFeature(dir);
  const { base, cookie } = await startCrm(feature, leadStore);
  const path = `${CRM_PREFIX}/api/chat/ai-settings`;
  await fetch(`${base}${path}`, {
    method: 'PUT',
    headers: { cookie, 'x-crm-request': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ apiKey: KEY_A }),
  });
  stubFetch(() => geminiOk());
  const post = () => fetch(`${base}${path}/test`, { method: 'POST', headers: { cookie, 'x-crm-request': '1' } });
  for (let i = 0; i < TEST_PER_MINUTE; i += 1) assert.equal((await post()).status, 200);
  const limited = await post();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
  assert.equal((await limited.json()).error.code, 'rate_limited');
});

test('HTTP 500 during a chat turn: the log holds only the code, never the key, and the log is not empty', async () => {
  const dir = await tempDir();
  const log = createCapturingLog();
  const config = makeConfig(dir);
  const settings = await createAiSettings({ dataDir: dir, secret: SECRET, now: () => START });
  await settings.save({ apiKey: KEY_A });
  const store = await createChatStore({ dataDir: dir });
  const leadStore = await createLeadStore({ dataDir: dir, now: () => START });
  const core = createChatCore({ store, leadStore, mailer: createFakeEmail(), config, log, now: () => START, getAi: createAiProvider(settings) });
  const calls = stubFetch(() => geminiStatus(500));
  const started = await core.start({ text: 'I need a website' });
  assert.equal(calls.length, 1, 'the turn called the model');
  assert.ok(log.lines.length > 0, 'the log captured the failure');
  const logged = JSON.stringify(log.lines);
  assert.ok(logged.includes('ai_http_500'));
  assert.ok(!logged.includes(KEY_A) && !logged.includes('PROVIDER_BODY_SHOULD_NOT_LEAK'));
  assert.ok(started.messages.length > 0, 'the visitor still gets an answer (fallback)');
});

test('no CRM secret: model and switch can be saved; a key gives 503 ai_settings_unavailable', async () => {
  const dir = await tempDir();
  const settings = await createAiSettings({ dataDir: dir, secret: null });
  const s = await settings.save({ model: 'gemini-z-1', enabled: false });
  assert.equal(s.model, 'gemini-z-1');
  assert.equal(s.enabled, false);
  await assert.rejects(settings.save({ apiKey: KEY_A }), (err) =>
    err instanceof ApiError && err.status === 503 && err.code === 'ai_settings_unavailable');
  assert.equal(settings.status().configured, false, 'nothing was saved');
});

test('auth tag must be exactly 16 bytes: a truncated tag returns null, and so does a tampered body', () => {
  const cipher = encryptKey(KEY_A, SECRET);
  const [v, iv, tag, body] = cipher.split('.');
  assert.equal(decryptKey(`${v}.${iv}.${tag.slice(0, 8)}.${body}`, SECRET), null, 'truncated tag');
  assert.equal(decryptKey(`${v}.${iv}.${tag}.${body.slice(0, -3)}`, SECRET), null, 'truncated body');
  const flipped = body.startsWith('A') ? `B${body.slice(1)}` : `A${body.slice(1)}`;
  assert.equal(decryptKey(`${v}.${iv}.${tag}.${flipped}`, SECRET), null, 'tampered ciphertext');
  assert.equal(decryptKey(cipher, SECRET), KEY_A, 'the untouched value still decrypts');
});

test('key removed between turns: the next turn falls back to the rule bot, no model call, no error', async () => {
  const dir = await tempDir();
  const log = createCapturingLog();
  const config = makeConfig(dir);
  const settings = await createAiSettings({ dataDir: dir, secret: SECRET, now: () => START });
  const store = await createChatStore({ dataDir: dir });
  const leadStore = await createLeadStore({ dataDir: dir, now: () => START });
  const core = createChatCore({ store, leadStore, mailer: createFakeEmail(), config, log, now: () => START, getAi: createAiProvider(settings) });
  const calls = stubFetch(() => geminiOk('AI reply.'));
  await settings.save({ apiKey: KEY_A });
  const started = await core.start({ text: 'I need a website' });
  assert.equal(calls.length, 1);
  await settings.removeKey();
  const out = await core.send({ id: started.id, token: started.token, text: 'Still there?' });
  assert.equal(calls.length, 1, 'no key: no model call');
  assert.ok(out.messages.some((m) => m.from === 'visitor' && m.text === 'Still there?'));
});

test('getAi returns null partway through a turn: the turn still completes without a throw', async () => {
  const dir = await tempDir();
  const log = createCapturingLog();
  const config = makeConfig(dir);
  const settings = await createAiSettings({ dataDir: dir, secret: SECRET, now: () => START });
  await settings.save({ apiKey: KEY_A });
  const provider = createAiProvider(settings);
  let n = 0;
  const getAi = () => { n += 1; return n <= 2 ? provider() : null; };
  const store = await createChatStore({ dataDir: dir });
  const leadStore = await createLeadStore({ dataDir: dir, now: () => START });
  const core = createChatCore({ store, leadStore, mailer: createFakeEmail(), config, log, now: () => START, getAi });
  stubFetch(() => geminiOk('AI reply.'));
  const started = await core.start({ text: 'Hi' });
  const out = await core.send({ id: started.id, token: started.token, text: 'Hello again' });
  assert.ok(out.messages.some((m) => m.from === 'visitor' && m.text === 'Hello again'));
  assert.ok(!JSON.stringify(log.lines).includes(KEY_A));
});

test('validateApiKey accepts newer Google key shapes (dots and other visible characters) and still refuses spaces and control characters', async () => {
  const { validateApiKey } = await import('../src/features/chat/ai-settings.mjs');
  for (const key of ['AQ.Ab8RN6ExampleExampleExampleExample_-x', 'AIzaSyExampleExampleExampleExample12345', 'abc.def~ghi+jkl/mno=pqr_stu-vwx']) {
    assert.equal(validateApiKey(key), key);
  }
  for (const bad of ['AIza has spaces in it 12345', 'AQ.Abc\nExampleExampleExample1', 'AQ.Abc\tExampleExampleExample1', 'AQ.Abcé-ExampleExampleExample1']) {
    assert.throws(() => validateApiKey(bad), /not allowed/);
  }
});

test('test route: a Google 400 surfaces reason and detail, and the key is in no answer or log', async () => {
  const dir = await tempDir();
  const { feature, log } = await makeFeature(dir);
  await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A });
  // The provider echoes the saved key in its message. The route must strip it.
  stubFetch(() => new Response(JSON.stringify({
    error: {
      code: 400,
      status: 'INVALID_ARGUMENT',
      message: `API key not valid. Please pass a valid API key. (${KEY_A})`,
      details: [{ reason: 'API_KEY_INVALID' }],
    },
  }), { status: 400, headers: { 'content-type': 'application/json' } }));
  const out = await call(feature, 'POST', '/chat/ai-settings/test');
  assert.deepEqual(out, {
    ok: false,
    code: 'ai_http_400',
    reason: 'API_KEY_INVALID',
    detail: 'API key not valid. Please pass a valid API key. ()',
  });
  assert.ok(!JSON.stringify(out).includes(KEY_A));
  assert.ok(!JSON.stringify(log.lines).includes(KEY_A));
  assert.ok(!JSON.stringify(log.lines).includes('valid API key'), 'detail is not logged');
});

test('test route: a non-JSON 400 gives only the code', async () => {
  const dir = await tempDir();
  const { feature } = await makeFeature(dir);
  await call(feature, 'PUT', '/chat/ai-settings', { apiKey: KEY_A });
  stubFetch(() => new Response('<html>nope</html>', { status: 400 }));
  assert.deepEqual(await call(feature, 'POST', '/chat/ai-settings/test'), { ok: false, code: 'ai_http_400' });
});
