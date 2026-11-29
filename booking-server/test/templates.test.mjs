import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  escapeSlack,
  oneLine,
  renderOwnerEmail,
  renderSlack,
  renderVisitorEmail,
  safeHttpUrl,
} from '../src/templates.mjs';

test('escapeHtml escapes all HTML-significant characters', () => {
  assert.equal(escapeHtml(`<script>alert("x")&'</script>`), '&lt;script&gt;alert(&quot;x&quot;)&amp;&#39;&lt;/script&gt;');
  assert.equal(escapeHtml(undefined), '');
});

test('escapeSlack escapes only &, <, > (mrkdwn control characters)', () => {
  assert.equal(escapeSlack('a & b <@U123> > c "q"'), 'a &amp; b &lt;@U123&gt; &gt; c "q"');
});

test('oneLine removes line breaks so subjects cannot inject headers', () => {
  assert.equal(oneLine('Jane\r\nBcc: attacker@example.com'), 'Jane Bcc: attacker@example.com');
});

test('safeHttpUrl only allows http and https', () => {
  assert.equal(safeHttpUrl('https://acme.example/x'), 'https://acme.example/x');
  assert.equal(safeHttpUrl('http://acme.example'), 'http://acme.example/');
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('data:text/html,hi'), null);
  assert.equal(safeHttpUrl('not a url'), null);
  assert.equal(safeHttpUrl(''), null);
});

const data = {
  startMs: Date.parse('2026-12-07T10:00:00Z'),
  endMs: Date.parse('2026-12-07T10:20:00Z'),
  name: '<img src=x onerror=alert(1)>',
  email: 'jane@example.com',
  company: 'Acme & <Co>',
  website: 'javascript:alert(1)',
  need: 'Help with <b>costs</b>',
  timezone: 'Europe/Berlin',
  ownerTimezone: 'America/New_York',
  ownerName: 'Abdul Rahman',
  meetLink: 'https://meet.google.com/abc-defg-hij',
  manageUrl: 'https://trustedtechleader.com/book/manage/?token=TOKEN',
  reason: '',
};

test('visitor email HTML escapes user-supplied values', () => {
  const mail = renderVisitorEmail('confirmed', data, { manageUrl: data.manageUrl });
  assert.ok(!mail.html.includes('<img'));
  assert.ok(mail.html.includes('&lt;img'));
  assert.match(mail.text, /Google Meet: https:\/\/meet\.google\.com/);
  assert.match(mail.subject, /confirmed/);
});

test('owner email escapes intake answers and never links a javascript: website', () => {
  const mail = renderOwnerEmail('booked', data);
  assert.ok(!mail.html.includes('<b>costs</b>'));
  assert.ok(mail.html.includes('&lt;b&gt;costs&lt;/b&gt;'));
  assert.ok(!mail.html.includes('href="javascript:'));
  assert.ok(mail.html.includes('Acme &amp; &lt;Co&gt;'));
});

test('subjects never contain line breaks', () => {
  const mail = renderOwnerEmail('cancelled', { ...data, name: 'Evil\r\nBcc: x@example.com' });
  assert.ok(!/[\r\n]/.test(mail.subject));
});

test('slack payload escapes & < > and wraps the Meet link safely', () => {
  const msg = renderSlack('booked', data);
  const serialized = JSON.stringify(msg);
  assert.ok(!serialized.includes('<img'));
  assert.ok(serialized.includes('&lt;img'));
  assert.ok(serialized.includes('Acme &amp; &lt;Co&gt;'));
  assert.ok(serialized.includes('<https://meet.google.com/abc-defg-hij|Join Google Meet>'));
  assert.ok(Array.isArray(msg.blocks) && msg.blocks.length >= 2);
});

test('slack reminder ping mentions the visitor', () => {
  const msg = renderSlack('reminder1', { ...data, name: 'Jane' });
  assert.match(msg.blocks[0].text.text, /Call in 1 hour with \*Jane\*/);
});

test('visitor reminder copy differs for 24h and 1h', () => {
  assert.match(renderVisitorEmail('reminder24', data).subject, /tomorrow/);
  assert.match(renderVisitorEmail('reminder1', data).subject, /1 hour/);
});
