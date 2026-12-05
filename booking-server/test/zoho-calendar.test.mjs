import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEventBody,
  createZohoCalendar,
  formatAttribution,
  parseZohoUtc,
  toZohoUtc,
  withZohoBusy,
  ZohoCalendarError,
} from '../src/zoho-calendar.mjs';

const CAL = 'cal-uid-123';
const START = Date.parse('2026-12-07T14:00:00Z');
const END = START + 20 * 60_000;

const booking = {
  id: 'b-1',
  startMs: START,
  endMs: END,
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  company: 'Analytical Co',
  website: 'https://example.com',
  need: 'Help with a TTL program',
  meetLink: 'https://meet.example.com/abc',
  source: { from: 'blog', ref: 'partner-7', utm: { source: 'linkedin', campaign: 'winter' } },
};

function fakeAuth() {
  let n = 0;
  return {
    invalidations: 0,
    async getAccessToken() {
      n += 1;
      return `tok${n}`;
    },
    invalidate() {
      this.invalidations += 1;
    },
  };
}

/** Responses are consumed in order. Each: { status, body }. */
function fakeFetch(responses) {
  const calls = [];
  const queue = [...responses];
  const fn = async (url, init) => {
    calls.push({ url: new URL(String(url)), method: init.method, headers: init.headers });
    const next = queue.shift() ?? { status: 500, body: {} };
    return new Response(next.body === undefined ? '' : JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  fn.calls = calls;
  return fn;
}

const eventOk = { events: [{ uid: 'ev-1', etag: '1669788841981', estatus: 'added' }] };

test('date format is yyyyMMdd T HHmmss Z in UTC', () => {
  assert.equal(toZohoUtc(START), '20261207T140000Z');
  assert.equal(parseZohoUtc('20261207T140000Z'), START);
  assert.ok(Number.isNaN(parseZohoUtc('2026-12-07T14:00:00Z')));
});

test('event body: title, UTC start/end, description, no attendees, busy, no Zoho Meeting', () => {
  const body = buildEventBody(booking);
  assert.equal(body.title, 'Discovery call: Ada Lovelace (Analytical Co)');
  assert.deepEqual(body.dateandtime, { start: '20261207T140000Z', end: '20261207T142000Z' });
  assert.match(body.description, /Email: ada@example\.com/);
  assert.match(body.description, /Company: Analytical Co/);
  assert.match(body.description, /Meeting link: https:\/\/meet\.example\.com\/abc/);
  assert.match(body.description, /Source: from=blog ref=partner-7 utm_source=linkedin utm_campaign=winter/);
  assert.equal(body.url, 'https://meet.example.com/abc');
  assert.equal(body.conference, 'none');
  assert.equal(body.transparency, 0);
  assert.deepEqual(body.reminders, [{ action: 'popup', minutes: 15 }]);
  assert.equal('attendees' in body, false, 'the visitor must not be an attendee');
  assert.equal('group_attendees' in body, false);
});

test('event title without company, and cancelled title prefix', () => {
  const body = buildEventBody({ ...booking, company: '' });
  assert.equal(body.title, 'Discovery call: Ada Lovelace');
  assert.equal(buildEventBody(booking, { cancelled: true }).title, 'CANCELLED: Discovery call: Ada Lovelace (Analytical Co)');
});

test('visitor text cannot add lines to the title', () => {
  const body = buildEventBody({ ...booking, name: 'Eve\nAttendee: x@y.z' });
  assert.equal(body.title.includes('\n'), false);
});

test('attribution line only shows present fields', () => {
  assert.equal(formatAttribution(null), '');
  assert.equal(formatAttribution({ utm: {} }), '');
  assert.equal(formatAttribution({ ref: 'p1' }), 'ref=p1');
});

test('createEvent posts eventdata as a query parameter with the token header', async () => {
  const fetchImpl = fakeFetch([{ body: eventOk }]);
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  const result = await cal.createEvent(booking);
  assert.deepEqual(result, { uid: 'ev-1', etag: '1669788841981' });

  const [call] = fetchImpl.calls;
  assert.equal(call.method, 'POST');
  assert.equal(call.url.origin, 'https://calendar.zoho.com');
  assert.equal(call.url.pathname, `/api/v1/calendars/${CAL}/events`);
  assert.equal(call.headers.authorization, 'Zoho-oauthtoken tok1');
  const eventdata = JSON.parse(call.url.searchParams.get('eventdata'));
  assert.equal(eventdata.title, 'Discovery call: Ada Lovelace (Analytical Co)');
  assert.equal(eventdata.dateandtime.start, '20261207T140000Z');
  assert.equal('attendees' in eventdata, false);
});

test('default calendar is the isdefault one, looked up once and cached', async () => {
  const fetchImpl = fakeFetch([
    { body: { calendars: [{ uid: 'other', name: 'Work', isdefault: false }, { uid: 'def', name: 'Mine', isdefault: true }] } },
    { body: eventOk },
    { body: eventOk },
  ]);
  const cal = createZohoCalendar({ auth: fakeAuth(), fetchImpl });
  assert.equal(await cal.resolveCalendarUid(), 'def');
  await cal.createEvent(booking);
  await cal.createEvent(booking);
  const paths = fetchImpl.calls.map((c) => c.url.pathname);
  assert.deepEqual(paths, ['/api/v1/calendars', '/api/v1/calendars/def/events', '/api/v1/calendars/def/events']);
});

test('401 invalidates the token and retries once', async () => {
  const auth = fakeAuth();
  const fetchImpl = fakeFetch([{ status: 401, body: { code: 'INVALID_OAUTHTOKEN' } }, { body: eventOk }]);
  const cal = createZohoCalendar({ auth, calendarUid: CAL, fetchImpl });
  const result = await cal.createEvent(booking);
  assert.equal(result.uid, 'ev-1');
  assert.equal(auth.invalidations, 1);
  assert.equal(fetchImpl.calls.length, 2);
  assert.equal(fetchImpl.calls[1].headers.authorization, 'Zoho-oauthtoken tok2');
});

test('a second 401 gives zoho_unauthorized, not an endless retry', async () => {
  const auth = fakeAuth();
  const fetchImpl = fakeFetch([{ status: 401, body: {} }, { status: 401, body: {} }]);
  const cal = createZohoCalendar({ auth, calendarUid: CAL, fetchImpl });
  await assert.rejects(cal.createEvent(booking), (err) => err instanceof ZohoCalendarError && err.code === 'zoho_unauthorized' && err.status === 401);
  assert.equal(fetchImpl.calls.length, 2);
});

test('OAUTH_SCOPE_MISMATCH gives zoho_scope_missing with the scope, and does not retry', async () => {
  const auth = fakeAuth();
  const fetchImpl = fakeFetch([{ status: 401, body: { code: 'OAUTH_SCOPE_MISMATCH' } }]);
  const cal = createZohoCalendar({ auth, calendarUid: CAL, fetchImpl });
  await assert.rejects(cal.createEvent(booking), (err) => {
    assert.equal(err.code, 'zoho_scope_missing');
    assert.equal(err.scope, 'ZohoCalendar.event.CREATE');
    return true;
  });
  assert.equal(fetchImpl.calls.length, 1);
  assert.equal(auth.invalidations, 0);
});

test('update and delete name their own scopes', async () => {
  const fetchImpl = fakeFetch([{ status: 401, body: { error: 'OAUTH_SCOPE_MISMATCH' } }, { status: 401, body: { error: 'OAUTH_SCOPE_MISMATCH' } }]);
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  await assert.rejects(cal.updateEvent('ev-1', '1', booking), (err) => err.scope === 'ZohoCalendar.event.UPDATE');
  await assert.rejects(cal.deleteEvent('ev-1', '1'), (err) => err.scope === 'ZohoCalendar.event.DELETE');
});

test('error messages never include response bodies, personal data or tokens', async () => {
  const fetchImpl = fakeFetch([{ status: 400, body: { message: 'bad ada@example.com tok1' , code: 'SOME_CODE' } }]);
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  await assert.rejects(cal.createEvent(booking), (err) => {
    assert.equal(err.code, 'zoho_http_error');
    assert.equal(err.status, 400);
    assert.equal(err.zohoCode, 'SOME_CODE');
    assert.doesNotMatch(err.message, /ada@|tok1|bad/);
    return true;
  });
});

test('create without a uid in the response is zoho_bad_response', async () => {
  const fetchImpl = fakeFetch([{ body: { events: [{}] } }]);
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  await assert.rejects(cal.createEvent(booking), (err) => err.code === 'zoho_bad_response');
});

test('update sends etag in the header and in eventdata, and returns the new etag', async () => {
  const fetchImpl = fakeFetch([{ body: { events: [{ uid: 'ev-1', etag: '222' }] } }]);
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  const result = await cal.updateEvent('ev-1', '111', booking);
  assert.deepEqual(result, { uid: 'ev-1', etag: '222' });
  const [call] = fetchImpl.calls;
  assert.equal(call.method, 'PUT');
  assert.equal(call.url.pathname, `/api/v1/calendars/${CAL}/events/ev-1`);
  assert.equal(call.headers.etag, '111');
  const eventdata = JSON.parse(call.url.searchParams.get('eventdata'));
  assert.equal(eventdata.etag, '111');
  assert.ok(eventdata.dateandtime.start && eventdata.dateandtime.end);
});

test('delete sends DELETE with the etag header', async () => {
  const fetchImpl = fakeFetch([{ body: { uid: 'ev-1', estatus: 'deleted' } }]);
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  await cal.deleteEvent('ev-1', '111');
  assert.equal(fetchImpl.calls[0].method, 'DELETE');
  assert.equal(fetchImpl.calls[0].headers.etag, '111');
});

test('listBusy calls calendars/freebusy with uemail, compact sdate/edate, eventbased; parses busy intervals', async () => {
  const fetchImpl = fakeFetch([
    {
      body: {
        freebusy: [
          { startTime: '20261207T150000Z', endTime: '20261207T153000Z', fbtype: 'busy' },
          { startTime: '20261207T160000Z', endTime: '20261207T161000Z' },
          { startTime: 'garbage', endTime: '20261207T161000Z', fbtype: 'busy' },
          { startTime: '20261207T170000Z', endTime: '20261207T170000Z', fbtype: 'busy' },
          { startTime: '20261207T180000Z', endTime: '20261207T183000Z', fbtype: 'free' },
        ],
      },
    },
  ]);
  const cal = createZohoCalendar({ auth: fakeAuth(), fetchImpl, ownerEmail: 'owner@example.com' });
  const from = Date.parse('2026-12-07T00:00:00Z');
  const to = Date.parse('2026-12-08T00:00:00Z');
  const busy = await cal.listBusy(from, to);
  assert.deepEqual(busy, [
    { start: Date.parse('2026-12-07T15:00:00Z'), end: Date.parse('2026-12-07T15:30:00Z') },
    { start: Date.parse('2026-12-07T16:00:00Z'), end: Date.parse('2026-12-07T16:10:00Z') },
  ]);
  const url = fetchImpl.calls[0].url;
  assert.equal(url.pathname, '/api/v1/calendars/freebusy');
  assert.equal(url.searchParams.get('uemail'), 'owner@example.com');
  assert.equal(url.searchParams.get('ftype'), 'eventbased');
  // padded by one day each side: 2026-12-06T00:00:00 .. 2026-12-09T00:00:00
  assert.equal(url.searchParams.get('sdate'), '20261206T000000');
  assert.equal(url.searchParams.get('edate'), '20261209T000000');
  assert.equal(fetchImpl.calls[0].headers.authorization, 'Zoho-oauthtoken tok1');
});

test('listBusy without an owner email is a zoho_config error', async () => {
  const cal = createZohoCalendar({ auth: fakeAuth(), fetchImpl: fakeFetch([]), calendarUid: CAL });
  await assert.rejects(cal.listBusy(0, 1), (err) => err.code === 'zoho_config');
});

test('network failure gives zoho_network without the underlying message', async () => {
  const fetchImpl = async () => {
    throw new Error('connect ECONNREFUSED https://calendar.zoho.com/?secret');
  };
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  await assert.rejects(cal.createEvent(booking), (err) => err.code === 'zoho_network' && !/secret|ECONNREFUSED/.test(err.message));
});

test('withZohoBusy merges Zoho busy with file busy, caches 60 s, and falls back with one warning', async () => {
  let clock = 0;
  const warnings = [];
  const log = { warn: (m) => warnings.push(m) };
  const fileStore = {
    kind: 'file',
    file: 'x',
    async listBusy() {
      return [{ start: 1, end: 2 }];
    },
    async create() {
      return 'delegated';
    },
  };
  let zohoCalls = 0;
  let zohoFails = false;
  const calendar = {
    async listBusy() {
      zohoCalls += 1;
      if (zohoFails) throw new ZohoCalendarError('zoho_http_error', { status: 503 });
      return [{ start: 10, end: 20 }];
    },
  };
  const wrapped = withZohoBusy(fileStore, { calendar, log, now: () => clock });

  assert.deepEqual(await wrapped.listBusy(0, 100), [{ start: 1, end: 2 }, { start: 10, end: 20 }]);
  await wrapped.listBusy(0, 100);
  assert.equal(zohoCalls, 1, 'second call within 60 s uses the cache');
  assert.equal(await wrapped.create({}), 'delegated', 'other store methods are delegated');
  assert.equal(wrapped.kind, 'file');

  clock = 61_000;
  zohoFails = true;
  assert.deepEqual(await wrapped.listBusy(0, 200), [{ start: 1, end: 2 }]);
  clock = 62_000;
  assert.deepEqual(await wrapped.listBusy(0, 300), [{ start: 1, end: 2 }]);
  assert.equal(warnings.length, 1, 'warned once within 10 minutes');
  assert.match(warnings[0], /zoho_http_error/);
  clock = 61_000 + 600_001;
  await wrapped.listBusy(0, 400);
  assert.equal(warnings.length, 2, 'warns again after 10 minutes');
});

test('description: Booking ID and Source come first, the need text last, and the text is capped at 1200 characters', () => {
  const body = buildEventBody({ ...booking, need: 'x'.repeat(5000) });
  assert.ok(body.description.length <= 1200);
  assert.ok(
    body.description.startsWith(
      'Booking ID: b-1\nSource: from=blog ref=partner-7 utm_source=linkedin utm_campaign=winter\nEmail: ada@example.com\n',
    ),
    body.description.slice(0, 200),
  );
  assert.match(body.description, /What they need help with:\nx+$/);
});

test('description: a very long attribution is cut, so Booking ID and the need text still fit', () => {
  const source = { from: 'f'.repeat(500), ref: 'r'.repeat(500) };
  const body = buildEventBody({ ...booking, source, need: 'Short need' });
  assert.ok(body.description.startsWith('Booking ID: b-1\nSource: from=f'));
  assert.ok(body.description.length <= 1200);
  assert.ok(body.description.includes('Short need'));
});

test('getEvent: GET /events/{uid} with the event READ scope, returns uid and etag as a string', async () => {
  const fetchImpl = fakeFetch([{ body: { events: [{ uid: 'ev-1', etag: 1669788841981 }] } }]);
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  assert.deepEqual(await cal.getEvent('ev-1'), { uid: 'ev-1', etag: '1669788841981' });
  const [call] = fetchImpl.calls;
  assert.equal(call.method, 'GET');
  assert.equal(call.url.pathname, `/api/v1/calendars/${CAL}/events/ev-1`);
  assert.equal(call.headers.etag, undefined, 'a read sends no etag header');
});

test('getEvent: a missing scope is zoho_scope_missing and names ZohoCalendar.event.READ', async () => {
  const fetchImpl = fakeFetch([{ status: 400, body: { code: 'OAUTH_SCOPE_MISMATCH' } }]);
  const cal = createZohoCalendar({ auth: fakeAuth(), calendarUid: CAL, fetchImpl });
  await assert.rejects(cal.getEvent('ev-1'), (err) => {
    assert.equal(err.code, 'zoho_scope_missing');
    assert.equal(err.scope, 'ZohoCalendar.event.READ');
    return true;
  });
});

test('withZohoBusy: with excludeId, the booking own stored interval is not busy; other Zoho busy stays', async () => {
  const fileStore = {
    kind: 'file',
    async listBusy() {
      return [];
    },
    async findById(id) {
      return id === 'b-1' ? { id, startMs: 1000, endMs: 2000 } : null;
    },
  };
  const calendar = {
    async listBusy() {
      return [{ start: 1000, end: 2000 }, { start: 1500, end: 1800 }, { start: 3000, end: 4000 }];
    },
  };
  const wrapped = withZohoBusy(fileStore, { calendar, log: { warn() {} }, now: () => 0 });
  assert.deepEqual(await wrapped.listBusy(0, 5000, { excludeId: 'b-1' }), [{ start: 3000, end: 4000 }]);
  assert.deepEqual(
    await wrapped.listBusy(0, 5000),
    [{ start: 1000, end: 2000 }, { start: 1500, end: 1800 }, { start: 3000, end: 4000 }],
    'without excludeId nothing is removed',
  );
  assert.deepEqual(
    await wrapped.listBusy(0, 5000, { excludeId: 'unknown' }),
    [{ start: 1000, end: 2000 }, { start: 1500, end: 1800 }, { start: 3000, end: 4000 }],
    'an unknown booking excludes nothing',
  );
});

test('withZohoBusy: invalidate() makes the next query ask Zoho again', async () => {
  const fileStore = { kind: 'file', async listBusy() { return []; } };
  let zohoCalls = 0;
  const calendar = {
    async listBusy() {
      zohoCalls += 1;
      return [{ start: 10, end: 20 }];
    },
  };
  const wrapped = withZohoBusy(fileStore, { calendar, log: { warn() {} }, now: () => 0 });
  await wrapped.listBusy(0, 100);
  await wrapped.listBusy(0, 100);
  assert.equal(zohoCalls, 1, 'cached');
  wrapped.invalidate();
  await wrapped.listBusy(0, 100);
  assert.equal(zohoCalls, 2);
});

test('withZohoBusy: a Zoho fetch that is in flight during invalidate() is not cached', async () => {
  const fileStore = { kind: 'file', async listBusy() { return []; } };
  let calls = 0;
  let release;
  const calendar = {
    listBusy() {
      calls += 1;
      if (calls === 1) {
        return new Promise((resolve) => {
          release = () => resolve([{ start: 10, end: 20 }]);
        });
      }
      return Promise.resolve([{ start: 30, end: 40 }]);
    },
  };
  const wrapped = withZohoBusy(fileStore, { calendar, log: { warn() {} }, now: () => 0 });
  const first = wrapped.listBusy(0, 100);
  await new Promise((resolve) => setImmediate(resolve));
  wrapped.invalidate();
  release();
  assert.deepEqual(await first, [{ start: 10, end: 20 }]);
  assert.deepEqual(await wrapped.listBusy(0, 100), [{ start: 30, end: 40 }], 'the next query asks Zoho again');
  assert.equal(calls, 2);
});

test('eventPath keeps "@" in Zoho uids (Zoho 404s on %40, verified live) and encodes other characters', async () => {
  const { eventPath } = await import('../src/zoho-calendar.mjs');
  assert.equal(eventPath('0123abcd@zoho.com'), '0123abcd@zoho.com');
  assert.equal(eventPath('a/b?c#d@zoho.com'), 'a%2Fb%3Fc%23d@zoho.com');
});

test('listBusy splits a long range into chunks under Zoho\'s ~30-day limit and merges the results', async () => {
  const day = 86_400_000;
  const from = Date.parse('2026-12-05T00:00:00Z');
  const to = from + 45 * day; // a month view plus padding: Zoho answers HTTP 400 above ~30 days
  const fetchImpl = fakeFetch([
    { body: { freebusy: [{ startTime: '20261210T150000Z', endTime: '20261210T153000Z', fbtype: 'busy' }] } },
    { body: { freebusy: [{ startTime: '20261230T150000Z', endTime: '20261230T153000Z', fbtype: 'busy' }] } },
    { body: { freebusy: [{ startTime: '20270115T150000Z', endTime: '20270115T153000Z', fbtype: 'busy' }] } },
  ]);
  const cal = createZohoCalendar({ auth: fakeAuth(), fetchImpl, ownerEmail: 'owner@example.com' });
  const busy = await cal.listBusy(from, to);
  assert.equal(fetchImpl.calls.length, 3);
  assert.equal(busy.length, 3);
  for (const c of fetchImpl.calls) {
    const s = c.url.searchParams.get('sdate');
    const e = c.url.searchParams.get('edate');
    const span = Date.parse(e.replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, '$1-$2-$3T$4:$5:$6Z'))
      - Date.parse(s.replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, '$1-$2-$3T$4:$5:$6Z'));
    assert.ok(span < 28 * day, `window of ${span / day} days is too long`);
  }
});
