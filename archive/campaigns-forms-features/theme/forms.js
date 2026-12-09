/*
 * Behavior: hosted CRM forms on /f/ (and /f/<slug>, which nginx serves from the /f/ page). Port of
 * src/components/forms/HostedForm.tsx and CrmForm.tsx (FormFallback.tsx is the 404 hook for /f/<slug> in the
 * static export; in WordPress the rewrite does that job, so it has no port here).
 * Reads the slug from /f/<slug> or the older /f/?id=<slug>, loads GET /forms/definition?slug=, renders the fields
 * with the same CSS module classes the React form used (theme chunk-03uz3501mvwbw.css), validates like CrmForm,
 * and posts POST /forms/submit {slug, values, hp, source, turnstileToken?}.
 * Replaces the "Loading the form..." status paragraph in the page's main. Does nothing when that paragraph is absent.
 */
(function () {
  'use strict';

  var SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
  var EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
  var PHONE_RE = /^\+?[0-9 ()\-.]+$/;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var TIMEOUT_MS = 15000;

  // CSS module hash of src/components/forms/CrmForm.module.css in the production build (class names are "<hash>_<name>").
  // If CrmForm.module.css moves or is renamed, re-read the hash from the chunk that defines .<hash>_hp.
  var CSS_HASH = 'PfSLQa';
  var counter = 0;

  function cls(name) {
    return CSS_HASH + '_' + name;
  }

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

  /** The site address from the footer mailto link (every page has one). */
  function siteEmail() {
    var link = document.querySelector('a[href^="mailto:"]');
    return link ? link.getAttribute('href').replace(/^mailto:/i, '') : '';
  }

  function mailLink(email) {
    return email ? el('a', { href: 'mailto:' + email, text: email }) : 'our contact page';
  }

  /**
   * The slug from /f/<slug> (clean link) or /f/?id=<slug> (older link). Lowercased, then checked against the
   * slug rule. Returns null when the link has no valid slug.
   */
  function slugFromLocation() {
    var match = window.location.pathname.match(/^\/f\/([^/]+)\/?$/);
    var id = match ? match[1] : new URLSearchParams(window.location.search).get('id') || '';
    id = id.trim().toLowerCase();
    return SLUG_RE.test(id) ? id : null;
  }

  /**
   * Same-site path, or https. The server applies the same rule when the form is saved. Whitespace is refused too:
   * browsers strip tabs and newlines from URLs, so "/<tab>/host" would otherwise become "//host".
   */
  function isSafeRedirect(url) {
    if (/\s/.test(url)) return false;
    if (url.charAt(0) === '/') return url.charAt(1) !== '/' && url.charAt(1) !== '\\';
    return url.indexOf('https://') === 0;
  }

  /** Same checks and wording as CrmForm.tsx validate(). `values` is keyed by field id. */
  function validate(fields, values) {
    var errors = {};
    fields.forEach(function (field) {
      var raw = values[field.id];
      if (field.type === 'checkbox') {
        if (field.required && raw !== true) errors[field.id] = 'Please tick "' + field.label + '" to continue.';
        return;
      }
      var text = typeof raw === 'string' ? raw.trim() : '';
      if (!text) {
        if (field.required) errors[field.id] = field.label + ' is required.';
        return;
      }
      if (field.maxLength && text.length > field.maxLength) {
        errors[field.id] = field.label + ' must be ' + field.maxLength + ' characters or fewer.';
      } else if (field.type === 'email' && (text.length > 254 || !EMAIL_RE.test(text))) {
        errors[field.id] = 'Enter an email address like name@example.com.';
      } else if (field.type === 'phone') {
        var digits = text.replace(/\D/g, '').length;
        if (!PHONE_RE.test(text) || digits < 7 || digits > 15) errors[field.id] = 'Enter a phone number.';
      } else if (field.type === 'date' && !DATE_RE.test(text)) {
        errors[field.id] = 'Enter a valid date.';
      } else if (field.type === 'number' && !isFinite(Number(text))) {
        errors[field.id] = 'Enter a number.';
      } else if (field.type === 'select' && (field.options || []).indexOf(text) === -1) {
        errors[field.id] = 'Choose one of the options.';
      }
    });
    return errors;
  }

  var INPUT_TYPES = { email: 'email', phone: 'tel', number: 'number', date: 'date' };

  /** Builds the markup for a definition (no listeners). Returns the wrapper node and the parts the submit handler uses. */
  function buildForm(def) {
    counter += 1;
    var base = 'ttl-form-' + counter;
    var titleId = base + '-title';
    var fieldRows = [];

    var title = el('h1', { className: cls('title'), id: titleId, text: def.title });
    var form = el('form', { className: cls('form'), noValidate: true, 'aria-labelledby': titleId });

    def.fields.forEach(function (field, index) {
      var inputId = base + '-f' + index;
      var requiredMark = field.required ? el('span', { 'aria-hidden': 'true', text: ' *' }) : null;
      var control;
      var wrapper;

      if (field.type === 'checkbox') {
        control = el('input', { id: inputId, name: field.id, type: 'checkbox', required: field.required });
        wrapper = el('div', { className: cls('field') }, [
          el('div', { className: cls('checkbox') }, [control, el('label', { 'for': inputId }, [field.label, requiredMark])])
        ]);
      } else {
        var attrs = {
          id: inputId,
          name: field.id,
          required: field.required,
          placeholder: field.placeholder || undefined,
          maxLength: field.maxLength || undefined
        };
        if (field.type === 'textarea') {
          attrs.className = cls('input') + ' ' + cls('textarea');
          attrs.rows = 5;
          control = el('textarea', attrs);
        } else if (field.type === 'select') {
          attrs.className = cls('input');
          control = el('select', attrs, [el('option', { value: '', text: 'Choose an option' })].concat(
            (field.options || []).map(function (option) { return el('option', { value: option, text: option }); })
          ));
        } else {
          attrs.className = cls('input');
          attrs.type = INPUT_TYPES[field.type] || 'text';
          if (field.type === 'email') {
            attrs.inputmode = 'email';
            attrs.autocomplete = 'email';
          } else if (field.type === 'phone') {
            attrs.autocomplete = 'tel';
          } else if (field.type === 'number') {
            attrs.inputmode = 'decimal';
          }
          control = el('input', attrs);
        }
        wrapper = el('div', { className: cls('field') }, [
          el('label', { className: cls('label'), 'for': inputId }, [field.label, requiredMark]),
          control
        ]);
      }
      fieldRows.push({ field: field, input: control, wrapper: wrapper });
      form.appendChild(wrapper);
    });

    var hpId = base + '-hp';
    var hpInput = el('input', { id: hpId, name: 'hp', type: 'text', tabindex: '-1', autocomplete: 'off' });
    form.appendChild(el('div', { className: cls('hp'), 'aria-hidden': 'true' }, [
      el('label', { 'for': hpId, text: 'Leave this field empty' }),
      hpInput
    ]));

    var submit = el('button', { className: 'btn btn--primary ' + cls('submit'), type: 'submit', text: def.submitLabel });
    form.appendChild(submit);

    var node = el('div', { className: cls('wrap') }, [title]);
    if (def.description) node.appendChild(el('p', { className: cls('description'), text: def.description }));
    node.appendChild(form);
    return { node: node, form: form, rows: fieldRows, hp: hpInput, submit: submit };
  }

  function init() {
    if (!window.ttlApi) return;
    var main = document.querySelector('main');
    var host = null;
    if (main) {
      var paragraphs = main.querySelectorAll('p[role="status"]');
      for (var i = 0; i < paragraphs.length; i++) {
        if ((paragraphs[i].textContent || '').indexOf('Loading the form') === 0) {
          host = paragraphs[i];
          break;
        }
      }
    }
    if (!host) return;

    var email = siteEmail();
    var current = host;

    function show(node) {
      if (current.parentNode) current.parentNode.replaceChild(node, current);
      current = node;
    }

    function alertParagraph(children) {
      return el('p', { className: cls('alert'), role: 'alert' }, children);
    }

    var slug = slugFromLocation();
    if (slug === null) {
      show(el('p', { role: 'alert', text: 'This form link is incomplete. Check the link you were sent, or contact us from the contact page.' }));
      return;
    }

    show(el('p', { className: cls('status'), role: 'status', text: 'Loading the form…' }));

    var configReady = window.ttlApi.config();
    var captcha = null;
    var captchaOn = false;

    window.ttlApi.get('/forms/definition?slug=' + encodeURIComponent(slug), { timeoutMs: TIMEOUT_MS }).then(function (res) {
      if (res.status === 404) {
        show(alertParagraph(['This form is not available. Please email us at ', mailLink(email), '.']));
        return;
      }
      if (!res.ok || !res.data || !res.data.form) {
        show(alertParagraph(['We could not load the form. Please try again later, or email us at ', mailLink(email), '.']));
        return;
      }
      renderDefinition(res.data.form);
    });

    function renderDefinition(def) {
      var built = buildForm(def);
      var form = built.form;
      var submit = built.submit;
      var alertNode = null;
      var busy = false;

      form.addEventListener('submit', function (event) {
        event.preventDefault();
        onSubmit();
      });

      function removeAlert() {
        if (alertNode && alertNode.parentNode) alertNode.parentNode.removeChild(alertNode);
        alertNode = null;
      }

      function showAlert(message) {
        removeAlert();
        alertNode = el('div', { className: cls('alert'), role: 'alert' }, [el('p', { text: message })]);
        form.insertBefore(alertNode, form.firstChild);
      }

      function setBusy(on) {
        busy = on;
        submit.disabled = on;
        if (on) submit.setAttribute('aria-busy', 'true');
        else submit.removeAttribute('aria-busy');
        submit.textContent = on ? 'Sending…' : def.submitLabel;
      }

      function clearErrors() {
        built.rows.forEach(function (row) {
          row.wrapper.querySelectorAll('.' + cls('error')).forEach(function (node) {
            node.parentNode.removeChild(node);
          });
          row.input.removeAttribute('aria-invalid');
          row.input.removeAttribute('aria-describedby');
        });
      }

      function readValues() {
        var values = {};
        built.rows.forEach(function (row) {
          values[row.field.id] = row.field.type === 'checkbox' ? row.input.checked : row.input.value;
        });
        return values;
      }

      function payloadValues(values) {
        var out = {};
        def.fields.forEach(function (field) {
          var raw = values[field.id];
          out[field.id] = field.type === 'checkbox' ? raw === true : typeof raw === 'string' ? raw.trim() : '';
        });
        return out;
      }

      function showErrors(found) {
        built.rows.forEach(function (row) {
          var message = found[row.field.id];
          if (!message) return;
          var errorId = row.input.id + '-error';
          row.input.setAttribute('aria-invalid', 'true');
          row.input.setAttribute('aria-describedby', errorId);
          row.wrapper.appendChild(el('p', { className: cls('error'), id: errorId, text: message }));
        });
      }

      function failed(message) {
        if (captcha) captcha.reset();
        setBusy(false);
        showAlert(message);
      }

      function onSubmit() {
        if (busy) return;
        var values = readValues();
        clearErrors();
        var found = validate(def.fields, values);
        showErrors(found);
        var first = built.rows.filter(function (row) { return found[row.field.id]; })[0];
        if (first) {
          first.input.focus();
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
          slug: def.slug,
          values: payloadValues(values),
          hp: built.hp.value,
          source: window.ttlApi.source()
        };
        if (token) body.turnstileToken = token;

        window.ttlApi.post('/forms/submit', body, { timeoutMs: TIMEOUT_MS }).then(function (res) {
          if (res.ok) {
            var redirect = res.data && typeof res.data.redirectUrl === 'string' ? res.data.redirectUrl : def.redirectUrl;
            if (redirect && isSafeRedirect(redirect)) {
              window.location.assign(redirect);
              return;
            }
            // As CrmForm.tsx: the success text is the definition's, also for the honeypot's fake success.
            showSuccess(def.successMessage);
            return;
          }
          var message = res.data && typeof res.data.message === 'string' && res.data.message
            ? res.data.message
            : 'We could not send your form. Please try again, or email us at ' + email + '.';
          failed(message);
        });
      }

      function showSuccess(message) {
        var panel = el('div', { className: cls('success'), role: 'status', tabindex: '-1' }, [el('p', { text: message })]);
        var node = built.node;
        if (node.parentNode) node.parentNode.replaceChild(panel, node);
        current = panel;
        panel.focus();
      }

      // Turnstile: only when GET /config has a site key. Added before the submit button, as in CrmForm.
      configReady.then(function (cfg) {
        if (!cfg || !cfg.turnstileSiteKey) return;
        captchaOn = true;
        var box = el('div', { className: cls('captcha') });
        var widget = el('div');
        var loading = el('p', { className: 'booking-status', role: 'status', text: 'Loading the security check…' });
        box.appendChild(widget);
        box.appendChild(loading);
        form.insertBefore(box, submit);
        captcha = window.ttlApi.turnstile(widget);
        captcha.ready.then(function (ok) {
          if (loading.parentNode) loading.parentNode.removeChild(loading);
          if (!ok) {
            box.appendChild(el('p', { className: 'booking-field__error', role: 'alert' }, [
              'The security check could not load. Check your connection and try again, or ',
              el('a', { href: 'mailto:' + email }, ['email us at ' + email]),
              '.'
            ]));
          }
        });
      });

      show(built.node);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
