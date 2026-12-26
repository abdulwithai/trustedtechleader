import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBookingService, hashToken } from '../src/bookings.mjs';
import { createGoogleStore } from '../src/store-google.mjs';
import { parseConfig } from '../src/config.mjs';
import { createFakeEmail, createFakeGoogle, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

const MIN = 60_000;
const OWNER = 'owner@example.com';

function makeConfig(extra = {}) {
  return parseConfig({
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_REFRESH_TOKEN: 'refresh',
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: OWNER,
    PUBLIC_SITE_URL: 'https://trustedtechleader.com',
    BOOKING_CALENDAR_ID: OWNER,
    BUSY_CALENDAR_IDS: OWNER,
    ...extra,
  });
}

/** Builds a service with an injectable clock. Monday 2026-12-07 is bookable from Dec 1 onwards. */
function setup({ emailOpts, slackOpts, busy, config = makeConfig() } = {}) {
  let clock = Date.parse('2026-12-01T00:00:00Z');
  const google = createFakeGoogle({ calendarId: OWNER, busy });
  const email = createFakeEmail(emailOpts);
  const slack = createFakeSlack(slackOpts);
  const captured = createCapturingLog();
  const store = createGoogleStore({ google, config, log: captured, sleep: async () => {} });
  const service = createBookingService({
    config,
    store,
    email,
    slack,
    log: captured,
    now: () => clock,
  });
  return {
    service,
    store,
    google,
    email,
    slack,
    log: captured,
    setNow(iso) {
      clock = Date.parse(iso);
    },
  };
}

const input = (startIso, email = 'jane@example.com') => ({
  startMs: Date.parse(startIso),
  name: 'Jane',
  email,
  company: 'Acme',
  website: 'https://acme.example',
  need: 'Help with costs',
  timezone: 'Europe/Berlin',
});

const tokenFrom = (manageUrl) => new URL(manageUrl.replace('/#token=', '/?token=')).searchParams.get('token');

async function assertApiError(promise, status, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.status, status, `expected status ${status}, got ${err.status} (${err.message})`);
    assert.equal(err.code, code);
    return true;
  });
}

test('fetchBusy classifies all-day, transparent, declined, cancelled and excluded events', async () => {
  const { service, google, store } = setup();
  google.events.set('allday', {
    id: 'allday', status: 'confirmed', start: { date: '2026-12-07' }, end: { date: '2026-12-08' },
  });
  google.events.set('transparent', {
    id: 'transparent', status: 'confirmed', transparency: 'transparent',
    start: { dateTime: '2026-12-07T10:00:00Z' }, end: { dateTime: '2026-12-07T10:30:00Z' },
  });
  google.events.set('declined', {
    id: 'declined', status: 'confirmed',
    attendees: [{ self: true, responseStatus: 'declined' }],
    start: { dateTime: '2026-12-07T11:00:00Z' }, end: { dateTime: '2026-12-07T11:30:00Z' },
  });
  google.events.set('cancelled', {
    id: 'cancelled', status: 'cancelled',
    start: { dateTime: '2026-12-07T12:00:00Z' }, end: { dateTime: '2026-12-07T12:30:00Z' },
  });
  google.events.set('normal', {
    id: 'normal', status: 'confirmed',
    start: { dateTime: '2026-12-07T14:00:00Z' }, end: { dateTime: '2026-12-07T14:30:00Z' },
  });
  google.events.set('mine', {
    id: 'mine', status: 'confirmed',
    start: { dateTime: '2026-12-07T15:00:00Z' }, end: { dateTime: '2026-12-07T15:30:00Z' },
  });
  const from = Date.parse('2026-12-07T00:00:00Z');
  const to = Date.parse('2026-12-08T00:00:00Z');

  const busy = await store.listBusy(from, to);
  const starts = busy.map((b) => b.start).sort((a, b) => a - b);
  assert.deepEqual(starts, [
    Date.parse('2026-12-07T00:00:00Z'), // all-day: whole day in owner tz (UTC here)
    Date.parse('2026-12-07T14:00:00Z'),
    Date.parse('2026-12-07T15:00:00Z'),
  ]);
  const allDay = busy.find((b) => b.start === Date.parse('2026-12-07T00:00:00Z'));
  assert.equal(allDay.end, Date.parse('2026-12-08T00:00:00Z'));

  const excluded = await store.listBusy(from, to, { excludeId: 'mine' });
  assert.ok(!excluded.some((b) => b.start === Date.parse('2026-12-07T15:00:00Z')));
  assert.ok(excluded.some((b) => b.start === Date.parse('2026-12-07T14:00:00Z')));
});

test('book success: response shape, Meet link, attendees, conference request and stored properties', async () => {
  const { service, google, email, slack } = setup();
  const result = await service.book(input('2026-12-07T10:00:00Z', 'Jane@Example.com'));

  assert.equal(result.ok, true);
  assert.equal(result.booking.start, '2026-12-07T10:00:00.000Z');
  assert.equal(result.booking.end, '2026-12-07T10:20:00.000Z');
  assert.equal(result.booking.meetLink, 'https://meet.google.com/fake-1');
  assert.match(result.booking.manageUrl, /^https:\/\/trustedtechleader\.com\/book\/manage\/#token=[A-Za-z0-9_-]{43}$/);

  const insert = google.calls.find((c) => c.op === 'insertEvent').body;
  assert.equal(insert.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  assert.ok(insert.conferenceData.createRequest.requestId);
  assert.deepEqual(insert.attendees, [{ email: 'Jane@Example.com', displayName: 'Jane' }]);
  assert.equal(insert.summary, 'Discovery call: Jane (Acme)');
  const priv = insert.extendedProperties.private;
  assert.equal(priv.ttlBooking, '1');
  assert.equal(priv.ttlEmail, 'jane@example.com');
  assert.equal(priv.ttlTimezone, 'Europe/Berlin');
  assert.equal(priv.ttlTokenHash, hashToken(tokenFrom(result.booking.manageUrl)));
  assert.match(priv.ttlTokenHash, /^[0-9a-f]{64}$/);
  assert.equal(priv.ttlReminder24, '0');
  assert.equal(priv.ttlReminder1, '0');

  assert.equal(email.sent.length, 2); // visitor confirmation + owner notice
  assert.equal(slack.sent.length, 1);
});

test('book: a slot that became busy returns 409 slot_taken', async () => {
  const { service, google } = setup();
  await google.insertEvent(OWNER, {
    summary: 'Other', start: { dateTime: '2026-12-07T10:00:00Z' }, end: { dateTime: '2026-12-07T10:20:00Z' },
    extendedProperties: { private: {} },
  });
  await assertApiError(service.book(input('2026-12-07T10:00:00Z')), 409, 'slot_taken');
  await assertApiError(service.book(input('2026-12-07T10:10:00Z')), 409, 'slot_taken');
});

test('book: a well-formed start outside the bookable window is 409 slot_taken, not 400', async () => {
  const { service } = setup();
  await assertApiError(service.book(input('2026-11-01T10:00:00Z')), 409, 'slot_taken'); // in the past
  await assertApiError(service.book(input('2027-06-07T10:00:00Z')), 409, 'slot_taken'); // beyond max days
});

test('booking_limit: at most two upcoming bookings per visitor email, case-insensitive', async () => {
  const { service } = setup();
  await service.book(input('2026-12-07T10:00:00Z', 'Repeat@Example.com'));
  await service.book(input('2026-12-07T11:00:00Z', 'repeat@example.com'));
  await assertApiError(service.book(input('2026-12-07T12:00:00Z', 'REPEAT@example.com')), 409, 'booking_limit');
  // Another visitor is unaffected.
  const other = await service.book(input('2026-12-07T12:00:00Z', 'other@example.com'));
  assert.equal(other.ok, true);
});

test('reschedule: the booking\'s own event is excluded, so moving onto its own time succeeds', async () => {
  const { service, google } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  const result = await service.reschedule({ token, startMs: Date.parse('2026-12-07T10:00:00Z') });
  assert.equal(result.booking.start, '2026-12-07T10:00:00.000Z');

  const patch = google.calls.filter((c) => c.op === 'patchEvent').at(-1);
  assert.equal(patch.opts.sendUpdates, 'all');
  assert.deepEqual(Object.keys(patch.patch.extendedProperties.private).sort(), [
    'ttlOwnerEmail1', 'ttlReminder1', 'ttlReminder24', 'ttlSlack1',
  ]);
});

test('reschedule: moving onto another booking is 409 slot_taken', async () => {
  const { service } = setup();
  const first = await service.book(input('2026-12-07T10:00:00Z'));
  await service.book(input('2026-12-07T13:00:00Z', 'b@example.com'));
  await assertApiError(
    service.reschedule({ token: tokenFrom(first.booking.manageUrl), startMs: Date.parse('2026-12-07T13:00:00Z') }),
    409,
    'slot_taken',
  );
});

test('cancel after the start is 410 too_late', async () => {
  const { service, setNow } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  setNow('2026-12-07T10:05:00Z');
  await assertApiError(service.cancel({ token: tokenFrom(booking.manageUrl), reason: '' }), 410, 'too_late');
});

test('cancel patches status to cancelled (sendUpdates=all), notifies, and manage then reports cancelled', async () => {
  const { service, google, email } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  const sentBefore = email.sent.length;

  assert.deepEqual(await service.cancel({ token, reason: 'Schedule clash' }), { ok: true });

  const patch = google.calls.filter((c) => c.op === 'patchEvent').at(-1);
  assert.deepEqual(patch.patch, { status: 'cancelled' });
  assert.equal(patch.opts.sendUpdates, 'all');
  assert.ok(!google.calls.some((c) => c.op === 'deleteEvent'));
  assert.equal(email.sent.length, sentBefore + 2); // visitor + owner
  assert.match(email.sent.at(-1).subject, /cancelled/i);

  const manage = await service.manage(token);
  assert.equal(manage.booking.status, 'cancelled');
});

test('cancelling or rescheduling an already cancelled booking is 409 already_cancelled', async () => {
  const { service } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  await service.cancel({ token, reason: '' });
  await assertApiError(service.cancel({ token, reason: '' }), 409, 'already_cancelled');
  await assertApiError(service.reschedule({ token, startMs: Date.parse('2026-12-07T13:00:00Z') }), 409, 'already_cancelled');
});

test('cancelled bookings no longer block slots', async () => {
  const { service } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  await service.cancel({ token: tokenFrom(booking.manageUrl), reason: '' });
  const slots = await service.freeSlots(Date.parse('2026-12-07T00:00:00Z'), Date.parse('2026-12-08T00:00:00Z'));
  assert.ok(slots.includes('2026-12-07T10:00:00.000Z'));
});

test('manage: unknown or malformed tokens are 404 not_found', async () => {
  const { service } = setup();
  await assertApiError(service.manage('a'.repeat(43)), 404, 'not_found');
  await assertApiError(service.manage('short'), 404, 'not_found');
});

test('notification failure does not fail the booking and is logged', async () => {
  const { service, log } = setup({ emailOpts: { failAll: true }, slackOpts: { failAll: true } });
  const result = await service.book(input('2026-12-07T10:00:00Z'));
  assert.equal(result.ok, true);
  const errors = log.lines.filter((l) => l.level === 'error').map((l) => l.msg);
  assert.ok(errors.some((m) => m.includes('Notification failed (email:visitor')));
  assert.ok(errors.some((m) => m.includes('Notification failed (slack')));
});

test('freeSlots: a valid X-Booking-Token ignores its own booking; an invalid token is ignored', async () => {
  const { service } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  const from = Date.parse('2026-12-07T00:00:00Z');
  const to = Date.parse('2026-12-08T00:00:00Z');

  const withoutToken = await service.freeSlots(from, to);
  assert.ok(!withoutToken.includes('2026-12-07T10:00:00.000Z'));

  const withToken = await service.freeSlots(from, to, { token: tokenFrom(booking.manageUrl) });
  assert.ok(withToken.includes('2026-12-07T10:00:00.000Z'));

  const withBogus = await service.freeSlots(from, to, { token: 'b'.repeat(43) });
  assert.deepEqual(withBogus, withoutToken);
});


/** Replaces the stored booking with a stripped tombstone, as Google may return for cancelled events. */
function turnIntoTombstone(google, token) {
  const [id, event] = [...google.events.entries()].find(([, e]) => e.extendedProperties?.private?.ttlBooking === '1');
  const priv = event.extendedProperties.private;
  google.events.set(id, {
    id,
    status: 'cancelled',
    extendedProperties: { private: { ttlBooking: '1', ttlTokenHash: priv.ttlTokenHash } },
  });
  return id;
}

test('tombstone (only id, status, extendedProperties) after cancel: manage returns nulls, never NaN', async () => {
  const { service, google } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  turnIntoTombstone(google, token);

  const manage = await service.manage(token);
  assert.deepEqual(manage.booking, {
    start: null,
    end: null,
    name: null,
    email: null,
    meetLink: null,
    status: 'cancelled', type: 'intro',
  });
  assert.equal(JSON.stringify(manage).includes('NaN'), false);
});

test('tombstone: cancel and reschedule return 409 already_cancelled', async () => {
  const { service, google } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  turnIntoTombstone(google, token);
  await assertApiError(service.cancel({ token, reason: '' }), 409, 'already_cancelled');
  await assertApiError(service.reschedule({ token, startMs: Date.parse('2026-12-07T13:00:00Z') }), 409, 'already_cancelled');
});

test('after cancel, if the lookup returns nothing: manage, cancel and reschedule are 404 not_found', async () => {
  const { service, google } = setup();
  const { booking } = await service.book(input('2026-12-07T10:00:00Z'));
  const token = tokenFrom(booking.manageUrl);
  const id = turnIntoTombstone(google, token);
  await google.deleteEvent(OWNER, id);
  await assertApiError(service.manage(token), 404, 'not_found');
  await assertApiError(service.cancel({ token, reason: '' }), 404, 'not_found');
  await assertApiError(service.reschedule({ token, startMs: Date.parse('2026-12-07T13:00:00Z') }), 404, 'not_found');
});

test("Google event times use the visitor's zone on insert and reschedule, never OWNER_TIMEZONE", async () => {
  const config = makeConfig({ OWNER_TIMEZONE: 'Asia/Karachi' });
  const { service, google } = setup({ config });
  const { booking } = await service.book({ ...input('2026-12-07T10:00:00Z'), timezone: 'America/Detroit' });

  const insert = google.calls.find((c) => c.op === 'insertEvent').body;
  assert.equal(insert.start.timeZone, 'America/Detroit');
  assert.equal(insert.end.timeZone, 'America/Detroit');

  await service.reschedule({ token: tokenFrom(booking.manageUrl), startMs: Date.parse('2026-12-07T11:00:00Z') });
  const patch = google.calls.filter((c) => c.op === 'patchEvent').at(-1).patch;
  assert.equal(patch.start.timeZone, 'America/Detroit');
  assert.equal(patch.end.timeZone, 'America/Detroit');

  const everything = JSON.stringify(google.calls);
  assert.ok(!everything.includes('Asia/Karachi'), 'owner zone must not be sent to Google');
});

test('Google event times fall back to America/New_York when the visitor zone is missing', async () => {
  const config = makeConfig({ OWNER_TIMEZONE: 'Asia/Karachi' });
  const { service, google } = setup({ config });
  await service.book({ ...input('2026-12-07T10:00:00Z'), timezone: undefined });
  const insert = google.calls.find((c) => c.op === 'insertEvent').body;
  assert.equal(insert.start.timeZone, 'America/New_York');
});
