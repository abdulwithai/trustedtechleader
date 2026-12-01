'use client';

/* Google Tag Manager loader with Consent Mode v2, a consent banner and click events.
   GA4 and all tags are configured inside GTM (see tracking/README.md). */
import { useEffect, useRef, useState } from 'react';
import { SITE } from '@/lib/site';

const GTM_ID = 'GTM-MCJ562FF';
const KEY = 'ttl_consent';

// EEA, UK and Switzerland: analytics and ads are denied until the visitor clicks Accept
const OPT_IN_REGIONS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH',
  // Territories with their own ISO codes that follow EU/UK rules
  'GI', 'JE', 'GG', 'IM', 'GP', 'MQ', 'RE', 'YT', 'GF', 'AX',
];

type TrackingWindow = Window & { dataLayer?: unknown[]; __ttlTrackingInit?: boolean };
type Params = Record<string, unknown>;

function w(): TrackingWindow {
  return window as TrackingWindow;
}

function gtag(..._args: unknown[]) {
  // GTM expects the raw `arguments` object, not an array
  // eslint-disable-next-line prefer-rest-params
  (w().dataLayer = w().dataLayer || []).push(arguments);
}

function push(name: string, params?: Params) {
  (w().dataLayer = w().dataLayer || []).push({ event: name, ...params });
}

// In-memory fallback so a choice still holds for this page view when storage is blocked
let memoryChoice: string | null = null;

function stored(): string | null {
  try { return localStorage.getItem(KEY) || memoryChoice; } catch { return memoryChoice; }
}

function store(v: string) {
  memoryChoice = v;
  try { localStorage.setItem(KEY, v); } catch { /* storage blocked: memory fallback only */ }
}

// Only analytics is ever granted. The site runs no ads, so ad_* stay denied (no sale/sharing for US state laws).
function update(granted: boolean) {
  gtag('consent', 'update', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    analytics_storage: granted ? 'granted' : 'denied',
  });
}

// Global Privacy Control: a browser opt-out signal, read without relying on DOM lib typings
function gpcOptOut(): boolean {
  try {
    return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
  } catch { return false; }
}

// Opt-in banner audience. Google applies the regional default by IP; the page cannot see that,
// so it uses the timezone. UTC/unknown zones (VPNs, privacy browsers) also get the banner: fails safe.
const EUROPE_EXTRA_ZONES = [
  'Atlantic/Reykjavik', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Faroe',
  'Africa/Ceuta', 'Asia/Nicosia', 'Asia/Famagusta', 'Arctic/Longyearbyen',
];
function appearsEurope(): boolean {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    return !tz || tz === 'UTC' || tz.indexOf('Etc/') === 0 || tz.indexOf('Europe/') === 0 || EUROPE_EXTRA_ZONES.indexOf(tz) !== -1;
  } catch { return true; }
}

// Best guess of the visitor's current analytics state, shown when the banner is reopened
export function analyticsOn(): boolean {
  const saved = stored();
  if (saved) return saved === 'granted';
  if (gpcOptOut()) return false;
  return !appearsEurope();
}

// Runs once per page load (not per mount or strict-mode re-run)
function init() {
  const win = w();
  if (win.__ttlTrackingInit) return;
  win.__ttlTrackingInit = true;
  win.dataLayer = win.dataLayer || [];

  // Regional default first: opt-in for EEA, UK and Switzerland
  gtag('consent', 'default', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied',
    region: OPT_IN_REGIONS, wait_for_update: 500,
  });
  // Global default (everywhere else): analytics on, ads off
  gtag('consent', 'default', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted',
  });
  const saved = stored();
  if (saved) update(saved === 'granted');
  else if (gpcOptOut()) update(false);

  win.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(GTM_ID);
  document.head.appendChild(s);
}

export default function Tracking() {
  const [showBanner, setShowBanner] = useState(false);
  const [reopened, setReopened] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // Move focus into the banner when a visitor opens it from the footer (keyboard and screen-reader users)
  useEffect(() => {
    if (showBanner && reopened && bannerRef.current) bannerRef.current.focus();
  }, [showBanner, reopened]);

  useEffect(() => {
    init();
    // Automatic banner only for European visitors with no stored choice and no GPC signal
    if (!stored() && !gpcOptOut() && appearsEurope()) setShowBanner(true);

    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      const a = t && t.closest ? t.closest<HTMLAnchorElement>('a[href]') : null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      // Drop the screen-reader-only "(opens in a new tab)" suffix before taking the text
      const text = (a.textContent || '')
        .replace(/\(opens in a new tab\)/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
      const base = { link_text: text, link_url: href, page_path: location.pathname };
      if (href.toLowerCase().indexOf('mailto:') === 0) {
        push('generate_lead', { method: 'email', ...base });
      } else if (href.indexOf(SITE.bookHref) === 0) {
        push('generate_lead', { method: 'booking', ...base });
      } else if (/^https?:\/\//.test(href) && a.hostname !== location.hostname) {
        push('outbound_click', base);
      } else if (a.classList.contains('btn')) {
        push('cta_click', base);
      }
    };
    const reopen = () => {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setReopened(true);
      setShowBanner(true);
    };
    document.addEventListener('click', onClick);
    window.addEventListener('ttl:cookie-settings', reopen);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener('ttl:cookie-settings', reopen);
    };
  }, []);

  if (!showBanner) return null;

  const close = () => {
    setShowBanner(false);
    if (returnFocus.current) returnFocus.current.focus();
    returnFocus.current = null;
  };

  const choose = (granted: boolean) => {
    store(granted ? 'granted' : 'denied');
    update(granted);
    push('consent_choice', { consent: granted ? 'granted' : 'denied' });
    close();
  };

  return (
    <div
      ref={bannerRef}
      className="consent-banner"
      role="dialog"
      aria-modal="false"
      aria-labelledby="consent-banner-text"
      tabIndex={-1}
      onKeyDown={(e) => { if (e.key === 'Escape' && reopened) close(); }}
    >
      <p id="consent-banner-text">
        We use analytics cookies to understand how the site is used. You can accept or decline.
        {reopened ? <> Analytics appears to be {analyticsOn() ? 'on' : 'off'} for you.</> : null}{' '}
        <a href="/privacy/#legal-cookies">Privacy policy</a>
      </p>
      <div className="consent-actions">
        <button type="button" className="consent-btn" onClick={() => choose(false)}>Decline</button>
        <button type="button" className="consent-btn consent-btn--primary" onClick={() => choose(true)}>Accept</button>
      </div>
    </div>
  );
}
