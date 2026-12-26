/*
 * Behavior: manage-booking page on /book/manage/. Port of src/components/booking/ManageBooking.tsx.
 * Transport comes from api.js (window.ttlApi); the slot picker, zone preferences, calendar menu and error texts come
 * from booking.js (window.ttlBookingUi). booking.js loads first (file-name order), so it is available here.
 *
 * Token: #token= fragment first, then ?token=, then sessionStorage ttl_manage_token. The URL is cleaned at once and the
 * token is kept in sessionStorage so a refresh still works.
 * Mounts only on the `.book-card--narrow .book-card__body--single` shell, after its h1. Does nothing elsewhere.
 */
(function () {
  'use strict';

  if (!window.ttlApi || !window.ttlBookingUi) {
    return;
  }

  var API = window.ttlApi;

  /* Only http(s) addresses are ever used as links. A meeting link comes from the server but is still untrusted text. */
  function safeHttpUrl(u) {
    return typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null;
  }
  var UI = window.ttlBookingUi;
  var el = UI.el;

  var card = document.querySelector('.book-card--narrow .book-card__body--single');
  var h1 = card ? card.querySelector('.book-title') : null;
  if (!card || !h1) {
    return;
  }

  var TOKEN_STORAGE_KEY = 'ttl_manage_token';
  var MANAGE_PATH = '/book/manage/';
  var REASON_MAX = 500;

  var prefs = UI.createPrefs();
  var S = {
    uid: UI.nextId('mg'),
    loadState: 'loading',
    loadError: '',
    token: '',
    booking: null,
    config: null,
    view: 'details',
    reason: '',
    pendingStart: null,
    notice: '',
    busy: false,
    newBooking: null,
    picker: null,
    headingEl: null,
    refs: {}
  };

  /** Token from the fragment, else the query, else sessionStorage. The URL is cleaned when a token came from it. */
  function takeTokenFromLocation() {
    var found = '';
    var fromUrl = false;
    try {
      var fromHash = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token');
      var fromQuery = new URLSearchParams(window.location.search).get('token');
      found = (fromHash || fromQuery || '').trim();
      fromUrl = found.length > 0;
    } catch (e) {
      found = '';
    }
    if (fromUrl) {
      try {
        window.history.replaceState(null, '', window.location.pathname || MANAGE_PATH);
      } catch (e) { /* URL cleanup is best effort */ }
      try {
        sessionStorage.setItem(TOKEN_STORAGE_KEY, found);
      } catch (e) { /* storage can be blocked; the token stays in memory */ }
      return found;
    }
    try {
      return (sessionStorage.getItem(TOKEN_STORAGE_KEY) || '').trim();
    } catch (e) {
      return '';
    }
  }

  function derived() {
    var b = S.booking;
    var startIso = b && UI.validInstant(b.start) ? b.start : null;
    var isPast = startIso ? new Date(startIso).getTime() <= Date.now() : false;
    var isCancelled = !!b && b.status === 'cancelled';
    return {
      startIso: startIso,
      isPast: isPast,
      isCancelled: isCancelled,
      canChange: !!startIso && !isCancelled && !isPast,
      emailOn: UI.isEmailEnabled(S.config)
    };
  }

  function heading(id, text) {
    var h = el('h2', 'booking-step__title', text);
    h.id = S.uid + '-h-' + id;
    h.tabIndex = -1;
    S.headingEl = h;
    return h;
  }

  function alertWithLink(text) {
    var box = el('div', 'booking-alert');
    box.setAttribute('role', 'alert');
    box.appendChild(el('p', null, text));
    var p = document.createElement('p');
    var a = el('a', null, 'Book a new call');
    a.href = '/book/';
    p.appendChild(a);
    box.appendChild(p);
    return box;
  }

  function errorView() {
    var box = el('div', 'booking-alert');
    box.setAttribute('role', 'alert');
    box.appendChild(el('p', null, S.loadError || 'Something went wrong. Please try again.'));
    var retry = el('button', 'btn btn--secondary btn--sm', 'Try again');
    retry.type = 'button';
    retry.addEventListener('click', load);
    box.appendChild(retry);
    return box;
  }

  function cancelText(d) {
    var tail = d.emailOn ? 'both of us will be notified' : "we'll be notified";
    if (d.startIso) {
      return 'The call on ' + UI.formatDateTime(d.startIso, prefs.zone, prefs.hour12) + ' will be removed and ' + tail + '.';
    }
    return 'The call will be removed and ' + tail + '.';
  }

  function setNotice(text) {
    S.notice = text || '';
    var old = S.refs.notice;
    if (old && old.parentNode) old.parentNode.removeChild(old);
    S.refs.notice = null;
    if (text && S.refs.wrap) {
      var box = UI.alertBox(text);
      S.refs.wrap.insertBefore(box, S.refs.wrap.firstChild);
      S.refs.notice = box;
    }
  }

  function destroyPicker() {
    if (S.picker) {
      S.picker.destroy();
      S.picker = null;
    }
  }

  function pickerFor(config, selected) {
    return UI.createPicker({
      prefs: prefs,
      maxDaysAhead: config.maxDaysAhead,
      meetingMinutes: UI.minutesFor(config),
      token: S.token,
      selected: selected,
      heading: null,
      onSelect: onPickTime
    });
  }

  /** Rebuilds the "New time" bar above the actions of the reschedule view. */
  function updateConfirmBar() {
    var old = S.refs.confirmBar;
    if (old && old.parentNode) old.parentNode.removeChild(old);
    S.refs.confirmBar = null;
    S.refs.confirmBtn = null;
    var anchor = S.refs.backActions;
    if (!S.pendingStart || !anchor || !anchor.parentNode) return;
    var bar = el('div', 'booking-confirm-bar');
    bar.setAttribute('aria-live', 'polite');
    var p = document.createElement('p');
    p.appendChild(el('strong', null, 'New time:'));
    p.appendChild(document.createTextNode(' ' + UI.formatDateTime(S.pendingStart, prefs.zone, prefs.hour12)));
    bar.appendChild(p);
    var actions = el('div', 'booking-manage__actions');
    var btn = el('button', 'btn btn--primary', S.busy ? 'Moving your call…' : 'Confirm new time');
    btn.type = 'button';
    btn.disabled = S.busy;
    btn.setAttribute('aria-busy', String(S.busy));
    btn.addEventListener('click', onConfirmReschedule);
    actions.appendChild(btn);
    bar.appendChild(actions);
    anchor.parentNode.insertBefore(bar, anchor);
    S.refs.confirmBar = bar;
    S.refs.confirmBtn = btn;
  }

  /** Disabled and busy state of the controls in the current view, updated in place so focus is kept. */
  function refreshControls() {
    var r = S.refs;
    var d = derived();
    if (r.reschedule) r.reschedule.disabled = !d.canChange || S.busy || !S.config;
    if (r.cancelCall) r.cancelCall.disabled = !d.canChange || S.busy;
    if (r.confirm) {
      r.confirm.disabled = S.busy;
      r.confirm.setAttribute('aria-busy', String(S.busy));
      r.confirm.textContent = S.busy ? 'Cancelling…' : 'Yes, cancel the call';
    }
    if (r.keep) r.keep.disabled = S.busy;
    if (r.back) r.back.disabled = S.busy;
    updateConfirmBar();
  }

  /** Times in the page text follow the zone and clock format chosen in the picker. */
  function refreshTimeTexts() {
    var d = derived();
    var b = S.booking;
    if (S.refs.whenDd && d.startIso) S.refs.whenDd.textContent = UI.formatDateTime(d.startIso, prefs.zone, prefs.hour12);
    if (S.refs.cancelText) S.refs.cancelText.textContent = cancelText(d);
    if (S.refs.lead && d.startIso) S.refs.lead.textContent = 'Currently: ' + UI.formatDateTime(d.startIso, prefs.zone, prefs.hour12);
    if (S.refs.newTime && S.newBooking) S.refs.newTime.textContent = UI.formatDateTime(S.newBooking.start, prefs.zone, prefs.hour12);
    if (b) updateConfirmBar();
  }

  function detailsList(d) {
    var b = S.booking;
    var showMeet = !!safeHttpUrl(b.meetLink) && !d.isCancelled;
    var dl = el('dl', 'booking-manage__details');

    function row(label) {
      var div = document.createElement('div');
      div.appendChild(el('dt', null, label));
      var dd = document.createElement('dd');
      div.appendChild(dd);
      dl.appendChild(div);
      return dd;
    }

    if (d.startIso) {
      S.refs.whenDd = row('When');
      S.refs.whenDd.textContent = UI.formatDateTime(d.startIso, prefs.zone, prefs.hour12);
    }
    if (b.name) row('Name').textContent = b.name;
    if (b.email) row('Email').textContent = b.email;
    if (showMeet) {
      var link = el('a', null, 'Join the call');
      link.href = safeHttpUrl(b.meetLink);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.appendChild(el('span', 'visually-hidden', ' (opens in a new tab)'));
      row('Video call').appendChild(link);
    }
    return dl;
  }

  function buildDetailsView(d) {
    var section = el('section', 'booking-step');
    var h = heading('details', d.isCancelled ? 'This call is canceled' : S.booking.type === 'audit' ? 'Your AI security audit' : 'Your booked call');
    section.setAttribute('aria-labelledby', h.id);
    section.appendChild(h);

    var b = S.booking;
    var showMeet = !!safeHttpUrl(b.meetLink) && !d.isCancelled;
    if (d.startIso || b.name || b.email || showMeet) section.appendChild(detailsList(d));

    if (d.isCancelled) {
      var p = document.createElement('p');
      p.appendChild(document.createTextNode('Want to talk anyway? '));
      var link = el('a', null, 'Book a new time');
      link.href = '/book/';
      p.appendChild(link);
      p.appendChild(document.createTextNode('.'));
      section.appendChild(p);
    } else if (d.isPast) {
      section.appendChild(el('p', null, 'This call has already started or passed, so it can no longer be changed. Email us if you need help.'));
    } else {
      var actions = el('div', 'booking-manage__actions');
      var resched = el('button', 'btn btn--primary', 'Reschedule');
      resched.type = 'button';
      resched.addEventListener('click', openReschedule);
      S.refs.reschedule = resched;
      var cancelBtn = el('button', 'btn btn--secondary', 'Cancel call');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', function () {
        setNotice('');
        setView('cancel');
      });
      S.refs.cancelCall = cancelBtn;
      actions.appendChild(resched);
      actions.appendChild(cancelBtn);
      if (!S.config) {
        actions.appendChild(el('p', 'booking-field__hint', 'Rescheduling is temporarily unavailable. Please reload the page.'));
      }
      section.appendChild(actions);
    }
    return section;
  }

  function buildCancelView(d) {
    var section = el('section', 'booking-step');
    var h = heading('cancel', 'Cancel this call?');
    section.setAttribute('aria-labelledby', h.id);
    section.appendChild(h);

    var text = el('p', null, cancelText(d));
    S.refs.cancelText = text;
    section.appendChild(text);

    var field = el('div', 'booking-field');
    var reasonId = S.uid + '-reason';
    var label = document.createElement('label');
    label.htmlFor = reasonId;
    label.appendChild(document.createTextNode('Reason '));
    label.appendChild(el('span', 'booking-field__hint-inline', '(optional)'));
    field.appendChild(label);
    var textarea = document.createElement('textarea');
    textarea.id = reasonId;
    textarea.rows = 3;
    textarea.maxLength = REASON_MAX;
    textarea.value = S.reason;
    var count = el('p', 'booking-field__hint', (REASON_MAX - S.reason.length) + ' characters left');
    textarea.addEventListener('input', function () {
      S.reason = textarea.value;
      count.textContent = (REASON_MAX - S.reason.length) + ' characters left';
    });
    field.appendChild(textarea);
    field.appendChild(count);
    section.appendChild(field);

    var actions = el('div', 'booking-manage__actions');
    var confirm = el('button', 'btn btn--primary', 'Yes, cancel the call');
    confirm.type = 'button';
    confirm.addEventListener('click', onCancel);
    var keep = el('button', 'btn btn--secondary', 'Keep my call');
    keep.type = 'button';
    keep.addEventListener('click', function () { setView('details'); });
    S.refs.confirm = confirm;
    S.refs.keep = keep;
    actions.appendChild(confirm);
    actions.appendChild(keep);
    section.appendChild(actions);
    return section;
  }

  function buildRescheduleView(d) {
    var config = S.config;
    var section = el('section', 'booking-step');
    var h = heading('reschedule', 'Choose a new time');
    section.setAttribute('aria-labelledby', h.id);
    section.appendChild(h);

    if (d.startIso) {
      var lead = el('p', 'booking-step__lead', 'Currently: ' + UI.formatDateTime(d.startIso, prefs.zone, prefs.hour12));
      S.refs.lead = lead;
      section.appendChild(lead);
    }

    S.picker = pickerFor(config, S.pendingStart);
    section.appendChild(S.picker.el);

    var back = el('div', 'booking-manage__actions');
    var backBtn = el('button', 'btn btn--secondary', 'Back to my call');
    backBtn.type = 'button';
    backBtn.addEventListener('click', function () { setView('details'); });
    back.appendChild(backBtn);
    S.refs.back = backBtn;
    S.refs.backActions = back;
    section.appendChild(back);
    updateConfirmBar();
    return section;
  }

  function buildCancelledView(d) {
    var section = el('section', 'booking-step');
    var h = heading('cancelled', 'Your call is canceled');
    section.setAttribute('aria-labelledby', h.id);
    section.appendChild(h);
    if (d.emailOn) {
      section.appendChild(el('p', null, 'We have let the other side know. You will get a cancellation email shortly.'));
      var later = document.createElement('p');
      later.appendChild(document.createTextNode('Want to talk later? '));
      var link = el('a', null, 'Book a new time');
      link.href = '/book/';
      later.appendChild(link);
      later.appendChild(document.createTextNode('.'));
      section.appendChild(later);
    } else {
      var any = document.createElement('p');
      any.appendChild(document.createTextNode('Your call is canceled. You can '));
      var anyLink = el('a', null, 'book a new time');
      anyLink.href = '/book/';
      any.appendChild(anyLink);
      any.appendChild(document.createTextNode(' any time.'));
      section.appendChild(any);
    }
    return section;
  }

  function buildRescheduledView(d) {
    var nb = S.newBooking;
    var section = el('section', 'booking-step');
    var h = heading('rescheduled', 'Your call has moved');
    section.setAttribute('aria-labelledby', h.id);
    section.appendChild(h);

    var p = document.createElement('p');
    p.appendChild(document.createTextNode('New time: '));
    var strong = el('strong', null, UI.formatDateTime(nb.start, prefs.zone, prefs.hour12));
    S.refs.newTime = strong;
    p.appendChild(strong);
    p.appendChild(document.createTextNode(d.emailOn ? '. An updated invite is on its way to your email.' : '.'));
    section.appendChild(p);

    if (safeHttpUrl(nb.meetLink)) {
      var join = document.createElement('p');
      var joinLink = el('a', 'btn btn--primary', 'Join the call');
      joinLink.href = safeHttpUrl(nb.meetLink);
      joinLink.target = '_blank';
      joinLink.rel = 'noopener noreferrer';
      joinLink.appendChild(el('span', 'visually-hidden', ' (opens in a new tab)'));
      join.appendChild(joinLink);
      section.appendChild(join);
    }

    var calendar = UI.googleCalendarUrl(nb.start, nb.end, UI.minutesFor(S.config), nb.meetLink);
    if (calendar) {
      var calWrap = el('div', 'booking-confirm__cal');
      calWrap.appendChild(UI.addToCalendar({
        start: nb.start,
        end: nb.end,
        meetingMinutes: UI.minutesFor(S.config),
        meetLink: nb.meetLink
      }));
      section.appendChild(calWrap);
    }
    return section;
  }

  function buildReady() {
    var d = derived();
    var wrap = el('div', 'booking-manage');
    wrap.id = S.uid + '-manage';
    S.refs.wrap = wrap;
    if (S.notice) setNotice(S.notice);

    var view = null;
    if (S.view === 'details') view = buildDetailsView(d);
    else if (S.view === 'cancel') view = buildCancelView(d);
    else if (S.view === 'reschedule' && S.config) view = buildRescheduleView(d);
    else if (S.view === 'cancelled') view = buildCancelledView(d);
    else if (S.view === 'rescheduled' && S.newBooking) view = buildRescheduledView(d);
    if (view) wrap.appendChild(view);
    return wrap;
  }

  /** Rebuilds everything after the h1. Moves focus to the view heading only when asked (a view change). */
  function renderRoot(focus) {
    Array.prototype.slice.call(card.childNodes).forEach(function (node) {
      if (node !== h1) card.removeChild(node);
    });
    destroyPicker();
    S.refs = {};
    S.headingEl = null;

    if (S.loadState === 'loading') card.appendChild(UI.statusP('Loading your booking…'));
    else if (S.loadState === 'missing') card.appendChild(alertWithLink('This link is missing its booking token. Open the full "Manage your booking" link you saved when booking.'));
    else if (S.loadState === 'not_found') card.appendChild(alertWithLink('We could not find this booking. The link may be wrong, or the booking may have been removed.'));
    else if (S.loadState === 'error' || !S.booking) card.appendChild(errorView());
    else card.appendChild(buildReady());

    if (focus && S.headingEl) S.headingEl.focus();
  }

  function setView(view) {
    S.view = view;
    renderRoot(true);
  }

  function handleActionError(err) {
    if (err.code === 'not_found') {
      S.loadState = 'not_found';
      renderRoot(false);
      return;
    }
    setNotice(UI.errorMessage(err));
  }

  function onCancel() {
    if (!S.token || S.busy) return;
    S.busy = true;
    setNotice('');
    refreshControls();
    var reason = S.reason.trim();
    API.post('/cancel', { token: S.token, reason: reason || undefined }, { timeoutMs: 60000 }).then(function (res) {
      S.busy = false;
      if (res.ok) {
        S.booking.status = 'cancelled';
        setView('cancelled');
        return;
      }
      var err = UI.toError(res);
      if (err.code === 'already_cancelled') {
        S.booking.status = 'cancelled';
        setNotice(UI.errorMessage(err));
        setView('cancelled');
        return;
      }
      handleActionError(err);
      if (err.code === 'too_late') setView('details');
      else refreshControls();
    });
  }

  function onConfirmReschedule() {
    if (!S.token || !S.pendingStart || S.busy) return;
    S.busy = true;
    setNotice('');
    refreshControls();
    var start = S.pendingStart;
    API.post('/reschedule', { token: S.token, start: start }, { timeoutMs: 60000 }).then(function (res) {
      S.busy = false;
      if (res.ok) {
        var next = (res.data && res.data.booking) || {};
        if (!(next.start && next.end)) {
          // The service answered without the new times. Keep the times the visitor picked, with the same length as before.
          var keptLength = Date.parse(S.booking.end) - Date.parse(S.booking.start);
          next = { start: start, end: isFinite(keptLength) ? new Date(Date.parse(start) + keptLength).toISOString() : start, meetLink: next.meetLink };
        }
        if (next.start && next.end) {
          var meet = next.meetLink != null ? next.meetLink : S.booking.meetLink;
          S.booking.start = next.start;
          S.booking.end = next.end;
          S.booking.meetLink = meet;
          S.booking.status = 'confirmed';
          S.newBooking = { start: next.start, end: next.end, meetLink: meet || null };
        }
        S.pendingStart = null;
        setView('rescheduled');
        return;
      }
      var err = UI.toError(res);
      if (UI.isStaleSlotError(err)) {
        setNotice(UI.errorMessage(err));
        S.pendingStart = null;
        // Remount the picker so its slots are fetched again, as the React key change did.
        var old = S.picker;
        if (old && old.el.parentNode) {
          var fresh = pickerFor(S.config, null);
          old.el.parentNode.replaceChild(fresh.el, old.el);
          old.destroy();
          S.picker = fresh;
        }
        updateConfirmBar();
        refreshControls();
      } else if (err.code === 'too_late') {
        setNotice(UI.errorMessage(err));
        S.pendingStart = null;
        setView('details');
      } else {
        handleActionError(err);
        refreshControls();
      }
    });
  }

  function onPickTime(iso) {
    setNotice('');
    S.pendingStart = iso;
    if (S.picker) S.picker.setSelected(iso);
    updateConfirmBar();
  }

  function openReschedule() {
    setNotice('');
    S.pendingStart = null;
    setView('reschedule');
  }

  function load() {
    S.loadState = 'loading';
    renderRoot(false);
    Promise.all([
      API.post('/manage', { token: S.token }),
      API.get('/config')
    ]).then(function (results) {
      var res = results[0];
      var cfg = results[1];
      // A failed config load does not block the page. Rescheduling stays unavailable.
      S.config = cfg.ok ? cfg.data : null;
      if (res.ok) {
        S.booking = (res.data && res.data.booking) || null;
        UI.setCallType(S.booking && S.booking.type);
        S.loadState = 'ready';
      } else {
        var err = UI.toError(res);
        if (err.code === 'not_found') {
          S.loadState = 'not_found';
        } else {
          S.loadError = UI.errorMessage(err);
          S.loadState = 'error';
        }
      }
      renderRoot(false);
    });
  }

  prefs.subscribe(refreshTimeTexts);

  S.token = takeTokenFromLocation();
  if (!S.token) {
    S.loadState = 'missing';
    renderRoot(false);
  } else {
    load();
  }
})();
