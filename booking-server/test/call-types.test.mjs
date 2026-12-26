import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBookingService } from '../src/bookings.mjs';
import { parseConfig } from '../src/config.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { buildEventBody } from '../src/zoho-calendar.mjs';
import { validateBookInput, validateSlotsQuery } from '../src/validate.mjs';

const NOW = Date.parse('2026-12-07T05:00:00Z'); // Monday, midnight in New York
const DAY = '2026-12-08T';
const log = { info() {}, warn() {}, error() {}, debug() {} };

async function setup(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'ttl-types-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const config = parseConfig({ DATA_DIR: dataDir, OWNER_EMAIL: 'owner@example.com', OWNER_NAME: 'Owner' });
  const sent = [];
  const store = await createFileStore({ dataDir, now: () => NOW });
  const service = createBookingService({
    config, store, log, now: () => NOW,
    email: { configured: true, send: async (m) => { sent.push(m); } },
    slack: { configured: false, send: async () => {} },
  });
  const slots = (type, token) => service.freeSlots(Date.parse(`${DAY}00:00:00Z`), Date.parse(`${DAY}23:59:00Z`), { type, token });
  const book = (time, type, email = 'a@example.com') => service.book({
    ...validateBookInput({ start: `${DAY}${time}:00Z`, name: 'Ann', email, need: 'Check our app', timezone: 'America/New_York', type }),
  });
  return { service, store, sent, slots, book, config };
}
const minutes = (b) => (Date.parse(b.end) - Date.parse(b.start)) / 60_000;
const tokenOf = (r) => r.booking.manageUrl.split('token=')[1];

test('an audit takes 60 minutes and an intro call keeps 20', async (t) => {
  const { book } = await setup(t);
  assert.equal(minutes((await book('15:00', 'audit')).booking), 60);
  assert.equal(minutes((await book('18:00')).booking), 20);
});

test('an audit is only offered where 60 minutes fit', async (t) => {
  const { book, slots } = await setup(t);
  await book('16:00'); // 11:00 to 11:20 in New York
  const [intro, audit] = [await slots('intro'), await slots('audit')];
  const has = (list, time) => list.includes(`${DAY}${time}:00.000Z`);
  assert.ok(has(intro, '15:30') && !has(audit, '15:30'), 'a call right after leaves no room for an audit');
  assert.ok(has(audit, '14:30'));
  assert.ok(has(intro, '21:30') && !has(audit, '21:30') && has(audit, '21:00'), 'the audit must end inside working hours');
  await assert.rejects(book('15:30', 'audit', 'b@example.com'), { code: 'slot_taken' });
});

test('a whole audit blocks the calendar', async (t) => {
  const { book } = await setup(t);
  await book('15:00', 'audit');
  await assert.rejects(book('15:30', 'intro', 'b@example.com'), { code: 'slot_taken' });
});

test('rescheduling keeps the type and the length, and the picker uses it', async (t) => {
  const { service, book, slots } = await setup(t);
  const token = tokenOf(await book('15:00', 'audit'));
  assert.equal((await service.manage(token)).booking.type, 'audit');
  assert.ok(!(await slots('intro', token)).includes(`${DAY}21:30:00.000Z`));
  const moved = await service.reschedule({ token, startMs: Date.parse(`${DAY}19:00:00Z`) });
  assert.equal(minutes(moved.booking), 60);
  assert.equal((await service.manage(token)).booking.type, 'audit');
});

test('emails, the invite and Zoho Calendar name the audit', async (t) => {
  const { book, sent, store } = await setup(t);
  const token = tokenOf(await book('15:00', 'audit'));
  assert.ok(token);
  const [visitor, owner] = sent;
  assert.match(visitor.html, /Your AI security audit with Owner is confirmed/);
  assert.match(owner.subject, /New AI security audit booked: Ann/);
  assert.match(Buffer.from(visitor.attachments[0].content, 'base64').toString(), /SUMMARY:AI security audit: Ann/);
  const [saved] = await store.listUpcoming(NOW, NOW + 3 * 86_400_000);
  assert.equal(saved.type, 'audit');
  assert.match(JSON.stringify(buildEventBody(saved)), /AI security audit: Ann/);
});

test('missing type means intro, and an unknown type is refused', () => {
  const q = (s) => validateSlotsQuery(new URLSearchParams(`from=2026-12-08&to=2026-12-08${s}`));
  assert.equal(q('').type, 'intro');
  assert.equal(q('&type=audit').type, 'audit');
  assert.throws(() => q('&type=constructor'), { code: 'invalid_input' });
});
