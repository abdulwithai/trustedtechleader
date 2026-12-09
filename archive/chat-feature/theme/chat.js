/*
 * Behavior: website chat launcher and panel. Port of src/components/chat/ChatWidget.tsx (mounted in src/app/layout.tsx,
 * hidden on /book and /book/... paths). Builds the markup at runtime and appends it to document.body, with the same
 * DOM structure and the same CSS module class names as the React component (see widgets-chat.md for the prefix).
 * Talks to the booking API through window.ttlApi (api.js): POST /chat/start, POST /chat/send (token in body),
 * GET /chat/poll (token only in X-Chat-Token), POST /chat/identify, and GET /config (first open with no conversation).
 * Conversation {id, token} lives in localStorage 'ttl_chat'; the unread marker id lives in 'ttl_chat_seen'.
 * Message text is only ever written with textContent: no innerHTML, no inline handlers.
 */
(function () {
  'use strict';

  var pathname = window.location.pathname;
  if (pathname === '/book' || pathname.indexOf('/book/') === 0) {
    return; // the booking pages are standalone: no chat launcher there (same rule as ChatWidget.tsx)
  }
  if (!window.ttlApi) {
    return; // the shared API helper did not load: do nothing
  }

  // CSS module prefix of the chat stylesheet in assets/css (chunk-22yu1j0ifor2j.css). Derived by Next from the build.
  // If the chunk is rebuilt the prefix changes: see wordpress/docs/widgets-chat.md.
  var CSS = '_52vinG_';
  var PANEL_ID = 'ttl-chat-panel';
  var INPUT_ID = 'ttl-chat-input';
  var NAME_ID = 'ttl-chat-name';
  var EMAIL_ID = 'ttl-chat-email';

  var STORE_KEY = 'ttl_chat';
  var SEEN_KEY = 'ttl_chat_seen';
  var POLL_OPEN_MS = 4000;
  var POLL_OPEN_HIDDEN_MS = 20000;
  var POLL_CLOSED_MS = 45000;
  var POLL_CLOSED_HIDDEN_MS = 120000;
  var POLL_BACKOFF_MAX_MS = 60000;
  var REQUEST_TIMEOUT_MS = 30000; // a send waits for the AI reply, which can take several seconds
  var MESSAGE_MAX = 2000;
  var SOURCE_MAX = 2048;
  var NAME_MAX = 100;
  var EMAIL_MAX = 254;
  var EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/; // mirrors the server rule
  var NETWORK_MESSAGE = 'We could not reach the chat just now. Please try again in a moment.';
  var ENDED_MESSAGE = 'This chat has ended. Send your message again to start a new one.';
  var FROM_LABEL = { visitor: 'You', bot: 'Automatic reply', owner: 'Trusted Tech Leader' };
  var INTRO_TEXT = 'Type your question below. An automatic reply comes straight away, and we answer as soon as we can.';
  var AI_DISCLOSURE = 'You’re chatting with an AI assistant. Messages are processed by Google Gemini, and we keep your chat so we can follow up.';
  var THANKS_TEXT = 'Thanks. We have your email and will follow up there too.';
  var EMAIL_ERROR_TEXT = 'Enter an email address like name@example.com.';
  var CAPTCHA_LOADING_TEXT = 'Loading the security check. Please try again in a moment.';
  var CAPTCHA_REQUIRED_TEXT = 'Please complete the security check.';
  var LENGTH_TEXT = 'Please keep messages to ' + MESSAGE_MAX + ' characters or fewer.';
  // Transient regions between the status line and the composer, in DOM order.
  var TRANSIENT_ORDER = ['email', 'thanks', 'error', 'captcha'];

  function c(name) {
    return CSS + name;
  }

  function el(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function fail(status, message) {
    var err = new Error(message);
    err.status = status;
    return err;
  }

  /** One JSON call through ttlApi. Resolves with the body on 2xx; rejects with status, message and retryAfter. */
  function call(path, method, body, headers) {
    var opts = { timeoutMs: REQUEST_TIMEOUT_MS };
    if (headers) opts.headers = headers;
    var req = method === 'GET' ? window.ttlApi.get(path, opts) : window.ttlApi.post(path, body, opts);
    return req.then(function (r) {
      if (r.ok) return r.data;
      var message = r.data && typeof r.data.message === 'string' ? r.data.message : NETWORK_MESSAGE;
      var err = fail(r.status, message);
      err.retryAfter = r.retryAfter;
      throw err;
    });
  }

  // ---------- storage (same keys and shapes as ChatWidget.tsx) ----------

  function readStored() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var value = JSON.parse(raw);
      return value && typeof value.id === 'string' && typeof value.token === 'string'
        ? { id: value.id, token: value.token }
        : null;
    } catch (e) {
      return null;
    }
  }

  function writeStored(value) {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(value));
    } catch (e) {
      // Storage blocked: the chat works for this page view only.
    }
  }

  function clearStored() {
    try {
      window.localStorage.removeItem(STORE_KEY);
      window.localStorage.removeItem(SEEN_KEY);
    } catch (e) {
      // Nothing to clear.
    }
  }

  function readSeen() {
    try {
      return window.localStorage.getItem(SEEN_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function writeSeen(id) {
    if (!id) return;
    try {
      window.localStorage.setItem(SEEN_KEY, id);
    } catch (e) {
      // The badge may repeat after a reload; nothing else breaks.
    }
  }

  // ---------- state ----------

  var state = {
    open: false,
    unread: false,
    messages: [],
    seenIds: Object.create(null),
    lastId: '',
    draft: '',
    honeypot: '',
    sending: false,
    aiChat: false,
    error: '',
    askEmail: false,
    emailDone: false,
    emailName: '',
    emailValue: '',
    emailError: '',
    emailSending: false,
    conversation: false,
    configLoaded: false,
    configRequested: false,
    captchaSiteKey: null
  };

  // DOM references for the open panel and the launcher. The panel is built on open and removed on close, as in React.
  var ui = {
    root: null,
    launcher: null,
    launcherLabel: null,
    badge: null,
    panel: null,
    header: null,
    log: null,
    intro: null,
    typing: null,
    status: null,
    composer: null,
    textarea: null,
    send: null,
    hp: null,
    nodes: {},
    emailInput: null,
    nameInput: null,
    emailSubmit: null,
    emailErr: null,
    captcha: null
  };

  // ---------- message helpers ----------

  function lastMessageId(list) {
    return list.length ? list[list.length - 1].id : '';
  }

  function hasUnseenReply(list, seen) {
    var idx = -1;
    if (seen) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === seen) {
          idx = i;
          break;
        }
      }
    }
    var start = idx >= 0 ? idx + 1 : 0;
    for (var j = start; j < list.length; j++) {
      if (list[j].from !== 'visitor') return true;
    }
    return false;
  }

  function timeLabel(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    try {
      return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  /** Adds the messages not seen yet (by id). Returns the fresh ones. */
  function addMessages(list) {
    var fresh = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || typeof m.id !== 'string' || state.seenIds[m.id]) continue;
      state.seenIds[m.id] = true;
      state.messages.push(m);
      fresh.push(m);
    }
    return fresh;
  }

  function messageEl(m) {
    var kind = m.from === 'visitor' ? c('msgVisitor') : m.from === 'owner' ? c('msgOwner') : c('msgBot');
    var wrap = el('div', c('msg') + ' ' + kind);
    var meta = el('span', c('msgMeta'));
    var label = Object.prototype.hasOwnProperty.call(FROM_LABEL, m.from) ? FROM_LABEL[m.from] : '';
    var time = timeLabel(m.at);
    meta.textContent = label + (time ? ' · ' + time : '');
    var text = el('p', c('msgText'));
    text.textContent = typeof m.text === 'string' ? m.text : '';
    wrap.appendChild(meta);
    wrap.appendChild(text);
    return wrap;
  }

  function scrollLog() {
    if (ui.log) ui.log.scrollTop = ui.log.scrollHeight;
  }

  function appendMessageEls(list) {
    if (!ui.log) return;
    for (var i = 0; i < list.length; i++) {
      var node = messageEl(list[i]);
      if (ui.typing) ui.log.insertBefore(node, ui.typing);
      else ui.log.appendChild(node);
    }
    syncIntro();
    scrollLog();
  }

  function clearLog() {
    if (!ui.log) return;
    while (ui.log.firstChild) ui.log.removeChild(ui.log.firstChild);
    ui.intro = null;
    ui.typing = null;
  }

  // ---------- launcher ----------

  function svgIcon() {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z');
    svg.appendChild(path);
    return svg;
  }

  function buildLauncher() {
    var button = el('button', c('launcher'));
    button.type = 'button';
    button.addEventListener('click', function () {
      setOpen(!state.open);
    });
    button.appendChild(svgIcon());
    var label = el('span', c('launcherLabel'));
    label.setAttribute('aria-hidden', 'true');
    button.appendChild(label);
    ui.launcher = button;
    ui.launcherLabel = label;
  }

  function syncLauncher() {
    if (!ui.launcher) return;
    ui.launcher.setAttribute('aria-expanded', state.open ? 'true' : 'false');
    if (state.open) ui.launcher.setAttribute('aria-controls', PANEL_ID);
    else ui.launcher.removeAttribute('aria-controls');
    ui.launcher.setAttribute('aria-label', state.open ? 'Close chat' : state.unread ? 'Open chat, new reply' : 'Chat with us');
    ui.launcherLabel.textContent = state.open ? 'Close' : 'Chat';
    if (state.unread && !state.open) {
      if (!ui.badge) {
        ui.badge = el('span', c('badge'));
        ui.badge.setAttribute('aria-hidden', 'true');
        ui.launcher.appendChild(ui.badge);
      }
    } else if (ui.badge) {
      ui.badge.parentNode.removeChild(ui.badge);
      ui.badge = null;
    }
  }

  function setUnread(value) {
    state.unread = value;
    syncLauncher();
  }

  // ---------- panel: build ----------

  function buildPanel() {
    var panel = el('section', c('panel'));
    panel.id = PANEL_ID;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Chat with Trusted Tech Leader');
    panel.addEventListener('keydown', onPanelKeyDown);

    var header = el('header', c('header'));
    var titles = el('div');
    var title = el('p', c('title'));
    title.textContent = 'Chat with us';
    var subtitle = el('p', c('subtitle'));
    subtitle.textContent = 'Ask a question. We reply here, and by email if you leave an address.';
    titles.appendChild(title);
    titles.appendChild(subtitle);
    var close = el('button', c('close'));
    close.type = 'button';
    close.setAttribute('aria-label', 'Close chat');
    close.addEventListener('click', function () {
      setOpen(false);
    });
    var cross = el('span');
    cross.setAttribute('aria-hidden', 'true');
    cross.textContent = '×';
    close.appendChild(cross);
    header.appendChild(titles);
    header.appendChild(close);

    var log = el('div', c('log'));
    log.setAttribute('role', 'log');
    log.setAttribute('aria-live', 'polite');
    log.setAttribute('aria-relevant', 'additions');
    log.setAttribute('aria-label', 'Messages');

    var status = el('div');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.className = 'visually-hidden';

    var composer = el('form', c('composer'));
    composer.addEventListener('submit', onSend);
    var hp = el('input', c('hp'));
    hp.type = 'text';
    hp.name = 'hp';
    hp.tabIndex = -1;
    hp.autocomplete = 'off';
    hp.setAttribute('aria-hidden', 'true');
    hp.value = state.honeypot;
    var srLabel = el('label', c('visuallyHidden'));
    srLabel.htmlFor = INPUT_ID;
    srLabel.textContent = 'Your message';
    var textarea = el('textarea', c('textarea'));
    textarea.id = INPUT_ID;
    textarea.rows = 2;
    textarea.maxLength = MESSAGE_MAX;
    textarea.placeholder = 'Type your message';
    textarea.value = state.draft;
    textarea.addEventListener('input', function () {
      state.draft = textarea.value;
      syncSend();
    });
    textarea.addEventListener('keydown', onComposerKeyDown);
    var send = el('button', c('button'));
    send.type = 'submit';
    composer.appendChild(hp);
    composer.appendChild(srLabel);
    composer.appendChild(textarea);
    composer.appendChild(send);

    panel.appendChild(header);
    panel.appendChild(log);
    panel.appendChild(status);
    panel.appendChild(composer);

    ui.panel = panel;
    ui.header = header;
    ui.log = log;
    ui.status = status;
    ui.composer = composer;
    ui.hp = hp;
    ui.textarea = textarea;
    ui.send = send;
    ui.nodes = {};
    ui.intro = null;
    ui.typing = null;
    ui.emailInput = null;
    ui.nameInput = null;
    ui.emailSubmit = null;
    ui.emailErr = null;
    ui.captcha = null;
  }

  /** Puts a transient node (email box, thanks, error, captcha) before the composer, in ORDER. */
  function placeTransient(key, node) {
    var idx = TRANSIENT_ORDER.indexOf(key);
    var before = ui.composer;
    for (var i = idx + 1; i < TRANSIENT_ORDER.length; i++) {
      if (ui.nodes[TRANSIENT_ORDER[i]]) {
        before = ui.nodes[TRANSIENT_ORDER[i]];
        break;
      }
    }
    ui.panel.insertBefore(node, before);
    ui.nodes[key] = node;
  }

  function removeNode(key) {
    var node = ui.nodes[key];
    if (node && node.parentNode) node.parentNode.removeChild(node);
    delete ui.nodes[key];
  }

  function buildEmailForm() {
    var form = el('form', c('emailBox'));
    form.noValidate = true;
    form.addEventListener('submit', onIdentify);
    var title = el('p', c('emailTitle'));
    title.textContent = 'Leave your email so we can follow up';
    var nameLabel = el('label', c('label'));
    nameLabel.htmlFor = NAME_ID;
    nameLabel.textContent = 'Name (optional)';
    var nameInput = el('input', c('input'));
    nameInput.type = 'text';
    nameInput.id = NAME_ID;
    nameInput.autocomplete = 'name';
    nameInput.maxLength = NAME_MAX;
    nameInput.value = state.emailName;
    nameInput.addEventListener('input', function () {
      state.emailName = nameInput.value;
    });
    var emailLabel = el('label', c('label'));
    emailLabel.htmlFor = EMAIL_ID;
    emailLabel.textContent = 'Email';
    var emailInput = el('input', c('input'));
    emailInput.type = 'email';
    emailInput.id = EMAIL_ID;
    emailInput.autocomplete = 'email';
    emailInput.maxLength = EMAIL_MAX;
    emailInput.required = true;
    emailInput.value = state.emailValue;
    emailInput.addEventListener('input', function () {
      state.emailValue = emailInput.value;
    });
    var submit = el('button', c('button'));
    submit.type = 'submit';
    form.appendChild(title);
    form.appendChild(nameLabel);
    form.appendChild(nameInput);
    form.appendChild(emailLabel);
    form.appendChild(emailInput);
    form.appendChild(submit);
    ui.nameInput = nameInput;
    ui.emailInput = emailInput;
    ui.emailSubmit = submit;
    ui.emailErr = null;
    return form;
  }

  // ---------- panel: sync from state (idempotent) ----------

  function syncSend() {
    if (!ui.send) return;
    ui.send.disabled = state.sending || state.draft.trim() === '';
    ui.send.textContent = state.sending ? 'Sending' : 'Send';
  }

  function syncIntro() {
    if (!ui.log) return;
    if (state.messages.length === 0) {
      if (!ui.intro) {
        ui.intro = el('p', c('intro'));
        ui.intro.textContent = INTRO_TEXT;
        ui.log.insertBefore(ui.intro, ui.log.firstChild);
      }
    } else if (ui.intro) {
      ui.log.removeChild(ui.intro);
      ui.intro = null;
    }
  }

  function syncTyping() {
    if (!ui.log) return;
    if (state.sending) {
      if (!ui.typing) {
        ui.typing = el('div', c('msg') + ' ' + c('msgBot'));
        ui.typing.setAttribute('aria-hidden', 'true');
        var dots = el('span', c('typing'));
        for (var i = 0; i < 3; i++) dots.appendChild(document.createElement('span'));
        ui.typing.appendChild(dots);
        ui.log.appendChild(ui.typing);
        scrollLog();
      }
    } else if (ui.typing) {
      ui.log.removeChild(ui.typing);
      ui.typing = null;
    }
    if (ui.status) ui.status.textContent = state.sending ? 'Assistant is typing…' : '';
  }

  function syncEmail() {
    var want = state.askEmail && !state.emailDone;
    if (want && !ui.nodes.email) {
      placeTransient('email', buildEmailForm());
    } else if (!want && ui.nodes.email) {
      removeNode('email');
      ui.nameInput = null;
      ui.emailInput = null;
      ui.emailSubmit = null;
      ui.emailErr = null;
    }
    if (!ui.nodes.email) return;
    ui.emailSubmit.disabled = state.emailSending;
    ui.emailSubmit.textContent = state.emailSending ? 'Sending...' : 'Send email';
    if (state.emailError) {
      if (!ui.emailErr) {
        ui.emailErr = el('p', c('error'));
        ui.emailErr.setAttribute('role', 'alert');
        ui.nodes.email.insertBefore(ui.emailErr, ui.emailSubmit);
      }
      ui.emailErr.textContent = state.emailError;
      ui.emailInput.setAttribute('aria-invalid', 'true');
    } else {
      if (ui.emailErr) {
        ui.nodes.email.removeChild(ui.emailErr);
        ui.emailErr = null;
      }
      ui.emailInput.removeAttribute('aria-invalid');
    }
  }

  function syncThanks() {
    if (state.emailDone && !ui.nodes.thanks) {
      var thanks = el('p', c('thanks'));
      thanks.setAttribute('role', 'status');
      thanks.textContent = THANKS_TEXT;
      placeTransient('thanks', thanks);
    } else if (!state.emailDone && ui.nodes.thanks) {
      removeNode('thanks');
    }
  }

  function syncError() {
    if (state.error) {
      if (!ui.nodes.error) {
        var err = el('p', c('error'));
        err.setAttribute('role', 'alert');
        placeTransient('error', err);
      }
      ui.nodes.error.textContent = state.error;
    } else if (ui.nodes.error) {
      removeNode('error');
    }
  }

  /** The security check is shown while the panel is open and there is no conversation yet (as in the source). */
  function syncCaptcha() {
    if (!ui.panel) return; // the config can arrive after the panel closed
    var want = !state.conversation && !!state.captchaSiteKey;
    if (want && !ui.nodes.captcha) {
      var host = el('div', c('captcha'));
      placeTransient('captcha', host);
      ui.captcha = window.ttlApi.turnstile(host);
    } else if (!want && ui.nodes.captcha) {
      removeNode('captcha');
      ui.captcha = null;
    }
  }

  function syncDisclosure() {
    if (state.aiChat && !ui.nodes.disclosure) {
      var p = el('p', c('disclosure'));
      p.textContent = AI_DISCLOSURE;
      ui.panel.appendChild(p);
      ui.nodes.disclosure = p;
    } else if (!state.aiChat && ui.nodes.disclosure) {
      removeNode('disclosure');
    }
  }

  function syncAll() {
    if (!ui.panel) return;
    syncIntro();
    syncTyping();
    syncEmail();
    syncThanks();
    syncError();
    syncCaptcha();
    syncDisclosure();
    syncSend();
  }

  // ---------- conversation state ----------

  function resetConversation() {
    clearStored();
    stopPoll();
    state.lastId = '';
    state.messages = [];
    state.seenIds = Object.create(null);
    state.unread = false;
    state.askEmail = false;
    state.aiChat = false;
    state.emailDone = false;
    state.conversation = false;
    clearLog();
    syncLauncher();
    syncAll();
  }

  /** Merges a server answer: new messages, the email prompt state, the AI flag. */
  function applyPayload(data) {
    if (!data || typeof data !== 'object') return;
    if (data.messages && data.messages.length > 0) {
      var incoming = data.messages;
      var last = incoming[incoming.length - 1];
      if (last && typeof last.id === 'string') state.lastId = last.id;
      var fresh = addMessages(incoming);
      if (fresh.length) {
        appendMessageEls(fresh);
        if (state.open) {
          writeSeen(lastMessageId(state.messages)); // the visitor can see it now
        } else {
          setUnread(hasUnseenReply(state.messages, readSeen()));
        }
      }
    }
    if (typeof data.askEmail === 'boolean') state.askEmail = data.askEmail && !data.emailKnown;
    if (typeof data.ai === 'boolean') state.aiChat = data.ai;
    syncAll();
  }

  /** Fetches the security-check site key (first open with no conversation). A failed fetch is retried on the next open or send. */
  function loadConfig() {
    if (state.configLoaded) {
      syncCaptcha();
      return;
    }
    if (state.configRequested) return;
    state.configRequested = true;
    window.ttlApi
      .get('/config', { timeoutMs: REQUEST_TIMEOUT_MS })
      .then(function (r) {
        if (!r.ok) {
          state.configRequested = false;
          return;
        }
        state.captchaSiteKey = (r.data && r.data.turnstileSiteKey) || null;
        state.configLoaded = true;
        syncCaptcha();
      })
      .catch(function () {
        state.configRequested = false;
      });
  }

  // ---------- polling (cadence and backoff as ChatWidget.tsx lines 16-21) ----------

  var pollSession = null;

  function stopPoll() {
    if (!pollSession) return;
    pollSession.cancelled = true;
    window.clearTimeout(pollSession.timer);
    document.removeEventListener('visibilitychange', pollSession.onVisibility);
    pollSession = null;
  }

  function startPoll() {
    stopPoll();
    var base = state.open ? POLL_OPEN_MS : POLL_CLOSED_MS;
    var floor = state.open ? POLL_OPEN_HIDDEN_MS : POLL_CLOSED_HIDDEN_MS;
    var s = { cancelled: false, busy: false, timer: 0, delay: base, onVisibility: null };
    pollSession = s;

    function schedule(ms) {
      if (s.cancelled) return;
      s.timer = window.setTimeout(poll, document.hidden ? Math.max(ms, floor) : ms);
    }

    function release() {
      s.busy = false;
    }

    function tick() {
      var stored = readStored();
      if (!stored) {
        schedule(s.delay);
        return Promise.resolve();
      }
      var path = '/chat/poll?id=' + encodeURIComponent(stored.id);
      if (state.lastId) path += '&after=' + encodeURIComponent(state.lastId);
      return call(path, 'GET', undefined, { 'X-Chat-Token': stored.token }).then(
        function (data) {
          if (s.cancelled) return;
          applyPayload(data);
          s.delay = base;
          schedule(s.delay);
        },
        function (err) {
          if (s.cancelled) return;
          var status = err.status || 0;
          if (status === 403 || status === 404) {
            resetConversation(); // bad token or gone: forget it, stop polling
            return;
          }
          if (status === 429 && err.retryAfter) {
            s.delay = Math.min(err.retryAfter * 1000, POLL_BACKOFF_MAX_MS);
          } else {
            s.delay = Math.min(s.delay * 2, POLL_BACKOFF_MAX_MS);
          }
          schedule(s.delay);
        }
      );
    }

    function poll() {
      if (s.busy || s.cancelled) return;
      s.busy = true;
      tick().then(release, release);
    }

    // Back in the foreground: poll now instead of waiting out the hidden-tab interval.
    s.onVisibility = function () {
      if (document.hidden || s.cancelled || s.busy || !readStored()) return;
      window.clearTimeout(s.timer);
      poll();
    };
    document.addEventListener('visibilitychange', s.onVisibility);
    poll();
  }

  /** Polls while the panel is open, or while a conversation is stored (for the unread dot). */
  function refreshPolling() {
    stopPoll();
    if (state.open || readStored()) startPoll();
  }

  // ---------- open / close ----------

  function setOpen(value) {
    if (value === state.open) return;
    if (value) openPanel();
    else closePanel();
  }

  /**
   * Focus can leave the panel: the Send button is disabled while a send is in flight and browsers then move focus to
   * <body>. While the panel is open, Escape and Tab from outside it are handled here too.
   */
  function onDocumentKeyDown(event) {
    if (!state.open || !ui.panel || ui.panel.contains(event.target)) return;
    if (event.key === 'Escape') {
      setOpen(false);
    } else if (event.key === 'Tab') {
      onPanelKeyDown(event);
    }
  }

  function openPanel() {
    state.open = true;
    document.addEventListener('keydown', onDocumentKeyDown);
    state.unread = false;
    writeSeen(lastMessageId(state.messages));
    state.conversation = readStored() !== null;
    buildPanel();
    ui.root.insertBefore(ui.panel, ui.launcher);
    syncLauncher();
    appendMessageEls(state.messages);
    syncAll();
    if (!state.conversation) loadConfig();
    refreshPolling();
    ui.textarea.focus();
  }

  function closePanel() {
    state.open = false;
    document.removeEventListener('keydown', onDocumentKeyDown);
    if (ui.panel) {
      state.honeypot = ui.hp ? ui.hp.value : state.honeypot;
      ui.root.removeChild(ui.panel);
    }
    ui.panel = null;
    ui.header = null;
    ui.log = null;
    ui.intro = null;
    ui.typing = null;
    ui.status = null;
    ui.composer = null;
    ui.textarea = null;
    ui.send = null;
    ui.hp = null;
    ui.nodes = {};
    ui.emailInput = null;
    ui.nameInput = null;
    ui.emailSubmit = null;
    ui.emailErr = null;
    ui.captcha = null;
    syncLauncher();
    refreshPolling();
    if (ui.launcher) ui.launcher.focus();
  }

  /** Esc closes; Tab stays inside the panel (focus trap). Same selector and rules as ChatWidget.tsx. */
  function onPanelKeyDown(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key !== 'Tab' || !ui.panel) return;
    var focusable = Array.prototype.slice.call(
      ui.panel.querySelectorAll('button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([tabindex="-1"])')
    );
    if (focusable.length === 0) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    var active = document.activeElement;
    var inside = ui.panel.contains(active);
    if (event.shiftKey && (active === first || !inside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !inside)) {
      event.preventDefault();
      first.focus();
    }
  }

  // ---------- send ----------

  function onComposerKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      onSend();
    }
  }

  function onSend(event) {
    if (event && event.preventDefault) event.preventDefault();
    var text = state.draft.trim();
    if (!text || state.sending) return;
    if (text.length > MESSAGE_MAX) {
      state.error = LENGTH_TEXT;
      syncAll();
      return;
    }
    var stored = readStored();
    if (!stored) {
      // A new conversation needs the security check first. The draft stays in the composer.
      if (!state.configLoaded) {
        state.error = CAPTCHA_LOADING_TEXT;
        syncAll();
        loadConfig();
        return;
      }
      if (state.captchaSiteKey && !(ui.captcha && ui.captcha.token())) {
        state.error = CAPTCHA_REQUIRED_TEXT;
        syncAll();
        return;
      }
    }

    var honeypot = ui.hp ? ui.hp.value : state.honeypot;
    state.sending = true;
    state.error = '';
    state.draft = '';
    if (ui.textarea) ui.textarea.value = '';
    syncAll();

    var request;
    if (!stored) {
      var body = { text: text, hp: honeypot };
      var source = window.ttlApi.source();
      if (source && JSON.stringify(source).length <= SOURCE_MAX) body.source = source;
      if (state.captchaSiteKey) body.turnstileToken = ui.captcha ? ui.captcha.token() : '';
      request = call('/chat/start', 'POST', body).then(function (data) {
        if (!data || typeof data.id !== 'string' || typeof data.token !== 'string') {
          throw fail(0, NETWORK_MESSAGE);
        }
        writeStored({ id: data.id, token: data.token });
        state.conversation = true;
        applyPayload(data);
        refreshPolling();
      });
    } else {
      request = call('/chat/send', 'POST', { id: stored.id, token: stored.token, text: text }).then(applyPayload);
    }

    request
      .catch(function (err) {
        var status = err && err.status ? err.status : 0;
        if (status === 403 || status === 404) {
          resetConversation();
          state.error = ENDED_MESSAGE;
        } else {
          state.error = err && err.message ? err.message : NETWORK_MESSAGE;
        }
        state.draft = text;
        if (ui.textarea) ui.textarea.value = text;
        if (!readStored() && ui.captcha) {
          // Tokens are single-use: after a failed start, the next try needs a fresh check.
          ui.captcha.reset();
        }
      })
      .then(function () {
        state.sending = false;
        syncAll();
      });
  }

  // ---------- email step ----------

  function onIdentify(event) {
    event.preventDefault();
    var stored = readStored();
    var email = state.emailValue.trim();
    if (!stored) return;
    if (!EMAIL_RE.test(email) || email.length > EMAIL_MAX) {
      state.emailError = EMAIL_ERROR_TEXT;
      syncAll();
      return;
    }
    state.emailSending = true;
    state.emailError = '';
    syncAll();
    call('/chat/identify', 'POST', {
      id: stored.id,
      token: stored.token,
      name: state.emailName.trim() || undefined,
      email: email
    })
      .then(function () {
        state.emailDone = true;
        state.askEmail = false;
        state.emailValue = '';
        state.emailName = '';
        state.emailError = '';
      })
      .catch(function (err) {
        var status = err && err.status ? err.status : 0;
        if (status === 403 || status === 404) resetConversation();
        state.emailError = err && err.message ? err.message : NETWORK_MESSAGE;
      })
      .then(function () {
        state.emailSending = false;
        syncAll();
      });
  }

  // ---------- mount ----------

  function init() {
    ui.root = el('div', c('root'));
    buildLauncher();
    ui.root.appendChild(ui.launcher);
    document.body.appendChild(ui.root);
    syncLauncher();
    refreshPolling(); // a stored conversation resumes after a reload
  }

  function start() {
    try {
      init();
    } catch (e) {
      // The markup or storage failed: leave the page as it is.
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
