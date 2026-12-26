import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFreeSlots, candidateStarts, isBookableStart, bookableWindow, isFree } from '../src/slots.mjs';
import { parseConfig } from '../src/config.mjs';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const ms = (iso) => Date.parse(iso);
const iso = (t) => new Date(t).toISOString();

const weekdays = (win) => ({
  mon: [win], tue: [win], wed: [win], thu: [win], fri: [win], sat: [], sun: [],
});

/** Availability with 09:00-17:00 Mon-Fri, 20 min meetings, 30 min grid, 10 min buffer, 12h notice, 60 days. */
function availability(overrides = {}) {
  return {
    meetingMinutes: 20,
    bufferMinutes: 10,
    stepMinutes: 30,
    minNoticeHours: 12,
    maxDaysAhead: 60,
    workingHours: weekdays({ startMin: 9 * 60, endMin: 17 * 60 }),
    ...overrides,
  };
}

// 2026-11-01 is a Sunday; 2026-12-07 is a Monday (checked with Date.UTC getUTCDay in the first test).
const NOW_EARLY = ms('2026-11-01T00:00:00Z');

test('calendar anchors used in these tests fall on the expected weekdays', () => {
  assert.equal(new Date(ms('2026-12-07T00:00:00Z')).getUTCDay(), 1); // Monday
  assert.equal(new Date(ms('2026-03-08T00:00:00Z')).getUTCDay(), 0); // Sunday (DST starts in New York)
  assert.equal(new Date(ms('2026-11-01T00:00:00Z')).getUTCDay(), 0); // Sunday (DST ends in New York)
});

test('generates 16 candidates for a 09:00-17:00 day with 20 min meetings on a 30 min grid', () => {
  const starts = candidateStarts({
    timezone: 'UTC',
    workingHours: weekdays({ startMin: 540, endMin: 1020 }),
    meetingMinutes: 20,
    stepMinutes: 30,
    fromMs: ms('2026-12-07T00:00:00Z'),
    toMs: ms('2026-12-08T00:00:00Z'),
  });
  assert.equal(starts.length, 16);
  assert.equal(iso(starts[0]), '2026-12-07T09:00:00.000Z');
  // Last start must still fit: 16:30 + 20 min <= 17:00; 17:00 does not fit.
  assert.equal(iso(starts[starts.length - 1]), '2026-12-07T16:30:00.000Z');
});

test('working hours are read in America/New_York by default: 09:00 Eastern is 14:00Z in winter', () => {
  const starts = candidateStarts({
    timezone: parseConfig({}).owner.timezone,
    workingHours: weekdays({ startMin: 540, endMin: 1020 }),
    meetingMinutes: 20,
    stepMinutes: 30,
    fromMs: ms('2026-12-07T00:00:00Z'),
    toMs: ms('2026-12-08T00:00:00Z'),
  });
  assert.equal(iso(starts[0]), '2026-12-07T14:00:00.000Z');
  assert.equal(iso(starts[starts.length - 1]), '2026-12-07T21:30:00.000Z');
});

test('no candidates on days without working hours (weekend)', () => {
  const starts = candidateStarts({
    timezone: 'UTC',
    workingHours: weekdays({ startMin: 540, endMin: 1020 }),
    meetingMinutes: 20,
    stepMinutes: 30,
    fromMs: ms('2026-12-05T00:00:00Z'), // Saturday
    toMs: ms('2026-12-06T00:00:00Z'),
  });
  assert.deepEqual(starts, []);
});

test('min notice removes slots that are too soon', () => {
  // Monday 08:00 UTC, 12h notice -> nothing before Monday 20:00 UTC, so Monday has no slots.
  const slots = computeFreeSlots({
    availability: availability(),
    timezone: 'UTC',
    nowMs: ms('2026-12-07T08:00:00Z'),
    fromMs: ms('2026-12-07T00:00:00Z'),
    toMs: ms('2026-12-08T00:00:00Z'),
    busy: [],
  });
  assert.deepEqual(slots, []);

  // Monday 08:00 UTC, range covers Tuesday: first slot is Tuesday 09:00.
  const next = computeFreeSlots({
    availability: availability(),
    timezone: 'UTC',
    nowMs: ms('2026-12-07T08:00:00Z'),
    fromMs: ms('2026-12-08T00:00:00Z'),
    toMs: ms('2026-12-09T00:00:00Z'),
    busy: [],
  });
  assert.equal(iso(next[0]), '2026-12-08T09:00:00.000Z');
});

test('min notice boundary: a slot exactly at now + notice is allowed', () => {
  const now = ms('2026-12-07T08:00:00Z');
  const win = bookableWindow({ nowMs: now, fromMs: now, toMs: now + 5 * DAY, minNoticeHours: 12, maxDaysAhead: 60 });
  assert.equal(win.lo, now + 12 * HOUR);
});

test('max days ahead caps the bookable window', () => {
  const now = NOW_EARLY;
  const win = bookableWindow({
    nowMs: now,
    fromMs: now,
    toMs: now + 100 * DAY,
    minNoticeHours: 0,
    maxDaysAhead: 30,
  });
  assert.equal(win.hi, now + 30 * DAY);
  assert.equal(bookableWindow({ nowMs: now, fromMs: now + 40 * DAY, toMs: now + 50 * DAY, minNoticeHours: 0, maxDaysAhead: 30 }), null);
});

test('busy overlap with buffers removes the right candidates (half-open intervals)', () => {
  // Busy 10:00-10:30 with a 10 min buffer blocks starts whose [start-10, start+30+10) overlaps it.
  // On the 30 min grid that is 10:00 and 10:30. 09:30 ends exactly at 10:00 + buffer (touching), so it stays free.
  // 11:00 starts 10 min after the busy block's buffered end (10:40), so it stays free.
  const busy = [{ start: ms('2026-12-07T10:00:00Z'), end: ms('2026-12-07T10:30:00Z') }];
  const slots = computeFreeSlots({
    availability: availability(),
    timezone: 'UTC',
    nowMs: NOW_EARLY,
    fromMs: ms('2026-12-07T00:00:00Z'),
    toMs: ms('2026-12-08T00:00:00Z'),
    busy,
  }).map(iso);
  assert.ok(slots.includes('2026-12-07T09:30:00.000Z'));
  assert.ok(!slots.includes('2026-12-07T10:00:00.000Z'));
  assert.ok(!slots.includes('2026-12-07T10:30:00.000Z'));
  assert.ok(slots.includes('2026-12-07T11:00:00.000Z'));
  assert.equal(slots.length, 14);
});

test('isFree respects buffers on both sides of an event', () => {
  const av = availability();
  const busy = [{ start: ms('2026-12-07T12:00:00Z'), end: ms('2026-12-07T13:00:00Z') }];
  // Event 12:00-13:00. A 20 min call at S blocks [S-10, S+30).
  assert.equal(isFree(ms('2026-12-07T11:20:00Z'), av, busy), true); // window ends 11:50, before 12:00
  assert.equal(isFree(ms('2026-12-07T11:35:00Z'), av, busy), false); // window reaches 12:05
  assert.equal(isFree(ms('2026-12-07T13:05:00Z'), av, busy), false); // window starts 12:55, inside the event
  assert.equal(isFree(ms('2026-12-07T13:10:00Z'), av, busy), true); // window starts 13:00, touching only
});

test('isBookableStart: exact start must be a grid candidate inside hours and free', () => {
  const base = { availability: availability(), timezone: 'UTC', nowMs: NOW_EARLY, busy: [] };
  assert.equal(isBookableStart({ ...base, startMs: ms('2026-12-07T09:00:00Z') }), true);
  assert.equal(isBookableStart({ ...base, startMs: ms('2026-12-07T09:15:00Z') }), false); // off grid
  assert.equal(isBookableStart({ ...base, startMs: ms('2026-12-07T17:00:00Z') }), false); // after hours
  assert.equal(isBookableStart({ ...base, startMs: ms('2026-12-05T10:00:00Z') }), false); // Saturday
});

test('isBookableStart rejects a start that became busy after the listing was made', () => {
  const startMs = ms('2026-12-07T10:00:00Z');
  const base = { availability: availability(), timezone: 'UTC', nowMs: NOW_EARLY, startMs };
  assert.equal(isBookableStart({ ...base, busy: [] }), true);
  assert.equal(isBookableStart({ ...base, busy: [{ start: startMs + 5 * MIN, end: startMs + 15 * MIN }] }), false);
});

test('DST spring forward in America/New_York: 09:00 local is 13:00Z on Sunday 2026-03-08', () => {
  // weekdays() maps sun to [], so give Sunday an explicit window for this test.
  const sundayAv = availability({
    workingHours: { ...weekdays({ startMin: 540, endMin: 1020 }), sun: [{ startMin: 540, endMin: 1020 }] },
  });
  const starts = candidateStarts({
    timezone: 'America/New_York',
    workingHours: sundayAv.workingHours,
    meetingMinutes: 20,
    stepMinutes: 30,
    fromMs: ms('2026-03-08T00:00:00Z'),
    toMs: ms('2026-03-09T00:00:00Z'),
  }).map(iso);
  assert.equal(starts[0], '2026-03-08T13:00:00.000Z'); // 09:00 EDT (UTC-4)
  assert.equal(starts[starts.length - 1], '2026-03-08T20:30:00.000Z'); // 16:30 EDT
  assert.equal(starts.length, 16);
});

test('DST keeps wall-clock hours on a normal weekday on both sides of the change', () => {
  const winAv = availability();
  const before = candidateStarts({
    timezone: 'America/New_York',
    workingHours: winAv.workingHours,
    meetingMinutes: 20,
    stepMinutes: 30,
    fromMs: ms('2026-03-06T00:00:00Z'), // Friday, still EST
    toMs: ms('2026-03-07T00:00:00Z'),
  }).map(iso);
  const after = candidateStarts({
    timezone: 'America/New_York',
    workingHours: winAv.workingHours,
    meetingMinutes: 20,
    stepMinutes: 30,
    fromMs: ms('2026-03-09T00:00:00Z'), // Monday, EDT
    toMs: ms('2026-03-10T00:00:00Z'),
  }).map(iso);
  assert.equal(before[0], '2026-03-06T14:00:00.000Z'); // 09:00 EST = 14:00Z
  assert.equal(after[0], '2026-03-09T13:00:00.000Z'); // 09:00 EDT = 13:00Z
});

test('DST fall back in America/New_York: 09:00 local is 14:00Z on Sunday 2026-11-01', () => {
  const sundayAv = availability({
    workingHours: { ...weekdays({ startMin: 540, endMin: 1020 }), sun: [{ startMin: 540, endMin: 1020 }] },
  });
  const starts = candidateStarts({
    timezone: 'America/New_York',
    workingHours: sundayAv.workingHours,
    meetingMinutes: 20,
    stepMinutes: 30,
    fromMs: ms('2026-11-01T00:00:00Z'),
    toMs: ms('2026-11-02T00:00:00Z'),
  }).map(iso);
  assert.equal(starts[0], '2026-11-01T14:00:00.000Z'); // 09:00 EST (UTC-5)
  assert.equal(starts[starts.length - 1], '2026-11-01T21:30:00.000Z'); // 16:30 EST
});

test('slot generation works across a range that spans a DST change', () => {
  const slots = computeFreeSlots({
    availability: availability(),
    timezone: 'America/New_York',
    nowMs: ms('2026-03-01T00:00:00Z'),
    fromMs: ms('2026-03-06T00:00:00Z'),
    toMs: ms('2026-03-11T00:00:00Z'),
    busy: [],
  }).map(iso);
  assert.ok(slots.includes('2026-03-06T14:00:00.000Z')); // Fri EST 09:00
  assert.ok(slots.includes('2026-03-09T13:00:00.000Z')); // Mon EDT 09:00
  assert.ok(!slots.includes('2026-03-09T12:00:00.000Z')); // 08:00 EDT is before working hours
});

test('max range: a 31 day query returns slots only inside the window, sorted and unique', () => {
  const from = ms('2026-12-01T00:00:00Z');
  const to = from + 31 * DAY;
  const slots = computeFreeSlots({
    availability: availability({ maxDaysAhead: 365 }),
    timezone: 'UTC',
    nowMs: NOW_EARLY,
    fromMs: from,
    toMs: to,
    busy: [],
  });
  assert.ok(slots.length > 0);
  for (let i = 1; i < slots.length; i++) assert.ok(slots[i] > slots[i - 1]);
  assert.ok(slots.every((t) => t >= from && t < to));
});
