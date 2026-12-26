import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createBookingService } from '../src/bookings.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { parseConfig } from '../src/config.mjs';
import { createFakeEmail, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

const OWNER = 'owner@example.com';
const BOOK_IN = '2026-12-07T14:00:00Z';

function makeConfig() {
  return parseConfig({
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: OWNER,
    PUBLIC_SITE_URL: 'https://trustedtechleader.com',
  });
}

/** Lets fire-and-forget hooks settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function setup(hooks) {
  const dataDir = await fs.mkdtemp(join(tmpdir(), 'ttl-hooks-'));
  const config = makeConfig();
  const log = createCapturingLog();
  const store = await createFileStore({ dataDir, now: () => Date.parse('2026-12-01T00:00:00Z') });
  const email = createFakeEmail();
  const slack = createFakeSlack({ configured: false });
  let clock = Date.parse('2026-12-01T00:00:00Z');
  const service = createBookingService({ config, store, email, slack, log, now: () => clock, hooks });
  return { service, log, store, setNow: (iso) => { clock = Date.parse(iso); } };
}

const input = {
  startMs: Date.parse(BOOK_IN),
  name: 'Jane',
  email: 'jane@example.com',
  company: 'Acme',
  website: 'https://acme.example',
  need: 'Help with costs',
  timezone: 'UTC',
};

test('without hooks the booking flow is unchanged', async () => {
  const { service } = await setup();
  const result = await service.book(input);
  assert.equal(result.ok, true);
});

test('onBooked gets the booking id and notification data, without the manage token', async () => {
  const calls = [];
  const hook = { onBooked: (id, data) => calls.push({ id, data }) };
  const { service } = await setup([hook]);
  const result = await service.book(input);
  await settle();

  assert.equal(calls.length, 1);
  assert.equal(typeof calls[0].id, 'string');
  assert.ok(calls[0].id.length > 0);
  assert.equal(calls[0].data.id, calls[0].id);
  assert.equal(calls[0].data.startMs, Date.parse(BOOK_IN));
  assert.equal(calls[0].data.endMs - calls[0].data.startMs, 20 * 60_000);
  assert.equal(calls[0].data.email, 'jane@example.com');
  assert.equal('manageUrl' in calls[0].data, false);
  assert.equal(JSON.stringify(calls[0].data).includes(result.booking.manageUrl.split('#token=')[1]), false);
});

test('book, reschedule and cancel each invalidate the store busy cache once, after the write', async () => {
  const { service, store, setNow } = await setup([]);
  let invalidations = 0;
  store.invalidate = () => {
    invalidations += 1;
  };
  const booked = await service.book(input);
  assert.equal(invalidations, 1);
  const token = booked.booking.manageUrl.split('#token=')[1];
  await service.reschedule({ token, startMs: Date.parse('2026-12-08T15:00:00Z') });
  assert.equal(invalidations, 2);
  setNow('2026-12-01T01:00:00Z');
  await service.cancel({ token, reason: 'busy' });
  assert.equal(invalidations, 3);
});

test('onRescheduled and onCancelled get the same booking id, with sequence and previousStartMs', async () => {
  const calls = [];
  const hook = {
    onRescheduled: (id, data) => calls.push(['rescheduled', id, data]),
    onCancelled: (id, data) => calls.push(['cancelled', id, data]),
  };
  const { service, setNow } = await setup([hook]);
  const booked = await service.book(input);
  const token = booked.booking.manageUrl.split('#token=')[1];
  const newStart = Date.parse('2026-12-08T15:00:00Z');
  await service.reschedule({ token, startMs: newStart });
  await settle();
  const [kind, id, data] = calls[0];
  assert.equal(kind, 'rescheduled');
  assert.equal(data.startMs, newStart);
  assert.equal(data.previousStartMs, Date.parse(BOOK_IN));
  assert.equal(data.sequence, 1);

  setNow('2026-12-01T01:00:00Z');
  await service.cancel({ token, reason: 'busy' });
  await settle();
  assert.equal(calls[1][0], 'cancelled');
  assert.equal(calls[1][1], id, 'same booking id');
  assert.equal(calls[1][2].sequence, 2);
});

test('a failing or throwing hook does not break book, cancel or reschedule, and is logged without personal data', async () => {
  const hook = {
    onBooked: async () => {
      throw new Error('boom for jane@example.com');
    },
    onRescheduled: () => {
      throw 'sync fail';
    },
    onCancelled: async () => Promise.reject(new Error('nope')),
  };
  const { service, log, setNow } = await setup([hook]);
  const booked = await service.book(input);
  assert.equal(booked.ok, true);
  const token = booked.booking.manageUrl.split('#token=')[1];
  const moved = await service.reschedule({ token, startMs: Date.parse('2026-12-08T15:00:00Z') });
  assert.equal(moved.ok, true);
  setNow('2026-12-01T01:00:00Z');
  assert.deepEqual(await service.cancel({ token }), { ok: true });
  await settle();

  const errors = log.lines.filter((l) => l.level === 'error' && /Booking hook failed/.test(l.msg));
  assert.equal(errors.length, 3);
  assert.equal(log.lines.some((l) => /jane@example\.com/.test(JSON.stringify(l))), false);
});

test('a hook that is slow does not delay the response', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const hook = { onBooked: () => gate };
  const { service } = await setup([hook]);
  const started = Date.now();
  const result = await service.book(input);
  assert.equal(result.ok, true);
  assert.ok(Date.now() - started < 2000);
  release();
});

test('hooks without a given method are skipped', async () => {
  const calls = [];
  const { service } = await setup([{ onCancelled: () => calls.push('c') }, null]);
  await service.book(input);
  await settle();
  assert.deepEqual(calls, []);
});
