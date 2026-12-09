/*
 * Behavior: contact form on /contact/. Port of src/components/contact/ContactForm.tsx.
 * Binds the static form.contact-form already in the page (fields, honeypot and button are rendered by the export).
 * Adds what React added at runtime: the field and form error messages, the alert, the Turnstile check (only when
 * GET /config has a site key) and the success panel.
 * Request: POST /contact with {name, email, phone, company, message, consent: true, hp, turnstileToken?}. No `source`
 * field: the source form does not send attribution on contact. The source pushes no dataLayer event on submit
 * (generate_lead is pushed only by mailto clicks in consent.js).
 * Does nothing when the page has no form.contact-form.
 */
(function () {
  'use strict';

  var EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
  var TIMEOUT_MS = 15000;
  var NETWORK_MESSAGE = 'We could not send your message. Please email us instead.';
  var FIELD_ORDER = ['name', 'email', 'message', 'consent'];

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === undefined || value === null || value === false) return;
        if (key === 'className') node.className = value;
        else if (key === 'text') node.textContent = value;
        else node.setAttribute(key, value === true ? '' : String(value));
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  /** Same rules and wording as ContactForm.tsx validate(). Values are the raw field values. */
  function validate(v) {
    var errors = {};
    var name = v.name.trim();
    if (!name) errors.name = 'Enter your name.';
    else if (name.length < 2) errors.name = 'Name must be at least 2 characters.';

    var email = v.email.trim();
    if (!email) errors.email = 'Enter your email address.';
    else if (email.length > 254 || !EMAIL_RE.test(email)) errors.email = 'Enter an email address like name@example.com.';

    var message = v.message.trim();
    if (!message) errors.message = 'Tell us how we can help.';
    else if (message.length < 10) errors.message = 'Message must be at least 10 characters.';

    if (!v.consent) errors.consent = 'Please agree before sending.';
    return errors;
  }

  /** The site address as shown in the page footer (every page has a mailto link there). */
  function siteEmail() {
    var link = document.querySelector('a[href^="mailto:"]');
    return link ? link.getAttribute('href').replace(/^mailto:/i, '') : '';
  }

  function mailLink(email) {
    return email ? el('a', { href: 'mailto:' + email, text: email }) : 'our contact page';
  }

  function wire(form) {
    var inputs = {
      name: form.querySelector('[name="name"]'),
      email: form.querySelector('[name="email"]'),
      phone: form.querySelector('[name="phone"]'),
      company: form.querySelector('[name="company"]'),
      message: form.querySelector('[name="message"]'),
      consent: form.querySelector('[name="consent"]')
    };
    var hp = form.querySelector('[name="hp"]');
    var submit = form.querySelector('button[type="submit"]');
    if (!inputs.name || !inputs.email || !inputs.message || !inputs.consent || !submit) return;

    var email = siteEmail();
    var busy = false;
    var alertNode = null;
    var captcha = null; // { token(), reset() } once the Turnstile widget exists
    var captchaOn = false;

    function text(key) {
      return inputs[key] ? inputs[key].value : '';
    }

    function readValues() {
      return {
        name: text('name'),
        email: text('email'),
        phone: text('phone'),
        company: text('company'),
        message: text('message'),
        consent: inputs.consent.checked
      };
    }

    function clearErrors() {
      form.querySelectorAll('.contact-form__error').forEach(function (node) {
        node.parentNode.removeChild(node);
      });
      FIELD_ORDER.forEach(function (key) {
        if (!inputs[key]) return;
        inputs[key].removeAttribute('aria-invalid');
        inputs[key].removeAttribute('aria-describedby');
      });
    }

    function showErrors(found) {
      FIELD_ORDER.forEach(function (key) {
        var input = inputs[key];
        if (!input || !found[key]) return;
        var errorId = input.id + '-error';
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', errorId);
        var field = input.closest('.contact-form__field');
        if (field) field.appendChild(el('p', { className: 'contact-form__error', id: errorId, text: found[key] }));
      });
    }

    function removeAlert() {
      if (alertNode && alertNode.parentNode) alertNode.parentNode.removeChild(alertNode);
      alertNode = null;
    }

    function showAlert(message) {
      removeAlert();
      alertNode = el('div', { className: 'contact-form__alert', role: 'alert' }, [
        el('p', { text: message }),
        el('p', null, ['You can also write to us at ', mailLink(email), '.'])
      ]);
      form.insertBefore(alertNode, form.firstChild);
    }

    function setBusy(on) {
      busy = on;
      submit.disabled = on;
      if (on) submit.setAttribute('aria-busy', 'true');
      else submit.removeAttribute('aria-busy');
      submit.textContent = on ? 'Sending…' : 'Send message';
    }

    function showSuccess() {
      var panel = el('div', { className: 'contact-form__success', role: 'status', tabindex: '-1' }, [
        el('h2', { className: 'contact-form__success-title', text: 'Message sent' }),
        el('p', { text: 'Thanks, we got your message and will reply by email.' })
      ]);
      form.parentNode.replaceChild(panel, form);
      panel.focus();
    }

    function failed(message) {
      // Tokens are single-use: a failed submit needs a fresh check before the next try.
      if (captcha) captcha.reset();
      setBusy(false);
      showAlert(message);
    }

    /** Turnstile: shown only when GET /config has a site key, as the source does. */
    function addCaptcha(cfg) {
      if (!cfg || !cfg.turnstileSiteKey) return;
      captchaOn = true;
      var box = el('div', { className: 'contact-form__captcha' });
      var widget = el('div');
      var loading = el('p', { className: 'booking-status', role: 'status', text: 'Loading the security check…' });
      box.appendChild(widget);
      box.appendChild(loading);
      form.insertBefore(box, submit);
      var handle = window.ttlApi.turnstile(widget);
      captcha = handle;
      handle.ready.then(function (ok) {
        if (loading.parentNode) loading.parentNode.removeChild(loading);
        if (!ok) {
          box.appendChild(el('p', { className: 'booking-field__error', role: 'alert' }, [
            'The security check could not load. Check your connection and try again, or ',
            el('a', { href: 'mailto:' + email }, ['email us at ' + email]),
            '.'
          ]));
        }
      });
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (busy) return;

      var values = readValues();
      clearErrors();
      var found = validate(values);
      showErrors(found);
      var first = FIELD_ORDER.filter(function (key) { return found[key]; })[0];
      if (first) {
        inputs[first].focus();
        return;
      }

      var token = captcha ? captcha.token() : '';
      if (captchaOn && !token) {
        showAlert('Please complete the security check.');
        return;
      }

      setBusy(true);
      removeAlert();
      var body = {
        name: values.name.trim(),
        email: values.email.trim(),
        phone: values.phone.trim(),
        company: values.company.trim(),
        message: values.message.trim(),
        consent: true,
        hp: hp ? hp.value : ''
      };
      if (token) body.turnstileToken = token;

      window.ttlApi.post('/contact', body, { timeoutMs: TIMEOUT_MS }).then(function (res) {
        if (res.ok) {
          showSuccess();
          return;
        }
        var message = res.data && typeof res.data.message === 'string' && res.data.message ? res.data.message : NETWORK_MESSAGE;
        failed(message);
      });
    });

    window.ttlApi.config().then(addCaptcha);
  }

  function init() {
    if (!window.ttlApi) return;
    var form = document.querySelector('form.contact-form');
    if (form) wire(form);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
