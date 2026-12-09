#!/usr/bin/env node
/**
 * Tests for the legacy chat importer (`wp ttlb import-legacy chat <dir> [--dry-run]`). Plain Node 20+, no dependencies.
 *
 * Fixtures are SYNTHETIC (tests/fixtures/chat and tests/fixtures/chat-invalid): invented visitors, example.test emails,
 * token hashes of invented strings. The real legacy directory is never used here.
 *
 * Live data is never touched. The PHP driver tests/chat-import-driver.php runs the real command in one process and:
 *  - gives the valid fixture unique synthetic conversation and message ids and emails (a copy in a temporary directory;
 *    the fixture files are not changed);
 *  - points the bot-settings write at a throwaway option (filter ttlb_chat_settings_option_name), so ttlb_chat_settings
 *    is never read or written;
 *  - deletes only the rows its own run inserted.
 * This test asserts on the driver's result, and checks that the live option hash and the total row counts of both chat
 * tables are the same before and after.
 *
 * Checks: 1 dry run, 2 real import, 3 second run (idempotent, deterministic), 4 invalid fixture refused, unknown importer
 * name refused, 5 no fixture value in any output, 6 ai-settings.json instruction, 7 cleanup and live state unchanged.
 *
 * Usage (from anywhere): node wordpress/wp-content/plugins/ttl-booking/tests/chat-import.test.mjs
 * Requires the local stack (docker compose up) and wordpress/bin/wp.sh. Exit 0 only when every check passes.
 */

import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, '../../../../../');
const DRIVER = 'wp-content/plugins/ttl-booking/tests/chat-import-driver.php';
const FIXTURE_FILE = path.join(here, 'fixtures', 'chat', 'chat.json');
const INVALID_FILE = path.join(here, 'fixtures', 'chat-invalid', 'chat.json');
const SETTINGS_OPTION = 'ttlb_chat_settings';
const AI_NOTE =
  'Gemini key: not imported (the legacy encryption key is different). Open TTL Booking > Chat > AI settings and enter the Gemini key again.';
const SETTINGS_KEPT = 'settings already saved on this site, not overwritten';
const RESULT_PREFIX = 'TTLB_IMPORT_JSON ';

let pass = 0;
let fail = 0;
const failures = [];

/** Records one check. The detail must never carry fixture values. */
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS ${name}`);
  } else {
    fail += 1;
    failures.push(name);
    console.log(`FAIL ${name}${detail ? ` -- ${detail}` : ''}`);
  }
}

/** Runs one wp-cli command through the repo wrapper. Never rejects: returns exit code and output. */
function wp(...args) {
  return new Promise((resolve) => {
    execFile(
      'bash',
      ['wordpress/bin/wp.sh', ...args],
      { cwd: REPO_ROOT, env: { ...process.env, MSYS_NO_PATHCONV: '1' }, timeout: 300_000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const code = err ? (Number.isInteger(err.code) ? err.code : 1) : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}

/** Last whitespace-separated token of a wp output (the value of a one-value query). */
function lastToken(text) {
  return text.trim().split(/\s+/).pop() ?? '';
}

/** Total row count of a chat table (both chat tables are counted whole, to prove nothing else changed). */
async function totalRows(table) {
  const r = await wp('db', 'query', `SELECT COUNT(*) FROM ${table}`, '--skip-column-names');
  const n = Number(lastToken(r.stdout));
  if (r.code !== 0 || !Number.isInteger(n)) throw new Error(`could not count rows in ${table} (exit ${r.code})`);
  return n;
}

/** Hash of the live bot-settings option, or 'absent'. Read only. */
async function liveOptionHash() {
  const r = await wp('option', 'get', SETTINGS_OPTION, '--format=json');
  if (r.code !== 0) return 'absent';
  return createHash('sha256').update(r.stdout).digest('hex');
}

/** Runs the PHP driver and returns its parsed result. */
async function runDriver(runId) {
  const r = await wp('eval-file', DRIVER, runId);
  const line = r.stdout.split(/\r?\n/).find((l) => l.startsWith(RESULT_PREFIX));
  if (r.code !== 0 || !line) throw new Error(`driver failed (exit ${r.code}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
  return JSON.parse(line.slice(RESULT_PREFIX.length));
}

async function main() {
  const fixture = JSON.parse(readFileSync(FIXTURE_FILE, 'utf8'));
  const invalid = JSON.parse(readFileSync(INVALID_FILE, 'utf8'));
  const convCount = fixture.conversations.length;
  const messageCount = fixture.conversations.reduce((n, c) => n + c.messages.length, 0);

  // Values from both fixtures. None may appear in any output.
  const leakValues = [];
  for (const c of [...fixture.conversations, ...invalid.conversations]) {
    for (const v of [c.name, c.email, c.visitorTokenHash, ...c.messages.map((m) => m.text)]) {
      if (typeof v === 'string' && v.length >= 6) leakValues.push(v);
    }
  }

  const liveBefore = await liveOptionHash();
  const convBefore = await totalRows('wp_ttlb_chat_conversations');
  const msgBefore = await totalRows('wp_ttlb_chat_messages');

  const runId = randomBytes(6).toString('hex');
  const d = await runDriver(runId);

  const outputs = [];
  const collect = (r) => outputs.push(`${r.stdout}\n${r.stderr}`);
  for (const key of ['dry', 'real', 'again', 'invalid', 'unknown']) if (d[key]) collect(d[key]);

  check('driver ran to completion', d.error === null, `error ${d.error}`);

  // 1. Dry run on the valid fixture.
  const dry = d.dry;
  check('1a dry run exits 0', dry.return_code === 0, `exit ${dry.return_code}`);
  check(
    '1b dry run prints the plan counts',
    /Dry run, nothing written\./.test(dry.stdout) &&
      new RegExp(`Conversations in file: ${convCount}\\. To insert: ${convCount}\\.`).test(dry.stdout) &&
      new RegExp(`Messages to insert: ${messageCount}\\.`).test(dry.stdout) &&
      /Settings would import: yes\./.test(dry.stdout),
  );
  check('1c dry run creates no rows (own rows)', d.own_rows_before === 0 && d.own_rows_after_dry === 0);

  // 6. ai-settings.json is in the fixture directory: instruction printed, content not opened or printed.
  check('6a ai-settings instruction printed verbatim', dry.stdout.split(/\r?\n/).some((line) => line.trim() === AI_NOTE));
  check('6b ai-settings content not printed', !dry.stdout.includes('v1.AAAA') && !dry.stdout.includes('keyCipher'));

  // 2. Real import.
  const real = d.real;
  check('2a real import exits 0', real.return_code === 0, `exit ${real.return_code}`);
  check('2b one row per fixture conversation (own rows)', d.own_rows_after_real === convCount, `own rows ${d.own_rows_after_real}, expected ${convCount}`);
  check('2c fixture messages stored (own messages)', d.own_messages_after_real === messageCount, `own messages ${d.own_messages_after_real}, expected ${messageCount}`);
  check('2d bot settings saved to the throwaway option', d.throwaway_after_real !== 'absent');
  check('2e the live option was not written by the import', d.live_option_after_import === d.live_option_before);

  // 3. Second run: idempotent, and deterministic because the throwaway option now exists.
  const again = d.again;
  check('3a second run exits 0', again.return_code === 0, `exit ${again.return_code}`);
  check('3b second run creates nothing', /Conversations created: 0\./.test(again.stdout));
  check('3c every conversation skipped as existing', new RegExp(`Skipped existing: ${convCount}\\.`).test(again.stdout));
  check('3d settings line says not overwritten', again.stdout.includes(SETTINGS_KEPT));
  check('3e own row count unchanged by second run', d.own_rows_after_again === convCount);

  // 4. Invalid fixture: refused before any write.
  const bad = d.invalid;
  check('4a invalid fixture refused (non-zero exit, validation message)', bad.return_code !== 0 && bad.stderr.includes('failed validation'), `exit ${bad.return_code}`);
  check(
    '4b violation types named with conversation index',
    bad.stderr.includes('conversation 1: visitorTokenHash must be') && bad.stderr.includes('conversation 1: message 1 from is not visitor|bot|owner'),
  );
  check('4c no rows written on refusal (invalid fixture ids)', d.invalid_rows_after === d.invalid_rows_before && d.invalid_rows_after === 0);

  // An unknown importer name is refused by the dispatcher.
  const unknown = d.unknown;
  check('4d unknown importer name refused', unknown.return_code !== 0 && unknown.stderr.includes('Usage'), `exit ${unknown.return_code}`);

  // 5. No value from the fixtures in any output.
  const all = outputs.join('\n');
  const leaked = leakValues.filter((v) => all.includes(v));
  check('5 no fixture value in any output', leaked.length === 0, `${leaked.length} value(s) found`);

  // 7. Cleanup by the driver, and the live state is unchanged.
  check('7a own conversation rows removed', d.own_rows_after_cleanup === 0, `${d.own_rows_after_cleanup} left`);
  check('7b own message rows removed', d.own_messages_after_cleanup === 0, `${d.own_messages_after_cleanup} left`);
  check('7c throwaway settings option removed', d.throwaway_after_cleanup === 'absent');
  check('7d live settings option unchanged by the driver', d.live_option_after === d.live_option_before, 'driver hash differs');
  const liveAfter = await liveOptionHash();
  const convAfter = await totalRows('wp_ttlb_chat_conversations');
  const msgAfter = await totalRows('wp_ttlb_chat_messages');
  check('7e live settings option identical before and after (wp option get)', liveAfter === liveBefore, `before ${liveBefore.slice(0, 12)}, after ${liveAfter.slice(0, 12)}`);
  check('7f total conversation rows identical before and after', convAfter === convBefore, `before ${convBefore}, after ${convAfter}`);
  check('7g total message rows identical before and after', msgAfter === msgBefore, `before ${msgBefore}, after ${msgAfter}`);

  console.log('');
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  if (fail > 0) {
    console.log(`Failed: ${failures.join('; ')}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.log(`FAIL suite error -- ${err.message}`);
  process.exitCode = 1;
});
