/* TTL CRM: website chat. Inbox (conversations, replies, close/reopen, lead link) and bot settings.
   Loaded after sign-in through the feature's uiScript. Uses window.TTLCRM only. Text goes in with textContent
   (no innerHTML, no inline styles: the CRM CSP is 'self'). */
(function () {
  'use strict';

  var T = window.TTLCRM;
  if (!T || typeof T.registerView !== 'function') return;

  // TTLCRM.api takes (path, { method, body }); this keeps the (method, path, body) call style below.
  function api(method, path, body) {
    return T.api(path, { method: method, body: body });
  }

  var VIEW_ID = 'chat';
  var POLL_MS = 5000;
  var SEARCH_MS = 300;
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var FROM_LABEL = { visitor: 'Visitor', bot: 'Automatic reply', owner: 'You' };
  var el = T.el;

  var state = {
    container: null,
    body: null,
    tab: 'inbox', // 'inbox' | 'settings'
    status: 'open', // open | closed | all
    q: '',
    list: [],
    selectedId: null,
    conv: null, // detail of the selected conversation
    builtFor: null, // id the detail panel was built for
    timer: null,
    pollBusy: false,
    pollWarned: false,
    searchTimer: null,
    listEl: null,
    chipEls: {},
    detailEl: null,
    headEl: null,
    transcriptEl: null,
    shownCount: 0,
    textEl: null,
    sendBtn: null,
    ruleRows: [],
    ruleSeq: 0
  };

  // The stylesheet sits next to this script and is served from assets/. Added once.
  if (!document.querySelector('link[href="assets/chat.css"]')) {
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'assets/chat.css';
    document.head.appendChild(link);
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function failMessage(err) {
    if (err && err.status === 401) return 'Your session has ended. Reload the page to sign in again.';
    return (err && err.message) || 'Something went wrong. Please try again.';
  }

  function fail(err) {
    T.toast(failMessage(err), true);
  }

  function fmtTime(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }

  function isVisible() {
    return Boolean(state.container) && !state.container.hidden && !document.hidden;
  }

  /* ---------- Polling (CRM routes every 5 s while the view is visible) ---------- */

  function stopTimer() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
  }

  function startTimer() {
    stopTimer();
    state.timer = setInterval(tick, POLL_MS);
  }

  function tick() {
    if (!isVisible() || state.tab !== 'inbox' || state.pollBusy) return;
    state.pollBusy = true;
    var work = loadList();
    if (state.selectedId) {
      work = work.then(function () { return loadDetail(state.selectedId); });
    }
    work.then(function () {
      state.pollWarned = false;
    }, function (err) {
      // One notice per outage, not one every five seconds.
      if (!state.pollWarned) {
        state.pollWarned = true;
        fail(err);
      }
    }).then(function () {
      state.pollBusy = false;
    });
  }

  /* ---------- View ---------- */

  function render(container) {
    state.container = container;
    stopTimer();
    clearNode(container);
    var tabs = el('div', { class: 'chat-subtabs', role: 'tablist', 'aria-label': 'Chat sections' },
      subtab('inbox', 'Conversations'),
      subtab('settings', 'Bot settings'));
    state.body = el('div', { class: 'chat-body' });
    container.appendChild(tabs);
    container.appendChild(state.body);
    if (state.tab === 'settings') renderSettings(state.body);
    else renderInbox(state.body);
    startTimer();
  }

  function subtab(id, label) {
    return el('button', {
      class: 'tab chat-subtab',
      type: 'button',
      role: 'tab',
      'aria-selected': state.tab === id ? 'true' : 'false',
      text: label,
      onclick: function () {
        state.tab = id;
        render(state.container);
      }
    });
  }

  /* ---------- Inbox ---------- */

  function renderInbox(body) {
    state.chipEls = {};
    var chips = ['open', 'closed', 'all'].map(function (s) {
      var label = s === 'open' ? 'Open' : s === 'closed' ? 'Closed' : 'All';
      var chip = el('button', {
        class: 'chip',
        type: 'button',
        'aria-pressed': state.status === s ? 'true' : 'false',
        text: label,
        onclick: function () { setStatusFilter(s); }
      });
      state.chipEls[s] = chip;
      return chip;
    });
    var search = el('input', {
      type: 'search',
      id: 'chat-search',
      class: 'chat-search',
      placeholder: 'Search name or email',
      'aria-label': 'Search conversations',
      '$value': state.q,
      oninput: function (event) {
        clearTimeout(state.searchTimer);
        var value = event.target.value;
        state.searchTimer = setTimeout(function () {
          state.q = String(value).trim();
          loadList().catch(fail);
        }, SEARCH_MS);
      }
    });
    state.listEl = el('ul', { class: 'chat-list', 'aria-label': 'Conversations' });
    var listPanel = el('section', { class: 'panel chat-list-panel', 'aria-label': 'Conversation list' },
      el('div', { class: 'chips chat-chips', role: 'group', 'aria-label': 'Filter by status' }, chips),
      search,
      state.listEl);
    state.detailEl = el('section', { class: 'panel chat-detail', 'aria-label': 'Conversation' });
    state.builtFor = null;
    body.appendChild(el('div', { class: 'chat-inbox' }, listPanel, state.detailEl));

    renderList();
    if (state.conv && state.conv.id === state.selectedId) buildDetail();
    else showDetailPlaceholder('Select a conversation to read it and reply.');
    loadList().catch(fail);
  }

  function setStatusFilter(status) {
    state.status = status;
    Object.keys(state.chipEls).forEach(function (key) {
      state.chipEls[key].setAttribute('aria-pressed', key === status ? 'true' : 'false');
    });
    loadList().catch(fail);
  }

  function loadList() {
    var path = 'chat/conversations?status=' + encodeURIComponent(state.status) +
      (state.q ? '&q=' + encodeURIComponent(state.q) : '');
    return api('GET', path).then(function (data) {
      state.list = (data && data.conversations) || [];
      renderList();
    });
  }

  function renderList() {
    if (!state.listEl) return;
    clearNode(state.listEl);
    if (!state.list.length) {
      state.listEl.appendChild(el('li', { class: 'empty', text: 'No conversations here yet.' }));
      return;
    }
    state.list.forEach(function (c) {
      var selected = c.id === state.selectedId;
      var meta = [c.status === 'closed' ? 'Closed' : 'Open', c.leadId ? 'Lead linked' : null, fmtTime(c.lastActivityAt)]
        .filter(Boolean)
        .join(' · ');
      var row = el('button', {
        class: 'chat-row' + (selected ? ' is-selected' : ''),
        type: 'button',
        'aria-current': selected ? 'true' : null,
        onclick: function () { openConversation(c.id); }
      },
        el('span', { class: 'chat-row-top' },
          el('strong', { class: 'chat-row-name', text: c.name || c.email || 'Visitor' }),
          c.unread ? el('span', { class: 'chat-badge', text: String(c.unread), 'aria-label': c.unread + ' unread' }) : null),
        el('span', { class: 'chat-row-preview', text: c.preview || '' }),
        el('span', { class: 'chat-row-meta', text: meta }));
      state.listEl.appendChild(el('li', {}, row));
    });
  }

  function openConversation(id) {
    state.selectedId = id;
    renderList();
    state.conv = null;
    showDetailPlaceholder('Loading conversation...');
    loadDetail(id).then(function () {
      return loadList();
    }).catch(fail);
  }

  /** Fetches the full transcript (the server marks it read). Keeps the reply draft when the same chat refreshes. */
  function loadDetail(id) {
    return api('GET', 'chat/conversations/' + encodeURIComponent(id)).then(function (conv) {
      if (state.selectedId !== id) return;
      state.conv = conv;
      if (state.builtFor !== id || !state.detailEl || !state.detailEl.isConnected) {
        buildDetail();
      } else {
        buildHeader();
        buildTranscript();
        syncReplyState();
      }
    });
  }

  function showDetailPlaceholder(message) {
    state.builtFor = null;
    if (!state.detailEl) return;
    clearNode(state.detailEl);
    state.detailEl.appendChild(el('p', { class: 'empty', text: message }));
  }

  function buildDetail() {
    var conv = state.conv;
    if (!conv || !state.detailEl) return;
    state.builtFor = conv.id;
    state.shownCount = 0;
    clearNode(state.detailEl);
    state.headEl = el('header', { class: 'chat-detail-head' });
    state.transcriptEl = el('ol', { class: 'chat-transcript', role: 'log', 'aria-live': 'polite', 'aria-label': 'Messages' });
    state.textEl = el('textarea', {
      id: 'chat-reply-text',
      name: 'reply',
      class: 'chat-reply-text',
      maxlength: '2000',
      rows: '3',
      'aria-describedby': 'chat-reply-hint',
      onkeydown: function (event) {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault();
          submitReply();
        }
      }
    });
    state.sendBtn = el('button', { class: 'btn primary', type: 'submit', text: 'Send reply' });
    var form = el('form', { class: 'chat-reply', onsubmit: function (event) { event.preventDefault(); submitReply(); } },
      el('label', { for: 'chat-reply-text', text: 'Reply to the visitor' }),
      state.textEl,
      el('div', { class: 'chat-reply-foot' },
        el('span', { id: 'chat-reply-hint', class: 'muted', text: 'Replies appear in the visitor\'s chat within a few seconds. Ctrl+Enter sends.' }),
        state.sendBtn));
    state.detailEl.appendChild(state.headEl);
    state.detailEl.appendChild(state.transcriptEl);
    state.detailEl.appendChild(form);
    buildHeader();
    buildTranscript();
    syncReplyState();
  }

  function buildHeader() {
    var conv = state.conv;
    if (!conv || !state.headEl) return;
    clearNode(state.headEl);
    var closed = conv.status === 'closed';
    var actions = el('div', { class: 'chat-actions' });
    if (conv.leadId) {
      actions.appendChild(el('button', {
        class: 'btn small',
        type: 'button',
        text: 'Open lead',
        onclick: function () { T.openLead(conv.leadId); }
      }));
    }
    actions.appendChild(el('button', {
      class: 'btn small',
      type: 'button',
      text: closed ? 'Reopen' : 'Close',
      onclick: toggleStatus
    }));
    var contact = [];
    if (conv.email) contact.push(el('a', { href: 'mailto:' + conv.email, text: conv.email }));
    else contact.push(el('span', { text: 'No email yet' }));
    contact.push(el('span', { text: 'Started ' + fmtTime(conv.createdAt) }));
    state.headEl.appendChild(el('div', { class: 'chat-detail-title' },
      el('h3', { text: conv.name || conv.email || 'Visitor' }),
      el('span', { class: 'chat-status' + (closed ? ' is-closed' : ''), text: closed ? 'Closed' : 'Open' })));
    state.headEl.appendChild(el('p', { class: 'chat-contact muted' }, contact));
    state.headEl.appendChild(actions);
  }

  function buildTranscript() {
    var list = state.transcriptEl;
    var conv = state.conv;
    if (!list || !conv) return;
    var atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    var count = conv.messages.length;
    var grew = count > state.shownCount;
    clearNode(list);
    if (!count) list.appendChild(el('li', { class: 'empty', text: 'No messages yet.' }));
    conv.messages.forEach(function (m) {
      list.appendChild(el('li', { class: 'chat-msg chat-msg-' + m.from },
        el('div', { class: 'chat-msg-meta' },
          el('strong', { text: FROM_LABEL[m.from] || 'Message' }),
          el('span', { text: ' ' + fmtTime(m.at) })),
        el('div', { class: 'chat-msg-text', text: m.text })));
    });
    state.shownCount = count;
    if (atBottom || grew) list.scrollTop = list.scrollHeight;
  }

  function syncReplyState() {
    if (!state.textEl || !state.conv) return;
    var closed = state.conv.status === 'closed';
    state.textEl.disabled = closed;
    state.sendBtn.disabled = closed;
    state.textEl.setAttribute('placeholder', closed ? 'Reopen this conversation to reply.' : 'Type your reply...');
  }

  function submitReply() {
    if (!state.textEl || !state.conv || state.conv.status === 'closed') return;
    var text = state.textEl.value.trim();
    if (!text) return;
    var id = state.conv.id;
    state.sendBtn.disabled = true;
    api('POST', 'chat/conversations/' + encodeURIComponent(id) + '/reply', { text: text })
      .then(function () {
        // Clear the draft only when it still belongs to the same conversation.
        if (state.conv && state.conv.id === id && state.textEl) state.textEl.value = '';
        return loadDetail(id).then(function () { return loadList(); });
      })
      .catch(fail)
      .then(function () { syncReplyState(); });
  }

  function toggleStatus() {
    if (!state.conv) return;
    var id = state.conv.id;
    var next = state.conv.status === 'closed' ? 'open' : 'closed';
    api('PATCH', 'chat/conversations/' + encodeURIComponent(id), { status: next })
      .then(function (res) {
        if (state.conv && state.conv.id === id) {
          state.conv.status = res.status;
          state.conv.closedAt = res.closedAt;
          buildHeader();
          syncReplyState();
        }
        T.toast(next === 'closed' ? 'Conversation closed.' : 'Conversation reopened.');
        return loadList();
      })
      .catch(fail);
  }

  /* ---------- Bot settings ---------- */

  function field(id, labelText, control, hint) {
    return el('div', { class: 'field chat-field' },
      el('label', { for: id, text: labelText }),
      control,
      hint ? el('span', { class: 'muted chat-hint', text: hint }) : null);
  }

  function check(id, labelText, checked) {
    var box = el('input', { type: 'checkbox', id: id, '$checked': Boolean(checked) });
    return { box: box, node: el('div', { class: 'chat-check' }, box, el('label', { for: id, text: labelText })) };
  }

  function renderSettings(body) {
    var panel = el('section', { class: 'panel chat-settings', 'aria-label': 'Bot settings' },
      el('p', { class: 'muted', text: 'Loading settings...' }));
    body.appendChild(panel);
    api('GET', 'chat/settings').then(function (settings) {
      buildSettingsForm(panel, settings);
    }).catch(function (err) {
      clearNode(panel);
      panel.appendChild(el('p', { class: 'error', text: failMessage(err) }));
    });
  }

  function buildSettingsForm(panel, s) {
    clearNode(panel);
    state.ruleRows = [];
    var enabled = check('cs-enabled', 'Automatic replies are on', s.enabled);
    var greeting = el('textarea', { id: 'cs-greeting', rows: '2', maxlength: '500', '$value': s.greeting || '' });
    var offline = el('textarea', { id: 'cs-offline', rows: '3', maxlength: '500', '$value': s.offlineMessage || '' });
    var ask = el('input', { type: 'number', id: 'cs-ask', min: '0', max: '20', step: '1', '$value': String(s.askEmailAfter) });

    var hours = s.businessHours || null;
    var hoursOn = check('cs-hours-on', 'Use business hours', Boolean(hours));
    var dayBoxes = DAYS.map(function (name, i) {
      var box = el('input', { type: 'checkbox', id: 'cs-day-' + i, '$checked': Boolean(hours && hours.days.indexOf(i) !== -1) });
      return { box: box, node: el('label', { class: 'chat-day', for: 'cs-day-' + i }, box, el('span', { text: name })) };
    });
    var start = el('input', { type: 'time', id: 'cs-start', '$value': hours ? hours.start : '09:00' });
    var end = el('input', { type: 'time', id: 'cs-end', '$value': hours ? hours.end : '17:00' });

    var rulesBox = el('div', { class: 'chat-rules' });
    (s.rules || []).forEach(function (rule) { addRuleRow(rulesBox, rule); });
    var status = el('p', { class: 'chat-settings-status', role: 'status' });

    var save = el('button', {
      class: 'btn primary',
      type: 'button',
      text: 'Save bot settings',
      onclick: function () { saveSettings(panel, save, status); }
    });

    panel.appendChild(el('h3', { text: 'Automatic replies' }));
    panel.appendChild(enabled.node);
    panel.appendChild(field('cs-greeting', 'Greeting', greeting, 'Shown first when a chat starts.'));
    panel.appendChild(field('cs-offline', 'Offline message', offline,
      'Sent once per chat, while you have not replied and are outside business hours (or no hours are set).'));
    panel.appendChild(field('cs-ask', 'Ask for an email after this many visitor messages', ask,
      '0 means never ask. The visitor then sees an email form.'));

    panel.appendChild(el('fieldset', { class: 'chat-fieldset' },
      el('legend', { text: 'Business hours (optional)' }),
      hoursOn.node,
      el('div', { class: 'chat-days' }, dayBoxes.map(function (d) { return d.node; })),
      el('div', { class: 'chat-times' },
        field('cs-start', 'From', start),
        field('cs-end', 'To', end)),
      el('span', {
        class: 'muted chat-hint',
        text: 'Times use the owner time zone set on the server. Inside these hours the offline message is not sent.'
      })));

    panel.appendChild(el('h3', { text: 'Keyword rules' }));
    panel.appendChild(el('p', { class: 'muted', text: 'When a visitor message contains a keyword (whole word, any case), the answer is sent. The first matching active rule wins.' }));
    panel.appendChild(rulesBox);
    panel.appendChild(el('div', { class: 'form-actions' },
      el('button', {
        class: 'btn',
        type: 'button',
        text: 'Add rule',
        onclick: function () { addRuleRow(rulesBox, null); }
      }),
      save));
    panel.appendChild(status);

    // Keep references for saveSettings.
    panel.chatForm = {
      enabled: enabled.box, greeting: greeting, offline: offline, ask: ask,
      hoursOn: hoursOn.box, days: dayBoxes, start: start, end: end
    };
  }

  function addRuleRow(container, rule) {
    var n = ++state.ruleSeq;
    var r = rule || { id: null, keywords: [], answer: '', active: true };
    var kw = el('input', { type: 'text', id: 'rule-kw-' + n, maxlength: '400', '$value': (r.keywords || []).join(', ') });
    var ans = el('textarea', { id: 'rule-ans-' + n, rows: '2', maxlength: '1000', '$value': r.answer || '' });
    var active = check('rule-act-' + n, 'Active', r.active !== false);
    var entry = { id: r.id || null, kw: kw, ans: ans, active: active.box, node: null };
    entry.node = el('div', { class: 'chat-rule' },
      field('rule-kw-' + n, 'Keywords (comma separated, up to 10)', kw, 'Whole words, any case. Example: refund, refunds'),
      field('rule-ans-' + n, 'Automatic answer', ans),
      active.node,
      el('button', {
        class: 'btn small danger',
        type: 'button',
        text: 'Remove rule',
        onclick: function () {
          state.ruleRows = state.ruleRows.filter(function (e) { return e !== entry; });
          if (entry.node.parentNode) entry.node.parentNode.removeChild(entry.node);
        }
      }));
    state.ruleRows.push(entry);
    container.appendChild(entry.node);
  }

  function saveSettings(panel, button, status) {
    var f = panel.chatForm;
    if (!f) return;
    var rules = state.ruleRows.map(function (e) {
      return {
        id: e.id || undefined,
        keywords: e.kw.value.split(',').map(function (k) { return k.trim(); }).filter(Boolean),
        answer: e.ans.value.trim(),
        active: e.active.checked
      };
    });
    var chosenDays = [];
    f.days.forEach(function (d, i) { if (d.box.checked) chosenDays.push(i); });
    var payload = {
      enabled: f.enabled.checked,
      greeting: f.greeting.value.trim(),
      offlineMessage: f.offline.value.trim(),
      askEmailAfter: parseInt(f.ask.value, 10),
      rules: rules,
      businessHours: f.hoursOn.checked ? { days: chosenDays, start: f.start.value, end: f.end.value } : null
    };
    button.disabled = true;
    status.textContent = 'Saving...';
    api('PUT', 'chat/settings', payload).then(function (saved) {
      status.textContent = 'Saved.';
      T.toast('Bot settings saved.');
      buildSettingsForm(panel, saved);
    }).catch(function (err) {
      status.textContent = '';
      fail(err);
      button.disabled = false;
    });
  }

  T.registerView({ id: VIEW_ID, label: 'Chat', render: render });
})();
