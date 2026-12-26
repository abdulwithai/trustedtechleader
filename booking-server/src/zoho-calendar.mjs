import { callTitle } from './call-types.mjs';
/**
 * Zoho Calendar API client: events (create, update, delete) and free/busy.
 *
 * Endpoints (see README "Zoho Calendar sync" for the scopes):
 *   POST   /api/v1/calendars/{calendar_uid}/events?eventdata=<json>          ZohoCalendar.event.CREATE
 *   PUT    /api/v1/calendars/{calendar_uid}/events/{event_uid}?eventdata=    ZohoCalendar.event.UPDATE (or .ALL)
 *   DELETE /api/v1/calendars/{calendar_uid}/events/{event_uid}               ZohoCalendar.event.DELETE (or .ALL)
 *   GET    /api/v1/calendars                                                 ZohoCalendar.calendar.READ
 *   GET    /api/v1/calendars/freebusy?uemail=&sdate=&edate=&ftype=eventbased ZohoCalendar.freebusy.READ (or .ALL)
 *
 * Errors are ZohoCalendarError with a stable `code`, plus `status` and (for scope problems) `scope`.
 * They never contain personal data, tokens or response bodies.
 *
 * @param {{
 *   auth: { getAccessToken: () => Promise<string>, invalidate: () => void },
 *   apiUrl?: string, calendarUid?: string, ownerEmail?: string,
 *   fetchImpl?: typeof fetch, timeoutMs?: number, log?: { warn: Function, error: Function }
 * }} options
 */
const DAY_MS = 86_400_000;
/** Longest free/busy window sent in one request (Zoho rejects about 30 days or more with HTTP 400). */
const FREEBUSY_CHUNK_MS = 20 * DAY_MS;
const DEFAULT_API_URL = 'https://calendar.zoho.com';
const DEFAULT_TIMEOUT_MS = 10_000;
/**
 * Descriptions are sent URL-encoded inside the query string, so keep them short. Booking ID and Source come first,
 * the visitor's need text last, so a cut only ever removes the end of the need text.
 */
const DESCRIPTION_MAX = 1200;
const ATTRIBUTION_MAX = 300;
const TITLE_MAX = 200;
const REMINDER_MINUTES = 15;

export const ZOHO_SCOPES = {
  calendarRead: 'ZohoCalendar.calendar.READ',
  create: 'ZohoCalendar.event.CREATE',
  /** Needed to read a fresh etag (GET event). ZohoCalendar.event.ALL also covers it. */
  eventRead: 'ZohoCalendar.event.READ',
  update: 'ZohoCalendar.event.UPDATE',
  delete: 'ZohoCalendar.event.DELETE',
  freebusy: 'ZohoCalendar.freebusy.READ',
};

/** Zoho error codes that mean the token lacks the scope for the call. */
const SCOPE_CODES = new Set(['OAUTH_SCOPE_MISMATCH', 'INVALID_OAUTHSCOPE']);
/** Zoho error codes that mean the access token itself is no longer valid. */
const TOKEN_CODES = new Set(['INVALID_OAUTHTOKEN']);
/** ZOHO_MEETING_LINKS: conference type that makes Zoho attach a Zoho Meeting to the event. */
const MEETING_CONFERENCE = 'zmeeting';
/** Hosts a Zoho Meeting guest link may come from. The host-only "meeting start" URL is never used. */
const MEETING_HOSTS = new Set(['meet.zoho.com', 'meeting.zoho.com']);
/**
 * Path segments (or dash/underscore-separated words in a segment) that mark a host-only start or host URL, such as
 * /start/..., /meeting-start/..., /startmeeting/..., /host/... Those must never reach a visitor as a join link.
 */
const START_WORD = /(^|[-_])(start|host)([-_]|$)|^(startmeeting|meetingstart|hostmeeting)$/i;
/** Query parameters that switch a join URL into host or start mode (for example ?action=start). */
const START_QUERY = /(^|&)(action|mode|type|role)=(start|host)(&|$)/i;

/** True for a path or query that looks like a host or start URL rather than a guest join link. */
function looksLikeStartUrl(url) {
  if (url.pathname.split('/').some((segment) => START_WORD.test(segment))) return true;
  return START_QUERY.test(url.search.replace(/^\?/, ''));
}

export class ZohoCalendarError extends Error {
  /**
   * @param {string} code stable code, e.g. zoho_scope_missing, zoho_unauthorized, zoho_http_error
   * @param {{ status?: number, scope?: string, zohoCode?: string }} [details]
   */
  constructor(code, { status = 0, scope, zohoCode } = {}) {
    const parts = [code];
    if (status) parts.push(`HTTP ${status}`);
    if (scope) parts.push(`needs ${scope}`);
    super(`Zoho Calendar error: ${parts.join(', ')}`);
    this.name = 'ZohoCalendarError';
    this.code = code;
    this.status = status;
    this.scope = scope;
    this.zohoCode = zohoCode;
  }
}

/** @param {number} ms  yyyyMMdd'T'HHmmss'Z' in UTC, e.g. 20261205T143000Z */
export function toZohoUtc(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/** @param {string} value yyyyMMdd'T'HHmmss'Z' -> epoch ms, or NaN */
export function parseZohoUtc(value) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(String(value ?? ''));
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

/** Single line, trimmed, capped. Visitor text never gets to add lines or fields to the event. */
function clean(value, max) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
}

/** Attribution line for the owner, from the booking source (owner-only data). */
export function formatAttribution(source) {
  if (!source || typeof source !== 'object') return '';
  const parts = [];
  if (source.from) parts.push(`from=${source.from}`);
  if (source.ref) parts.push(`ref=${source.ref}`);
  if (source.utm?.source) parts.push(`utm_source=${source.utm.source}`);
  if (source.utm?.campaign) parts.push(`utm_campaign=${source.utm.campaign}`);
  return parts.join(' ');
}

/**
 * Guest join link of the Zoho Meeting attached to an event: conference_data.meetingdata.meeting_link, else copyLink.
 * Accepted only as https on a Zoho Meeting host; anything else gives null.
 * @param {any} event one event object from a Zoho response
 * @returns {string | null}
 */
export function zohoMeetingLinkFrom(event) {
  const conference = event?.conference_data;
  const candidates = [conference?.meetingdata?.meeting_link, conference?.meetingdata?.copyLink, conference?.copyLink];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    let url;
    try {
      url = new URL(candidate.trim());
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' || !MEETING_HOSTS.has(url.hostname) || url.username || url.password || url.port) continue;
    if (looksLikeStartUrl(url)) continue;
    return url.href;
  }
  return null;
}

/**
 * Event body for POST/PUT. No attendees: the visitor gets our own .ics invite, and Zoho must not send a second one.
 * With meetingLinks, conference is "zmeeting" (the same value on create and update, so the meeting is kept).
 * @param {any} data notificationData() shape (see bookings.mjs)
 * @param {{ cancelled?: boolean, meetingLinks?: boolean }} [opts]
 */
export function buildEventBody(data, { cancelled = false, meetingLinks = false } = {}) {
  const name = clean(data.name, TITLE_MAX) || 'Visitor';
  const company = clean(data.company, TITLE_MAX);
  let title = `${callTitle(data.type)}: ${name}${company ? ` (${company})` : ''}`;
  if (cancelled) title = `CANCELLED: ${title}`;

  const meetLink = typeof data.meetLink === 'string' && /^https:\/\//.test(data.meetLink) ? data.meetLink : '';
  const attribution = clean(formatAttribution(data.source), ATTRIBUTION_MAX);
  const lines = [
    data.id ? `Booking ID: ${clean(data.id, 100)}` : null,
    attribution ? `Source: ${attribution}` : null,
    `Email: ${clean(data.email, 320) || '-'}`,
    `Company: ${clean(data.company, TITLE_MAX) || '-'}`,
    `Website: ${clean(data.website, 300) || '-'}`,
    meetLink ? `Meeting link: ${meetLink}` : null,
    '',
    'What they need help with:',
    String(data.need ?? '').trim() || '-',
  ].filter((line) => line !== null);
  const description = lines.join('\n').slice(0, DESCRIPTION_MAX);

  const body = {
    title,
    dateandtime: { start: toZohoUtc(data.startMs), end: toZohoUtc(data.endMs) },
    description,
    reminders: [{ action: 'popup', minutes: REMINDER_MINUTES }],
    transparency: 0, // busy
    // 'none' unless ZOHO_MEETING_LINKS: then Zoho attaches a Zoho Meeting (its guest link is read back by createEvent).
    conference: meetingLinks ? MEETING_CONFERENCE : 'none',
    notify_attendee: 0,
  };
  if (meetLink) body.url = meetLink;
  return body;
}

/** Zoho sometimes puts the code in `code`, `errorcode`, `error`, or one level down in `data`. Only short codes are kept. */
function extractCode(data) {
  const candidates = [data?.code, data?.errorcode, data?.errorCode, data?.error, data?.data?.errorCode, data?.data?.code];
  for (const value of candidates) {
    if (typeof value === 'string' && /^[A-Za-z_]{1,60}$/.test(value)) return value.toUpperCase();
  }
  return '';
}

async function readJson(res) {
  try {
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

/** Zoho returns { events: [ {uid, etag, ...} ] } for event calls. Tolerates a flat object too. */
function firstEvent(data) {
  return Array.isArray(data?.events) ? data.events[0] : data;
}

/**
 * @returns {{
 *   resolveCalendarUid: () => Promise<string>,
 *   createEvent: (data: any) => Promise<{ uid: string, etag: string }>,
 *   getEvent: (uid: string) => Promise<{ uid: string, etag: string }>,
 *   updateEvent: (uid: string, etag: string, data: any, opts?: { cancelled?: boolean }) => Promise<{ uid: string, etag: string }>,
 *   deleteEvent: (uid: string, etag: string) => Promise<void>,
 *   listBusy: (fromMs: number, toMs: number) => Promise<{ start: number, end: number }[]>,
 * }}
 */
/**
 * Event uid as a URL path segment. Zoho uids look like "<hex>@zoho.com"; verified live (2026-12-05) that
 * Zoho answers 404 when the "@" is percent-encoded and 200 when it is left as is. Everything else is still encoded.
 * @param {string} uid
 */
export function eventPath(uid) {
  return encodeURIComponent(uid).replace(/%40/g, "@");
}

export function createZohoCalendar({
  auth,
  apiUrl = DEFAULT_API_URL,
  calendarUid,
  ownerEmail,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  log = null,
}) {
  if (!auth || typeof auth.getAccessToken !== 'function') throw new Error('Zoho Calendar needs an auth helper');
  const base = apiUrl.replace(/\/+$/, '');
  /** @type {Promise<string> | null} */
  let uidPromise = null;

  /**
   * One API call with at most one retry after a 401 (token refreshed). Scope problems never retry.
   * @param {{ method: string, path: string, query?: Record<string, string>, scope: string, etag?: string }} req
   */
  async function call({ method, path, query, scope, etag }) {
    const url = new URL(`${base}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);

    for (let attempt = 0; ; attempt += 1) {
      const token = await auth.getAccessToken();
      /** @type {Record<string, string>} */
      const headers = { authorization: `Zoho-oauthtoken ${token}`, accept: 'application/json' };
      if (etag !== undefined) headers.etag = String(etag);

      let res;
      try {
        res = await fetchImpl(url.toString(), { method, headers, signal: AbortSignal.timeout(timeoutMs) });
      } catch {
        // The underlying error is dropped: it can carry the URL with query data.
        throw new ZohoCalendarError('zoho_network');
      }
      const data = await readJson(res);
      const zohoCode = extractCode(data);

      if (SCOPE_CODES.has(zohoCode)) throw new ZohoCalendarError('zoho_scope_missing', { status: res.status, scope, zohoCode });
      if (res.status === 401 || TOKEN_CODES.has(zohoCode)) {
        auth.invalidate();
        if (attempt === 0) continue;
        throw new ZohoCalendarError('zoho_unauthorized', { status: res.status, zohoCode });
      }
      if (!res.ok) throw new ZohoCalendarError('zoho_http_error', { status: res.status, zohoCode });
      return data;
    }
  }

  async function lookupDefaultCalendar() {
    const data = await call({ method: 'GET', path: '/api/v1/calendars', scope: ZOHO_SCOPES.calendarRead });
    const list = (Array.isArray(data?.calendars) ? data.calendars : []).filter((c) => typeof c?.uid === 'string' && c.uid);
    const chosen = list.find((c) => c.isdefault === true || c.isdefault === 'true') ?? list[0];
    if (!chosen) throw new ZohoCalendarError('zoho_no_calendar');
    return chosen.uid;
  }

  /** Configured uid, else the default calendar (cached). A failed lookup is not cached. */
  function resolveCalendarUid() {
    if (calendarUid) return Promise.resolve(calendarUid);
    uidPromise ??= lookupDefaultCalendar().catch((err) => {
      uidPromise = null;
      throw err;
    });
    return uidPromise;
  }

  /**
   * One free/busy request. The window is padded by a day on each side because Zoho reads sdate/edate without a
   * zone; the caller's own filtering handles the extra time.
   * @returns {Promise<{ start: number, end: number }[]>}
   */
  async function busyWindow(fromMs, toMs) {
    const data = await call({
      method: 'GET',
      path: '/api/v1/calendars/freebusy',
      query: {
        uemail: ownerEmail,
        sdate: toZohoUtc(fromMs - DAY_MS).slice(0, -1),
        edate: toZohoUtc(toMs + DAY_MS).slice(0, -1),
        ftype: 'eventbased',
      },
      scope: ZOHO_SCOPES.freebusy,
    });
    const items = Array.isArray(data?.freebusy) ? data.freebusy : [];
    return items
      .filter((item) => item && (item.fbtype === undefined || item.fbtype === 'busy'))
      .map((item) => ({ start: parseZohoUtc(item.startTime), end: parseZohoUtc(item.endTime) }))
      .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start);
  }

  return {
    resolveCalendarUid,

    /**
     * With opts.meetingLinks the result also has meetLink (a Zoho Meeting guest link, or null when Zoho gave none
     * that passes zohoMeetingLinkFrom).
     * @returns {Promise<{ uid: string, etag: string, meetLink?: string | null }>}
     */
    async createEvent(data, opts = {}) {
      const cal = await resolveCalendarUid();
      const res = await call({
        method: 'POST',
        path: `/api/v1/calendars/${encodeURIComponent(cal)}/events`,
        query: { eventdata: JSON.stringify(buildEventBody(data, { meetingLinks: Boolean(opts.meetingLinks) })) },
        scope: ZOHO_SCOPES.create,
      });
      const ev = firstEvent(res);
      if (typeof ev?.uid !== 'string' || ev.etag === undefined || ev.etag === null) {
        throw new ZohoCalendarError('zoho_bad_response');
      }
      const created = { uid: ev.uid, etag: String(ev.etag) };
      return opts.meetingLinks ? { ...created, meetLink: zohoMeetingLinkFrom(ev) } : created;
    },

    /**
     * Full event body is sent (Zoho requires dateandtime and etag on update).
     * @returns {Promise<{ uid: string, etag: string }>}
     */
    async updateEvent(uid, etag, data, opts = {}) {
      const cal = await resolveCalendarUid();
      const body = { ...buildEventBody(data, opts), etag: String(etag) };
      const res = await call({
        method: 'PUT',
        path: `/api/v1/calendars/${encodeURIComponent(cal)}/events/${eventPath(uid)}`,
        query: { eventdata: JSON.stringify(body) },
        scope: ZOHO_SCOPES.update,
        etag: String(etag),
      });
      const ev = firstEvent(res);
      return { uid, etag: String(ev?.etag ?? etag) };
    },

    /**
     * Current etag of one event (GET /api/v1/calendars/{cuid}/events/{euid}, response { events: [ {uid, etag} ] }).
     * Used to retry an update or delete after a stale etag. See https://www.zoho.com/calendar/help/api/get-event-details.html
     * @returns {Promise<{ uid: string, etag: string }>}
     */
    async getEvent(uid) {
      const cal = await resolveCalendarUid();
      const res = await call({
        method: 'GET',
        path: `/api/v1/calendars/${encodeURIComponent(cal)}/events/${eventPath(uid)}`,
        scope: ZOHO_SCOPES.eventRead,
      });
      const ev = firstEvent(res);
      if (typeof ev?.uid !== 'string' || ev.etag === undefined || ev.etag === null) {
        throw new ZohoCalendarError('zoho_bad_response');
      }
      return { uid: ev.uid, etag: String(ev.etag) };
    },

    /** @returns {Promise<void>} */
    async deleteEvent(uid, etag) {
      const cal = await resolveCalendarUid();
      await call({
        method: 'DELETE',
        path: `/api/v1/calendars/${encodeURIComponent(cal)}/events/${eventPath(uid)}`,
        scope: ZOHO_SCOPES.delete,
        etag: String(etag),
      });
    },

    /**
     * Busy intervals of the owner (all their calendars). The window is padded by a day on each side because
     * Zoho reads sdate/edate without a zone; the caller's own filtering handles the extra time.
     * @returns {Promise<{ start: number, end: number }[]>}
     */
    async listBusy(fromMs, toMs) {
      if (!ownerEmail) throw new ZohoCalendarError('zoho_config');
      // Zoho answers HTTP 400 for windows of about 30 days or more (verified live 2026-12-05: 28 days ok, 31 failed).
      // A month view plus padding is longer than that, so long ranges are read in chunks and merged.
      /** @type {{ start: number, end: number }[]} */
      const out = [];
      let from = fromMs;
      do {
        const to = Math.min(toMs, from + FREEBUSY_CHUNK_MS);
        out.push(...(await busyWindow(from, to)));
        from = to;
      } while (from < toMs);
      return out;
    },
  };
}

/**
 * Store wrapper: file bookings plus Zoho busy times (60 s cache). Zoho failures fall back to file-only busy
 * and warn at most once every 10 minutes. Everything except listBusy and invalidate is delegated unchanged.
 *
 * - listBusy with opts.excludeId (reschedule and the reschedule picker) drops the Zoho busy intervals that lie
 *   inside that booking's own stored [startMs, endMs]: that is its own Zoho event, not a conflict.
 * - invalidate() drops the cache. The booking service calls it after every book, reschedule and cancel, so the
 *   next slot query sees the change. A fetch that was in flight during an invalidate is not cached.
 * @param {any} store file store
 * @param {{ calendar: ReturnType<typeof createZohoCalendar>, log: { warn: Function }, now?: () => number, ttlMs?: number, warnEveryMs?: number }} options
 */
export function withZohoBusy(store, { calendar, log, now = Date.now, ttlMs = 60_000, warnEveryMs = 600_000 }) {
  /** @type {Map<string, { at: number, busy: { start: number, end: number }[] | null }>} */
  const cache = new Map();
  let lastWarnAt = Number.NEGATIVE_INFINITY;
  let generation = 0;

  async function zohoBusy(fromMs, toMs) {
    const key = `${fromMs}:${toMs}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.busy;
    const startedAt = generation;
    let busy = null;
    try {
      busy = await calendar.listBusy(fromMs, toMs);
    } catch (err) {
      if (now() - lastWarnAt >= warnEveryMs) {
        lastWarnAt = now();
        log.warn(`Zoho busy times unavailable; using file bookings only (${err?.code ?? 'error'})`);
      }
    }
    if (startedAt !== generation) return busy; // a booking changed while this was in flight: do not cache it
    if (cache.size >= 100) cache.clear();
    cache.set(key, { at: now(), busy });
    return busy;
  }

  return {
    ...store,
    /** Drops cached Zoho busy times. */
    invalidate() {
      generation += 1;
      cache.clear();
    },
    async listBusy(fromMs, toMs, opts = {}) {
      const local = await store.listBusy(fromMs, toMs, opts);
      const remote = await zohoBusy(fromMs, toMs);
      if (!remote) return local;
      const own = opts.excludeId ? await store.findById(opts.excludeId) : null;
      const ownStart = own?.startMs;
      const ownEnd = own?.endMs;
      const kept = Number.isFinite(ownStart) && Number.isFinite(ownEnd)
        ? remote.filter((b) => !(b.start >= ownStart && b.end <= ownEnd))
        : remote;
      return [...local, ...kept];
    },
  };
}
