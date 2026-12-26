import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createBookingService, hashToken } from '../src/bookings.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createReminderJob } from '../src/reminders.mjs';
import { parseConfig } from '../src/config.mjs';
import { buildEventBody, createZohoCalendar, ZohoCalendarError, zohoMeetingLinkFrom } from '../src/zoho-calendar.mjs';
import { createZohoCalendarSync, SYNC_FILE_NAME } from '../src/zoho-calendar-sync.mjs';
import { createFakeEmail, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

// Fakes only: no real Zoho call is made anywhere in this file.
const ZOHO_LINK = 'https://meet.zoho.com/abc-def-ghi';
const FALLBACK = 'https://fallback.example.com/room';
const CAL = 'cal-uid-1';
const BOOK_IN = '2026-12-07T14:00:00Z';
const NOW = '2026-12-01T00:00:00Z';
const VISITOR = 'jane@example.com';
const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the Zoho event mapping once it has `count` entries, polling up to a deadline. The mapping is the last thing
 * a late Zoho create writes, so waiting for it replaces a fixed sleep (a sleep can end before the write under load).
 */
async function readMappingWhen(dataDir, count, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const mapping = JSON.parse(await fs.readFile(join(dataDir, SYNC_FILE_NAME), 'utf8'));
      if (Object.keys(mapping).length >= count || Date.now() >= deadline) return mapping;
    } catch (err) {
      if (Date.now() >= deadline) throw err;
    }
    await settle(10);
  }
}

function makeConfig(extra = {}) {
  return parseConfig({
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: 'owner@example.com',
    PUBLIC_SITE_URL: 'https://trustedtechleader.com',
    ZOHO_CLIENT_ID: 'zoho-client-id-x',
    ZOHO_CLIENT_SECRET: 'zoho-client-secret-x',
    ZOHO_REFRESH_TOKEN: 'zoho-refresh-token-x',
    ZOHO_CALENDAR_SYNC: 'true',
    ZOHO_MEETING_LINKS: 'true',
    MEETING_LINK: FALLBACK,
    ...extra,
  });
}

const fakeAuth = { async getAccessToken() { return 'tok'; }, invalidate() {} };

/** Calendar double. createEvent returns meetLink only when asked for meeting links, like the real client. */
function fakeCalendar({ createDelayMs = 0, createError = null, failTimes = Infinity, meetLink = ZOHO_LINK } = {}) {
  const calls = [];
  let n = 0;
  let attempts = 0;
  return {
    calls,
    async createEvent(data, opts) {
      calls.push({ op: 'create', data, opts });
      attempts += 1;
      if (createDelayMs) await new Promise((resolve) => setTimeout(resolve, createDelayMs));
      if (createError && attempts <= failTimes) throw createError;
      n += 1;
      const created = { uid: `uid-${n}@zoho.com`, etag: `etag-${n}` };
      return opts?.meetingLinks ? { ...created, meetLink } : created;
    },
    async updateEvent(uid, etag, data, opts) {
      calls.push({ op: 'update', uid, etag, data, opts });
      return { uid, etag: `${etag}-u` };
    },
    async getEvent(uid) {
      calls.push({ op: 'get', uid });
      return { uid, etag: 'fresh' };
    },
    async deleteEvent(uid, etag) {
      calls.push({ op: 'delete', uid, etag });
    },
  };
}

async function setup({ calendar = fakeCalendar(), config = makeConfig(), timeoutMs, hooksExtra = [] } = {}) {
  const dataDir = await fs.mkdtemp(join(tmpdir(), 'ttl-meet-'));
  const log = createCapturingLog();
  const store = await createFileStore({ dataDir, now: () => Date.parse(NOW) });
  const email = createFakeEmail();
  const slack = createFakeSlack({ configured: false });
  const sync = createZohoCalendarSync({ calendar, dataDir, log, now: () => Date.parse(NOW) });
  const service = createBookingService({
    config,
    store,
    email,
    slack,
    log,
    now: () => Date.parse(NOW),
    hooks: [sync, ...hooksExtra],
    meetingLinkTimeoutMs: timeoutMs,
  });
  return { service, store, email, log, dataDir, calendar, sync };
}

const input = {
  startMs: Date.parse(BOOK_IN),
  name: 'Jane',
  email: VISITOR,
  company: 'Acme',
  website: 'https://acme.example',
  need: 'Help with costs',
  timezone: 'UTC',
};

const tokenOf = (manageUrl) => manageUrl.split('#token=')[1];
const visitorMail = (email) => email.sent.find((m) => m.to === VISITOR);
const ownerMail = (email) => email.sent.find((m) => m.to === 'owner@example.com');
const icsOf = (msg) => {
  const attachment = msg?.attachments?.[0];
  return attachment ? Buffer.from(attachment.content, 'base64').toString('utf8') : '';
};
const creates = (calendar) => calendar.calls.filter((c) => c.op === 'create');

// --- zoho-calendar.mjs ---------------------------------------------------------------------------------------------

test('zohoMeetingLinkFrom reads conference_data.meetingdata.meeting_link, then copyLink', () => {
  assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { meeting_link: ZOHO_LINK } } }), ZOHO_LINK);
  assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { copyLink: ZOHO_LINK } } }), ZOHO_LINK);
  assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { meeting_link: 'https://evil.example.com/x', copyLink: ZOHO_LINK } } }), ZOHO_LINK);
  assert.equal(zohoMeetingLinkFrom({}), null);
  assert.equal(zohoMeetingLinkFrom(null), null);
});

test('zohoMeetingLinkFrom rejects start or host URLs even on an allowed host, and accepts a normal join URL', () => {
  const startStyle = [
    'https://meet.zoho.com/start/abc-def-ghi',
    'https://meet.zoho.com/meeting-start/abc-def-ghi',
    'https://meeting.zoho.com/startmeeting/abc-def-ghi',
    'https://meet.zoho.com/host/abc-def-ghi',
    'https://meeting.zoho.com/abc-def-ghi/host-view',
    'https://meet.zoho.com/abc-def-ghi?action=start',
  ];
  for (const link of startStyle) {
    assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { meeting_link: link } } }), null, link);
  }
  // A start link in one field does not hide a join link in the next field.
  assert.equal(
    zohoMeetingLinkFrom({ conference_data: { meetingdata: { meeting_link: 'https://meet.zoho.com/start/abc', copyLink: ZOHO_LINK } } }),
    ZOHO_LINK,
  );
  for (const link of [ZOHO_LINK, 'https://meet.zoho.com/abc-def-ghi?lang=en', 'https://meeting.zoho.com/xyz-123-abc']) {
    assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { meeting_link: link } } }), link, link);
  }
});

test('zohoMeetingLinkFrom accepts the verified join format https://meet.zoho.com/<alphanumeric key>', () => {
  for (const key of ['x7K2pQ9mZa', 'AbC123xyZ9']) {
    const link = `https://meet.zoho.com/${key}`;
    assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { meeting_link: link } } }), link, link);
    assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { copyLink: link } } }), link, link);
  }
});

test('zohoMeetingLinkFrom accepts only https links on a Zoho Meeting host', () => {
  const rejected = [
    'https://evil.example.com/abc',
    'https://meet.zoho.com.evil.example/abc',
    'http://meet.zoho.com/abc',
    'https://user:pw@meet.zoho.com/abc',
    'https://meet.zoho.com:8443/abc',
    'https://calendar.zoho.com/meeting-start/abc', // host-only start URL: never sent to visitors
    'javascript:alert(1)',
    'not a url',
  ];
  for (const link of rejected) {
    assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { meeting_link: link } } }), null, link);
  }
  assert.equal(zohoMeetingLinkFrom({ conference_data: { meetingdata: { meeting_link: 'https://meeting.zoho.com/xyz' } } }), 'https://meeting.zoho.com/xyz');
});

test('buildEventBody: conference zmeeting only with meetingLinks, "none" otherwise', () => {
  const data = { id: 'b-1', startMs: Date.parse(BOOK_IN), endMs: Date.parse(BOOK_IN) + 1_200_000, name: 'Jane', meetLink: FALLBACK };
  assert.equal(buildEventBody(data).conference, 'none');
  assert.equal(buildEventBody(data, { meetingLinks: true }).conference, 'zmeeting');
  assert.equal(buildEventBody(data, { cancelled: true, meetingLinks: true }).conference, 'zmeeting');
});

/** Fetch double for the real client: answers create, update and delete with Zoho-shaped responses. */
function fakeZohoFetch(createResponse) {
  const calls = [];
  const fn = async (url, init) => {
    const u = new URL(String(url));
    const eventdata = u.searchParams.get('eventdata');
    calls.push({ method: init.method, path: u.pathname, body: eventdata ? JSON.parse(eventdata) : null });
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (init.method === 'POST') return json(200, { events: [createResponse] });
    if (init.method === 'PUT') return json(200, { events: [{ uid: 'ev-1@zoho.com', etag: 222 }] });
    return json(200, {});
  };
  fn.calls = calls;
  return fn;
}
const CAL_OPTS = () => ({ auth: fakeAuth, calendarUid: CAL, ownerEmail: 'owner@example.com' });

test('createEvent with meetingLinks sends conference zmeeting and returns the parsed meetLink', async () => {
  const fetchImpl = fakeZohoFetch({
    uid: 'ev-1@zoho.com',
    etag: 111,
    conference_data: { meetingdata: { meeting_link: ZOHO_LINK, copyLink: ZOHO_LINK }, meeting_start: 'https://calendar.zoho.com/start' },
  });
  const cal = createZohoCalendar({ ...CAL_OPTS(), fetchImpl });
  const result = await cal.createEvent(
    { id: 'b-1', startMs: Date.parse(BOOK_IN), endMs: Date.parse(BOOK_IN) + 1_200_000, name: 'Jane' },
    { meetingLinks: true },
  );
  assert.deepEqual(result, { uid: 'ev-1@zoho.com', etag: '111', meetLink: ZOHO_LINK });
  assert.equal(fetchImpl.calls[0].body.conference, 'zmeeting');
});

test('createEvent with meetingLinks gives meetLink null when Zoho returns no usable link; without it, no meetLink key', async () => {
  const data = { id: 'b-1', startMs: Date.parse(BOOK_IN), endMs: Date.parse(BOOK_IN) + 1_200_000, name: 'Jane' };
  const noLink = createZohoCalendar({ ...CAL_OPTS(), fetchImpl: fakeZohoFetch({ uid: 'ev-2@zoho.com', etag: 1, conference_data: {} }) });
  assert.deepEqual(await noLink.createEvent(data, { meetingLinks: true }), { uid: 'ev-2@zoho.com', etag: '1', meetLink: null });

  const plain = fakeZohoFetch({ uid: 'ev-3@zoho.com', etag: 2 });
  const result = await createZohoCalendar({ ...CAL_OPTS(), fetchImpl: plain }).createEvent(data);
  assert.deepEqual(result, { uid: 'ev-3@zoho.com', etag: '2' });
  assert.equal(plain.calls[0].body.conference, 'none');
});

test('updateEvent with meetingLinks keeps conference zmeeting on the PUT body', async () => {
  const fetchImpl = fakeZohoFetch({});
  const cal = createZohoCalendar({ ...CAL_OPTS(), fetchImpl });
  const data = { id: 'b-1', startMs: Date.parse(BOOK_IN), endMs: Date.parse(BOOK_IN) + 1_200_000, name: 'Jane' };
  await cal.updateEvent('ev-1@zoho.com', '111', data, { meetingLinks: true });
  assert.equal(fetchImpl.calls[0].method, 'PUT');
  assert.equal(fetchImpl.calls[0].body.conference, 'zmeeting');
});

// --- zoho-calendar-sync.mjs ----------------------------------------------------------------------------------------

test('createNow creates one event with a meeting and returns its link; the onBooked that follows does not create another', async () => {
  const { service, email, calendar, dataDir } = await setup();
  const result = await service.book(input);
  await settle();

  assert.equal(creates(calendar).length, 1, 'one event, created before the emails');
  assert.deepEqual(creates(calendar)[0].opts, { meetingLinks: true });
  assert.equal(creates(calendar)[0].data.meetLink, null, 'the event never carries the MEETING_LINK fallback');
  assert.equal(result.booking.meetLink, ZOHO_LINK);
  assert.ok(JSON.stringify(visitorMail(email)).includes(ZOHO_LINK), 'visitor email has the Zoho link');
  assert.equal(JSON.stringify(visitorMail(email)).includes(FALLBACK), false);
  assert.ok(JSON.stringify(ownerMail(email)).includes(ZOHO_LINK), 'owner email has the Zoho link');
  assert.ok(icsOf(visitorMail(email)).includes(`LOCATION:${ZOHO_LINK}`), 'visitor .ics LOCATION is the Zoho link');
  const mapping = JSON.parse(await fs.readFile(join(dataDir, SYNC_FILE_NAME), 'utf8'));
  assert.equal(Object.keys(mapping).length, 1);
});

test('createNow definite failure: booking uses MEETING_LINK, onBooked then creates exactly one event (plain), warning without personal data', async () => {
  const calendar = fakeCalendar({ createError: new ZohoCalendarError('zoho_http_error', { status: 500 }), failTimes: 1 });
  const { service, email, log, dataDir } = await setup({ calendar });
  const result = await service.book(input);
  await settle();

  assert.equal(result.ok, true);
  assert.equal(result.booking.meetLink, FALLBACK);
  assert.ok(JSON.stringify(visitorMail(email)).includes(FALLBACK));
  assert.equal(creates(calendar).length, 2, 'createNow failed, then onBooked created the event once');
  assert.deepEqual(creates(calendar)[1].opts, { meetingLinks: true }, 'retry is a normal create in meeting mode');
  const mapping = await readMappingWhen(dataDir, 1);
  assert.equal(Object.keys(mapping).length, 1, 'exactly one event recorded');
  const warnings = log.lines.filter((l) => l.level === 'warn' && /Zoho Meeting link unavailable/.test(l.msg));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].msg, /zoho_http_error/);
  assert.equal(log.lines.some((l) => /jane@example\.com|Jane/.test(JSON.stringify(l))), false);
});

test('a start-style Zoho link from the real client is rejected, so the booking uses MEETING_LINK', async () => {
  const fetchImpl = fakeZohoFetch({ uid: 'ev-1@zoho.com', etag: 111, conference_data: { meetingdata: { meeting_link: 'https://meet.zoho.com/start/abc-def-ghi' } } });
  const { service, email, log } = await setup({ calendar: createZohoCalendar({ ...CAL_OPTS(), fetchImpl }) });
  const result = await service.book(input);
  await settle();
  assert.equal(result.booking.meetLink, FALLBACK);
  assert.ok(JSON.stringify(visitorMail(email)).includes(FALLBACK));
  assert.equal(JSON.stringify(visitorMail(email)).includes('/start/'), false);
  assert.ok(log.lines.some((l) => l.level === 'warn' && /missing from the Zoho response/.test(l.msg)));
});

test('a Zoho link missing from the response falls back to MEETING_LINK with a warning', async () => {
  const { service, log } = await setup({ calendar: fakeCalendar({ meetLink: null }) });
  const result = await service.book(input);
  assert.equal(result.booking.meetLink, FALLBACK);
  assert.ok(log.lines.some((l) => l.level === 'warn' && /missing from the Zoho response/.test(l.msg)));
});

test('timeout: the booking goes out with MEETING_LINK; the late Zoho event is recorded but never created twice', async () => {
  const calendar = fakeCalendar({ createDelayMs: 150 });
  const { service, store, email, log, dataDir } = await setup({ calendar, timeoutMs: 20 });
  const result = await service.book(input);

  assert.equal(result.booking.meetLink, FALLBACK);
  assert.ok(JSON.stringify(visitorMail(email)).includes(FALLBACK));
  assert.equal(JSON.stringify(visitorMail(email)).includes(ZOHO_LINK), false);
  assert.equal(log.lines.filter((l) => l.level === 'warn' && /Zoho Meeting link unavailable \(Error timeout\)/.test(l.msg)).length, 1);

  // The late create resolves 150 ms after the call; wait for its mapping entry rather than a fixed sleep.
  const mapping = await readMappingWhen(dataDir, 1);
  assert.equal(creates(calendar).length, 1, 'no duplicate event after the timeout');
  const booking = await store.findByTokenHash(hashToken(tokenOf(result.booking.manageUrl)));
  assert.equal(booking.meetLink, FALLBACK, 'the late link is not applied after the emails went out');
  assert.equal(Object.keys(mapping).length, 1, 'the late event is in the mapping, so a reschedule updates it');
  assert.equal(log.lines.some((l) => /jane@example\.com|Jane/.test(JSON.stringify(l))), false);
});

test('timeout then late definite failure: the late failure frees the booking, one retry creates exactly one event', async () => {
  const calendar = fakeCalendar({ createDelayMs: 150, createError: new ZohoCalendarError('zoho_http_error', { status: 500 }), failTimes: 1 });
  const { service, email, dataDir, log } = await setup({ calendar, timeoutMs: 20 });
  const result = await service.book(input);
  assert.equal(result.booking.meetLink, FALLBACK);
  assert.ok(JSON.stringify(visitorMail(email)).includes(FALLBACK));

  const mapping = await readMappingWhen(dataDir, 1);
  assert.equal(creates(calendar).length, 2, 'the late failure was retried once, as a normal create');
  assert.equal(Object.keys(mapping).length, 1, 'exactly one event recorded');
  // The file is visible a moment before the save has finished, and the log line comes after that.
  const logged = () => log.lines.some((l) => l.level === 'info' && /created the event without a meeting on retry/.test(l.msg));
  for (let i = 0; i < 100 && !logged(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(logged());
});

test('reschedule keeps the same meeting: update with zmeeting, stored link unchanged; cancel deletes the event', async () => {
  const { service, store, calendar, email } = await setup();
  const booked = await service.book(input);
  await settle();
  const token = tokenOf(booked.booking.manageUrl);

  const moved = await service.reschedule({ token, startMs: Date.parse('2026-12-08T15:00:00Z') });
  await settle();
  const update = calendar.calls.find((c) => c.op === 'update');
  assert.ok(update, 'the existing event is updated, not re-created');
  assert.deepEqual(update.opts, { meetingLinks: true });
  assert.equal(creates(calendar).length, 1);
  assert.equal(moved.booking.meetLink, ZOHO_LINK);
  const stored = await store.findByTokenHash(hashToken(token));
  assert.equal(stored.meetLink, ZOHO_LINK);

  await service.cancel({ token, reason: 'busy' });
  await settle();
  assert.ok(calendar.calls.some((c) => c.op === 'delete'));
  const cancelMail = email.sent.filter((m) => m.to === VISITOR).at(-1);
  assert.match(cancelMail.subject, /cancelled/);
  assert.equal(JSON.stringify(cancelMail).includes(ZOHO_LINK), false, 'cancellation mail carries no meeting link');
});

test('reminders carry the stored Zoho link', async () => {
  const { service, store, email, log } = await setup();
  await service.book(input);
  await settle();
  const job = createReminderJob({
    config: makeConfig(),
    store,
    email,
    slack: createFakeSlack({ configured: false }),
    log,
    now: () => Date.parse('2026-12-07T12:00:00Z'),
  });
  await job.runOnce();
  const reminder = email.sent.filter((m) => m.to === VISITOR).at(-1);
  assert.ok(JSON.stringify(reminder).includes(ZOHO_LINK), 'reminder has the Zoho link');
});

test('a real client end to end: create, reschedule and cancel go through the fetch path with zmeeting, and the link reaches the email', async () => {
  const fetchImpl = fakeZohoFetch({ uid: 'ev-1@zoho.com', etag: 111, conference_data: { meetingdata: { meeting_link: ZOHO_LINK } } });
  const calendar = createZohoCalendar({ ...CAL_OPTS(), fetchImpl });
  const { service, email } = await setup({ calendar });
  const booked = await service.book(input);
  await settle();
  assert.ok(JSON.stringify(visitorMail(email)).includes(ZOHO_LINK));

  await service.reschedule({ token: tokenOf(booked.booking.manageUrl), startMs: Date.parse('2026-12-08T15:00:00Z') });
  await settle();
  const methods = fetchImpl.calls.map((c) => `${c.method} ${c.path}`);
  assert.equal(methods[0], `POST /api/v1/calendars/${CAL}/events`);
  assert.equal(fetchImpl.calls[0].body.conference, 'zmeeting');
  assert.equal(fetchImpl.calls[1].method, 'PUT');
  assert.equal(fetchImpl.calls[1].body.conference, 'zmeeting');
  assert.equal(methods.filter((m) => m.startsWith('POST')).length, 1, 'no duplicate create');
});

test('a meeting state left behind by a flow that exited is swept after an hour; a younger pending or done state is kept', async () => {
  let clock = Date.parse(NOW);
  const HOUR = 60 * 60_000;
  const dataDir = await fs.mkdtemp(join(tmpdir(), 'ttl-meet-sweep-'));
  const log = createCapturingLog();
  const calendar = fakeCalendar({ createDelayMs: 30 });
  const sync = createZohoCalendarSync({ calendar, dataDir, log, now: () => clock });
  const data = (id) => ({ id, startMs: Date.parse(BOOK_IN), endMs: Date.parse(BOOK_IN) + 1_200_000, name: 'Jane' });

  await sync.createNow('a', data('a')); // t0: done, and the flow never calls onBooked
  clock += 30 * 60_000;
  await sync.createNow('c', data('c')); // t0+30m: done, young
  const pendingP = sync.createNow('p', data('p')); // t0+30m: pending while its create is in flight
  clock += 31 * 60_000; // t0+61m

  await sync.createNow('d', data('d')); // sweep: 'a' is over an hour old and goes; 'c' and 'p' are kept
  sync.onBooked('p', data('p')); // pending and young: marked skipped, nothing created
  await pendingP;
  assert.equal(creates(calendar).length, 4, 'a, c, p, d: onBooked for p did not create');

  await sync.onBooked('c', data('c')); // still done (young): consumed, nothing created
  assert.equal(creates(calendar).length, 4, 'young done state kept by the sweep');

  await sync.onBooked('a', data('a')); // swept: no state, so the normal create runs
  assert.equal(creates(calendar).length, 5, 'expired state was dropped');
});

test('a mapping write that fails after a successful create is logged by code and never retried', async () => {
  // dataDir is a regular file, so the mapping cannot be written (a fake failure that works on every OS).
  const notADir = join(await fs.mkdtemp(join(tmpdir(), 'ttl-meet-map-')), 'data');
  await fs.writeFile(notADir, 'not a directory');
  const log = createCapturingLog();
  const calendar = fakeCalendar();
  const sync = createZohoCalendarSync({ calendar, dataDir: notADir, log, now: () => Date.parse(NOW) });
  const data = { id: 'b-map', startMs: Date.parse(BOOK_IN), endMs: Date.parse(BOOK_IN) + 1_200_000, name: 'Jane' };

  const { meetLink } = await sync.createNow('b-map', data);
  assert.equal(meetLink, ZOHO_LINK, 'the event exists, so its link is still returned');
  await sync.onBooked('b-map', data);
  assert.equal(creates(calendar).length, 1, 'no retry: onBooked does not create a second event');
  const errors = log.lines.filter((l) => l.level === 'error' && /mapping could not be saved/.test(l.msg));
  assert.equal(errors.length, 1);
  assert.equal(log.lines.some((l) => /jane@example\.com|Jane/.test(JSON.stringify(l))), false);
});

// --- bookings.mjs --------------------------------------------------------------------------------------------------

test('meeting links off: no meeting option is sent, and the MEETING_LINK fallback is used as before', async () => {
  const calendar = fakeCalendar();
  const { service, email } = await setup({ calendar, config: makeConfig({ ZOHO_MEETING_LINKS: 'false' }) });
  const result = await service.book(input);
  await settle();
  assert.equal(result.booking.meetLink, FALLBACK);
  assert.equal(creates(calendar)[0].opts, undefined);
  assert.ok(JSON.stringify(visitorMail(email)).includes(FALLBACK));
});

test('ZOHO_MEETING_LINKS on without a Zoho sync hook warns and uses MEETING_LINK', async () => {
  const dataDir = await fs.mkdtemp(join(tmpdir(), 'ttl-meet-nohook-'));
  const log = createCapturingLog();
  const store = await createFileStore({ dataDir, now: () => Date.parse(NOW) });
  const service = createBookingService({
    config: makeConfig(),
    store,
    email: createFakeEmail(),
    slack: createFakeSlack({ configured: false }),
    log,
    now: () => Date.parse(NOW),
    hooks: [],
  });
  assert.ok(log.lines.some((l) => l.level === 'warn' && /no Zoho Calendar sync is registered/.test(l.msg)));
  const result = await service.book(input);
  assert.equal(result.booking.meetLink, FALLBACK);
});
