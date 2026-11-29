import { ApiError } from './errors.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_BASE = 'https://www.googleapis.com/calendar/v3';
const REFRESH_MARGIN_MS = 60_000;
const MAX_PAGES = 20;

/**
 * Upstream Google failure. The visitor only ever sees the generic ApiError message;
 * `detail` (already free of secrets) is for logs.
 */
export class GoogleApiError extends ApiError {
  /**
   * @param {string} detail
   * @param {number} upstreamStatus
   */
  constructor(detail, upstreamStatus) {
    super(502, 'google_error', 'The calendar service is unavailable right now. Please try again shortly.');
    this.name = 'GoogleApiError';
    this.detail = detail;
    this.upstreamStatus = upstreamStatus;
  }
}

/** @param {Response} res */
async function readJson(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** @param {any} json */
function errorReason(json) {
  const e = json?.error;
  const text = typeof e === 'string' ? e : e?.message ?? e?.errors?.[0]?.reason ?? json?.error_description ?? '';
  return String(text).slice(0, 120);
}

/**
 * Minimal Google Calendar REST client (no SDK). Access tokens are refreshed from the stored
 * refresh token and cached until 60s before expiry. Concurrent refreshes share one request.
 * @param {{
 *   clientId: string,
 *   clientSecret: string,
 *   refreshToken: string,
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 *   timeoutMs?: number
 * }} options
 */
export function createGoogleClient({
  clientId,
  clientSecret,
  refreshToken,
  fetchImpl = fetch,
  now = () => Date.now(),
  timeoutMs = 15_000,
}) {
  /** @type {{ token: string, expiresAt: number } | null} */
  let cached = null;
  /** @type {Promise<string> | null} */
  let refreshing = null;

  async function refreshAccessToken() {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await readJson(res);
    if (!res.ok || typeof json.access_token !== 'string') {
      throw new GoogleApiError(`token refresh failed: HTTP ${res.status} ${errorReason(json)}`, res.status);
    }
    cached = { token: json.access_token, expiresAt: now() + Number(json.expires_in ?? 3600) * 1000 };
    return cached.token;
  }

  /** @param {{ force?: boolean }} [opts] */
  function accessToken({ force = false } = {}) {
    if (!force && cached && now() < cached.expiresAt - REFRESH_MARGIN_MS) return Promise.resolve(cached.token);
    if (!refreshing) {
      refreshing = refreshAccessToken().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  /**
   * @param {string} op label for error messages
   * @param {'GET'|'POST'|'PATCH'|'DELETE'} method
   * @param {string} path
   * @param {{ query?: Record<string, unknown>, body?: unknown }} [opts]
   * @param {boolean} [retried]
   * @returns {Promise<any>}
   */
  async function request(op, method, path, { query, body } = {}, retried = false) {
    const url = new URL(API_BASE + path);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined || value === false) continue;
      for (const item of [].concat(/** @type {any} */ (value))) url.searchParams.append(key, String(item));
    }
    const token = await accessToken();
    const headers = { authorization: `Bearer ${token}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetchImpl(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await readJson(res);
    if (res.status === 401 && !retried) {
      await accessToken({ force: true });
      return request(op, method, path, { query, body }, true);
    }
    if (!res.ok) throw new GoogleApiError(`${op} failed: HTTP ${res.status} ${errorReason(json)}`, res.status);
    return json;
  }

  const calendarPath = (calendarId) => `/calendars/${encodeURIComponent(calendarId)}/events`;

  return {
    /** Forces a token refresh. Resolves true when Google accepts the refresh token. */
    async verifyAuth() {
      await accessToken({ force: true });
      return true;
    },

    /**
     * Calendar metadata. For "primary" this returns the real calendar id (the owner's email).
     * @param {string} calendarId
     * @returns {Promise<{ id: string }>}
     */
    getCalendar(calendarId) {
      return request('calendars.get', 'GET', `/calendars/${encodeURIComponent(calendarId)}`);
    },

    /**
     * Busy intervals (epoch ms) for the given calendars.
     * @param {string[]} calendarIds
     * @param {number} timeMinMs
     * @param {number} timeMaxMs
     * @returns {Promise<{ start: number, end: number }[]>}
     */
    async freeBusy(calendarIds, timeMinMs, timeMaxMs) {
      const json = await request('freeBusy', 'POST', '/freeBusy', {
        body: {
          timeMin: new Date(timeMinMs).toISOString(),
          timeMax: new Date(timeMaxMs).toISOString(),
          items: calendarIds.map((id) => ({ id })),
        },
      });
      const busy = [];
      for (const cal of Object.values(json.calendars ?? {})) {
        const calErrors = /** @type {any} */ (cal).errors;
        if (calErrors?.length) {
          throw new GoogleApiError(`freeBusy calendar error: ${calErrors[0]?.reason ?? 'unknown'}`, 400);
        }
        for (const b of /** @type {any} */ (cal).busy ?? []) {
          const start = Date.parse(b.start);
          const end = Date.parse(b.end);
          if (Number.isFinite(start) && Number.isFinite(end)) busy.push({ start, end });
        }
      }
      return busy;
    },

    /**
     * Lists events (all pages, capped).
     * @param {{ calendarId: string, timeMin?: string, timeMax?: string, privateExtendedProperty?: string[], singleEvents?: boolean, showDeleted?: boolean }} opts
     * @returns {Promise<any[]>}
     */
    async listEvents({ calendarId, timeMin, timeMax, privateExtendedProperty, singleEvents, showDeleted }) {
      const items = [];
      let pageToken;
      for (let page = 0; page < MAX_PAGES; page++) {
        const json = await request('events.list', 'GET', calendarPath(calendarId), {
          query: {
            timeMin,
            timeMax,
            privateExtendedProperty,
            singleEvents: singleEvents ? 'true' : undefined,
            showDeleted: showDeleted ? 'true' : undefined,
            maxResults: 250,
            pageToken,
          },
        });
        items.push(...(json.items ?? []));
        if (!json.nextPageToken) break;
        pageToken = json.nextPageToken;
      }
      return items;
    },

    /** @param {string} calendarId @param {string} eventId */
    getEvent(calendarId, eventId) {
      return request('events.get', 'GET', `${calendarPath(calendarId)}/${encodeURIComponent(eventId)}`);
    },

    /**
     * @param {string} calendarId
     * @param {Record<string, unknown>} event
     * @param {{ sendUpdates?: 'all' | 'externalOnly' | 'none' }} [opts]
     */
    insertEvent(calendarId, event, { sendUpdates = 'all' } = {}) {
      return request('events.insert', 'POST', calendarPath(calendarId), {
        query: { conferenceDataVersion: 1, sendUpdates },
        body: event,
      });
    },

    /**
     * @param {string} calendarId
     * @param {string} eventId
     * @param {Record<string, unknown>} patch
     * @param {{ sendUpdates?: 'all' | 'externalOnly' | 'none' }} [opts]
     */
    patchEvent(calendarId, eventId, patch, { sendUpdates = 'none' } = {}) {
      return request('events.patch', 'PATCH', `${calendarPath(calendarId)}/${encodeURIComponent(eventId)}`, {
        query: { sendUpdates },
        body: patch,
      });
    },

    /**
     * @param {string} calendarId
     * @param {string} eventId
     * @param {{ sendUpdates?: 'all' | 'externalOnly' | 'none' }} [opts]
     */
    deleteEvent(calendarId, eventId, { sendUpdates = 'all' } = {}) {
      return request('events.delete', 'DELETE', `${calendarPath(calendarId)}/${encodeURIComponent(eventId)}`, {
        query: { sendUpdates },
      });
    },
  };
}
