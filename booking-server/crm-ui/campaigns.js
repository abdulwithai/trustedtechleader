/* TTL CRM: Campaigns view (broadcasts, drip sequences, review requests, suppression, templates).
 * Registers itself with window.TTLCRM. No innerHTML: every value is set as text. */
(function () {
  'use strict';
  if (!window.TTLCRM || typeof window.TTLCRM.registerView !== 'function') return;

  var el = window.TTLCRM.el;
  var STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];
  var STATUS_LABEL = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', proposal: 'Proposal', won: 'Won', lost: 'Lost' };
  var TRIGGERS = [
    ['booking', 'Booked a call'],
    ['form', 'Submitted a form'],
    ['chat', 'Started a chat'],
    ['contact', 'Sent the contact form'],
    ['tag', 'Has a tag'],
    ['manual', 'Added by hand only']
  ];
  var BC_STATUS = { draft: 'Draft', scheduled: 'Scheduled', sending: 'Sending', done: 'Done', cancelled: 'Cancelled' };
  var SUBS = [
    ['templates', 'Templates'],
    ['broadcasts', 'Broadcasts'],
    ['sequences', 'Sequences'],
    ['reviews', 'Review requests'],
    ['suppression', 'Suppression list']
  ];
  var MERGE_HELP = 'Merge fields: {{name}} (full name), {{firstName}} (first name, or "there"), {{company}}. ' +
    'Leave a blank line between paragraphs. Every email gets an unsubscribe link and the postal address from the server settings.';
  var seq = 0;

  var state = {
    sub: 'templates',
    overview: null,
    templates: [],
    broadcasts: [],
    sequences: [],
    reviews: null,
    suppression: [],
    editing: null, // { kind: 'template' | 'broadcast' | 'sequence', item: object|null }
    root: null
  };

  /* ---------- helpers ---------- */

  function api(method, path, body) {
    return window.TTLCRM.api(path, { method: method, body: body });
  }

  function fail(err) {
    window.TTLCRM.toast(err && err.message ? err.message : 'Something went wrong. Please try again.', true);
  }

  function say(message) {
    window.TTLCRM.toast(message, false);
  }

  function run(action) {
    return Promise.resolve().then(action).catch(fail);
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function uid(prefix) {
    seq += 1;
    return prefix + '-' + seq;
  }

  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  /** Local date-time input value (YYYY-MM-DDTHH:mm) for a Date. */
  function localInputValue(date) {
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate()) + 'T' + two(date.getHours()) + ':' + two(date.getMinutes());
  }

  function field(label, control, hint) {
    var id = control.id || uid('f');
    control.id = id;
    return el('div', { class: 'cmp-field' },
      el('label', { for: id, text: label }),
      control,
      hint ? el('p', { class: 'cmp-help', text: hint }) : null);
  }

  function button(label, onclick, kind) {
    return el('button', { class: 'btn ' + (kind || ''), type: 'button', text: label, onclick: onclick });
  }

  function templateName(id) {
    for (var i = 0; i < state.templates.length; i++) {
      if (state.templates[i].id === id) return state.templates[i].name;
    }
    return 'Unknown template';
  }

  function triggerLabel(s) {
    if (s.trigger === 'tag') return 'Has tag “' + s.triggerTag + '”';
    for (var i = 0; i < TRIGGERS.length; i++) if (TRIGGERS[i][0] === s.trigger) return TRIGGERS[i][1];
    return s.trigger;
  }

  function statusSelect(id, value, options) {
    return el('select', { id: id }, options.map(function (o) {
      return el('option', { value: o[0], text: o[1], $selected: o[0] === value });
    }));
  }

  /* ---------- data ---------- */

  function loadOverview() {
    return api('GET', 'campaigns/overview').then(function (data) {
      state.overview = data;
    });
  }

  function loadSub() {
    var sub = state.sub;
    if (sub === 'templates') return api('GET', 'campaigns/templates').then(function (d) { state.templates = d.templates; });
    if (sub === 'broadcasts') {
      return Promise.all([api('GET', 'campaigns/broadcasts'), api('GET', 'campaigns/templates')]).then(function (r) {
        state.broadcasts = r[0].broadcasts;
        state.templates = r[1].templates;
      });
    }
    if (sub === 'sequences') {
      return api('GET', 'campaigns/sequences').then(function (d) {
        state.sequences = d.sequences;
        state.templates = d.templates;
      });
    }
    if (sub === 'reviews') return api('GET', 'campaigns/reviews').then(function (d) { state.reviews = d; });
    if (sub === 'suppression') return api('GET', 'campaigns/suppression').then(function (d) { state.suppression = d.suppression; });
    return Promise.resolve();
  }

  /** Reloads the overview and the current tab, then paints. */
  function reload() {
    return loadOverview().then(loadSub).then(paint);
  }

  /* ---------- frame ---------- */

  function banner() {
    var o = state.overview;
    var items = [
      el('p', { text: 'Campaign emails go out through Zoho Mail. Zoho Mail is a normal mailbox, not a bulk mail service: it limits how many outside emails one account can send and forbids bulk mail. Keep lists small and only email people who asked to hear from you.' })
    ];
    if (o) {
      items.push(el('p', { text: 'Sending is capped at ' + o.settings.maxPerHour + ' emails per rolling hour (CAMPAIGN_MAX_PER_HOUR on the server). Broadcasts are limited to ' + o.settings.maxRecipients + ' people each.' }));
      if (!o.settings.postalAddressSet) {
        items.push(el('p', { class: 'cmp-warn', role: 'alert', text: 'No postal address is set on the server. Nothing is sent, and broadcasts cannot be scheduled, until CAMPAIGN_SENDER_ADDRESS_LINE is set (required by CAN-SPAM).' }));
      }
      if (!o.settings.emailConfigured) {
        items.push(el('p', { class: 'cmp-warn', role: 'alert', text: 'Email is not configured on the server. Queued emails will wait until it is.' }));
      }
    }
    return el('div', { class: 'cmp-banner' }, items);
  }

  function subTabs() {
    return el('div', { class: 'cmp-subtabs', role: 'tablist', 'aria-label': 'Campaign sections' }, SUBS.map(function (s) {
      var on = state.sub === s[0];
      return el('button', {
        class: 'cmp-subtab' + (on ? ' is-on' : ''), type: 'button', role: 'tab', 'aria-selected': on ? 'true' : 'false', text: s[1],
        onclick: function () {
          state.sub = s[0];
          state.editing = null;
          run(function () { return loadSub().then(paint); });
        }
      });
    }));
  }

  function paint() {
    var root = state.root;
    if (!root) return;
    clear(root);
    root.appendChild(el('h2', { class: 'cmp-title', text: 'Campaigns' }));
    root.appendChild(banner());
    root.appendChild(subTabs());
    var panel;
    if (state.sub === 'templates') panel = templatesPanel();
    else if (state.sub === 'broadcasts') panel = broadcastsPanel();
    else if (state.sub === 'sequences') panel = sequencesPanel();
    else if (state.sub === 'reviews') panel = reviewsPanel();
    else panel = suppressionPanel();
    root.appendChild(el('section', { class: 'cmp-panel', 'aria-label': SUBS.filter(function (s) { return s[0] === state.sub; })[0][1] }, panel));
  }

  function empty(text) {
    return el('p', { class: 'muted', text: text });
  }

  /* ---------- templates ---------- */

  function templatesPanel() {
    if (state.editing && state.editing.kind === 'template') return templateForm(state.editing.item);
    return el('div', null,
      el('div', { class: 'cmp-toolbar' }, button('New template', function () {
        state.editing = { kind: 'template', item: null };
        paint();
      }, 'primary')),
      state.templates.length
        ? el('ul', { class: 'cmp-list' }, state.templates.map(function (t) {
          return el('li', { class: 'cmp-row' },
            el('div', { class: 'cmp-row-main' },
              el('strong', { text: t.name }),
              el('span', { class: 'muted', text: 'Subject: ' + t.subject })),
            el('div', { class: 'cmp-actions' },
              button('Edit', function () { state.editing = { kind: 'template', item: t }; paint(); }),
              button('Delete', function () {
                if (!window.confirm('Delete the template “' + t.name + '”? This cannot be undone.')) return;
                run(function () { return api('DELETE', 'campaigns/templates/' + encodeURIComponent(t.id)).then(function () { say('Template deleted.'); return reload(); }); });
              }, 'danger')));
        }))
        : empty('No templates yet. A template is the subject and body of an email.'));
  }

  function templateForm(t) {
    var name = el('input', { type: 'text', maxlength: '120', required: true, $value: t ? t.name : '' });
    var subject = el('input', { type: 'text', maxlength: '300', required: true, $value: t ? t.subject : '' });
    var body = el('textarea', { rows: '12', required: true, $value: t ? t.body : '' });
    var preview = el('div', { class: 'cmp-preview', role: 'status' });
    var form = el('form', { class: 'cmp-form', novalidate: true },
      field('Name (for you)', name),
      field('Subject', subject, MERGE_HELP),
      field('Body', body),
      preview,
      el('div', { class: 'cmp-actions' },
        button('Preview', function () {
          run(function () {
            return api('POST', 'campaigns/templates/preview', { subject: subject.value, body: body.value }).then(function (d) {
              clear(preview);
              preview.appendChild(el('p', { class: 'cmp-help', text: 'Preview with sample values (Jane Example, Example Co). Nothing is sent.' }));
              if (d.problems && d.problems.length) preview.appendChild(el('p', { class: 'cmp-warn', role: 'alert', text: d.problems.join(' ') }));
              preview.appendChild(el('p', { text: 'Subject: ' + d.subject }));
              preview.appendChild(el('pre', { class: 'cmp-pre', text: d.text }));
            });
          });
        }),
        el('button', { class: 'btn primary', type: 'submit', text: 'Save template' }),
        button('Cancel', function () { state.editing = null; paint(); })));
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var payload = { name: name.value, subject: subject.value, body: body.value };
      run(function () {
        var path = t ? 'campaigns/templates/' + encodeURIComponent(t.id) : 'campaigns/templates';
        return api(t ? 'PATCH' : 'POST', path, payload).then(function () {
          state.editing = null;
          say('Template saved.');
          return reload();
        });
      });
    });
    return el('div', null, el('h3', { text: t ? 'Edit template' : 'New template' }), form);
  }

  /* ---------- broadcasts ---------- */

  function broadcastsPanel() {
    if (state.editing && state.editing.kind === 'broadcast') return broadcastForm(state.editing.item);
    if (!state.templates.length) return empty('Create a template first (Templates tab). A broadcast sends one template to a segment.');
    return el('div', null,
      el('div', { class: 'cmp-toolbar' }, button('New broadcast', function () {
        state.editing = { kind: 'broadcast', item: null };
        paint();
      }, 'primary')),
      state.broadcasts.length
        ? el('ul', { class: 'cmp-list' }, state.broadcasts.map(broadcastRow))
        : empty('No broadcasts yet.'));
  }

  function broadcastRow(b) {
    var s = b.stats || { queued: 0, sent: 0, failed: 0, skipped: 0 };
    var detail = b.status === 'draft' ? 'Not scheduled' : (b.status === 'scheduled' ? 'Goes out ' + fmt(b.scheduledAt) : 'Queued ' + s.queued + ' · sent ' + s.sent + ' · failed ' + s.failed + ' · skipped ' + s.skipped);
    var actions = [];
    if (b.status === 'draft') {
      actions.push(button('Edit', function () { state.editing = { kind: 'broadcast', item: b }; paint(); }));
      actions.push(button('Delete', function () {
        if (!window.confirm('Delete the draft “' + b.name + '”?')) return;
        run(function () { return api('DELETE', 'campaigns/broadcasts/' + encodeURIComponent(b.id)).then(function () { say('Draft deleted.'); return reload(); }); });
      }, 'danger'));
    }
    if (b.status === 'scheduled') {
      actions.push(button('Unschedule', function () {
        run(function () { return api('POST', 'campaigns/broadcasts/' + encodeURIComponent(b.id) + '/unschedule').then(function () { say('Back to draft.'); return reload(); }); });
      }));
    }
    if (b.status === 'draft' || b.status === 'scheduled' || b.status === 'sending') {
      actions.push(button('Cancel', function () {
        if (!window.confirm('Cancel “' + b.name + '”? Emails not yet sent will not go out.')) return;
        run(function () { return api('POST', 'campaigns/broadcasts/' + encodeURIComponent(b.id) + '/cancel').then(function () { say('Broadcast cancelled.'); return reload(); }); });
      }, 'danger'));
    }
    return el('li', { class: 'cmp-row' },
      el('div', { class: 'cmp-row-main' },
        el('strong', { text: b.name }),
        el('span', { class: 'muted', text: templateName(b.templateId) + ' · ' + (BC_STATUS[b.status] || b.status) + ' · ' + detail })),
      el('div', { class: 'cmp-actions' }, actions));
  }

  function segmentFromForm(parts) {
    var statuses = STATUSES.filter(function (s) { return parts.statusBoxes[s].checked; });
    var tags = parts.tags.value.split(',').map(function (t) { return t.trim(); }).filter(Boolean);
    var createdAfter = parts.createdAfter.value ? new Date(parts.createdAfter.value + 'T00:00:00').toISOString() : null;
    return { statuses: statuses, tags: tags, createdAfter: createdAfter };
  }

  function broadcastForm(b) {
    var parts = {};
    parts.name = el('input', { type: 'text', maxlength: '120', required: true, $value: b ? b.name : '' });
    var tplOptions = state.templates.map(function (t) { return [t.id, t.name]; });
    parts.template = statusSelect(uid('bc-tpl'), b ? b.templateId : tplOptions[0][0], tplOptions);
    parts.statusBoxes = {};
    var boxes = STATUSES.map(function (s) {
      var box = el('input', { type: 'checkbox', $checked: b ? b.segment.statuses.indexOf(s) !== -1 : false, value: s });
      parts.statusBoxes[s] = box;
      box.addEventListener('change', scheduleCount);
      return el('label', { class: 'cmp-check' }, box, ' ' + STATUS_LABEL[s]);
    });
    parts.tags = el('input', { type: 'text', $value: b ? b.segment.tags.join(', ') : '', placeholder: 'e.g. webinar, vip' });
    parts.createdAfter = el('input', { type: 'date', $value: b && b.segment.createdAfter ? b.segment.createdAfter.slice(0, 10) : '' });
    parts.tags.addEventListener('input', scheduleCount);
    parts.createdAfter.addEventListener('change', scheduleCount);
    var count = el('p', { class: 'cmp-count', role: 'status', 'aria-live': 'polite', text: 'Choose a segment to see how many people it reaches.' });

    var timer = null;
    function scheduleCount() {
      clearTimeout(timer);
      timer = setTimeout(function () { refreshCount(); }, 350);
    }
    function refreshCount() {
      run(function () {
        return api('POST', 'campaigns/segment-count', { segment: segmentFromForm(parts) }).then(function (d) {
          state.countInfo = d;
          var line = d.eligible + ' people will get this (' + d.matched + ' match the segment; ' + d.suppressed + ' suppressed and ' + d.duplicates + ' duplicate addresses left out). ';
          line += 'At ' + state.overview.settings.maxPerHour + ' per hour, that takes about ' + d.estimatedHours + ' hours.';
          if (d.eligible > d.maxRecipients) line += ' This is over the limit of ' + d.maxRecipients + ' per broadcast: narrow the segment.';
          count.textContent = line;
        });
      });
    }

    var form = el('form', { class: 'cmp-form', novalidate: true },
      field('Name (for you)', parts.name),
      field('Template', parts.template),
      el('fieldset', { class: 'cmp-fieldset' },
        el('legend', { text: 'Segment: lead status (leave all unticked for everyone)' }),
        el('div', { class: 'cmp-checks' }, boxes)),
      field('Lead has any of these tags (comma-separated, optional)', parts.tags),
      field('Created on or after (optional)', parts.createdAfter),
      count,
      el('div', { class: 'cmp-actions' },
        el('button', { class: 'btn primary', type: 'submit', text: b ? 'Save draft' : 'Create draft' }),
        button('Cancel', function () { state.editing = null; paint(); })));
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var payload = { name: parts.name.value, templateId: parts.template.value, segment: segmentFromForm(parts) };
      run(function () {
        var path = b ? 'campaigns/broadcasts/' + encodeURIComponent(b.id) : 'campaigns/broadcasts';
        return api(b ? 'PATCH' : 'POST', path, payload).then(function () {
          state.editing = null;
          say('Draft saved.');
          return reload();
        });
      });
    });

    var children = [el('h3', { text: b ? 'Edit broadcast' : 'New broadcast' }), form];
    if (b && b.status === 'draft') children.push(scheduleBox(b));
    else if (!b) children.push(el('p', { class: 'cmp-help', text: 'Save the draft, then edit it to schedule or send.' }));
    if (b) setTimeout(refreshCount, 0);
    return el('div', null, children);
  }

  function scheduleBox(b) {
    var when = el('input', { type: 'datetime-local', $value: localInputValue(new Date(Date.now() + 3600000)) });
    return el('div', { class: 'cmp-schedule' },
      el('h4', { text: 'Schedule or send' }),
      el('p', { class: 'cmp-help', text: 'Emails go out over time at the hourly cap. A broadcast is picked up by the server within a minute of its time.' }),
      field('Send at (your local time)', when),
      el('div', { class: 'cmp-actions' },
        button('Schedule', function () {
          if (!when.value) return fail(new Error('Pick a date and time, or use Send now.'));
          var at = new Date(when.value);
          if (isNaN(at.getTime()) || at.getTime() < Date.now()) return fail(new Error('Pick a time in the future.'));
          run(function () {
            return api('POST', 'campaigns/broadcasts/' + encodeURIComponent(b.id) + '/schedule', { scheduledAt: at.toISOString() }).then(afterSchedule);
          });
        }),
        button('Send now', function () {
          var n = state.countInfo ? state.countInfo.eligible : null;
          var question = n === null ? 'Send “' + b.name + '” now?' : 'Send “' + b.name + '” to ' + n + ' people now? Emails go out at the hourly cap and cannot be recalled once sent.';
          if (!window.confirm(question)) return;
          run(function () {
            return api('POST', 'campaigns/broadcasts/' + encodeURIComponent(b.id) + '/schedule', { sendNow: true }).then(afterSchedule);
          });
        }, 'primary')));
  }

  function afterSchedule(data) {
    state.editing = null;
    (data.warnings || []).forEach(function (w) { window.TTLCRM.toast(w, true); });
    say('Broadcast scheduled.');
    return reload();
  }

  /* ---------- sequences ---------- */

  function sequencesPanel() {
    if (state.editing && state.editing.kind === 'sequence') return sequenceForm(state.editing.item);
    if (!state.templates.length) return empty('Create a template first (Templates tab). A sequence is a list of templates sent on a schedule.');
    return el('div', null,
      el('div', { class: 'cmp-toolbar' }, button('New sequence', function () {
        state.editing = { kind: 'sequence', item: null };
        paint();
      }, 'primary')),
      state.sequences.length
        ? el('ul', { class: 'cmp-list' }, state.sequences.map(function (s) {
          return el('li', { class: 'cmp-row' },
            el('div', { class: 'cmp-row-main' },
              el('strong', { text: s.name }),
              el('span', { class: 'muted', text: triggerLabel(s) + ' · ' + s.steps.length + ' step' + (s.steps.length === 1 ? '' : 's') + ' · ' + (s.active ? 'Active' : 'Paused') + ' · ' + s.inProgress + ' in progress, ' + s.enrolled + ' enrolled in total' })),
            el('div', { class: 'cmp-actions' },
              button('Edit', function () { state.editing = { kind: 'sequence', item: s }; paint(); }),
              button(s.active ? 'Pause' : 'Activate', function () {
                run(function () {
                  return api('PATCH', 'campaigns/sequences/' + encodeURIComponent(s.id), { active: !s.active }).then(function (d) {
                    (d.warnings || []).forEach(function (w) { window.TTLCRM.toast(w, true); });
                    say(s.active ? 'Sequence paused. Leads already in it wait.' : 'Sequence active. Only leads who match from now on are enrolled.');
                    return reload();
                  });
                });
              }, s.active ? '' : 'primary')));
        }))
        : empty('No sequences yet.'));
  }

  function sequenceForm(s) {
    var name = el('input', { type: 'text', maxlength: '120', required: true, $value: s ? s.name : '' });
    var trigger = statusSelect(uid('seq-trigger'), s ? s.trigger : 'booking', TRIGGERS);
    var tag = el('input', { type: 'text', maxlength: '40', $value: s && s.triggerTag ? s.triggerTag : '', placeholder: 'Used only for the tag trigger' });
    var stepsBox = el('div', { class: 'cmp-steps' });
    var rows = [];
    var tplOptions = state.templates.map(function (t) { return [t.id, t.name]; });

    function addStep(delay, templateId) {
      var days = el('input', { type: 'number', min: '0', max: '365', step: '1', required: true, $value: String(delay === undefined ? (rows.length ? 2 : 0) : delay) });
      var tpl = statusSelect(uid('seq-step'), templateId || tplOptions[0][0], tplOptions);
      var row = { days: days, tpl: tpl, node: null };
      row.node = el('div', { class: 'cmp-step' },
        el('span', { class: 'muted', text: rows.length === 0 ? 'Send right away (wait ' : 'Then wait ' }),
        days,
        el('span', { class: 'muted', text: rows.length === 0 ? ' days after joining)' : ' days, then send' }),
        tpl,
        button('Remove', function () {
          rows = rows.filter(function (r) { return r !== row; });
          paintSteps();
        }, 'danger'));
      rows.push(row);
    }

    function paintSteps() {
      clear(stepsBox);
      rows.forEach(function (r) { stepsBox.appendChild(r.node); });
      stepsBox.appendChild(el('div', { class: 'cmp-actions' }, button('Add step', function () {
        if (rows.length >= 10) return fail(new Error('A sequence can have at most 10 steps.'));
        addStep();
        paintSteps();
      })));
    }

    var initial = s && s.steps.length ? s.steps : [{ delayDays: 0, templateId: tplOptions[0][0] }];
    initial.forEach(function (st) { addStep(st.delayDays, st.templateId); });
    paintSteps();

    var form = el('form', { class: 'cmp-form', novalidate: true },
      field('Name (for you)', name),
      field('Starts when a lead', trigger),
      field('Tag (only for the tag trigger)', tag),
      el('p', { class: 'cmp-help', text: 'Each lead is enrolled once. The first booking, form, chat or contact event decides the trigger, and only events after the sequence is activated count.' }),
      el('h4', { text: 'Steps' }),
      stepsBox,
      el('div', { class: 'cmp-actions' },
        el('button', { class: 'btn primary', type: 'submit', text: 'Save sequence' }),
        button('Cancel', function () { state.editing = null; paint(); })));
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var steps = rows.map(function (r) { return { delayDays: Number(r.days.value), templateId: r.tpl.value }; });
      var payload = { name: name.value, trigger: trigger.value, triggerTag: tag.value, steps: steps };
      run(function () {
        var path = s ? 'campaigns/sequences/' + encodeURIComponent(s.id) : 'campaigns/sequences';
        return api(s ? 'PATCH' : 'POST', path, payload).then(function () {
          state.editing = null;
          say('Sequence saved (paused). Activate it when you are ready.');
          return reload();
        });
      });
    });

    var children = [el('h3', { text: s ? 'Edit sequence' : 'New sequence' }), form];
    if (s && s.active) children.push(enrollBox(s));
    return el('div', null, children);
  }

  function enrollBox(s) {
    var email = el('input', { type: 'email', maxlength: '254', placeholder: 'lead@example.com' });
    return el('div', { class: 'cmp-schedule' },
      el('h4', { text: 'Add a lead by hand' }),
      field('Lead email', email, 'The lead must already exist in the CRM.'),
      button('Enroll', function () {
        run(function () {
          return api('POST', 'campaigns/sequences/' + encodeURIComponent(s.id) + '/enroll', { email: email.value }).then(function () {
            email.value = '';
            say('Lead enrolled.');
            return reload();
          });
        });
      }));
  }

  /* ---------- review requests ---------- */

  function reviewsPanel() {
    var r = state.reviews;
    if (!r) return empty('Loading…');
    var head = r.enabled
      ? el('p', { text: 'Review requests are on. A short review request goes to the person ' + r.delayHours + ' hours after their call ends, once per booking. Cancelled and rescheduled bookings are handled automatically.' })
      : el('p', { class: 'cmp-warn', text: 'Review requests are off. Set REVIEW_REQUEST_URL on the server (an https link to your review page) to turn them on.' });
    return el('div', null,
      head,
      el('h3', { text: 'Upcoming (' + r.upcoming.length + ')' }),
      r.upcoming.length
        ? el('ul', { class: 'cmp-list' }, r.upcoming.map(function (x) {
          return el('li', { class: 'cmp-row' }, el('div', { class: 'cmp-row-main' },
            el('strong', { text: x.name || x.email }),
            el('span', { class: 'muted', text: x.email + ' · due ' + fmt(x.dueAt) })));
        }))
        : empty('Nothing scheduled.'),
      el('h3', { text: 'Recent' }),
      r.recent.length
        ? el('ul', { class: 'cmp-list' }, r.recent.map(function (x) {
          return el('li', { class: 'cmp-row' }, el('div', { class: 'cmp-row-main' },
            el('strong', { text: x.name || x.email }),
            el('span', { class: 'muted', text: x.email + ' · ' + x.status + (x.reason ? ' (' + x.reason + ')' : '') + ' · ' + fmt(x.updatedAt) })));
        }))
        : empty('None yet.'));
  }

  /* ---------- suppression ---------- */

  function suppressionPanel() {
    var email = el('input', { type: 'email', maxlength: '254', placeholder: 'address to stop emailing' });
    var add = el('form', { class: 'cmp-form cmp-inline', novalidate: true },
      field('Add an address', email, 'Use this when someone asks not to be emailed. Their queued campaign emails are cancelled.'),
      el('button', { class: 'btn primary', type: 'submit', text: 'Suppress' }));
    add.addEventListener('submit', function (event) {
      event.preventDefault();
      run(function () {
        return api('POST', 'campaigns/suppression', { email: email.value }).then(function () {
          email.value = '';
          say('Address suppressed.');
          return reload();
        });
      });
    });
    return el('div', null,
      add,
      el('p', { class: 'cmp-help', text: 'Removing an address lets campaign emails reach it again. Only do this if the person asked to hear from you.' }),
      state.suppression.length
        ? el('ul', { class: 'cmp-list' }, state.suppression.map(function (s) {
          return el('li', { class: 'cmp-row' },
            el('div', { class: 'cmp-row-main' },
              el('strong', { text: s.email }),
              el('span', { class: 'muted', text: (s.reason === 'unsubscribed' ? 'Unsubscribed' : 'Suppressed by hand') + ' · ' + fmt(s.at) })),
            el('div', { class: 'cmp-actions' }, button('Remove', function () {
              if (!window.confirm('Let campaign emails reach ' + s.email + ' again?')) return;
              run(function () {
                return api('POST', 'campaigns/suppression/remove', { email: s.email }).then(function () {
                  say('Address removed from the suppression list.');
                  return reload();
                });
              });
            }, 'danger')));
        }))
        : empty('No suppressed addresses.'));
  }

  /* ---------- view ---------- */

  function ensureStyles() {
    if (document.querySelector('link[href="assets/campaigns.css"]')) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'assets/campaigns.css';
    document.head.appendChild(link);
  }

  window.TTLCRM.registerView({
    id: 'campaigns',
    label: 'Campaigns',
    render: function (container) {
      ensureStyles();
      state.root = container;
      state.editing = null;
      return run(function () {
        return loadOverview().then(loadSub).then(paint);
      });
    }
  });
})();
