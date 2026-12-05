#!/usr/bin/env node
/**
 * Creates the CRM login settings. Reads the password from stdin (hidden when run in a terminal, or piped),
 * then prints two lines for the environment file:
 *   CRM_PASSWORD_HASH=scrypt$...
 *   CRM_SESSION_SECRET=<48 random bytes, base64url>
 *
 * Usage: node scripts/crm-password.mjs
 *        printf '%s' 'my long passphrase' | node scripts/crm-password.mjs
 * The password itself is never printed or stored.
 */
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/crm/auth.mjs';

const MIN_LENGTH = 12;
const MAX_LENGTH = 1024;

/** Reads one line with echo turned off. Enter confirms, Ctrl+C cancels. */
function readHidden() {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stderr.write('CRM password (input hidden): ');
    let value = '';
    const finish = (error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      process.stderr.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return finish(null);
        if (ch === '\u0003') return finish(new Error('Cancelled.'));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    stdin.on('data', onData);
  });
}

/** Reads all of stdin and takes the first line. Line endings are removed; other spaces are kept. */
async function readPiped() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.split(/\r?\n/)[0] ?? '';
}

async function main() {
  const password = process.stdin.isTTY ? await readHidden() : await readPiped();
  if (password.length < MIN_LENGTH) {
    console.error(`The password must be at least ${MIN_LENGTH} characters.`);
    process.exitCode = 1;
    return;
  }
  if (password.length > MAX_LENGTH) {
    console.error(`The password must be at most ${MAX_LENGTH} characters.`);
    process.exitCode = 1;
    return;
  }
  const hash = await hashPassword(password);
  const secret = randomBytes(48).toString('base64url');
  console.log(`CRM_PASSWORD_HASH=${hash}`);
  console.log(`CRM_SESSION_SECRET=${secret}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'Could not create the CRM login settings.');
  process.exitCode = 1;
});
