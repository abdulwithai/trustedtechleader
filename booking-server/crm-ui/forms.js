/* TTL CRM: Forms view. Builds forms, shows the embed code, lists submissions. Uses only window.TTLCRM (no innerHTML, no inline styles). */
(function () {
  'use strict';

  if (!window.TTLCRM) return;
  var T = window.TTLCRM;
  var el = T.el;

  // The stylesheet is served from assets/forms.css (same name as this script).
  if (!document.querySelector('link[href="assets/forms.css"]')) {
    var stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = 'assets/forms.css';
    document.head.appendChild(stylesheet);
  }

  var PAGE_SIZE = 50;
  var TYPES = [
    ['text', 'Short text'],
    ['email', 'Email'],
    ['phone', 'Phone'],
    ['textarea', 'Long text'],
    ['select', 'Dropdown'],
    ['checkbox', 'Checkbox'],
    ['number', 'Number'],
    ['date', 'Date']
  ];
  var TYPE_NAME = {};
  TYPES.forEach(function (t) { TYPE_NAME[t[0]] = t[1]; });
  var TEXT_TYPES = { text: true, email: true, phone: true, textarea: true };
  var DEFAULT_SUCCESS = 'Thanks, we have your details and will be in touch.';

  var state = {
    root: null,
    screen: 'list', // list | edit | submissions
    forms: [],
    siteUrl: '',
    draft: null,
    isNew: false,
    slugTouched: false,
    newType: 'text',
    subs: null // { form, total, offset, rows }
  };
  var previewBox = null;

  /* ---------- helpers ---------- */

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function fail(err) {
    T.toast(err && err.message ? err.message : 'Something went wrong. Please try again.', true);
  }

  function newId() {
    return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function newField(type, label, required) {
    return { id: newId(), type: type, label: label, required: required, placeholder: '', optionsText: type === 'select' ? 'Option 1\nOption 2' : '', maxLength: '' };
  }

  function newDraft() {
    return {
      id: null,
      slug: slugify('Contact us'),
      title: 'Contact us',
      description: '',
      submitLabel: 'Send',
      successMessage: DEFAULT_SUCCESS,
      redirectUrl: '',
      notifyOwner: true,
      active: true,
      autoReply: { enabled: false, subject: 'Thanks for getting in touch', body: 'Thanks, we have your message and will reply soon.' },
      fields: [newField('text', 'Name', true), newField('email', 'Email', true), newField('textarea', 'How can we help?', false)]
    };
  }

  // Server form -> editable draft (options become one line each, maxLength a string for the input).
  function draftFrom(form) {
    return {
      id: form.id,
      slug: form.slug,
      title: form.title,
      description: form.description || '',
      submitLabel: form.submitLabel,
      successMessage: form.successMessage,
      redirectUrl: form.redirectUrl || '',
      notifyOwner: form.notifyOwner !== false,
      active: form.active === true,
      autoReply: {
        enabled: form.autoReply ? form.autoReply.enabled === true : false,
        subject: form.autoReply ? form.autoReply.subject : '',
        body: form.autoReply ? form.autoReply.body : ''
      },
      fields: (form.fields || []).map(function (f) {
        return {
          id: f.id,
          type: f.type,
          label: f.label,
          required: f.required === true,
          placeholder: f.placeholder || '',
          optionsText: (f.options || []).join('\n'),
          maxLength: f.maxLength === null || f.maxLength === undefined ? '' : String(f.maxLength)
        };
      })
    };
  }

  // Editable draft -> request body.
  function payloadFrom(draft) {
    return {
      title: draft.title,
      description: draft.description,
      submitLabel: draft.submitLabel,
      successMessage: draft.successMessage,
      redirectUrl: draft.redirectUrl.trim() || null,
      notifyOwner: draft.notifyOwner,
      active: draft.active,
      autoReply: { enabled: draft.autoReply.enabled, subject: draft.autoReply.subject, body: draft.autoReply.body },
      fields: draft.fields.map(function (f) {
        var text = TEXT_TYPES[f.type] === true;
        var max = text && String(f.maxLength).trim() !== '' ? Number(f.maxLength) : null;
        return {
          id: f.id,
          type: f.type,
          label: f.label,
          required: f.required,
          placeholder: text ? f.placeholder : '',
          options: f.type === 'select' ? f.optionsText.split(/\r?\n/) : [],
          maxLength: max
        };
      })
    };
  }

  function slugify(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  }

  function fmtDate(iso) {
    if (!iso) return '–';
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '–' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function displayValue(field, value) {
    if (field.type === 'checkbox') return value ? 'Yes' : 'No';
    if (value === null || value === undefined || value === '') return '–';
    return String(value);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { T.toast('Copied.'); },
        function () { T.toast('Could not copy. Select the text and copy it by hand.', true); }
      );
    } else {
      T.toast('Select the text and copy it by hand.', true);
    }
  }

  function copyRow(label, text) {
    return el('div', { class: 'forms-copy-row' },
      el('code', { text: text }),
      el('button', { class: 'btn small', type: 'button', text: 'Copy', 'aria-label': 'Copy ' + label, onclick: function () { copyText(text); } }));
  }

  function selectInput(items, current, onChange, id) {
    var node = el('select', { id: id, onchange: onChange });
    items.forEach(function (item) { node.appendChild(el('option', { value: item[0], text: item[1] })); });
    node.value = current;
    return node;
  }

  function hostedUrl(slug) {
    return state.siteUrl ? state.siteUrl.replace(/\/+$/, '') + '/f/?id=' + encodeURIComponent(slug) : '/f/?id=' + encodeURIComponent(slug);
  }

  function reactSnippet(slug) {
    return 'import CrmForm from \'@/components/forms/CrmForm\';\n\n<CrmForm slug="' + slug + '" />';
  }

  /* ---------- list ---------- */

  function showList() {
    state.screen = 'list';
    render(state.root);
  }

  function startNew() {
    state.draft = newDraft();
    state.isNew = true;
    state.slugTouched = false;
    state.screen = 'edit';
    render(state.root);
  }

  function openEdit(form) {
    state.draft = draftFrom(form);
    state.isNew = false;
    state.screen = 'edit';
    render(state.root);
  }

  function listHead() {
    return el('div', { class: 'forms-head' },
      el('div', null,
        el('h2', { text: 'Forms' }),
        el('p', { class: 'muted', text: 'Put a form on your website. Every submission becomes a lead in the CRM.' })),
      el('button', { class: 'btn primary', type: 'button', text: 'New form', onclick: startNew }));
  }

  function renderList() {
    var root = state.root;
    clear(root);
    root.appendChild(listHead());
    root.appendChild(el('p', { class: 'muted', role: 'status', text: 'Loading forms…' }));
    T.api('forms', { method: 'GET' }).then(function (data) {
      state.forms = data.forms || [];
      state.siteUrl = data.siteUrl || '';
      clear(root);
      root.appendChild(listHead());
      if (!state.forms.length) {
        root.appendChild(el('p', { class: 'muted', text: 'No forms yet. Create one to start collecting leads.' }));
        return;
      }
      root.appendChild(el('div', { class: 'table-wrap' },
        el('table', { class: 'forms-table' },
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Title' }),
            el('th', { scope: 'col', text: 'Link name' }),
            el('th', { scope: 'col', text: 'Status' }),
            el('th', { scope: 'col', text: 'Submissions' }),
            el('th', { scope: 'col', text: 'Last submission' }),
            el('th', { scope: 'col', text: 'Actions' }))),
          el('tbody', null, state.forms.map(formRow)))));
    }).catch(function (err) {
      clear(root);
      root.appendChild(el('p', { class: 'error', role: 'alert', text: err && err.message ? err.message : 'Could not load forms.' }));
    });
  }

  function formRow(form) {
    return el('tr', null,
      el('td', null, el('strong', { text: form.title })),
      el('td', null, el('code', { text: form.slug })),
      el('td', null, el('span', { class: form.active ? 'forms-status' : 'forms-status is-off', text: form.active ? 'Active' : 'Paused' })),
      el('td', null, String(form.submissionCount || 0)),
      el('td', null, fmtDate(form.lastSubmissionAt)),
      el('td', null, el('div', { class: 'forms-actions' },
        el('button', { class: 'btn small', type: 'button', text: 'Edit', onclick: function () { openEdit(form); } }),
        el('button', { class: 'btn small', type: 'button', text: 'Submissions', onclick: function () { openSubmissions(form.id, 0); } }),
        el('button', { class: 'btn small', type: 'button', text: 'Duplicate', onclick: function () { duplicate(form); } }),
        el('button', { class: 'btn small danger', type: 'button', text: 'Delete', onclick: function () { remove(form); } }))));
  }

  function duplicate(form) {
    T.api('forms/' + encodeURIComponent(form.id) + '/duplicate', { method: 'POST' }).then(function () {
      T.toast('Copy created and paused. Turn it on when it is ready.');
      render(state.root);
    }).catch(fail);
  }

  function remove(form) {
    if (!window.confirm('Delete "' + form.title + '" and all its submissions? The leads stay in the CRM. This cannot be undone.')) return;
    T.api('forms/' + encodeURIComponent(form.id), { method: 'DELETE' }).then(function () {
      T.toast('Form deleted.');
      render(state.root);
    }).catch(fail);
  }

  /* ---------- builder ---------- */

  function renderEdit() {
    var root = state.root;
    var draft = state.draft;
    var slugInput = null; // set by slugBlock() for new forms, read by the title handler
    clear(root);
    root.appendChild(el('div', { class: 'forms-head' },
      el('div', null,
        el('button', { class: 'btn small', type: 'button', text: 'Back to forms', onclick: showList }),
        el('h2', { text: state.isNew ? 'New form' : draft.title })),
      el('button', { class: 'btn primary', type: 'button', text: 'Save form', onclick: save })));

    var settings = el('section', { class: 'forms-card', 'aria-labelledby': 'forms-settings-title' },
      el('h3', { id: 'forms-settings-title', text: 'Settings' }),
      textField('forms-title', 'Title', draft.title, function (v) { draft.title = v; if (state.isNew && !state.slugTouched) { draft.slug = slugify(v); slugInput.value = draft.slug; } refreshPreview(); }),
      slugBlock(),
      textAreaField('forms-description', 'Description (optional)', draft.description, function (v) { draft.description = v; refreshPreview(); }, 3),
      el('div', { class: 'forms-row cols-2' },
        textField('forms-submit', 'Button label', draft.submitLabel, function (v) { draft.submitLabel = v; refreshPreview(); }),
        textField('forms-redirect', 'Redirect after submit (optional)', draft.redirectUrl, function (v) { draft.redirectUrl = v; })),
      el('p', { class: 'forms-hint', text: 'Redirect: an https address, or a path on this site such as /thank-you/. Leave blank to show the success message.' }),
      textAreaField('forms-success', 'Success message', draft.successMessage, function (v) { draft.successMessage = v; }, 2),
      checkField('forms-active', 'Accepting submissions (turn off to pause the form)', draft.active, function (v) { draft.active = v; renderEdit(); }),
      checkField('forms-notify', 'Email me when someone submits', draft.notifyOwner, function (v) { draft.notifyOwner = v; }),
      checkField('forms-autoreply', 'Send the visitor an automatic reply (needs an email field)', draft.autoReply.enabled, function (v) { draft.autoReply.enabled = v; renderEdit(); }));
    if (draft.autoReply.enabled) {
      settings.appendChild(textField('forms-autoreply-subject', 'Auto-reply subject', draft.autoReply.subject, function (v) { draft.autoReply.subject = v; }));
      settings.appendChild(textAreaField('forms-autoreply-body', 'Auto-reply message (plain text)', draft.autoReply.body, function (v) { draft.autoReply.body = v; }, 4));
    }

    function slugBlock() {
      if (state.isNew) {
        slugInput = el('input', {
          id: 'forms-slug', type: 'text', autocomplete: 'off', maxlength: 60, '$value': draft.slug,
          oninput: function () { state.slugTouched = true; draft.slug = this.value.toLowerCase(); }
        });
        return el('div', { class: 'field' },
          el('label', { for: 'forms-slug', text: 'Link name (slug)' }),
          slugInput,
          el('p', { class: 'forms-hint', text: 'Lowercase letters, numbers and hyphens. It is used in the embed link and cannot be changed later.' }));
      }
      return el('div', { class: 'field' },
        el('span', { class: 'muted', text: 'Link name (slug)' }),
        el('code', { text: draft.slug }),
        el('p', { class: 'forms-hint', text: 'Fixed once created, because embeds use it. Duplicate the form to make a new one.' }));
    }

    var fieldCards = draft.fields.map(function (field, i) { return fieldCard(field, i); });
    var fields = el('section', { class: 'forms-card', 'aria-labelledby': 'forms-fields-title' },
      el('h3', { id: 'forms-fields-title', text: 'Fields' }),
      el('p', { class: 'forms-hint', text: 'Exactly one email field identifies the lead. Email fields are always required.' }),
      fieldCards,
      el('div', { class: 'forms-row cols-2' },
        selectInput(TYPES, state.newType, function () { state.newType = this.value; }, 'forms-newtype'),
        el('button', { class: 'btn', type: 'button', text: 'Add field', onclick: addField })));

    previewBox = el('div', { class: 'forms-preview', 'aria-label': 'Preview of the form' });
    var preview = el('section', { class: 'forms-card', 'aria-labelledby': 'forms-preview-title' },
      el('h3', { id: 'forms-preview-title', text: 'Preview' }),
      previewBox);

    var embed = null;
    if (!state.isNew && draft.id) {
      embed = el('section', { class: 'forms-card', 'aria-labelledby': 'forms-embed-title' },
        el('h3', { id: 'forms-embed-title', text: 'Put it on your website' }),
        el('p', { class: 'forms-hint', text: 'Option 1: link to the hosted page.' }),
        copyRow('hosted link', hostedUrl(draft.slug)),
        el('p', { class: 'forms-hint', text: 'Option 2: embed in the website code (React / Next.js).' }),
        el('pre', { class: 'forms-code', text: reactSnippet(draft.slug) }),
        el('button', { class: 'btn small', type: 'button', text: 'Copy React snippet', onclick: function () { copyText(reactSnippet(draft.slug)); } }),
        el('p', { class: 'forms-hint', text: 'Save first if you have changed anything. The hosted page is marked noindex.' }));
    }

    root.appendChild(el('div', { class: 'forms-builder' },
      el('div', { class: 'forms-col' }, settings, fields),
      el('div', { class: 'forms-col' }, preview, embed)));
    refreshPreview();
  }

  function textField(id, label, value, onInput) {
    return el('div', { class: 'field' },
      el('label', { for: id, text: label }),
      el('input', { id: id, type: 'text', '$value': value, oninput: function () { onInput(this.value); } }));
  }

  function textAreaField(id, label, value, onInput, rows) {
    return el('div', { class: 'field' },
      el('label', { for: id, text: label }),
      el('textarea', { id: id, rows: rows || 3, '$value': value, oninput: function () { onInput(this.value); } }));
  }

  function checkField(id, label, checked, onChange) {
    return el('div', { class: 'forms-check' },
      el('input', { id: id, type: 'checkbox', '$checked': checked, onchange: function () { onChange(this.checked); } }),
      el('label', { for: id, text: label }));
  }

  function fieldCard(field, i) {
    var n = i + 1;
    var isText = TEXT_TYPES[field.type] === true;
    var last = state.draft.fields.length - 1;
    return el('div', { class: 'forms-field-card', 'aria-label': 'Field ' + n + ': ' + field.label },
      el('div', { class: 'forms-row cols-2' },
        el('div', { class: 'field' },
          el('label', { for: 'ff-label-' + n, text: 'Label' }),
          el('input', { id: 'ff-label-' + n, type: 'text', '$value': field.label, oninput: function () { field.label = this.value; refreshPreview(); } })),
        el('div', { class: 'field' },
          el('label', { for: 'ff-type-' + n, text: 'Type' }),
          selectInput(TYPES, field.type, function () {
            field.type = this.value;
            if (field.type === 'select' && !field.optionsText) field.optionsText = 'Option 1\nOption 2';
            renderEdit();
          }, 'ff-type-' + n))),
      el('div', { class: 'forms-row cols-2' },
        isText ? textField('ff-placeholder-' + n, 'Placeholder (optional)', field.placeholder, function (v) { field.placeholder = v; refreshPreview(); }) : null,
        isText ? el('div', { class: 'field' },
          el('label', { for: 'ff-max-' + n, text: 'Maximum length (optional)' }),
          el('input', { id: 'ff-max-' + n, type: 'number', min: 1, '$value': field.maxLength, oninput: function () { field.maxLength = this.value; } })) : null),
      field.type === 'select' ? textAreaField('ff-options-' + n, 'Options (one per line)', field.optionsText, function (v) { field.optionsText = v; refreshPreview(); }, 4) : null,
      el('div', { class: 'forms-check' },
        el('input', { id: 'ff-req-' + n, type: 'checkbox', '$checked': field.required || field.type === 'email', disabled: field.type === 'email', onchange: function () { field.required = this.checked; } }),
        el('label', { for: 'ff-req-' + n, text: field.type === 'email' ? 'Required (email fields always are)' : 'Required' })),
      el('div', { class: 'forms-actions' },
        el('button', { class: 'btn small', type: 'button', text: 'Move up', disabled: i === 0, onclick: function () { moveField(i, -1); } }),
        el('button', { class: 'btn small', type: 'button', text: 'Move down', disabled: i === last, onclick: function () { moveField(i, 1); } }),
        el('button', { class: 'btn small danger', type: 'button', text: 'Remove', onclick: function () { removeField(i); } })));
  }

  function addField() {
    var label = TYPE_NAME[state.newType] || 'Question';
    state.draft.fields.push(newField(state.newType, label, false));
    renderEdit();
  }

  function removeField(index) {
    state.draft.fields.splice(index, 1);
    renderEdit();
  }

  function moveField(index, step) {
    var fields = state.draft.fields;
    var target = index + step;
    if (target < 0 || target >= fields.length) return;
    var moved = fields.splice(index, 1)[0];
    fields.splice(target, 0, moved);
    renderEdit();
  }

  // Preview: disabled copies of the fields, so the owner sees the form as visitors will.
  function refreshPreview() {
    if (!previewBox) return;
    var draft = state.draft;
    clear(previewBox);
    previewBox.appendChild(el('h4', { text: draft.title || 'Untitled form' }));
    if (draft.description) previewBox.appendChild(el('p', { class: 'muted', text: draft.description }));
    draft.fields.forEach(function (field, i) {
      var id = 'preview-' + i;
      var label = el('label', { for: id, text: (field.label || 'Untitled') + (field.required || field.type === 'email' ? ' *' : '') });
      var input;
      if (field.type === 'textarea') input = el('textarea', { id: id, rows: 3, disabled: true, placeholder: field.placeholder || '' });
      else if (field.type === 'select') {
        input = el('select', { id: id, disabled: true });
        field.optionsText.split(/\r?\n/).filter(Boolean).forEach(function (o) { input.appendChild(el('option', { value: o, text: o })); });
      } else if (field.type === 'checkbox') {
        previewBox.appendChild(el('div', { class: 'forms-check' }, el('input', { id: id, type: 'checkbox', disabled: true }), el('label', { for: id, text: field.label || 'Untitled' })));
        return;
      } else {
        input = el('input', { id: id, type: field.type === 'email' ? 'email' : field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text', disabled: true, placeholder: field.placeholder || '' });
      }
      previewBox.appendChild(el('div', { class: 'forms-preview-field' }, label, input));
    });
    previewBox.appendChild(el('button', { class: 'btn primary', type: 'button', disabled: true, text: draft.submitLabel || 'Send' }));
  }

  function save() {
    var draft = state.draft;
    var payload = payloadFrom(draft);
    var request = state.isNew
      ? T.api('forms', { method: 'POST', body: Object.assign({ slug: draft.slug }, payload) })
      : T.api('forms/' + encodeURIComponent(draft.id), { method: 'PUT', body: payload });
    request.then(function (data) {
      state.draft = draftFrom(data.form);
      state.isNew = false;
      T.toast('Form saved.');
      renderEdit();
    }).catch(fail);
  }

  /* ---------- submissions ---------- */

  function openSubmissions(id, offset) {
    state.screen = 'submissions';
    state.subs = { id: id, offset: offset, form: null, total: 0, rows: [] };
    render(state.root);
  }

  function renderSubmissions() {
    var root = state.root;
    var view = state.subs;
    clear(root);
    root.appendChild(el('div', { class: 'forms-head' },
      el('div', null,
        el('button', { class: 'btn small', type: 'button', text: 'Back to forms', onclick: showList }),
        el('h2', { text: view.form ? 'Submissions: ' + view.form.title : 'Submissions' })),
      view.form ? el('a', { class: 'btn', href: 'api/forms/' + encodeURIComponent(view.id) + '/submissions.csv', download: true, text: 'Export CSV' }) : null));
    var status = el('p', { class: 'muted', role: 'status', text: 'Loading submissions…' });
    root.appendChild(status);
    var path = 'forms/' + encodeURIComponent(view.id) + '/submissions?offset=' + view.offset + '&limit=' + PAGE_SIZE;
    T.api(path, { method: 'GET' }).then(function (data) {
      state.subs = { id: view.id, offset: data.offset, form: data.form, total: data.total, rows: data.submissions || [] };
      clear(root);
      root.appendChild(el('div', { class: 'forms-head' },
        el('div', null,
          el('button', { class: 'btn small', type: 'button', text: 'Back to forms', onclick: showList }),
          el('h2', { text: 'Submissions: ' + data.form.title }),
          el('p', { class: 'muted', text: data.total + (data.total === 1 ? ' submission' : ' submissions') })),
        el('a', { class: 'btn', href: 'api/forms/' + encodeURIComponent(view.id) + '/submissions.csv', download: true, text: 'Export CSV' })));
      if (!data.submissions.length) {
        root.appendChild(el('p', { class: 'muted', text: 'No submissions yet.' }));
        return;
      }
      root.appendChild(el('div', { class: 'table-wrap' },
        el('table', { class: 'forms-table' },
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Received' }),
            data.form.fields.map(function (f) { return el('th', { scope: 'col', text: f.label }); }),
            el('th', { scope: 'col', text: 'Lead' }))),
          el('tbody', null, data.submissions.map(function (s) {
            return el('tr', null,
              el('td', null, fmtDate(s.at)),
              data.form.fields.map(function (f) { return el('td', null, displayValue(f, s.values[f.id])); }),
              el('td', null, s.leadId ? el('button', { class: 'btn small', type: 'button', text: 'Open lead', onclick: function () { T.openLead(s.leadId); } }) : '–'));
          })))));
      var first = data.total ? data.offset + 1 : 0;
      var last = Math.min(data.total, data.offset + data.submissions.length);
      root.appendChild(el('div', { class: 'forms-pager' },
        el('span', { class: 'muted', text: first + '–' + last + ' of ' + data.total }),
        el('button', { class: 'btn small', type: 'button', text: 'Newer', disabled: data.offset === 0, onclick: function () { openSubmissions(view.id, Math.max(0, data.offset - PAGE_SIZE)); } }),
        el('button', { class: 'btn small', type: 'button', text: 'Older', disabled: data.offset + PAGE_SIZE >= data.total, onclick: function () { openSubmissions(view.id, data.offset + PAGE_SIZE); } })));
    }).catch(fail);
  }

  /* ---------- view ---------- */

  function render(container) {
    state.root = container;
    if (state.screen === 'edit' && state.draft) return renderEdit();
    if (state.screen === 'submissions' && state.subs) return renderSubmissions();
    return renderList();
  }

  T.registerView({ id: 'forms', label: 'Forms', render: render });
})();
