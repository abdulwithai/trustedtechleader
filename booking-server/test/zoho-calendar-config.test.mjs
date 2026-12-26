import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, describeConfig, parseConfig } from '../src/config.mjs';

const ZOHO = {
  ZOHO_CLIENT_ID: 'zoho-client-id-x',
  ZOHO_CLIENT_SECRET: 'zoho-client-secret-x',
  ZOHO_REFRESH_TOKEN: 'zoho-refresh-token-x',
};
const FILE_MODE = { OWNER_EMAIL: 'owner@example.com', OWNER_TIMEZONE: 'UTC' };
const GOOGLE = {
  GOOGLE_CLIENT_ID: 'g-id',
  GOOGLE_CLIENT_SECRET: 'g-secret',
  GOOGLE_REFRESH_TOKEN: 'g-refresh',
  BOOKING_CALENDAR_ID: 'owner@example.com',
};

test('Zoho Calendar is off by default', () => {
  const config = parseConfig({});
  assert.deepEqual(config.zohoCalendar, {
    enabled: false,
    blockBusy: false,
    meetingLinks: false,
    calendarUid: '',
    apiUrl: 'https://calendar.zoho.com',
  });
});

test('ZOHO_MEETING_LINKS defaults to off, is strict, and needs ZOHO_CALENDAR_SYNC=true', () => {
  assert.equal(parseConfig({ ...ZOHO, ...FILE_MODE, ZOHO_CALENDAR_SYNC: 'true' }).zohoCalendar.meetingLinks, false);
  assert.equal(parseConfig({ ...ZOHO, ...FILE_MODE, ZOHO_CALENDAR_SYNC: 'true', ZOHO_MEETING_LINKS: 'TRUE' }).zohoCalendar.meetingLinks, true);
  assert.equal(parseConfig({ ...ZOHO, ...FILE_MODE, ZOHO_CALENDAR_SYNC: 'true', ZOHO_MEETING_LINKS: 'false' }).zohoCalendar.meetingLinks, false);
  assert.throws(
    () => parseConfig({ ...ZOHO, ...FILE_MODE, ZOHO_CALENDAR_SYNC: 'true', ZOHO_MEETING_LINKS: 'yes' }),
    (err) => err instanceof ConfigError && /ZOHO_MEETING_LINKS must be "true" or "false"/.test(err.message),
  );
  assert.throws(
    () => parseConfig({ ...ZOHO, ...FILE_MODE, ZOHO_MEETING_LINKS: 'true' }),
    (err) => err instanceof ConfigError && /ZOHO_MEETING_LINKS=true needs ZOHO_CALENDAR_SYNC=true/.test(err.message),
  );
  assert.throws(
    () => parseConfig({ ...FILE_MODE, ZOHO_CALENDAR_SYNC: 'true', ZOHO_MEETING_LINKS: 'true' }),
    (err) => err instanceof ConfigError,
    'sync without Zoho credentials is still refused',
  );
});

test('ZOHO_MEETING_LINKS is ignored with a warning in Google mode, and reported by describeConfig', () => {
  const googleConfig = parseConfig({ ...ZOHO, ...GOOGLE, ZOHO_CALENDAR_SYNC: 'true', ZOHO_MEETING_LINKS: 'true' });
  assert.equal(googleConfig.zohoCalendar.meetingLinks, false);
  assert.ok(googleConfig.warnings.some((w) => /ZOHO_MEETING_LINKS is ignored in Google mode/.test(w)));

  const config = parseConfig({ ...ZOHO, ...FILE_MODE, ZOHO_CALENDAR_SYNC: 'true', ZOHO_MEETING_LINKS: 'true' });
  assert.equal(config.zohoCalendar.meetingLinks, true);
  assert.equal(describeConfig(config).zohoMeetingLinks, true);
  assert.equal(describeConfig(parseConfig({})).zohoMeetingLinks, false);
});

test('ZOHO_CALENDAR_SYNC=true in file mode with Zoho credentials is enabled, with optional uid and API URL', () => {
  const config = parseConfig({
    ...ZOHO,
    ...FILE_MODE,
    ZOHO_CALENDAR_SYNC: 'true',
    ZOHO_CALENDAR_UID: 'cal-123',
    ZOHO_CALENDAR_API_URL: 'https://calendar.zoho.eu/',
  });
  assert.equal(config.storage.mode, 'file');
  assert.equal(config.zohoCalendar.enabled, true);
  assert.equal(config.zohoCalendar.calendarUid, 'cal-123');
  assert.equal(config.zohoCalendar.apiUrl, 'https://calendar.zoho.eu');
});

test('ZOHO_CALENDAR_SYNC=true without Zoho credentials is a ConfigError', () => {
  assert.throws(() => parseConfig({ ZOHO_CALENDAR_SYNC: 'true' }), (err) => err instanceof ConfigError && /ZOHO_CALENDAR_SYNC=true needs/.test(err.message));
});

test('boolean flags only accept true or false', () => {
  assert.throws(() => parseConfig({ ...ZOHO, ZOHO_CALENDAR_SYNC: 'yes' }), (err) => err instanceof ConfigError && /must be "true" or "false"/.test(err.message));
  assert.throws(() => parseConfig({ ...ZOHO, ZOHO_CALENDAR_BLOCK_BUSY: '1' }), /ZOHO_CALENDAR_BLOCK_BUSY must be/);
  assert.equal(parseConfig({ ...ZOHO, ZOHO_CALENDAR_SYNC: 'FALSE' }).zohoCalendar.enabled, false);
});

test('ZOHO_CALENDAR_SYNC is ignored with a warning in Google mode', () => {
  const config = parseConfig({ ...ZOHO, ...GOOGLE, ZOHO_CALENDAR_SYNC: 'true', ZOHO_CALENDAR_BLOCK_BUSY: 'true', OWNER_EMAIL: 'owner@example.com' });
  assert.equal(config.storage.mode, 'google');
  assert.equal(config.zohoCalendar.enabled, false);
  assert.equal(config.zohoCalendar.blockBusy, false);
  assert.ok(config.warnings.some((w) => /ignored in Google mode/.test(w)));
});

test('ZOHO_CALENDAR_BLOCK_BUSY needs Zoho credentials and OWNER_EMAIL', () => {
  assert.throws(() => parseConfig({ ZOHO_CALENDAR_BLOCK_BUSY: 'true', OWNER_EMAIL: 'owner@example.com' }), /ZOHO_CALENDAR_BLOCK_BUSY=true needs ZOHO_CLIENT_ID/);
  assert.throws(() => parseConfig({ ...ZOHO, ZOHO_CALENDAR_BLOCK_BUSY: 'true' }), /needs OWNER_EMAIL/);
  const config = parseConfig({ ...ZOHO, ...FILE_MODE, ZOHO_CALENDAR_BLOCK_BUSY: 'true' });
  assert.equal(config.zohoCalendar.blockBusy, true);
  assert.equal(config.zohoCalendar.enabled, false);
});

test('ZOHO_CALENDAR_API_URL must be https', () => {
  assert.throws(() => parseConfig({ ZOHO_CALENDAR_API_URL: 'http://calendar.zoho.com' }), /ZOHO_CALENDAR_API_URL must be an https URL/);
});

test('describeConfig shows the Zoho Calendar flags and no secrets', () => {
  const config = parseConfig({ ...ZOHO, ...FILE_MODE, ZOHO_CALENDAR_SYNC: 'true', ZOHO_CALENDAR_UID: 'secret-looking-uid' });
  const text = JSON.stringify(describeConfig(config));
  assert.equal(JSON.parse(text).zohoCalendarSync, true);
  assert.equal(JSON.parse(text).zohoCalendarBlockBusy, false);
  for (const secret of ['zoho-client-id-x', 'zoho-client-secret-x', 'zoho-refresh-token-x']) {
    assert.equal(text.includes(secret), false);
  }
});
