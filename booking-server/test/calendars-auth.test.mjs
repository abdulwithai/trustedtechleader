import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCalendarIds } from '../src/calendars.mjs';
import { createAuthMonitor } from '../src/auth-monitor.mjs';
import { createFakeGoogle, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

test('resolveCalendarIds maps "primary" to the owner email and drops duplicates', async () => {
  const google = createFakeGoogle({ calendarId: 'owner@example.com' });
  const log = createCapturingLog();
  const out = await resolveCalendarIds({
    google,
    bookingCalendarId: 'primary',
    busyCalendarIds: ['primary', 'owner@example.com', 'work@example.com'],
    log,
  });
  assert.equal(out.resolved, true);
  assert.equal(out.bookingCalendarId, 'owner@example.com');
  assert.deepEqual(out.busyCalendarIds, ['work@example.com']);
  assert.equal(log.lines.length, 0);
});

test('resolveCalendarIds falls back to string comparison and warns when the lookup fails', async () => {
  const google = {
    getCalendar: async () => {
      throw new Error('HTTP 503');
    },
  };
  const log = createCapturingLog();
  const out = await resolveCalendarIds({
    google,
    bookingCalendarId: 'primary',
    busyCalendarIds: ['primary', 'work@example.com', 'work@example.com'],
    log,
  });
  assert.equal(out.resolved, false);
  assert.equal(out.bookingCalendarId, 'primary');
  assert.deepEqual(out.busyCalendarIds, ['work@example.com']);
  assert.ok(log.lines.some((l) => l.level === 'warn' && /same id in both/.test(l.msg)));
});

test('resolveCalendarIds without Google returns the inputs unchanged (deduplicated)', async () => {
  const out = await resolveCalendarIds({
    google: null,
    bookingCalendarId: 'primary',
    busyCalendarIds: ['primary', 'x'],
    log: createCapturingLog(),
  });
  assert.equal(out.resolved, false);
  assert.deepEqual(out.busyCalendarIds, ['x']);
});

test('auth monitor: a failed refresh sets status error and alerts Slack without leaking the token', async () => {
  const google = {
    verifyAuth: async () => {
      throw new Error('token refresh failed: HTTP 400 invalid_grant');
    },
  };
  const slack = createFakeSlack();
  const log = createCapturingLog();
  const monitor = createAuthMonitor({ google, slack, log });
  assert.equal(monitor.status(), 'unknown');

  assert.equal(await monitor.check(), 'error');
  assert.equal(monitor.status(), 'error');
  assert.equal(slack.sent.length, 1);
  assert.match(slack.sent[0].text, /Booking calendar disconnected/);
  assert.match(slack.sent[0].text, /npm run auth/);
  assert.ok(!JSON.stringify(log.lines).includes('refresh_token'));
});

test('auth monitor: a successful check sets status ok and sends no alert', async () => {
  const google = { verifyAuth: async () => true };
  const slack = createFakeSlack();
  const monitor = createAuthMonitor({ google, slack, log: createCapturingLog() });
  assert.equal(await monitor.check(), 'ok');
  assert.equal(monitor.status(), 'ok');
  assert.equal(slack.sent.length, 0);
});

test('auth monitor without Google reports unknown', async () => {
  const monitor = createAuthMonitor({ google: null, slack: createFakeSlack({ configured: false }), log: createCapturingLog() });
  assert.equal(await monitor.check(), 'unknown');
  assert.equal(monitor.status(), 'unknown');
});
