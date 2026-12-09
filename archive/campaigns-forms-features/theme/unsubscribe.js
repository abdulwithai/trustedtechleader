/*
 * Behavior: unsubscribe page /unsubscribe/?t=<token>. Port of src/components/unsubscribe/UnsubscribeClient.tsx.
 * The token is checked against the same pattern as the source BEFORE any request: a malformed token shows the
 * "not valid" text and makes no network request. A well-formed token is posted once to POST /campaigns/unsubscribe
 * {t}. 200 shows the done text, 400 shows the invalid text, anything else (including network failure) the error text.
 * The address is never shown or sent back. Updates the paragraph inside the page's [role=status] box.
 * Does nothing when that box is absent.
 */
(function () {
  'use strict';

  var TOKEN_RE = /^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/;
  var TIMEOUT_MS = 15000;

  /** The site address from the footer mailto link (every page has one). */
  function siteEmail() {
    var link = document.querySelector('a[href^="mailto:"]');
    return link ? link.getAttribute('href').replace(/^mailto:/i, '') : '';
  }

  function copy(email) {
    return {
      reading: 'Checking your link…',
      working: 'Removing you from our campaign emails…',
      done: 'You have been unsubscribed from our campaign emails. You will not receive further campaign emails from us.',
      invalid: 'This unsubscribe link is not valid. Reply to any campaign email and we will remove you.',
      error: email
        ? 'We could not process your request right now. Please email ' + email + ' and we will remove you.'
        : 'We could not process your request right now. Please email us and we will remove you.'
    };
  }

  function init() {
    if (!window.ttlApi) return;
    var box = document.querySelector('main [role="status"][aria-live="polite"]');
    var paragraph = box ? box.querySelector('p') : null;
    if (!paragraph) return;

    var text = copy(siteEmail());

    function show(status) {
      paragraph.textContent = text[status];
    }

    var token = new URLSearchParams(window.location.search).get('t') || '';
    if (!TOKEN_RE.test(token)) {
      show('invalid');
      return;
    }

    show('working');
    window.ttlApi.post('/campaigns/unsubscribe', { t: token }, { timeoutMs: TIMEOUT_MS }).then(function (res) {
      if (res.ok) show('done');
      else if (res.status === 400) show('invalid');
      else show('error');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
