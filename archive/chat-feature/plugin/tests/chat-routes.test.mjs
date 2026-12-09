#!/usr/bin/env node
/**
 * Chat HTTP routes against the local WordPress site (http://localhost:9200/wpapi/booking). Plain Node 20+, no dependencies.
 *
 * Groups (each starts by emptying the rate-limit table wp_ttlb_rate with wp db query, so budgets never leak between groups):
 *  1. Poll: the token is read from X-Chat-Token only. A token in the query string is ignored (403). A wrong token and an
 *     unknown id give the same 403 body. A good poll never echoes the token.
 *  2. Start: a honeypot start gets a fake 201 with no `ai` field and stores nothing. Per-IP start limit (3 per 10 min):
 *     the fourth start gets 429 with Retry-After.
 *  3. Send: 415 (not JSON), 413 (body over 16 KB), 400 invalid_json, the happy path, and the per-conversation limit
 *     (21st visitor message in a minute): 429 rate_limited with Retry-After 60.
 *  4. Per-IP chat limit (60 per 10 min): the 61st request gets 429 with Retry-After 600.
 *  5. CORS preflight: OPTIONS answers 204 and allows X-Chat-Token.
 *  6. Happy path in the widget's order: start, send, poll (X-Chat-Token), identify. No token in any poll body.
 *  7. CAPTCHA gate: reported as SKIP unless the Turnstile secret is configured. Enabling it would change shared settings,
 *     so the gate order is covered by the core captcha tests (tests/chat/core.test.php, "captcha:" checks).
 *
 * Safety guard, read only, before anything is sent: the AI must be inactive (no Gemini call can happen), the owner email
 * and notify list must be empty (no owner mail), and the Turnstile secret must be unset (no Cloudflare call). If any of
 * these is not so, the suite refuses to run and changes nothing. Shared settings are never written.
 *
 * All conversations use the name prefix TTL-ROUTE and synthetic example.com addresses; they are deleted at the end.
 * Passwords, cookies and tokens are never printed. Exit 0 only when every check passes.
 * Usage (from anywhere): node wordpress/wp-content/plugins/ttl-booking/tests/chat-routes.test.mjs
 * Requires the local stack (docker compose up) and wordpress/bin/wp.sh.
 */

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, '../../../../../');
const BASE = 'http://localhost:9200/wpapi/booking';
const RUN = `R${randomBytes(4).toString('hex')}`;

let pass = 0;
let fail = 0;
let skip = 0;

/** Records one check. Prints PASS or FAIL with a short detail on failure. */
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS  ${name}`);
  } else {
    fail += 1;
    console.log(`FAIL  ${name}${detail ? `  -- ${detail}` : ''}`);
  }
}

/** Records a skipped check with its reason. */
function skipped(name, reason) {
  skip += 1;
  console.log(`SKIP  ${name} -- ${reason}`);
}

/** Runs one wp-cli command through the repo wrapper. Resolves with stdout. */
function wp(...args) {
  return new Promise((resolve, reject) => {
    execFile(
      'bash',
      ['wordpress/bin/wp.sh', ...args],
      { cwd: REPO_ROOT, env: { ...process.env, MSYS_NO_PATHCONV: '1' }, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`wp ${args[0]} failed: ${(stderr || err.message).trim().slice(0, 200)}`));
        else resolve(stdout.trim());
      },
    );
  });
}

/** Last line of wp output (wp-cli may print docker status lines before the answer). */
function lastLine(out) {
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('Container '));
  return lines.length ? lines[lines.length - 1] : '';
}

/** Runs a read-only PHP expression through wp eval and returns its last output line. */
async function phpValue(expr) {
  return lastLine(await wp('eval', expr));
}

/** Runs one SQL statement through wp db query. Only used on the rate table and on synthetic TTL-ROUTE rows. */
function dbQuery(sql) {
  return wp('db', 'query', sql);
}

/** Sends one request. Returns status, headers and the body text, plus the parsed JSON when the body is JSON. */
async function call(method, pathAndQuery, { json, text, raw, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else if (text !== undefined) {
    init.headers['Content-Type'] = 'text/plain';
    init.body = text;
  } else if (raw !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = raw;
  }
  const res = await fetch(`${BASE}${pathAndQuery}`, init);
  const body = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  return { status: res.status, headers: res.headers, body, json: parsed };
}

/** Empties the rate-limit counters. Called at the start of every group. */
async function resetRates() {
  const table = await phpValue('echo TTLB_Db::table( "rate" );');
  if (!/^[a-z0-9_]+$/i.test(table)) throw new Error('rate table name not usable');
  await dbQuery(`TRUNCATE ${table}`);
}

/** Row count of one chat table, for the no-write checks. */
async function count(table) {
  const name = await phpValue(`echo TTLB_Db::table( "${table}" );`);
  return Number(await phpValue(`global $wpdb; echo (int) $wpdb->get_var( "SELECT COUNT(*) FROM ${name}" );`));
}

/** Synthetic visitor address for this run. */
function syntheticEmail() {
  return `route-${randomBytes(6).toString('hex')}@example.com`;
}

/** Starts one conversation and returns the parsed answer. Throws when the start is not 201. */
async function startConversation(text = 'Hello there') {
  const res = await call('POST', '/chat/start', { json: { name: `TTL-ROUTE ${RUN}`, text } });
  if (res.status !== 201 || !res.json) throw new Error(`start failed: ${res.status}`);
  return res.json;
}

/** Bodies that must be identical for the 403 checks. */
function sameBody(a, b) {
  return a.status === b.status && a.body === b.body;
}

// ----- safety guard -----------------------------------------------------------------------------------------------------

async function guard() {
  const aiActive = await phpValue('echo TTLB_Chat_Ai_Settings::status()["active"] ? "yes" : "no";');
  const owner = await phpValue('echo (string) TTLB_Settings::get( "owner_email", "" );');
  const notify = await phpValue('echo count( (array) TTLB_Settings::get( "notify_emails", array() ) );');
  const captcha = await phpValue('echo TTLB_Turnstile::enabled() ? "yes" : "no";');
  const problems = [];
  if (aiActive !== 'no') problems.push('AI is active (a Gemini call could happen)');
  if (owner !== '' || notify !== '0') problems.push('owner email or notify list is set (owner mail could be sent)');
  if (captcha !== 'no') problems.push('Turnstile is enabled (the HTTP suite cannot answer Cloudflare)');
  return problems;
}

// ----- groups -----------------------------------------------------------------------------------------------------------

async function groupPoll() {
  console.log('-- group 1: poll token handling');
  await resetRates();
  const started = await startConversation('Poll test');
  const { id, token } = started;

  const queryToken = await call('GET', `/chat/poll?id=${id}&token=${token}`);
  check('poll: a token in the query string alone is refused (403)', queryToken.status === 403, `status ${queryToken.status}`);

  const wrong = await call('GET', `/chat/poll?id=${id}`, { headers: { 'X-Chat-Token': 'not-the-token-0000000000000000' } });
  const unknown = await call('GET', `/chat/poll?id=00000000-0000-4000-8000-000000000000`, { headers: { 'X-Chat-Token': token } });
  check('poll: a wrong token gets 403', wrong.status === 403, `status ${wrong.status}`);
  check('poll: an unknown id gets 403', unknown.status === 403, `status ${unknown.status}`);
  check('poll: wrong token and unknown id give identical responses', sameBody(wrong, unknown));
  check('poll: query-string token and wrong token give identical responses', sameBody(queryToken, wrong));

  const good = await call('GET', `/chat/poll?id=${id}`, { headers: { 'X-Chat-Token': token } });
  check('poll: X-Chat-Token header gets 200', good.status === 200, `status ${good.status}`);
  check('poll: the response is JSON with messages', good.json !== null && Array.isArray(good.json.messages));
  check('poll: the token is never echoed in the poll body', !good.body.includes(token));
}

async function groupStart() {
  console.log('-- group 2: start, honeypot and the per-IP start limit');
  await resetRates();
  const before = await count('chat_conversations');

  const honeypot = await call('POST', '/chat/start', { json: { name: `TTL-ROUTE ${RUN}`, text: 'bot text', hp: 'filled by a bot' } });
  check('honeypot: a filled hp field gets a fake 201', honeypot.status === 201, `status ${honeypot.status}`);
  check('honeypot: the fake answer has no ai field', honeypot.json !== null && !('ai' in honeypot.json));
  check('honeypot: the fake answer has id, token and no messages', honeypot.json !== null && typeof honeypot.json.id === 'string' && typeof honeypot.json.token === 'string' && Array.isArray(honeypot.json.messages) && honeypot.json.messages.length === 0);
  check('honeypot: no conversation row was written', (await count('chat_conversations')) === before);

  const second = await call('POST', '/chat/start', { json: { name: `TTL-ROUTE ${RUN}`, text: 'Hi' } });
  const third = await call('POST', '/chat/start', { json: { name: `TTL-ROUTE ${RUN}`, text: 'Hi again' } });
  check('start: second start (contact budget) gets 201', second.status === 201, `status ${second.status}`);
  check('start: third start gets 201', third.status === 201, `status ${third.status}`);

  const fourth = await call('POST', '/chat/start', { json: { name: `TTL-ROUTE ${RUN}`, text: 'One more' } });
  check('start: fourth start in the window gets 429', fourth.status === 429, `status ${fourth.status}`);
  check('start: the 429 has Retry-After', fourth.headers.get('retry-after') !== null, 'no Retry-After header');
  check('start: the 429 error code is rate_limited', fourth.json !== null && fourth.json.error === 'rate_limited');
}

async function groupSend() {
  console.log('-- group 3: send bodies, happy path and the per-conversation limit');
  await resetRates();
  const started = await startConversation('Send test');
  const { id, token } = started;

  const notJson = await call('POST', '/chat/send', { text: JSON.stringify({ id, token, text: 'Hi' }) });
  check('send: a text/plain body gets 415', notJson.status === 415, `status ${notJson.status}`);
  check('send: 415 error code is unsupported_media_type', notJson.json !== null && notJson.json.error === 'unsupported_media_type');

  const tooBig = await call('POST', '/chat/send', { json: { id, token, text: 'x'.repeat(17000) } });
  check('send: a body over 16 KB gets 413', tooBig.status === 413, `status ${tooBig.status}`);
  check('send: 413 error code is payload_too_large', tooBig.json !== null && tooBig.json.error === 'payload_too_large');

  const broken = await call('POST', '/chat/send', { raw: '{"id": ' });
  check('send: malformed JSON gets 400 invalid_json', broken.status === 400 && broken.json !== null && broken.json.error === 'invalid_json', `status ${broken.status}`);

  const first = await call('POST', '/chat/send', { json: { id, token, text: 'Do you do websites?' } });
  check('send: happy path gets 200', first.status === 200, `status ${first.status}`);
  check('send: happy path answers with messages', first.json !== null && Array.isArray(first.json.messages));

  // The opening message does not count. The happy send is visitor message 1; 19 more reach the 20-per-minute limit.
  let last = null;
  for (let i = 2; i <= 20; i += 1) {
    last = await call('POST', '/chat/send', { json: { id, token, text: `Message ${i}` } });
  }
  check('send: 20 visitor messages in a minute are accepted', last !== null && last.status === 200, `status ${last?.status}`);

  const over = await call('POST', '/chat/send', { json: { id, token, text: 'One too many' } });
  check('send: the 21st message in a minute gets 429', over.status === 429, `status ${over.status}`);
  check('send: the per-conversation 429 has Retry-After 60', over.headers.get('retry-after') === '60', `Retry-After: ${over.headers.get('retry-after')}`);
  check('send: the per-conversation 429 error code is rate_limited', over.json !== null && over.json.error === 'rate_limited');
}

async function groupIpLimit() {
  console.log('-- group 4: per-IP chat limit (60 per 10 min)');
  await resetRates();
  const ghost = '00000000-0000-4000-8000-000000000001';
  let lastStatus = 0;
  for (let i = 1; i <= 60; i += 1) {
    const res = await call('POST', '/chat/identify', { json: { id: ghost, token: 'x'.repeat(20), name: 'Ghost', email: syntheticEmail() } });
    lastStatus = res.status;
  }
  check('ip limit: the 60th request is not limited (403 for an unknown id)', lastStatus === 403, `status ${lastStatus}`);
  const limited = await call('POST', '/chat/identify', { json: { id: ghost, token: 'x'.repeat(20), name: 'Ghost', email: syntheticEmail() } });
  check('ip limit: the 61st request gets 429', limited.status === 429, `status ${limited.status}`);
  check('ip limit: the 429 has Retry-After 600', limited.headers.get('retry-after') === '600', `Retry-After: ${limited.headers.get('retry-after')}`);
}

async function groupCors() {
  console.log('-- group 5: CORS preflight');
  await resetRates();
  for (const route of ['/chat/poll', '/chat/send']) {
    const res = await call('OPTIONS', route, { headers: { Origin: 'http://localhost:9200', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-chat-token' } });
    check(`cors: preflight for ${route} answers 204`, res.status === 204, `status ${res.status}`);
    const allowed = String(res.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    check(`cors: preflight for ${route} allows X-Chat-Token`, allowed.includes('x-chat-token'), `allow-headers: ${allowed}`);
  }
}

async function groupHappyPath() {
  console.log('-- group 6: happy path in the widget order (start, send, poll, identify)');
  await resetRates();
  const started = await call('POST', '/chat/start', { json: { name: `TTL-ROUTE ${RUN}`, text: 'Hi, I need help with ads' } });
  check('happy: start gets 201 with id and token', started.status === 201 && started.json !== null && typeof started.json.id === 'string' && typeof started.json.token === 'string', `status ${started.status}`);
  if (started.status !== 201 || !started.json) return;
  const { id, token } = started.json;

  const sent = await call('POST', '/chat/send', { json: { id, token, text: 'Can you call me?' } });
  check('happy: send gets 200', sent.status === 200, `status ${sent.status}`);

  const polled = await call('GET', `/chat/poll?id=${id}`, { headers: { 'X-Chat-Token': token } });
  check('happy: poll with X-Chat-Token gets 200', polled.status === 200, `status ${polled.status}`);
  check('happy: poll shows the visitor message', polled.body.includes('Can you call me?'));
  check('happy: no token in any poll body', !polled.body.includes(token));

  const email = syntheticEmail();
  const identified = await call('POST', '/chat/identify', { json: { id, token, name: 'Route Tester', email } });
  check('happy: identify gets 200', identified.status === 200, `status ${identified.status}`);
  check('happy: identify does not echo the token', !identified.body.includes(token));
}

// ----- main -------------------------------------------------------------------------------------------------------------

async function cleanup() {
  // identify renames a conversation, so the match is on the TTL-ROUTE name or the synthetic route address.
  const mine = "name LIKE 'TTL-ROUTE %' OR email LIKE 'route-%@example.com'";
  await dbQuery(
    `DELETE FROM wp_ttlb_chat_messages WHERE conversation_id IN (SELECT id FROM wp_ttlb_chat_conversations WHERE ${mine})`,
  ).catch(() => {});
  await dbQuery(`DELETE FROM wp_ttlb_chat_conversations WHERE ${mine}`).catch(() => {});
  await dbQuery(
    "DELETE FROM wp_ttlb_lead_events WHERE lead_id IN (SELECT id FROM wp_ttlb_leads WHERE email LIKE 'route-%@example.com')",
  ).catch(() => {});
  await dbQuery("DELETE FROM wp_ttlb_leads WHERE email LIKE 'route-%@example.com'").catch(() => {});
}

async function main() {
  const problems = await guard();
  if (problems.length) {
    console.log('REFUSED  the route suite will not run on this site:');
    for (const p of problems) console.log(`  - ${p}`);
    process.exit(2);
  }

  await groupPoll();
  await groupStart();
  await groupSend();
  await groupIpLimit();
  await groupCors();
  await groupHappyPath();
  skipped(
    'captcha gate order over HTTP',
    'Turnstile secret is not configured; enabling it would change shared settings. Covered by tests/chat/core.test.php (captcha checks)',
  );

  await cleanup();
  console.log(`RESULT: ${pass} passed, ${fail} failed, ${skip} skipped`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.log(`FAIL  suite error -- ${err.message}`);
  await cleanup().catch(() => {});
  process.exit(1);
});
