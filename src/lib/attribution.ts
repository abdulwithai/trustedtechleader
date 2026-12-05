/**
 * Visitor attribution for booking requests: the page the visitor came from, the pages they viewed in
 * this browser session, and campaign tags (utm_*, click id, and the booking link's from and ref tags).
 * One record per session in sessionStorage. Nothing is recorded or sent when analytics is opted out
 * (same rule as the consent banner, see analyticsOn).
 * Only browser code calls these functions; nothing here touches window at module scope.
 */
import { analyticsOn } from '@/components/Tracking';
import type { BookSource } from '@/components/booking/api';
import { SITE } from '@/lib/site';

const KEY = 'ttl_attr';
const BOOK_PATH = '/book/';
const PAGES_MAX = 10;
const PATH_MAX = 200;
const UTM_MAX = 100;
const UTM_KEYS = ['source', 'medium', 'campaign', 'term', 'content'] as const;
const TAG_MAX = 100;
const CLICK_IDS = ['gclid', 'fbclid', 'msclkid'] as const;

type Utm = NonNullable<BookSource['utm']>;
type ClickId = NonNullable<BookSource['clickId']>;

/** BookSource plus the booking link's own tags: from (where the link was placed) and ref (campaign or partner). */
type TrackedSource = BookSource & { from?: string; ref?: string };

type Stored = {
  landing: string;
  referrer: string;
  utm: Utm;
  clickId: ClickId;
  from?: string;
  ref?: string;
  pages: string[];
};

/** Campaign tracking carried by one URL. */
type Tracking = { utm: Utm; clickId: ClickId; from: string; ref: string };

// Fallback when sessionStorage is blocked: the record then lasts for this page load only
let memory: Stored | null = null;

function load(): Stored | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const value = JSON.parse(raw) as Stored;
      if (value && Array.isArray(value.pages)) return value;
    }
  } catch {
    /* storage blocked or corrupt: fall back to memory */
  }
  return memory;
}

function save(value: Stored) {
  memory = value;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* storage blocked: memory fallback only */
  }
}

function clear() {
  memory = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
}

/** Removes control characters, trims and cuts to `max` characters. */
function trimmed(value: string | null | undefined, max: number): string {
  return (value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
}

/** Main site or the current host: same site, so not an external referrer. */
function isOwnHost(host: string): boolean {
  const own = [new URL(SITE.url).hostname, window.location.hostname];
  return own.some((name) => host === name || host.endsWith(`.${name}`));
}

/** Origin and path of an external referrer. Query and hash are dropped; same-site referrers give ''. */
function referrerFrom(): string {
  try {
    const ref = document.referrer;
    if (!ref) return '';
    const url = new URL(ref);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    if (isOwnHost(url.hostname)) return '';
    return trimmed(`${url.origin}${url.pathname}`, PATH_MAX);
  } catch {
    return '';
  }
}

/** utm_source, utm_medium, utm_campaign, utm_term, utm_content. Only non-empty values are kept. */
function utmFrom(search: string): Utm {
  const params = new URLSearchParams(search);
  const utm: Utm = {};
  for (const key of UTM_KEYS) {
    const value = trimmed(params.get(`utm_${key}`), UTM_MAX);
    if (value) utm[key] = value;
  }
  return utm;
}

/** Name of the ad click id present in the link (gclid, fbclid, msclkid). Its value is never read. */
function clickIdFrom(search: string): ClickId {
  const params = new URLSearchParams(search);
  return CLICK_IDS.find((name) => params.get(name)) ?? '';
}

/** Booking-link tags from ?from= and ?ref=, trimmed and capped. Empty when absent. */
function tagFrom(search: string, key: 'from' | 'ref'): string {
  return trimmed(new URLSearchParams(search).get(key), TAG_MAX);
}

/** All tracking in one URL: utm_*, click id, from and ref. */
function trackingFrom(search: string): Tracking {
  return { utm: utmFrom(search), clickId: clickIdFrom(search), from: tagFrom(search, 'from'), ref: tagFrom(search, 'ref') };
}

function hasTracking(tracking: Tracking): boolean {
  return Boolean(tracking.from || tracking.ref || tracking.clickId || Object.keys(tracking.utm).length);
}

/**
 * Merges the tracking from a later URL into the record, field by field. Only what the URL carries changes:
 * a later utm_medium keeps an earlier utm_source, and a later gclid never wipes an earlier campaign.
 */
function mergeTracking(current: Stored, tracking: Tracking): void {
  const utm: Utm = { ...current.utm };
  for (const key of UTM_KEYS) {
    const value = tracking.utm[key];
    if (value) utm[key] = value;
  }
  current.utm = utm;
  if (tracking.clickId) current.clickId = tracking.clickId;
  if (tracking.from) current.from = tracking.from;
  if (tracking.ref) current.ref = tracking.ref;
}

/** Starts a record: the landing page, the external referrer and the tags of the first URL. */
function newRecord(path: string, tracking: Tracking): Stored {
  return {
    landing: path,
    referrer: referrerFrom(),
    utm: tracking.utm,
    clickId: tracking.clickId,
    from: tracking.from,
    ref: tracking.ref,
    pages: [],
  };
}

/**
 * Called on every route change. The first call starts the session record (landing page, referrer,
 * campaign tags); each later call appends the page. A URL that carries tracking (for example a direct
 * link to /book/?from=...) updates only the tags it carries, so the newest value wins per field.
 * Clears any earlier record when opted out.
 */
export function recordPageView(pathname: string, search: string): void {
  try {
    if (!analyticsOn()) {
      clear();
      return;
    }
    const path = trimmed(pathname, PATH_MAX);
    if (!path) return;
    const tracking = trackingFrom(search);
    const current: Stored = load() ?? newRecord(path, tracking);
    if (hasTracking(tracking)) mergeTracking(current, tracking);
    if (current.pages[current.pages.length - 1] !== path) {
      current.pages = [...current.pages, path].slice(-PAGES_MAX);
    }
    save(current);
  } catch {
    /* attribution is optional: never break the page */
  }
}

/**
 * Attribution to send with a booking, or undefined when analytics is opted out or nothing was recorded.
 * bookFrom is the page viewed just before the booking page ('' when there is none).
 */
export function getAttribution(): TrackedSource | undefined {
  try {
    if (!analyticsOn()) return undefined;
    const current = load();
    if (!current) return undefined;
    const at = current.pages.lastIndexOf(BOOK_PATH);
    return {
      landing: current.landing,
      referrer: current.referrer,
      bookFrom: at > 0 ? current.pages[at - 1] : '',
      utm: current.utm,
      clickId: current.clickId,
      pages: current.pages,
      ...(current.from ? { from: current.from } : {}),
      ...(current.ref ? { ref: current.ref } : {}),
    };
  } catch {
    return undefined;
  }
}
