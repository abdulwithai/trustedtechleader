import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileStore, parseBookingsFile, StoreError } from '../src/store-file.mjs';
import { initialReminderFlags } from '../src/flags.mjs';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const T10 = Date.parse('2026-12-07T10:00:00Z');

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'ttl-store-test-'));
}

function bookingInput(startMs = T10, email = 'jane@example.com') {
  return {
    startMs,
    endMs: startMs + 20 * 60_000,
    name: 'Jane',
    email,
    emailLower: email.toLowerCase(),
    company: 'Acme',
    website: 'https://acme.example',
    need: 'Help',
    timezone: 'Europe/Berlin',
    tokenHash: 'h'.repeat(64),
    flags: initialReminderFlags(startMs, NOW),
  };
}

test('create, find by token hash, and read back the normalized booking', async () => {
  const dir = await tempDir();
  const store = await createFileStore({ dataDir: dir, now: () => NOW });
  const created = await store.create({ ...bookingInput(), meetLink: 'https://meet.example/room' });
  assert.match(created.id, /^[0-9a-f-]{36}$/);
  assert.equal(created.status, 'confirmed');
  assert.equal(created.startMs, T10);
  assert.equal(created.meetLink, 'https://meet.example/room');
  assert.equal(created.sequence, 0);
  assert.equal(created.flags.ttlReminder24, '0');

  const found = await store.findByTokenHash('h'.repeat(64));
  assert.equal(found.id, created.id);
  assert.equal(await store.findByTokenHash('x'.repeat(64)), null);
  await rm(dir, { recursive: true, force: true });
});

test('update: reschedule moves busy time, flags merge, status cancel keeps the record', async () => {
  const dir = await tempDir();
  const store = await createFileStore({ dataDir: dir, now: () => NOW });
  const b = await store.create(bookingInput());

  const moved = await store.update(b.id, { startMs: T10 + 3_600_000, endMs: T10 + 4_800_000, sequence: 1, flags: { ttlReminder1: '1' } });
  assert.equal(moved.startMs, T10 + 3_600_000);
  assert.equal(moved.sequence, 1);
  assert.equal(moved.flags.ttlReminder1, '1');
  assert.equal(moved.flags.ttlReminder24, '0', 'unchanged flags are kept');

  const cancelled = await store.update(b.id, { status: 'cancelled', cancelReason: 'clash', sequence: 2 });
  assert.equal(cancelled.status, 'cancelled');
  const busy = await store.listBusy(NOW, NOW + 10 * 86_400_000);
  assert.equal(busy.length, 0, 'cancelled bookings are not busy');
  const raw = JSON.parse(await readFile(join(dir, 'bookings.json'), 'utf8'));
  assert.equal(raw.bookings.length, 1, 'cancelled booking is kept in the file');
  assert.equal(raw.bookings[0].status, 'cancelled');
  await rm(dir, { recursive: true, force: true });
});

test('listBusy honours excludeId and time overlap; countUpcomingByEmail is case-insensitive via emailLower', async () => {
  const dir = await tempDir();
  const store = await createFileStore({ dataDir: dir, now: () => NOW });
  const a = await store.create(bookingInput(T10, 'Jane@Example.com'));
  await store.create(bookingInput(T10 + 7_200_000, 'other@example.com'));

  const all = await store.listBusy(T10 - 3_600_000, T10 + 10_800_000);
  assert.equal(all.length, 2);
  const withoutA = await store.listBusy(T10 - 3_600_000, T10 + 10_800_000, { excludeId: a.id });
  assert.equal(withoutA.length, 1);
  assert.equal(await store.countUpcomingByEmail('jane@example.com', NOW), 1);
  assert.equal(await store.countUpcomingByEmail('jane@example.com', T10 + 1), 0, 'past bookings do not count');
  await rm(dir, { recursive: true, force: true });
});

test('persistence: a new store instance loads what the previous one wrote', async () => {
  const dir = await tempDir();
  const first = await createFileStore({ dataDir: dir, now: () => NOW });
  const created = await first.create(bookingInput());
  const reloaded = await createFileStore({ dataDir: dir, now: () => NOW });
  const found = await reloaded.findByTokenHash('h'.repeat(64));
  assert.equal(found.id, created.id);
  assert.equal(found.name, 'Jane');
  await rm(dir, { recursive: true, force: true });
});

test('missing file is fine: the directory is created and the store starts empty', async () => {
  const base = await tempDir();
  const dir = join(base, 'nested', 'data');
  const store = await createFileStore({ dataDir: dir });
  assert.deepEqual(await store.listBusy(0, 1), []);
  await store.create(bookingInput());
  const files = await readdir(dir);
  assert.deepEqual(files, ['bookings.json']);
  await rm(base, { recursive: true, force: true });
});

test('atomic writes leave no temporary files and the file always parses', async () => {
  const dir = await tempDir();
  const store = await createFileStore({ dataDir: dir, now: () => NOW });
  await Promise.all([0, 1, 2, 3, 4].map((i) => store.create({ ...bookingInput(T10 + i * 3_600_000, `p${i}@example.com`), tokenHash: `${i}`.repeat(64) })));
  const files = await readdir(dir);
  assert.deepEqual(files, ['bookings.json'], 'no leftover .tmp files');
  const parsed = parseBookingsFile(await readFile(join(dir, 'bookings.json'), 'utf8'), 'bookings.json');
  assert.equal(parsed.length, 5, 'concurrent writes were serialized, none lost');
  await rm(dir, { recursive: true, force: true });
});

test('a failed write leaves the in-memory state and the file unchanged', async () => {
  const dir = await tempDir();
  const store = await createFileStore({ dataDir: dir, now: () => NOW });
  const kept = await store.create(bookingInput());
  const before = await readFile(join(dir, 'bookings.json'), 'utf8');

  // Make the rename target a directory so the write fails.
  await rm(join(dir, 'bookings.json'));
  await mkdir(join(dir, 'bookings.json'));
  await assert.rejects(store.create(bookingInput(T10 + 3_600_000, 'fail@example.com')));
  assert.deepEqual((await readdir(dir)).filter((f) => f.endsWith('.tmp')), [], 'temp file removed after failure');

  await rm(join(dir, 'bookings.json'), { recursive: true });
  await writeFile(join(dir, 'bookings.json'), before);
  const reloaded = await createFileStore({ dataDir: dir, now: () => NOW });
  assert.equal((await reloaded.findByTokenHash('h'.repeat(64))).id, kept.id);
  assert.equal(await reloaded.countUpcomingByEmail('fail@example.com', NOW), 0);
  await rm(dir, { recursive: true, force: true });
});

test('corrupt JSON: startup refuses with a clear error and never overwrites the file', async () => {
  const dir = await tempDir();
  const file = join(dir, 'bookings.json');
  await writeFile(file, '{"bookings": [ oops');
  await assert.rejects(createFileStore({ dataDir: dir }), (err) => {
    assert.ok(err instanceof StoreError);
    assert.match(err.message, /corrupt/);
    assert.match(err.message, /Refusing to start/);
    return true;
  });
  assert.equal(await readFile(file, 'utf8'), '{"bookings": [ oops', 'file left untouched');
  await rm(dir, { recursive: true, force: true });
});

test('wrong shape and invalid records are refused', async () => {
  assert.throws(() => parseBookingsFile('[1,2]', 'f'), /unexpected shape/);
  assert.throws(() => parseBookingsFile('{"bookings": {}}', 'f'), /unexpected shape/);
  assert.throws(() => parseBookingsFile('{"bookings": [{"id": 1}]}', 'f'), /invalid record at index 0/);
  const ok = { id: 'x', tokenHash: 'h', start: '2026-12-07T10:00:00Z', end: '2026-12-07T10:20:00Z', status: 'confirmed' };
  assert.equal(parseBookingsFile(JSON.stringify({ bookings: [ok] }), 'f').length, 1);
  assert.throws(() => parseBookingsFile(JSON.stringify({ bookings: [{ ...ok, status: 'maybe' }] }), 'f'), /invalid record/);
});

test('reminder flags, including fail counters and owner flags, round-trip through the file', async () => {
  const dir = await tempDir();
  const store = await createFileStore({ dataDir: dir, now: () => NOW });
  const b = await store.create(bookingInput());
  await store.update(b.id, { flags: { ttlFail24: '3', ttlOwnerEmail1: '1', ttlSlack1: '1' } });
  const raw = JSON.parse(await readFile(join(dir, 'bookings.json'), 'utf8')).bookings[0];
  assert.equal(raw.ttlFail24, '3');
  assert.equal(raw.ttlOwnerEmail1, '1');
  const reloaded = await createFileStore({ dataDir: dir });
  const again = await reloaded.findByTokenHash('h'.repeat(64));
  assert.equal(again.flags.ttlFail24, '3');
  await rm(dir, { recursive: true, force: true });
});
