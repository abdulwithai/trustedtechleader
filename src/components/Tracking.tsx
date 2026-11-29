'use client';

/* Google Tag Manager loader with Consent Mode v2, a consent banner and click events.
   GA4 and all tags are configured inside GTM (see tracking/README.md). */
import { useEffect, useState } from 'react';
import { SITE } from '@/lib/site';

const GTM_ID = 'GTM-MCJ562FF';
const KEY = 'ttl_consent';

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

function stored(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

function store(v: string) {
  try { localStorage.setItem(KEY, v); } catch { /* ignore */ }
}

function update(granted: boolean) {
  const s = granted ? 'granted' : 'denied';
  gtag('consent', 'update', { ad_storage: s, ad_user_data: s, ad_personalization: s, analytics_storage: s });
}

// Runs once per page load (not per mount or strict-mode re-run)
function init() {
  const win = w();
  if (win.__ttlTrackingInit) return;
  win.__ttlTrackingInit = true;
  win.dataLayer = win.dataLayer || [];

  gtag('consent', 'default', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    analytics_storage: 'denied', wait_for_update: 500,
  });
  const saved = stored();
  if (saved) update(saved === 'granted');

  win.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(GTM_ID);
  document.head.appendChild(s);
}

export default function Tracking() {
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    init();
    if (!stored()) setShowBanner(true);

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
    const reopen = () => setShowBanner(true);
    document.addEventListener('click', onClick);
    window.addEventListener('ttl:cookie-settings', reopen);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener('ttl:cookie-settings', reopen);
    };
  }, []);

  if (!showBanner) return null;

  const choose = (granted: boolean) => {
    store(granted ? 'granted' : 'denied');
    update(granted);
    push('consent_choice', { consent: granted ? 'granted' : 'denied' });
    setShowBanner(false);
  };

  return (
    <div className="consent-banner" role="region" aria-label="Cookie consent">
      <p>
        We use cookies for analytics to understand how the site is used. You can accept or decline.{' '}
        <a href="/privacy/">Privacy policy</a>
      </p>
      <div className="consent-actions">
        <button type="button" className="consent-btn" onClick={() => choose(false)}>Decline</button>
        <button type="button" className="consent-btn consent-btn--primary" onClick={() => choose(true)}>Accept</button>
      </div>
    </div>
  );
}
