import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/server.mjs';
import { parseConfig } from '../src/config.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import { createCrmHandler, CRM_PREFIX } from '../src/crm/handler.mjs';
import { hashPassword } from '../src/crm/auth.mjs';
import { ApiError } from '../src/errors.mjs';
import { validateFeature } from '../src/features/index.mjs';
import createFeature from '../src/features/forms/index.mjs';
import { createFakeEmail, createCapturingLog } from './support/fake-google.mjs';

// The forms feature wired the way src/server.mjs wires it, with a fake mail sender. Nothing leaves the machine.
const PASSWORD = 'forms test passphrase 1';
const SECRET = 'f'.repeat(40);
const ORIGIN = 'https://trustedtechleader.com';
const OWNER = 'owner@example.com';
const NOW = Date.parse('2026-12-05T12:00:00Z');
const silent = { debug() {}, info() {}, warn() {}, error() {} };
const generous = {
  reads: { max: 1000, windowMs: 60_000 },
  writes: { max: 1000, windowMs: 60_000 },
  manage: { max: 1000, windowMs: 60_000 },
  contact: { max: 1000, windowMs: 60_000 },
  forms: { max: 1000, windowMs: 60_000 },
};

/** A form definition as the CRM UI sends it. */
const contactForm = (overrides = {}) => ({
  title: 'Contact us',
  description: 'Tell us about your project.',
  submitLabel: 'Send',
  successMessage: 'Thanks, we will reply soon.',
  notifyOwner: true,
  autoReply: { enabled: true, subject: 'Thanks for getting in touch', body: 'We got your message.\nSpeak soon.' },
  redirectUrl: null,
  active: true,
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    { id: 'email', type: 'email', label: 'Email', required: true },
    { id: 'topic', type: 'select', label: 'Topic', required: false, options: ['Sales', 'Support'] },
    { id: 'consent', type: 'checkbox', label: 'Consent', required: true },
    { id: 'message', type: 'textarea', label: 'Message', required: false },
  ],
  ...overrides,
});
const contactBody = { ...contactForm(), slug: 'contact' };
const validValues = { name: 'Jane Doe', email: 'jane@example.com', topic: 'Sales', consent: true, message: 'We need a CRM set up.' };

/** Starts the server with a fresh data directory. */
async function setup({ failEmail = false } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'ttl-forms-routes-'));
  const config = parseConfig({
    ALLOWED_ORIGINS: ORIGIN,
    DATA_DIR: dataDir,
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: OWNER,
    PUBLIC_SITE_URL: ORIGIN,
  });
  const leadStore = await createLeadStore({ dataDir });
  const email = createFakeEmail({ failAll: failEmail });
  const feature = validateFeature(await createFeature({
    config, leadStore, email, log: createCapturingLog(), dataDir, now: () => NOW, publicSiteUrl: ORIGIN,
  }), 'forms');
  const crm = {
    leadStore,
    handler: createCrmHandler({
      leadStore,
      passwordHash: await hashPassword(PASSWORD),
      sessionSecret: SECRET,
      log: silent,
      extraRoutes: feature.crmRoutes,
      uiScripts: [feature.uiScript],
    }),
  };
  const server = createServer({
    config, service: {}, log: silent, limits: generous, email, featureRoutes: feature.publicRoutes, crm, googleAuth: () => 'unknown',
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}${CRM_PREFIX}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-crm-request': '1' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  const cookie = /ttl_crm=[^;]+/.exec(login.headers.get('set-cookie'))[0];
  return {
    base,
    cookie,
    email,
    leadStore,
    dataDir,
    async close({ keep = false } = {}) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      if (!keep) await rm(dataDir, { recursive: true, force: true });
    },
  };
}

/** Signed-in CRM request (JSON body optional). */
function crm(ctx, method, path, body, { csrf = true, cookie = ctx.cookie } = {}) {
  const headers = { cookie };
  if (csrf) headers['x-crm-request'] = '1';
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${ctx.base}${CRM_PREFIX}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

/** Public request under /api/booking. */
function pub(ctx, method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return fetch(`${ctx.base}/api/booking${path}`, init);
}

/** Creates a form through the CRM API and returns it. */
async function createForm(ctx, overrides = {}) {
  const res = await crm(ctx, 'POST', '/forms', { ...contactBody, ...overrides });
  assert.equal(res.status, 201, await res.clone().text());
  return (await res.json()).form;
}

describe('CRM routes need a signed-in owner and the CSRF header', () => {
  let ctx;
  before(async () => { ctx = await setup(); });
  after(async () => { await ctx.close(); });

  test('anonymous list is refused with 401', async () => {
    const res = await crm(ctx, 'GET', '/forms', undefined, { cookie: 'ttl_crm=nope' });
    assert.equal(res.status, 401);
  });

  test('a write without the CSRF header is refused with 403', async () => {
    const res = await crm(ctx, 'POST', '/forms', contactBody, { csrf: false });
    assert.equal(res.status, 403);
    assert.deepEqual((await crm(ctx, 'GET', '/forms')).status, 200);
  });

  test('a signed-in owner sees an empty list and the site URL', async () => {
    const res = await crm(ctx, 'GET', '/forms');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { forms: [], siteUrl: ORIGIN });
  });

  test('the forms UI script is listed for the CRM page', async () => {
    const res = await crm(ctx, 'GET', '/features');
    assert.deepEqual((await res.json()).scripts, ['forms.js']);
  });
});

describe('CRM form management', () => {
  let ctx;
  before(async () => { ctx = await setup(); });
  after(async () => { await ctx.close(); });

  test('creating a form returns it with an id, the slug, and timestamps', async () => {
    const form = await createForm(ctx);
    assert.match(form.id, /^[0-9a-f-]{36}$/);
    assert.equal(form.slug, 'contact');
    assert.equal(form.active, true);
    assert.ok(form.createdAt && form.updatedAt);
  });

  test('an invalid slug is a 400 with a clear message', async () => {
    const res = await crm(ctx, 'POST', '/forms', { ...contactBody, slug: 'Bad Slug!' });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'invalid_input');
    assert.match(body.error.message, /slug must use lowercase/);
  });

  test('a slug already in use is a 409', async () => {
    const res = await crm(ctx, 'POST', '/forms', { ...contactBody, slug: 'contact' });
    assert.equal(res.status, 409);
  });

  test('an active form without an email field is refused', async () => {
    const res = await crm(ctx, 'POST', '/forms', { ...contactBody, slug: 'no-email', fields: [{ label: 'Name', type: 'text' }] });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error.message, /exactly one email field/);
  });

  test('an update changes the form, and the slug cannot change', async () => {
    const form = await createForm(ctx, { slug: 'updatable' });
    const res = await crm(ctx, 'PUT', `/forms/${form.id}`, { ...contactBody, slug: 'updatable', title: 'Talk to us' });
    assert.equal(res.status, 200);
    const updated = (await res.json()).form;
    assert.equal(updated.title, 'Talk to us');
    assert.equal(updated.slug, 'updatable');
    assert.equal(updated.createdAt, form.createdAt);

    const moved = await crm(ctx, 'PUT', `/forms/${form.id}`, { ...contactBody, slug: 'elsewhere' });
    assert.equal(moved.status, 400);
    assert.match((await moved.json()).error.message, /cannot change after a form is created/);
  });

  test('an unknown form id is a 404', async () => {
    assert.equal((await crm(ctx, 'GET', '/forms/00000000-0000-0000-0000-000000000000')).status, 404);
  });

  test('the list carries submission counts', async () => {
    const forms = (await (await crm(ctx, 'GET', '/forms')).json()).forms;
    const contact = forms.find((f) => f.slug === 'contact');
    assert.equal(contact.submissionCount, 0);
    assert.equal(contact.lastSubmissionAt, null);
  });

  test('duplicate makes an inactive copy with a new slug, and copies no submissions', async () => {
    const form = (await (await crm(ctx, 'GET', '/forms')).json()).forms.find((f) => f.slug === 'contact');
    const res = await crm(ctx, 'POST', `/forms/${form.id}/duplicate`);
    assert.equal(res.status, 201);
    const copy = (await res.json()).form;
    assert.equal(copy.slug, 'contact-copy');
    assert.equal(copy.active, false);
    assert.equal(copy.title, 'Contact us (copy)');
    assert.notEqual(copy.id, form.id);
    const second = (await (await crm(ctx, 'POST', `/forms/${form.id}/duplicate`)).json()).form;
    assert.equal(second.slug, 'contact-copy-2');
  });

  test('delete removes the form and its submissions, but keeps the leads', async () => {
    const form = await createForm(ctx, { slug: 'to-delete' });
    const sent = await pub(ctx, 'POST', '/forms/submit', { slug: 'to-delete', values: validValues });
    assert.equal(sent.status, 201);
    const leadId = (await (await crm(ctx, 'GET', `/forms/${form.id}/submissions`)).json()).submissions[0].leadId;
    assert.ok(leadId);
    assert.equal((await crm(ctx, 'DELETE', `/forms/${form.id}`)).status, 200);
    assert.equal((await crm(ctx, 'GET', `/forms/${form.id}`)).status, 404);
    assert.ok(await ctx.leadStore.get(leadId), 'the lead stays in the CRM');
  });
});

describe('public form definition', () => {
  let ctx;
  before(async () => {
    ctx = await setup();
    await createForm(ctx);
    await createForm(ctx, { slug: 'paused', active: false, autoReply: { enabled: false }, fields: [{ label: 'Name', type: 'text' }] });
  });
  after(async () => { await ctx.close(); });

  test('an active form is returned for rendering, without internal settings', async () => {
    const res = await pub(ctx, 'GET', '/forms/definition?slug=contact');
    assert.equal(res.status, 200);
    const { form } = await res.json();
    assert.equal(form.slug, 'contact');
    assert.equal(form.title, 'Contact us');
    assert.equal(form.fields.length, 5);
    assert.equal(form.fields[1].type, 'email');
    for (const key of ['autoReply', 'notifyOwner', 'active', 'createdAt']) assert.equal(key in form, false, key);
  });

  test('an inactive form is a 404, the same as an unknown one', async () => {
    const paused = await pub(ctx, 'GET', '/forms/definition?slug=paused');
    const unknown = await pub(ctx, 'GET', '/forms/definition?slug=nothing-here');
    assert.equal(paused.status, 404);
    assert.equal(unknown.status, 404);
    assert.equal((await paused.json()).message, (await unknown.json()).message);
  });

  test('a missing or malformed slug is a 404', async () => {
    assert.equal((await pub(ctx, 'GET', '/forms/definition')).status, 404);
    assert.equal((await pub(ctx, 'GET', '/forms/definition?slug=..%2Fetc')).status, 404);
  });

  test('definition responses are not cached by the browser or a proxy', async () => {
    const res = await pub(ctx, 'GET', '/forms/definition?slug=contact');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });
});

describe('public submission', () => {
  let ctx;
  before(async () => {
    ctx = await setup();
    await createForm(ctx, { redirectUrl: '/thank-you/' });
  });
  after(async () => { await ctx.close(); });

  test('a missing required field is a 400 that names it', async () => {
    const res = await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: { ...validValues, name: '' } });
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, /Name is required/);
  });

  test('a bad email address, an unknown option and an unticked consent are each refused', async () => {
    const badEmail = await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: { ...validValues, email: 'jane@' } });
    assert.match((await badEmail.json()).message, /valid email address/);
    const badOption = await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: { ...validValues, topic: 'Other' } });
    assert.match((await badOption.json()).message, /listed options/);
    const unticked = await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: { ...validValues, consent: false } });
    assert.match((await unticked.json()).message, /must be checked/);
  });

  test('a submission to an unknown or inactive form is a 404 and stores nothing', async () => {
    assert.equal((await pub(ctx, 'POST', '/forms/submit', { slug: 'missing', values: validValues })).status, 404);
  });

  test('a non-JSON body is refused before any validation', async () => {
    const res = await fetch(`${ctx.base}/api/booking/forms/submit`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(res.status, 415);
  });

  test('the honeypot gets a plausible success and nothing is stored, sent or recorded', async () => {
    const before = ctx.email.sent.length;
    const res = await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: validValues, hp: 'http://spam.example' });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).ok, true);
    assert.equal(ctx.email.sent.length, before);
    const list = await (await crm(ctx, 'GET', '/forms')).json();
    const form = list.forms.find((f) => f.slug === 'contact');
    assert.equal(form.submissionCount, 0);
  });

  test('a valid submission is stored, becomes a lead, and returns the success message and redirect', async () => {
    const res = await pub(ctx, 'POST', '/forms/submit', {
      slug: 'contact',
      values: validValues,
      hp: '',
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.message, 'Thanks, we will reply soon.');
    assert.equal(body.redirectUrl, '/thank-you/');

    const form = (await (await crm(ctx, 'GET', '/forms')).json()).forms.find((f) => f.slug === 'contact');
    const subs = await (await crm(ctx, 'GET', `/forms/${form.id}/submissions`)).json();
    assert.equal(subs.total, 1);
    const [stored] = subs.submissions;
    assert.equal(stored.email, 'jane@example.com');
    assert.equal(stored.values.name, 'Jane Doe');
    assert.equal(stored.values.consent, true);
    assert.ok(stored.leadId, 'the submission links to its lead');

    const lead = await ctx.leadStore.get(stored.leadId);
    assert.equal(lead.email, 'jane@example.com');
    assert.equal(lead.name, 'Jane Doe');
    const event = lead.timeline.find((item) => item.type === 'form.submitted');
    assert.ok(event, 'timeline has a form.submitted entry');
    assert.match(event.text, /Form: Contact us/);
    assert.match(event.text, /Message: We need a CRM set up\./);
    assert.equal(event.data.formId, form.id);
  });

  test('the owner gets one notification, the visitor email is a mailto link, and there is no reply-to', async () => {
    const owner = ctx.email.sent.find((m) => m.subject === 'New submission: Contact us');
    assert.ok(owner, 'owner notification sent');
    assert.equal(owner.to, OWNER);
    assert.equal(owner.replyTo, undefined);
    assert.match(owner.html, /href="mailto:jane@example\.com"/);
    assert.match(owner.text, /Message: We need a CRM set up\./);
  });

  test('the auto-reply goes to the visitor, as plain text with an HTML part', async () => {
    const reply = ctx.email.sent.find((m) => m.subject === 'Thanks for getting in touch');
    assert.ok(reply, 'auto-reply sent');
    assert.equal(reply.to, 'jane@example.com');
    assert.equal(reply.text, 'We got your message.\nSpeak soon.');
    assert.ok(reply.html.includes('We got your message.<br>Speak soon.'));
  });

  test('visitor values are escaped in the owner email', async () => {
    const res = await pub(ctx, 'POST', '/forms/submit', {
      slug: 'contact',
      values: { ...validValues, name: '<img src=x onerror=alert(1)>', email: 'eve@example.com' },
    });
    assert.equal(res.status, 201);
    const owner = ctx.email.sent.filter((m) => m.subject === 'New submission: Contact us').at(-1);
    assert.equal(owner.html.includes('<img'), false);
    assert.ok(owner.html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  });

  test('a source object is stored with the submission and the lead, when it fits 2 KB', async () => {
    const source = { landing: '/services/', referrer: 'https://www.google.com/', utm: { source: 'google', medium: 'cpc' } };
    const res = await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: { ...validValues, email: 'src@example.com' }, source });
    assert.equal(res.status, 201);
    const lead = (await ctx.leadStore.list({ q: 'src@example.com' }))[0];
    assert.equal(lead.firstSource.landing, '/services/');
    assert.equal(lead.lastSource.utm.source, 'google');
  });

  test('a source object over 2 KB is dropped, and the submission still succeeds', async () => {
    const long = (c) => c.repeat(200);
    const huge = {
      landing: long('l'),
      referrer: long('r'),
      bookFrom: long('b'),
      pages: Array.from({ length: 10 }, (_, i) => long(String(i))),
      utm: { source: long('s'), medium: long('m'), campaign: long('c') },
    };
    const res = await pub(ctx, 'POST', '/forms/submit', {
      slug: 'contact',
      values: { ...validValues, email: 'big@example.com' },
      source: huge,
    });
    assert.equal(res.status, 201);
    const lead = (await ctx.leadStore.list({ q: 'big@example.com' }))[0];
    assert.ok(lead, 'lead recorded');
    assert.equal(lead.firstSource, null);
  });
});

describe('a failing mail sender never fails a submission', () => {
  let ctx;
  before(async () => {
    ctx = await setup({ failEmail: true });
    await createForm(ctx);
  });
  after(async () => { await ctx.close(); });

  test('the submission is stored, the lead recorded, and the visitor still gets success', async () => {
    const res = await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: validValues });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).ok, true);
    const lead = (await ctx.leadStore.list({ q: 'jane@example.com' }))[0];
    assert.ok(lead, 'lead recorded even though email failed');
    const form = (await (await crm(ctx, 'GET', '/forms')).json()).forms[0];
    assert.equal(form.submissionCount, 1);
  });
});

describe('CRM exports and listing', () => {
  let ctx;
  let formId;
  before(async () => {
    ctx = await setup();
    formId = (await createForm(ctx)).id;
    await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: { ...validValues, name: '=HYPERLINK("http://x")', email: 'a@example.com' } });
    await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: { ...validValues, email: 'b@example.com', message: 'Second, with a comma' } });
    await pub(ctx, 'POST', '/forms/submit', { slug: 'contact', values: { ...validValues, email: 'c@example.com' } });
  });
  after(async () => { await ctx.close(); });

  test('submissions are paginated, newest first', async () => {
    const page1 = await (await crm(ctx, 'GET', `/forms/${formId}/submissions?limit=2&offset=0`)).json();
    assert.equal(page1.total, 3);
    assert.deepEqual(page1.submissions.map((s) => s.email), ['c@example.com', 'b@example.com']);
    const page2 = await (await crm(ctx, 'GET', `/forms/${formId}/submissions?limit=2&offset=2`)).json();
    assert.deepEqual(page2.submissions.map((s) => s.email), ['a@example.com']);
  });

  test('the CSV export is a download, with one row per submission, and formulas neutralised', async () => {
    const res = await crm(ctx, 'GET', `/forms/${formId}/submissions.csv`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/csv/);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="contact-submissions-2026-12-05\.csv"$/);
    const text = await res.text();
    const lines = text.trimEnd().split('\r\n');
    assert.equal(lines.length, 4, 'header plus three rows');
    assert.match(lines[0], /^Submitted at,Name,Email,Topic,Consent,Message,Lead ID,Landing page$/);
    assert.ok(text.includes(`"'=HYPERLINK(""http://x"")"`), 'formula is quoted and prefixed');
    assert.ok(text.includes('"Second, with a comma"'), 'commas are quoted');
  });

  test('CSV export of an unknown form is a 404', async () => {
    assert.equal((await crm(ctx, 'GET', '/forms/00000000-0000-0000-0000-000000000000/submissions.csv')).status, 404);
  });

  test('the list reports the count and the last submission time', async () => {
    const form = (await (await crm(ctx, 'GET', `/forms/${formId}`)).json()).form;
    assert.equal(form.submissionCount, 3);
    assert.ok(form.lastSubmissionAt);
  });
});

describe('the store survives a restart', () => {
  test('forms and submissions written by one process are read by the next', async () => {
    const first = await setup();
    await createForm(first);
    await pub(first, 'POST', '/forms/submit', { slug: 'contact', values: validValues });
    const dataDir = first.dataDir;
    await first.close({ keep: true });

    const config = parseConfig({ ALLOWED_ORIGINS: ORIGIN, DATA_DIR: dataDir, OWNER_TIMEZONE: 'UTC', OWNER_EMAIL: OWNER });
    const leadStore = await createLeadStore({ dataDir });
    const feature = await createFeature({ config, leadStore, email: createFakeEmail(), log: createCapturingLog(), dataDir, now: () => NOW, publicSiteUrl: ORIGIN });
    const list = await feature.crmRoutes[0].run({ url: new URL('http://x/'), params: [], body: {} });
    assert.equal(list.body.forms.length, 1);
    assert.equal(list.body.forms[0].submissionCount, 1);
    await rm(dataDir, { recursive: true, force: true });
  });
});

describe('forms submit: the CAPTCHA hook (verifyCaptcha)', () => {
  let dataDir;
  let leadStore;
  let email;
  let feature;
  const ROUTE_CTX = { url: new URL('http://localhost/'), headers: {}, ip: '203.0.113.9' };
  const submitRun = () => feature.publicRoutes['POST /forms/submit'].run;
  /** The CRM route for a method and a sample path, matched the way the server matches it. */
  const crmRoute = (method, path) => feature.crmRoutes.find((r) => r.method === method && r.pattern.test(path));

  before(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'ttl-forms-captcha-'));
    const config = parseConfig({ ALLOWED_ORIGINS: ORIGIN, DATA_DIR: dataDir, OWNER_TIMEZONE: 'UTC', OWNER_EMAIL: OWNER, PUBLIC_SITE_URL: ORIGIN });
    leadStore = await createLeadStore({ dataDir });
    email = createFakeEmail();
    feature = validateFeature(await createFeature({
      config, leadStore, email, log: createCapturingLog(), dataDir, now: () => NOW, publicSiteUrl: ORIGIN,
    }), 'forms');
    // Create the form through the feature's own CRM route, the same way the CRM does.
    await crmRoute('POST', '/forms').run({ ...ROUTE_CTX, body: contactBody, params: [] });
  });
  after(async () => { await rm(dataDir, { recursive: true, force: true }); });

  const submissionCount = async () => {
    const id = (await crmRoute('GET', '/forms').run({ ...ROUTE_CTX, body: {}, params: [] })).body.forms[0].id;
    const list = crmRoute('GET', `/forms/${id}/submissions`);
    return (await list.run({ ...ROUTE_CTX, body: {}, params: ['', id] })).body.total;
  };

  test('a verifyCaptcha that throws captcha_failed rejects, stores no submission and records no lead', async () => {
    const leadsBefore = JSON.stringify(await leadStore.list());
    const emailsBefore = email.sent.length;
    const countBefore = await submissionCount();
    const verifyCaptcha = async () => {
      throw new ApiError(400, 'captcha_failed', 'Please complete the security check and try again.');
    };
    await assert.rejects(
      submitRun()({ ...ROUTE_CTX, body: { slug: 'contact', values: validValues }, verifyCaptcha }),
      (err) => err instanceof ApiError && err.code === 'captcha_failed' && err.status === 400,
    );
    assert.equal(await submissionCount(), countBefore, 'no submission stored');
    assert.equal(JSON.stringify(await leadStore.list()), leadsBefore, 'no lead recorded');
    assert.equal(email.sent.length, emailsBefore, 'no email sent');
  });

  test('a verifyCaptcha that resolves lets the submission succeed as before, and sees the body with the token', async () => {
    const countBefore = await submissionCount();
    const seen = [];
    const verifyCaptcha = async (body) => { seen.push(body); };
    const body = { slug: 'contact', values: { ...validValues, email: 'captcha-ok@example.com' }, turnstileToken: 'some-token' };
    const result = await submitRun()({ ...ROUTE_CTX, body, verifyCaptcha });
    assert.equal(result.status, 201);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.message, 'Thanks, we will reply soon.');
    assert.equal(await submissionCount(), countBefore + 1, 'the submission is stored');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].turnstileToken, 'some-token');
  });

  test('the honeypot short-circuits before verifyCaptcha is called', async () => {
    let calls = 0;
    const verifyCaptcha = async () => { calls += 1; throw new ApiError(400, 'captcha_failed', 'no'); };
    const result = await submitRun()({ ...ROUTE_CTX, body: { slug: 'contact', values: validValues, hp: 'spam' }, verifyCaptcha });
    assert.equal(result.status, 201);
    assert.equal(result.body.ok, true);
    assert.equal(calls, 0);
  });

  test('with no verifyCaptcha (CAPTCHA off) the submission succeeds without a token', async () => {
    const countBefore = await submissionCount();
    const result = await submitRun()({ ...ROUTE_CTX, body: { slug: 'contact', values: { ...validValues, email: 'off@example.com' } } });
    assert.equal(result.status, 201);
    assert.equal(await submissionCount(), countBefore + 1);
  });
});
