/* TTL CRM: vanilla JS single-page UI. Talks to the relative api/ endpoints. Builds DOM nodes only; data is never parsed as HTML. */
(function () {
  'use strict';

  var STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];
  var STATUS_LABEL = {
    new: 'New', contacted: 'Contacted', qualified: 'Qualified', proposal: 'Proposal', won: 'Won', lost: 'Lost'
  };
  var TYPE_LABEL = {
    created: 'Created',
    'booking.booked': 'Booked',
    'booking.rescheduled': 'Rescheduled',
    'booking.cancelled': 'Cancelled',
    'contact.message': 'Contact message',
    note: 'Note',
    status: 'Status',
    edit: 'Edit'
  };
  var DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
  var API = 'api/';
  var app = document.getElementById('app');
  var notice = document.getElementById('notice');
  var noticeTimer = null;

  var state = {
    authed: false,
    counts: null,
    leads: [],
    loading: false,
    q: '',
    status: '',
    selectedId: null,
    mode: null, // null | 'new' | 'edit'
    lead: null,
    listSeq: 0
  };

  /* ---------- DOM helper ---------- */

  // el('tag', { class, text, '$prop': value, onclick, attr }, ...children)
  function el(tag, props) {
    var node = document.createElement(tag);
    var attrs = props || {};
    Object.keys(attrs).forEach(function (key) {
      var value = attrs[key];
      if (value === undefined || value === null || value === false) return;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = String(value);
      else if (key.charAt(0) === '$') node[key.slice(1)] = value;
      else if (key.indexOf('on') === 0 && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : String(value));
    });
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }

  function append(node, child) {
    if (Array.isArray(child)) {
      child.forEach(function (c) { append(node, c); });
    } else if (child instanceof Node) {
      node.appendChild(child);
    } else if (child !== null && child !== undefined && child !== false) {
      node.appendChild(document.createTextNode(String(child)));
    }
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  /* ---------- API ---------- */

  function ApiFailure(status, code, message) {
    this.name = 'ApiFailure';
    this.status = status;
    this.code = code;
    this.message = message;
  }
  ApiFailure.prototype = Object.create(Error.prototype);
  ApiFailure.prototype.constructor = ApiFailure;

  function api(method, path, body) {
    var headers = { 'X-CRM-Request': '1', Accept: 'application/json' };
    var init = { method: method, headers: headers, credentials: 'same-origin', cache: 'no-store' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return fetch(API + path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) {
          try { data = JSON.parse(text); } catch (e) { data = null; }
        }
        if (!res.ok) {
          var err = data && data.error ? data.error : {};
          throw new ApiFailure(res.status, err.code || 'error', err.message || 'Request failed (' + res.status + ').');
        }
        return data;
      });
    }, function () {
      throw new ApiFailure(0, 'network', 'Could not reach the server. Check your connection and try again.');
    });
  }

  function friendly(err) {
    if (err instanceof ApiFailure) {
      if (err.status === 409) return 'A lead with that email address already exists.';
      if (err.status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
      return err.message;
    }
    return 'Something went wrong. Please try again.';
  }

  var noticeHome = notice.parentNode;

  // While the lead dialog is open, the notice lives inside it (above the footer): a modal's top layer would hide a page-level one.
  function placeNotice() {
    var dlg = typeof leadDialog !== 'undefined' ? leadDialog : null;
    var footer = dlg && dlg.open ? dlg.querySelector('.dlg-foot') : null;
    if (footer) {
      dlg.insertBefore(notice, footer);
      notice.classList.add('in-dialog');
    } else {
      notice.classList.remove('in-dialog');
      if (notice.parentNode !== noticeHome) noticeHome.appendChild(notice);
    }
  }

  function showNotice(message, isError) {
    // Cleared first, then set on the next frame, so the same message twice is announced again.
    notice.textContent = '';
    requestAnimationFrame(function () { notice.textContent = message; });
    notice.className = 'notice' + (isError ? ' is-error' : '');
    notice.setAttribute('role', isError ? 'alert' : 'status');
    notice.hidden = false;
    placeNotice();
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () { notice.hidden = true; }, isError ? 8000 : 4000);
  }

  // Runs an action, mapping a lost session to the sign-in screen and other failures to a notice.
  function run(action) {
    return Promise.resolve().then(action).catch(function (err) {
      if (err instanceof ApiFailure && err.status === 401 && state.authed) {
        renderLogin('Your session has ended. Sign in again.');
        return;
      }
      showNotice(friendly(err), true);
    });
  }

  /* ---------- Formatting ---------- */

  function localDateString(date) {
    var m = String(date.getMonth() + 1);
    var d = String(date.getDate());
    return date.getFullYear() + '-' + (m.length < 2 ? '0' : '') + m + '-' + (d.length < 2 ? '0' : '') + d;
  }

  function fmtDateTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  // Full date for tooltips: date-only values stay on their calendar day.
  function fmtDate(value) {
    if (!value) return '';
    if (DATE_ONLY.test(value)) {
      var parts = value.split('-').map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString(undefined, { dateStyle: 'medium' });
    }
    return fmtDateTime(value);
  }

  // Short date ("Dec 5"), with the year only when it is not the current year.
  function fmtShortDate(value) {
    if (!value) return '';
    var d;
    if (DATE_ONLY.test(value)) {
      var parts = value.split('-').map(Number);
      d = new Date(parts[0], parts[1] - 1, parts[2]);
    } else {
      d = new Date(value);
    }
    if (isNaN(d.getTime())) return '';
    var thisYear = new Date().getFullYear();
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === thisYear ? undefined : 'numeric' });
  }

  // Relative time for lists: "Just now", "5 min ago", "3 h ago", "Yesterday", otherwise a short date.
  function fmtRelative(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    var ms = d.getTime();
    if (isNaN(ms)) return '';
    var diff = Date.now() - ms;
    if (diff >= 0 && diff < 60 * 1000) return 'Just now';
    if (diff >= 0 && diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' min ago';
    var now = new Date();
    var sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (diff >= 0 && sameDay) return Math.floor(diff / 3600000) + ' h ago';
    var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.getFullYear() === yesterday.getFullYear() && d.getMonth() === yesterday.getMonth() && d.getDate() === yesterday.getDate()) return 'Yesterday';
    return fmtShortDate(iso);
  }

  // Timeline booking text carries UTC times ("2026-12-07 16:00 UTC"); show them in the viewer's time zone.
  function localizeUtc(text) {
    return text.replace(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) UTC/g, function (match, y, mo, d, h, mi) {
      var month = Number(mo);
      var day = Number(d);
      var hour = Number(h);
      var minute = Number(mi);
      if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return match;
      var when = new Date(Date.UTC(Number(y), month - 1, day, hour, minute));
      // Round-trip check: impossible dates such as 2026-02-31 roll over in Date, so they stay as written.
      if (isNaN(when.getTime()) || when.getUTCFullYear() !== Number(y) || when.getUTCMonth() !== month - 1 || when.getUTCDate() !== day) return match;
      return when.toLocaleString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
      });
    });
  }

  // Label lookup that ignores inherited keys such as "constructor".
  function labelFor(map, key) {
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
  }

  function isOverdue(value) {
    if (!value) return false;
    if (DATE_ONLY.test(value)) return value < localDateString(new Date());
    var ms = Date.parse(value);
    return !isNaN(ms) && ms < Date.now();
  }

  function truncate(text, max) {
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }

  function sourceSummary(src) {
    if (!src || typeof src !== 'object') return '';
    var candidates = [src.utm_source, src.utm && src.utm.source, src.from, src.ref, src.referrer, src.landing];
    for (var i = 0; i < candidates.length; i++) {
      if (typeof candidates[i] === 'string' && candidates[i].trim()) return truncate(candidates[i].trim(), 60);
    }
    return '';
  }

  // Flattens an attribution object into [key, text] pairs, e.g. utm.source -> ['utm.source', 'newsletter'].
  // Empty values (null, blank text, empty lists) are left out, so they never show as a blank row.
  function flatten(obj, prefix) {
    var rows = [];
    if (!obj || typeof obj !== 'object') return rows;
    Object.keys(obj).forEach(function (key) {
      var value = obj[key];
      var label = (prefix || '') + key;
      if (value === null || value === undefined) return;
      if (Array.isArray(value)) {
        var items = value.filter(function (v) { return v !== null && v !== undefined && String(v).trim() !== ''; }).map(String);
        if (items.length) rows.push([label, items]);
      } else if (typeof value === 'object') {
        rows = rows.concat(flatten(value, label + '.'));
      } else if (String(value).trim() !== '') {
        rows.push([label, String(value)]);
      }
    });
    return rows;
  }

  var ATTR_LABEL = {
    landing: 'Landing page',
    bookFrom: 'Booked from',
    pages: 'Pages visited',
    from: 'From',
    ref: 'Referrer code',
    referrer: 'Referrer',
    utm_source: 'UTM source',
    'utm.source': 'UTM source',
    utm_medium: 'UTM medium',
    'utm.medium': 'UTM medium',
    utm_campaign: 'UTM campaign',
    'utm.campaign': 'UTM campaign',
    utm_term: 'UTM term',
    'utm.term': 'UTM term',
    utm_content: 'UTM content',
    'utm.content': 'UTM content',
    gclid: 'Google click ID',
    fbclid: 'Facebook click ID'
  };

  // Human label for an attribution key; unknown keys are split into words and sentence-cased.
  function attrLabel(key) {
    if (Object.prototype.hasOwnProperty.call(ATTR_LABEL, key)) return ATTR_LABEL[key];
    var words = String(key)
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[._\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : String(key);
  }

  function attrValue(value) {
    return value === '/' ? 'Home page (/)' : value;
  }

  // Compares two flattened attribution lists, so a first and last source that match show once.
  function sameRows(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i][0] !== b[i][0] || JSON.stringify(a[i][1]) !== JSON.stringify(b[i][1])) return false;
    }
    return true;
  }

  // Returns a normalised http(s) URL for the website field, adding https:// when no scheme is given; '' if unsafe.
  function safeWebsite(raw) {
    var value = String(raw || '').trim();
    if (!value) return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value)) return '';
    if (!/^https?:\/\//i.test(value)) value = 'https://' + value;
    try {
      var url = new URL(value);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch (e) {
      return '';
    }
  }

  function initialsOf(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    var letters = parts.slice(0, 2).map(function (p) { return p.charAt(0); }).join('');
    return letters.toUpperCase() || '?';
  }


  /* ---------- Login ---------- */

  function renderLogin(message) {
    state.authed = false;
    state.lead = null;
    state.mode = null;
    state.selectedId = null;
    returnFocus = null;
    dialogSession += 1;
    formDirty = false;
    if (leadDialog && leadDialog.open) leadDialog.close();
    leadDialog = null;
    placeNotice(); // the notice may be inside the dialog that is about to be removed with the app
    document.body.classList.remove('dialog-open');
    shellMounted = false;
    activeView = LEADS;
    var input = el('input', {
      id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true
    });
    var errorLine = el('p', { class: 'error', role: 'alert', id: 'login-error', text: message || '' });
    var button = el('button', { class: 'btn primary', type: 'submit', text: 'Sign in' });
    var form = el('form', { class: 'login-card', novalidate: true },
      el('img', { class: 'brand-mark', src: 'assets/ttl-mark.svg', alt: '', width: 28, height: 28 }),
      el('h1', { text: 'TTL CRM' }),
      el('p', { class: 'muted', text: 'Enter the owner password to continue.' }),
      el('div', { class: 'field' },
        el('label', { for: 'password', text: 'Password' }),
        input),
      errorLine,
      button);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!input.value) {
        errorLine.textContent = 'Enter your password.';
        input.focus();
        return;
      }
      button.disabled = true;
      api('POST', 'login', { password: input.value }).then(function () {
        input.value = '';
        return enterApp();
      }).catch(function (err) {
        errorLine.textContent = friendly(err);
        input.select();
        input.focus();
      }).then(function () {
        button.disabled = false;
      });
    });
    clear(app);
    app.appendChild(el('main', { id: 'main', class: 'login-wrap' }, form));
    input.focus();
  }

  /* ---------- App shell ---------- */

  function enterApp() {
    state.authed = true;
    renderShell();
    loadFeatureScripts();
    return refresh();
  }

  /* ---------- Views: Leads is built in, feature views register themselves ---------- */

  var LEADS = 'leads';
  var VIEW_ID_RE = /^[a-z][a-z-]*$/;
  var SCRIPT_NAME_RE = /^[a-z-]+\.js$/;
  var views = []; // { id, label, render, container }
  var activeView = LEADS;
  var shellMounted = false;
  var loadedScripts = {};

  function findView(id) {
    for (var i = 0; i < views.length; i++) {
      if (views[i].id === id) return views[i];
    }
    return null;
  }

  // Public: window.TTLCRM.registerView({ id, label, render(container) }). Rendering happens each time the tab is opened.
  function registerView(def) {
    if (!def || typeof def !== 'object') throw new TypeError('registerView expects { id, label, render }');
    if (typeof def.id !== 'string' || !VIEW_ID_RE.test(def.id) || def.id === LEADS) {
      throw new TypeError('View id must be lowercase letters and hyphens, and not "leads"');
    }
    if (typeof def.label !== 'string' || def.label === '') throw new TypeError('View needs a label');
    if (typeof def.render !== 'function') throw new TypeError('View needs a render(container) function');
    if (findView(def.id)) throw new TypeError('View already registered: ' + def.id);
    var view = { id: def.id, label: def.label, render: def.render, container: null };
    views.push(view);
    if (shellMounted) {
      mountView(view);
      renderNav();
    }
  }

  function mountView(view) {
    view.container = el('section', { class: 'view', id: 'view-' + view.id, 'aria-label': view.label, hidden: true });
    app.appendChild(view.container);
  }

  function renderNav() {
    var nav = document.getElementById('tabs');
    if (!nav) return;
    clear(nav);
    [{ id: LEADS, label: 'Leads' }].concat(views).forEach(function (tab) {
      var selected = activeView === tab.id;
      nav.appendChild(el('button', {
        class: 'tab', type: 'button', role: 'tab', id: 'tab-' + tab.id,
        'aria-selected': selected ? 'true' : 'false', 'aria-controls': 'view-' + tab.id,
        text: tab.label, onclick: function () { showView(tab.id); }
      }));
    });
  }

  function showView(id) {
    var target = id === LEADS ? null : findView(id);
    if (id !== LEADS && !target) id = LEADS;
    activeView = id;
    var leadsView = document.getElementById('view-leads');
    if (leadsView) leadsView.hidden = id !== LEADS;
    views.forEach(function (view) {
      var show = view.id === id;
      if (view.container) view.container.hidden = !show;
      if (show && view.container) {
        clear(view.container);
        run(function () { return view.render(view.container); });
      }
    });
    renderNav();
  }

  // Opens a lead from any view: switches to Leads, then opens the detail panel.
  function openLeadFromView(id) {
    if (leadDialog && leadDialog.open) {
      // Another lead is open: unsaved edits there need the same confirmation as Esc.
      if (!confirmDiscard()) return Promise.resolve();
      closeDetail();
    }
    showView(LEADS);
    return openLead(id);
  }

  // Public: api(path, { method, body }) -> Promise<json>. Relative to the CRM page, with the CSRF header.
  function publicApi(path, options) {
    var opts = options || {};
    var method = opts.method ? String(opts.method).toUpperCase() : 'GET';
    return api(method, String(path), method === 'GET' ? undefined : opts.body);
  }

  // Loads each UI script the server lists (after sign-in). Each script is added once per page load.
  function loadFeatureScripts() {
    return run(function () {
      return api('GET', 'features').then(function (data) {
        var names = data && Array.isArray(data.scripts) ? data.scripts : [];
        names.forEach(function (name) {
          if (typeof name !== 'string' || !SCRIPT_NAME_RE.test(name) || loadedScripts[name]) return;
          loadedScripts[name] = true;
          var script = document.createElement('script');
          script.src = 'assets/' + name;
          script.async = false;
          script.onerror = function () { showNotice('A CRM section could not be loaded (' + name + ').', true); };
          document.body.appendChild(script);
        });
      });
    });
  }

  function renderShell() {
    var search = el('input', {
      id: 'search', type: 'search', placeholder: 'Name, email, company or tag', value: state.q,
      autocomplete: 'off', oninput: onSearchInput
    });
    var newButton = el('button', { id: NEW_LEAD_BUTTON, class: 'btn primary', type: 'button', text: 'New lead', onclick: openNew });
    var exportLink = el('a', { class: 'btn', href: API + 'leads.csv', download: true, text: 'Export CSV' });
    var logout = el('button', { class: 'btn small', type: 'button', text: 'Sign out', onclick: onLogout });
    var header = el('header', { class: 'topbar' },
      el('div', { class: 'topbar-row' },
        el('div', { class: 'brand' }, el('img', { class: 'brand-mark', src: 'assets/ttl-mark.svg', alt: '', width: 28, height: 28 }), el('h1', { text: 'TTL CRM' }), el('span', { id: 'lead-total' })),
        el('div', { class: 'actions' }, newButton, exportLink, logout)),
      el('div', { class: 'topbar-row' },
        el('div', { class: 'chips', id: 'chips', role: 'group', 'aria-label': 'Filter by status' }),
        el('div', { class: 'search' },
          el('label', { class: 'visually-hidden', for: 'search', text: 'Search leads' }),
          search)));
    var list = el('section', { class: 'panel', id: 'list-panel', 'aria-label': 'Leads' },
      el('div', { class: 'table-wrap' }, el('table', { id: 'leads-table' })));
    var leadsView = el('div', { class: 'view', id: 'view-leads', 'aria-label': 'Leads' },
      header,
      el('main', { id: 'main' }, el('div', { class: 'layout', id: 'layout' }, list)));
    leadDialog = createLeadDialog();
    clear(app);
    app.appendChild(el('nav', { class: 'tabs', id: 'tabs', role: 'tablist', 'aria-label': 'Sections' }));
    app.appendChild(leadsView);
    views.forEach(mountView);
    app.appendChild(leadDialog);
    shellMounted = true;
    renderChips();
    renderTable();
    showView(activeView);
  }

  var searchTimer = null;
  function onSearchInput(event) {
    var value = event.target.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      if (value === state.q) return;
      state.q = value;
      run(loadLeads).then(renderTable);
    }, 250);
  }

  function onLogout() {
    run(function () {
      return api('POST', 'logout').then(function () {
        renderLogin('You have signed out.');
      });
    });
  }

  /* ---------- Data loading ---------- */

  function loadCounts() {
    return api('GET', 'leads/counts').then(function (data) {
      state.counts = data.counts;
    });
  }

  function loadLeads() {
    var seq = ++state.listSeq;
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.status) params.set('status', state.status);
    var path = 'leads' + (params.toString() ? '?' + params.toString() : '');
    state.loading = true;
    return api('GET', path).then(function (data) {
      if (seq !== state.listSeq) return; // a newer request has been made
      state.leads = data.leads;
      state.loading = false;
    }, function (err) {
      state.loading = false;
      throw err;
    });
  }

  // Reloads the list and the counts, then redraws the parts that show them.
  function refresh() {
    return run(function () {
      return Promise.all([loadLeads(), loadCounts()]).then(function () {
        renderChips();
        renderTable();
      });
    });
  }

  /* ---------- Chips and table ---------- */

  function renderChips() {
    var box = document.getElementById('chips');
    if (!box) return;
    clear(box);
    var total = state.counts ? state.counts.total : 0;
    var options = [{ key: '', label: 'All', count: total }].concat(STATUSES.map(function (s) {
      return { key: s, label: labelFor(STATUS_LABEL, s) || s, count: state.counts ? state.counts[s] : 0 };
    }));
    options.forEach(function (opt) {
      var pressed = state.status === opt.key;
      box.appendChild(el('button', {
        class: 'chip', type: 'button', 'aria-pressed': pressed ? 'true' : 'false',
        onclick: function () {
          if (state.status === opt.key) return;
          state.status = opt.key;
          renderChips();
          run(loadLeads).then(renderTable);
        }
      }, el('span', { text: opt.label }), el('span', { class: 'count', text: String(opt.count) })));
    });
    var totalLabel = document.getElementById('lead-total');
    if (totalLabel) totalLabel.textContent = state.counts ? total + (total === 1 ? ' lead' : ' leads') : '';
  }

  function badge(status) {
    return el('span', { class: 'badge badge-' + status, text: labelFor(STATUS_LABEL, status) || status });
  }

  function renderTable() {
    var table = document.getElementById('leads-table');
    if (!table) return;
    // Redrawing the rows would drop focus on a row button; keep it on the same lead when it is still listed.
    var active = document.activeElement;
    var activeLead = active && active.getAttribute ? active.getAttribute('data-lead-id') : null;
    clear(table);
    table.appendChild(el('caption', { class: 'visually-hidden', text: 'Leads' }));
    table.appendChild(el('thead', null, el('tr', null,
      el('th', { scope: 'col', text: 'Name' }),
      el('th', { scope: 'col', class: 'hide-sm', text: 'Email' }),
      el('th', { scope: 'col', text: 'Status' }),
      el('th', { scope: 'col', class: 'hide-sm col-source', text: 'Source' }),
      el('th', { scope: 'col', text: 'Last activity' }),
      el('th', { scope: 'col', class: 'col-follow', text: 'Follow-up' }))));

    var body = el('tbody');
    if (state.loading && !state.leads.length) {
      body.appendChild(el('tr', null, el('td', { colspan: 6, class: 'empty', text: 'Loading leads…' })));
    } else if (!state.leads.length) {
      var none = state.q || state.status ? 'No leads match these filters.' : 'No leads yet. Bookings and contact form messages will appear here.';
      body.appendChild(el('tr', null, el('td', { colspan: 6, class: 'empty', text: none })));
    }
    state.leads.forEach(function (lead) {
      var selected = lead.id === state.selectedId;
      var nameButton = el('button', {
        class: 'link cell-clip', type: 'button', text: lead.name || lead.email,
        title: lead.name || lead.email,
        'data-lead-id': lead.id,
        'aria-current': selected ? 'true' : null,
        onclick: function () { openLead(lead.id); }
      });
      var lastActivity = lead.lastActivityAt
        ? el('time', { datetime: lead.lastActivityAt, title: fmtDateTime(lead.lastActivityAt), text: fmtRelative(lead.lastActivityAt) })
        : '—';
      var row = el('tr', { class: selected ? 'is-selected' : '' },
        el('td', null, nameButton, lead.company ? el('span', { class: 'company cell-clip', title: lead.company, text: lead.company }) : null),
        el('td', { class: 'hide-sm' }, el('span', { class: 'cell-clip', title: lead.email, text: lead.email })),
        el('td', null, badge(lead.status)),
        el('td', { class: 'hide-sm col-source', text: sourceSummary(lead.lastSource) || sourceSummary(lead.firstSource) || '—' }),
        el('td', null, lastActivity),
        el('td', { class: 'col-follow' }, lead.nextFollowUp
          ? el('span', {
            class: isOverdue(lead.nextFollowUp) ? 'overdue' : '',
            title: fmtDate(lead.nextFollowUp),
            text: fmtShortDate(lead.nextFollowUp)
          })
          : '—'));
      body.appendChild(row);
    });
    table.appendChild(body);
    if (activeLead && (!document.activeElement || document.activeElement === document.body)) {
      var again = findRow(table, activeLead);
      if (again) again.focus();
    }
  }

  /* ---------- Lead dialog: one native <dialog> over the list, filled each time it opens ---------- */

  var NEW_LEAD_BUTTON = 'btn-new-lead';
  var NOTE_MAX = 5000;
  var CLAMP_CHARS = 280;
  var CLAMP_LINES = 6;
  var TIMELINE_PREVIEW = 8;
  var PAGE_CHIPS_PREVIEW = 6;
  var PAIR_RE = /^([A-Z][A-Za-z ]{1,24}):\s+(.+)$/;
  var MEETING_HOSTS = /^(meet\.google\.com|zoom\.us|[a-z0-9-]+\.zoom\.us|teams\.microsoft\.com)$/i;
  var leadDialog = null;
  var returnFocus = null; // { id, node }: where focus goes back to when the dialog closes
  var dialogSession = 0; // changes on every open and close; late responses for an earlier session are ignored
  var dialogClean = true; // true once the current close has been cleaned up (guards against running it twice)
  var confirming = false;
  var formDirty = false; // the Details form has edits that are not saved yet
  var pressDown = false;
  var pressUp = false;
  var idSeq = 0;

  function uid(prefix) {
    idSeq += 1;
    return prefix + '-' + idSeq;
  }

  function createLeadDialog() {
    var dlg = el('dialog', { class: 'lead-dialog', id: 'lead-dialog', 'aria-labelledby': 'dlg-title' });
    dlg.addEventListener('close', onDialogClose);
    // Esc is handled on keydown, which stops the browser's own close (and its second Esc, which skips cancel).
    dlg.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' && event.key !== 'Esc') return;
      // Esc that cancels IME composition or closes a native select list is not a request to close the dialog.
      if (event.isComposing || event.keyCode === 229) return;
      if (event.target && event.target.tagName === 'SELECT') return;
      event.preventDefault();
      requestClose();
    });
    // Fallback for close requests that do not come from the keyboard.
    dlg.addEventListener('cancel', function (event) {
      event.preventDefault();
      requestClose();
    });
    // Backdrop: only when both the press and the release are on the backdrop, so a text selection that ends outside is safe.
    dlg.addEventListener('mousedown', function (event) { pressDown = event.target === dlg; pressUp = false; });
    dlg.addEventListener('mouseup', function (event) { pressUp = event.target === dlg; });
    dlg.addEventListener('click', function (event) {
      var onBackdrop = pressDown && pressUp && event.target === dlg;
      pressDown = false;
      pressUp = false;
      if (onBackdrop) requestClose();
    });
    return dlg;
  }

  var DISCARD_MESSAGE = 'Discard the unsaved changes to this lead?';

  // True when the Details form or the note box holds text that has not been saved.
  function isDirty() {
    var note = document.getElementById('note-text');
    return formDirty || Boolean(note && note.value.trim());
  }

  // True when there is nothing to lose, or the user agrees to discard. Only one prompt can be open at a time.
  function confirmDiscard() {
    if (!isDirty()) return true;
    if (confirming) return false;
    confirming = true;
    try {
      return window.confirm(DISCARD_MESSAGE);
    } finally {
      confirming = false;
    }
  }

  // Close from Esc, the X button or the backdrop: unsaved edits need a confirmation first.
  function requestClose() {
    if (!confirmDiscard()) return;
    closeDetail();
  }

  // Finds a leads-table row by lead id with a plain comparison (no selector string is built from the id).
  function findRow(table, id) {
    if (!table || !id) return null;
    var rows = table.querySelectorAll('[data-lead-id]');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute('data-lead-id') === id) return rows[i];
    }
    return null;
  }

  // Remembers the element that opened the dialog. Rows are found again by lead id, because the table is redrawn after loading.
  function rememberFocus(leadId) {
    if (leadDialog && leadDialog.open) return;
    dialogSession += 1;
    var active = document.activeElement;
    returnFocus = { id: leadId || null, node: active && active !== document.body ? active : null };
  }

  function focusAfterClose() {
    var table = document.getElementById('leads-table');
    var target = null;
    if (returnFocus && returnFocus.id && table) {
      var rows = table.querySelectorAll('[data-lead-id]');
      for (var i = 0; i < rows.length && !target; i++) {
        if (rows[i].getAttribute('data-lead-id') === returnFocus.id) target = rows[i];
      }
    }
    if (!target && returnFocus && returnFocus.node && returnFocus.node.offsetParent !== null) target = returnFocus.node;
    if (!target) target = document.getElementById(NEW_LEAD_BUTTON);
    if (!target) return;
    returnFocus = null;
    if (target) target.focus();
  }

  // Resets the state once per close. Runs straight after close() and again for the browser's async 'close' event, which does nothing the second time.
  // It does nothing while the dialog is open again, so a close followed by a new open is not undone.
  function finishClose() {
    if (!leadDialog || leadDialog.open || dialogClean) return;
    dialogClean = true;
    dialogSession += 1;
    document.body.classList.remove('dialog-open');
    state.selectedId = null;
    state.lead = null;
    state.mode = null;
    formDirty = false;
    clear(leadDialog);
    placeNotice();
    renderTable();
    focusAfterClose();
  }

  function onDialogClose(event) {
    if (event && event.target !== leadDialog) return;
    finishClose();
  }

  // Closes without asking (after a save, a delete, or when the user has confirmed).
  function closeDetail() {
    if (!leadDialog) return;
    if (leadDialog.open) leadDialog.close();
    finishClose();
  }

  function openLead(id) {
    rememberFocus(id);
    var session = dialogSession;
    state.selectedId = id;
    state.mode = 'edit';
    state.lead = null;
    var row = findRow(document.getElementById('leads-table'), id);
    if (row) row.classList.add('is-loading');
    return run(function () {
      return api('GET', 'leads/' + encodeURIComponent(id)).then(function (data) {
        if (state.selectedId !== id || session !== dialogSession) return;
        state.lead = data.lead;
        renderTable();
        renderDetail();
      }, function (err) {
        if (state.selectedId === id && !state.lead) {
          state.selectedId = null;
          state.mode = null;
          renderTable();
        }
        throw err;
      });
    });
  }

  function openNew() {
    rememberFocus(null);
    state.selectedId = null;
    state.lead = null;
    state.mode = 'new';
    renderTable();
    renderDetail();
  }

  function scrollPositions(root) {
    return Array.prototype.map.call(root.querySelectorAll('.dlg-scroll'), function (node) { return node.scrollTop; });
  }

  function restoreScroll(root, positions) {
    Array.prototype.forEach.call(root.querySelectorAll('.dlg-scroll'), function (node, i) {
      if (positions[i]) node.scrollTop = positions[i];
    });
  }

  function focusDialog(isNew) {
    var target = isNew ? document.getElementById('f-name') : null;
    target = target || document.getElementById('dlg-title');
    if (target) target.focus();
  }

  // Rebuilds the dialog for the current lead. Called after each change, so the open dialog keeps its scroll and focus.
  function renderDetail() {
    var dlg = leadDialog;
    if (!dlg) return;
    if (!state.mode) {
      closeDetail();
      return;
    }
    var isNew = state.mode === 'new';
    var lead = state.lead || {};
    var hasSide = !isNew && Boolean(state.lead);
    var wasOpen = dlg.open;
    var hadFocus = dlg.contains(document.activeElement);
    var scroll = scrollPositions(dlg);
    var footer = el('div', { class: 'dlg-foot' });
    var main = [buildDetailsSection(lead, isNew, footer)];
    if (hasSide) main.push(buildNoteSection(lead));
    var body = hasSide
      ? el('div', { class: 'dlg-body dlg-scroll' },
        el('div', { class: 'dlg-col dlg-scroll' }, main),
        el('div', { class: 'dlg-col dlg-scroll' }, buildAttribution(lead), buildTimeline(lead)))
      : el('div', { class: 'dlg-body dlg-scroll is-single' }, el('div', { class: 'dlg-col' }, main));

    clear(dlg);
    formDirty = false;
    dlg.appendChild(buildDialogHead(lead, isNew));
    dlg.appendChild(body);
    dlg.appendChild(footer);
    if (!wasOpen) {
      dialogClean = false;
      dlg.showModal();
      document.body.classList.add('dialog-open');
    }
    placeNotice();
    restoreScroll(dlg, scroll);
    if (!wasOpen || (hadFocus && !dlg.contains(document.activeElement))) focusDialog(isNew);
  }

  // Replaces one part of the open dialog in place, so an unsaved note draft or form edit elsewhere survives.
  function rebuildPart(kind) {
    var dlg = leadDialog;
    if (!dlg || !dlg.open || !state.lead) return;
    var lead = state.lead;
    var old = null;
    var next = null;
    if (kind === 'head') {
      old = dlg.querySelector('.dlg-head');
      next = buildDialogHead(lead, false);
    } else if (kind === 'details') {
      var details = document.getElementById('h-details');
      if (!details) return;
      old = details.parentNode;
      var footer = dlg.querySelector('.dlg-foot');
      clear(footer);
      next = buildDetailsSection(lead, false, footer);
      formDirty = false;
    } else if (kind === 'timeline') {
      var timeline = document.getElementById('h-timeline');
      if (!timeline) return;
      old = timeline.parentNode;
      next = buildTimeline(lead);
    }
    if (old && next) old.parentNode.replaceChild(next, old);
    if (!dlg.contains(document.activeElement)) focusDialog(false);
  }

  // Sticky header: avatar, name, company, status, quick links and the Close button.
  function buildDialogHead(lead, isNew) {
    var close = el('button', {
      class: 'dlg-close', type: 'button', title: 'Close', 'aria-label': 'Close lead details', onclick: requestClose
    }, el('span', { 'aria-hidden': 'true', text: '×' }));
    if (isNew) {
      return el('header', { class: 'dlg-head' },
        el('div', { class: 'dlg-head-main' }, el('h2', { id: 'dlg-title', class: 'dlg-title', tabindex: '-1', text: 'New lead' })),
        close);
    }
    var title = lead.name || lead.email || 'Lead';
    return el('header', { class: 'dlg-head' },
      el('div', { class: 'dlg-head-main' },
        el('span', { class: 'avatar', 'aria-hidden': 'true', text: initialsOf(title) }),
        el('div', { class: 'summary-main' },
          el('h2', { id: 'dlg-title', class: 'dlg-title', tabindex: '-1', text: title }),
          el('div', { class: 'summary-meta' },
            lead.company ? el('span', { class: 'summary-company', text: lead.company }) : null,
            lead.status ? badge(lead.status) : null),
          quickLinks(lead),
          lead.createdAt ? el('p', { class: 'muted summary-added', text: 'Added ' + fmtShortDate(lead.createdAt), title: fmtDateTime(lead.createdAt) }) : null)),
      close);
  }

  function quickLinks(lead) {
    var links = [];
    // Only plain addresses become mailto links; anything with ? & # % or spaces is shown as text.
    if (lead.email && /^[^\s?&#%]+@[^\s?&#%]+$/.test(lead.email)) {
      links.push(el('a', { class: 'quick-link', href: 'mailto:' + encodeURIComponent(lead.email).replace(/%40/g, '@'), text: lead.email }));
    } else if (lead.email) {
      links.push(el('span', { class: 'muted', text: lead.email }));
    }
    var tel = String(lead.phone || '').replace(/[^\d+]/g, '');
    if (tel) links.push(el('a', { class: 'quick-link', href: 'tel:' + tel, text: lead.phone }));
    var site = safeWebsite(lead.website);
    if (site) links.push(el('a', { class: 'quick-link', href: site, target: '_blank', rel: 'noopener noreferrer', text: lead.website }));
    return links.length ? el('div', { class: 'quick-links' }, links) : null;
  }

  function buildDetailsSection(lead, isNew, footer) {
    return el('section', { class: 'dlg-section', 'aria-labelledby': 'h-details' },
      el('h3', { id: 'h-details', text: 'Details' }),
      buildLeadForm(lead, isNew, footer));
  }

  function field(id, label, control) {
    return el('div', { class: 'field' }, el('label', { for: id, text: label }), control);
  }

  // The form is submitted from the dialog footer through the form attribute. A hidden submit button lets Enter in a field submit it too.
  function buildLeadForm(lead, isNew, footer) {
    var errorLine = el('p', { class: 'error', role: 'alert' });
    var nameInput = el('input', { id: 'f-name', name: 'name', required: true, maxlength: 200, autocomplete: 'off', $value: lead.name || '' });
    var emailInput = el('input', { id: 'f-email', name: 'email', type: 'email', required: true, maxlength: 254, autocomplete: 'off', $value: lead.email || '' });
    var phoneInput = el('input', { id: 'f-phone', name: 'phone', type: 'tel', maxlength: 50, autocomplete: 'off', $value: lead.phone || '' });
    var companyInput = el('input', { id: 'f-company', name: 'company', maxlength: 200, autocomplete: 'off', $value: lead.company || '' });
    var websiteInput = el('input', { id: 'f-website', name: 'website', maxlength: 300, autocomplete: 'off', $value: lead.website || '' });
    var statusSelect = el('select', { id: 'f-status', name: 'status' }, STATUSES.map(function (s) {
      return el('option', { value: s, $selected: (lead.status || 'new') === s, text: labelFor(STATUS_LABEL, s) || s });
    }));
    var tagsInput = el('input', { id: 'f-tags', name: 'tags', maxlength: 500, autocomplete: 'off', $value: (lead.tags || []).join(', ') });
    var valueInput = el('input', { id: 'f-value', name: 'value', type: 'number', min: 0, step: '0.01', inputmode: 'decimal', $value: lead.value === null || lead.value === undefined ? '' : String(lead.value) });
    var followInput = el('input', { id: 'f-follow', name: 'nextFollowUp', type: 'date', $value: lead.nextFollowUp && DATE_ONLY.test(lead.nextFollowUp) ? lead.nextFollowUp : (lead.nextFollowUp ? localDateString(new Date(lead.nextFollowUp)) : '') });
    var saveButton = el('button', { class: 'btn primary', type: 'submit', form: 'lead-form', text: isNew ? 'Create lead' : 'Save changes' });
    var hiddenSubmit = el('button', { type: 'submit', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true', text: 'Save' });

    var form = el('form', { id: 'lead-form', class: 'lead-form', novalidate: true },
      el('h4', { class: 'form-group-title', text: 'Contact' }),
      el('div', { class: 'grid-2' },
        field('f-name', 'Name', nameInput),
        field('f-email', 'Email', emailInput),
        field('f-phone', 'Phone', phoneInput),
        field('f-company', 'Company', companyInput)),
      field('f-website', 'Website', websiteInput),
      el('h4', { class: 'form-group-title', text: 'Deal' }),
      el('div', { class: 'grid-2' },
        field('f-status', 'Status', statusSelect),
        field('f-value', 'Deal value (USD)', valueInput)),
      field('f-tags', 'Tags (comma separated)', tagsInput),
      field('f-follow', 'Next follow-up', followInput),
      errorLine,
      hiddenSubmit);

    if (!isNew) {
      footer.appendChild(el('button', { class: 'btn danger', type: 'button', text: 'Delete lead', onclick: onDelete }));
    }
    footer.appendChild(saveButton);

    form.addEventListener('input', function () { formDirty = true; });
    form.addEventListener('change', function () { formDirty = true; });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (saveButton.disabled) return; // a save is already running (Enter also comes through the hidden button)
      errorLine.textContent = '';
      var value = valueInput.value.trim();
      if (value !== '' && (isNaN(Number(value)) || Number(value) < 0)) {
        errorLine.textContent = 'Deal value must be a positive number.';
        valueInput.focus();
        return;
      }
      if (!nameInput.value.trim()) {
        errorLine.textContent = 'Name is required.';
        nameInput.focus();
        return;
      }
      if (isNew && !emailInput.value.trim()) {
        errorLine.textContent = 'Email is required.';
        emailInput.focus();
        return;
      }
      var body = {
        name: nameInput.value.trim(),
        email: emailInput.value.trim(),
        phone: phoneInput.value.trim(),
        company: companyInput.value.trim(),
        website: websiteInput.value.trim(),
        status: statusSelect.value,
        tags: tagsInput.value.split(',').map(function (t) { return t.trim(); }).filter(Boolean),
        value: value === '' ? null : Number(value),
        nextFollowUp: followInput.value || null
      };
      saveButton.disabled = true;
      var session = dialogSession; // if the dialog was closed meanwhile, the response must not touch the state
      var request = isNew
        ? api('POST', 'leads', body).then(function (data) {
          showNotice('Lead created.', false);
          if (session !== dialogSession) return;
          state.selectedId = data.lead.id;
          state.mode = 'edit';
          state.lead = data.lead;
        })
        : api('PATCH', 'leads/' + encodeURIComponent(lead.id), body).then(function (data) {
          showNotice('Changes saved.', false);
          if (session !== dialogSession) return;
          state.lead = data.lead;
        });
      run(function () {
        return request.then(function () {
          return refresh();
        }).then(function () {
          if (session !== dialogSession) return;
          if (isNew) {
            renderDetail();
          } else {
            rebuildPart('head');
            rebuildPart('details');
          }
          renderTable();
        });
      }).then(function () {
        saveButton.disabled = false;
      });
    });
    return form;
  }

  function buildNoteSection(lead) {
    var textarea = el('textarea', {
      id: 'note-text', name: 'note', maxlength: NOTE_MAX, required: true, 'aria-describedby': 'note-help note-count'
    });
    var count = el('span', { id: 'note-count', class: 'muted note-count', text: '0 / ' + NOTE_MAX });
    textarea.addEventListener('input', function () {
      count.textContent = textarea.value.length + ' / ' + NOTE_MAX;
    });
    var errorLine = el('p', { class: 'error', role: 'alert' });
    var button = el('button', { class: 'btn', type: 'submit', text: 'Add note' });
    var form = el('form', { class: 'note-form', novalidate: true },
      el('label', { for: 'note-text', text: 'Add a note' }),
      textarea,
      el('div', { class: 'note-foot' },
        el('p', { id: 'note-help', class: 'muted', text: 'Notes are saved to the timeline. Up to 5,000 characters.' }),
        count),
      errorLine,
      el('div', { class: 'form-actions' }, button));
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var text = textarea.value.trim();
      if (!text) {
        errorLine.textContent = 'Write a note first.';
        textarea.focus();
        return;
      }
      button.disabled = true;
      run(function () {
        var session = dialogSession;
        return api('POST', 'leads/' + encodeURIComponent(lead.id) + '/notes', { text: text }).then(function (data) {
          showNotice('Note added.', false);
          if (session === dialogSession) {
            state.lead = data.lead;
            // Only the note draft is cleared; unsaved Details edits and the rest of the dialog stay as they are.
            textarea.value = '';
            count.textContent = '0 / ' + NOTE_MAX;
            rebuildPart('timeline');
          }
          return refresh();
        });
      }).then(function () {
        button.disabled = false;
      });
    });
    return el('section', { class: 'dlg-section', 'aria-labelledby': 'h-notes' },
      el('h3', { id: 'h-notes', text: 'Notes' }),
      form);
  }

  /* ---------- Presentation of user text ---------- */

  // Only plain https addresses become links, and only where allowed (booking entries). Anything else is text.
  function valueNode(text, allowLinks) {
    var value = String(text);
    if (!allowLinks || !/^https:\/\/\S+$/i.test(value)) return value;
    var url = null;
    try { url = new URL(value); } catch (e) { url = null; }
    if (!url || url.protocol !== 'https:') return value;
    var host = url.hostname;
    return el('a', {
      href: url.href,
      target: '_blank',
      rel: 'noopener noreferrer',
      text: MEETING_HOSTS.test(host) ? 'Join meeting (' + host + ')' : url.href
    });
  }

  // Presents user text: line breaks kept, long text (over 280 characters or 6 lines) clamped with a Show more / Show less toggle.
  function longText(text, options) {
    var opts = options || {};
    var value = String(text);
    var box = el('div', { class: 'lt lt-pre' }, opts.links ? valueNode(value, true) : value);
    if (value.length <= CLAMP_CHARS && value.split('\n').length <= CLAMP_LINES) return box;
    var label = opts.context || 'this text';
    var id = uid('clamp');
    box.id = id;
    box.classList.add('lt-clamp');
    var button = el('button', {
      class: 'link lt-toggle', type: 'button', 'aria-expanded': 'false', 'aria-controls': id, text: 'Show more of ' + label
    });
    button.addEventListener('click', function () {
      var open = box.classList.toggle('is-open');
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      button.textContent = (open ? 'Show less of ' : 'Show more of ') + label;
    });
    // Once laid out, drop the toggle if the clamp hides nothing (long text that still fits in six lines).
    requestAnimationFrame(function () {
      if (box.offsetParent === null) return;
      if (box.scrollHeight <= box.clientHeight + 1) {
        box.classList.remove('lt-clamp');
        button.hidden = true;
      }
    });
    return el('div', { class: 'lt-wrap' }, box, button);
  }

  /* ---------- Attribution ---------- */

  function pageChips(pages) {
    var listId = uid('pages');
    var list = el('div', { class: 'attr-chips', id: listId });
    var extra = [];
    pages.forEach(function (page, i) {
      var chip = el('span', { class: 'path-chip', text: attrValue(page), hidden: i >= PAGE_CHIPS_PREVIEW });
      if (i >= PAGE_CHIPS_PREVIEW) extra.push(chip);
      list.appendChild(chip);
    });
    if (!extra.length) return list;
    var more = extra.length;
    var button = el('button', {
      class: 'link pages-more', type: 'button', 'aria-expanded': 'false', 'aria-controls': listId, text: '+' + more + ' more pages'
    });
    button.addEventListener('click', function () {
      var open = button.getAttribute('aria-expanded') !== 'true';
      extra.forEach(function (chip) { chip.hidden = !open; });
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      button.textContent = open ? 'Show fewer pages' : '+' + more + ' more pages';
    });
    return el('div', { class: 'attr-pages' }, list, button);
  }

  // One attribution value: pages become path chips, other lists are joined with arrows, and long text is clamped.
  function attrValueNode(key, value) {
    if (Array.isArray(value) && key === 'pages') return pageChips(value);
    if (Array.isArray(value)) return longText(value.map(attrValue).join(' → '), { context: 'this value' });
    return longText(attrValue(value), { context: 'this value' });
  }

  function attrCard(title, rows) {
    var body = rows.length
      ? el('dl', { class: 'kv' }, rows.map(function (row) {
        return el('div', { class: 'kv-item' },
          el('dt', { text: attrLabel(row[0]) }),
          el('dd', null, attrValueNode(row[0], row[1])));
      }))
      : el('p', { class: 'muted', text: 'Nothing recorded.' });
    return el('div', { class: 'attr-card' }, el('h4', { text: title }), body);
  }

  function buildAttribution(lead) {
    var first = flatten(lead.firstSource, '');
    var last = flatten(lead.lastSource, '');
    var content;
    if (!first.length && !last.length) {
      content = el('p', { class: 'muted', text: 'No source recorded.' });
    } else if (sameRows(first, last)) {
      content = el('div', { class: 'attr-cards' }, attrCard('First and latest visit', first));
    } else {
      content = el('div', { class: 'attr-cards' },
        attrCard('First visit', first),
        attrCard('Latest visit', last));
    }
    return el('section', { class: 'dlg-section', 'aria-labelledby': 'h-attr' },
      el('h3', { id: 'h-attr', text: 'Attribution' }),
      content);
  }

  /* ---------- Timeline ---------- */

  // Timeline entries get a CSS class from their type (dots become hyphens) for the coloured marker.
  function timelineClass(type) {
    var safe = String(type || '').replace(/\./g, '-').replace(/[^A-Za-z-]/g, '');
    return 'tl-' + (safe || 'event');
  }

  // Body of one timeline entry. "Label: value" lines become dl rows; notes keep their text as written.
  // Contact messages keep lines that follow a label as part of its value, so a long message stays in one clamped block.
  function timelineBody(text, type) {
    var raw = String(text || '').replace(/\r\n?/g, '\n');
    if (!raw.trim()) return [];
    if (type === 'note') return [longText(raw.trim(), { context: 'this note' })];
    var allowLinks = String(type || '').indexOf('booking.') === 0;
    var continues = type === 'contact.message';
    var entries = [];
    var current = null;
    raw.split('\n').forEach(function (rawLine) {
      var line = localizeUtc(rawLine.trim());
      if (!line) {
        if (current && current.kind === 'pair' && continues) current.lines.push('');
        else current = null;
        return;
      }
      var pair = PAIR_RE.exec(line);
      if (pair) {
        current = { kind: 'pair', key: pair[1], lines: [pair[2]] };
        entries.push(current);
        return;
      }
      if (current && (current.kind === 'text' || (current.kind === 'pair' && continues))) {
        current.lines.push(line);
        return;
      }
      current = { kind: 'text', lines: [line] };
      entries.push(current);
    });

    var nodes = [];
    var dl = null;
    entries.forEach(function (entry) {
      var value = entry.lines.join('\n').replace(/^\n+|\n+$/g, '');
      if (entry.kind === 'pair') {
        if (!dl) {
          dl = el('dl', { class: 'tl-kv' });
          nodes.push(dl);
        }
        dl.appendChild(el('dt', { text: entry.key }));
        dl.appendChild(el('dd', null, longText(value, { links: allowLinks, context: 'the ' + entry.key.toLowerCase() + ' field' })));
      } else {
        dl = null;
        nodes.push(longText(value, { links: allowLinks, context: continues ? 'this message' : 'this entry' }));
      }
    });
    return nodes;
  }

  // Absolute time, with the relative time muted beside it. An unparseable value is shown as stored, with no datetime attribute.
  function timelineWhen(at) {
    var when = new Date(at);
    var isoLike = typeof at === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(at);
    if (!isoLike || isNaN(when.getTime())) return el('time', { text: at ? String(at) : '' });
    return [
      el('time', { datetime: at, title: fmtDateTime(at), text: fmtDateTime(at) }),
      el('span', { class: 'tl-rel', text: fmtRelative(at) })
    ];
  }

  function timelineItem(item) {
    return el('li', { class: timelineClass(item.type) },
      el('div', { class: 'tl-head' },
        el('strong', { class: 'tl-type', text: labelFor(TYPE_LABEL, item.type) || item.type || 'Activity' }),
        el('span', { class: 'tl-when' }, timelineWhen(item.at))),
      el('div', { class: 'tl-body' }, timelineBody(item.text, item.type)));
  }

  // Newest first. Only the first TIMELINE_PREVIEW entries are built until "Show all" is pressed.
  function buildTimeline(lead) {
    var items = (lead.timeline || []).slice().reverse();
    var heading = el('h3', { id: 'h-timeline', text: 'Timeline (' + items.length + ')' });
    if (!items.length) {
      return el('section', { class: 'dlg-section', 'aria-labelledby': 'h-timeline' }, heading,
        el('p', { class: 'muted', text: 'No activity yet.' }));
    }
    var list = el('ol', { class: 'timeline', id: 'tl-list' });
    var expanded = false;
    function fill() {
      clear(list);
      (expanded ? items : items.slice(0, TIMELINE_PREVIEW)).forEach(function (item) {
        list.appendChild(timelineItem(item));
      });
    }
    fill();
    var more = null;
    if (items.length > TIMELINE_PREVIEW) {
      more = el('button', {
        class: 'btn small tl-more', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'tl-list',
        text: 'Show all ' + items.length + ' events'
      });
      more.addEventListener('click', function () {
        expanded = !expanded;
        fill();
        more.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        more.textContent = expanded ? 'Show fewer events' : 'Show all ' + items.length + ' events';
      });
    }
    return el('section', { class: 'dlg-section', 'aria-labelledby': 'h-timeline' }, heading, list, more);
  }


  function onDelete() {
    var lead = state.lead;
    if (!lead) return;
    if (!window.confirm('Delete ' + (lead.name || 'this lead') + ' and its timeline? This cannot be undone.')) return;
    var session = dialogSession;
    run(function () {
      return api('DELETE', 'leads/' + encodeURIComponent(lead.id)).then(function () {
        showNotice('Lead deleted.', false);
        // Only when the dialog still shows this lead: otherwise another lead may be open now and must not be closed.
        if (session === dialogSession) {
          // The deleted row is about to disappear, so focus goes to the New lead button instead.
          returnFocus = { id: null, node: null };
          closeDetail();
        }
        return refresh();
      });
    });
  }

  /* ---------- Start ---------- */

  function init() {
    api('GET', 'session').then(function (data) {
      if (data && data.authenticated) return enterApp();
      renderLogin('');
    }, function (err) {
      renderLogin(friendly(err));
    });
  }

  // Public API for feature scripts (see src/features and crm-ui). Only the functions below are exposed.
  window.TTLCRM = Object.freeze({
    api: publicApi,
    el: el,
    registerView: registerView,
    toast: function (message, isError) { showNotice(String(message), Boolean(isError)); },
    openLead: openLeadFromView
  });

  init();
})();
