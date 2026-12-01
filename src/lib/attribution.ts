/**
 * Visitor attribution for booking requests: the page the visitor came from, the pages they viewed in
 * this browser session, and campaign tags. One record per session in sessionStorage. Nothing is
 * recorded or sent when analytics is opted out (same rule as the consent banner, see analyticsOn).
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
const CLICK_IDS = ['gclid', 'fbclid', 'msclkid'] as const;

type Utm = NonNullable<BookSource['utm']>;

type Stored = {
  landing: string;
  referrer: string;
  utm: Utm;
  clickId: NonNullable<BookSource['clickId']>;
  pages: string[];
};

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

/** Origin and path of an external referrer. Query and hash are dropped; same-site referrers give ''. */
function referrerFrom(): string {
  try {
    const ref = document.referrer;
    if (!ref) return '';
    const url = new URL(ref);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const site = new URL(SITE.url).hostname;
    const own = [site, window.location.hostname];
    if (own.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) return '';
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
function clickIdFrom(search: string): Stored['clickId'] {
  const params = new URLSearchParams(search);
  return CLICK_IDS.find((name) => params.get(name)) ?? '';
}

/**
 * Called on every route change. The first call starts the session record (landing page, referrer,
 * campaign tags); each later call appends the page. Clears any earlier record when opted out.
 */
export function recordPageView(pathname: string, search: string): void {
  try {
    if (!analyticsOn()) {
      clear();
      return;
    }
    const path = trimmed(pathname, PATH_MAX);
    if (!path) return;
    const current: Stored = load() ?? {
      landing: path,
      referrer: referrerFrom(),
      utm: utmFrom(search),
      clickId: clickIdFrom(search),
      pages: [],
    };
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
export function getAttribution(): BookSource | undefined {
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
    };
  } catch {
    return undefined;
  }
}
