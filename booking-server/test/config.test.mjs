import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, describeConfig, parseConfig, parseWorkingHours } from '../src/config.mjs';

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
