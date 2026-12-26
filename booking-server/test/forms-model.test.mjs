import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationError } from '../src/errors.mjs';
import {
  capSubmissions,
  fitSource,
  isAllowedRedirect,
  leadFields,
  leadText,
  normalizeForm,
  normalizeSlug,
  normalizeValues,
  publicForm,
  SUBMISSIONS_PER_FORM,
} from '../src/features/forms/model.mjs';
import { csvCell, submissionsCsv } from '../src/features/forms/csv.mjs';
import { renderAutoReply, renderOwnerEmail } from '../src/features/forms/emails.mjs';

// Deterministic, unique ids for the tests: 00000001, 00000002, ...
let counter = 0;
const randomHex = (bytes) => {
  counter += 1;
  return counter.toString(16).padStart(bytes * 2, '0');
};

const emailField = { label: 'Email', type: 'email', required: true };
const baseForm = {
  title: 'Contact us',
  fields: [
    { label: 'Name', type: 'text', required: true },
    emailField,
    { label: 'Topic', type: 'select', required: false, options: ['Sales', 'Support'] },
    { label: 'Consent', type: 'checkbox', required: true },
    { label: 'Budget', type: 'number', required: false },
    { label: 'Start', type: 'date', required: false },
    { label: 'Phone', type: 'phone', required: false },
    { label: 'Message', type: 'textarea', required: false, maxLength: 20 },
  ],
};

/** A valid definition as the CRM UI would send it. */
const definition = (overrides = {}) => ({
  title: 'Contact us',
  description: '',
  submitLabel: 'Send',
  successMessage: '',
  fields: [
    { label: 'Name', type: 'text', required: true },
    { label: 'Email', type: 'email', required: false },
    { label: 'Message', type: 'textarea', required: true },
  ],
  active: true,
  ...overrides,
});

/** Builds a normalized form (as the store holds it) from a definition. */
const stored = (overrides = {}) => {
  const form = normalizeForm(definition(overrides), { randomHex });
  return { id: 'form-1', slug: 'contact', ...form, redirectUrl: form.redirectUrl ?? null };
};

describe('slug', () => {
  test('lowercases and accepts letters, digits and inner hyphens', () => {
    assert.equal(normalizeSlug('Contact-Us-2'), 'contact-us-2');
  });

  test('rejects spaces, leading or trailing hyphens, and empty values', () => {
    for (const bad of ['has space', '-lead', 'trail-', '', 'a/b', 'x'.repeat(61)]) {
      assert.throws(() => normalizeSlug(bad), ValidationError, bad);
    }
  });
});

describe('form definition validation', () => {
  test('a valid definition is cleaned, keeps ids it is given, and fills missing ones', () => {
    const form = normalizeForm(definition({ fields: [
      { id: 'name_1', label: '  Full   name ', type: 'text', required: true },
      { label: 'Email', type: 'email' },
    ] }), { randomHex });
    assert.equal(form.fields[0].id, 'name_1');
    assert.equal(form.fields[0].label, 'Full name');
    assert.match(form.fields[1].id, /^f[0-9a-f]{8}$/, 'generated id: f + 8 hex');
    assert.equal(form.fields[1].required, true, 'an email field is always required');
    assert.equal(form.submitLabel, 'Send', 'default button label');
    assert.equal(form.notifyOwner, true, 'owner notified unless turned off');
  });

  test('an active form needs exactly one email field', () => {
    assert.throws(() => normalizeForm(definition({ fields: [{ label: 'Name', type: 'text' }] }), { randomHex }),
      /exactly one email field/);
    assert.doesNotThrow(() => normalizeForm(definition({ active: false, fields: [{ label: 'Name', type: 'text' }] }), { randomHex }));
  });

  test('more than one email field is refused, even when inactive', () => {
    const fields = [{ label: 'A', type: 'email' }, { label: 'B', type: 'email' }];
    assert.throws(() => normalizeForm(definition({ active: false, fields }), { randomHex }), /at most one email field/);
  });

  test('field types, required title and field count are enforced', () => {
    assert.throws(() => normalizeForm(definition({ title: '  ' }), { randomHex }), /Title is required/);
    assert.throws(() => normalizeForm(definition({ fields: [{ label: 'X', type: 'file' }] }), { randomHex }), /type must be one of/);
    assert.throws(() => normalizeForm(definition({ fields: [] }), { randomHex }), /at least one field/);
    const many = Array.from({ length: 21 }, (_, i) => ({ label: `Q${i}`, type: 'text' }));
    assert.throws(() => normalizeForm(definition({ fields: many, active: false }), { randomHex }), /at most 20 fields/);
  });

  test('a dropdown needs options, and duplicates are removed', () => {
    assert.throws(() => normalizeForm(definition({ fields: [{ label: 'Pick', type: 'select', options: [] }] }), { randomHex }),
      /at least one option/);
    const form = normalizeForm(definition({ active: false, fields: [{ label: 'Pick', type: 'select', options: ['A', 'A', ' B ', ''] }] }), { randomHex });
    assert.deepEqual(form.fields[0].options, ['A', 'B']);
  });

  test('maxLength has a per-type ceiling; blank means the default', () => {
    assert.throws(() => normalizeForm(definition({ fields: [{ label: 'Long', type: 'textarea', maxLength: 5000 }] }), { randomHex }),
      /from 1 to 2000/);
    const form = normalizeForm(definition({ active: false, fields: [{ label: 'Note', type: 'text' }] }), { randomHex });
    assert.equal(form.fields[0].maxLength, 200);
  });

  test('auto-reply needs an email field, a subject and a message', () => {
    const noEmail = { active: false, fields: [{ label: 'Name', type: 'text' }], autoReply: { enabled: true, subject: 'Hi', body: 'Thanks' } };
    assert.throws(() => normalizeForm(definition(noEmail), { randomHex }), /needs an email field/);
    const noSubject = { autoReply: { enabled: true, subject: '', body: 'Thanks' } };
    assert.throws(() => normalizeForm(definition(noSubject), { randomHex }), /subject is required/);
    const ok = normalizeForm(definition({ autoReply: { enabled: true, subject: 'Thanks', body: 'We got it.' } }), { randomHex });
    assert.deepEqual(ok.autoReply, { enabled: true, subject: 'Thanks', body: 'We got it.' });
  });
});

describe('redirect URL', () => {
  test('allows https addresses and same-site paths only', () => {
    assert.equal(isAllowedRedirect('https://trustedtechleader.com/thanks/'), true);
    assert.equal(isAllowedRedirect('/thank-you/'), true);
    for (const bad of ['//evil.example/', '/\\evil.example', 'http://insecure.example/', 'javascript:alert(1)', 'https://x.example/ a', 'thanks']) {
      assert.equal(isAllowedRedirect(bad), false, bad);
    }
  });

  test('a bad redirect is refused when the form is saved', () => {
    assert.throws(() => normalizeForm(definition({ redirectUrl: 'javascript:alert(1)' }), { randomHex }), /Redirect URL must be/);
  });
});

describe('public view', () => {
  test('exposes what the page needs and nothing internal', () => {
    const view = publicForm(stored({ notifyOwner: false, autoReply: { enabled: true, subject: 'S', body: 'B' } }));
    assert.deepEqual(Object.keys(view).sort(), ['description', 'fields', 'redirectUrl', 'slug', 'submitLabel', 'successMessage', 'title']);
    assert.equal(view.slug, 'contact');
    assert.equal(JSON.stringify(view).includes('autoReply'), false);
    assert.equal(JSON.stringify(view).includes('notifyOwner'), false);
  });
});

describe('submitted values', () => {
  const form = { fields: [
    { id: 'name', label: 'Name', type: 'text', required: true, maxLength: 50, options: [] },
    { id: 'email', label: 'Email', type: 'email', required: true, maxLength: 254, options: [] },
    { id: 'topic', label: 'Topic', type: 'select', required: false, options: ['Sales', 'Support'], maxLength: null },
    { id: 'consent', label: 'Consent', type: 'checkbox', required: true, options: [], maxLength: null },
    { id: 'budget', label: 'Budget', type: 'number', required: false, options: [], maxLength: null },
    { id: 'start', label: 'Start', type: 'date', required: false, options: [], maxLength: null },
    { id: 'phone', label: 'Phone', type: 'phone', required: false, options: [], maxLength: 40 },
    { id: 'message', label: 'Message', type: 'textarea', required: false, options: [], maxLength: 20 },
  ] };
  const good = { name: '  Jane ', email: 'jane@example.com', topic: 'Sales', consent: true, budget: '1500', start: '2026-12-10', phone: '+1 (555) 010-0199', message: 'Hello' };

  test('a complete, valid submission is cleaned and stored by field id', () => {
    const values = normalizeValues(form, good);
    assert.deepEqual(values, { name: 'Jane', email: 'jane@example.com', topic: 'Sales', consent: true, budget: 1500, start: '2026-12-10', phone: '+1 (555) 010-0199', message: 'Hello' });
  });

  test('required text, email and checkbox are enforced, with clear messages', () => {
    assert.throws(() => normalizeValues(form, { ...good, name: '   ' }), /Name is required/);
    assert.throws(() => normalizeValues(form, { ...good, email: 'not-an-email' }), /Email must be a valid email address/);
    assert.throws(() => normalizeValues(form, { ...good, consent: false }), /Consent must be checked/);
  });

  test('a select value must be one of its options', () => {
    assert.throws(() => normalizeValues(form, { ...good, topic: 'Anything' }), /Topic must be one of the listed options/);
  });

  test('maxLength is enforced', () => {
    assert.throws(() => normalizeValues(form, { ...good, message: 'x'.repeat(21) }), /Message must be at most 20 characters/);
  });

  test('date, number and phone formats are checked', () => {
    assert.throws(() => normalizeValues(form, { ...good, start: '2026-02-30' }), /valid date/);
    assert.throws(() => normalizeValues(form, { ...good, budget: 'lots' }), /Budget must be a number/);
    assert.throws(() => normalizeValues(form, { ...good, phone: '12' }), /phone number/);
    assert.throws(() => normalizeValues(form, { ...good, phone: 'call me' }), /phone number/);
  });

  test('several problems are reported together, not one at a time', () => {
    const err = (() => { try { normalizeValues(form, { name: '', email: 'x', consent: false }); } catch (e) { return e; } })();
    assert.ok(err instanceof ValidationError);
    assert.match(err.message, /Name is required/);
    assert.match(err.message, /Email must be a valid email address/);
    assert.match(err.message, /Consent must be checked/);
  });

  test('values must be an object', () => {
    assert.throws(() => normalizeValues(form, ['x']), /values must be an object/);
  });

  test('lead details come from the email, name, company and phone fields', () => {
    const f = { fields: [
      { id: 'n', label: 'Your name', type: 'text' },
      { id: 'c', label: 'Company name', type: 'text' },
      { id: 'e', label: 'Email', type: 'email' },
      { id: 'p', label: 'Phone', type: 'phone' },
    ] };
    const details = leadFields(f, { n: 'Jane', c: 'Acme', e: 'jane@example.com', p: '+15550100' });
    assert.deepEqual(details, { email: 'jane@example.com', name: 'Jane', company: 'Acme', phone: '+15550100' });
  });

  test('lead text lists the form title and each answer', () => {
    const text = leadText({ title: 'Contact', fields: [{ id: 'a', label: 'Consent', type: 'checkbox' }, { id: 'b', label: 'Note', type: 'textarea' }] }, { a: true, b: '' });
    assert.equal(text, 'Form: Contact\nConsent: Yes');
  });
});

describe('submission cap and source size', () => {
  test('keeps at most 5000 submissions per form, dropping the oldest, and leaves other forms alone', () => {
    const subs = [];
    for (let i = 0; i < SUBMISSIONS_PER_FORM + 2; i += 1) subs.push({ id: `a${i}`, formId: 'A' });
    subs.push({ id: 'b0', formId: 'B' });
    const kept = capSubmissions(subs, 'A');
    assert.equal(kept.filter((s) => s.formId === 'A').length, SUBMISSIONS_PER_FORM);
    assert.equal(kept[0].id, 'a2', 'the two oldest are gone');
    assert.ok(kept.some((s) => s.id === 'b0'));
  });

  test('a source object over 2 KB is dropped; a small one is kept', () => {
    assert.deepEqual(fitSource({ landing: '/x/' }), { landing: '/x/' });
    assert.equal(fitSource({ landing: 'x'.repeat(3000) }), null);
    assert.equal(fitSource('nope'), null);
  });
});

describe('CSV', () => {
  test('quotes commas, quotes and line breaks (RFC 4180)', () => {
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  });

  test('neutralises spreadsheet formulas with a leading apostrophe', () => {
    assert.equal(csvCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
    assert.equal(csvCell('+SUM(1,1)'), '"\'+SUM(1,1)"');
    assert.equal(csvCell('-2+3'), "'-2+3");
    assert.equal(csvCell('@cmd'), "'@cmd");
    assert.equal(csvCell('\tTAB'), "'\tTAB");
  });

  test('phone-style numbers are not treated as formulas', () => {
    assert.equal(csvCell('+1 555 010 0199'), '+1 555 010 0199');
  });

  test('a submissions file has a header, one row per submission and CRLF line ends', () => {
    const form = { fields: [{ id: 'n', label: 'Name', type: 'text' }, { id: 'c', label: 'Consent', type: 'checkbox' }] };
    const csv = submissionsCsv(form, [
      { at: '2026-12-05T10:00:00.000Z', values: { n: '=2+2', c: true }, leadId: 'lead-1', source: { landing: '/services/' } },
      { at: '2026-12-05T11:00:00.000Z', values: { n: 'Plain', c: false }, leadId: null, source: null },
    ]);
    assert.equal(csv, [
      'Submitted at,Name,Consent,Lead ID,Landing page',
      "2026-12-05T10:00:00.000Z,'=2+2,Yes,lead-1,/services/",
      '2026-12-05T11:00:00.000Z,Plain,No,,',
      '',
    ].join('\r\n'));
  });
});

describe('emails', () => {
  const form = {
    title: 'Contact <us>',
    autoReply: { subject: 'Thanks', body: 'We got it.\nSpeak soon.' },
    fields: [
      { id: 'n', label: 'Name', type: 'text' },
      { id: 'e', label: 'Email', type: 'email' },
      { id: 'm', label: 'Message', type: 'textarea' },
    ],
  };

  test('the owner email escapes every visitor value and shows the email as a mailto link', () => {
    const values = { n: '<script>alert(1)</script>', e: 'jane@example.com', m: 'Hi "there" & <b>bold</b>\nsecond line' };
    const msg = renderOwnerEmail(form, values, { email: 'jane@example.com', at: '2026-12-05T10:00:00.000Z' });
    assert.equal(msg.subject, 'New submission: Contact <us>');
    assert.equal(msg.html.includes('<script>'), false);
    assert.ok(msg.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(msg.html.includes('href="mailto:jane@example.com"'));
    assert.ok(msg.html.includes('Hi &quot;there&quot; &amp; &lt;b&gt;bold&lt;/b&gt;<br>second line'));
    assert.ok(msg.text.includes('Name: <script>alert(1)</script>'), 'plain text keeps the raw value');
  });

  test('the auto-reply is plain text, escaped in the HTML part', () => {
    const msg = renderAutoReply({ ...form, autoReply: { subject: 'Thanks <3', body: '<img src=x>' } });
    assert.equal(msg.subject, 'Thanks <3');
    assert.equal(msg.text, '<img src=x>');
    assert.ok(msg.html.includes('&lt;img src=x&gt;'));
  });

  test('email subjects never carry line breaks', () => {
    const msg = renderAutoReply({ ...form, autoReply: { subject: 'Line one\r\nBcc: evil@example.com', body: 'x' } });
    assert.equal(msg.subject.includes('\n'), false);
    assert.equal(msg.subject.includes('\r'), false);
  });
});
