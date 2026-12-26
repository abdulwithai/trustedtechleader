import { DateTime } from 'luxon';

/**
 * Pure slot engine. No I/O: callers pass busy intervals in.
 * All instants are epoch milliseconds. Working hours are wall-clock times in `timezone`,
 * so DST transitions are handled by luxon.
 */

const MIN_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']; // index = luxon weekday - 1

/**
 * @typedef {{ startMin: number, endMin: number }} Window
 * @typedef {Record<string, Window[]>} WorkingHours
 * @typedef {{ start: number, end: number }} Busy
 * @typedef {{
 *   meetingMinutes: number,
 *   bufferMinutes: number,
 *   stepMinutes: number,
 *   minNoticeHours: number,
 *   maxDaysAhead: number,
 *   workingHours: WorkingHours
 * }} Availability
 */

/**
 * The part of [fromMs, toMs) that can be booked right now, or null when empty.
 * @param {{ nowMs: number, fromMs: number, toMs: number, minNoticeHours: number, maxDaysAhead: number }} args
 */
export function bookableWindow({ nowMs, fromMs, toMs, minNoticeHours, maxDaysAhead }) {
  const lo = Math.max(fromMs, nowMs + minNoticeHours * HOUR_MS);
  const hi = Math.min(toMs, nowMs + maxDaysAhead * DAY_MS);
  return lo < hi ? { lo, hi } : null;
}

/**
 * @param {DateTime} day start-of-day in the owner zone
 * @param {number} minutes minutes after midnight
 * @param {string} zone
 */
function wallClock(day, minutes, zone) {
  const dt = DateTime.fromObject(
    { year: day.year, month: day.month, day: day.day, hour: Math.floor(minutes / 60), minute: minutes % 60 },
    { zone },
  );
  return dt.isValid ? dt : null;
}

/**
 * Every candidate start (on the SLOT_STEP grid, inside working hours, where the meeting fits
 * before the window closes) whose start is in [fromMs, toMs). Sorted, deduplicated.
 * @param {{ timezone: string, workingHours: WorkingHours, meetingMinutes: number, stepMinutes: number, fromMs: number, toMs: number }} args
 * @returns {number[]}
 */
export function candidateStarts({ timezone, workingHours, meetingMinutes, stepMinutes, fromMs, toMs }) {
  const meetingMs = meetingMinutes * MIN_MS;
  const stepMs = stepMinutes * MIN_MS;
  const found = new Set();
  const first = DateTime.fromMillis(fromMs, { zone: timezone }).startOf('day').minus({ days: 1 });
  const last = DateTime.fromMillis(toMs, { zone: timezone }).startOf('day').plus({ days: 1 });
  for (let day = first; day <= last; day = day.plus({ days: 1 })) {
    const windows = workingHours[DAY_KEYS[day.weekday - 1]] ?? [];
    for (const w of windows) {
      const open = wallClock(day, w.startMin, timezone);
      const close = wallClock(day, w.endMin, timezone);
      if (!open || !close) continue;
      const closeMs = close.toMillis();
      for (let t = open.toMillis(); t + meetingMs <= closeMs; t += stepMs) {
        if (t >= fromMs && t < toMs) found.add(t);
      }
    }
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * True when [start-buffer, end+buffer) does not overlap any busy interval.
 * @param {number} startMs
 * @param {Pick<Availability, 'meetingMinutes' | 'bufferMinutes'>} availability
 * @param {Busy[]} busy
 */
export function isFree(startMs, availability, busy) {
  const buffer = availability.bufferMinutes * MIN_MS;
  const from = startMs - buffer;
  const to = startMs + availability.meetingMinutes * MIN_MS + buffer;
  return !busy.some((b) => from < b.end && b.start < to);
}

/**
 * All free slot starts in [fromMs, toMs), respecting min notice, max days ahead, working hours and buffers.
 * @param {{ availability: Availability, timezone: string, nowMs: number, fromMs: number, toMs: number, busy: Busy[] }} args
 * @returns {number[]}
 */
export function computeFreeSlots({ availability, timezone, nowMs, fromMs, toMs, busy }) {
  const win = bookableWindow({
    nowMs,
    fromMs,
    toMs,
    minNoticeHours: availability.minNoticeHours,
    maxDaysAhead: availability.maxDaysAhead,
  });
  if (!win) return [];
  return candidateStarts({
    timezone,
    workingHours: availability.workingHours,
    meetingMinutes: availability.meetingMinutes,
    stepMinutes: availability.stepMinutes,
    fromMs: win.lo,
    toMs: win.hi,
  }).filter((t) => isFree(t, availability, busy));
}

/**
 * Whether one exact start is a valid, free slot right now.
 * @param {{ availability: Availability, timezone: string, nowMs: number, startMs: number, busy: Busy[] }} args
 */
export function isBookableStart({ availability, timezone, nowMs, startMs, busy }) {
  return computeFreeSlots({
    availability,
    timezone,
    nowMs,
    fromMs: startMs,
    toMs: startMs + 1,
    busy,
  }).includes(startMs);
}
