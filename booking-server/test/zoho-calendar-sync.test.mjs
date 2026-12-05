import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createZohoCalendarSync, SYNC_FILE_NAME } from '../src/zoho-calendar-sync.mjs';
import { ZohoCalendarError } from '../src/zoho-calendar.mjs';

// Times are current: entries whose event ended more than 30 days ago are pruned on write (see the prune tests).
const SOON = Date.now() + 3_600_000;
const data = { id: 'b-1', startMs: SOON, endMs: SOON + 1_200_000, name: 'Ada', company: 'Co' };
const E = data.endMs;
const DAY = 86_400_000;

async function tempDir() {
  return fs.mkdtemp(join(tmpdir(), 'ttl-zoho-sync-'));
}

function fakeCalendar(failures = {}) {
  const calls = [];
  let n = failures.startAt ?? 0;
  const maybeFail = (key) => {
    if (failures[key]) throw failures[key];
  };
  return {
    calls,
    async createEvent(d) {
      calls.push(['create', d]);
      maybeFail('create');
      n += 1;
      return { uid: `uid-${n}`, etag: `etag-${n}` };
    },
    async getEvent(uid) {
      calls.push(['get', uid]);
      maybeFail('get');
      return { uid, etag: `fresh-${uid}` };
    },
    async updateEvent(uid, etag, d, opts) {
      calls.push(['update', uid, etag, opts]);
      maybeFail('update');
      return { uid, etag: `${etag}-u` };
    },
    async deleteEvent(uid, etag) {
      calls.push(['delete', uid, etag]);
      maybeFail('delete');
    },
  };
}

/** Rejects writes with a stale etag (412) until the etag from getEvent is used. */
function staleEtagCalendar({ readStatus } = {}) {
  const calls = [];
  const stale = (etag) => etag !== 'etag-fresh';
  return {
    calls,
    async createEvent() {
      calls.push(['create']);
      return { uid: 'uid-1', etag: 'etag-1' };
    },
    async getEvent(uid) {
      calls.push(['get', uid]);
      if (readStatus) throw Object.assign(new ZohoCalendarError('zoho_http_error', { status: readStatus }), { status: readStatus });
      return { uid, etag: 'etag-fresh' };
    },
    async updateEvent(uid, etag) {
      calls.push(['update', uid, etag]);
      if (stale(etag)) throw new ZohoCalendarError('zoho_http_error', { status: 412 });
      return { uid, etag: 'etag-2' };
    },
    async deleteEvent(uid, etag) {
      calls.push(['delete', uid, etag]);
      if (stale(etag)) throw new ZohoCalendarError('zoho_http_error', { status: 412 });
    },
  };
}

function capturingLog() {
  const warnings = [];
  const errors = [];
  return {
    warnings,
    errors,
    info() {},
    warn: (m) => warnings.push(m),
    error: (m) => errors.push(m),
  };
}

function scopeError(scope) {
  return Object.assign(new ZohoCalendarError('zoho_scope_missing', { status: 401, scope }), { scope });
}

async function readMapping(dir) {
  return JSON.parse(await fs.readFile(join(dir, SYNC_FILE_NAME), 'utf8'));
}

test('onBooked creates the event and stores {uid, etag, endMs} in the mapping file', async () => {
  const dir = await tempDir();
  const calendar = fakeCalendar();
  const sync = createZohoCalendarSync({ calendar, dataDir: dir, log: capturingLog() });
  await sync.onBooked('b-1', data);
  assert.deepEqual(await readMapping(dir), { 'b-1': { uid: 'uid-1', etag: 'etag-1', endMs: E } });
  assert.equal(calendar.calls[0][0], 'create');
});

test('mapping survives a restart: a new instance updates the stored event', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);

  const calendar = fakeCalendar();
  const restarted = createZohoCalendarSync({ calendar, dataDir: dir, log: capturingLog() });
  await restarted.onRescheduled('b-1', { ...data, sequence: 1 });
  assert.deepEqual(calendar.calls, [['update', 'uid-1', 'etag-1', undefined]]);
  assert.deepEqual(await readMapping(dir), { 'b-1': { uid: 'uid-1', etag: 'etag-1-u', endMs: E } });
});

test('reschedule without a mapping creates a new event and does not warn about an old one', async () => {
  const dir = await tempDir();
  const log = capturingLog();
  const calendar = fakeCalendar();
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onRescheduled('b-9', data);
  assert.equal(calendar.calls[0][0], 'create');
  assert.equal(log.warnings.length, 0);
  assert.deepEqual(await readMapping(dir), { 'b-9': { uid: 'uid-1', etag: 'etag-1', endMs: E } });
});

test('reschedule with UPDATE scope missing creates a new event, warns about the old one, and remaps', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const log = capturingLog();
  const calendar = fakeCalendar({ update: scopeError('ZohoCalendar.event.UPDATE'), startAt: 10 });
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onRescheduled('b-1', data);
  assert.deepEqual(calendar.calls.map((c) => c[0]), ['update', 'create'], 'a scope problem never reads the etag or retries');
  assert.equal(log.warnings.length, 1);
  assert.match(log.warnings[0], /ZohoCalendar\.event\.UPDATE/);
  assert.match(log.warnings[0], /old Zoho event may remain/);
  assert.deepEqual(await readMapping(dir), { 'b-1': { uid: 'uid-11', etag: 'etag-11', endMs: E } });
});

test('reschedule where the Zoho event is gone (404) creates a new one', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const calendar = fakeCalendar({ update: Object.assign(new Error('gone'), { status: 404 }) });
  await createZohoCalendarSync({ calendar, dataDir: dir, log: capturingLog() }).onRescheduled('b-1', data);
  assert.deepEqual(calendar.calls.map((c) => c[0]), ['update', 'create']);
});

test('reschedule with another failure reads a fresh etag, retries once, and keeps the mapping without a duplicate', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const log = capturingLog();
  const calendar = fakeCalendar({ update: new ZohoCalendarError('zoho_http_error', { status: 500 }) });
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onRescheduled('b-1', data);
  assert.deepEqual(calendar.calls.map((c) => c[0]), ['update', 'get', 'update'], 'one retry, no create');
  assert.equal(log.warnings.length, 1);
  assert.deepEqual(await readMapping(dir), { 'b-1': { uid: 'uid-1', etag: 'etag-1', endMs: E } });
});

test('stale etag: a failed reschedule reads the current etag and the retry succeeds', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: staleEtagCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const log = capturingLog();
  const calendar = staleEtagCalendar();
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onRescheduled('b-1', data);
  assert.deepEqual(calendar.calls, [
    ['update', 'uid-1', 'etag-1'],
    ['get', 'uid-1'],
    ['update', 'uid-1', 'etag-fresh'],
  ]);
  assert.equal(log.warnings.length, 0);
  assert.deepEqual(await readMapping(dir), { 'b-1': { uid: 'uid-1', etag: 'etag-2', endMs: E } });
});

test('stale etag: a failed cancel reads the current etag and the delete succeeds', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: staleEtagCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const calendar = staleEtagCalendar();
  await createZohoCalendarSync({ calendar, dataDir: dir, log: capturingLog() }).onCancelled('b-1', data);
  assert.deepEqual(calendar.calls, [
    ['delete', 'uid-1', 'etag-1'],
    ['get', 'uid-1'],
    ['delete', 'uid-1', 'etag-fresh'],
  ]);
  assert.deepEqual(await readMapping(dir), {});
});

test('stale etag and the event is gone when read (404): the reschedule creates a new event', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: staleEtagCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const calendar = staleEtagCalendar({ readStatus: 404 });
  await createZohoCalendarSync({ calendar, dataDir: dir, log: capturingLog() }).onRescheduled('b-1', data);
  assert.deepEqual(calendar.calls.map((c) => c[0]), ['update', 'get', 'create']);
  assert.deepEqual(await readMapping(dir), { 'b-1': { uid: 'uid-1', etag: 'etag-1', endMs: E } });
});

test('stale etag and the read itself fails: the original write error is what gets logged', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: staleEtagCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const log = capturingLog();
  const calendar = staleEtagCalendar({ readStatus: 503 });
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onRescheduled('b-1', data);
  assert.equal(log.warnings.length, 1);
  assert.match(log.warnings[0], /zoho_http_error/);
  assert.match(log.warnings[0], /could not update/);
  assert.deepEqual(calendar.calls.map((c) => c[0]), ['update', 'get']);
});

test('cancel deletes the event and removes the mapping', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const calendar = fakeCalendar();
  await createZohoCalendarSync({ calendar, dataDir: dir, log: capturingLog() }).onCancelled('b-1', data);
  assert.deepEqual(calendar.calls, [['delete', 'uid-1', 'etag-1']]);
  assert.deepEqual(await readMapping(dir), {});
});

test('cancel with DELETE scope missing marks the event CANCELLED and warns with the scope name', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const log = capturingLog();
  const calendar = fakeCalendar({ delete: scopeError('ZohoCalendar.event.DELETE') });
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onCancelled('b-1', data);
  assert.deepEqual(calendar.calls.map((c) => c[0]), ['delete', 'update']);
  assert.deepEqual(calendar.calls[1][3], { cancelled: true });
  assert.match(log.warnings[0], /ZohoCalendar\.event\.DELETE/);
  assert.deepEqual(await readMapping(dir), { 'b-1': { uid: 'uid-1', etag: 'etag-1-u', endMs: E } });
});

test('cancel with both DELETE and UPDATE scopes missing only warns', async () => {
  const dir = await tempDir();
  await createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog() }).onBooked('b-1', data);
  const log = capturingLog();
  const calendar = fakeCalendar({ delete: scopeError('ZohoCalendar.event.DELETE'), update: scopeError('ZohoCalendar.event.UPDATE') });
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onCancelled('b-1', data);
  assert.equal(log.warnings.length, 2);
  assert.match(log.warnings[1], /may still show as busy/);
});

test('cancel for a booking that was never synced does nothing', async () => {
  const dir = await tempDir();
  const calendar = fakeCalendar();
  await createZohoCalendarSync({ calendar, dataDir: dir, log: capturingLog() }).onCancelled('nope', data);
  assert.deepEqual(calendar.calls, []);
});

test('calls for one booking run in order: a cancel that arrives during create waits for it', async () => {
  const dir = await tempDir();
  const calls = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const calendar = {
    async createEvent() {
      calls.push(['create']);
      await gate;
      return { uid: 'uid-1', etag: 'etag-1' };
    },
    async updateEvent() {
      calls.push(['update']);
      return { uid: 'uid-1', etag: 'etag-2' };
    },
    async deleteEvent(uid, etag) {
      calls.push(['delete', uid, etag]);
    },
  };
  const sync = createZohoCalendarSync({ calendar, dataDir: dir, log: capturingLog() });
  const created = sync.onBooked('b-1', data);
  const cancelled = sync.onCancelled('b-1', data);
  release();
  await Promise.all([created, cancelled]);
  assert.deepEqual(calls, [['create'], ['delete', 'uid-1', 'etag-1']]);
  assert.deepEqual(await readMapping(dir), {});
});

test('hooks never throw, even for non-Error rejections or an unwritable data dir', async () => {
  const dir = await tempDir();
  const log = capturingLog();
  const throwing = {
    createEvent: async () => { throw 'plain string'; },
    updateEvent: async () => { throw undefined; },
    deleteEvent: async () => { throw null; },
    getEvent: async () => { throw undefined; },
  };
  const sync = createZohoCalendarSync({ calendar: throwing, dataDir: dir, log });
  await sync.onBooked('b-1', data);
  await sync.onRescheduled('b-1', data);
  await sync.onCancelled('b-1', data);

  // A data dir that is a file cannot hold the mapping: the write fails, the hook still resolves.
  const blocker = join(dir, 'not-a-dir');
  await fs.writeFile(blocker, 'x');
  const broken = createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: blocker, log });
  await broken.onBooked('b-2', data);
  assert.ok(log.warnings.length >= 1);
});

test('log lines never contain personal data', async () => {
  const dir = await tempDir();
  const log = capturingLog();
  const calendar = fakeCalendar({ create: new ZohoCalendarError('zoho_http_error', { status: 400, zohoCode: 'X' }) });
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onBooked('b-1', { ...data, email: 'ada@example.com' });
  assert.equal(log.warnings.some((w) => /ada@example\.com|Ada/.test(w)), false);
});

test('a corrupt mapping file is moved aside and the hook starts empty', async () => {
  const dir = await tempDir();
  await fs.writeFile(join(dir, SYNC_FILE_NAME), '{not json');
  const log = capturingLog();
  const calendar = fakeCalendar();
  await createZohoCalendarSync({ calendar, dataDir: dir, log }).onBooked('b-1', data);
  assert.equal(log.errors.length, 1);
  const files = await fs.readdir(dir);
  assert.ok(files.some((f) => f.startsWith(`${SYNC_FILE_NAME}.corrupt-`)));
  assert.deepEqual(await readMapping(dir), { 'b-1': { uid: 'uid-1', etag: 'etag-1', endMs: E } });
});

test('entries whose event ended more than 30 days ago are pruned on the next write; recent and legacy entries stay', async () => {
  const dir = await tempDir();
  const now = Date.parse('2026-12-05T12:00:00Z');
  await fs.writeFile(
    join(dir, SYNC_FILE_NAME),
    JSON.stringify({
      'b-old': { uid: 'u-old', etag: 'e1', endMs: now - 31 * DAY },
      'b-recent': { uid: 'u-recent', etag: 'e2', endMs: now - 29 * DAY },
      'b-legacy': { uid: 'u-legacy', etag: 'e3' },
    }),
  );
  const sync = createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog(), now: () => now });
  await sync.onBooked('b-new', { ...data, startMs: now + 3_600_000, endMs: now + 4_800_000 });
  const mapping = await readMapping(dir);
  assert.deepEqual(Object.keys(mapping).sort(), ['b-legacy', 'b-new', 'b-recent']);
  assert.deepEqual(mapping['b-new'], { uid: 'uid-1', etag: 'etag-1', endMs: now + 4_800_000 });
});

test('a cancel removes its own entry and prunes old ones in the same write', async () => {
  const dir = await tempDir();
  const now = Date.parse('2026-12-05T12:00:00Z');
  await fs.writeFile(join(dir, SYNC_FILE_NAME), JSON.stringify({
    'b-1': { uid: 'u-1', etag: 'e1', endMs: now + DAY },
    'b-old': { uid: 'u-old', etag: 'e2', endMs: now - 40 * DAY },
  }));
  const sync = createZohoCalendarSync({ calendar: fakeCalendar(), dataDir: dir, log: capturingLog(), now: () => now });
  await sync.onCancelled('b-1', data);
  assert.deepEqual(await readMapping(dir), {});
});
