import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createMutex, generateManageToken, hashToken } from '../src/bookings.mjs';
import { isValidToken } from '../src/validate.mjs';
import { meetLinkFrom, parseDescription, eventToData } from '../src/events.mjs';

test('manage token: 32 random bytes as 43 base64url characters, unique per call', () => {
  const a = generateManageToken();
  const b = generateManageToken();
  assert.equal(a.length, 43);
  assert.ok(isValidToken(a));
  assert.notEqual(a, b);
});

test('token hashing: sha256 hex, deterministic, never equal to the raw token', () => {
  const token = 'x'.repeat(43);
  const hash = hashToken(token);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hash, hashToken(token));
  assert.equal(hash, createHash('sha256').update(token).digest('hex'));
  assert.notEqual(hash, token);
  assert.notEqual(hashToken(token), hashToken(`${token}y`));
});

test('mutex serializes critical sections even when they await', async () => {
  const runExclusive = createMutex();
  const order = [];
  const task = (label, ms) =>
    runExclusive(async () => {
      order.push(`start ${label}`);
      await new Promise((r) => setTimeout(r, ms));
      order.push(`end ${label}`);
      return label;
    });
  const results = await Promise.all([task('a', 20), task('b', 5), task('c', 1)]);
  assert.deepEqual(results, ['a', 'b', 'c']);
  assert.deepEqual(order, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
});

test('mutex releases after a rejected section', async () => {
  const runExclusive = createMutex();
  await assert.rejects(runExclusive(async () => { throw new Error('boom'); }), /boom/);
  assert.equal(await runExclusive(async () => 'next'), 'next');
});

test('meetLinkFrom prefers hangoutLink, then the video entry point', () => {
  assert.equal(meetLinkFrom({ hangoutLink: 'https://meet.google.com/a' }), 'https://meet.google.com/a');
  assert.equal(
    meetLinkFrom({ conferenceData: { entryPoints: [{ entryPointType: 'phone', uri: 'tel:+1' }, { entryPointType: 'video', uri: 'https://meet.google.com/b' }] } }),
    'https://meet.google.com/b',
  );
  assert.equal(meetLinkFrom({ conferenceData: { createRequest: { status: { statusCode: 'pending' } } } }), null);
  assert.equal(meetLinkFrom(null), null);
});

test('parseDescription reads intake answers back from the event description', () => {
  const description = [
    'Discovery call booked via the website.',
    '',
    'Name: Jane',
    'Email: jane@example.com',
    'Company: -',
    'Website: https://acme.example',
    'Timezone (visitor): Europe/Berlin',
    '',
    'What they need help with:',
    'Line one',
    'Line two',
    '',
    'Manage or reschedule: https://trustedtechleader.com/book/manage/?token=abc',
  ].join('\n');
  const parsed = parseDescription(description);
  assert.equal(parsed.company, '');
  assert.equal(parsed.website, 'https://acme.example');
  assert.equal(parsed.timezone, 'Europe/Berlin');
  assert.equal(parsed.need, 'Line one\nLine two');
});

test("eventToData falls back to America/New_York (never the owner's zone) when the stored visitor zone is invalid", () => {
  const event = {
    id: 'e1',
    start: { dateTime: '2026-12-07T10:00:00Z' },
    end: { dateTime: '2026-12-07T10:20:00Z' },
    attendees: [{ email: 'jane@example.com', displayName: 'Jane' }],
    extendedProperties: { private: { ttlTimezone: 'Not/AZone' } },
    description: '',
  };
  const d = eventToData(event, { ownerTimezone: 'Asia/Karachi', ownerName: 'Owner' });
  assert.equal(d.timezone, 'America/New_York');
  assert.equal(d.ownerTimezone, 'Asia/Karachi');
  assert.equal(d.name, 'Jane');
  assert.equal(d.email, 'jane@example.com');
  assert.equal(d.startMs, Date.parse('2026-12-07T10:00:00Z'));
});
