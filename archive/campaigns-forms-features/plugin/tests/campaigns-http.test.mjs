#!/usr/bin/env node
/**
 * HTTP checks for POST /campaigns/unsubscribe on the WordPress plugin (/wpapi/booking). Covers a valid signed token (200,
 * suppression row written, queued mail cancelled) and the error cases (400 invalid_token, 400 invalid_json, 415, 405).
 *
 * Run from the repository root:
 *   node wordpress/wp-content/plugins/ttl-booking/tests/campaigns-http.test.mjs
 *
 * Shared state: the fixture tests/support/campaigns-http-fixture.php snapshots the campaign options and the contact rows of
 * the rate table, requires empty campaign tables, and restores all of it in a finally block, even when a check fails.
 * The public contact limiter allows 3 POSTs per 600 seconds per client, so the fixture clears only the contact rows between
 * the two groups of POSTs. Local stack only (the fixture refuses otherwise). Env: TTLB_WP_API overrides the API root.
 *
 * Exit code 0 when all checks pass.
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../../..');
const API = process.env.TTLB_WP_API || 'http://localhost:9200/wpapi/booking';
const FIXTURE = 'wp-content/plugins/ttl-booking/tests/support/campaigns-http-fixture.php';
const URL_PATH = '/campaigns/unsubscribe';

let pass = 0;
let fail = 0;

/**
 * Records one check.
 * @param {boolean} ok
 * @param {string} label
 * @param {string} [detail]
 */
function check(ok, label, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS  ${label}`);
  } else {
    fail += 1;
    console.log(`FAIL  ${label}${detail ? `  -- ${detail}` : ''}`);
  }
}

/**
 * Runs the fixture in a mode and returns its last JSON line (or null).
 * @param {string} mode
 * @returns {{ok:boolean, json:any, out:string}}
 */
function fixture(mode) {
  const r = spawnSync('bash', ['wordpress/bin/wp.sh', 'eval-file', FIXTURE, mode], {
    cwd: repo,
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
    encoding: 'utf8',
    timeout: 120_000,
  });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  const line = out.split('\n').reverse().find((l) => l.trim().startsWith('{'));
  let json = null;
  try {
    json = line ? JSON.parse(line) : null;
  } catch {
    json = null;
  }
  return { ok: r.status === 0, json, out };
}

/**
 * @param {string} method
 * @param {string|null} body
 * @param {string} [contentType]
 * @returns {Promise<{status:number, type:string, json:any, text:string}>}
 */
async function call(method, body, contentType = 'application/json') {
  const res = await fetch(API + URL_PATH, {
    method,
    headers: method === 'GET' ? {} : { 'Content-Type': contentType },
    body: method === 'GET' ? undefined : body,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, type: res.headers.get('content-type') || '', json, text };
}

const snap = fixture('snapshot');
if (!snap.ok) {
  console.log(snap.out.trim());
  console.log('\nRESULT  pass=0  fail=1  total=1  (fixture snapshot refused; nothing was changed)');
  process.exit(2);
}

try {
  // Group A: one POST with a valid signed token, on a fresh contact budget.
  fixture('clear-rate');
  const setup = fixture('setup');
  const token = setup.json?.token || '';
  check(setup.ok && token.length > 0 && setup.json?.status === 'queued', 'fixture: one email queued with a signed token (nothing sent)', setup.out.slice(-300));

  // The request body key is "t" (booking-server/src/features/campaigns/routes.mjs reads body.t; the plugin matches it).
  const valid = await call('POST', JSON.stringify({ t: token }));
  check(valid.status === 200 && valid.json?.ok === true, 'valid signed token: HTTP 200 {ok:true}', `${valid.status} ${valid.text}`);
  check(typeof valid.json?.message === 'string' && valid.json.message.length > 0, 'valid signed token: message present');

  const after = fixture('check');
  check(after.json?.suppressed === 1, 'valid signed token: address written to the suppression list', after.out.slice(-200));
  check(after.json?.outbox_status === 'cancelled', 'valid signed token: queued mail for the address is cancelled', after.out.slice(-200));

  // Group B: fresh contact budget, then the error cases (three POSTs).
  fixture('clear-rate');
  const bad = await call('POST', JSON.stringify({ t: 'not-a-real-token' }));
  check(bad.status === 400 && bad.json?.error === 'invalid_token', 'invalid token: HTTP 400 invalid_token', `${bad.status} ${bad.text}`);
  check(!/not-a-real-token/.test(bad.text), 'invalid token: the token is not echoed back');

  const malformed = await call('POST', '{bad');
  check(malformed.status === 400 && malformed.json?.error === 'invalid_json', 'malformed JSON: HTTP 400 invalid_json', `${malformed.status} ${malformed.text}`);

  const plain = await call('POST', 'token=x', 'text/plain');
  check(plain.status === 415 && plain.json?.error === 'unsupported_media_type', 'text/plain body: HTTP 415 unsupported_media_type', `${plain.status} ${plain.text}`);

  // GET is answered before the limiter, so it does not use the POST budget.
  const get = await call('GET', null);
  check(get.status === 405 && get.json?.error === 'method_not_allowed', 'GET: HTTP 405 method_not_allowed', `${get.status} ${get.text}`);
} finally {
  const restored = fixture('restore');
  check(restored.ok && restored.out.includes('restored'), 'fixture: campaign state and rate rows restored', restored.out.slice(-200));
}

console.log(`\nRESULT  pass=${pass}  fail=${fail}  total=${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
