#!/usr/bin/env node
/**
 * HTTP tests for the WordPress forms routes (GET /forms/definition, POST /forms/submit), ported from
 * booking-server/test/forms-routes.test.mjs. Uses fetch against the local WordPress stack and the PHP fixture
 * tests/support/forms-http-fixture.php through wp eval-file. No external network.
 *
 * Isolation: every run has a random token. Owner and visitor addresses carry it, and the fixture only touches rows
 * for this token and forms with the tsth- prefix. Shared options (mail capture, owner setting) are set again before
 * each mail check, and mail is polled per recipient for up to 5 seconds. Other suites on the same site do not
 * change those results.
 *
 * Run from the repository root:
 *   node wordpress/wp-content/plugins/ttl-booking/tests/forms-http.test.mjs
 *
 * Env: TTLB_WP_API (default http://localhost:9200/wpapi/booking). Exit code 0 when all pass.
 */

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../../..');
const API = process.env.TTLB_WP_API || 'http://localhost:9200/wpapi/booking';
const FIXTURE = 'wp-content/plugins/ttl-booking/tests/support/forms-http-fixture.php';
const TOKEN = randomBytes(5).toString('hex');
// The live ttlb_settings and ttlb_mail_capture rows as they were before this run (base64 JSON), put back exactly by restoreShared().
let settingsSnapshot = null;

/** Puts the live options back exactly as they were before the run. Absent stays absent. Runs on success and on error. */
function restoreShared() {
  if (settingsSnapshot === null) return;
  const snap = settingsSnapshot;
  settingsSnapshot = null;
  fixture('restore', snap);
}

let pass = 0;
let fail = 0;

/**
 * @param {boolean} ok
 * @param {string} label
 */
function check(ok, label) {
  if (ok) {
    pass += 1;
    console.log(`PASS ${label}`);
  } else {
    fail += 1;
    console.log(`FAIL ${label}`);
  }
}

/**
 * Runs the PHP fixture and returns its JSON payload.
 * @param {...string} args
 */
function fixture(...args) {
  const r = spawnSync('bash', ['wordpress/bin/wp.sh', 'eval-file', FIXTURE, ...args], {
    cwd: repo,
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith('FIXTURE '));
  if (r.status !== 0 || !line) throw new Error(`fixture ${args[0]} failed (exit ${r.status}): ${(r.stderr || r.stdout).slice(0, 300)}`);
  return JSON.parse(line.slice('FIXTURE '.length));
}

/**
 * @param {string} p Path below the API root.
 * @param {object} [opts]
 */
async function req(p, opts = {}) {
  const res = await fetch(API + p, opts);
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, headers: res.headers, body };
}

/** @param {string} p @param {object} body */
const post = (p, body, headers = { 'content-type': 'application/json' }) =>
  req(p, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

/**
 * Polls the capture outbox for one recipient until a message matches, for up to 5 seconds.
 * @param {string} to Recipient address.
 * @param {(m: object) => boolean} match
 */
async function waitMail(to, match) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const found = fixture('outbox', to).find(match);
    if (found || Date.now() > deadline) return found || null;
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function run() {
  // Snapshot first: setup and prime write the live ttlb_settings option (the site reads it over HTTP); restoreShared() undoes it.
  settingsSnapshot = Buffer.from(JSON.stringify(fixture('snapshot'))).toString('base64');
  const setup = fixture('setup', TOKEN);
  const OWNER = setup.owner;
  const JANE = `jane-${TOKEN}@example.invalid`;
  const valid = { name: 'Jane Doe', email: JANE, message: 'We need a CRM set up.' };
  // Re-assert capture and the owner setting before a mail-dependent submit (see header).
  const prime = () => fixture('prime', OWNER);

  try {
    console.log('-- definition');
    const def = await req('/forms/definition?slug=tsth-http');
    check(def.status === 200, 'GET /forms/definition returns 200 for an active form');
    check(def.headers.get('cache-control') === 'no-store', 'definition is cache-control: no-store');
    check(def.body.form && def.body.form.slug === 'tsth-http' && def.body.form.fields.length === 3 && def.body.form.fields[1].type === 'email', 'definition has the slug and fields (wrapped in form, as Node)');
    check(def.body.form && !('autoReply' in def.body.form) && !('notifyOwner' in def.body.form) && !('active' in def.body.form), 'definition omits internal settings');

    const off = await req('/forms/definition?slug=tsth-http-off');
    const none = await req('/forms/definition?slug=tsth-nothing-here');
    check(off.status === 404 && none.status === 404, 'an inactive form and an unknown form are both 404');
    check(off.body.message === none.body.message && off.body.error === 'not_found', 'the 404 body is identical for both (no leak)');
    check((await req('/forms/definition')).status === 404, 'missing slug is 404');
    check((await req('/forms/definition?slug=..%2Fetc')).status === 404, 'a traversal slug is 404');

    console.log('-- submit validation');
    const ct = await post('/forms/submit', JSON.stringify({ slug: 'tsth-http', values: valid }), { 'content-type': 'text/plain' });
    check(ct.status === 415, 'a non-JSON content type is 415');
    const missing = await post('/forms/submit', { slug: 'tsth-http', values: { ...valid, name: '' } });
    check(missing.status === 400 && /Name is required/.test(missing.body.message), 'a missing required field is 400 and names it');
    check(missing.body.error === 'invalid_input', 'the validation error code is invalid_input');
    const badEmail = await post('/forms/submit', { slug: 'tsth-http', values: { ...valid, email: 'jane@' } });
    check(badEmail.status === 400 && /valid email address/.test(badEmail.body.message), 'a bad email is 400');
    const unknown = await post('/forms/submit', { slug: 'tsth-missing', values: valid });
    check(unknown.status === 404, 'a submit to an unknown form is 404');
    const paused = await post('/forms/submit', { slug: 'tsth-http-off', values: { name: 'X' } });
    check(paused.status === 404, 'a submit to an inactive form is 404');
    const before = fixture('count', 'tsth-http').count;

    console.log('-- honeypot and success');
    const hp = await post('/forms/submit', { slug: 'tsth-http', values: valid, hp: 'http://spam.example' });
    check(hp.status === 201 && hp.body.ok === true, 'the honeypot gets a plausible 201');
    check(fixture('count', 'tsth-http').count === before, 'the honeypot stores nothing');

    prime();
    const ok = await post('/forms/submit', { slug: 'tsth-http', values: valid, source: { landing: '/services/', utm: { source: 'newsletter' } } });
    check(ok.status === 201 && ok.body.ok === true, 'a valid submit is 201 with ok: true');
    check(ok.body.message === 'Thanks, we will reply soon.' && ok.body.redirectUrl === '/thank-you/', 'success returns the message and redirect');
    const got = fixture('stored', 'tsth-http', JANE);
    check(got.submission && got.submission.values.name === 'Jane Doe', 'the submission is stored by field id');
    check(got.submission && got.submission.leadId, 'the submission links to a lead');
    check(got.lead && got.lead.email === JANE && got.lead.name === 'Jane Doe', 'a lead is created from the submission');
    const ev = got.lead && got.lead.timeline.at(-1);
    check(ev && ev.type === 'form.submitted' && /Form: Contact us/.test(ev.text) && /Message: We need a CRM set up\./.test(ev.text), 'the lead timeline has form.submitted with the answers');
    check(ev && ev.data && got.formId && ev.data.formId === got.formId, 'the timeline event carries the form id');
    check(got.lead && got.lead.firstSource && got.lead.firstSource.landing === '/services/', 'the source is kept on the lead');

    console.log('-- mail');
    const owner = await waitMail(OWNER, (m) => m.subject === 'New submission: Contact us');
    check(!!owner, 'the owner gets one notification (polled up to 5 s)');
    check(owner && /Message: We need a CRM set up\./.test(owner.text), 'the owner email carries the answers');
    check(owner && owner.html.includes(`href="mailto:${JANE}"`), 'the visitor email is a mailto link in the owner HTML');
    const reply = await waitMail(JANE, (m) => m.subject === 'Thanks for getting in touch');
    check(!!reply && reply.text === 'We got your message.\nSpeak soon.', 'the auto-reply is sent to the visitor as text');

    console.log('-- escaping');
    const EVE = `eve-${TOKEN}@example.invalid`;
    prime();
    const escRes = await post('/forms/submit', { slug: 'tsth-http', values: { name: '<img src=x onerror=alert(1)>', email: EVE, message: 'Hi "there" & <b>bold</b>' } });
    check(escRes.status === 201, `the escaping submit is accepted (status ${escRes.status})`);
    const esc = await waitMail(OWNER, (m) => m.subject === 'New submission: Contact us' && m.html.includes(EVE));
    check(!!esc && !esc.html.includes('<img') && esc.html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'visitor values are escaped in the owner HTML');
    check(!!esc && esc.html.includes('Hi &quot;there&quot; &amp; &lt;b&gt;bold&lt;/b&gt;'), 'quotes, ampersands and tags are escaped');

    console.log('-- rate limit');
    let limited = null;
    for (let i = 0; i < 12 && !limited; i += 1) {
      const r = await post('/forms/submit', { slug: 'tsth-http', values: valid, hp: 'http://spam.example' });
      if (r.status === 429) limited = r;
    }
    check(!!limited, 'a flood of submits from one client is refused with 429');
    check(!!limited && !!limited.headers.get('retry-after'), 'the 429 carries a Retry-After header');
  } finally {
    try {
      fixture('teardown', TOKEN);
    } finally {
      restoreShared();
    }
  }

  console.log(`\nforms-http: ${pass} passed, ${fail} failed`);
  process.exitCode = fail > 0 ? 1 : 0;
}

run().catch((err) => {
  console.error('ERROR', err.message);
  try { fixture('teardown', TOKEN); } catch { /* best effort */ }
  try { restoreShared(); } catch (e) { console.error('restore failed:', e.message); process.exitCode = 2; }
  process.exitCode = 2;
});
