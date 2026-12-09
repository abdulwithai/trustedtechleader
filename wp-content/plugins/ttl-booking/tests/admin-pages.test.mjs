#!/usr/bin/env node
/**
 * Authenticated admin test for the Leads screens (wp-admin), over HTTP on the local stack.
 *
 *  - A temporary administrator and a temporary subscriber are created with random passwords (tests/support/
 *    admin-test-fixture.php) and deleted at the end. Passwords are never printed.
 *  - Logs in through wp-login.php with curl-like cookie handling (fetch, redirects manual).
 *  - Every Leads screen returns 200 with no PHP Notice, Warning, Deprecated, Fatal or Parse text.
 *  - The subscriber gets 403 on the screens and on the admin-post handlers.
 *  - admin-post without a nonce is refused (403).
 *  - One full create, edit and note round trip for a lead, each with the nonce read from the page, and a CSV export
 *    checked on the downloaded file.
 *
 * Run from the repository root:  node wordpress/wp-content/plugins/ttl-booking/tests/admin-pages.test.mjs
 * Env: TTLB_SITE (default http://localhost:9200). Exit code 0 when all pass.
 */

import { spawnSync } from 'node:child_process';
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

let pass = 0;
let fail = 0;
/** @param {boolean} ok @param {string} label */
function check(ok, label) {
  if (ok) { pass += 1; console.log(`PASS ${label}`); } else { fail += 1; console.log(`FAIL ${label}`); }
}

/** @param {...string} args */
function fixture(...args) {
  const r = spawnSync('bash', ['wordpress/bin/wp.sh', 'eval-file', FIXTURE, ...args], {
    cwd: repo, env: { ...process.env, MSYS_NO_PATHCONV: '1' }, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith('FIXTURE '));
  if (r.status !== 0 || !line) throw new Error(`fixture ${args[0]} failed (exit ${r.status})`);
  return JSON.parse(line.slice('FIXTURE '.length));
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
    return { status: res.status, headers: res.headers, text: await res.text() };
  }
  async post(url, fields) {
    const res = await fetch(url, {
      method: 'POST', redirect: 'manual',
      headers: { cookie: this.cookieHeader(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });
    this.absorb(res);
    return { status: res.status, headers: res.headers, text: await res.text() };
  }
}

/** Returns true when the page text shows PHP output from a notice, warning, deprecation, fatal or parse error. */
const phpProblem = (html) => /<b>(Notice|Warning|Deprecated|Fatal error|Parse error)<\/b>:|(Fatal error|Parse error|PHP Notice|PHP Warning|PHP Deprecated):/i.test(html)
  || /There has been a critical error/i.test(html);

/** The <form> block that contains the given hidden value (and optionally a form_id value). */
function formBlock(html, actionValue, formId) {
  const forms = html.match(/<form[\s\S]*?<\/form>/g) || [];
  return forms.find((f) => f.includes(`name="action" value="${actionValue}"`) && (formId === undefined || f.includes(`name="form_id" value="${formId}"`) || f.includes(`name="lead_id" value="${formId}"`)));
}

/** The _wpnonce from the form with that action (and id), or null. */
function nonceFor(html, actionValue, id) {
  const block = formBlock(html, actionValue, id);
  const m = block && block.match(/name="_wpnonce" value="([^"]+)"/);
  return m ? m[1] : null;
}

/** Export link (decoded) from a page, or null. */
function exportLink(html, actionName) {
  const m = html.match(new RegExp(`href="([^"]*action=${actionName}[^"]*)"`));
  return m ? m[1].replace(/&amp;|&#038;/g, '&') : null;
}

async function run() {
  const users = fixture('users', TOKEN);
  if (users.error) throw new Error('fixture users: ' + users.error);
  const admin = new Session();
  const sub = new Session();
  const email = (tag) => `${tag}-${TOKEN}@example.invalid`;
  try {
    console.log('-- login');
    const login = async (s, user, pass) => {
      const res = await fetch(`${SITE}/wp-login.php`, {
        method: 'POST', redirect: 'manual',
        headers: { cookie: 'wordpress_test_cookie=WP Cookie check', 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ log: user, pwd: pass, 'wp-submit': 'Log In', redirect_to: `${SITE}/wp-admin/`, testcookie: '1' }).toString(),
      });
      s.absorb(res);
      return res.status;
    };
    const loginStatusAdmin = await login(admin, users.adminLogin, users.adminPass);
    check(loginStatusAdmin === 302 && [...admin.jar.keys()].some((k) => k.startsWith('wordpress_logged_in_')), 'administrator logs in through wp-login.php');
    const loginStatusSub = await login(sub, users.subLogin, users.subPass);
    check(loginStatusSub === 302 && [...sub.jar.keys()].some((k) => k.startsWith('wordpress_logged_in_')), 'subscriber logs in through wp-login.php');

    console.log('-- pages (administrator)');
    const pages = [
      ['Leads list', '?page=ttlb-leads'],
      ['Leads list with filters', '?page=ttlb-leads&q=x&status=new&tag=vip&sort=name'],
      ['Leads new', '?page=ttlb-leads&action=new'],
    ];
    for (const [label, q] of pages) {
      const r = await admin.get(ADMIN_URL + q);
      check(r.status === 200 && !phpProblem(r.text), `${label}: 200, no PHP notice`);
    }

    console.log('-- lead round trip');
    const leadNew = await admin.get(`${ADMIN_URL}?page=ttlb-leads&action=new`);
    const createNonce = nonceFor(leadNew.text, 'ttlb_crm_save');
    check(!!createNonce, 'the new-lead form has a nonce');
    const created = await admin.post(POST_URL, {
      action: 'ttlb_crm_save', _wpnonce: createNonce, _wp_http_referer: '/wp-admin/admin.php?page=ttlb-leads&action=new',
      lead_id: '', name: 'Round Trip', email: email('rt-lead'), phone: '', company: 'Start Co', website: '', status: 'new', tags: 'vip', value: '', nextFollowUp: '',
    });
    const leadId = (created.headers.get('location') || '').match(/[?&]id=([0-9a-z-]+)/)?.[1] || null;
    check(created.status === 302 && !!leadId, 'creating a lead redirects to its detail page');
    const detail = await admin.get(`${ADMIN_URL}?page=ttlb-leads&action=view&id=${leadId}`);
    check(detail.status === 200 && !phpProblem(detail.text) && detail.text.includes('Start Co'), 'the lead detail page shows the new lead, no PHP notice');

    const editPage = await admin.get(`${ADMIN_URL}?page=ttlb-leads&action=edit&id=${leadId}`);
    const saveNonce = nonceFor(editPage.text, 'ttlb_crm_save', leadId);
    const edited = await admin.post(POST_URL, {
      action: 'ttlb_crm_save', _wpnonce: saveNonce, _wp_http_referer: '/wp-admin/', lead_id: leadId,
      name: 'Round Trip', email: email('rt-lead'), phone: '', company: 'Round Trip Co', website: '', status: 'contacted', tags: 'vip', value: '250', nextFollowUp: '',
    });
    check(edited.status === 302, 'editing a lead saves and redirects');
    const afterEdit = await admin.get(`${ADMIN_URL}?page=ttlb-leads&action=view&id=${leadId}`);
    check(afterEdit.text.includes('Round Trip Co') && /Lead saved|status/i.test(afterEdit.text) && afterEdit.text.includes('contacted'), 'the edit is visible on the detail page (company, status)');

    const noteNonce = nonceFor(afterEdit.text, 'ttlb_crm_note', leadId);
    const noted = await admin.post(POST_URL, { action: 'ttlb_crm_note', _wpnonce: noteNonce, _wp_http_referer: '/', lead_id: leadId, text: 'Called, wants a demo.' });
    check(noted.status === 302, 'adding a note redirects');
    const afterNote = await admin.get(`${ADMIN_URL}?page=ttlb-leads&action=view&id=${leadId}`);
    check(afterNote.text.includes('Called, wants a demo.'), 'the note appears in the timeline');

    const listed = await admin.get(`${ADMIN_URL}?page=ttlb-leads&q=${encodeURIComponent(email('rt-lead'))}`);
    check(listed.status === 200 && listed.text.includes('Round Trip'), 'the lead is found by search');
    const leadExport = exportLink(listed.text, 'ttlb_crm_export');
    check(!!leadExport, 'the Leads screen links the CSV export with a nonce');

    console.log('-- leads CSV');
    const lcsvNeedle = await admin.get(`${ADMIN_URL}?page=ttlb-leads`);
    const leadsCsvLink = exportLink(lcsvNeedle.text, 'ttlb_crm_export');
    const lcsv = leadsCsvLink ? await admin.get(leadsCsvLink.startsWith('http') ? leadsCsvLink : SITE + leadsCsvLink) : null;
    check(lcsv && lcsv.status === 200 && /text\/csv/.test(lcsv.headers.get('content-type') || '') && lcsv.text.startsWith('id,name,email'), 'the leads CSV downloads with the Node header');

    console.log('-- nonce and capability');
    const noNonce = await admin.post(POST_URL, { action: 'ttlb_crm_save', lead_id: '', name: 'No Nonce', email: email('nonce'), status: 'new' });
    check(noNonce.status === 403, `admin-post without a nonce is refused (${noNonce.status})`);
    const noNonceExport = await admin.get(`${POST_URL}?action=ttlb_crm_export`);
    check(noNonceExport.status === 403, `CSV export without a nonce is refused (${noNonceExport.status})`);
    const subLeads = await sub.get(`${ADMIN_URL}?page=ttlb-leads`);
    check(subLeads.status === 403, `subscriber is refused the Leads screen (${subLeads.status})`);
    const subSave = await sub.post(POST_URL, { action: 'ttlb_crm_save', lead_id: '', name: 'Sub-' + TOKEN, email: email('sub'), status: 'new' });
    check(subSave.status === 403, `subscriber cannot save a lead (${subSave.status})`);
    const subExport = await sub.get(`${POST_URL}?action=ttlb_crm_export`);
    check(subExport.status === 403, `subscriber cannot export leads (${subExport.status})`);
    // The search box echoes the query, so look for the name in a table cell (>Name<), not for the email.
    check((await admin.get(`${ADMIN_URL}?page=ttlb-leads&q=${encodeURIComponent('Sub-' + TOKEN)}`)).text.includes(`>Sub-${TOKEN}<`) === false, 'the subscriber save created no lead');
  } finally {
    const done = fixture('teardown', TOKEN);
    console.log(`teardown: users left ${done.usersLeft}`);
  }
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exitCode = fail > 0 ? 1 : 0;
}

run().catch((err) => {
  console.error('ERROR', err.message);
  try { fixture('teardown', TOKEN); } catch { /* best effort */ }
  process.exitCode = 2;
});
