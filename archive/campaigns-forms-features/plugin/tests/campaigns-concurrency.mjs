#!/usr/bin/env node
/**
 * Concurrency checks for the campaigns module. Runs real parallel `wp` processes against the same database.
 *
 *   1. Two processes schedule the same draft at the same time (one holds the broadcast row lock for 2 seconds). Exactly one
 *      succeeds; the other is refused with not_schedulable; one tick then queues each recipient exactly once.
 *   2. A cancel lands while a tick is paused between queueing and sending. Nothing is sent, the queued items and the
 *      broadcast end cancelled.
 *
 * Run from the repository root:
 *   node wordpress/wp-content/plugins/ttl-booking/tests/campaigns-concurrency.mjs
 *
 * The fixture tests/support/campaigns-concurrency-fixture.php requires empty campaign tables, saves the campaign options
 * and restores them in a finally block. The transport is a fake that reports success and sends nothing (no mail leaves).
 * Local stack only (the fixture refuses otherwise). Exit code 0 when all checks pass.
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../../..');
const FIXTURE = 'wp-content/plugins/ttl-booking/tests/support/campaigns-concurrency-fixture.php';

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
 * Runs one fixture mode in its own wp process. Resolves with the parsed last JSON line (or null).
 * @param {string} mode Fixture mode.
 * @param {string} [arg] Optional argument.
 * @returns {Promise<{code:number,json:object|null,stderr:string}>}
 */
function run(mode, arg = '') {
  return new Promise((resolve) => {
    const args = ['wordpress/bin/wp.sh', 'eval-file', FIXTURE, mode];
    if (arg) args.push(arg);
    const child = spawn('bash', args, { cwd: repo, env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      const lines = out.trim().split('\n').filter(Boolean);
      let json = null;
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        try {
          json = JSON.parse(lines[i]);
          break;
        } catch {
          // Keep looking upwards for the JSON line.
        }
      }
      resolve({ code, json, stderr: err.trim() });
    });
  });
}

/**
 * Sleeps for a number of milliseconds.
 * @param {number} ms
 */
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const snap = await run('snapshot');
if (snap.code !== 0) {
  console.log(`Refused before any change: ${snap.stderr || 'snapshot failed'}`);
  process.exit(2);
}

try {
  // Check 1: two processes schedule the same draft at once.
  const setup = await run('setup');
  const bc = setup.json?.broadcast;
  check(setup.code === 0 && typeof bc === 'string' && bc.length > 0, 'setup: draft broadcast created', setup.stderr);

  const [slow, fast] = await Promise.all([run('schedule-slow', bc), run('schedule', bc)]);
  const results = [slow.json, fast.json].filter(Boolean);
  const oks = results.filter((r) => r.ok === true).length;
  const refused = results.filter((r) => r.error === 'not_schedulable').length;
  check(oks === 1 && refused === 1, 'two parallel schedules: exactly one succeeds, the other is not_schedulable',
    JSON.stringify([slow.json, fast.json, slow.stderr, fast.stderr].filter(Boolean)));

  // The per-tick cap is small (2 at 120 per hour), so drain the first broadcast before check 2, which counts sends.
  let tick1 = null;
  for (let i = 0; i < 4; i += 1) {
    tick1 = await run('tick');
    const c = await run('count', bc);
    if ((c.json?.outbox?.queued ?? 0) === 0 && (c.json?.outbox?.sending ?? 0) === 0) break;
  }
  check(tick1.code === 0 && tick1.json && tick1.json.locked === false, 'tick after schedule runs', tick1.stderr);

  const c1 = await run('count', bc);
  const ob1 = c1.json?.outbox ?? {};
  const total1 = Object.values(ob1).reduce((a, b) => a + b, 0);
  check(total1 === 3, 'recipients queued once (3 eligible, 3 outbox rows, no duplicates)', JSON.stringify(c1.json));
  check(c1.json?.broadcast_status === 'sending' || c1.json?.broadcast_status === 'done', 'broadcast is sending or done after one schedule', JSON.stringify(c1.json));

  // Check 2: a cancel lands while the tick is paused between queueing and sending.
  const setup2 = await run('setup');
  const bc2 = setup2.json?.broadcast;
  const sched2 = await run('schedule', bc2);
  check(sched2.json?.ok === true, 'second broadcast scheduled', JSON.stringify(sched2.json));

  // The tick holds between its broadcast step (items queued) and its send step while ttlb_conc_hold is set. The harness
  // waits until the tick reports paused, cancels, then releases the hold, so the cancel always lands inside the window.
  await run('hold-on');
  const tickSlow = run('tick-slow');
  let before = null;
  for (let i = 0; i < 300; i += 1) {
    before = await run('count', bc2);
    if (before.json?.paused === 1) break;
    await sleep(200);
  }
  check(before?.json?.paused === 1 && before?.json?.outbox?.queued === 3,
    'tick is paused between queueing and sending, with 3 items queued', JSON.stringify(before?.json));

  const cancel = await run('cancel', bc2);
  check(cancel.json?.ok === true, 'cancel during the paused tick succeeds (no lock wait failure)', JSON.stringify(cancel.json) + cancel.stderr);
  await run('hold-off');

  const tick2 = await tickSlow;
  check(tick2.code === 0 && tick2.json?.sent === 0, 'paused tick sends nothing after the cancel', JSON.stringify(tick2.json) + tick2.stderr);

  const c2 = await run('count', bc2);
  const ob2 = c2.json?.outbox ?? {};
  check(c2.json?.broadcast_status === 'cancelled', 'broadcast ends cancelled', JSON.stringify(c2.json));
  check((ob2.cancelled ?? 0) === 3 && !ob2.sent && !ob2.sending && !ob2.queued,
    'all three items end cancelled, none sent', JSON.stringify(c2.json));
} finally {
  await run('hold-off'); // Never leave a paused tick behind.
  const restored = await run('restore');
  check(restored.code === 0, 'restore: campaign tables emptied and options put back', restored.stderr);
}

console.log(`\nRESULT  pass=${pass}  fail=${fail}  total=${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
