#!/usr/bin/env node
/**
 * Admin HTTP checks for the booking module: nonce and capability on the four admin-post handlers (block add, block delete,
 * feed key rotate, booking cancel and move), and both admin pages rendering without PHP notices.
 *
 *   node wordpress/wp-content/plugins/ttl-booking/tests/booking-admin.test.mjs
 *
 * Needs the local stack (wordpress/bin/up.sh). Creates a temporary administrator and a temporary subscriber with random
 * passwords, logs in through wp-login.php, and deletes both at the end. Shared options (mail capture, outbox, feed key,
 * cap flag, settings) are snapshotted before and restored exactly after, so an unset option stays unset.
 * Prints one `RESULT:` line and exits 1 on any failure.
 */

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WP_SH = process.env.TTLB_WP_SH || resolve(HERE, '../../../../bin/wp.sh');
const FIXTURE = 'wp-content/plugins/ttl-booking/tests/support/booking-http-fixture.php';
const SUPPORT = resolve(HERE, 'support');
const SITE = process.env.TTLB_SITE || 'http://localhost:9200';
const TAG = 'TTLBHTTP';

const results = { pass: 0, fail: 0, failed: [] };
function check(name, ok, note = '') {
  if (ok) {
    results.pass++;
    console.log(`PASS ${name}`);
  } else {
    results.fail++;
    results.failed.push(name);
    console.log(`FAIL ${name}${note ? ' -- ' + note : ''}`);
  }
}

/** Calls the fixture through wp eval-file; returns the last line of stdout. */
function fx(op, ...args) {
  const out = execFileSync('bash', [WP_SH, 'eval-file', FIXTURE, op, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MSYS_NO_PATHCONV: '1' } }).toString();
  const lines = out.split(/\r?\n/).filter((l) => l.trim() !== '' && !/Container|orphan/.test(l));
  return lines.length ? lines[lines.length - 1] : '';
}

function hex(n = 6) {
  return randomBytes(n).toString('hex');
}

/** Day string (YYYY-MM-DD, UTC) N days from now, moved forward to a weekday. */
function weekdayIn(days) {
  const d = new Date(Date.now() + days * 86400000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Minimal cookie jar: keeps name=value pairs from Set-Cookie. */
class Session {
  constructor(label) {
    this.label = label;
    this.jar = new Map();
  }
  cookieHeader() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  absorb(res) {
    for (const raw of res.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const i = pair.indexOf('=');
      if (i > 0) this.jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }
  async request(method, path, { form } = {}) {
    const headers = { cookie: this.cookieHeader() };
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    const res = await fetch(SITE + path, { method, headers, body, redirect: 'manual' });
    this.absorb(res);
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location') || '', text };
  }
  async login(user, pass) {
    const res = await fetch(SITE + '/wp-login.php', {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: 'wordpress_test_cookie=WP%20Cookie%20check' },
      body: new URLSearchParams({ log: user, pwd: pass, 'wp-submit': 'Log In', redirect_to: SITE + '/wp-admin/', testcookie: '1' }).toString(),
    });
    this.absorb(res);
    const loggedIn = [...this.jar.keys()].some((k) => k.startsWith('wordpress_logged_in_'));
    if (res.status !== 302 || !loggedIn) throw new Error(`login failed for ${user} (status ${res.status})`);
    return this;
  }
}

/** Reads the nonce that follows a form field inside the rendered HTML (the nonce input sits after the marker). */
function nonceAfter(html, marker, occurrence = 1) {
  let i = -1;
  for (let k = 0; k < occurrence; k++) {
    i = html.indexOf(marker, i + 1);
    if (i < 0) return null;
  }
  const m = /name="_wpnonce" value="([^"]+)"/.exec(html.slice(i));
  return m ? m[1] : null;
}

/** Notice/warning text that must never appear on an admin page. */
function noticeText(html) {
  return /(Notice|Warning|Deprecated|Fatal error|Parse error):/.test(html) || /Fatal error/.test(html);
}

async function main() {
  if (fx('slack_configured') === '1') {
    throw new Error('Slack is configured on this stack; refusing to run admin cancel tests that would post to it.');
  }
  const snapFile = `.snap-admin-${process.pid}.json`;
  const snapPath = resolve(SUPPORT, snapFile);
  const snapJson = fx('snapshot');
  writeFileSync(snapPath, snapJson);

  const adminLogin = `ttlbadm${hex(4)}`;
  const subLogin = `ttlbsub${hex(4)}`;
  const pass = hex(12);
  let adminId = null;
  let subId = null;

  try {
    fx('set_capture', '1');
    adminId = fx('user_create', adminLogin, `${adminLogin}@example.invalid`, 'administrator', pass);
    subId = fx('user_create', subLogin, `${subLogin}@example.invalid`, 'subscriber', pass);
    check('setup: temporary administrator and subscriber created', /^\d+$/.test(adminId) && /^\d+$/.test(subId), `ids=${adminId},${subId}`);

    const bookingEmail = `admin-row-${hex(4)}@example.invalid`;
    const day = weekdayIn(6);
    const bookingStart = Date.parse(`${day}T15:00:00Z`);
    const bookingId = fx('insert_booking', String(bookingStart), bookingEmail, '0', 'confirmed');
    const moveId = fx('insert_booking', String(bookingStart + 2 * 3600000), `${TAG.toLowerCase()}-move-${hex(3)}@example.invalid`, '0', 'confirmed');

    const admin = await new Session('admin').login(adminLogin, pass);
    const sub = await new Session('sub').login(subLogin, pass);

    // Pages render with no notices.
    const cal = await admin.request('GET', '/wp-admin/admin.php?page=ttlb-calendar');
    check('admin: Calendar page answers 200', cal.status === 200, `status ${cal.status}`);
    check('admin: Calendar page has no PHP notice, warning, deprecation or fatal', !noticeText(cal.text));
    const bk = await admin.request('GET', '/wp-admin/admin.php?page=ttlb-bookings');
    check('admin: Bookings page answers 200', bk.status === 200, `status ${bk.status}`);
    check('admin: Bookings page has no PHP notice, warning, deprecation or fatal', !noticeText(bk.text));

    // Block add: no nonce -> rejected, no block created.
    const reasonNoNonce = `${TAG} no nonce`;
    const noNonce = await admin.request('POST', '/wp-admin/admin-post.php', {
      form: { action: 'ttlb_block_add', block_start: `${day}T09:00`, block_end: `${day}T10:00`, recurrence: 'none', reason: reasonNoNonce },
    });
    check('block add without nonce is rejected (403)', noNonce.status === 403, `status ${noNonce.status}`);
    check('block add without nonce creates nothing', fx('block_id', reasonNoNonce) === '');

    // Block add: subscriber with the administrator's valid nonce -> 403.
    const calPage = cal.text;
    const addNonce = nonceAfter(calPage, 'name="action" value="ttlb_block_add"');
    check('admin page renders a nonce for block add', typeof addNonce === 'string' && addNonce.length > 0);
    const reasonSub = `${TAG} subscriber`;
    const subAdd = await sub.request('POST', '/wp-admin/admin-post.php', {
      form: { action: 'ttlb_block_add', _wpnonce: addNonce, block_start: `${day}T11:00`, block_end: `${day}T12:00`, recurrence: 'none', reason: reasonSub },
    });
    check('subscriber with a valid-looking nonce gets 403 on block add', subAdd.status === 403, `status ${subAdd.status}`);
    check('subscriber block add creates nothing', fx('block_id', reasonSub) === '');

    // Block add: admin with nonce -> success and visible.
    const reason = `${TAG} admin block`;
    const add = await admin.request('POST', '/wp-admin/admin-post.php', {
      form: { action: 'ttlb_block_add', _wpnonce: addNonce, block_start: `${day}T09:00`, block_end: `${day}T10:00`, recurrence: 'none', reason },
    });
    check('admin with nonce: block add redirects (302)', add.status === 302, `status ${add.status}`);
    const blockId = fx('block_id', reason);
    check('admin with nonce: block is stored', blockId !== '');

    // Block delete: no nonce -> rejected, block stays. Then with the nonce -> removed.
    const calAfterAdd = await admin.request('GET', '/wp-admin/admin.php?page=ttlb-calendar');
    const delMarker = `name="block_id" value="${blockId}"`;
    const delNonce = nonceAfter(calAfterAdd.text, delMarker);
    const delNoNonce = await admin.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_block_delete', block_id: blockId } });
    check('block delete without nonce is rejected (403)', delNoNonce.status === 403, `status ${delNoNonce.status}`);
    check('block delete without nonce keeps the block', fx('block_id', reason) === blockId);
    const subDel = await sub.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_block_delete', _wpnonce: delNonce ?? '', block_id: blockId } });
    check('subscriber cannot delete a block (403)', subDel.status === 403, `status ${subDel.status}`);
    const del = await admin.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_block_delete', _wpnonce: delNonce ?? '', block_id: blockId } });
    check('admin with nonce: block delete redirects (302)', del.status === 302, `status ${del.status}`);
    check('admin with nonce: block is gone', fx('block_id', reason) === '');

    // Feed key rotate: no nonce -> 403 and key unchanged. Subscriber -> 403. Admin with nonce -> key changes.
    const keyBefore = fx('feed_key');
    const feedNonce = nonceAfter(calAfterAdd.text, 'name="action" value="ttlb_feed_rotate"');
    const rotNoNonce = await admin.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_feed_rotate' } });
    check('feed rotate without nonce is rejected (403)', rotNoNonce.status === 403, `status ${rotNoNonce.status}`);
    check('feed rotate without nonce keeps the key', fx('feed_key') === keyBefore);
    const rotSub = await sub.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_feed_rotate', _wpnonce: feedNonce ?? '' } });
    check('subscriber cannot rotate the feed key (403)', rotSub.status === 403, `status ${rotSub.status}`);
    check('subscriber rotate keeps the key', fx('feed_key') === keyBefore);
    const rot = await admin.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_feed_rotate', _wpnonce: feedNonce ?? '' } });
    check('admin with nonce: feed rotate redirects (302)', rot.status === 302, `status ${rot.status}`);
    check('admin with nonce: feed key changed', fx('feed_key') !== keyBefore && fx('feed_key') !== '');

    // Booking cancel: no nonce -> 403; subscriber with the admin nonce -> 403; admin with nonce -> cancelled + CANCEL mail.
    const bkPage = bk.text;
    const cancelMarker = `name="booking_id" value="${bookingId}"`;
    const cancelNonce = nonceAfter(bkPage, cancelMarker);
    const cancelNoNonce = await admin.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_booking_action', op: 'cancel', booking_id: bookingId, reason: 'no nonce' } });
    check('booking cancel without nonce is rejected (403)', cancelNoNonce.status === 403, `status ${cancelNoNonce.status}`);
    check('booking cancel without nonce leaves the booking confirmed', JSON.parse(fx('booking_row', bookingId)).status === 'confirmed');
    const cancelSub = await sub.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_booking_action', op: 'cancel', _wpnonce: cancelNonce ?? '', booking_id: bookingId, reason: 'subscriber' } });
    check('subscriber cannot cancel a booking (403)', cancelSub.status === 403, `status ${cancelSub.status}`);
    const cancel = await admin.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_booking_action', op: 'cancel', _wpnonce: cancelNonce ?? '', booking_id: bookingId, reason: 'Admin test cancel' } });
    check('admin with nonce: booking cancel redirects (302)', cancel.status === 302, `status ${cancel.status}`);
    const row = JSON.parse(fx('booking_row', bookingId));
    check('admin with nonce: booking is cancelled with the reason', row.status === 'cancelled' && row.cancel_reason === 'Admin test cancel', JSON.stringify(row));
    const mails = JSON.parse(fx('outbox', bookingEmail));
    // Exactly one cancellation mail goes to the visitor. The ICS CANCEL part is only attached when owner_email is set
    // (invite() needs a valid organizer), and this stack has owner_email empty, so the method is reported, not asserted.
    const cancelMails = mails.filter((m) => /has been cancelled$/.test(m.subject));
    check('admin cancel sends exactly one visitor cancellation mail', cancelMails.length === 1, JSON.stringify(mails));
    console.log(`INFO cancellation mail ICS method: ${cancelMails[0] ? cancelMails[0].method : 'n/a'} (ICS needs owner_email)`);

    // Booking move: no nonce -> 403; subscriber -> 403; admin with nonce -> start changes.
    const moveMarker = `name="booking_id" value="${moveId}"`;
    // The booking appears twice on the page: the cancel form first, the move form second. The move nonce is the second.
    const moveNonce = nonceAfter(bkPage, moveMarker, 2);
    const moveNoNonce = await admin.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_booking_action', op: 'move', booking_id: moveId, new_start: `${day}T13:00` } });
    check('booking move without nonce is rejected (403)', moveNoNonce.status === 403, `status ${moveNoNonce.status}`);
    const beforeMove = JSON.parse(fx('booking_row', moveId));
    const moveSub = await sub.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_booking_action', op: 'move', _wpnonce: moveNonce ?? '', booking_id: moveId, new_start: `${day}T13:00` } });
    check('subscriber cannot move a booking (403)', moveSub.status === 403, `status ${moveSub.status}`);
    const newDay = weekdayIn(8);
    const move = await admin.request('POST', '/wp-admin/admin-post.php', { form: { action: 'ttlb_booking_action', op: 'move', _wpnonce: moveNonce ?? '', booking_id: moveId, new_start: `${newDay}T13:00` } });
    check('admin with nonce: booking move redirects (302)', move.status === 302, `status ${move.status}`);
    const afterMove = JSON.parse(fx('booking_row', moveId));
    check('admin with nonce: booking start changed', afterMove.start_ms !== beforeMove.start_ms && afterMove.status === 'confirmed', `before=${beforeMove.start_ms} after=${afterMove.start_ms} status=${afterMove.status}`);

    // Pages again after the actions.
    const bk2 = await admin.request('GET', '/wp-admin/admin.php?page=ttlb-bookings');
    check('admin: Bookings page 200 with no notices after actions', bk2.status === 200 && !noticeText(bk2.text), `status ${bk2.status}`);
    const cal2 = await admin.request('GET', '/wp-admin/admin.php?page=ttlb-calendar');
    check('admin: Calendar page 200 with no notices after actions', cal2.status === 200 && !noticeText(cal2.text), `status ${cal2.status}`);
  } finally {
    if (adminId && /^\d+$/.test(adminId)) fx('user_delete', adminId);
    if (subId && /^\d+$/.test(subId)) fx('user_delete', subId);
    fx('cleanup');
    fx('outbox_clean');
    fx('restore', snapFile);
    try {
      unlinkSync(snapPath);
    } catch {
      // Already removed by the restore step.
    }
  }

  console.log(`RESULT: pass=${results.pass} fail=${results.fail}${results.fail ? ' failed=' + results.failed.join(' | ') : ''}`);
  process.exit(results.fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.log(`FAIL setup -- ${e.message}`);
  console.log(`RESULT: pass=${results.pass} fail=${results.fail + 1} failed=setup`);
  process.exit(1);
});
