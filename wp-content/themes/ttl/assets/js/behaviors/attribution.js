/*
 * Behavior: visitor attribution. Port of src/components/AttributionTracker.tsx and src/lib/attribution.ts.
 * One JSON record per browser session in sessionStorage key 'ttl_attr', written on every page view:
 *   { landing, referrer, utm: {source?, medium?, campaign?, term?, content?}, clickId: ''|'gclid'|'fbclid'|'msclkid',
 *     from: '', ref: '', pages: [paths, max 10] }
 * (from / ref are only added to the record when a URL carries them; the first record also stores them as '').
 * Nothing is recorded when analytics is opted out. Same rule as consent.js (kept in sync by hand, see behaviors.md).
 * Exposes window.ttlAttribution.getAttribution() for phase 2 (booking). Returns undefined when nothing is recorded.
 * Self-contained: does not depend on consent.js.
 */
(function () {
  'use strict';

  var KEY = 'ttl_attr';
  var CONSENT_KEY = 'ttl_consent';
  var SITE_HOST = 'trustedtechleader.com';
  var BOOK_PATH = '/book/';
  var PAGES_MAX = 10;
  var PATH_MAX = 200;
  var UTM_MAX = 100;
  var UTM_KEYS = ['source', 'medium', 'campaign', 'term', 'content'];
  var TAG_MAX = 100;
  var CLICK_IDS = ['gclid', 'fbclid', 'msclkid'];
  var EUROPE_EXTRA_ZONES = [
    'Atlantic/Reykjavik', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Faroe',
    'Africa/Ceuta', 'Asia/Nicosia', 'Asia/Famagusta', 'Arctic/Longyearbyen'
  ];

  // Fallback when sessionStorage is blocked: the record then lasts for this page load only
  var memory = null;

  /* ---- consent rule (same as consent.js) ---- */
  function consentStored() {
    try {
      return localStorage.getItem(CONSENT_KEY) || null;
    } catch (e) {
      return null;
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
    var saved = consentStored();
    if (saved) return saved === 'granted';
    try {
      if (navigator.globalPrivacyControl === true) return false;
    } catch (e) { /* ignore */ }
    return !appearsEurope();
  }

  /* ---- storage ---- */
  function load() {
    try {
      var raw = sessionStorage.getItem(KEY);
      if (raw) {
        var value = JSON.parse(raw);
        if (value && Array.isArray(value.pages)) return value;
      }
    } catch (e) { /* storage blocked or corrupt: fall back to memory */ }
    return memory;
  }

  function save(value) {
    memory = value;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(value));
    } catch (e) { /* memory fallback only */ }
  }

  function clear() {
    memory = null;
    try {
      sessionStorage.removeItem(KEY);
    } catch (e) { /* nothing stored */ }
  }

  /* ---- parsing ---- */
  /* Removes control characters, trims and cuts to max characters. */
  function trimmed(value, max) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
  }

  /* Main site or the current host: same site, so not an external referrer. */
  function isOwnHost(host) {
    var own = [SITE_HOST, window.location.hostname];
    for (var i = 0; i < own.length; i++) {
      if (host === own[i] || host.slice(-(own[i].length + 1)) === '.' + own[i]) return true;
    }
    return false;
  }

  /* Origin and path of an external referrer. Query and hash are dropped; same-site referrers give ''. */
  function referrerFrom() {
    try {
      var ref = document.referrer;
      if (!ref) return '';
      var url = new URL(ref);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      if (isOwnHost(url.hostname)) return '';
      return trimmed(url.origin + url.pathname, PATH_MAX);
    } catch (e) {
      return '';
    }
  }

  function utmFrom(search) {
    var params = new URLSearchParams(search);
    var utm = {};
    for (var i = 0; i < UTM_KEYS.length; i++) {
      var key = UTM_KEYS[i];
      var value = trimmed(params.get('utm_' + key), UTM_MAX);
      if (value) utm[key] = value;
    }
    return utm;
  }

  /* Name of the ad click id present in the link. Its value is never read. */
  function clickIdFrom(search) {
    var params = new URLSearchParams(search);
    for (var i = 0; i < CLICK_IDS.length; i++) {
      if (params.get(CLICK_IDS[i])) return CLICK_IDS[i];
    }
    return '';
  }

  function tagFrom(search, key) {
    return trimmed(new URLSearchParams(search).get(key), TAG_MAX);
  }

  function trackingFrom(search) {
    return {
      utm: utmFrom(search),
      clickId: clickIdFrom(search),
      from: tagFrom(search, 'from'),
      ref: tagFrom(search, 'ref')
    };
  }

  function hasTracking(tracking) {
    return Boolean(tracking.from || tracking.ref || tracking.clickId || Object.keys(tracking.utm).length);
  }

  /* Merges the tracking from a later URL field by field: only what the URL carries changes. */
  function mergeTracking(current, tracking) {
    var utm = {};
    var k;
    for (k in current.utm) if (Object.prototype.hasOwnProperty.call(current.utm, k)) utm[k] = current.utm[k];
    for (var i = 0; i < UTM_KEYS.length; i++) {
      var key = UTM_KEYS[i];
      if (tracking.utm[key]) utm[key] = tracking.utm[key];
    }
    current.utm = utm;
    if (tracking.clickId) current.clickId = tracking.clickId;
    if (tracking.from) current.from = tracking.from;
    if (tracking.ref) current.ref = tracking.ref;
  }

  /* Starts a record: the landing page, the external referrer and the tags of the first URL. */
  function newRecord(path, tracking) {
    return {
      landing: path,
      referrer: referrerFrom(),
      utm: tracking.utm,
      clickId: tracking.clickId,
      from: tracking.from,
      ref: tracking.ref,
      pages: []
    };
  }

  /* Called once per page load. */
  function recordPageView(pathname, search) {
    try {
      if (!analyticsOn()) {
        clear();
        return;
      }
      var path = trimmed(pathname, PATH_MAX);
      if (!path) return;
      var tracking = trackingFrom(search);
      var current = load() || newRecord(path, tracking);
      if (hasTracking(tracking)) mergeTracking(current, tracking);
      if (current.pages[current.pages.length - 1] !== path) {
        current.pages = current.pages.concat([path]).slice(-PAGES_MAX);
      }
      save(current);
    } catch (e) { /* attribution is optional: never break the page */ }
  }

  /* Attribution to send with a booking, or undefined when opted out or nothing was recorded. */
  function getAttribution() {
    try {
      if (!analyticsOn()) return undefined;
      var current = load();
      if (!current) return undefined;
      var at = current.pages.lastIndexOf(BOOK_PATH);
      var out = {
        landing: current.landing,
        referrer: current.referrer,
        bookFrom: at > 0 ? current.pages[at - 1] : '',
        utm: current.utm,
        clickId: current.clickId,
        pages: current.pages
      };
      if (current.from) out.from = current.from;
      if (current.ref) out.ref = current.ref;
      return out;
    } catch (e) {
      return undefined;
    }
  }

  window.ttlAttribution = { getAttribution: getAttribution, recordPageView: recordPageView };

  function run() {
    recordPageView(window.location.pathname, window.location.search);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
