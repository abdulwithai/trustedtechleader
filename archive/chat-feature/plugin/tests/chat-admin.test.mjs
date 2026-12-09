#!/usr/bin/env node
/**
 * Chat admin screens against the local WordPress site (http://localhost:9200). Plain Node 20+, no dependencies.
 *
 * What it does (uses temporary users, removed in a finally block):
 *  1. Creates a temporary administrator and a temporary subscriber with wp-cli.
 *  2. Logs in as the administrator (wp-login.php) and keeps the login cookies in a jar that lives only in memory.
 *  3. GETs the Chat screens (inbox, bot, ai, conversation with an unknown id) as administrator: 200, and no PHP notice,
 *     warning, deprecation, fatal or parse error in the body. Then checks the PHP container log for notices or warnings
 *     that name a chat file, written during the run.
 *  4. GETs the same screen as the subscriber: a redirect or a 403, never the settings form.
 *  5. POSTs the bot save action to admin-post.php without a nonce: refused with 403, settings unchanged.
 *  6. Saves the bot form with a valid nonce (greeting changed to a random text), reads the option back, then restores
 *     the original greeting with wp-cli.
 *  7. The AI screen shows no Gemini-style key (AIza...) and shows the last-four label only. The AI test button is not
 *     pressed, so no call reaches Gemini.
 *  8. Deletes both temporary users and checks they are gone.
 *
 * Passwords, cookies and nonces are never printed. Exit 0 only when every check passes.
 * Usage (from anywhere): node wordpress/wp-content/plugins/ttl-booking/tests/chat-admin.test.mjs
 * Requires the local stack (docker compose up) and wordpress/bin/wp.sh.
 */

import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, '../../../../../');
const SITE = 'http://localhost:9200';
const ADMIN_PAGE = `${SITE}/wp-admin/admin.php`;
const ADMIN_POST = `${SITE}/wp-admin/admin-post.php`;
const LOGIN = `${SITE}/wp-login.php`;
const OPTION = 'ttlb_chat_settings';
const FORBIDDEN_IN_BODY = ['Notice:', 'Warning:', 'Deprecated:', 'Fatal error', 'Parse error'];

let pass = 0;
let fail = 0;
const failures = [];

/** Records one check. Prints PASS or FAIL with a short detail on failure. */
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

/** Runs one wp-cli command through the repo wrapper. Resolves with stdout. */
function wp(...args) {
  return new Promise((resolve, reject) => {
    execFile(
      'bash',
      ['wordpress/bin/wp.sh', ...args],
      { cwd: REPO_ROOT, env: { ...process.env, MSYS_NO_PATHCONV: '1' }, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`wp ${args[0]} ${args[1] ?? ''} failed: ${(stderr || err.message).trim().slice(0, 200)}`));
        else resolve(stdout.trim());
      },
    );
  });
}

/** Last line of wp output that matches the pattern (wp-cli may print docker status lines before the answer). */
function lastLine(out, pattern) {
  const lines = out.split(/\r?\n/).filter((line) => pattern.test(line.trim()));
  return lines.length ? lines[lines.length - 1].trim() : '';
}

/** Runs a docker compose command in the repo root. Resolves with stdout. */
function compose(...args) {
  return new Promise((resolve, reject) => {
    execFile(
      'docker',
      ['compose', '-f', 'wordpress/docker-compose.yml', ...args],
      { cwd: REPO_ROOT, env: { ...process.env, MSYS_NO_PATHCONV: '1' }, timeout: 120_000, maxBuffer: 32 * 1024 * 1024 },
      (err, stdout) => {
        if (err) reject(new Error(`docker compose ${args[0]} failed`));
        else resolve(stdout);
      },
    );
  });
}

/** Cookie jar kept in memory. Values are never printed. */
class Jar {
  constructor() {
    this.cookies = new Map();
  }

  absorb(res) {
    for (const raw of res.headers.getSetCookie()) {
      const pair = raw.split(';')[0];
      const at = pair.indexOf('=');
      if (at < 1) continue;
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      if (value === '' || value === 'deleted') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  hasLogin() {
    return [...this.cookies.keys()].some((k) => k.startsWith('wordpress_logged_in_'));
  }
}

/** One HTTP request. form: array of [name, value] pairs, sent as a urlencoded body. */
async function web(method, url, { jar, form, headers = {} } = {}) {
  const h = { ...headers };
  if (jar && jar.cookies.size > 0) h.cookie = jar.header();
  let body;
  if (form) {
    body = new URLSearchParams(form).toString();
    h['content-type'] = 'application/x-www-form-urlencoded';
  }
  const res = await fetch(url, { method, headers: h, body, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
  if (jar) jar.absorb(res);
  const text = await res.text();
  return { status: res.status, location: res.headers.get('location') ?? '', text };
}

/** Logs in through wp-login.php and returns the jar. The password is only sent in the body. */
async function login(user, password) {
  const jar = new Jar();
  const res = await web('POST', LOGIN, {
    jar,
    headers: { cookie: 'wordpress_test_cookie=WP+Cookie+check' },
    form: [
      ['log', user],
      ['pwd', password],
      ['wp-submit', 'Log In'],
      ['redirect_to', `${SITE}/wp-admin/`],
      ['testcookie', '1'],
    ],
  });
  if (res.status !== 302 || !jar.hasLogin()) throw new Error(`login failed for ${user} (HTTP ${res.status})`);
  return jar;
}

/** Form body that re-sends the stored settings unchanged, with a new greeting. */
function settingsForm(settings, greeting, nonce) {
  const pairs = [['action', 'ttlb_chat_bot_save']];
  if (settings.enabled) pairs.push(['enabled', '1']);
  pairs.push(['greeting', greeting], ['offlineMessage', settings.offlineMessage], ['askEmailAfter', String(settings.askEmailAfter)]);
  if (settings.businessHours) {
    pairs.push(['hours_enabled', '1']);
    for (const d of settings.businessHours.days) pairs.push(['days[]', String(d)]);
    pairs.push(['start', settings.businessHours.start], ['end', settings.businessHours.end]);
  }
  settings.rules.forEach((rule, i) => {
    pairs.push([`rules[${i}][id]`, rule.id]);
    pairs.push([`rules[${i}][keywords]`, rule.keywords.join(', ')]);
    pairs.push([`rules[${i}][answer]`, rule.answer]);
    if (rule.active) pairs.push([`rules[${i}][active]`, '1']);
  });
  if (nonce !== null) pairs.push(['_wpnonce', nonce]);
  return pairs;
}

/** Reads the nonce of the form whose hidden action is the given value. Null when not found. */
function nonceFor(html, action) {
  const at = html.indexOf(`value="${action}"`);
  if (at < 0) return null;
  const match = html.slice(at).match(/<input[^>]*name="_wpnonce"[^>]*>/);
  if (!match) return null;
  const value = match[0].match(/value="([^"]+)"/);
  return value ? value[1] : null;
}

/**
 * Reads the bot settings as the screens see them (saved values merged with the defaults). Works whether or not the option
 * exists: an absent option is a valid state, so this never uses `wp option get`, which exits non-zero for a missing option.
 */
async function readSettings() {
  const out = await wp('eval', 'echo wp_json_encode( TTLB_Chat_Store::settings() );');
  return JSON.parse(lastLine(out, /^\{/));
}

/**
 * The raw option, as stored: { present: false } when it does not exist, else { present: true, b64 } where b64 is the
 * serialized value. Read only.
 */
async function rawOption() {
  const code =
    `$v = get_option( '${OPTION}', '__ttlb_absent__' ); ` +
    "echo '__RAW__' . json_encode( '__ttlb_absent__' === $v ? array( 'present' => false ) : array( 'present' => true, 'b64' => base64_encode( serialize( $v ) ) ) );";
  const line = lastLine(await wp('eval', code), /__RAW__/);
  return JSON.parse(line.replace('__RAW__', ''));
}

/** Puts the raw option back exactly: deleted when it was absent, else the same serialized value. */
async function restoreOption(snapshot) {
  if (!snapshot.present) {
    await wp('eval', `delete_option( '${OPTION}' );`);
    return;
  }
  await wp('eval', `update_option( '${OPTION}', unserialize( base64_decode( '${snapshot.b64}' ) ), false );`);
}

/** Errors in the PHP log lines written since the given time that name a chat file. */
async function chatLogProblems(sinceIso) {
  const out = await compose('logs', 'php', '--since', sinceIso, '--no-color');
  return out
    .split(/\r?\n/)
    .filter((line) => /PHP (Notice|Warning|Deprecated|Fatal error|Parse error)/.test(line))
    .filter((line) => /ttl-booking\/includes\/(chat|admin\/chat)/.test(line));
}

/** Creates a temporary WordPress user and returns its id. */
async function createUser(login_, role) {
  const password = randomBytes(12).toString('hex');
  const out = await wp('user', 'create', login_, `${login_}@example.test`, `--role=${role}`, `--user_pass=${password}`, '--porcelain');
  const id = lastLine(out, /^\d+$/);
  if (!id) throw new Error(`could not create ${role} user`);
  return { id, password };
}

/** Deletes a user by id, then confirms the login no longer resolves. Returns true when gone. */
async function deleteUser(id, login_) {
  await wp('user', 'delete', id, '--yes');
  try {
    await wp('user', 'get', login_, '--field=ID');
    return false;
  } catch {
    return true;
  }
}

async function main() {
  const suffix = randomBytes(4).toString('hex');
  const adminLogin = `ttlb_test_admin_${suffix}`;
  const subLogin = `ttlb_test_sub_${suffix}`;
  const created = [];
  const startIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  let originalGreeting = null;
  let greetingChanged = false;
  const originalRaw = await rawOption();

  try {
    // (1) Temporary users. Passwords are passed to wp-cli only and never printed.
    const admin = await createUser(adminLogin, 'administrator');
    created.push([admin.id, adminLogin]);
    const sub = await createUser(subLogin, 'subscriber');
    created.push([sub.id, subLogin]);
    check('(1) temporary administrator and subscriber created', Boolean(admin.id && sub.id));

    // (2) Admin login.
    const adminJar = await login(adminLogin, admin.password);
    check('(2) administrator logged in', adminJar.hasLogin());

    // (3) Admin screens.
    const conversationId = randomUUID();
    const screens = [
      ['inbox', `${ADMIN_PAGE}?page=ttlb-chat&view=inbox`],
      ['inbox search', `${ADMIN_PAGE}?page=ttlb-chat&view=inbox&status=all&q=test`],
      ['bot', `${ADMIN_PAGE}?page=ttlb-chat&view=bot`],
      ['ai', `${ADMIN_PAGE}?page=ttlb-chat&view=ai`],
      ['conversation (unknown id)', `${ADMIN_PAGE}?page=ttlb-chat&view=conversation&id=${conversationId}`],
    ];
    const pages = {};
    for (const [name, url] of screens) {
      const res = await web('GET', url, { jar: adminJar });
      pages[name] = res.text;
      check(`(3) admin ${name} screen returns 200`, res.status === 200, `got ${res.status} ${res.location}`);
      const bad = FORBIDDEN_IN_BODY.filter((s) => res.text.includes(s));
      check(`(3) admin ${name} body has no PHP notice, warning, deprecation, fatal or parse error`, bad.length === 0, bad.join(', '));
    }
    check(
      '(3) conversation screen shows the not-found notice for an unknown id',
      pages['conversation (unknown id)'].includes('That conversation was not found.'),
    );

    // (4) Subscriber: no settings content.
    const subJar = await login(subLogin, sub.password);
    const subRes = await web('GET', `${ADMIN_PAGE}?page=ttlb-chat&view=bot`, { jar: subJar });
    check(
      '(4) subscriber is redirected or refused (403), no settings form',
      (subRes.status >= 300 && subRes.status < 400) || subRes.status === 403,
      `got ${subRes.status}`,
    );
    check('(4) subscriber body has no bot settings form', !subRes.text.includes('name="greeting"'));

    // (5) Bot save without a nonce: refused, nothing changes.
    const before = await readSettings();
    const noNonce = await web('POST', ADMIN_POST, {
      jar: adminJar,
      form: [
        ['action', 'ttlb_chat_bot_save'],
        ['greeting', `Refused greeting ${suffix}`],
      ],
    });
    check('(5) save without a nonce is refused with 403', noNonce.status === 403, `got ${noNonce.status}`);
    const afterRefused = await readSettings();
    check('(5) settings unchanged after the refused save', JSON.stringify(afterRefused) === JSON.stringify(before));

    // (6) Save with a valid nonce, read back, then restore the greeting.
    originalGreeting = before.greeting;
    const botPage = await web('GET', `${ADMIN_PAGE}?page=ttlb-chat&view=bot`, { jar: adminJar });
    const nonce = nonceFor(botPage.text, 'ttlb_chat_bot_save');
    check('(6) bot form nonce found on the bot screen', nonce !== null);
    const newGreeting = `Test greeting ${suffix}`;
    if (nonce !== null) {
      const saved = await web('POST', ADMIN_POST, { jar: adminJar, form: settingsForm(before, newGreeting, nonce) });
      greetingChanged = true;
      check(
        '(6) valid save redirects back with the bot_saved notice',
        saved.status === 302 && saved.location.includes('ttlb_notice=bot_saved'),
        `got ${saved.status} ${saved.location}`,
      );
      const after = await readSettings();
      check('(6) greeting read back as the new text', after.greeting === newGreeting, 'value differs');
    }
    if (greetingChanged && originalGreeting !== null) {
      await wp('option', 'patch', 'update', OPTION, 'greeting', originalGreeting);
      greetingChanged = false;
      const restored = await readSettings();
      check('(6) original greeting restored', restored.greeting === originalGreeting);
    }

    // (7) AI screen: no key-looking text, last-four label only.
    const aiBody = pages.ai ?? '';
    check('(7) AI screen contains no Gemini-style key', !/AIza[0-9A-Za-z_-]{10,}/.test(aiBody));
    check('(7) AI screen shows the last-four label', aiBody.includes('Last 4 characters'));
  } catch (err) {
    fail += 1;
    failures.push('unexpected error');
    console.log(`FAIL  unexpected error  -- ${err.message}`);
  } finally {
    // Log check: PHP notices or warnings from chat files written during the run.
    try {
      const problems = await chatLogProblems(startIso);
      check('(3) PHP log has no notice or warning from chat files during the run', problems.length === 0, `${problems.length} line(s)`);
    } catch (err) {
      check('(3) PHP log could be read', false, err.message);
    }
    // Restore the greeting if a failure happened after the save.
    if (greetingChanged && originalGreeting !== null) {
      await wp('option', 'patch', 'update', OPTION, 'greeting', originalGreeting).catch(() => {});
    }
    // Put the settings option back exactly as it was: absent stays absent, a stored value is restored unchanged.
    try {
      await restoreOption(originalRaw);
      const now = await rawOption();
      check(
        '(9) settings option back to its original state (present or absent, same value)',
        now.present === originalRaw.present && (!now.present || now.b64 === originalRaw.b64),
      );
    } catch (err) {
      check('(9) settings option back to its original state', false, err.message);
    }
    // (8) Remove the temporary users and confirm they are gone.
    for (const [id, login_] of created) {
      try {
        const gone = await deleteUser(id, login_);
        check(`(8) temporary user ${id} deleted`, gone);
      } catch (err) {
        check(`(8) temporary user ${id} deleted`, false, err.message);
      }
    }
  }

  console.log('');
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  if (fail > 0) {
    console.log(`Failed: ${failures.join('; ')}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exitCode = 2;
});
