import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VISITOR_FALLBACK_TIMEZONE, formatOwnerTimes, formatVisitorWhen, friendlyZoneName, shortZoneName, visitorZone } from '../src/timezones.mjs';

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

test('owner times: the customer line comes first, with the friendly zone name', () => {
  const r = formatOwnerTimes(DEC_7_10Z, 'America/New_York', 'UTC');
  assert.deepEqual(r.customer, { label: 'Customer', text: 'Monday, December 7, 2026 at 5:00 AM EST (Eastern Time)' });
});

test('owner line is labelled with the short owner zone name and only appears when the offset differs', () => {
  const different = formatOwnerTimes(DEC_7_10Z, 'America/New_York', 'Asia/Karachi');
  assert.deepEqual(different.owner, { label: 'Pakistan (your hours)', text: 'Monday, December 7, 2026 at 3:00 PM GMT+5' });

  const eastern = formatOwnerTimes(DEC_7_10Z, 'America/Chicago', 'America/New_York');
  assert.deepEqual(eastern.owner, { label: 'Eastern (your hours)', text: 'Monday, December 7, 2026 at 5:00 AM EST' });

  const same = formatOwnerTimes(DEC_7_10Z, 'America/New_York', 'America/New_York');
  assert.equal(same.owner, null);
});

test('same UTC offset means no owner line: America/Detroit visitor with America/New_York owner', () => {
  const r = formatOwnerTimes(DEC_7_10Z, 'America/Detroit', 'America/New_York');
  assert.equal(r.owner, null);
  assert.equal(r.customer.text, 'Monday, December 7, 2026 at 5:00 AM EST (Eastern Time)');
});

test('local line appears only when its offset differs from the customer and the owner', () => {
  const r = formatOwnerTimes(DEC_7_10Z, 'America/Chicago', 'America/New_York', 'Asia/Karachi');
  assert.deepEqual(r.local, { label: 'Your local time', text: 'Monday, December 7, 2026 at 3:00 PM GMT+5' });

  // Local equal to the owner zone (New York) adds nothing.
  assert.equal(formatOwnerTimes(DEC_7_10Z, 'America/Chicago', 'America/New_York', 'America/Toronto').local, null);
  // Local equal to the customer zone adds nothing.
  assert.equal(formatOwnerTimes(DEC_7_10Z, 'America/Chicago', 'America/New_York', 'America/Chicago').local, null);
  // No local zone configured.
  assert.equal(formatOwnerTimes(DEC_7_10Z, 'America/Chicago', 'America/New_York', null).local, null);
});

test('local line is compared to the customer when the owner line is omitted', () => {
  // Owner zone has the same offset as the customer, so only the customer and local lines remain.
  const r = formatOwnerTimes(DEC_7_10Z, 'America/New_York', 'America/Detroit', 'Asia/Karachi');
  assert.equal(r.owner, null);
  assert.ok(r.local);
});

test('shortZoneName drops the Time suffix', () => {
  assert.equal(shortZoneName('America/New_York', DEC_7_10Z), 'Eastern');
  assert.equal(shortZoneName('Asia/Karachi', DEC_7_10Z), 'Pakistan');
  assert.equal(shortZoneName('Europe/Berlin', DEC_7_10Z), 'Central European');
});
