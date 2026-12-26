import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, escapeText, foldLine, formatUtc, paramValue } from '../src/ics.mjs';

const base = {
  uid: 'abc@trustedtechleader.com',
  sequence: 0,
  startMs: Date.parse('2026-12-07T10:00:00Z'),
  endMs: Date.parse('2026-12-07T10:20:00Z'),
  summary: 'Discovery call: Jane',
  organizer: { name: 'Abdul Rahman', email: 'owner@example.com' },
  attendee: { name: 'Jane Doe', email: 'jane@example.com' },
  stampMs: Date.parse('2026-11-29T12:00:00Z'),
};

/** Unfolds RFC 5545 continuation lines back into logical lines. */
const unfold = (text) => text.replace(/\r\n /g, '');

test('escapeText escapes backslash, semicolon, comma and newlines per RFC 5545', () => {
  assert.equal(escapeText('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne');
  assert.equal(escapeText('x\r\ny'), 'x\\ny');
  assert.equal(escapeText('bell\u0007!'), 'bell!');
});

test('paramValue removes quotes, colons and separators from CN values', () => {
  assert.equal(paramValue('Jane "JD" Doe; <x>: y,z'), 'Jane JD Doe <x> y z');
  assert.equal(paramValue('   '), 'Guest');
});

test('lines longer than 75 octets are folded; continuation lines rebuild the original', () => {
  const long = 'x'.repeat(200);
  const folded = foldLine(long);
  for (const physical of folded.split('\r\n')) {
    assert.ok(Buffer.byteLength(physical, 'utf8') <= 75, `line too long: ${physical.length}`);
  }
  assert.equal(folded.split('\r\n').map((l, i) => (i ? l.slice(1) : l)).join(''), long);
});

test('folding never splits a multi-byte UTF-8 character', () => {
  const text = 'ü'.repeat(80); // 2 bytes per char
  const physical = foldLine(text).split('\r\n');
  for (const line of physical) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
    assert.doesNotThrow(() => new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(line.replace(/^ /, ''), 'utf8')));
  }
  assert.equal(physical.map((l, i) => (i ? l.slice(1) : l)).join(''), text);
});

test('formatUtc uses basic UTC format with a Z suffix', () => {
  assert.equal(formatUtc(Date.parse('2026-12-07T10:00:00.000Z')), '20261207T100000Z');
});

test('REQUEST invite: CRLF only, METHOD, UID, SEQUENCE, UTC times, organizer and attendee', () => {
  const ics = buildIcs({ ...base, method: 'REQUEST', sequence: 2, location: 'https://meet.example/x' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal(ics.replace(/\r\n/g, '').includes('\n'), false, 'no bare LF');
  const text = unfold(ics);
  assert.match(text, /METHOD:REQUEST/);
  assert.match(text, /UID:abc@trustedtechleader\.com/);
  assert.match(text, /SEQUENCE:2/);
  assert.match(text, /DTSTART:20261207T100000Z/);
  assert.match(text, /DTEND:20261207T102000Z/);
  assert.match(text, /STATUS:CONFIRMED/);
  assert.match(text, /SUMMARY:Discovery call: Jane/);
  assert.match(text, /ORGANIZER;CN=Abdul Rahman:mailto:owner@example\.com/);
  assert.match(text, /ATTENDEE;CN=Jane Doe;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:jane@example\.com/);
  assert.match(text, /LOCATION:https:\/\/meet\.example\/x/);
});

test('description is escaped and every physical line stays within 75 octets', () => {
  const ics = buildIcs({ ...base, method: 'REQUEST', description: `Need: a, b; c\nLine two\\ ${'z'.repeat(120)}` });
  const text = unfold(ics);
  assert.ok(text.includes('DESCRIPTION:Need: a\\, b\\; c\\nLine two\\\\ '));
  for (const physical of ics.split('\r\n')) assert.ok(Buffer.byteLength(physical, 'utf8') <= 75);
});

test('UID is stable across reschedules; SEQUENCE and times change', () => {
  const first = unfold(buildIcs({ ...base, method: 'REQUEST', sequence: 0 }));
  const moved = unfold(buildIcs({
    ...base,
    method: 'REQUEST',
    sequence: 1,
    startMs: Date.parse('2026-12-08T11:00:00Z'),
    endMs: Date.parse('2026-12-08T11:20:00Z'),
  }));
  assert.match(first, /UID:abc@trustedtechleader\.com/);
  assert.match(moved, /UID:abc@trustedtechleader\.com/);
  assert.match(moved, /SEQUENCE:1/);
  assert.match(moved, /DTSTART:20261208T110000Z/);
});

test('CANCEL: METHOD:CANCEL, STATUS:CANCELLED and RSVP=FALSE', () => {
  const ics = unfold(buildIcs({ ...base, method: 'CANCEL', sequence: 3 }));
  assert.match(ics, /METHOD:CANCEL/);
  assert.match(ics, /STATUS:CANCELLED/);
  assert.match(ics, /RSVP=FALSE/);
  assert.match(ics, /SEQUENCE:3/);
});

const REQUIRED = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:', 'BEGIN:VEVENT', 'UID:', 'DTSTAMP:', 'DTSTART:', 'DTEND:', 'SEQUENCE:', 'STATUS:', 'SUMMARY:', 'ORGANIZER;', 'END:VEVENT', 'END:VCALENDAR'];

test('every output variant (REQUEST, CANCEL, PUBLISH) has the required properties, UTC times and an injected DTSTAMP', () => {
  const variants = [
    { method: 'REQUEST', attendee: base.attendee },
    { method: 'CANCEL', attendee: base.attendee, cancelled: true },
    { method: 'PUBLISH', attendee: undefined }, // owner copy: no attendee
    { method: 'PUBLISH', cancelled: true, attendee: undefined }, // owner cancellation
  ];
  for (const v of variants) {
    const text = unfold(buildIcs({ ...base, ...v, location: 'https://meet.example/x', description: 'd' }));
    for (const prop of REQUIRED) assert.ok(text.includes(prop), `${v.method} missing ${prop}`);
    assert.match(text, new RegExp(`METHOD:${v.method}`));
    assert.match(text, /DTSTART:\d{8}T\d{6}Z/);
    assert.match(text, /DTSTAMP:20261129T120000Z/, 'DTSTAMP comes from the injected clock');
    assert.equal(/ATTENDEE/.test(text), Boolean(v.attendee), `${v.method}: ATTENDEE only for visitor copies`);
    if (v.cancelled) assert.match(text, /STATUS:CANCELLED/);
  }
});

test('owner PUBLISH copy has no ATTENDEE and no RSVP', () => {
  const text = unfold(buildIcs({ ...base, method: 'PUBLISH', attendee: undefined }));
  assert.ok(!text.includes('ATTENDEE'));
  assert.ok(!text.includes('RSVP'));
  assert.match(text, /ORGANIZER;CN=Abdul Rahman:mailto:owner@example\.com/);
});

test('emoji (surrogate pairs) are never split by folding and decode back exactly', () => {
  const text = '😀'.repeat(60); // 4 bytes and 2 UTF-16 units each
  const folded = foldLine(text);
  const physical = folded.split('\r\n');
  for (const line of physical) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
    // Every physical line must be well-formed UTF-16 (no lone surrogates).
    assert.doesNotThrow(() => new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(line.replace(/^ /, ''), 'utf8')));
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(line), 'lone surrogate');
  }
  assert.equal(physical.map((l, i) => (i ? l.slice(1) : l)).join(''), text);
});

test('invites keep DTSTART/DTEND in UTC, and visitor copies carry no owner time zone text', () => {
  const ics = buildIcs({
    ...base,
    method: 'REQUEST',
    description: 'Name: Jane Doe\nEmail: jane@example.com\n\nWhat they need help with:\nCosts',
    stampMs: Date.parse('2026-11-29T00:00:00Z'),
  });
  assert.match(ics, /DTSTART:20261207T100000Z\r\n/);
  assert.match(ics, /DTEND:20261207T102000Z\r\n/);
  assert.ok(!/Karachi|PKT|GMT\+5|TZID/.test(ics));
});
