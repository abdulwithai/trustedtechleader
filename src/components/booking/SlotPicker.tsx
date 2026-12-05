'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { errorMessage, fetchSlots } from './api';
import { buildZoneGroups, zoneDisplayName } from './timezones';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Monday-first week. `short` is the one-letter header, `long` the full name for screen readers. */
const WEEKDAYS = [
  { short: 'M', long: 'Monday' },
  { short: 'T', long: 'Tuesday' },
  { short: 'W', long: 'Wednesday' },
  { short: 'T', long: 'Thursday' },
  { short: 'F', long: 'Friday' },
  { short: 'S', long: 'Saturday' },
  { short: 'S', long: 'Sunday' },
];

/** Position of a civil date key in a Monday-first week: Monday 0 ... Sunday 6. */
function mondayIndex(key: string): number {
  return (new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/** "09:30 am" style: pad a single-digit hour so every time lines up. */
function padHour(text: string): string {
  return text.replace(/^(\d):/, '0$1:');
}

/** YYYY-MM-DD for an instant, as seen in the given time zone. */
export function dayKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Adds whole days to a YYYY-MM-DD civil date key. */
export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Shifts a YYYY-MM month key by n months. */
function shiftMonth(monthKey: string, n: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

function daysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "Tuesday, December 1, 2026" for a civil date key (no time zone shift). */
export function formatDayLabel(key: string): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${key}T12:00:00Z`),
  );
}

/** "9:00 AM" or "09:00" in the given time zone. */
export function formatTime(iso: string, timeZone: string, hour12 = true): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: hour12 ? 'h12' : 'h23',
    timeZone,
  })
    .format(new Date(iso))
    .replace(/[\u00a0\u202f]/g, ' ');
}

/** "Monday, December 1, 2026, 10:00 AM EST" in the given time zone. */
export function formatDateTime(iso: string, timeZone: string, hour12 = true): string {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone,
  }).format(date);
  const time = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: hour12 ? 'h12' : 'h23',
    timeZoneName: 'short',
    timeZone,
  })
    .format(date)
    .replace(/[\u00a0\u202f]/g, ' ');
  return `${day}, ${time}`;
}

/**
 * "Wednesday, December 2 · 7:30 – 7:50 PM (GMT+5)" for a call that starts at `iso` and lasts `minutes`, in the given zone.
 * The AM/PM marker is dropped from the start when both ends fall in the same half of the day.
 */
export function formatRange(iso: string, minutes: number, timeZone: string, hour12 = true): string {
  try {
    return rangeText(iso, minutes, timeZone, hour12);
  } catch (err) {
    // Invalid instant or zone: show nothing rather than break the step.
    if (err instanceof RangeError) return '';
    throw err;
  }
}

function rangeText(iso: string, minutes: number, timeZone: string, hour12: boolean): string {
  const start = new Date(iso);
  const end = new Date(start.getTime() + minutes * 60_000);
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone }).format(start);
  const clock = (date: Date) =>
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23', timeZone })
      .format(date)
      .replace(/[\u00a0\u202f]/g, ' ');
  const period = (date: Date) =>
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h12', timeZone })
      .formatToParts(date)
      .find((p) => p.type === 'dayPeriod')?.value;
  const zoneName = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
    .formatToParts(end)
    .find((p) => p.type === 'timeZoneName')?.value;
  const sameHalf = hour12 && period(start) === period(end);
  const startText = sameHalf ? clock(start).replace(/\s?[AP]M$/i, '') : clock(start);
  return `${day} · ${startText} – ${clock(end)}${zoneName ? ` (${zoneName})` : ''}`;
}

type Props = {
  maxDaysAhead: number;
  /** ISO start of the currently chosen slot, shown as pressed. */
  selected?: string | null;
  onSelect: (iso: string) => void;
  /** Change this to force a reload of slots (for example after a slot was taken). */
  refreshKey?: number;
  /** Display time zone (the visitor's own), owned by the parent so the form and confirmation use the same one. */
  timeZone: string;
  onTimeZoneChange: (zone: string) => void;
  /** Visitor's detected zone, always present in the dropdown. */
  detectedTimeZone: string;
  /** Length of one call in minutes, for the caption. */
  meetingMinutes?: number;
  /** 12-hour (am/pm) when true, 24-hour when false. Owned by the parent so every step matches. */
  hour12: boolean;
  onHour12Change: (hour12: boolean) => void;
  /** Manage token when rescheduling, so the booking's own slot counts as free. */
  token?: string;
  /** Optional heading, rendered as the first item of the picker (the booking card puts it in the calendar column). */
  heading?: ReactNode;
};

type Status = 'loading' | 'ready' | 'error';

function GlobeIcon() {
  return (
    <svg className="booking-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}

/** Month calendar of open days plus a time list for the chosen day. Times display in the visitor's zone. */
export default function SlotPicker({
  maxDaysAhead,
  selected = null,
  onSelect,
  refreshKey = 0,
  timeZone: displayTz,
  onTimeZoneChange,
  detectedTimeZone: detectedTz,
  meetingMinutes = 20,
  hour12,
  onHour12Change,
  token,
  heading,
}: Props) {
  const uid = useId();
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [cursor, setCursor] = useState(''); // YYYY-MM of the visible month
  const [day, setDay] = useState<string | null>(null); // chosen day, YYYY-MM-DD
  const [focusKey, setFocusKey] = useState<string | null>(null); // roving tab stop
  const [slots, setSlots] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>('loading');
  const [errorText, setErrorText] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const dayRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocus = useRef<string | null>(null);

  // Clock is read after mount so server and client markup match. The parent renders this only once a zone is known.
  // Mount-only on purpose: the visible month should not jump when the zone changes.
  useEffect(() => {
    const now = Date.now();
    setNowMs(now);
    setCursor(dayKey(new Date(now), displayTz).slice(0, 7));
  }, []);

  // Refresh the clock once a minute so today's highlight moves on at midnight.
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);

  const todayKey = nowMs !== null && displayTz ? dayKey(new Date(nowMs), displayTz) : '';
  const maxKey = nowMs !== null && displayTz ? dayKey(new Date(nowMs + maxDaysAhead * DAY_MS), displayTz) : '';
  const minMonth = todayKey.slice(0, 7);
  const maxMonth = maxKey.slice(0, 7);

  // Fetch one padding day either side so local-day grouping in any time zone is complete.
  useEffect(() => {
    if (!cursor) return;
    let active = true;
    const first = `${cursor}-01`;
    const last = `${cursor}-${String(daysInMonth(cursor)).padStart(2, '0')}`;
    setStatus('loading');
    fetchSlots(addDays(first, -1), addDays(last, 1), token)
      .then((list) => {
        if (!active) return;
        setSlots(list);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorText(errorMessage(err));
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [cursor, reloadTick, refreshKey, token]);

  const byDay = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!displayTz) return map;
    for (const iso of slots) {
      const key = dayKey(new Date(iso), displayTz);
      const list = map.get(key) ?? [];
      list.push(iso);
      map.set(key, list);
    }
    return map;
  }, [slots, displayTz]);

  const minuteStamp = Math.floor((nowMs ?? 0) / 60000);
  // Nothing to label until the clock is read after mount, so skip the (large) build before then.
  const zoneGroups = useMemo(
    () => (nowMs === null ? [] : buildZoneGroups({ detected: detectedTz, selected: displayTz, now: new Date(nowMs), hour12 })),
    [detectedTz, displayTz, hour12, minuteStamp],
  );

  const isEnabled = (key: string) => Boolean(todayKey) && key >= todayKey && key <= maxKey && byDay.has(key);

  // Calendar cells for the visible month, padded to whole weeks.
  const weeks = useMemo(() => {
    if (!cursor) return [] as (string | null)[][];
    const lead = mondayIndex(`${cursor}-01`);
    const cells: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= daysInMonth(cursor); d++) cells.push(`${cursor}-${String(d).padStart(2, '0')}`);
    while (cells.length % 7 !== 0) cells.push(null);
    const rows: (string | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [cursor]);

  const firstEnabledInMonth = useMemo(() => {
    for (const row of weeks) for (const key of row) if (key && isEnabled(key)) return key;
    return null;
  }, [weeks, todayKey, maxKey, byDay]);

  const rovingKey =
    (focusKey && focusKey.startsWith(cursor) ? focusKey : null) ??
    (day && day.startsWith(cursor) ? day : null) ??
    firstEnabledInMonth ??
    (cursor ? `${cursor}-01` : null);

  // Move DOM focus after a keyboard-driven change (possibly into another month).
  useEffect(() => {
    if (pendingFocus.current) {
      dayRefs.current.get(pendingFocus.current)?.focus();
      pendingFocus.current = null;
    }
  });

  if (!cursor) {
    return (
      <div className="booking-picker" aria-busy="true">
        <p className="booking-status" role="status">Loading calendar&hellip;</p>
      </div>
    );
  }

  const timesForDay = day ? byDay.get(day) ?? [] : [];
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${cursor}-01T12:00:00Z`),
  );

  const moveTo = (key: string) => {
    if (key.slice(0, 7) !== cursor) {
      const target = key.slice(0, 7);
      if (target < minMonth || target > maxMonth) return;
      setCursor(target);
    }
    pendingFocus.current = key;
    setFocusKey(key);
  };

  const onDayKeyDown = (event: KeyboardEvent<HTMLButtonElement>, key: string) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next: string | null = null;
    if (event.key in steps) next = addDays(key, steps[event.key]);
    else if (event.key === 'Home') next = addDays(key, -mondayIndex(key));
    else if (event.key === 'End') next = addDays(key, 6 - mondayIndex(key));
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const months = event.key === 'PageUp' ? -1 : 1;
      const target = shiftMonth(key.slice(0, 7), months);
      // Keep the same day of month, clamped to the target month's length (Jan 31 to Feb 28/29).
      const day = Math.min(Number(key.slice(8, 10)), daysInMonth(target));
      if (target >= minMonth && target <= maxMonth) next = `${target}-${String(day).padStart(2, '0')}`;
    }
    if (next) {
      event.preventDefault();
      moveTo(next);
    }
  };

  const onChooseDay = (key: string) => {
    if (!isEnabled(key)) return;
    setDay(key);
    setFocusKey(key);
  };

  const changeMonth = (n: number) => {
    const target = shiftMonth(cursor, n);
    if (target < minMonth || target > maxMonth) return;
    setCursor(target);
    setDay(null);
    setFocusKey(null);
  };

  return (
    <div className="booking-picker">
      {heading}
      <div className="booking-cal">
        <div className="booking-cal__head">
          <button
            type="button"
            className="booking-cal__nav"
            onClick={() => changeMonth(-1)}
            disabled={cursor <= minMonth}
            aria-label="Previous month"
          >
            <span aria-hidden="true">&lsaquo;</span>
          </button>
          <h3 className="booking-cal__month" id={`${uid}-month`} aria-live="polite">
            {monthLabel}
          </h3>
          <button
            type="button"
            className="booking-cal__nav"
            onClick={() => changeMonth(1)}
            disabled={cursor >= maxMonth}
            aria-label="Next month"
          >
            <span aria-hidden="true">&rsaquo;</span>
          </button>
        </div>

        <div role="grid" aria-labelledby={`${uid}-month`} className="booking-cal__grid">
          <div role="row" className="booking-cal__row booking-cal__row--head">
            {WEEKDAYS.map((w) => (
              <div role="columnheader" key={w.long} className="booking-cal__weekday" aria-label={w.long}>
                <abbr title={w.long}>{w.short}</abbr>
              </div>
            ))}
          </div>
          {weeks.map((row, r) => (
            <div role="row" className="booking-cal__row" key={r}>
              {row.map((key, c) => {
                if (!key) return <div role="gridcell" aria-hidden="true" className="booking-cal__blank" key={`b-${r}-${c}`} />;
                const enabled = isEnabled(key);
                const count = byDay.get(key)?.length ?? 0;
                const isToday = key === todayKey;
                const isSelected = key === day;
                const classes = ['booking-cal__day'];
                if (!enabled) classes.push('is-disabled');
                if (isSelected) classes.push('is-selected');
                if (isToday) classes.push('is-today');
                return (
                  <div role="gridcell" key={key} className="booking-cal__cell">
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) dayRefs.current.set(key, el);
                        else dayRefs.current.delete(key);
                      }}
                      className={classes.join(' ')}
                      aria-pressed={isSelected}
                      aria-disabled={!enabled}
                      aria-label={`${formatDayLabel(key)}${enabled ? `, ${count} ${count === 1 ? 'time' : 'times'} available` : ', no times available'}`}
                      tabIndex={key === rovingKey ? 0 : -1}
                      onClick={() => onChooseDay(key)}
                      onKeyDown={(e) => onDayKeyDown(e, key)}
                    >
                      {Number(key.slice(8, 10))}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="booking-tz">
        <label className="booking-tz__label" htmlFor={`${uid}-tz`}>
          <GlobeIcon />
          <span>Time zone</span>
        </label>
        <select
          id={`${uid}-tz`}
          className="booking-tz__select"
          value={displayTz}
          onChange={(e) => {
            // The chosen day was a civil date in the old zone, so it no longer means the same times. Drop it.
            // The picked instant itself does not change, so the parent keeps it and shows it in the new zone.
            setDay(null);
            setFocusKey(null);
            onTimeZoneChange(e.target.value);
          }}
        >
          {zoneGroups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <p className="booking-tz__note">Times are shown in {zoneDisplayName(displayTz)}.</p>

        <fieldset className="booking-fmt">
          <legend className="visually-hidden">Time format</legend>
          <div className="booking-fmt__options">
            <label>
              <input type="radio" name={`${uid}-fmt`} checked={hour12} onChange={() => onHour12Change(true)} />
              <span>am/pm</span>
            </label>
            <label>
              <input type="radio" name={`${uid}-fmt`} checked={!hour12} onChange={() => onHour12Change(false)} />
              <span>24h</span>
            </label>
          </div>
        </fieldset>
      </div>
      <div className="booking-times" aria-labelledby={`${uid}-times`}>
        <h3 className="booking-times__title" id={`${uid}-times`}>
          {day ? formatDayLabel(day) : 'Select a day'}
        </h3>

        {status === 'loading' && (
          <p className="booking-status" role="status">
            Loading available times&hellip;
          </p>
        )}

        {status === 'error' && (
          <div className="booking-alert" role="alert">
            <p>{errorText}</p>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => setReloadTick((t) => t + 1)}>
              Try again
            </button>
          </div>
        )}

        {status === 'ready' && !day && <p className="booking-status">Pick a highlighted date to see its times.</p>}

        {status === 'ready' && day && timesForDay.length === 0 && (
          <p className="booking-status">No times left on this day. Choose another date.</p>
        )}

        {status === 'ready' && timesForDay.length > 0 && (
          <p className="booking-times__caption">{meetingMinutes}-minute call</p>
        )}

        <div className="booking-times__body">
        {status === 'ready' && timesForDay.length > 0 && (
          <ul className="booking-times__list">
            {timesForDay.map((iso) => (
              <li key={iso}>
                <button
                  type="button"
                  className="booking-times__btn"
                  aria-pressed={selected === iso}
                  onClick={() => onSelect(iso)}
                >
                  {padHour(formatTime(iso, displayTz, hour12))}
                </button>
              </li>
            ))}
          </ul>
        )}

        {status === 'ready' && !slots.length && (
          <p className="booking-status">No open times this month. Try the next month.</p>
        )}
        </div>

      </div>
    </div>
  );
}
