/* TTL CRM: vanilla JS single-page UI. Talks to the relative api/ endpoints. No innerHTML with data. */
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

  function showNotice(message, isError) {
    notice.textContent = message;
    notice.className = 'notice' + (isError ? ' is-error' : '');
    notice.hidden = false;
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

  function fmtDate(value) {
    if (!value) return '';
    if (DATE_ONLY.test(value)) {
      var parts = value.split('-').map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString(undefined, { dateStyle: 'medium' });
    }
    return fmtDateTime(value);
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
        if (items.length) rows.push([label, items.join(' → ')]);
      } else if (typeof value === 'object') {
        rows = rows.concat(flatten(value, label + '.'));
      } else if (String(value).trim() !== '') {
        rows.push([label, String(value)]);
      }
    });
    return rows;
  }

  // Below 960px the detail panel is stacked under the leads table (see app.css), so it has to be scrolled to.
  function isNarrow() {
    return window.matchMedia && window.matchMedia('(max-width: 959px)').matches;
  }

  function scrollTo(id) {
    var node = document.getElementById(id);
    if (node && node.scrollIntoView) node.scrollIntoView({ block: 'start' });
  }

  /* ---------- Login ---------- */

  function renderLogin(message) {
    state.authed = false;
    state.lead = null;
    state.mode = null;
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
    var newButton = el('button', { class: 'btn primary', type: 'button', text: 'New lead', onclick: openNew });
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
    var detail = el('aside', { class: 'panel', id: 'detail', 'aria-label': 'Lead details', hidden: true });
    var layout = el('div', { class: 'layout', id: 'layout' }, list, detail);
    var leadsView = el('div', { class: 'view', id: 'view-leads', 'aria-label': 'Leads' },
      header,
      el('main', { id: 'main' }, layout));
    clear(app);
    app.appendChild(el('nav', { class: 'tabs', id: 'tabs', role: 'tablist', 'aria-label': 'Sections' }));
    app.appendChild(leadsView);
    views.forEach(mountView);
    shellMounted = true;
    renderChips();
    renderTable();
    renderDetail();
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
      return { key: s, label: STATUS_LABEL[s], count: state.counts ? state.counts[s] : 0 };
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
    return el('span', { class: 'badge badge-' + status, text: STATUS_LABEL[status] || status });
  }

  function renderTable() {
    var table = document.getElementById('leads-table');
    if (!table) return;
    clear(table);
    table.appendChild(el('caption', { class: 'visually-hidden', text: 'Leads' }));
    table.appendChild(el('thead', null, el('tr', null,
      el('th', { scope: 'col', text: 'Name' }),
      el('th', { scope: 'col', class: 'hide-sm', text: 'Email' }),
      el('th', { scope: 'col', text: 'Status' }),
      el('th', { scope: 'col', class: 'hide-sm', text: 'Source' }),
      el('th', { scope: 'col', text: 'Last activity' }),
      el('th', { scope: 'col', text: 'Follow-up' }))));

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
        class: 'link', type: 'button', text: lead.name || lead.email,
        'aria-current': selected ? 'true' : null,
        onclick: function () { openLead(lead.id); }
      });
      var row = el('tr', { class: selected ? 'is-selected' : '' },
        el('td', null, nameButton, lead.company ? el('span', { class: 'company', text: lead.company }) : null),
        el('td', { class: 'hide-sm', text: lead.email }),
        el('td', null, badge(lead.status)),
        el('td', { class: 'hide-sm', text: sourceSummary(lead.lastSource) || sourceSummary(lead.firstSource) || '—' }),
        el('td', null, el('time', { datetime: lead.lastActivityAt || '', text: fmtDateTime(lead.lastActivityAt) })),
        el('td', null, lead.nextFollowUp
          ? el('span', { class: isOverdue(lead.nextFollowUp) ? 'overdue' : '', text: fmtDate(lead.nextFollowUp) })
          : '—'));
      body.appendChild(row);
    });
    table.appendChild(body);
  }

  /* ---------- Detail panel ---------- */

  function openLead(id) {
    state.selectedId = id;
    state.mode = 'edit';
    return run(function () {
      return api('GET', 'leads/' + encodeURIComponent(id)).then(function (data) {
        if (state.selectedId !== id) return;
        state.lead = data.lead;
        renderTable();
        renderDetail();
        if (isNarrow()) scrollTo('detail');
      });
    });
  }

  function openNew() {
    state.selectedId = null;
    state.lead = null;
    state.mode = 'new';
    renderTable();
    renderDetail();
    if (isNarrow()) scrollTo('detail');
    var first = document.getElementById('f-name');
    if (first) first.focus();
  }

  function closeDetail() {
    state.selectedId = null;
    state.lead = null;
    state.mode = null;
    renderTable();
    renderDetail();
  }

  function renderDetail() {
    var aside = document.getElementById('detail');
    var layout = document.getElementById('layout');
    if (!aside) return;
    clear(aside);
    if (!state.mode) {
      aside.hidden = true;
      if (layout) layout.classList.remove('with-detail');
      return;
    }
    aside.hidden = false;
    if (layout) layout.classList.add('with-detail');
    var isNew = state.mode === 'new';
    var lead = state.lead || {};

    var heading = el('div', { class: 'detail-head' },
      el('h2', { text: isNew ? 'New lead' : (lead.name || 'Lead') }),
      el('div', { class: 'group' },
        el('button', { class: 'btn small back-link', type: 'button', text: 'Back to list', onclick: function () { scrollTo('list-panel'); } }),
        el('button', { class: 'btn small', type: 'button', text: 'Close', onclick: closeDetail })));

    var form = buildLeadForm(lead, isNew);
    var sections = [el('section', { class: 'detail' }, heading, form)];

    if (!isNew && state.lead) {
      sections.push(buildNoteSection(lead));
      sections.push(buildAttribution(lead));
      sections.push(buildTimeline(lead));
    }
    sections.forEach(function (s) { aside.appendChild(s); });
  }

  function field(id, label, control) {
    return el('div', { class: 'field' }, el('label', { for: id, text: label }), control);
  }

  function buildLeadForm(lead, isNew) {
    var errorLine = el('p', { class: 'error', role: 'alert' });
    var nameInput = el('input', { id: 'f-name', name: 'name', required: true, maxlength: 200, autocomplete: 'off', $value: lead.name || '' });
    var emailInput = el('input', { id: 'f-email', name: 'email', type: 'email', required: true, maxlength: 254, autocomplete: 'off', $value: lead.email || '' });
    var phoneInput = el('input', { id: 'f-phone', name: 'phone', type: 'tel', maxlength: 50, autocomplete: 'off', $value: lead.phone || '' });
    var companyInput = el('input', { id: 'f-company', name: 'company', maxlength: 200, autocomplete: 'off', $value: lead.company || '' });
    var websiteInput = el('input', { id: 'f-website', name: 'website', maxlength: 300, autocomplete: 'off', $value: lead.website || '' });
    var statusSelect = el('select', { id: 'f-status', name: 'status' }, STATUSES.map(function (s) {
      return el('option', { value: s, $selected: (lead.status || 'new') === s, text: STATUS_LABEL[s] });
    }));
    var tagsInput = el('input', { id: 'f-tags', name: 'tags', maxlength: 500, autocomplete: 'off', $value: (lead.tags || []).join(', ') });
    var valueInput = el('input', { id: 'f-value', name: 'value', type: 'number', min: 0, step: '0.01', inputmode: 'decimal', $value: lead.value === null || lead.value === undefined ? '' : String(lead.value) });
    var followInput = el('input', { id: 'f-follow', name: 'nextFollowUp', type: 'date', $value: lead.nextFollowUp && DATE_ONLY.test(lead.nextFollowUp) ? lead.nextFollowUp : (lead.nextFollowUp ? localDateString(new Date(lead.nextFollowUp)) : '') });
    var saveButton = el('button', { class: 'btn primary', type: 'submit', text: isNew ? 'Create lead' : 'Save changes' });
    var deleteButton = isNew ? null : el('button', { class: 'btn danger small', type: 'button', text: 'Delete lead', onclick: onDelete });

    var form = el('form', { class: 'lead-form', novalidate: true },
      el('div', { class: 'grid-2' },
        field('f-name', 'Name', nameInput),
        field('f-email', 'Email', emailInput),
        field('f-phone', 'Phone', phoneInput),
        field('f-company', 'Company', companyInput)),
      field('f-website', 'Website', websiteInput),
      el('div', { class: 'grid-2' },
        field('f-status', 'Status', statusSelect),
        field('f-value', 'Deal value (USD)', valueInput)),
      field('f-tags', 'Tags (comma separated)', tagsInput),
      field('f-follow', 'Next follow-up', followInput),
      errorLine,
      el('div', { class: 'form-actions' },
        el('div', { class: 'group' }, saveButton),
        deleteButton));

    form.addEventListener('submit', function (event) {
      event.preventDefault();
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
      var request = isNew
        ? api('POST', 'leads', body).then(function (data) {
          state.selectedId = data.lead.id;
          state.mode = 'edit';
          state.lead = data.lead;
          showNotice('Lead created.', false);
        })
        : api('PATCH', 'leads/' + encodeURIComponent(lead.id), body).then(function (data) {
          state.lead = data.lead;
          showNotice('Changes saved.', false);
        });
      run(function () {
        return request.then(function () {
          return refresh();
        }).then(function () {
          renderDetail();
          renderTable();
        });
      }).then(function () {
        saveButton.disabled = false;
      });
    });
    return form;
  }

  function buildNoteSection(lead) {
    var textarea = el('textarea', { id: 'note-text', name: 'note', maxlength: 5000, required: true, 'aria-describedby': 'note-help' });
    var errorLine = el('p', { class: 'error', role: 'alert' });
    var button = el('button', { class: 'btn', type: 'submit', text: 'Add note' });
    var form = el('form', { class: 'note-form' },
      el('label', { for: 'note-text', text: 'Add a note' }),
      textarea,
      el('p', { id: 'note-help', class: 'muted', text: 'Notes are saved to the timeline. Up to 5,000 characters.' }),
      errorLine,
      el('div', { class: 'form-actions' }, el('div', { class: 'group' }, button)));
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
        return api('POST', 'leads/' + encodeURIComponent(lead.id) + '/notes', { text: text }).then(function (data) {
          state.lead = data.lead;
          showNotice('Note added.', false);
          return refresh().then(function () {
            renderDetail();
          });
        });
      }).then(function () {
        button.disabled = false;
      });
    });
    return el('section', { class: 'detail', 'aria-labelledby': 'h-notes' },
      el('h3', { id: 'h-notes', text: 'Notes' }),
      form);
  }

  function attributionList(title, src) {
    var rows = flatten(src, '');
    return el('div', null,
      el('h4', { text: title }),
      rows.length
        ? el('dl', { class: 'kv' }, rows.map(function (row) {
          return [el('dt', { text: row[0] }), el('dd', { text: row[1] })];
        }))
        : el('p', { class: 'muted', text: 'Nothing recorded.' }));
  }

  function buildAttribution(lead) {
    return el('section', { class: 'detail', 'aria-labelledby': 'h-attr' },
      el('h3', { id: 'h-attr', text: 'Attribution' }),
      el('div', { class: 'attr-grid' },
        attributionList('First source', lead.firstSource),
        attributionList('Last source', lead.lastSource)));
  }

  function buildTimeline(lead) {
    var items = (lead.timeline || []).slice().reverse();
    var list = el('ol', { class: 'timeline' }, items.map(function (item) {
      return el('li', null,
        el('div', { class: 'meta' },
          el('strong', { text: TYPE_LABEL[item.type] || item.type }),
          el('time', { datetime: item.at, text: fmtDateTime(item.at) })),
        el('div', { class: 'body', text: item.text || '' }));
    }));
    return el('section', { class: 'detail', 'aria-labelledby': 'h-timeline' },
      el('h3', { id: 'h-timeline', text: 'Timeline (' + items.length + ')' }),
      items.length ? list : el('p', { class: 'muted', text: 'No activity yet.' }));
  }

  function onDelete() {
    var lead = state.lead;
    if (!lead) return;
    if (!window.confirm('Delete ' + (lead.name || 'this lead') + ' and its timeline? This cannot be undone.')) return;
    run(function () {
      return api('DELETE', 'leads/' + encodeURIComponent(lead.id)).then(function () {
        showNotice('Lead deleted.', false);
        closeDetail();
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
