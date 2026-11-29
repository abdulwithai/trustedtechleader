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
  assert.match(mail.text, /Meeting link: https:\/\/meet\.google\.com/);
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
  assert.ok(serialized.includes('<https://meet.google.com/abc-defg-hij|Join meeting>'));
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

const visitorKinds = ['confirmed', 'rescheduled', 'cancelled', 'reminder24', 'reminder1'];

test('visitor emails never show the owner zone (Asia/Karachi) in text, HTML or subject', () => {
  const owner = { ...data, timezone: 'America/New_York', ownerTimezone: 'Asia/Karachi', previousStartMs: Date.parse('2026-12-07T15:00:00Z') };
  for (const kind of visitorKinds) {
    const mail = renderVisitorEmail(kind, owner, { manageUrl: data.manageUrl });
    for (const [label, body] of [['text', mail.text], ['html', mail.html], ['subject', mail.subject]]) {
      for (const leak of ['Karachi', 'PKT', 'GMT+5', 'Pakistan']) {
        assert.ok(!body.includes(leak), `${kind} ${label} leaked "${leak}"`);
      }
    }
    assert.ok(!/owner time|Owner time|Your time/.test(mail.text + mail.html), `${kind} has an owner-time line`);
  }
});

test('visitor emails show the time only in the visitor zone with a friendly name', () => {
  const eastern = { ...data, timezone: 'America/New_York', ownerTimezone: 'Asia/Karachi' };
  const confirmed = renderVisitorEmail('confirmed', eastern);
  assert.match(confirmed.text, /^When: Monday, December 7, 2026 at 5:00 AM Eastern Time \(EST\)$/m);
  const rescheduled = renderVisitorEmail('rescheduled', { ...eastern, previousStartMs: Date.parse('2026-12-07T15:00:00Z') });
  assert.match(rescheduled.html, /Eastern Time \(EST\)/);
  assert.ok(!rescheduled.text.includes('Previously'), 'visitor reschedule emails have no Previously line');
  const owner = renderOwnerEmail('rescheduled', { ...eastern, previousStartMs: Date.parse('2026-12-07T15:00:00Z') });
  assert.match(owner.text, /^Previously: Monday, December 7, 2026 at 10:00 AM EST$/m);
});

test('a missing or invalid visitor zone falls back to America/New_York, never the owner zone', () => {
  for (const timezone of [undefined, '', 'Not/AZone']) {
    const mail = renderVisitorEmail('confirmed', { ...data, timezone, ownerTimezone: 'Asia/Karachi' });
    assert.match(mail.text, /Eastern Time \(EST\)/, `timezone ${timezone}`);
    assert.ok(!mail.text.includes('Karachi'));
  }
});

test('owner email leads with the customer time and adds the owner line only when the zones differ', () => {
  const differs = renderOwnerEmail('booked', { ...data, timezone: 'America/New_York', ownerTimezone: 'Asia/Karachi' });
  const lines = differs.text.split('\n');
  const customerIdx = lines.findIndex((l) => l === "When (customer's time): Monday, December 7, 2026 at 5:00 AM EST");
  assert.ok(customerIdx >= 0, 'customer time line is first');
  assert.equal(lines[customerIdx + 1], 'Your time: Monday, December 7, 2026 at 3:00 PM GMT+5 (Pakistan Standard Time)');
  assert.equal(lines.filter((l) => l.includes("customer's time")).length, 1, "label is not repeated");
  assert.equal(differs.html.split('customer&#39;s time').length - 1, 1, 'customer-time label appears once in HTML');

  const same = renderOwnerEmail('booked', { ...data, timezone: 'America/New_York', ownerTimezone: 'America/New_York' });
  assert.ok(!same.text.includes('Your time:'));
});

test('slack leads with the customer time and adds the owner time only when the zones differ', () => {
  const differs = renderSlack('rescheduled', {
    ...data,
    timezone: 'America/New_York',
    ownerTimezone: 'Asia/Karachi',
    previousStartMs: Date.parse('2026-12-07T15:00:00Z'),
  });
  const when = differs.blocks[1].fields[0].text;
  assert.equal(when, "*When (customer's time):*\nMonday, December 7, 2026 at 5:00 AM EST\nMonday, December 7, 2026 at 3:00 PM GMT+5 (Pakistan Standard Time)");
  assert.match(differs.blocks[1].fields[1].text, /Previously/);

  const same = renderSlack('booked', { ...data, timezone: 'America/New_York', ownerTimezone: 'America/New_York' });
  assert.ok(!JSON.stringify(same).includes('GMT+5'));
});
