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
    tab: 'inbox', // 'inbox' | 'settings' | 'ai'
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
      subtab('settings', 'Bot settings'),
      subtab('ai', 'AI assistant'));
    state.body = el('div', { class: 'chat-body' });
    container.appendChild(tabs);
    container.appendChild(state.body);
    if (state.tab === 'settings') renderSettings(state.body);
    else if (state.tab === 'ai') renderAi(state.body);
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

  /* ---------- AI assistant (Gemini key, model, switch) ---------- */

  // Server codes from ai.mjs (AiError) and the settings routes. Provider text is never shown; only these messages.
  var AI_CODE_TEXT = {
    ai_timeout: 'Google did not answer in time. Try again.',
    ai_network: 'The server could not reach Google. Check the server network.',
    ai_blocked: 'Google blocked the test request.',
    ai_bad_output: 'Google answered, but not in the expected format. Try another model name.',
    ai_error: 'The test failed on the server.'
  };

  function aiCodeText(code, reason) {
    if (AI_CODE_TEXT[code]) return AI_CODE_TEXT[code];
    var m = /^ai_http_(\d{3})$/.exec(code || '');
    if (m) {
      var st = m[1];
      if (st === '400' && reason === 'API_KEY_INVALID') return 'The key is wrong or revoked (HTTP 400). Save a new key.';
      if (st === '400') return 'Google rejected the request (HTTP 400). See what Google says below.';
      if (st === '401' || st === '403') return 'Google rejected the key or the model (HTTP ' + st + '). Check the key and model name.';
      if (st === '404') return 'Google does not know this model (HTTP 404). Check the model name.';
      if (st === '429') return 'Google rate limit reached (HTTP 429). Try again later.';
      return 'Google returned HTTP ' + st + '. Try again later.';
    }
    return 'The test failed.';
  }

  function aiStatusNodes(s) {
    if (s.needsReentry && !s.active) {
      return [el('strong', { text: 'Inactive' }), ': the saved key could not be read (the server secret changed). Enter the key again.'];
    }
    if (!s.configured) {
      return [el('strong', { text: 'Inactive' }), ': no Gemini key is set. The automatic rule bot answers visitors.'];
    }
    var nodes = [el('strong', { text: s.active ? 'Active' : 'Inactive' })];
    var source = s.source === 'ui' ? 'saved in the CRM' : 'from the GEMINI_API_KEY server setting';
    nodes.push(' · key ' + source + ' · key ending ••••' + (s.last4 || ''));
    if (!s.active) {
      nodes.push(' · ' + (s.enabled ? 'the server has CHAT_AI_ENABLED set to false.' : 'AI replies are switched off below.'));
    }
    return nodes;
  }

  function renderAi(body) {
    var panel = el('section', { class: 'panel chat-settings chat-ai', 'aria-label': 'AI assistant' },
      el('p', { class: 'muted', text: 'Loading AI settings...' }));
    body.appendChild(panel);
    api('GET', 'chat/ai-settings').then(function (s) {
      buildAi(panel, s, null);
    }).catch(function (err) {
      clearNode(panel);
      panel.appendChild(el('p', { class: 'error', role: 'alert', text: failMessage(err) }));
    });
  }

  /** @param {{ text: string, isError?: boolean } | null} notice shown in the status region after a rebuild */
  function buildAi(panel, s, notice) {
    clearNode(panel);
    var keyHint = el('span', { class: 'muted chat-hint', id: 'ai-key-hint',
      text: 'Paste a new key to replace the saved one. Leave empty to keep it. The saved key is never shown again.' });
    // No value is ever filled in: the saved key is not sent to the browser.
    var keyInput = el('input', {
      type: 'password', id: 'ai-key', autocomplete: 'new-password', spellcheck: 'false', maxlength: '200',
      'aria-describedby': 'ai-key-hint', placeholder: s.configured ? 'Leave empty to keep the saved key' : 'Paste your Gemini API key'
    });
    var modelInput = el('input', {
      type: 'text', id: 'ai-model', autocomplete: 'off', spellcheck: 'false', maxlength: '100',
      'aria-describedby': 'ai-model-hint', '$value': s.model || ''
    });
    var enabled = check('ai-enabled', 'AI replies are on', s.enabled);
    var status = el('p', { class: 'chat-settings-status', role: 'status' });
    var testResult = el('p', { class: 'chat-ai-test', role: 'status' });

    var save = el('button', { class: 'btn primary', type: 'button', text: 'Save AI settings',
      onclick: function () { saveAi(panel, save, status, keyInput, modelInput, enabled.box); } });
    // Test connection checks the SAVED key only, so it is disabled while a new key is typed in the field.
    var testHint = el('span', { class: 'muted chat-hint', id: 'ai-test-hint' });
    var test = el('button', { class: 'btn', type: 'button', text: 'Test connection', disabled: !s.configured,
      'aria-describedby': 'ai-test-hint',
      onclick: function () { testAi(test, testResult); } });
    keyInput.oninput = function () {
      var typed = keyInput.value.trim() !== '';
      test.disabled = typed || !s.configured;
      testHint.textContent = typed ? 'Save first to test the new key.' : '';
    };
    var remove = el('button', { class: 'btn small danger', type: 'button', text: 'Remove saved key',
      disabled: !(s.source === 'ui' || s.needsReentry),
      onclick: function () { removeAiKey(panel, remove); } });

    panel.appendChild(el('h3', { text: 'AI assistant' }));
    panel.appendChild(el('p', { class: 'chat-ai-status' }, aiStatusNodes(s)));
    panel.appendChild(el('p', { class: 'muted', text: 'The AI assistant replies to visitors on the website chat. Get a key at Google AI Studio (aistudio.google.com). The key is stored encrypted on the server and is never sent to visitors’ browsers.' }));
    panel.appendChild(el('div', { class: 'field chat-field' },
      el('label', { for: 'ai-key', text: 'Gemini API key' }),
      keyInput,
      keyHint));
    panel.appendChild(el('div', { class: 'field chat-field' },
      el('label', { for: 'ai-model', text: 'Model' }),
      modelInput,
      el('span', { class: 'muted chat-hint', id: 'ai-model-hint',
        text: 'Leave empty to use the server default (GEMINI_MODEL or the built-in model).' })));
    panel.appendChild(enabled.node);
    panel.appendChild(el('div', { class: 'form-actions' }, save, test, remove));
    panel.appendChild(testHint);
    panel.appendChild(testResult);
    panel.appendChild(status);
    // The live region is in the DOM now, so the change is announced.
    if (notice) {
      status.textContent = notice.text;
      if (notice.isError) status.className = 'chat-settings-status error';
    }
  }

  function saveAi(panel, button, status, keyInput, modelInput, enabledBox) {
    var payload = { model: modelInput.value.trim(), enabled: enabledBox.checked };
    var key = keyInput.value.trim();
    if (key) payload.apiKey = key;
    button.disabled = true;
    status.textContent = 'Saving...';
    api('PUT', 'chat/ai-settings', payload).then(function (saved) {
      // The key input is cleared: the rebuilt form starts empty.
      buildAi(panel, saved, { text: 'Saved.' });
      T.toast('AI settings saved.');
    }).catch(function (err) {
      button.disabled = false;
      status.textContent = failMessage(err);
      status.className = 'chat-settings-status error';
    });
  }

  function testAi(button, result) {
    button.disabled = true;
    result.className = 'chat-ai-test';
    result.textContent = 'Testing the connection...';
    api('POST', 'chat/ai-settings/test').then(function (res) {
      button.disabled = false;
      if (res && res.ok) {
        result.textContent = 'OK: Google accepted the saved key and model.';
      } else {
        result.className = 'chat-ai-test error';
        result.textContent = 'Test failed: ' + aiCodeText(res && res.code, res && res.reason) + ' (' + ((res && res.code) || 'unknown') + ')';
        var said = [res && res.reason, res && res.detail].filter(Boolean).join(' - ');
        if (said) {
          // Text nodes only (no innerHTML): Google's detail is shown as plain text.
          result.appendChild(document.createElement('br'));
          result.appendChild(document.createTextNode('Google says: ' + said));
        }
      }
    }).catch(function (err) {
      button.disabled = false;
      result.className = 'chat-ai-test error';
      result.textContent = failMessage(err);
    });
  }

  function removeAiKey(panel, button) {
    var ok = window.confirm('Remove the saved Gemini key? The assistant then uses GEMINI_API_KEY from the server, if it is set, or stays off.');
    if (!ok) return;
    button.disabled = true;
    api('DELETE', 'chat/ai-settings/key').then(function (s) {
      buildAi(panel, s, { text: 'Saved key removed.' });
      T.toast('Saved Gemini key removed.');
    }).catch(function (err) {
      button.disabled = false;
      fail(err);
    });
  }

  T.registerView({ id: VIEW_ID, label: 'Chat', render: render });
})();
