import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VISITOR_FALLBACK_TIMEZONE, formatOwnerWhen, formatVisitorWhen, friendlyZoneName, visitorZone } from '../src/timezones.mjs';

const DEC_7_10Z = Date.parse('2026-12-07T10:00:00Z');

test('the visitor fallback zone is America/New_York', () => {
  assert.equal(VISITOR_FALLBACK_TIMEZONE, 'America/New_York');
  assert.equal(visitorZone(undefined), 'America/New_York');
  assert.equal(visitorZone(''), 'America/New_York');
  assert.equal(visitorZone('Not/AZone'), 'America/New_York');
  assert.equal(visitorZone('Europe/Berlin'), 'Europe/Berlin');
});

test('US zones and aliases get friendly names', () => {
  const cases = [
    ['America/New_York', 'Eastern Time'],
    ['America/Detroit', 'Eastern Time'],
    ['America/Indiana/Indianapolis', 'Eastern Time'],
    ['America/Kentucky/Louisville', 'Eastern Time'],
    ['America/Chicago', 'Central Time'],
    ['America/Indiana/Knox', 'Central Time'],
    ['America/Denver', 'Mountain Time'],
    ['America/Phoenix', 'Arizona Time'],
    ['America/Los_Angeles', 'Pacific Time'],
    ['America/Anchorage', 'Alaska Time'],
    ['Pacific/Honolulu', 'Hawaii Time'],
  ];
  for (const [zone, name] of cases) assert.equal(friendlyZoneName(zone, DEC_7_10Z), name, zone);
});

test('other zones use the Intl generic name', () => {
  assert.equal(friendlyZoneName('Europe/Berlin', DEC_7_10Z), 'Central European Time');
});

test('visitor times show the friendly name and abbreviation, in the visitor zone only', () => {
  assert.equal(formatVisitorWhen(DEC_7_10Z, 'America/New_York'), 'Monday, December 7, 2026 at 5:00 AM Eastern Time (EST)');
  assert.equal(formatVisitorWhen(DEC_7_10Z, 'Not/AZone'), 'Monday, December 7, 2026 at 5:00 AM Eastern Time (EST)');
});

test('owner view leads with the customer time and adds the owner line only for a different zone', () => {
  const different = formatOwnerWhen(DEC_7_10Z, 'America/New_York', 'Asia/Karachi');
  assert.equal(different.customer, 'Monday, December 7, 2026 at 5:00 AM EST');
  assert.equal(different.owner, 'Monday, December 7, 2026 at 3:00 PM GMT+5 (Pakistan Standard Time)');

  const same = formatOwnerWhen(DEC_7_10Z, 'America/New_York', 'America/New_York');
  assert.equal(same.owner, null);
});

test('same UTC offset means one line: America/Detroit visitor with America/New_York owner', () => {
  const r = formatOwnerWhen(DEC_7_10Z, 'America/Detroit', 'America/New_York');
  assert.equal(r.owner, null);
  assert.equal(r.customer, 'Monday, December 7, 2026 at 5:00 AM EST');
});
