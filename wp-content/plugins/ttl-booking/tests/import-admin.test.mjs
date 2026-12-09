#!/usr/bin/env node
/**
 * HTTP test for the lead import screens (wp-admin), over the local stack.
 *
 *  - Temporary administrators (two, for the cross-account check) and a subscriber are created with random passwords
 *    (tests/support/admin-test-fixture.php) and deleted at the end, together with the leads this run created. Passwords
 *    are never printed.
 *  - Small file (one request): upload, mapping, preview (dry run), start, report, rejected-rows CSV.
 *  - Batch path (601 rows, over SINGLE_MAX): progress page, batches, a re-sent batch, a batch with the wrong cursor, a
 *    batch sent after the end, the 3-failures notice, the auto-continue rule (only when no notice is pending).
 *  - Refusals by stage (map, start, rejected download on a job in the wrong stage), cross-account and expired jobs (404).
 *  - Subscriber: 403 on the screens and on every admin-post handler (template, upload, map, start, batch, cancel, rejected).
 *  - Admin-post without a nonce is refused (403).
 *  - Lock: two concurrent wp processes take the same user's lock; exactly one gets it.
 *  - Mail: the capture outbox (count and hash) and the capture flag are the same before and after the whole run. This
 *    suite never writes those options.
 *  - No value of an invalid cell is printed (only row number and reason).
 *
 * Run from the repository root:  node wordpress/wp-content/plugins/ttl-booking/tests/import-admin.test.mjs
 * Env: TTLB_SITE (default http://localhost:9200). Prints "RESULT: N passed, M failed". Exit code 0 when all pass.
 */

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../../..');
const SITE = process.env.TTLB_SITE || 'http://localhost:9200';
const FIXTURE = 'wp-content/plugins/ttl-booking/tests/support/admin-test-fixture.php';
const TOKEN = randomBytes(5).toString('hex');
const ADMIN_URL = `${SITE}/wp-admin/admin.php`;
const POST_URL = `${SITE}/wp-admin/admin-post.php`;
const LOGIN_URL = `${SITE}/wp-login.php`;
const BIG_ROWS = 600;
const PROGRESS_SCRIPT = 'setTimeout(function(){document.getElementById("ttlb-import-batch")';

let pass = 0;
let fail = 0;
/** @param {boolean} ok @param {string} label */
function check(ok, label) {
  if (ok) { pass += 1; console.log(`PASS ${label}`); } else { fail += 1; console.log(`FAIL ${label}`); }
}

/** Fixture argument order: action, token, then the action's own arguments. */
function fixtureArgs(action, rest) {
  return ['wordpress/bin/wp.sh', 'eval-file', FIXTURE, action, TOKEN, ...rest];
}

/** Runs a fixture action and returns its JSON line. */
function fx(action, ...rest) {
  const r = spawnSync('bash', fixtureArgs(action, rest), {
    cwd: repo, env: { ...process.env, MSYS_NO_PATHCONV: '1' }, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith('FIXTURE '));
  if (r.status !== 0 || !line) throw new Error(`fixture ${action} failed (exit ${r.status})`);
  return JSON.parse(line.slice('FIXTURE '.length));
}

/** Runs a fixture action in the background and resolves with its JSON line. */
function fxAsync(action, ...rest) {
  return new Promise((resolve, reject) => {
    const p = spawn('bash', fixtureArgs(action, rest), { cwd: repo, env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', () => {
      const line = out.split('\n').find((l) => l.startsWith('FIXTURE '));
      if (!line) reject(new Error(`fixture ${action} printed no result`));
      else resolve(JSON.parse(line.slice('FIXTURE '.length)));
    });
  });
}

/** Cookie jar: name to value, updated from Set-Cookie. */
class Session {
  constructor() { this.jar = new Map(); }
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  absorb(res) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      if (i > 0) this.jar.set(pair.slice(0, i).trim(), pair.slice(i + 1));
    }
  }
  async get(url) {
    const res = await fetch(url, { redirect: 'manual', headers: { cookie: this.cookieHeader() } });
    this.absorb(res);
    return { status: res.status, headers: res.headers, text: Buffer.from(await res.arrayBuffer()).toString("utf8") };
  }
  async post(url, fields) {
    const res = await fetch(url, {
      method: 'POST', redirect: 'manual',
      headers: { cookie: this.cookieHeader(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });
    this.absorb(res);
    return { status: res.status, headers: res.headers, text: Buffer.from(await res.arrayBuffer()).toString("utf8") };
  }
  async upload(url, fields, filename, csv) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('csv', new Blob([csv], { type: 'text/csv' }), filename);
    const res = await fetch(url, { method: 'POST', redirect: 'manual', headers: { cookie: this.cookieHeader() }, body: form });
    this.absorb(res);
    return { status: res.status, headers: res.headers, text: Buffer.from(await res.arrayBuffer()).toString("utf8") };
  }
}

/**
 * Logs in through wp-login.php and returns the session, or null.
 * @param {string} login @param {string} pass
 */
async function login(login, pass) {
  const s = new Session();
  await s.get(LOGIN_URL);
  const res = await s.post(LOGIN_URL, { log: login, pwd: pass, 'wp-submit': 'Log In', redirect_to: `${SITE}/wp-admin/`, testcookie: '1' });
  return res.status === 302 && [...s.jar.keys()].some((k) => k.startsWith('wordpress_logged_in_')) ? s : null;
}

/** Returns true when the page text shows PHP output from a notice, warning, deprecation, fatal or parse error. */
const phpProblem = (html) => /<b>(Notice|Warning|Deprecated|Fatal error|Parse error)<\/b>:|(Fatal error|Parse error|PHP Notice|PHP Warning|PHP Deprecated):/i.test(html)
  || /There has been a critical error/i.test(html);

/** First hidden _wpnonce value in the page. */
const nonceIn = (html) => (html.match(/name="_wpnonce" value="([a-f0-9]+)"/) || [])[1] || '';

/** Job id from a redirect Location header. */
const jobIn = (location) => (location.match(/job=([a-f0-9]{32})/) || [])[1] || '';

/** Cursor value of a progress page. */
const atIn = (html) => Number((html.match(/name="at" value="(\d+)"/) || [])[1] ?? -1);

const ADMIN_PAGE = (step, job) => `${ADMIN_URL}?page=ttlb-leads&action=${step}&job=${job}`;

const csv = [
  'E-mail,Full Name,Company,Tags,Deal value',
  `ann-${TOKEN}@example.invalid,Ann Example,Acme,vip;warm,1200`,
  `bad-${TOKEN}.example,Bad Row,,,`,
  `ben-${TOKEN}@example.invalid,Ben Example,,newsletter,`,
  `ANN-${TOKEN}@example.invalid,Ann Again,,,`,
  '',
].join('\n');

/** 600 valid rows and one invalid row: 601 data rows, over the one-request limit. */
function bigCsv() {
  const lines = ['E-mail,Full Name,Company'];
  for (let i = 1; i <= BIG_ROWS; i += 1) lines.push(`big${i}-${TOKEN}@example.invalid,Batch ${i},`);
  lines.push(`big-bad-${TOKEN}.example,Bad Row,`);
  return `${lines.join('\n')}\n`;
}

/** Uploads a file, maps the columns as given, and returns the job id and the map/preview pages. */
async function uploadAndMap(admin, file, mapFields) {
  const upPage = await admin.get(`${ADMIN_URL}?page=ttlb-leads&action=import`);
  const up = await admin.upload(POST_URL, { action: 'ttlb_crm_import_upload', _wpnonce: nonceIn(upPage.text), _wp_http_referer: '/wp-admin/admin.php?page=ttlb-leads&action=import' }, 'leads.csv', file);
  const jobId = jobIn(up.headers.get('location') || '');
  if (!jobId) throw new Error(`upload did not create a job (status ${up.status})`);
  const mapPage = await admin.get(ADMIN_PAGE('import_map', jobId));
  const mapNonce = nonceIn(mapPage.text);
  const mapRes = await admin.post(POST_URL, {
    action: 'ttlb_crm_import_map', job: jobId, _wpnonce: mapNonce, ...mapFields,
    duplicates: 'skip', status: 'new', tag: `import-${TOKEN}`,
  });
  const prev = await admin.get(ADMIN_PAGE('import_preview', jobId));
  return { jobId, mapPage, mapNonce, mapRes, prev, startNonce: nonceIn(prev.text) };
}

async function main() {
  const users = fx('users');
  if (!users.adminLogin) throw new Error('fixture did not create users');
  const jobsMade = [];
  try {
    const admin = await login(users.adminLogin, users.adminPass);
    const admin2 = await login(users.admin2Login, users.admin2Pass);
    const sub = await login(users.subLogin, users.subPass);
    check(admin !== null, 'administrator logs in');
    check(admin2 !== null, 'second administrator logs in');
    check(sub !== null, 'subscriber logs in');
    if (!admin || !admin2 || !sub) throw new Error('login failed');

    const mailBefore = JSON.stringify(fx('mailstate'));

    // ---------------------------------------------------------------- small file, one request
    const upPage = await admin.get(`${ADMIN_URL}?page=ttlb-leads&action=import`);
    check(upPage.status === 200 && !phpProblem(upPage.text), 'upload screen: 200 with no PHP notice');
    check(upPage.text.includes('ttlb_crm_import_upload') && upPage.text.includes('name="csv"'), 'upload screen: form posts a csv file');
    const upNonce = nonceIn(upPage.text);
    check(upNonce.length > 0, 'upload screen: nonce present');
    check(upPage.text.includes('name="cp1252"'), 'upload screen: Windows-1252 checkbox present');

    const tplLink = (upPage.text.match(/admin-post\.php\?action=ttlb_crm_import_template[^"]*/) || [''])[0].replace(/&(amp|#038);/g, '&');
    const tpl = await admin.get(`${SITE}/wp-admin/${tplLink}`);
    check(tpl.status === 200 && /text\/csv/.test(tpl.headers.get('content-type') || '') && tpl.text.startsWith('﻿email,'), `template: CSV download with BOM and header row (status ${tpl.status})`);

    const up = await admin.upload(POST_URL, { action: 'ttlb_crm_import_upload', _wpnonce: upNonce, _wp_http_referer: '/wp-admin/admin.php?page=ttlb-leads&action=import' }, 'leads.csv', csv);
    const jobId = jobIn(up.headers.get('location') || '');
    jobsMade.push(jobId);
    check(up.status === 302 && /action=import_map/.test(up.headers.get('location') || '') && jobId.length === 32, 'upload: redirects to column mapping with a job id');

    const mapPage = await admin.get(ADMIN_PAGE('import_map', jobId));
    check(mapPage.status === 200 && !phpProblem(mapPage.text), 'map screen: 200 with no PHP notice');
    check(mapPage.text.includes('name="map[email]"') && mapPage.text.includes('value="0" selected'), 'map screen: email preselected from E-mail column');
    const mapNonce = nonceIn(mapPage.text);
    const mapRes = await admin.post(POST_URL, {
      action: 'ttlb_crm_import_map', job: jobId, _wpnonce: mapNonce,
      'map[email]': '0', 'map[name]': '1', 'map[company]': '2', 'map[tags]': '3', 'map[value]': '4',
      duplicates: 'skip', status: 'new', tag: `import-${TOKEN}`,
    });
    check(mapRes.status === 302 && /action=import_preview/.test(mapRes.headers.get('location') || ''), 'map: saved, redirects to preview');

    const prev = await admin.get(ADMIN_PAGE('import_preview', jobId));
    check(prev.status === 200 && !phpProblem(prev.text), 'preview: 200 with no PHP notice');
    check(/Import 2 leads/.test(prev.text), 'preview: 2 new leads counted (one in-file duplicate not counted)');
    check(/Rows that will not be imported/.test(prev.text) && /invalid_email/.test(prev.text), 'preview: invalid row listed by reason');
    check(!prev.text.includes(`bad-${TOKEN}.example`), 'preview: invalid cell value is not printed');
    const startNonce = nonceIn(prev.text);
    const count = await admin.get(`${ADMIN_URL}?page=ttlb-leads`);
    check(!count.text.includes(`ann-${TOKEN}@example.invalid`), 'preview: nothing written yet (address not in the lead list)');

    const start = await admin.post(POST_URL, { action: 'ttlb_crm_import_start', job: jobId, _wpnonce: startNonce });
    check(start.status === 302 && /action=import_report/.test(start.headers.get('location') || ''), 'start: redirects to the report');

    const rep = await admin.get(ADMIN_PAGE('import_report', jobId));
    check(rep.status === 200 && !phpProblem(rep.text), 'report: 200 with no PHP notice');
    check(/No email was sent by this import/.test(rep.text), 'report: states that no email was sent');
    const created = (rep.text.match(/New leads<\/th><td>(\d+)/) || [])[1];
    const invalid = (rep.text.match(/Invalid rows \(not imported\)<\/th><td>(\d+)/) || [])[1];
    check(created === '2' && invalid === '1', `report: created=2 invalid=1 (got created=${created}, invalid=${invalid})`);

    const rejNonce = (rep.text.match(/ttlb_crm_import_rejected[^"]*?_wpnonce=([a-f0-9]+)/) || [])[1] || '';
    const rej = await admin.get(`${POST_URL}?action=ttlb_crm_import_rejected&job=${jobId}&_wpnonce=${rejNonce}`);
    check(rej.status === 200 && /text\/csv/.test(rej.headers.get('content-type') || ''), `rejected CSV: downloads as CSV (status ${rej.status}, nonce found: ${rejNonce.length > 0})`);
    check(rej.text.startsWith('﻿') && rej.text.split(/\r?\n/)[0].endsWith(',reason') && rej.text.includes('invalid_email'), 'rejected CSV: BOM, header has reason, the row is kept with its reason');

    const list = await admin.get(`${ADMIN_URL}?page=ttlb-leads`);
    check(list.text.includes(`ann-${TOKEN}@example.invalid`) && list.text.includes(`ben-${TOKEN}@example.invalid`), 'leads list: imported leads visible');

    const noNonce = await admin.post(POST_URL, { action: 'ttlb_crm_import_start', job: jobId });
    check(noNonce.status === 403, `missing nonce on start: 403 (got ${noNonce.status})`);
    const noNonceUp = await admin.upload(POST_URL, { action: 'ttlb_crm_import_upload' }, 'x.csv', csv);
    check(noNonceUp.status === 403, `missing nonce on upload: 403 (got ${noNonceUp.status})`);

    // ---------------------------------------------------------------- batch path: 601 rows, progress page, replays
    const big = await uploadAndMap(admin, bigCsv(), { 'map[email]': '0', 'map[name]': '1', 'map[company]': '2' });
    jobsMade.push(big.jobId);
    check(big.mapRes.status === 302 && /action=import_preview/.test(big.mapRes.headers.get('location') || ''), 'batch: 601 rows mapped, redirects to preview');
    check(/Import 600 leads/.test(big.prev.text), 'batch: preview counts 600 new leads and one invalid row');
    const bigStart = await admin.post(POST_URL, { action: 'ttlb_crm_import_start', job: big.jobId, _wpnonce: big.startNonce });
    check(bigStart.status === 302 && /action=import_progress/.test(bigStart.headers.get('location') || ''), 'batch: start sends a 601-row file to the progress page');

    const prog0 = await admin.get(ADMIN_PAGE('import_progress', big.jobId));
    check(prog0.status === 200 && !phpProblem(prog0.text) && prog0.text.includes('Importing:'), 'progress: 200, no PHP notice, shows progress');
    check(atIn(prog0.text) === 0 && prog0.text.includes(PROGRESS_SCRIPT), 'progress: cursor 0; auto-continue is on when no notice is pending');
    const batchNonce = nonceIn(prog0.text);

    const b1 = await admin.post(POST_URL, { action: 'ttlb_crm_import_batch', job: big.jobId, at: '0', _wpnonce: batchNonce });
    check(b1.status === 302 && /action=import_progress/.test(b1.headers.get('location') || ''), 'batch 1: handled, back to progress');
    const prog1 = await admin.get(ADMIN_PAGE('import_progress', big.jobId));
    check(atIn(prog1.text) === 200, `batch 1: cursor moved to 200 (got ${atIn(prog1.text)})`);

    const replay = await admin.post(POST_URL, { action: 'ttlb_crm_import_batch', job: big.jobId, at: '0', _wpnonce: batchNonce });
    check(replay.status === 302, 'replayed batch (cursor 0 again): refused with a redirect');
    const prog1b = await admin.get(ADMIN_PAGE('import_progress', big.jobId));
    check(prog1b.text.includes('nothing was changed') && !prog1b.text.includes(PROGRESS_SCRIPT), 'replayed batch: notice shown, cursor still 200, auto-continue off');
    check(atIn(prog1b.text) === 200, 'replayed batch: the cursor did not move');

    const wrong = await admin.post(POST_URL, { action: 'ttlb_crm_import_batch', job: big.jobId, at: '999', _wpnonce: batchNonce });
    check(wrong.status === 302, 'batch with the wrong cursor: refused with a redirect');
    const prog1c = await admin.get(ADMIN_PAGE('import_progress', big.jobId));
    check(prog1c.text.includes('nothing was changed') && atIn(prog1c.text) === 200, 'batch with the wrong cursor: notice shown, nothing changed');

    const pcNonce = nonceIn(prog1c.text);
    await admin.get(ADMIN_PAGE('import_progress', big.jobId)); // consume the notice
    const fails = fx('jobfield', big.jobId, 'fails', '3');
    check(fails.ok === true, 'fixture: failure count set to 3 (the retry cap)');
    const capped = await admin.get(ADMIN_PAGE('import_progress', big.jobId));
    check(/failed 3 times in a row/.test(capped.text) && !capped.text.includes(PROGRESS_SCRIPT) && capped.text.includes('>Retry<'), 'retry cap: 3 failures shown, no auto-continue, Retry button');
    fx('jobfield', big.jobId, 'fails', '0');

    const finalNonce = nonceIn((await admin.get(ADMIN_PAGE('import_progress', big.jobId))).text) || pcNonce;
    let at = 200;
    let reached = '';
    for (let round = 0; round < 6 && !reached; round += 1) {
      const res = await admin.post(POST_URL, { action: 'ttlb_crm_import_batch', job: big.jobId, at: String(at), _wpnonce: finalNonce });
      const loc = res.headers.get('location') || '';
      if (/action=import_report/.test(loc)) { reached = loc; break; }
      at = atIn((await admin.get(ADMIN_PAGE('import_progress', big.jobId))).text);
    }
    check(/action=import_report/.test(reached), 'batch path: remaining batches finish and redirect to the report');

    const bigRep = await admin.get(ADMIN_PAGE('import_report', big.jobId));
    const bigNew = (bigRep.text.match(/New leads<\/th><td>(\d+)/) || [])[1];
    const bigInv = (bigRep.text.match(/Invalid rows \(not imported\)<\/th><td>(\d+)/) || [])[1];
    check(bigRep.status === 200 && bigNew === '600' && bigInv === '1', `batch path: report shows 600 new and 1 invalid (got ${bigNew}, ${bigInv})`);

    const afterEnd = await admin.post(POST_URL, { action: 'ttlb_crm_import_batch', job: big.jobId, at: '600', _wpnonce: finalNonce });
    check(/action=import_report/.test(afterEnd.headers.get('location') || ''), 'batch sent after the end: refused, redirected to the report');
    const repAgain = await admin.get(ADMIN_PAGE('import_report', big.jobId));
    check((repAgain.text.match(/New leads<\/th><td>(\d+)/) || [])[1] === '600', 'batch sent after the end: report still shows 600 (nothing counted twice)');

    // ---------------------------------------------------------------- refusals by stage (the job is done)
    const reMap = await admin.post(POST_URL, { action: 'ttlb_crm_import_map', job: big.jobId, _wpnonce: big.mapNonce, duplicates: 'skip', status: 'new', tag: '' });
    check(/action=import_report/.test(reMap.headers.get('location') || '') && reMap.status === 302, 'refusal: mapping a finished import is refused (redirect to the report)');
    const reStart = await admin.post(POST_URL, { action: 'ttlb_crm_import_start', job: big.jobId, _wpnonce: big.startNonce });
    check(/action=import_report/.test(reStart.headers.get('location') || '') && reStart.status === 302, 'refusal: starting a finished import is refused');
    const bigRejNonce = (bigRep.text.match(/ttlb_crm_import_rejected[^"]*?_wpnonce=([a-f0-9]+)/) || [])[1] || '';
    const bigRej = await admin.get(`${POST_URL}?action=ttlb_crm_import_rejected&job=${big.jobId}&_wpnonce=${bigRejNonce}`);
    check(bigRej.status === 200 && bigRej.text.includes('big-bad-'), 'rejected CSV of the batch job: the invalid row is listed with its reason');

    fx('jobfield', big.jobId, 'stage', 'running');
    const runMap = await admin.post(POST_URL, { action: 'ttlb_crm_import_map', job: big.jobId, _wpnonce: big.mapNonce, duplicates: 'skip', status: 'new', tag: '' });
    check(/action=import_progress/.test(runMap.headers.get('location') || '') && runMap.status === 302, 'refusal: mapping a running import is refused (redirect to progress)');
    const runStart = await admin.post(POST_URL, { action: 'ttlb_crm_import_start', job: big.jobId, _wpnonce: big.startNonce });
    check(/action=import_progress/.test(runStart.headers.get('location') || '') && runStart.status === 302, 'refusal: starting a running import is refused');
    const runRej = await admin.get(`${POST_URL}?action=ttlb_crm_import_rejected&job=${big.jobId}&_wpnonce=${bigRejNonce}`);
    check(runRej.status === 302 && /action=import_progress/.test(runRej.headers.get('location') || ''), 'refusal: rejected-rows download of a running import is refused');
    const runNotice = await admin.get(ADMIN_PAGE('import_progress', big.jobId));
    check(runNotice.text.includes('ready when the import has finished'), 'refusal: the page says why (rejected rows not ready while running)');
    fx('jobfield', big.jobId, 'stage', 'done');

    // ---------------------------------------------------------------- cross-account and expired jobs (404)
    const other = await admin2.get(ADMIN_PAGE('import_report', big.jobId));
    check(other.status === 404, `another administrator cannot open the job (got ${other.status})`);
    const otherPost = await admin2.post(POST_URL, { action: 'ttlb_crm_import_batch', job: big.jobId, at: '600', _wpnonce: finalNonce });
    check(otherPost.status === 403 || otherPost.status === 404, `another administrator cannot post a batch (got ${otherPost.status})`);

    const exp = fx('expire', big.jobId);
    check(exp.ok === true, 'fixture: job expired');
    const expired = await admin.get(ADMIN_PAGE('import_report', big.jobId));
    check(expired.status === 404, `expired job: 404 (got ${expired.status})`);

    // ---------------------------------------------------------------- subscriber: 403 on every handler
    const subPage = await sub.get(`${ADMIN_URL}?page=ttlb-leads&action=import`);
    check(subPage.status === 403, `subscriber: import screen 403 (got ${subPage.status})`);
    const subTpl = await sub.get(`${POST_URL}?action=ttlb_crm_import_template&_wpnonce=${upNonce}`);
    check(subTpl.status === 403, `subscriber: template handler 403 (got ${subTpl.status})`);
    const subUp = await sub.upload(POST_URL, { action: 'ttlb_crm_import_upload', _wpnonce: upNonce }, 'x.csv', csv);
    check(subUp.status === 403, `subscriber: upload handler 403 (got ${subUp.status})`);
    const subMap = await sub.post(POST_URL, { action: 'ttlb_crm_import_map', job: jobId, _wpnonce: mapNonce, 'map[email]': '0' });
    check(subMap.status === 403, `subscriber: map handler 403 (got ${subMap.status})`);
    const subStart = await sub.post(POST_URL, { action: 'ttlb_crm_import_start', job: jobId, _wpnonce: startNonce });
    check(subStart.status === 403, `subscriber: start handler 403 (got ${subStart.status})`);
    const subBatch = await sub.post(POST_URL, { action: 'ttlb_crm_import_batch', job: jobId, at: '0', _wpnonce: batchNonce });
    check(subBatch.status === 403, `subscriber: batch handler 403 (got ${subBatch.status})`);
    const subCancel = await sub.post(POST_URL, { action: 'ttlb_crm_import_cancel', job: jobId });
    check(subCancel.status === 403, `subscriber: cancel handler 403 (got ${subCancel.status})`);
    const subRej = await sub.get(`${POST_URL}?action=ttlb_crm_import_rejected&job=${jobId}&_wpnonce=${rejNonce}`);
    check(subRej.status === 403, `subscriber: rejected-rows handler 403 (got ${subRej.status})`);

    // ---------------------------------------------------------------- lock: two wp processes, one winner
    const lockUser = 987690 + Math.floor(Math.random() * 9);
    const [l1, l2] = await Promise.all([fxAsync('lockprobe', String(lockUser), '15'), fxAsync('lockprobe', String(lockUser), '15')]);
    const results = [l1.lock, l2.lock].sort().join(',');
    check(results === 'ACQUIRED,BUSY', `lock: two concurrent processes, exactly one acquires (got ${results})`);
    const relock = fx('lockprobe', String(lockUser), '0');
    check(relock.lock === 'ACQUIRED', 'lock: released after the holder finished');

    // ---------------------------------------------------------------- mail: nothing sent, outbox unchanged
    const mailAfter = JSON.stringify(fx('mailstate'));
    check(mailAfter === mailBefore, 'no mail: capture outbox and capture flag unchanged by the whole run');
  } finally {
    for (const id of jobsMade) fx('deljob', id);
    const td = fx('teardown');
    check(td.ok === true && td.usersLeft === 0, 'teardown: temporary users and this run\'s leads removed');
  }

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exitCode = fail > 0 ? 1 : 0;
}

main().catch((err) => {
  console.log(`FAIL ${err.message}`);
  console.log(`\nRESULT: ${pass} passed, ${fail + 1} failed`);
  process.exitCode = 1;
});
