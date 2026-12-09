#!/usr/bin/env node
/**
 * Router contract tests against the WordPress plugin (http://localhost:9200/wpapi/booking). Plain Node 20+, no dependencies.
 *
 * What it does:
 *  1. Turns the test routes on with wp-cli (option ttlb_test_routes = 1). The routes also need TTLB_TEST_ROUTES or a local
 *     environment type (the local Docker stack sets WP_ENVIRONMENT_TYPE=local). Removed at the end, even on error.
 *  2. Checks status, body, headers and CORS for the router's own answers: 404, 405 (also HEAD), 415, 413 (16384 bytes is
 *     allowed, 16385 is refused), 400 invalid_json, OPTIONS preflight, allowed and disallowed origins, the limiter (429 with
 *     Retry-After, checked in a fresh window), 429 before 415, CORS on 429 and 404, admin auth with a real administrator
 *     login cookie (and 401 for a subscriber), method-override headers ignored, health shape, non-prefix pass-through.
 *  3. Concurrency: 20 parallel requests to a limit-10 test route must yield exactly 10 allowed and 10 denied.
 *  4. Confirms the test routes are gone again after the option is removed (404).
 *
 * Node-vs-WordPress comparisons that need a route both services define are in tests/support/diff.mjs.
 *
 * Usage (from anywhere): node wordpress/wp-content/plugins/ttl-booking/tests/router.test.mjs
 * Requires the local stack (docker compose up) and wordpress/bin/wp.sh. Exit 0 only when every check passes.
 */

import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, '../../../../../');
const BASE = 'http://localhost:9200/wpapi/booking';
const SITE_ORIGIN = 'http://localhost:9200';
const MAX_BODY = 16384;
const LIMIT_WINDOW_SECONDS = 2; // 'test' bucket: 2 hits per 2 s.
const BURST_WINDOW_SECONDS = 60; // 'test_burst' bucket: 10 hits per 60 s.
const BURST_MAX = 10;
const BURST_PARALLEL = 20;

let pass = 0;
let fail = 0;
const failures = [];

/** Runs one wp-cli command through the repo wrapper. Returns stdout. */
function wp(...args) {
  return new Promise((resolve, reject) => {
    execFile(
      'bash',
      ['wordpress/bin/wp.sh', ...args],
      { cwd: REPO_ROOT, env: { ...process.env, MSYS_NO_PATHCONV: '1' }, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`wp ${args[0]} failed: ${(stderr || err.message).trim().slice(0, 300)}`));
        else resolve(stdout.trim());
      },
    );
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Waits until a fresh rate-limit window has at least needMs left, so a burst of checks cannot straddle a boundary.
 * The server counts windows in epoch seconds, so boundaries are at multiples of windowMs.
 */
async function freshWindow(windowSeconds, needMs) {
  const windowMs = windowSeconds * 1000;
  const left = windowMs - (Date.now() % windowMs);
  if (left < needMs) await sleep(left + 50);
}

/** Sleeps until the next window boundary (plus a small margin). */
async function untilNextWindow(windowSeconds) {
  const windowMs = windowSeconds * 1000;
  await sleep(windowMs - (Date.now() % windowMs) + 50);
}

/** Sends a request. body: string or undefined. headers: object. */
async function http(method, pathname, { body, headers = {}, base = BASE } = {}) {
  const res = await fetch(base + pathname, {
    method,
    headers,
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json };
}

/** Records one check. */
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS  ${name}`);
  } else {
    fail += 1;
    failures.push(name);
    console.log(`FAIL  ${name}${detail ? `  -- ${detail}` : ''}`);
  }
}

/** Asserts status and JSON error shape. */
function expectError(name, res, status, code, message) {
  const ctype = res.headers.get('content-type');
  const ok =
    res.status === status &&
    res.json !== null &&
    res.json.error === code &&
    (message === undefined || res.json.message === message) &&
    ctype === 'application/json; charset=utf-8';
  check(name, ok, `got ${res.status} ${res.text.slice(0, 160)} content-type=${ctype}`);
}

/** Body helpers. */
const jsonHeaders = { 'content-type': 'application/json' };
function jsonBodyOfBytes(total) {
  // {"p":"aaaa..."} with exactly `total` bytes.
  const head = '{"p":"';
  const tail = '"}';
  return head + 'a'.repeat(total - head.length - tail.length) + tail;
}

/** Clears the counters of one test bucket so a check starts from zero. */
async function resetBucket(bucket) {
  await wp(
    'eval',
    `global $wpdb; $wpdb->query( $wpdb->prepare( "DELETE FROM " . TTLB_Db::table( "rate" ) . " WHERE bucket = %s", ${JSON.stringify(bucket)} ) ); echo "ok";`,
  );
}

/** Logs in through wp-login.php and returns a Cookie header value for the logged-in cookies. */
async function loginCookie(login, password) {
  const form = new URLSearchParams({ log: login, pwd: password, 'wp-submit': 'Log In', redirect_to: `${SITE_ORIGIN}/wp-admin/`, testcookie: '1' });
  const res = await fetch(`${SITE_ORIGIN}/wp-login.php`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: 'wordpress_test_cookie=WP Cookie check' },
    body: form,
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  const pairs = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c) => c.startsWith('wordpress_logged_in_') || c.startsWith('wordpress_sec_'));
  return pairs.length > 0 ? pairs.join('; ') : null;
}

async function main() {
  console.log('Enabling test routes (wp option ttlb_test_routes=1)');
  await wp('option', 'update', 'ttlb_test_routes', '1');
  const tempUsers = [];
  try {
    // --- 404 and 405 -------------------------------------------------------------------------------------
    expectError('404 unknown path', await http('GET', '/nope'), 404, 'not_found', 'Not found.');
    expectError('404 unknown path with POST', await http('POST', '/nope', { body: '{}', headers: jsonHeaders }), 404, 'not_found', 'Not found.');
    expectError('405 wrong method on /health', await http('PUT', '/health'), 405, 'method_not_allowed', 'That method is not allowed for this endpoint.');
    expectError('405 POST on GET-only /health (before body checks)', await http('POST', '/health', { body: 'x', headers: { 'content-type': 'text/plain' } }), 405, 'method_not_allowed');
    const head = await http('HEAD', '/health');
    check('405 for HEAD on a GET-only route (no body sent for HEAD)', head.status === 405 && head.text === '', `got ${head.status} body=${head.text.length}`);
    const trailing = await http('GET', '/health/');
    check('trailing slash is stripped (as Node does)', trailing.status === 200 && trailing.json?.ok === true, `got ${trailing.status}`);
    const overrideHeaders = await http('GET', '/health', { headers: { 'x-http-method-override': 'PUT', 'x-method-override': 'PUT' } });
    check('method-override headers are ignored (GET stays GET)', overrideHeaders.status === 200 && overrideHeaders.json?.ok === true, `got ${overrideHeaders.status}`);

    // --- 415, 413, 400 on a body route -------------------------------------------------------------------
    const testBody = '/__test/body';
    expectError(
      '415 wrong content type',
      await http('POST', testBody, { body: '{"a":1}', headers: { 'content-type': 'text/plain' } }),
      415,
      'unsupported_media_type',
      'Send the request body as application/json.',
    );
    expectError(
      '415 missing content type',
      await http('POST', testBody, { body: '{"a":1}' }),
      415,
      'unsupported_media_type',
    );
    const big = await http('POST', testBody, { body: jsonBodyOfBytes(MAX_BODY + 1), headers: jsonHeaders });
    expectError('413 at 16385 bytes', big, 413, 'payload_too_large', 'The request is too large.');
    const edge = await http('POST', testBody, { body: jsonBodyOfBytes(MAX_BODY), headers: jsonHeaders });
    check('16384 bytes is allowed (boundary)', edge.status === 200 && edge.json?.ok === true, `got ${edge.status} ${edge.text.slice(0, 120)}`);
    expectError(
      '400 invalid_json',
      await http('POST', testBody, { body: '{bad', headers: jsonHeaders }),
      400,
      'invalid_json',
      'The request body must be valid JSON.',
    );
    expectError(
      '400 empty body is invalid JSON',
      await http('POST', testBody, { body: '', headers: jsonHeaders }),
      400,
      'invalid_json',
    );
    expectError(
      '400 JSON array is not an object',
      await http('POST', testBody, { body: '[1,2]', headers: jsonHeaders }),
      400,
      'invalid_json',
      'The request body must be a JSON object.',
    );
    expectError(
      '400 JSON scalar is not an object',
      await http('POST', testBody, { body: '"x"', headers: jsonHeaders }),
      400,
      'invalid_json',
      'The request body must be a JSON object.',
    );
    const empty = await http('POST', testBody, { body: '{}', headers: jsonHeaders });
    check('empty JSON object is accepted', empty.status === 200 && empty.json?.keys === 0, `got ${empty.status}`);
    const withCharset = await http('POST', testBody, { body: '{"a":1,"b":2}', headers: { 'content-type': 'Application/JSON; charset=utf-8' } });
    check('content type is matched case-insensitively with parameters', withCharset.status === 200 && withCharset.json?.keys === 2, `got ${withCharset.status}`);

    // --- CORS ----------------------------------------------------------------------------------------------
    const preflight = await http('OPTIONS', '/config', { headers: { origin: SITE_ORIGIN } });
    check(
      'preflight allowed origin: 204 with CORS headers',
      preflight.status === 204 &&
        preflight.headers.get('access-control-allow-origin') === SITE_ORIGIN &&
        preflight.headers.get('access-control-allow-methods') === 'GET, POST, OPTIONS' &&
        preflight.headers.get('access-control-allow-headers') === 'Content-Type, X-Booking-Token' &&
        preflight.headers.get('access-control-max-age') === '600' &&
        preflight.headers.get('vary') === 'Origin' &&
        preflight.headers.get('content-type') === null,
      `got ${preflight.status} acao=${preflight.headers.get('access-control-allow-origin')}`,
    );
    const denied = await http('OPTIONS', '/config', { headers: { origin: 'https://evil.example' } });
    check(
      'preflight disallowed origin: 204, no Access-Control-Allow-Origin',
      denied.status === 204 && denied.headers.get('access-control-allow-origin') === null && denied.headers.get('vary') === 'Origin',
      `got ${denied.status}`,
    );
    const preflightUnknownPath = await http('OPTIONS', '/does-not-exist', { headers: { origin: SITE_ORIGIN } });
    check('OPTIONS answers 204 for any path under the prefix (as Node)', preflightUnknownPath.status === 204, `got ${preflightUnknownPath.status}`);
    const getAllowed = await http('GET', '/health', { headers: { origin: SITE_ORIGIN } });
    check('GET carries Access-Control-Allow-Origin for an allowed origin', getAllowed.headers.get('access-control-allow-origin') === SITE_ORIGIN);
    const notFoundCors = await http('GET', '/nope', { headers: { origin: SITE_ORIGIN } });
    check(
      '404 carries CORS headers (Origin varies) for an allowed origin',
      notFoundCors.status === 404 && notFoundCors.headers.get('access-control-allow-origin') === SITE_ORIGIN && notFoundCors.headers.get('vary') === 'Origin',
      `got ${notFoundCors.status} acao=${notFoundCors.headers.get('access-control-allow-origin')} vary=${notFoundCors.headers.get('vary')}`,
    );

    // --- JSON response headers -------------------------------------------------------------------------
    const h = await http('GET', '/health');
    check(
      'JSON responses: content-type, no-store, nosniff, no X-Powered-By',
      h.headers.get('content-type') === 'application/json; charset=utf-8' &&
        h.headers.get('cache-control') === 'no-store' &&
        h.headers.get('x-content-type-options') === 'nosniff' &&
        h.headers.get('x-powered-by') === null,
    );

    // --- Limiter (aligned to a fresh 2 s window, so the checks cannot be disturbed by earlier hits) ----------
    await resetBucket('test');
    await freshWindow(LIMIT_WINDOW_SECONDS, 1500);
    const limitPath = '/__test/limit';
    const l1 = await http('GET', limitPath);
    const l2 = await http('GET', limitPath);
    const l3 = await http('GET', limitPath, { headers: { origin: SITE_ORIGIN } });
    check('limiter: first two hits allowed', l1.status === 200 && l2.status === 200, `got ${l1.status}, ${l2.status}`);
    const retryAfter = Number(l3.headers.get('retry-after'));
    check(
      'limiter: third hit 429 rate_limited with Retry-After between 1 and the window',
      l3.status === 429 &&
        l3.json?.error === 'rate_limited' &&
        l3.json?.message === 'Too many requests. Please wait a few minutes and try again.' &&
        retryAfter >= 1 &&
        retryAfter <= LIMIT_WINDOW_SECONDS,
      `got ${l3.status} retry-after=${l3.headers.get('retry-after')} ${l3.text.slice(0, 120)}`,
    );
    check('429 carries CORS headers and Vary: Origin for an allowed origin', l3.headers.get('access-control-allow-origin') === SITE_ORIGIN && l3.headers.get('vary') === 'Origin');
    await untilNextWindow(LIMIT_WINDOW_SECONDS);
    const l4 = await http('GET', limitPath);
    check('limiter: allowed again after the window', l4.status === 200, `got ${l4.status}`);

    // --- 429 is decided before the body is read (429 before 415 and 400) -----------------------------------
    await resetBucket('test');
    await freshWindow(LIMIT_WINDOW_SECONDS, 1500);
    const limitedPath = '/__test/limited-body';
    const b1 = await http('POST', limitedPath, { body: '{"a":1}', headers: { 'content-type': 'text/plain' } });
    const b2 = await http('POST', limitedPath, { body: '{"a":1}', headers: { 'content-type': 'text/plain' } });
    expectError('limited body route: a hit inside the limit reaches the content-type check (415)', b1, 415, 'unsupported_media_type');
    check('limited body route: second hit still inside the limit (415)', b2.status === 415, `got ${b2.status}`);
    const b3 = await http('POST', limitedPath, { body: '{bad', headers: { 'content-type': 'text/plain' }, });
    check(
      '429 is returned before 415 and before 400 once the limit is spent',
      b3.status === 429 && b3.json?.error === 'rate_limited',
      `got ${b3.status} ${b3.text.slice(0, 120)}`,
    );
    await untilNextWindow(LIMIT_WINDOW_SECONDS);

    // --- Concurrency: 20 parallel requests against a limit of 10 per 60 s ---------------------------------
    await resetBucket('test_burst');
    await freshWindow(BURST_WINDOW_SECONDS, 15_000);
    const burst = await Promise.all(Array.from({ length: BURST_PARALLEL }, () => http('GET', '/__test/burst')));
    const allowed = burst.filter((r) => r.status === 200).length;
    const burstDenied = burst.filter((r) => r.status === 429).length;
    const other = burst.filter((r) => r.status !== 200 && r.status !== 429);
    check(
      `concurrency: ${BURST_PARALLEL} parallel requests give exactly ${BURST_MAX} allowed and ${BURST_PARALLEL - BURST_MAX} denied`,
      allowed === BURST_MAX && burstDenied === BURST_PARALLEL - BURST_MAX && other.length === 0,
      `allowed=${allowed} denied=${burstDenied} other=${other.map((r) => r.status).join(',')}`,
    );
    await resetBucket('test_burst');

    // --- Admin auth ----------------------------------------------------------------------------------------
    expectError('admin route without login: 401', await http('GET', '/__test/admin'), 401, 'unauthorized', 'Sign in to continue.');
    const stamp = Date.now().toString(36);
    const adminLogin = `ttlb_test_admin_${stamp}`;
    const subLogin = `ttlb_test_sub_${stamp}`;
    const password = `Pw-${stamp}-${Math.random().toString(36).slice(2)}`;
    await wp('user', 'create', adminLogin, `${adminLogin}@example.com`, '--role=administrator', `--user_pass=${password}`);
    tempUsers.push(adminLogin);
    await wp('user', 'create', subLogin, `${subLogin}@example.com`, '--role=subscriber', `--user_pass=${password}`);
    tempUsers.push(subLogin);

    const adminCookie = await loginCookie(adminLogin, password);
    check('admin login through wp-login.php sets logged-in cookies', adminCookie !== null);
    if (adminCookie) {
      const asAdmin = await http('GET', '/__test/admin', { headers: { cookie: adminCookie } });
      check('admin route with an administrator login: 200', asAdmin.status === 200 && asAdmin.json?.ok === true, `got ${asAdmin.status}`);
    }
    const subCookie = await loginCookie(subLogin, password);
    if (subCookie) {
      const asSub = await http('GET', '/__test/admin', { headers: { cookie: subCookie } });
      expectError('admin route with a subscriber login: 401 (no manage_options)', asSub, 401, 'unauthorized', 'Sign in to continue.');
    } else {
      check('subscriber login sets cookies (needed for the 401 check)', false);
    }

    // --- Health shape ----------------------------------------------------------------------------------------
    const keys = h.json ? Object.keys(h.json).sort().join(',') : '';
    check('health keys are exactly ok, storage, email, slack, captcha', keys === 'captcha,email,ok,slack,storage', `keys=${keys}`);
    check(
      'health values: booleans, storage is wordpress',
      h.json?.ok === true &&
        h.json?.storage === 'wordpress' &&
        ['email', 'slack', 'captcha'].every((k) => typeof h.json?.[k] === 'boolean'),
    );
    check('health exposes no secret-looking text', !/secret|token|webhook|hooks\.slack|sk-|AIza/i.test(h.text));

    // --- Non-prefix requests pass through to WordPress ----------------------------------------------------
    const home = await fetch(`${SITE_ORIGIN}/`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    const homeType = home.headers.get('content-type') ?? '';
    check('non-prefix request reaches WordPress (HTML home page)', home.status === 200 && homeType.startsWith('text/html'), `got ${home.status} ${homeType}`);
    check('non-prefix response carries no booking Vary header', home.headers.get('vary') === null || !home.headers.get('vary').includes('Origin'));
  } finally {
    for (const login of tempUsers) {
      await wp('user', 'delete', login, '--yes').catch(() => {});
    }
    console.log('Removing test routes (wp option delete ttlb_test_routes)');
    await wp('option', 'delete', 'ttlb_test_routes');
  }

  // With the option removed, the test routes must be gone.
  const gone = await http('GET', '/__test/limit');
  expectError('test route is gone after the option is removed', gone, 404, 'not_found', 'Not found.');

  console.log('');
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  if (fail > 0) {
    console.log(`Failed: ${failures.join('; ')}`);
    process.exitCode = 1;
  }
}

main().catch(async (err) => {
  console.error(`ERROR: ${err.message}`);
  // Best effort: never leave the test routes switched on.
  await wp('option', 'delete', 'ttlb_test_routes').catch(() => {});
  process.exitCode = 2;
});
