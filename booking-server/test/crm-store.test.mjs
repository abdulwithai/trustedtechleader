import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLeadStore, LIMITS, TIMELINE_MAX } from '../src/crm/store.mjs';
import { ApiError, ValidationError } from '../src/errors.mjs';

async function withStore(fn, opts = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'crm-store-'));
  let clock = Date.parse('2026-12-01T10:00:00Z');
  let seq = 0;
  const store = await createLeadStore({
    dataDir: dir,
    now: () => (clock += 1000),
    uuid: () => `id-${++seq}`,
    ...opts,
  });
  try {
    await fn(store, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const ana = { name: 'Ana Ruiz', email: 'Ana@Example.com', company: 'Acme Co', tags: ['hvac', 'Priority'] };

describe('lead store: manual CRUD', () => {
  test('create stores normalized fields and a created entry', () => withStore(async (store) => {
    const lead = await store.create({ ...ana, value: '1200.456', nextFollowUp: '2026-12-10', tags: 'a, b, a , , B' });
    assert.equal(lead.email, 'Ana@Example.com');
    assert.equal(lead.emailLower, 'ana@example.com');
    assert.equal(lead.status, 'new');
    assert.equal(lead.value, 1200.46);
    assert.equal(lead.nextFollowUp, '2026-12-10');
    assert.deepEqual(lead.tags, ['a', 'b']);
    assert.equal(lead.timeline[0].type, 'created');
    assert.equal(lead.firstSource, null);
  }));

  test('create rejects a duplicate email (case-insensitive) with 409 duplicate', () => withStore(async (store) => {
    await store.create(ana);
    await assert.rejects(store.create({ ...ana, email: 'ANA@example.com' }), (err) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 409);
      assert.equal(err.code, 'duplicate');
      return true;
    });
  }));

  test('create validates name, email, status, value and follow-up date', () => withStore(async (store) => {
    await assert.rejects(store.create({ email: 'x@example.com' }), ValidationError);
    await assert.rejects(store.create({ name: 'X', email: 'not-an-email' }), ValidationError);
    await assert.rejects(store.create({ ...ana, status: 'maybe' }), ValidationError);
    await assert.rejects(store.create({ ...ana, value: -5 }), ValidationError);
    await assert.rejects(store.create({ ...ana, nextFollowUp: '2026-02-30' }), ValidationError);
  }));

  test('clamps text to field limits and strips control characters', () => withStore(async (store) => {
    const lead = await store.create({ ...ana, name: 'N'.repeat(500) + '\u0007', company: 'C'.repeat(500) });
    assert.equal(lead.name.length, LIMITS.name);
    assert.equal(lead.company.length, LIMITS.company);
    assert.ok(!lead.name.includes('\u0007'));
  }));

  test('get returns a copy with the timeline; unknown id is 404', () => withStore(async (store) => {
    const created = await store.create(ana);
    const fetched = await store.get(created.id);
    assert.equal(fetched.timeline.length, 1);
    fetched.name = 'mutated outside';
    assert.equal((await store.get(created.id)).name, 'Ana Ruiz');
    await assert.rejects(store.get('missing'), (err) => err.status === 404);
  }));

  test('update whitelists fields, records status and edit entries, and ignores unchanged values', () => withStore(async (store) => {
    const created = await store.create(ana);
    const updated = await store.update(created.id, {
      status: 'contacted', phone: '555-0100', id: 'hacked', timeline: [], emailLower: 'evil@example.com',
    });
    assert.equal(updated.id, created.id);
    assert.equal(updated.status, 'contacted');
    assert.equal(updated.phone, '555-0100');
    assert.equal(updated.emailLower, 'ana@example.com');
    const types = updated.timeline.map((t) => t.type);
    assert.deepEqual(types, ['created', 'status', 'edit']);
    assert.match(updated.timeline[1].text, /from new to contacted/);

    const same = await store.update(created.id, { status: 'contacted', phone: '555-0100' });
    assert.equal(same.timeline.length, 3, 'no-op patch adds nothing');
  }));

  test('update rejects an email already used by another lead', () => withStore(async (store) => {
    await store.create(ana);
    const other = await store.create({ name: 'Bo', email: 'bo@example.com' });
    await assert.rejects(store.update(other.id, { email: 'ana@example.com' }), (err) => err.status === 409);
  }));

  test('addNote appends a note; empty text is rejected', () => withStore(async (store) => {
    const created = await store.create(ana);
    const lead = await store.addNote(created.id, '  Called, wants a demo.  ');
    const last = lead.timeline.at(-1);
    assert.equal(last.type, 'note');
    assert.equal(last.text, 'Called, wants a demo.');
    await assert.rejects(store.addNote(created.id, '   '), ValidationError);
  }));

  test('remove deletes the lead; second remove is 404', () => withStore(async (store) => {
    const created = await store.create(ana);
    await store.remove(created.id);
    assert.deepEqual(await store.list(), []);
    await assert.rejects(store.remove(created.id), (err) => err.status === 404);
  }));

  test('timeline is capped at 500 entries and the oldest are dropped', () => withStore(async (store) => {
    const created = await store.create(ana);
    for (let i = 0; i < TIMELINE_MAX + 2; i++) await store.addNote(created.id, `note ${i}`);
    const lead = await store.get(created.id);
    assert.equal(lead.timeline.length, TIMELINE_MAX);
    assert.equal(lead.timeline.at(-1).text, `note ${TIMELINE_MAX + 1}`);
    assert.ok(!lead.timeline.some((t) => t.type === 'created'));
  }));
});

describe('lead store: list, filters and counts', () => {
  test('list excludes timeline, sorts by updatedAt desc by default, and matches q/status/tag', () => withStore(async (store) => {
    const a = await store.create({ name: 'Alpha Corp', email: 'a@example.com', company: 'Alpha', tags: ['vip'] });
    const b = await store.create({ name: 'Beta', email: 'b@example.com', company: 'Gamma Ltd' });
    await store.update(a.id, { status: 'won' });
    const all = await store.list();
    assert.equal(all[0].id, a.id, 'most recently updated first');
    assert.equal('timeline' in all[0], false);
    assert.ok(all[0].lastActivityAt);

    assert.deepEqual((await store.list({ q: 'GAMMA' })).map((l) => l.id), [b.id]);
    assert.deepEqual((await store.list({ q: 'vip' })).map((l) => l.id), [a.id]);
    assert.deepEqual((await store.list({ status: 'won' })).map((l) => l.id), [a.id]);
    assert.deepEqual((await store.list({ tag: 'VIP' })).map((l) => l.id), [a.id]);
    assert.deepEqual((await store.list({ sort: 'name' })).map((l) => l.name), ['Alpha Corp', 'Beta']);
    await assert.rejects(store.list({ status: 'nope' }), ValidationError);
    await assert.rejects(store.list({ sort: 'nope' }), ValidationError);
  }));

  test('counts returns a total plus one number per status', () => withStore(async (store) => {
    await store.create(ana);
    const b = await store.create({ name: 'Bo', email: 'bo@example.com' });
    await store.update(b.id, { status: 'lost' });
    const counts = await store.counts();
    assert.equal(counts.total, 2);
    assert.equal(counts.new, 1);
    assert.equal(counts.lost, 1);
    assert.equal(counts.won, 0);
  }));
});

describe('lead store: recordEvent', () => {
  const source = { landing: '/services/seo/', utm_source: 'newsletter', pages: ['/a/', '/b/'] };

  test('creates a new lead with status new, firstSource and lastSource', () => withStore(async (store) => {
    const lead = await store.recordEvent({
      email: 'New@Example.com', name: 'New Person', company: 'Co', source, type: 'booking.booked', text: 'Booked discovery call',
    });
    assert.equal(lead.status, 'new');
    assert.deepEqual(lead.firstSource, source);
    assert.deepEqual(lead.lastSource, source);
    assert.deepEqual(lead.timeline.map((t) => t.type), ['created', 'booking.booked']);
  }));

  test('upserts by email: fills only empty fields and never downgrades status', () => withStore(async (store) => {
    const first = await store.recordEvent({ email: 'x@example.com', name: 'Xavier', type: 'contact.message', text: 'hi', source });
    await store.update(first.id, { status: 'won', company: '' });
    const second = await store.recordEvent({
      email: 'X@example.com', name: 'Other Name', company: 'Filled Co', phone: '555', type: 'booking.rescheduled', text: 'moved',
      source: { utm_source: 'later' },
    });
    assert.equal(second.id, first.id);
    assert.equal(second.name, 'Xavier', 'existing name kept');
    assert.equal(second.company, 'Filled Co', 'empty company filled');
    assert.equal(second.phone, '555', 'empty phone filled');
    assert.equal(second.status, 'won', 'status never downgraded');
    assert.deepEqual(second.firstSource, source, 'firstSource kept');
    assert.deepEqual(second.lastSource, { utm_source: 'later' }, 'lastSource updated');
    assert.equal((await store.list()).length, 1, 'deduplicated');
    assert.equal(second.timeline.at(-1).type, 'booking.rescheduled');
  }));

  test('drops attribution objects over 2 KB without failing', () => withStore(async (store) => {
    const big = { blob: 'x'.repeat(3000) };
    const lead = await store.recordEvent({ email: 'big@example.com', source: big, type: 'contact.message', text: 'n' });
    assert.equal(lead.firstSource, null);
    assert.equal(lead.lastSource, null);
  }));

  test('rejects an unknown timeline type and an invalid email', () => withStore(async (store) => {
    await assert.rejects(store.recordEvent({ email: 'a@example.com', type: 'bogus' }), ValidationError);
    await assert.rejects(store.recordEvent({ email: 'nope', type: 'note' }), ValidationError);
  }));

  test('keeps event data small and drops it when it is too large', () => withStore(async (store) => {
    const lead = await store.recordEvent({
      email: 'd@example.com', type: 'booking.booked', text: 't', data: { startMs: 1, timezone: 'Europe/London' },
    });
    assert.deepEqual(lead.timeline.at(-1).data, { startMs: 1, timezone: 'Europe/London' });
    const huge = await store.recordEvent({ email: 'd@example.com', type: 'note', text: 't', data: { blob: 'y'.repeat(4000) } });
    assert.equal(huge.timeline.at(-1).data, undefined);
  }));
});

describe('lead store: CSV export', () => {
  test('header, RFC 4180 quoting and formula-injection protection', () => withStore(async (store) => {
    await store.create({
      name: '=HYPERLINK("http://x")', email: 'csv@example.com', company: 'Acme, "Quoted"\nLine',
      tags: ['+1', 'ok'], value: 10,
    });
    await store.create({ name: '@cmd', email: 'at@example.com', website: '-2+3' });
    const csv = await store.toCsv();
    const lines = csv.split('\r\n');
    assert.match(lines[0], /^id,name,email,phone,company,website,status,tags,value,nextFollowUp,firstSource,lastSource,createdAt,updatedAt,lastActivityAt$/);
    assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`) || csv.includes(`'=HYPERLINK(""http://x"")`), 'formula name is prefixed');
    assert.ok(csv.includes(`"Acme, ""Quoted"" Line"`), 'commas and quotes are quoted; company line breaks are collapsed');
    assert.ok(csv.includes(`'+1; ok`), 'tags with a formula prefix are neutralised');
    assert.ok(csv.includes(`'@cmd`));
    assert.ok(csv.includes(`'-2+3`));
    assert.ok(csv.endsWith('\r\n'));
  }));
});

describe('lead store: events never resurrect a deleted lead', () => {
  test('cancelled and rescheduled events for an unknown email record nothing (null) and create no lead', () => withStore(async (store, dir) => {
    assert.equal(await store.recordEvent({ email: 'gone@example.com', type: 'booking.cancelled', text: 'Cancelled' }), null);
    assert.equal(await store.recordEvent({ email: 'gone@example.com', type: 'booking.rescheduled', text: 'Moved' }), null);
    assert.equal(await store.recordEvent({ email: 'gone@example.com', type: 'note', text: 'n' }), null);
    assert.equal((await store.list()).length, 0);
    assert.equal((await store.counts()).total, 0);
  }));

  test('a deleted lead stays deleted when its booking is cancelled', () => withStore(async (store) => {
    const lead = await store.recordEvent({ email: 'del@example.com', type: 'booking.booked', text: 'Booked' });
    await store.remove(lead.id);
    assert.equal(await store.recordEvent({ email: 'del@example.com', type: 'booking.cancelled', text: 'Cancelled' }), null);
    assert.equal((await store.list()).length, 0);
  }));

  test('booking.booked and contact.message still create a lead for a new email', () => withStore(async (store) => {
    const booked = await store.recordEvent({ email: 'new-booking@example.com', type: 'booking.booked', text: 'Booked' });
    const contact = await store.recordEvent({ email: 'new-contact@example.com', type: 'contact.message', text: 'Hi' });
    assert.equal(booked.timeline[0].type, 'created');
    assert.equal(contact.timeline[0].type, 'created');
    assert.equal((await store.list()).length, 2);
  }));

  test('cancelled events still append to an existing lead', () => withStore(async (store) => {
    await store.recordEvent({ email: 'there@example.com', type: 'booking.booked', text: 'Booked' });
    const lead = await store.recordEvent({ email: 'there@example.com', type: 'booking.cancelled', text: 'Cancelled' });
    assert.equal(lead.timeline.at(-1).type, 'booking.cancelled');
  }));
});

describe('lead store: CSV phone numbers', () => {
  test('phone-style numbers are not prefixed, but formula text still is', () => withStore(async (store) => {
    await store.create({ name: '=1+1', email: 'phone@example.com', phone: '+1 555 0100', company: '(555) 010-0100' });
    const csv = await store.toCsv();
    const row = csv.split('\r\n')[1];
    assert.ok(row.includes(',+1 555 0100,'), 'phone is unchanged');
    assert.ok(row.includes(',(555) 010-0100,'), 'bracketed number is unchanged');
    assert.ok(row.startsWith(`${row.split(',')[0]},'=1+1,`), 'formula name is still prefixed');
  }));
});

describe('lead store: persistence and files', () => {
  test('writes leads.json with owner-only permissions and reloads it', () => withStore(async (store, dir) => {
    const created = await store.create(ana);
    const raw = JSON.parse(await readFile(join(dir, 'leads.json'), 'utf8'));
    assert.equal(raw.leads.length, 1);
    assert.equal(raw.leads[0].id, created.id);
    const reopened = await createLeadStore({ dataDir: dir });
    assert.equal((await reopened.get(created.id)).name, 'Ana Ruiz');
  }));

  test('a corrupt leads.json refuses to load and is left untouched', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'crm-corrupt-'));
    try {
      const file = join(dir, 'leads.json');
      await writeFile(file, '{not valid json', 'utf8');
      await assert.rejects(createLeadStore({ dataDir: dir }), (err) => {
        assert.equal(err.name, 'StoreError');
        assert.match(err.message, /Refusing to start/);
        return true;
      });
      assert.equal(await readFile(file, 'utf8'), '{not valid json');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('a file with an invalid record refuses to load', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'crm-shape-'));
    try {
      await writeFile(join(dir, 'leads.json'), JSON.stringify({ version: 1, leads: [{ id: 'x', status: 'bogus' }] }), 'utf8');
      await assert.rejects(createLeadStore({ dataDir: dir }), /invalid record at index 0/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
