/** Typed client for the booking service (see booking-server). All calls are client-side fetches. */

export const API_BASE = process.env.NEXT_PUBLIC_BOOKING_API ?? '/api/booking';

export type BookingConfig = {
  meetingMinutes: number;
  ownerName: string;
  ownerTimezone: string;
  maxDaysAhead: number;
};

export type BookedSlot = {
  start: string;
  end: string;
  meetLink: string | null;
  manageUrl: string;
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
};

export type ManagedBooking = {
  start: string;
  end: string;
  name: string;
  email: string;
  meetLink: string | null;
  status: 'confirmed' | 'cancelled';
};

const MESSAGES: Record<string, string> = {
  slot_taken: 'That time was just booked. Please pick another time.',
  rate_limited: 'Too many attempts. Please wait a few minutes and try again.',
  not_configured: 'Online booking is temporarily unavailable. Please email us instead.',
  not_found: 'We could not find that booking. Check the link in your email.',
  too_late: 'This call is about to start or has already passed, so it can no longer be changed. Email us if you need help.',
  network: 'We could not reach the booking service. Check your connection and try again.',
};

const FALLBACK_MESSAGE = 'Something went wrong. Please try again, or email us if it keeps happening.';

export class BookingApiError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'BookingApiError';
    this.code = code;
    this.status = status;
  }
}

/** Friendly, user-facing text for any error thrown by these helpers. */
export function errorMessage(err: unknown): string {
  if (err instanceof BookingApiError) return MESSAGES[err.code] ?? FALLBACK_MESSAGE;
  return FALLBACK_MESSAGE;
}

async function request<T>(path: string, init?: { method?: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const hasBody = init?.body !== undefined;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: init?.method ?? 'GET',
      headers: hasBody ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: hasBody ? JSON.stringify(init?.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new BookingApiError('network', MESSAGES.network, 0);
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const code = typeof record.error === 'string' ? record.error : res.status === 429 ? 'rate_limited' : 'unknown';
    throw new BookingApiError(code, MESSAGES[code] ?? FALLBACK_MESSAGE, res.status);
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

/**
 * Slot start times (UTC ISO strings) between two YYYY-MM-DD dates, inclusive.
 * The API caps each request at 31 days, so longer ranges are split into windows.
 */
export async function fetchSlots(from: string, to: string): Promise<string[]> {
  const windows: Array<[string, string]> = [];
  let cursor = from;
  while (cursor <= to) {
    const windowEnd = addDayKey(cursor, 30);
    const end = windowEnd < to ? windowEnd : to;
    windows.push([cursor, end]);
    cursor = addDayKey(end, 1);
  }
  const results = await Promise.all(
    windows.map(([f, t]) => request<{ slots: string[] }>(`/slots?from=${f}&to=${t}`)),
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
  return request<{ booking: ManagedBooking }>(`/manage?token=${encodeURIComponent(token)}`);
}

export function cancelBooking(token: string, reason?: string): Promise<{ ok: true }> {
  return request<{ ok: true }>('/cancel', { method: 'POST', body: { token, ...(reason ? { reason } : {}) } });
}

export function rescheduleBooking(token: string, start: string): Promise<{ ok: true; booking: BookedSlot }> {
  return request<{ ok: true; booking: BookedSlot }>('/reschedule', { method: 'POST', body: { token, start } });
}
