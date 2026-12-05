import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError, describeConfig, loadConfig, parseConfig, parseWorkingHours } from '../src/config.mjs';

test('defaults boot without any variables and report integrations as not configured', () => {
  const config = parseConfig({});
  assert.equal(config.port, 9300);
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.google.configured, false);
  assert.equal(config.email.configured, false);
  assert.equal(config.slack.configured, false);
  assert.deepEqual(config.google.busyCalendarIds, ['primary']);
  assert.equal(config.availability.meetingMinutes, 20);
  assert.equal(config.availability.workingHours.mon[0].startMin, 540);
  assert.equal(config.availability.workingHours.sat.length, 0);
  assert.deepEqual(config.allowedOrigins, ['https://trustedtechleader.com']);
});

test('OWNER_TIMEZONE defaults to America/New_York (WORKING_HOURS are US Eastern unless set)', () => {
  assert.equal(parseConfig({}).owner.timezone, 'America/New_York');
  assert.equal(parseConfig({ OWNER_TIMEZONE: '' }).owner.timezone, 'America/New_York');
  assert.equal(parseConfig({ OWNER_TIMEZONE: '  ' }).owner.timezone, 'America/New_York');
  assert.equal(parseConfig({ OWNER_TIMEZONE: 'Asia/Karachi' }).owner.timezone, 'Asia/Karachi');
});

test('google is configured only when all three OAuth values are present', () => {
  const partial = parseConfig({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' });
  assert.equal(partial.google.configured, false);
  const full = parseConfig({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', GOOGLE_REFRESH_TOKEN: 'c' });
  assert.equal(full.google.configured, true);
});

test('describeConfig never includes secrets', () => {
  const config = parseConfig({
    GOOGLE_CLIENT_ID: 'client-id-secret',
    GOOGLE_CLIENT_SECRET: 'client-secret-secret',
    GOOGLE_REFRESH_TOKEN: 'refresh-secret',
    RESEND_API_KEY: 're_secret',
    SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/SECRET',
    OWNER_EMAIL: 'owner@example.com',
  });
  const text = JSON.stringify(describeConfig(config));
  for (const secret of ['client-secret-secret', 'refresh-secret', 're_secret', 'SECRET', 'owner@example.com']) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
});

test('busy calendars and origins are split, trimmed and de-duplicated', () => {
  const config = parseConfig({
    BUSY_CALENDAR_IDS: ' primary , work@example.com,primary ',
    ALLOWED_ORIGINS: 'https://a.example/, https://b.example ,https://a.example',
  });
  assert.deepEqual(config.google.busyCalendarIds, ['primary', 'work@example.com']);
  assert.deepEqual(config.allowedOrigins, ['https://a.example', 'https://b.example']);
});

test('invalid values throw ConfigError with the variable name', () => {
  assert.throws(() => parseConfig({ OWNER_TIMEZONE: 'Mars/Base' }), (err) => err instanceof ConfigError && /OWNER_TIMEZONE/.test(err.message));
  assert.throws(() => parseConfig({ PORT: 'abc' }), /PORT must be an integer/);
  assert.throws(() => parseConfig({ MEETING_MINUTES: '0' }), /MEETING_MINUTES/);
  assert.throws(() => parseConfig({ OWNER_EMAIL: 'nope' }), /OWNER_EMAIL/);
  assert.throws(() => parseConfig({ PUBLIC_SITE_URL: 'ftp://x' }), /PUBLIC_SITE_URL/);
  assert.throws(() => parseConfig({ SLACK_WEBHOOK_URL: 'http://insecure.example' }), /https/);
});

test('WORKING_HOURS parsing: valid, unknown day, bad window, inverted window, bad JSON', () => {
  const hours = parseWorkingHours('{"mon":["09:00-12:00","13:00-17:30"],"sun":[]}');
  assert.deepEqual(hours.mon, [
    { startMin: 540, endMin: 720 },
    { startMin: 780, endMin: 1050 },
  ]);
  assert.deepEqual(hours.tue, []);
  assert.throws(() => parseWorkingHours('{"funday":["09:00-17:00"]}'), /unknown day/);
  assert.throws(() => parseWorkingHours('{"mon":["9-5"]}'), /must look like/);
  assert.throws(() => parseWorkingHours('{"mon":["17:00-09:00"]}'), /must end after/);
  assert.throws(() => parseWorkingHours('{"mon":"09:00-17:00"}'), /array/);
  assert.throws(() => parseWorkingHours('[1,2]'), /JSON object/);
  assert.throws(() => parseWorkingHours('{mon:'), /valid JSON/);
});

test('EMAIL_TRANSPORT=zoho needs all three Zoho credentials', () => {
  assert.throws(() => parseConfig({ EMAIL_TRANSPORT: 'zoho', EMAIL_FROM: 'a@b.com' }), (err) => err instanceof ConfigError && /ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET and ZOHO_REFRESH_TOKEN/.test(err.message));
  assert.throws(() => parseConfig({ EMAIL_TRANSPORT: 'zoho', ZOHO_CLIENT_ID: 'a', ZOHO_CLIENT_SECRET: 'b' }), /ZOHO_REFRESH_TOKEN/);
});

test('unknown EMAIL_TRANSPORT names all three transports', () => {
  assert.throws(() => parseConfig({ EMAIL_TRANSPORT: 'pigeon' }), /"resend", "sendmail" or "zoho"/);
});

test('zoho transport: configured with credentials and EMAIL_FROM, with default datacenter URLs', () => {
  const config = parseConfig({
    EMAIL_TRANSPORT: 'zoho',
    EMAIL_FROM: 'booking@trustedtechleader.com',
    ZOHO_CLIENT_ID: 'cid',
    ZOHO_CLIENT_SECRET: 'csec',
    ZOHO_REFRESH_TOKEN: 'rtok',
  });
  assert.equal(config.email.transport, 'zoho');
  assert.equal(config.email.configured, true);
  assert.equal(config.zoho.configured, true);
  assert.equal(config.zoho.accountsUrl, 'https://accounts.zoho.com');
  assert.equal(config.zoho.mailApiUrl, 'https://mail.zoho.com');
  assert.equal(config.zoho.mailAccountId, '');
});

test('zoho transport: no EMAIL_FROM means email is not configured', () => {
  const config = parseConfig({ EMAIL_TRANSPORT: 'zoho', ZOHO_CLIENT_ID: 'a', ZOHO_CLIENT_SECRET: 'b', ZOHO_REFRESH_TOKEN: 'c' });
  assert.equal(config.email.configured, false);
  assert.equal(config.zoho.configured, true);
});

test('zoho credentials alone do not switch the default transport', () => {
  const config = parseConfig({ ZOHO_CLIENT_ID: 'a', ZOHO_CLIENT_SECRET: 'b', ZOHO_REFRESH_TOKEN: 'c', EMAIL_FROM: 'x@y.com' });
  assert.equal(config.email.transport, 'resend');
  assert.equal(config.email.configured, false);
});

test('zoho URLs must be https; trailing slashes are dropped; account id must be numeric', () => {
  assert.throws(() => parseConfig({ ZOHO_ACCOUNTS_URL: 'http://accounts.zoho.com' }), /ZOHO_ACCOUNTS_URL must be an https URL/);
  assert.throws(() => parseConfig({ ZOHO_MAIL_API_URL: 'not a url' }), /ZOHO_MAIL_API_URL must be an absolute https URL/);
  assert.equal(parseConfig({ ZOHO_MAIL_API_URL: 'https://mail.zoho.eu/' }).zoho.mailApiUrl, 'https://mail.zoho.eu');
  assert.throws(() => parseConfig({ ZOHO_MAIL_ACCOUNT_ID: 'abc' }), /ZOHO_MAIL_ACCOUNT_ID must be numeric/);
  assert.equal(parseConfig({ ZOHO_MAIL_ACCOUNT_ID: '123456789' }).zoho.mailAccountId, '123456789');
});

test('describeConfig never includes Zoho secrets', () => {
  const config = parseConfig({
    EMAIL_TRANSPORT: 'zoho',
    EMAIL_FROM: 'booking@trustedtechleader.com',
    ZOHO_CLIENT_ID: 'zoho-client-id-x',
    ZOHO_CLIENT_SECRET: 'zoho-client-secret-x',
    ZOHO_REFRESH_TOKEN: 'zoho-refresh-token-x',
  });
  const text = JSON.stringify(describeConfig(config));
  for (const secret of ['zoho-client-id-x', 'zoho-client-secret-x', 'zoho-refresh-token-x']) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
  assert.equal(JSON.parse(text).zoho, true);
});

// --- CRM settings ---

const CRM_HASH = 'scrypt$16384$8$1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2g';
const CRM_SECRET = 'a'.repeat(48);

test('CRM is off by default and describeConfig reports it as a boolean', () => {
  const config = parseConfig({});
  assert.equal(config.crm.enabled, false);
  assert.equal(config.crm.passwordHash, null);
  assert.equal(config.crm.sessionSecret, null);
  assert.equal(config.crm.cookieSecure, true);
  assert.equal(describeConfig(config).crm, false);
});

test('CRM is enabled only when hash and secret are both set; cookieSecure defaults to true', () => {
  const config = parseConfig({ CRM_PASSWORD_HASH: CRM_HASH, CRM_SESSION_SECRET: CRM_SECRET });
  assert.equal(config.crm.enabled, true);
  assert.equal(config.crm.passwordHash, CRM_HASH);
  assert.equal(config.crm.sessionSecret, CRM_SECRET);
  assert.equal(config.crm.cookieSecure, true);
  assert.equal(describeConfig(config).crm, true);
});

test('CRM_COOKIE_SECURE is a strict boolean', () => {
  const off = parseConfig({ CRM_PASSWORD_HASH: CRM_HASH, CRM_SESSION_SECRET: CRM_SECRET, CRM_COOKIE_SECURE: 'false' });
  assert.equal(off.crm.cookieSecure, false);
  assert.throws(() => parseConfig({ CRM_COOKIE_SECURE: 'no' }), /CRM_COOKIE_SECURE must be "true" or "false"/);
});

test('CRM hash and secret must be set together', () => {
  assert.throws(() => parseConfig({ CRM_PASSWORD_HASH: CRM_HASH }), (err) => err instanceof ConfigError && /CRM_SESSION_SECRET/.test(err.message));
  assert.throws(() => parseConfig({ CRM_SESSION_SECRET: CRM_SECRET }), (err) => err instanceof ConfigError && /CRM_PASSWORD_HASH/.test(err.message));
});

test('CRM hash must be a scrypt hash and the session secret at least 32 characters', () => {
  assert.throws(() => parseConfig({ CRM_PASSWORD_HASH: 'plain-password', CRM_SESSION_SECRET: CRM_SECRET }), /must start with scrypt\$/);
  assert.throws(() => parseConfig({ CRM_PASSWORD_HASH: CRM_HASH, CRM_SESSION_SECRET: 'short' }), /at least 32 characters/);
});

test('describeConfig never includes the CRM hash or secret', () => {
  const text = JSON.stringify(describeConfig(parseConfig({ CRM_PASSWORD_HASH: CRM_HASH, CRM_SESSION_SECRET: CRM_SECRET })));
  assert.ok(!text.includes(CRM_HASH));
  assert.ok(!text.includes(CRM_SECRET));
});

test('loadConfig reads a .env file: $ in the CRM hash is kept literally, and ENV_FILE can point elsewhere', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ttl-config-env-'));
  const file = join(dir, 'test.env');
  await writeFile(file, `CRM_PASSWORD_HASH=${CRM_HASH}\nCRM_SESSION_SECRET=${CRM_SECRET}\n`);
  const saved = { hash: process.env.CRM_PASSWORD_HASH, secret: process.env.CRM_SESSION_SECRET, envFile: process.env.ENV_FILE };
  delete process.env.CRM_PASSWORD_HASH;
  delete process.env.CRM_SESSION_SECRET;
  try {
    const config = loadConfig({ envFile: file });
    assert.equal(config.envFileLoaded, true);
    assert.equal(config.crm.passwordHash, CRM_HASH);
    // ENV_FILE overrides the default file; a missing file means nothing is loaded.
    process.env.ENV_FILE = join(dir, 'missing.env');
    assert.equal(loadConfig().envFileLoaded, false);
  } finally {
    for (const [name, value] of [['CRM_PASSWORD_HASH', saved.hash], ['CRM_SESSION_SECRET', saved.secret], ['ENV_FILE', saved.envFile]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
