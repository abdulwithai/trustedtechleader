/*
 * Behavior: cookie consent and tracking. Port of src/components/Tracking.tsx and CookieSettingsButton.tsx.
 * - Google Tag Manager (GTM-MCJ562FF) with Consent Mode v2 defaults. Storage key: localStorage 'ttl_consent' ('granted' | 'denied').
 * - Banner (.consent-banner, role=dialog) shown automatically to EEA/UK/CH-like visitors (timezone based) with no stored choice
 *   and no Global Privacy Control signal. Re-opened from any element whose text is "Your privacy choices"
 *   (or [data-ttl-cookie-settings]).
 * - dataLayer events: consent_choice, generate_lead (email / booking), outbound_click, cta_click.
 * LOAD_GTM_ONLY_AFTER_CONSENT: false = the same as the Next.js source (GTM loads on every page, Consent Mode denies
 * analytics for opt-in regions until Accept). Set to true to load GTM only once analytics is granted (see behaviors.md).
 * Exposes window.ttlConsent: analyticsOn() for other behaviors; choose(), saved() and gpc() for /privacy-choices/.
 */
(function () {
  'use strict';

  var GTM_ID = 'GTM-MCJ562FF';
  var KEY = 'ttl_consent';
  var BOOK_HREF = '/book/';
  var LOAD_GTM_ONLY_AFTER_CONSENT = false;

  // EEA, UK and Switzerland: analytics and ads are denied until the visitor clicks Accept
  var OPT_IN_REGIONS = [
    'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
    'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH',
    // Territories with their own ISO codes that follow EU/UK rules
    'GI', 'JE', 'GG', 'IM', 'GP', 'MQ', 'RE', 'YT', 'GF', 'AX'
  ];

  var EUROPE_EXTRA_ZONES = [
    'Atlantic/Reykjavik', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Faroe',
    'Africa/Ceuta', 'Asia/Nicosia', 'Asia/Famagusta', 'Arctic/Longyearbyen'
  ];

  var memoryChoice = null;
  var gtmLoaded = false;
  var banner = null;
  var returnFocus = null;
  var reopened = false;

  function gtag() {
    // GTM expects the raw `arguments` object, not an array
    (window.dataLayer = window.dataLayer || []).push(arguments);
  }

  function push(name, params) {
    var item = { event: name };
    if (params) {
      for (var k in params) {
        if (Object.prototype.hasOwnProperty.call(params, k)) item[k] = params[k];
      }
    }
    (window.dataLayer = window.dataLayer || []).push(item);
  }

  function stored() {
    try {
      return localStorage.getItem(KEY) || memoryChoice;
    } catch (e) {
      return memoryChoice;
    }
  }

  function store(v) {
    memoryChoice = v;
    try {
      localStorage.setItem(KEY, v);
    } catch (e) { /* storage blocked: memory fallback only */ }
  }

  // Only analytics is ever granted. The site runs no ads, so ad_* stay denied.
  function update(granted) {
    gtag('consent', 'update', {
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
      analytics_storage: granted ? 'granted' : 'denied'
    });
  }

  function gpcOptOut() {
    try {
      return navigator.globalPrivacyControl === true;
    } catch (e) {
      return false;
    }
  }

  function appearsEurope() {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      return !tz || tz === 'UTC' || tz.indexOf('Etc/') === 0 || tz.indexOf('Europe/') === 0 ||
        EUROPE_EXTRA_ZONES.indexOf(tz) !== -1;
    } catch (e) {
      return true;
    }
  }

  function analyticsOn() {
    var saved = stored();
    if (saved) return saved === 'granted';
    if (gpcOptOut()) return false;
    return !appearsEurope();
  }

  // Our own testing: open any page with ?notrack=1 once and this browser is not counted (?notrack=0 counts it again).
  function ownBrowser() {
    try {
      var m = /[?&]notrack=([01])/.exec(location.search);
      if (m) localStorage.setItem('ttl_notrack', m[1]);
      return localStorage.getItem('ttl_notrack') === '1';
    } catch (e) {
      return false;
    }
  }

  function loadGtm() {
    if (gtmLoaded || ownBrowser()) return;
    // Only the live site is measured, not test copies.
    if (!/(^|\.)trustedtechleader\.com$/.test(location.hostname)) return;
    gtmLoaded = true;
    (window.dataLayer = window.dataLayer || []).push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(GTM_ID);
    document.head.appendChild(s);
  }

  // Runs once per page load
  function init() {
    if (window.__ttlTrackingInit) return;
    window.__ttlTrackingInit = true;
    window.dataLayer = window.dataLayer || [];

    // Regional default first: opt-in for EEA, UK and Switzerland
    gtag('consent', 'default', {
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied',
      region: OPT_IN_REGIONS, wait_for_update: 500
    });
    // Global default (everywhere else): analytics on, ads off
    gtag('consent', 'default', {
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted'
    });
    var saved = stored();
    if (saved) update(saved === 'granted');
    else if (gpcOptOut()) update(false);

    if (!LOAD_GTM_ONLY_AFTER_CONSENT || analyticsOn()) loadGtm();
  }

  function renderBannerState(node) {
    var state = node.querySelector('[data-ttl-consent-state]');
    if (!state) return;
    state.textContent = reopened ? ' Analytics appears to be ' + (analyticsOn() ? 'on' : 'off') + ' for you.' : '';
  }

  function closeBanner() {
    if (banner) {
      banner.parentNode.removeChild(banner);
      banner = null;
    }
    if (returnFocus) returnFocus.focus();
    returnFocus = null;
  }

  function choose(granted) {
    store(granted ? 'granted' : 'denied');
    update(granted);
    if (granted && LOAD_GTM_ONLY_AFTER_CONSENT) loadGtm();
    push('consent_choice', { consent: granted ? 'granted' : 'denied' });
    closeBanner();
  }

  function mountBanner() {
    var node = document.createElement('div');
    node.className = 'consent-banner';
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-modal', 'false');
    node.setAttribute('aria-labelledby', 'consent-banner-text');
    node.tabIndex = -1;
    node.innerHTML =
      '<p id="consent-banner-text">' +
      'We use analytics cookies to understand how the site is used. You can accept or decline.' +
      '<span data-ttl-consent-state></span> ' +
      '<a href="/privacy-choices/">What this means</a>' +
      '</p>' +
      '<div class="consent-actions">' +
      '<button type="button" class="consent-btn" data-ttl-consent="deny">Decline</button>' +
      '<button type="button" class="consent-btn consent-btn--primary" data-ttl-consent="grant">Accept</button>' +
      '</div>';
    node.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && reopened) closeBanner();
    });
    node.querySelector('[data-ttl-consent="deny"]').addEventListener('click', function () { choose(false); });
    node.querySelector('[data-ttl-consent="grant"]').addEventListener('click', function () { choose(true); });
    renderBannerState(node);
    document.body.appendChild(node);
    banner = node;
    return node;
  }

  // Footer control: reopen the banner so the visitor can change or opt out of analytics
  function reopen() {
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    reopened = true;
    var node = banner || mountBanner();
    renderBannerState(node);
    node.focus();
  }

  function onClick(e) {
    var t = e.target;
    var a = t && t.closest ? t.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    // Drop the screen-reader-only "(opens in a new tab)" suffix before taking the text
    var text = (a.textContent || '')
      .replace(/\(opens in a new tab\)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    var base = { link_text: text, link_url: href, page_path: location.pathname };
    if (href.toLowerCase().indexOf('mailto:') === 0) {
      push('generate_lead', mergeObj({ method: 'email' }, base));
    } else if (href.indexOf(BOOK_HREF) === 0) {
      push('generate_lead', mergeObj({ method: 'booking' }, base));
    } else if (/^https?:\/\//.test(href) && a.hostname !== location.hostname) {
      push('outbound_click', base);
    } else if (a.classList.contains('btn')) {
      push('cta_click', base);
    }
  }

  function mergeObj(first, second) {
    var out = {};
    var k;
    for (k in first) if (Object.prototype.hasOwnProperty.call(first, k)) out[k] = first[k];
    for (k in second) if (Object.prototype.hasOwnProperty.call(second, k)) out[k] = second[k];
    return out;
  }

  function wire() {
    init();
    window.ttlConsent = { analyticsOn: analyticsOn, choose: choose, saved: stored, gpc: gpcOptOut };

    if (!stored() && !gpcOptOut() && appearsEurope()) mountBanner();

    document.addEventListener('click', onClick);
    window.addEventListener('ttl:cookie-settings', reopen);

    // Footer "Your privacy choices" button(s): matched by data attribute or by their visible text.
    var buttons = document.querySelectorAll('button[data-ttl-cookie-settings], button');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (b.hasAttribute('data-ttl-cookie-settings') || b.textContent.trim() === 'Your privacy choices') {
        b.addEventListener('click', function () {
          window.dispatchEvent(new Event('ttl:cookie-settings'));
        });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wire);
  } else {
    wire();
  }
})();
