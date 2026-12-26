import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleClient, GoogleApiError } from '../src/google.mjs';

/** Fake fetch that records calls and answers from a route table. No network. */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const href = String(url);
    calls.push({ url: href, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    const key = Object.keys(routes).find((k) => href.startsWith(k) || href.includes(k));
    if (!key) throw new Error(`unexpected fetch to ${href}`);
    const route = typeof routes[key] === 'function' ? await routes[key](calls.at(-1)) : routes[key];
    const { status = 200, json = {} } = route;
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fn, calls };
}

const client = (fetchImpl, now = () => 1_000_000) =>
  createGoogleClient({ clientId: 'cid', clientSecret: 'csecret', refreshToken: 'rtoken-secret', fetchImpl, now });

test('access token is fetched once and reused until near expiry', async () => {
  let tokenCalls = 0;
  let clock = 1_000_000;
  const { fn, calls } = fakeFetch({
    'https://oauth2.googleapis.com/token': () => {
      tokenCalls += 1;
      return { json: { access_token: `at${tokenCalls}`, expires_in: 3600 } };
    },
    'https://www.googleapis.com/calendar/v3/freeBusy': { json: { calendars: {} } },
  });
  const g = client(fn, () => clock);
  await g.freeBusy(['primary'], 0, 1000);
  await g.freeBusy(['primary'], 0, 1000);
  assert.equal(tokenCalls, 1);
  assert.equal(calls[1].headers.authorization, 'Bearer at1');

  // 61 minutes later the cached token is past its refresh margin, so it refreshes.
  clock += 61 * 60_000;
  await g.freeBusy(['primary'], 0, 1000);
  assert.equal(tokenCalls, 2);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer at2');
});

test('concurrent calls share one token refresh', async () => {
  let tokenCalls = 0;
  const { fn } = fakeFetch({
    'https://oauth2.googleapis.com/token': async () => {
      tokenCalls += 1;
      await new Promise((r) => setTimeout(r, 5));
      return { json: { access_token: 'at', expires_in: 3600 } };
    },
    'https://www.googleapis.com/calendar/v3/freeBusy': { json: { calendars: {} } },
  });
  const g = client(fn);
  await Promise.all([g.freeBusy(['a'], 0, 1), g.freeBusy(['b'], 0, 1), g.freeBusy(['c'], 0, 1)]);
  assert.equal(tokenCalls, 1);
});

test('freeBusy parses busy intervals across calendars', async () => {
  const { fn, calls } = fakeFetch({
    'https://oauth2.googleapis.com/token': { json: { access_token: 'at', expires_in: 3600 } },
    'https://www.googleapis.com/calendar/v3/freeBusy': {
      json: {
        calendars: {
          work: { busy: [{ start: '2026-12-07T10:00:00Z', end: '2026-12-07T11:00:00Z' }] },
          home: { busy: [{ start: '2026-12-07T15:00:00Z', end: '2026-12-07T15:30:00Z' }, { start: 'bad', end: 'worse' }] },
        },
      },
    },
  });
  const busy = await client(fn).freeBusy(['work', 'home'], Date.parse('2026-12-07T00:00:00Z'), Date.parse('2026-12-08T00:00:00Z'));
  assert.equal(busy.length, 2);
  assert.equal(busy[0].start, Date.parse('2026-12-07T10:00:00Z'));
  const body = JSON.parse(calls.at(-1).body);
  assert.deepEqual(body.items, [{ id: 'work' }, { id: 'home' }]);
});

test('freeBusy calendar errors become GoogleApiError with a generic visitor message', async () => {
  const { fn } = fakeFetch({
    'https://oauth2.googleapis.com/token': { json: { access_token: 'at', expires_in: 3600 } },
    'https://www.googleapis.com/calendar/v3/freeBusy': { json: { calendars: { x: { errors: [{ reason: 'notFound' }] } } } },
  });
  await assert.rejects(client(fn).freeBusy(['x'], 0, 1), (err) => {
    assert.ok(err instanceof GoogleApiError);
    assert.equal(err.status, 502);
    assert.equal(err.code, 'google_error');
    assert.doesNotMatch(err.message, /rtoken|csecret|access_token|notFound/);
    return true;
  });
});

test('failed token refresh does not leak the refresh token or client secret', async () => {
  const { fn } = fakeFetch({
    'https://oauth2.googleapis.com/token': { status: 400, json: { error: 'invalid_grant', error_description: 'rtoken-secret expired' } },
  });
  await assert.rejects(client(fn).getEvent('primary', 'e1'), (err) => {
    assert.ok(err instanceof GoogleApiError);
    assert.doesNotMatch(err.detail, /rtoken-secret|csecret/);
    assert.match(err.detail, /invalid_grant/);
    return true;
  });
});

test('listEvents follows pagination and sends the private property filter', async () => {
  let page = 0;
  const { fn, calls } = fakeFetch({
    'https://oauth2.googleapis.com/token': { json: { access_token: 'at', expires_in: 3600 } },
    'https://www.googleapis.com/calendar/v3/calendars/primary/events': () => {
      page += 1;
      return page === 1 ? { json: { items: [{ id: 'a' }], nextPageToken: 'p2' } } : { json: { items: [{ id: 'b' }] } };
    },
  });
  const items = await client(fn).listEvents({ calendarId: 'primary', privateExtendedProperty: ['ttlTokenHash=abc'] });
  assert.deepEqual(items.map((i) => i.id), ['a', 'b']);
  const first = new URL(calls[1].url);
  assert.equal(first.searchParams.get('privateExtendedProperty'), 'ttlTokenHash=abc');
  assert.equal(new URL(calls[2].url).searchParams.get('pageToken'), 'p2');
});

test('insertEvent requests conference data and updates to all attendees', async () => {
  const { fn, calls } = fakeFetch({
    'https://oauth2.googleapis.com/token': { json: { access_token: 'at', expires_in: 3600 } },
    'https://www.googleapis.com/calendar/v3/calendars/primary/events': { json: { id: 'new' } },
  });
  const out = await client(fn).insertEvent('primary', { summary: 's' }, { sendUpdates: 'all' });
  assert.equal(out.id, 'new');
  const url = new URL(calls[1].url);
  assert.equal(url.searchParams.get('conferenceDataVersion'), '1');
  assert.equal(url.searchParams.get('sendUpdates'), 'all');
  assert.equal(calls[1].method, 'POST');
});
