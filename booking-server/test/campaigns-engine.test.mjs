import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLeadStore } from '../src/crm/store.mjs';
import { createCampaignEngine, planRecipients, suppressedSet, MAX_RECIPIENTS, classifySendError, perTickCap, PAUSE_MS, UNCERTAIN_PAUSE_MS, STUCK_SEND_MS } from '../src/features/campaigns/engine.mjs';
import { createCampaignAdmin } from '../src/features/campaigns/admin.mjs';
import { createCampaignStore } from '../src/features/campaigns/store.mjs';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.parse('2026-12-07T09:00:00Z');
const ADDRESS = '1 Test Street, Testville, CA 90000';
const SITE = 'https://site.test';

/** Fake transport: records messages; `failures` are thrown, in order, before any send succeeds. */
function fakeEmail(configured = true) {
  return {
    configured,
    sent: [],
    failures: [],
    async send(msg) {
      if (this.failures.length) throw this.failures.shift();
      this.sent.push(msg);
      return { ok: true };
    },
  };
}

/** Builds the engine, store, lead store and admin on a temp dir with a controllable clock. */
async function harness({ maxPerHour = 30, address = ADDRESS, reviewUrl = '', reviewDelayHours = 2, emailConfigured = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ttl-campaigns-engine-'));
  const clock = { t: T0 };
  const now = () => clock.t;
  const leadStore = await createLeadStore({ dataDir: root, now });
  const store = await createCampaignStore({ dataDir: root });
  const email = fakeEmail(emailConfigured);
  const logs = [];
  const log = { info() {}, warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  const settings = { maxPerHour, senderAddressLine: address, reviewUrl, reviewDelayHours, warnings: [] };
  const engine = createCampaignEngine({ store, leadStore, email, log, now, settings, publicSiteUrl: SITE });
  const admin = createCampaignAdmin({ store, leadStore, engine, email, now });
  return {
    root, clock, now, leadStore, store, email, logs, engine, admin, settings, log,
    async close() {
      await rm(root, { recursive: true, force: true });
    },
  };
}

/** Creates a lead the way the site does: a timeline event for the email (auto-created lead). */
async function addLead(h, { email, name, type = 'contact.message', status, tags }) {
  await h.leadStore.recordEvent({ email, name, type, text: 'hello' });
  const lead = (await h.leadStore.list()).find((l) => l.emailLower === email.toLowerCase());
  const patch = {};
  if (status) patch.status = status;
  if (tags) patch.tags = tags;
  if (Object.keys(patch).length) await h.leadStore.update(lead.id, patch);
  return lead.id;
}

const tokenOf = (text) => /t=([A-Za-z0-9_.-]+)/.exec(text)[1];

describe('planRecipients (segments, suppression, dedupe)', () => {
  test('resolves by status and tag, and leaves out suppressed addresses', async () => {
    const h = await harness();
    try {
      await addLead(h, { email: 'a@x.test', name: 'A', status: 'new', tags: ['vip'] });
      await addLead(h, { email: 'b@x.test', name: 'B', status: 'won' });
      await addLead(h, { email: 'c@x.test', name: 'C', status: 'new' });
      await addLead(h, { email: 'd@x.test', name: 'D', status: 'new' });
      await h.admin.addSuppression({ email: 'D@x.test' });
      const leads = await h.leadStore.list();
      const sup = suppressedSet(h.store.read());
      const seg = (over) => ({ statuses: [], tags: [], createdAfter: null, ...over });

      const news = planRecipients(seg({ statuses: ['new'] }), leads, sup);
      assert.deepEqual(news.eligible.map((l) => l.emailLower).sort(), ['a@x.test', 'c@x.test']);
      assert.equal(news.suppressed, 1);

      const vip = planRecipients(seg({ tags: ['VIP'] }), leads, sup);
      assert.deepEqual(vip.eligible.map((l) => l.emailLower), ['a@x.test']);

      const everyone = planRecipients(seg({}), leads, sup);
      assert.equal(everyone.eligible.length, 3);
    } finally {
      await h.close();
    }
  });

  test('one email per address: duplicates are counted and sent once', () => {
    const leads = [
      { id: '1', emailLower: 'x@y.test', status: 'new', tags: [], createdAt: '2026-01-01T00:00:00.000Z' },
      { id: '2', emailLower: 'x@y.test', status: 'new', tags: [], createdAt: '2026-01-01T00:00:00.000Z' },
      { id: '3', emailLower: '', status: 'new', tags: [], createdAt: '2026-01-01T00:00:00.000Z' },
    ];
    const plan = planRecipients({ statuses: [], tags: [], createdAfter: null }, leads, new Set());
    assert.equal(plan.eligible.length, 1);
    assert.equal(plan.duplicates, 1);
    assert.equal(plan.noEmail, 1);
    assert.equal(plan.skipped, 2);
  });

  test('createdAfter keeps only newer leads', () => {
    const leads = [
      { id: '1', emailLower: 'old@y.test', status: 'new', tags: [], createdAt: '2026-01-01T00:00:00.000Z' },
      { id: '2', emailLower: 'new@y.test', status: 'new', tags: [], createdAt: '2026-06-01T00:00:00.000Z' },
    ];
    const plan = planRecipients({ statuses: [], tags: [], createdAfter: '2026-03-01T00:00:00.000Z' }, leads, new Set());
    assert.deepEqual(plan.eligible.map((l) => l.id), ['2']);
  });
});

describe('broadcasts', () => {
  test('a scheduled-now broadcast goes to the segment once, with unsubscribe link and address', async () => {
    const h = await harness();
    try {
      await addLead(h, { email: 'a@x.test', name: 'Ann Lee', status: 'new' });
      await addLead(h, { email: 'b@x.test', name: 'Bo', status: 'new' });
      await addLead(h, { email: 'c@x.test', name: 'Cy', status: 'won' });
      await addLead(h, { email: 'd@x.test', name: 'Di', status: 'new' });
      await h.admin.addSuppression({ email: 'd@x.test' });
      const tpl = (await h.admin.createTemplate({ name: 'News', subject: 'Hi {{firstName}}', body: 'Hello {{name}}\n\nUpdate.' })).body.template;
      const bc = (await h.admin.createBroadcast({ name: 'Newsletter', templateId: tpl.id, segment: { statuses: ['new'] } })).body.broadcast;
      const scheduled = await h.admin.scheduleBroadcast(bc.id, { sendNow: true });
      assert.equal(scheduled.body.eligible, 2);

      await h.engine.runJob(); // one per tick at the default cap
      h.clock.t += 60_000;
      await h.engine.runJob();

      const to = h.email.sent.map((m) => m.to).sort();
      assert.deepEqual(to, ['a@x.test', 'b@x.test']);
      const first = h.email.sent.find((m) => m.to === 'a@x.test');
      assert.equal(first.subject, 'Hi Ann');
      assert.match(first.html, /<p>Hello Ann Lee<\/p>/);
      assert.ok(first.html.includes(ADDRESS), 'postal address in html');
      assert.ok(first.text.includes(ADDRESS), 'postal address in text');
      assert.match(first.text, new RegExp(`${SITE.replace(/\./g, '\\.')}/unsubscribe/\\?t=`));
      const done = h.store.read().broadcasts.find((b) => b.id === bc.id);
      assert.equal(done.status, 'done');
      assert.deepEqual(done.stats, { queued: 2, sent: 2, failed: 0, skipped: 1 });
      const lead = (await h.leadStore.list()).find((l) => l.emailLower === 'a@x.test');
      const timeline = (await h.leadStore.get(lead.id)).timeline;
      assert.ok(timeline.some((e) => e.type === 'campaign.email'), 'send recorded on the lead timeline');
    } finally {
      await h.close();
    }
  });

  test('scheduling is refused without a postal address, and nothing is sent by a run', async () => {
    const h = await harness();
    try {
      await addLead(h, { email: 'a@x.test', name: 'Ann', status: 'new' });
      const tpl = (await h.admin.createTemplate({ name: 'N', subject: 's', body: 'b' })).body.template;
      const bc = (await h.admin.createBroadcast({ name: 'B', templateId: tpl.id, segment: {} })).body.broadcast;
      // The address is missing on this server: scheduling is refused.
      const noAddress = createCampaignAdmin({ store: h.store, leadStore: h.leadStore, engine: { ...h.engine, address: '', settings: h.settings }, email: h.email, now: h.now });
      await assert.rejects(noAddress.scheduleBroadcast(bc.id, { sendNow: true }), { status: 409, code: 'postal_address_missing' });
      // A broadcast scheduled before the address was removed stays put, and the job sends nothing.
      await h.admin.scheduleBroadcast(bc.id, { sendNow: true });
      const engineNoAddress = createCampaignEngine({ store: h.store, leadStore: h.leadStore, email: h.email, now: h.now, settings: { ...h.settings, senderAddressLine: '' }, publicSiteUrl: SITE });
      await engineNoAddress.runJob();
      assert.equal(h.email.sent.length, 0);
      assert.equal(h.store.read().outbox.length, 0);
      assert.equal(h.store.read().broadcasts[0].status, 'scheduled');
    } finally {
      await h.close();
    }
  });

  test('the hourly cap is honoured on a rolling hour', async () => {
    const h = await harness({ maxPerHour: 2 });
    try {
      for (const [i, name] of ['A', 'B', 'C', 'D', 'E'].entries()) {
        await addLead(h, { email: `p${i}@x.test`, name, status: 'new' });
      }
      const tpl = (await h.admin.createTemplate({ name: 'N', subject: 's', body: 'b' })).body.template;
      const bc = (await h.admin.createBroadcast({ name: 'B', templateId: tpl.id, segment: {} })).body.broadcast;
      await h.admin.scheduleBroadcast(bc.id, { sendNow: true });

      await h.engine.runJob();
      assert.equal(h.email.sent.length, 1, 'first tick: one email (per-tick cap)');
      h.clock.t += 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2, 'second tick: the hourly cap of 2 is now reached');
      h.clock.t += 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2, 'the cap holds within the hour');
      h.clock.t = T0 + 30 * 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2, 'half an hour later the cap still holds');
      h.clock.t = T0 + 61 * 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 3, 'after the first hour rolls off, one per tick');
      h.clock.t += 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 4, 'the next tick');
      h.clock.t += 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 4, 'two in the last hour: the cap holds again');
      h.clock.t = T0 + 122 * 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 5, 'the last email goes out once both earlier sends have rolled off');
    } finally {
      await h.close();
    }
  });

  test('a failing send is retried with backoff and marked failed after three attempts; logs have no address', async () => {
    const h = await harness();
    try {
      await addLead(h, { email: 'retry@x.test', name: 'Ree', status: 'new' });
      const tpl = (await h.admin.createTemplate({ name: 'N', subject: 's', body: 'b' })).body.template;
      const bc = (await h.admin.createBroadcast({ name: 'B', templateId: tpl.id, segment: {} })).body.broadcast;
      await h.admin.scheduleBroadcast(bc.id, { sendNow: true });
      // 400 is a definite refusal (counts as an attempt). 429 and 5xx pause instead; see the pause tests.
      const http400 = () => new Error('Zoho Mail send responded with HTTP 400');
      h.email.failures.push(http400(), http400(), http400());

      await h.engine.runJob(); // attempt 1 at T0
      let item = h.store.read().outbox[0];
      assert.equal(item.attempts, 1);
      assert.equal(item.status, 'queued');
      assert.equal(item.notBefore, T0 + 5 * 60_000, 'first retry after 5 minutes');

      h.clock.t = T0 + 4 * 60_000;
      await h.engine.runJob(); // not due yet
      assert.equal(h.store.read().outbox[0].attempts, 1);

      h.clock.t = T0 + 5 * 60_000;
      await h.engine.runJob(); // attempt 2
      item = h.store.read().outbox[0];
      assert.equal(item.attempts, 2);
      assert.equal(item.notBefore, T0 + 5 * 60_000 + 10 * 60_000, 'second retry after 10 minutes');

      h.clock.t = T0 + 15 * 60_000;
      await h.engine.runJob(); // attempt 3 fails: give up
      item = h.store.read().outbox[0];
      assert.equal(item.status, 'failed');
      assert.equal(item.attempts, 3);
      assert.equal(item.lastError, '400');
      const bcNow = h.store.read().broadcasts[0];
      assert.equal(bcNow.stats.failed, 1);
      assert.equal(bcNow.status, 'done');
      assert.equal(h.email.sent.length, 0);
      assert.ok(h.logs.some((l) => l.includes('code 400')));
      assert.ok(!h.logs.join('\n').includes('retry@x.test'), 'no address in logs');
    } finally {
      await h.close();
    }
  });

  test('an unconfigured email transport holds the queue until it is configured', async () => {
    const h = await harness({ emailConfigured: false });
    try {
      await addLead(h, { email: 'a@x.test', name: 'Ann', status: 'new' });
      const tpl = (await h.admin.createTemplate({ name: 'N', subject: 's', body: 'b' })).body.template;
      const bc = (await h.admin.createBroadcast({ name: 'B', templateId: tpl.id, segment: {} })).body.broadcast;
      await h.admin.scheduleBroadcast(bc.id, { sendNow: true });
      await h.engine.runJob();
      assert.equal(h.store.read().outbox[0].status, 'queued');
      assert.equal(h.email.sent.length, 0);
      h.email.configured = true;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 1);
    } finally {
      await h.close();
    }
  });
});

describe('unsubscribe and suppression', () => {
  test('a valid unsubscribe stops queued mail; forged tokens are refused; repeats are harmless', async () => {
    const h = await harness({ maxPerHour: 1 });
    try {
      for (const [i, name] of ['A', 'B', 'C'].entries()) await addLead(h, { email: `u${i}@x.test`, name, status: 'new' });
      const tpl = (await h.admin.createTemplate({ name: 'N', subject: 's', body: 'b' })).body.template;
      const bc = (await h.admin.createBroadcast({ name: 'B', templateId: tpl.id, segment: {} })).body.broadcast;
      await h.admin.scheduleBroadcast(bc.id, { sendNow: true });
      await h.engine.runJob(); // one goes out; two stay queued
      const queued = h.store.read().outbox.filter((i) => i.status === 'queued');
      assert.equal(queued.length, 2);
      const target = queued[0];
      const token = tokenOf(target.text);

      const forged = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
      assert.equal(await h.engine.unsubscribe(forged), false);
      assert.equal(await h.engine.unsubscribe('not-a-token'), false);
      assert.equal(await h.engine.unsubscribe(undefined), false);

      assert.equal(await h.engine.unsubscribe(token), true);
      assert.equal(await h.engine.unsubscribe(token), true, 'a repeat gets the same answer');
      assert.equal(h.store.read().suppression.filter((s) => s.email === target.to.toLowerCase()).length, 1);
      assert.equal(h.store.read().outbox.find((i) => i.id === target.id).status, 'cancelled');

      for (let hour = 1; hour <= 3; hour += 1) {
        h.clock.t = T0 + hour * HOUR + 1;
        await h.engine.runJob();
      }
      assert.ok(!h.email.sent.some((m) => m.to === target.to), 'no mail after unsubscribe');
      assert.equal(h.email.sent.length, 2);
      const lead = (await h.leadStore.list()).find((l) => l.emailLower === target.to.toLowerCase());
      assert.ok((await h.leadStore.get(lead.id)).timeline.some((e) => e.type === 'campaign.unsubscribed'));
    } finally {
      await h.close();
    }
  });

  test('suppressing an address from the CRM stops its queued mail too', async () => {
    const h = await harness({ maxPerHour: 1 });
    try {
      await addLead(h, { email: 'x1@x.test', name: 'X1', status: 'new' });
      await addLead(h, { email: 'x2@x.test', name: 'X2', status: 'new' });
      const tpl = (await h.admin.createTemplate({ name: 'N', subject: 's', body: 'b' })).body.template;
      const bc = (await h.admin.createBroadcast({ name: 'B', templateId: tpl.id, segment: {} })).body.broadcast;
      await h.admin.scheduleBroadcast(bc.id, { sendNow: true });
      await h.engine.runJob();
      const pending = h.store.read().outbox.find((i) => i.status === 'queued').to;
      await h.admin.addSuppression({ email: pending });
      h.clock.t += 2 * HOUR;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 1, 'the suppressed address got nothing more');
    } finally {
      await h.close();
    }
  });
});

describe('drip sequences and triggers', () => {
  test('a booking enrols the lead; steps go out when due; the sequence completes; unsubscribe stops it', async () => {
    const h = await harness();
    try {
      const t1 = (await h.admin.createTemplate({ name: 'S1', subject: 'Step 1 {{firstName}}', body: 'First.' })).body.template;
      const t2 = (await h.admin.createTemplate({ name: 'S2', subject: 'Step 2 {{firstName}}', body: 'Second.' })).body.template;
      // A lead whose booking happened before the sequence was switched on is never enrolled.
      h.clock.t = T0 - DAY;
      await h.leadStore.recordEvent({ email: 'old@x.test', name: 'Old Oz', type: 'booking.booked', text: 'Booked' });
      h.clock.t = T0;
      const seq = (await h.admin.createSequence({
        name: 'Booked nurture',
        trigger: 'booking',
        steps: [{ delayDays: 0, templateId: t1.id }, { delayDays: 2, templateId: t2.id }],
      })).body.sequence;
      await h.admin.updateSequence(seq.id, { active: true });

      h.clock.t = T0 + 10 * 60_000;
      await h.leadStore.recordEvent({ email: 'pat@x.test', name: 'Pat Lee', type: 'booking.booked', text: 'Booked' });
      await h.leadStore.recordEvent({ email: 'quiet@x.test', name: 'Quinn', type: 'contact.message', text: 'Hi' });
      await h.engine.runJob();
      assert.deepEqual(h.email.sent.map((m) => m.subject), ['Step 1 Pat']);
      let enr = h.store.read().enrollments;
      assert.equal(enr.length, 1);
      assert.equal(enr[0].email, 'pat@x.test');
      assert.equal(enr[0].step, 1);

      h.clock.t += DAY;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 1, 'step 2 waits two days');

      h.clock.t += DAY + 60_000;
      await h.engine.runJob();
      assert.deepEqual(h.email.sent.map((m) => m.subject), ['Step 1 Pat', 'Step 2 Pat']);
      enr = h.store.read().enrollments;
      assert.equal(enr[0].done, true);
      assert.equal(enr[0].doneReason, 'completed');
    } finally {
      await h.close();
    }
  });

  test('unsubscribing part way through a sequence stops the remaining steps', async () => {
    const h = await harness();
    try {
      const t1 = (await h.admin.createTemplate({ name: 'S1', subject: 'One', body: 'First.' })).body.template;
      const t2 = (await h.admin.createTemplate({ name: 'S2', subject: 'Two', body: 'Second.' })).body.template;
      const seq = (await h.admin.createSequence({ name: 'Chat', trigger: 'chat', steps: [{ delayDays: 0, templateId: t1.id }, { delayDays: 1, templateId: t2.id }] })).body.sequence;
      await h.admin.updateSequence(seq.id, { active: true });
      await addLead(h, { email: 'chat@x.test', name: 'Cat', type: 'chat.started' });
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 1);
      assert.equal(await h.engine.unsubscribe(tokenOf(h.email.sent[0].text)), true);
      h.clock.t += 2 * DAY;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 1);
      assert.equal(h.store.read().enrollments[0].doneReason, 'unsubscribed');
    } finally {
      await h.close();
    }
  });

  test('a tag trigger enrols each tagged lead once', async () => {
    const h = await harness();
    try {
      const t1 = (await h.admin.createTemplate({ name: 'T', subject: 'Webinar {{firstName}}', body: 'Thanks.' })).body.template;
      const seq = (await h.admin.createSequence({ name: 'Webinar', trigger: 'tag', triggerTag: 'Webinar', steps: [{ delayDays: 0, templateId: t1.id }] })).body.sequence;
      await h.admin.updateSequence(seq.id, { active: true });
      await addLead(h, { email: 'tag@x.test', name: 'Tia', status: 'new', tags: ['webinar'] });
      await h.engine.runJob();
      await h.engine.runJob();
      assert.equal(h.store.read().enrollments.length, 1);
      assert.equal(h.email.sent.length, 1);
      assert.equal(h.email.sent[0].subject, 'Webinar Tia');
    } finally {
      await h.close();
    }
  });
});

describe('review requests (booking hook)', () => {
  test('scheduled after the call, moved on reschedule, cancelled on cancel, sent once when due', async () => {
    const h = await harness({ reviewUrl: 'https://g.page/r/abc', reviewDelayHours: 2 });
    try {
      await addLead(h, { email: 'rita@x.test', name: 'Rita Ng', type: 'booking.booked' });
      await h.engine.bookingHook.onBooked('b1', { email: 'rita@x.test', name: 'Rita Ng', endMs: T0 + HOUR });
      await h.engine.bookingHook.onBooked('b2', { email: 'cancel@x.test', name: 'Cal', endMs: T0 + HOUR });
      let reviews = (await h.admin.reviewRequests()).body;
      assert.equal(reviews.enabled, true);
      assert.equal(reviews.upcoming.length, 2);
      assert.equal(reviews.upcoming.find((r) => r.email === 'rita@x.test').dueAt, new Date(T0 + 3 * HOUR).toISOString());

      await h.engine.bookingHook.onRescheduled('b1', { email: 'rita@x.test', name: 'Rita Ng', endMs: T0 + 5 * HOUR });
      await h.engine.bookingHook.onCancelled('b2', {});
      reviews = (await h.admin.reviewRequests()).body;
      assert.equal(reviews.upcoming.length, 1);
      assert.equal(reviews.upcoming[0].dueAt, new Date(T0 + 7 * HOUR).toISOString(), 'moved to the new end + delay');

      h.clock.t = T0 + 6 * HOUR;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 0, 'not yet due');

      h.clock.t = T0 + 7 * HOUR;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 1);
      assert.equal(h.email.sent[0].to, 'rita@x.test');
      assert.match(h.email.sent[0].subject, /Rita/);
      assert.ok(h.email.sent[0].text.includes('https://g.page/r/abc'));

      // Already queued or sent: a reschedule does not repeat it, and the job does not send it twice.
      await h.engine.bookingHook.onRescheduled('b1', { email: 'rita@x.test', name: 'Rita Ng', endMs: T0 + 20 * HOUR });
      h.clock.t = T0 + 9 * HOUR;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 1);
    } finally {
      await h.close();
    }
  });

  test('nothing is scheduled while REVIEW_REQUEST_URL is empty', async () => {
    const h = await harness({ reviewUrl: '' });
    try {
      await h.engine.bookingHook.onBooked('b1', { email: 'rita@x.test', name: 'Rita', endMs: T0 + HOUR });
      const reviews = (await h.admin.reviewRequests()).body;
      assert.equal(reviews.enabled, false);
      assert.equal(reviews.upcoming.length, 0);
    } finally {
      await h.close();
    }
  });
});

describe('limits', () => {
  test('a broadcast over the recipient limit is refused at scheduling, and the job cancels it', async () => {
    assert.equal(MAX_RECIPIENTS, 500);
    const h = await harness();
    try {
      const many = Array.from({ length: MAX_RECIPIENTS + 1 }, (_, i) => ({
        id: String(i), email: `m${i}@x.test`, emailLower: `m${i}@x.test`, name: 'M', status: 'new', tags: [], createdAt: '2026-01-01T00:00:00.000Z', lastActivityAt: '2026-01-01T00:00:00.000Z',
      }));
      const bigLeads = { list: async () => many, get: async () => null, recordEvent: async () => null };
      const admin = createCampaignAdmin({ store: h.store, leadStore: bigLeads, engine: h.engine, email: h.email, now: h.now });
      const tpl = (await admin.createTemplate({ name: 'N', subject: 's', body: 'b' })).body.template;
      const bc = (await admin.createBroadcast({ name: 'B', templateId: tpl.id, segment: {} })).body.broadcast;
      await assert.rejects(admin.scheduleBroadcast(bc.id, { sendNow: true }), { status: 400, code: 'invalid_input' });

      // A broadcast that was scheduled earlier, then grew past the limit, is cancelled by the job.
      await h.store.update((d) => {
        const b = d.broadcasts.find((x) => x.id === bc.id);
        Object.assign(b, { status: 'scheduled', scheduledAt: h.now() });
      });
      const engineBig = createCampaignEngine({ store: h.store, leadStore: bigLeads, email: h.email, now: h.now, settings: h.settings, publicSiteUrl: SITE });
      await engineBig.runJob();
      const cancelled = h.store.read().broadcasts.find((b) => b.id === bc.id);
      assert.equal(cancelled.status, 'cancelled');
      assert.match(cancelled.cancelReason, /500/);
      assert.equal(h.email.sent.length, 0);
    } finally {
      await h.close();
    }
  });
});

/** Queues one broadcast to the given addresses (names are generated). Returns the broadcast id. */
async function queueBroadcast(h, emails, { sendNow = true } = {}) {
  for (const [i, email] of emails.entries()) await addLead(h, { email, name: `Name ${i}`, status: 'new' });
  const tpl = (await h.admin.createTemplate({ name: 'N', subject: 's', body: 'b' })).body.template;
  const bc = (await h.admin.createBroadcast({ name: 'B', templateId: tpl.id, segment: {} })).body.broadcast;
  await h.admin.scheduleBroadcast(bc.id, { sendNow });
  return bc.id;
}

/** A second engine over the same data file, as after a restart. */
async function restartEngine(h, { email = h.email, now = h.now } = {}) {
  const store = await createCampaignStore({ dataDir: h.root });
  const engine = createCampaignEngine({ store, leadStore: h.leadStore, email, log: h.log, now, settings: h.settings, publicSiteUrl: SITE });
  return { store, engine };
}

describe('send safety', () => {
  test('a crash during a send is recovered as failed (interrupted) and never resent', async () => {
    const h = await harness({ maxPerHour: 1 });
    try {
      await queueBroadcast(h, ['one@x.test', 'two@x.test']);
      let enteredSend;
      const inSend = new Promise((resolve) => { enteredSend = resolve; });
      let calls = 0;
      const sent = [];
      // The first send never returns (the process "dies" mid-send). Later sends succeed.
      const hanging = {
        configured: true,
        send(msg) {
          calls += 1;
          if (calls === 1) {
            enteredSend();
            return new Promise(() => {});
          }
          sent.push(msg);
          return Promise.resolve({ ok: true });
        },
      };
      const first = createCampaignEngine({ store: h.store, leadStore: h.leadStore, email: hanging, log: h.log, now: h.now, settings: h.settings, publicSiteUrl: SITE });
      void first.runJob();
      await inSend;
      const stuck = h.store.read().outbox.filter((i) => i.status === 'sending');
      assert.equal(stuck.length, 1, 'the item is persisted as sending before the send');
      assert.ok(stuck[0].sendingAt);

      // Restart five minutes later: the stuck item still holds the only place in the hour, so nothing else goes out.
      h.clock.t = T0 + 5 * 60_000;
      const second = await restartEngine(h, { email: hanging });
      await second.engine.runJob();
      assert.equal(calls, 1, 'no second attempt while the item is still in flight');

      // After ten minutes it is failed as interrupted, and the other email uses the freed place.
      h.clock.t = T0 + 11 * 60_000;
      await second.engine.runJob();
      const items = second.store.read().outbox;
      const interrupted = items.filter((i) => i.status === 'failed');
      assert.equal(interrupted.length, 1);
      assert.equal(interrupted[0].lastError, 'interrupted');
      assert.equal(items.filter((i) => i.status === 'sent').length, 1);
      assert.equal(sent.length, 1);
      assert.notEqual(sent[0].to, interrupted[0].to, 'the interrupted email is not sent again');

      h.clock.t = T0 + 40 * 60_000;
      await second.engine.runJob();
      assert.equal(calls, 2, 'the interrupted email is never resent');
      assert.equal(second.store.read().broadcasts[0].stats.failed, 1);
    } finally {
      await h.close();
    }
  });

  test('an ambiguous send error (timeout, dropped connection) fails the email and is not resent', async () => {
    const h = await harness();
    try {
      await queueBroadcast(h, ['amb@x.test']);
      h.email.failures.push(new Error('Zoho Mail send request failed (network error or timeout)'));
      await h.engine.runJob();
      let item = h.store.read().outbox[0];
      assert.equal(item.status, 'failed');
      assert.equal(item.lastError, 'uncertain');
      assert.equal(item.attempts, 1);

      h.clock.t += 20 * 60_000;
      await h.engine.runJob();
      item = h.store.read().outbox[0];
      assert.equal(item.status, 'failed');
      assert.equal(h.email.sent.length, 0);
      assert.ok(!h.logs.join('\n').includes('amb@x.test'), 'no address in logs');
    } finally {
      await h.close();
    }
  });

  test('429 pauses the run: the item stays queued, no attempt is used, and sending waits out the pause', async () => {
    const h = await harness({ maxPerHour: 120 });
    try {
      await queueBroadcast(h, ['p1@x.test', 'p2@x.test']);
      h.email.failures.push(new Error('Zoho Mail send responded with HTTP 429'));
      await h.engine.runJob();
      const data = h.store.read();
      assert.deepEqual(data.outbox.map((i) => i.status), ['queued', 'queued'], 'both stay queued');
      assert.deepEqual(data.outbox.map((i) => i.attempts), [0, 0], 'no attempt used');
      assert.equal(data.outbox[0].lastError, '429');
      assert.equal(h.email.sent.length, 0, 'the run stopped: the second email was not attempted');
      assert.equal(data.sendPausedUntil, new Date(T0 + PAUSE_MS).toISOString());

      h.clock.t = T0 + 5 * 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 0, 'still paused');

      h.clock.t = T0 + PAUSE_MS;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2, 'sending resumes after the pause');
    } finally {
      await h.close();
    }
  });

  test('a beforeSend error (token, account lookup, sendmail spawn) pauses like a 429: queued, no attempt, no further sends', async () => {
    const h = await harness({ maxPerHour: 120 });
    try {
      await queueBroadcast(h, ['b1@x.test', 'b2@x.test']);
      const err = new Error('Zoho token request failed (network error or timeout)');
      err.beforeSend = true;
      h.email.failures.push(err);
      await h.engine.runJob();
      const data = h.store.read();
      assert.deepEqual(data.outbox.map((i) => i.status), ['queued', 'queued']);
      assert.deepEqual(data.outbox.map((i) => i.attempts), [0, 0], 'no attempt used');
      assert.equal(h.email.sent.length, 0);
      assert.equal(data.sendPausedUntil, new Date(T0 + PAUSE_MS).toISOString(), 'paused 15 minutes');

      h.clock.t = T0 + PAUSE_MS;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2, 'sending resumes after the pause');
    } finally {
      await h.close();
    }
  });

  test('an uncertain failure fails one email, stops the run and pauses 5 minutes; the rest wait, none is resent', async () => {
    const h = await harness({ maxPerHour: 120 });
    try {
      await queueBroadcast(h, ['u1@x.test', 'u2@x.test', 'u3@x.test']);
      h.email.failures.push(new Error('Zoho Mail send request failed (network error or timeout)'));
      await h.engine.runJob();
      const data = h.store.read();
      assert.deepEqual(data.outbox.map((i) => i.status), ['failed', 'queued', 'queued']);
      assert.equal(data.outbox[0].lastError, 'uncertain');
      assert.equal(data.outbox[0].attempts, 1);
      assert.equal(h.email.sent.length, 0, 'the run stopped: no further email was attempted');
      assert.equal(data.sendPausedUntil, new Date(T0 + UNCERTAIN_PAUSE_MS).toISOString(), 'paused 5 minutes');

      h.clock.t = T0 + UNCERTAIN_PAUSE_MS - 1000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 0, 'still paused');

      h.clock.t = T0 + UNCERTAIN_PAUSE_MS;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2, 'sending resumes; the failed email is never resent');
      assert.equal(h.store.read().outbox[0].status, 'failed');
    } finally {
      await h.close();
    }
  });

  test('an uncertain failure counts toward the rolling hourly budget (it may have been delivered)', async () => {
    const h = await harness({ maxPerHour: 2 });
    try {
      await queueBroadcast(h, ['v1@x.test', 'v2@x.test', 'v3@x.test']);
      h.email.failures.push(new Error('sendmail timed out'));
      await h.engine.runJob(); // v1 uncertain: failed, pause 5 minutes
      assert.equal(h.store.read().outbox[0].status, 'failed');

      h.clock.t = T0 + UNCERTAIN_PAUSE_MS + 60_000;
      await h.engine.runJob(); // one place used by v1, so one send fits this hour
      assert.equal(h.email.sent.length, 1);

      h.clock.t += 60_000;
      await h.engine.runJob(); // v1 and v2 use both places: nothing more this hour
      assert.equal(h.email.sent.length, 1, 'the cap of 2 counts the uncertain failure');
      assert.equal(h.store.read().outbox[2].status, 'queued');

      h.clock.t = T0 + HOUR + 60_000; // v1 has left the rolling hour
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2);
    } finally {
      await h.close();
    }
  });

  test('send-time suppression: an address suppressed after queueing is not sent', async () => {
    const h = await harness({ emailConfigured: false });
    try {
      await queueBroadcast(h, ['late@x.test']);
      await h.engine.runJob(); // queued; the transport is off, so it waits in the outbox
      assert.equal(h.store.read().outbox[0].status, 'queued');
      // Written straight to the store: the CRM suppression path would cancel the queued item itself.
      await h.store.update((d) => {
        d.suppression.push({ email: 'late@x.test', reason: 'unsubscribed', at: new Date(T0).toISOString() });
      });
      h.email.configured = true;
      await h.engine.runJob();
      const item = h.store.read().outbox[0];
      assert.equal(item.status, 'skipped');
      assert.equal(item.lastError, 'suppressed');
      assert.equal(h.email.sent.length, 0);
    } finally {
      await h.close();
    }
  });

  test('the hourly throttle survives a restart: a new engine over the same file respects the sent count', async () => {
    const h = await harness({ maxPerHour: 2 });
    try {
      await queueBroadcast(h, ['r1@x.test', 'r2@x.test', 'r3@x.test']);
      await h.engine.runJob();
      h.clock.t += 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2);

      h.clock.t += 60_000;
      const restarted = await restartEngine(h);
      await restarted.engine.runJob();
      assert.equal(h.email.sent.length, 2, 'the new engine sees the two sends and sends nothing more');
      assert.equal(restarted.store.read().outbox.filter((i) => i.status === 'queued').length, 1);
    } finally {
      await h.close();
    }
  });

  test('a run sends at most a 60th of the hourly cap per tick', async () => {
    assert.equal(perTickCap(30), 1);
    assert.equal(perTickCap(120), 2);
    assert.equal(perTickCap(300), 5);
    assert.equal(perTickCap(1), 1);

    const h = await harness({ maxPerHour: 120 });
    try {
      await queueBroadcast(h, ['c1@x.test', 'c2@x.test', 'c3@x.test', 'c4@x.test', 'c5@x.test']);
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 2, 'one tick: two of the 120 an hour');
      h.clock.t += 60_000;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 4);
    } finally {
      await h.close();
    }
  });

  test('classifySendError: 429 and 5xx pause, other 4xx are definite, anything without a status is uncertain', () => {
    assert.equal(classifySendError(new Error('Zoho Mail send responded with HTTP 429')), 'pause');
    assert.equal(classifySendError(new Error('Resend responded with HTTP 503')), 'pause');
    assert.equal(classifySendError(new Error('Zoho Mail send responded with status code 500')), 'pause');
    assert.equal(classifySendError(new Error('Zoho Mail accounts responded with HTTP 401')), 'definite');
    assert.equal(classifySendError(new Error('Resend responded with HTTP 422')), 'definite');
    assert.equal(classifySendError(new Error('Zoho Mail send request failed (network error or timeout)')), 'uncertain');
    assert.equal(classifySendError(new Error('sendmail timed out')), 'uncertain');
    const tagged = Object.assign(new Error('Zoho token refresh rejected (invalid_code)'), { beforeSend: true });
    assert.equal(classifySendError(tagged), 'pause', 'a beforeSend error pauses, whatever its text');
    assert.equal(classifySendError(Object.assign(new Error('sendmail failed to start (ENOENT)'), { beforeSend: true })), 'pause');
    assert.equal(STUCK_SEND_MS, 10 * 60_000);
  });

  test('cancelling a review cancels its queued outbox item', async () => {
    const h = await harness({ reviewUrl: 'https://g.page/r/abc', emailConfigured: false });
    try {
      await addLead(h, { email: 'rev@x.test', name: 'Rev', type: 'booking.booked' });
      await h.engine.bookingHook.onBooked('b9', { email: 'rev@x.test', name: 'Rev', endMs: T0 + HOUR });
      h.clock.t = T0 + 3 * HOUR;
      await h.engine.runJob(); // queued, but the transport is off so it waits
      assert.equal(h.store.read().outbox.find((i) => i.kind === 'review').status, 'queued');

      await h.engine.bookingHook.onCancelled('b9', {});
      assert.equal(h.store.read().outbox.find((i) => i.kind === 'review').status, 'cancelled');
      assert.equal(h.store.read().reviews[0].status, 'cancelled');

      h.email.configured = true;
      await h.engine.runJob();
      assert.equal(h.email.sent.length, 0, 'nothing is sent for a cancelled review');
    } finally {
      await h.close();
    }
  });
});
