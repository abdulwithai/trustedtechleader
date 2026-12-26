/*
 * Shared helper for the phase 2 widgets (booking, manage, contact, hosted forms, chat, unsubscribe).
 * Port of src/components/booking/api.ts and Turnstile.tsx. Loads first (behaviors are enqueued in file-name order and
 * deferred, so "api.js" runs before booking.js, chat.js, contact.js and so on).
 *
 * window.ttlApi:
 *   base                      '/api/booking' (same origin; nginx proxies it to the booking service)
 *   request(method, path, {body, headers, timeoutMs, signal})
 *                             resolves { ok, status, data, retryAfter } and never rejects for HTTP errors.
 *                             On network failure or timeout resolves { ok:false, status:0, data:{error:'network'|'timeout'} }.
 *   get(path, opts), post(path, body, opts)
 *   config()                  cached promise of GET /config ({meetingMinutes, auditMinutes, ownerName, maxDaysAhead, emailEnabled, turnstileSiteKey})
 *   turnstile(container)      -> { ready: Promise<boolean>, token(): string, reset(): void }. Renders nothing and resolves
 *                             false when the site key is null (CAPTCHA off). Token field name on the wire: turnstileToken.
 *   source()                  attribution record from window.ttlAttribution (or undefined), sent as `source`
 */
(function () {
  'use strict';

  if (window.ttlApi) {
    return;
  }

  var BASE = (window.ttlBookingApi || '/api/booking').replace(/\/+$/, '');
  var DEFAULT_TIMEOUT = 15000;

  function request(method, path, opts) {
    opts = opts || {};
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timedOut = false;
    var timer = null;
    var headers = Object.assign({}, opts.headers || {});
    var init = { method: method, headers: headers, credentials: 'omit' };

    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    if (controller) {
      init.signal = controller.signal;
      if (opts.signal) {
        if (opts.signal.aborted) {
          controller.abort();
        } else {
          opts.signal.addEventListener('abort', function () { controller.abort(); });
        }
      }
      timer = setTimeout(function () {
        timedOut = true;
        controller.abort();
      }, opts.timeoutMs || DEFAULT_TIMEOUT);
    }

    return fetch(BASE + path, init).then(function (res) {
      if (timer) { clearTimeout(timer); }
      var retryAfter = parseInt(res.headers.get('Retry-After') || '', 10);
      return res.json().catch(function () { return {}; }).then(function (data) {
        return {
          ok: res.ok,
          status: res.status,
          data: data && typeof data === 'object' ? data : {},
          retryAfter: isFinite(retryAfter) ? retryAfter : null
        };
      });
    }).catch(function () {
      if (timer) { clearTimeout(timer); }
      return { ok: false, status: 0, data: { error: timedOut ? 'timeout' : 'network' }, retryAfter: null };
    });
  }

  var configPromise = null;
  function config() {
    if (!configPromise) {
      configPromise = request('GET', '/config').then(function (r) {
        if (!r.ok) {
          configPromise = null;
        }
        return r.ok ? r.data : { meetingMinutes: 20, auditMinutes: 60, ownerName: '', maxDaysAhead: 30, emailEnabled: false, turnstileSiteKey: null };
      });
    }
    return configPromise;
  }

  var turnstileScript = null;
  function loadTurnstileScript() {
    if (window.turnstile) { return Promise.resolve(); }
    if (!turnstileScript) {
      turnstileScript = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async = true;
        s.defer = true;
        s.onload = function () { resolve(); };
        s.onerror = function () { turnstileScript = null; reject(new Error('turnstile_script')); };
        document.head.appendChild(s);
      });
    }
    return turnstileScript;
  }

  function turnstile(container) {
    var state = { token: '', widgetId: null };
    var ready = config().then(function (cfg) {
      if (!cfg.turnstileSiteKey || !container) { return false; }
      return loadTurnstileScript().then(function () {
        state.widgetId = window.turnstile.render(container, {
          sitekey: cfg.turnstileSiteKey,
          appearance: 'managed',
          theme: 'light',
          callback: function (t) { state.token = t; },
          'expired-callback': function () { state.token = ''; },
          'error-callback': function () { state.token = ''; }
        });
        return true;
      }).catch(function () { return false; });
    });
    return {
      ready: ready,
      token: function () { return state.token; },
      reset: function () {
        state.token = '';
        if (state.widgetId !== null && window.turnstile) {
          try { window.turnstile.reset(state.widgetId); } catch (e) { /* widget already gone */ }
        }
      }
    };
  }

  function source() {
    try {
      return window.ttlAttribution && typeof window.ttlAttribution.getAttribution === 'function'
        ? window.ttlAttribution.getAttribution()
        : undefined;
    } catch (e) {
      return undefined;
    }
  }

  window.ttlApi = {
    base: BASE,
    request: request,
    get: function (path, opts) { return request('GET', path, opts); },
    post: function (path, body, opts) { return request('POST', path, Object.assign({}, opts || {}, { body: body })); },
    config: config,
    turnstile: turnstile,
    source: source
  };
})();
