/** Typed client for the booking service (see booking-server). All calls are client-side fetches. */

import { SITE } from '@/lib/site';

export const API_BASE = process.env.NEXT_PUBLIC_BOOKING_API ?? '/api/booking';

export type BookingConfig = {
  meetingMinutes: number;
  ownerName: string;
  /** May be absent. Not used: visitors only ever see their own chosen zone. */
  ownerTimezone?: string;
  maxDaysAhead: number;
  /** Whether the service sends invite and reschedule emails. Missing or false means OFF: do not promise email. */
  emailEnabled?: boolean;
  /** Public Turnstile site key. Null or missing means no CAPTCHA: render nothing extra. */
  turnstileSiteKey?: string | null;
};

/** Fields can be null for the honeypot's fake success response. */
export type BookedSlot = {
  start: string | null;
  end: string | null;
  meetLink: string | null;
  manageUrl: string | null;
};

/**
 * Where the visitor came from and what they viewed this session, sent only when analytics is not opted out.
 * Owner-only: the server drops malformed parts and never shows this to the visitor. See src/lib/attribution.ts.
 */
export type BookSource = {
  landing: string;
  referrer: string;
  bookFrom: string;
  utm?: Partial<Record<'source' | 'medium' | 'campaign' | 'term' | 'content', string>>;
  clickId?: '' | 'gclid' | 'fbclid' | 'msclkid';
  pages: string[];
  from?: string;
  ref?: string;
};

export type BookInput = {
  start: string;
  name: string;
  email: string;
  company?: string;
  website?: string;
  need: string;
  timezone: string;
  hp?: string;
  /** Turnstile token. Single-use, so a new one is needed after every failed submit. */
  turnstileToken?: string;
  source?: BookSource;
};

/** Cancelled bookings can come back as tombstones with start, end, name and email all null. */
export type ManagedBooking = {
  start: string | null;
  end: string | null;
  name: string | null;
  email: string | null;
  meetLink: string | null;
  status: 'confirmed' | 'cancelled';
};

const MESSAGES: Record<string, string> = {
  slot_taken: 'That time was just booked. Please pick another time.',
  rate_limited: 'Too many attempts. Please wait a few minutes and try again.',
  booking_capacity: `We are receiving a lot of bookings right now. Please try again later or email us at ${SITE.email}.`,
  not_configured: 'Online booking is temporarily unavailable. Please email us instead.',
  not_found: 'We could not find that booking. Check that you opened the full link you saved when booking.',
  too_late: 'This call is about to start or has already passed, so it can no longer be changed. Email us if you need help.',
  already_cancelled: 'This call was already canceled.',
  booking_limit: `You already have upcoming calls booked with this email. Use your 'Manage your booking' link to reschedule, or email us at ${SITE.email}.`,
  captcha_failed: 'Please complete the security check and try again.',
  captcha_unavailable: `The security check is temporarily unavailable. Please try again in a few minutes or email us at ${SITE.email}.`,
  network: 'We could not reach the booking service. Check your connection and try again.',
};

const FALLBACK_MESSAGE = 'Something went wrong. Please try again, or email us if it keeps happening.';

export class BookingApiError extends Error {
  code: string;
  status: number;
  /** Human text sent by the server, if any. Only shown for invalid_input. */
  serverMessage: string | null;

  constructor(code: string, status: number, serverMessage: string | null) {
    super(serverMessage ?? MESSAGES[code] ?? FALLBACK_MESSAGE);
    this.name = 'BookingApiError';
    this.code = code;
    this.status = status;
    this.serverMessage = serverMessage;
  }
}

/** Friendly, user-facing text for any error thrown by these helpers. */
export function errorMessage(err: unknown): string {
  if (err instanceof BookingApiError) {
    if (err.code === 'invalid_input') return err.serverMessage || FALLBACK_MESSAGE;
    return MESSAGES[err.code] ?? FALLBACK_MESSAGE;
  }
  return FALLBACK_MESSAGE;
}

/** True when the chosen slot is no longer free: the picker should reload. */
export function isStaleSlotError(err: unknown): boolean {
  return err instanceof BookingApiError && err.code === 'slot_taken';
}

/** Same rule as booking-server/src/validate.mjs. Keep the two in sync. */
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

export function isValidEmail(value: string): boolean {
  return value.length <= 200 && EMAIL_RE.test(value);
}

async function request<T>(path: string, init?: { method?: 'GET' | 'POST'; body?: unknown; headers?: Record<string, string> }): Promise<T> {
  const hasBody = init?.body !== undefined;
  const headers: Record<string, string> = { Accept: 'application/json', ...(init?.headers ?? {}) };
  if (hasBody) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: init?.method ?? 'GET',
      headers,
      body: hasBody ? JSON.stringify(init?.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new BookingApiError('network', 0, null);
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;

  if (!res.ok) {
    // No JSON error body means the booking service itself did not answer (not deployed, down, or
    // the proxy returned its own 404/5xx page): tell the visitor booking is unavailable.
    const unreachable = res.status === 404 || res.status >= 502;
    const code =
      typeof record.error === 'string'
        ? record.error
        : res.status === 429
          ? 'rate_limited'
          : unreachable
            ? 'not_configured'
            : 'unknown';
    const serverMessage = typeof record.message === 'string' ? record.message : null;
    throw new BookingApiError(code, res.status, serverMessage);
  }
  return data as T;
}

/** Adds whole days to a YYYY-MM-DD civil date key. */
function addDayKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function fetchConfig(): Promise<BookingConfig> {
  return request<BookingConfig>('/config');
}

/** Only email-enabled configs promise an invite by email. Missing or false counts as off. */
export function isEmailEnabled(config: BookingConfig | null | undefined): boolean {
  return config?.emailEnabled === true;
}

const CALENDAR_TITLE = 'Discovery call with TrustedTechLeader';

/** Compact UTC stamp for Google Calendar, e.g. 20260105T143000Z. */
function calendarStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Google Calendar "add event" link for a booking. Takes UTC instants; the end falls back to
 * start plus the meeting length when missing. Details carry the meeting link only, never the manage token.
 * Returns null when the start is not a real instant.
 */
export function googleCalendarUrl(
  start: string | null | undefined,
  end: string | null | undefined,
  meetingMinutes: number,
  meetLink: string | null | undefined,
): string | null {
  const startMs = start ? new Date(start).getTime() : NaN;
  if (!Number.isFinite(startMs) || startMs <= Date.UTC(2000, 0, 1)) return null;
  const parsedEnd = end ? new Date(end).getTime() : NaN;
  const endMs = Number.isFinite(parsedEnd) && parsedEnd > startMs ? parsedEnd : startMs + meetingMinutes * 60_000;
  const parts = [
    'action=TEMPLATE',
    `text=${encodeURIComponent(CALENDAR_TITLE)}`,
    `dates=${calendarStamp(startMs)}/${calendarStamp(endMs)}`,
  ];
  if (meetLink) parts.push(`details=${encodeURIComponent(`Join the video call: ${meetLink}`)}`);
  return `https://calendar.google.com/calendar/render?${parts.join('&')}`;
}

function calendarRange(
  start: string | null | undefined,
  end: string | null | undefined,
  meetingMinutes: number,
): { startMs: number; endMs: number } | null {
  const startMs = start ? new Date(start).getTime() : NaN;
  if (!Number.isFinite(startMs) || startMs <= Date.UTC(2000, 0, 1)) return null;
  const parsedEnd = end ? new Date(end).getTime() : NaN;
  const endMs = Number.isFinite(parsedEnd) && parsedEnd > startMs ? parsedEnd : startMs + meetingMinutes * 60_000;
  return { startMs, endMs };
}

/** Outlook.com or Microsoft 365 "add event" link. Same inputs and rules as googleCalendarUrl. */
export function outlookCalendarUrl(
  kind: 'personal' | 'work',
  start: string | null | undefined,
  end: string | null | undefined,
  meetingMinutes: number,
  meetLink: string | null | undefined,
): string | null {
  const range = calendarRange(start, end, meetingMinutes);
  if (!range) return null;
  const parts = [
    'path=/calendar/action/compose',
    'rru=addevent',
    `subject=${encodeURIComponent(CALENDAR_TITLE)}`,
    `startdt=${encodeURIComponent(new Date(range.startMs).toISOString())}`,
    `enddt=${encodeURIComponent(new Date(range.endMs).toISOString())}`,
  ];
  if (meetLink) parts.push(`body=${encodeURIComponent(`Join the video call: ${meetLink}`)}`);
  const host = kind === 'work' ? 'outlook.office.com' : 'outlook.live.com';
  return `https://${host}/calendar/0/deeplink/compose?${parts.join('&')}`;
}

/** iCalendar (.ics) text for Apple Calendar and any other app. Returns null when the start is not a real instant. */
export function buildIcs(
  start: string | null | undefined,
  end: string | null | undefined,
  meetingMinutes: number,
  meetLink: string | null | undefined,
): string | null {
  const range = calendarRange(start, end, meetingMinutes);
  if (!range) return null;
  const uid = `${range.startMs}-${Math.random().toString(36).slice(2, 10)}@trustedtechleader.com`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TrustedTechLeader//Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${calendarStamp(Date.now())}`,
    `DTSTART:${calendarStamp(range.startMs)}`,
    `DTEND:${calendarStamp(range.endMs)}`,
    `SUMMARY:${CALENDAR_TITLE}`,
  ];
  if (meetLink) lines.push(`DESCRIPTION:Join the video call: ${meetLink}`, `URL:${meetLink}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Slot start times (UTC ISO strings) between two YYYY-MM-DD dates, inclusive.
 * The API caps each request at 31 days, so longer ranges are split into windows.
 * Pass the manage token when rescheduling, so the booking's own slot counts as free.
 */
export async function fetchSlots(from: string, to: string, token?: string): Promise<string[]> {
  const windows: Array<[string, string]> = [];
  let cursor = from;
  while (cursor <= to) {
    const windowEnd = addDayKey(cursor, 30);
    const end = windowEnd < to ? windowEnd : to;
    windows.push([cursor, end]);
    cursor = addDayKey(end, 1);
  }
  const headers = token ? { 'X-Booking-Token': token } : undefined;
  const results = await Promise.all(
    windows.map(([f, t]) => request<{ slots: string[] }>(`/slots?from=${f}&to=${t}`, { headers })),
  );
  const unique = new Set<string>();
  for (const result of results) {
    for (const slot of result.slots ?? []) unique.add(slot);
  }
  return Array.from(unique).sort();
}

export function bookSlot(input: BookInput): Promise<{ ok: true; booking: BookedSlot }> {
  return request<{ ok: true; booking: BookedSlot }>('/book', { method: 'POST', body: input });
}

export function fetchBooking(token: string): Promise<{ booking: ManagedBooking }> {
  return request<{ booking: ManagedBooking }>('/manage', { method: 'POST', body: { token } });
}

export function cancelBooking(token: string, reason?: string): Promise<{ ok: true }> {
  return request<{ ok: true }>('/cancel', { method: 'POST', body: { token, ...(reason ? { reason } : {}) } });
}

export function rescheduleBooking(token: string, start: string): Promise<{ ok: true; booking: BookedSlot }> {
  return request<{ ok: true; booking: BookedSlot }>('/reschedule', { method: 'POST', body: { token, start } });
}
