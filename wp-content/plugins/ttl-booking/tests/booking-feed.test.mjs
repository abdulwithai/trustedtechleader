#!/usr/bin/env node
/**
 * Owner calendar feed over HTTP: GET /wpapi/booking/calendar.ics?k=<key>.
 *
 *   node wordpress/wp-content/plugins/ttl-booking/tests/booking-feed.test.mjs
 *
 * Checks: valid key -> 200, text/calendar, Cache-Control no-store, VCALENDAR body, the real SEQUENCE of a rescheduled
 * booking, a block's own reason shown (as docs/ttlb-booking.md says), and no visitor name or email in the body. A wrong
 * key, a missing key, and the old key after rotation all get 404. Shared options are snapshotted and restored exactly.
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
const FEED = (process.env.TTLB_FEED || 'http://localhost:9200/wpapi/booking') + '/calendar.ics';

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

function fx(op, ...args) {
  const out = execFileSync('bash', [WP_SH, 'eval-file', FIXTURE, op, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MSYS_NO_PATHCONV: '1' } }).toString();
  const lines = out.split(/\r?\n/).filter((l) => l.trim() !== '' && !/Container|orphan/.test(l));
  return lines.length ? lines[lines.length - 1] : '';
}

function weekdayIn(days) {
  const d = new Date(Date.now() + days * 86400000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function feed(key) {
  const url = key === null ? FEED : `${FEED}?k=${encodeURIComponent(key)}`;
  const res = await fetch(url, { redirect: 'manual' });
  return { status: res.status, type: res.headers.get('content-type') || '', cache: res.headers.get('cache-control') || '', text: await res.text() };
}

async function main() {
  const snapFile = `.snap-feed-${process.pid}.json`;
  const snapPath = resolve(SUPPORT, snapFile);
  writeFileSync(snapPath, fx('snapshot'));
  const visitor = `feed-row-${randomBytes(3).toString('hex')}@example.invalid`;
  const reason = `TTLBHTTP feed block ${randomBytes(2).toString('hex')}`;
  try {
    // A rescheduled booking (sequence 2) inside the feed window, and a block with a reason.
    const day = weekdayIn(5);
    const start = Date.parse(`${day}T15:00:00Z`);
    const bookingId = fx('insert_booking', String(start), visitor, '2', 'confirmed');
    fx('block_add', String(start + 3 * 3600000), String(start + 4 * 3600000), reason);

    // Rotate once so there is a known key to test with (and so the old key is a real key that rotation invalidates).
    const oldKey = fx('feed_rotate');
    check('setup: a feed key exists after rotation', oldKey.length > 20, `len=${oldKey.length}`);

    const ok = await feed(oldKey);
    check('valid key: 200', ok.status === 200, `status ${ok.status}`);
    check('valid key: content-type text/calendar', /^text\/calendar/.test(ok.type), ok.type);
    check('valid key: Cache-Control no-store', /no-store/.test(ok.cache), ok.cache);
    check('valid key: body is a VCALENDAR', ok.text.includes('BEGIN:VCALENDAR') && ok.text.includes('END:VCALENDAR'));
    const uid = `${bookingId}@`;
    const idx = ok.text.indexOf(uid);
    check('valid key: the booking has a VEVENT', idx >= 0, 'no UID for the booking');
    const eventChunk = idx >= 0 ? ok.text.slice(ok.text.lastIndexOf('BEGIN:VEVENT', idx), ok.text.indexOf('END:VEVENT', idx)) : '';
    check('valid key: rescheduled booking carries SEQUENCE:2', /\r?\nSEQUENCE:2\r?\n/.test(eventChunk) || /\nSEQUENCE:2/.test(eventChunk), eventChunk.slice(0, 200));
    check('valid key: booked call is titled "Booked call"', /SUMMARY:Booked call/.test(eventChunk));
    check('valid key: block shows its own reason', ok.text.includes(reason));
    check('valid key: no visitor email in the body', !ok.text.includes(visitor));
    check('valid key: no visitor name in the body', !ok.text.includes('HTTP Row'));

    const wrong = await feed(oldKey.slice(0, -2) + 'xx');
    check('wrong key: 404', wrong.status === 404, `status ${wrong.status}`);
    const missing = await feed(null);
    check('missing key: 404', missing.status === 404, `status ${missing.status}`);
    const empty = await feed('');
    check('empty key: 404', empty.status === 404, `status ${empty.status}`);

    const newKey = fx('feed_rotate');
    check('rotation: new key differs', newKey !== oldKey && newKey.length > 20);
    const stale = await feed(oldKey);
    check('rotation: the old key is now 404', stale.status === 404, `status ${stale.status}`);
    const fresh = await feed(newKey);
    check('rotation: the new key works (200)', fresh.status === 200, `status ${fresh.status}`);
  } finally {
    fx('cleanup');
    fx('restore', snapFile);
    try {
      unlinkSync(snapPath);
    } catch {
      // Restore already removed it.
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
