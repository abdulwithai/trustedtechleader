#!/usr/bin/env node
/**
 * Slot-engine parity: the Node engine (booking-server/src/slots.mjs, imported read-only) and the PHP engine
 * (TTLB_Slots) are given the same generated inputs. Every output list must be identical, number for number.
 *
 *   node wordpress/wp-content/plugins/ttl-booking/tests/slots-parity.mjs [count]
 *
 * Cases are generated from a fixed seed, so a run is reproducible. Every mismatch is printed with its full input.
 * The PHP side runs through wordpress/bin/wp.sh (wp eval-file tests/support/slots-parity.php). The two files it exchanges
 * sit in tests/support and are removed at the end. Nothing here reads booking data.
 *
 * Exit: 0 when every case matches, 1 on any mismatch, 2 when a side could not run.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SUPPORT = resolve(HERE, 'support');
const CASES_FILE = resolve(SUPPORT, '.parity-cases.json');
const RESULTS_FILE = resolve(SUPPORT, '.parity-results.json');
const WP_SH = resolve(HERE, '../../../../bin/wp.sh');
const SLOTS_URL = pathToFileURL(resolve(HERE, '../../../../../booking-server/src/slots.mjs')).href;

const COUNT = Number(process.argv[2] || 400);
const MIN = 60000;
const DAY = 86400000;

/** Deterministic PRNG (mulberry32). */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ZONES = ['America/New_York', 'Europe/Berlin', 'Asia/Karachi', 'Australia/Sydney'];
// Ranges that straddle the 2027 transitions: NY (Mar 14, Nov 7), Berlin (Mar 28, Oct 31), Sydney (Apr 4, Oct 3).
const DST_WINDOWS = {
  'America/New_York': [Date.UTC(2027, 2, 8), Date.UTC(2027, 2, 22)],
  'Europe/Berlin': [Date.UTC(2027, 2, 22), Date.UTC(2027, 3, 5)],
  'Australia/Sydney': [Date.UTC(2027, 2, 30), Date.UTC(2027, 3, 10)],
};
const DST_WINDOWS_AUTUMN = {
  'America/New_York': [Date.UTC(2027, 9, 28), Date.UTC(2027, 10, 10)],
  'Europe/Berlin': [Date.UTC(2027, 9, 24), Date.UTC(2027, 10, 6)],
  'Australia/Sydney': [Date.UTC(2027, 8, 28), Date.UTC(2027, 9, 8)],
};

function generate(count) {
  const r = rng(20261209);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const between = (a, b) => Math.floor(a + r() * (b - a));
  const cases = [];
  for (let i = 0; i < count; i++) {
    const tz = ZONES[i % ZONES.length];
    // Start of the range: a DST window for every fourth case, otherwise a random day in 2026-12 .. 2027-11.
    let fromMs;
    if (i % 4 === 0) {
      const w = i % 8 === 0 ? DST_WINDOWS_AUTUMN[tz] : DST_WINDOWS[tz];
      fromMs = between(w[0], w[1]);
    } else {
      fromMs = between(Date.UTC(2026, 11, 1), Date.UTC(2027, 10, 30));
    }
    fromMs = Math.floor(fromMs / (15 * MIN)) * 15 * MIN; // grid-aligned so busy edges can touch candidate edges
    const days = pick([1, 2, 7, 14, 31, 31]);
    const toMs = fromMs + days * DAY;
    const nowMs = fromMs + between(-10 * DAY, 2 * DAY) + between(0, 3 * MIN);
    const av = {
      meetingMinutes: pick([20, 30, 60]),
      bufferMinutes: pick([0, 10, 30]),
      stepMinutes: pick([15, 30]),
      minNoticeHours: pick([0, 12]),
      maxDaysAhead: pick([7, 30]),
      workingHours: workingHours(r, pick),
    };
    const busy = [];
    const n = between(0, 26);
    for (let k = 0; k < n; k++) {
      const grid = r() < 0.4; // snap some intervals to the 15-minute grid so buffers and step edges touch exactly
      let start = between(fromMs - DAY, toMs + DAY);
      let len = between(5, 180) * MIN;
      if (grid) {
        start = Math.floor(start / (15 * MIN)) * 15 * MIN;
        len = Math.max(15, Math.floor(len / (15 * MIN)) * 15 * MIN);
      }
      busy.push({ start, end: start + len });
    }
    busy.sort((a, b) => a.start - b.start || a.end - b.end);
    cases.push({ id: i, tz, nowMs, fromMs, toMs, av, busy });
  }
  return cases;
}

/** A weekly pattern: plain day, split day, odd hours, or weekend open. Minutes from midnight. */
function workingHours(r, pick) {
  const keys = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const shape = pick(['plain', 'split', 'odd', 'weekend']);
  const out = {};
  for (const k of keys) out[k] = [];
  const weekday = keys.slice(0, 5);
  if (shape === 'plain') for (const k of weekday) out[k] = [{ startMin: 540, endMin: 1020 }];
  if (shape === 'split') for (const k of weekday) out[k] = [{ startMin: 540, endMin: 720 }, { startMin: 780, endMin: 1050 }];
  if (shape === 'odd') for (const k of weekday) out[k] = [{ startMin: 495, endMin: 1005 }];
  if (shape === 'weekend') {
    for (const k of ['sat', 'sun']) out[k] = [{ startMin: 600, endMin: 900 }];
    for (const k of weekday.slice(0, 2)) out[k] = [{ startMin: 480, endMin: 960 }];
  }
  return out;
}

function main() {
  let slots;
  try {
    slots = import(SLOTS_URL);
  } catch (e) {
    console.error('cannot import slots.mjs: ' + e.message);
    process.exit(2);
  }
  return slots.then((mod) => run(mod));
}

function run(mod) {
  const cases = generate(COUNT);
  const nodeOut = cases.map((c) =>
    mod.computeFreeSlots({
      availability: c.av,
      timezone: c.tz,
      nowMs: c.nowMs,
      fromMs: c.fromMs,
      toMs: c.toMs,
      busy: c.busy,
    }),
  );

  writeFileSync(CASES_FILE, JSON.stringify(cases));
  try {
    execFileSync('bash', [WP_SH, 'eval-file', 'wp-content/plugins/ttl-booking/tests/support/slots-parity.php'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, MSYS_NO_PATHCONV: '1' },
    });
  } catch (e) {
    console.error('PHP side failed: ' + (e.stderr ? e.stderr.toString() : e.message));
    cleanup();
    process.exit(2);
  }
  if (!existsSync(RESULTS_FILE)) {
    console.error('PHP side wrote no results file');
    cleanup();
    process.exit(2);
  }
  const phpOut = JSON.parse(readFileSync(RESULTS_FILE, 'utf8'));
  cleanup();

  let mismatches = 0;
  let slotsCompared = 0;
  for (const c of cases) {
    const a = nodeOut[c.id];
    const b = phpOut[c.id];
    slotsCompared += a.length;
    const same = a.length === b.length && a.every((v, i) => v === b[i]);
    if (!same) {
      mismatches++;
      const onlyNode = a.filter((v) => !b.includes(v)).slice(0, 5);
      const onlyPhp = b.filter((v) => !a.includes(v)).slice(0, 5);
      console.log(`MISMATCH case ${c.id}: node=${a.length} php=${b.length}`);
      console.log('  input: ' + JSON.stringify(c));
      console.log('  only node (first 5): ' + JSON.stringify(onlyNode));
      console.log('  only php (first 5): ' + JSON.stringify(onlyPhp));
    }
  }
  console.log(`PARITY cases=${cases.length} slots_compared=${slotsCompared} mismatches=${mismatches}`);
  console.log(`RESULT: ${mismatches === 0 ? 'pass' : 'fail'} cases=${cases.length} mismatches=${mismatches}`);
  process.exit(mismatches === 0 ? 0 : 1);
}

function cleanup() {
  for (const f of [CASES_FILE, RESULTS_FILE]) {
    try {
      unlinkSync(f);
    } catch {
      // Already gone.
    }
  }
}

main();
