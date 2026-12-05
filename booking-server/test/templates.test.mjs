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
import { notificationData } from '../src/bookings.mjs';
import { normalizeSource } from '../src/validate.mjs';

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

test('owner email shows the visitor address as a mailto link and never promises a reply', () => {
  const mail = renderOwnerEmail('booked', { ...data, email: 'jane@example.com' });
  assert.match(mail.text, /^Email them at jane@example\.com$/m);
  assert.ok(mail.html.includes('href="mailto:jane@example.com"'));
  assert.ok(mail.html.includes('Email them at jane@example.com'));
  assert.doesNotMatch(mail.text + mail.html, /reply/i);
});

test('owner email: an address that is not a plain address gets no mailto link', () => {
  const mail = renderOwnerEmail('booked', { ...data, email: '"><script>alert(1)</script>@x.com' });
  assert.ok(!mail.html.includes('<script>'));
  assert.ok(!mail.html.includes('mailto:'));
  assert.ok(!/Email them at/.test(mail.text));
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
  assert.match(owner.text, /^Previously, Customer: Monday, December 7, 2026 at 10:00 AM EST \(Eastern Time\)$/m);
});

test('a missing or invalid visitor zone falls back to America/New_York, never the owner zone', () => {
  for (const timezone of [undefined, '', 'Not/AZone']) {
    const mail = renderVisitorEmail('confirmed', { ...data, timezone, ownerTimezone: 'Asia/Karachi' });
    assert.match(mail.text, /Eastern Time \(EST\)/, `timezone ${timezone}`);
    assert.ok(!mail.text.includes('Karachi'));
  }
});

test('owner email leads with labelled customer, owner and local time lines', () => {
  const mail = renderOwnerEmail('booked', {
    ...data,
    timezone: 'America/Chicago',
    ownerTimezone: 'America/New_York',
    ownerLocalTimezone: 'Asia/Karachi',
  });
  const lines = mail.text.split('\n');
  assert.ok(lines.includes('Customer: Monday, December 7, 2026 at 4:00 AM CST (Central Time)'));
  assert.ok(lines.includes('Eastern (your hours): Monday, December 7, 2026 at 5:00 AM EST'));
  assert.ok(lines.includes('Your local time: Monday, December 7, 2026 at 3:00 PM GMT+5'));
  assert.ok(!mail.text.includes("customer's time"), 'old label is gone');
  assert.ok(!mail.text.includes('Visitor timezone'), 'visitor timezone line is replaced by the friendly name');
  for (const label of ['Customer', 'Eastern (your hours)', 'Your local time']) {
    assert.equal(mail.html.split(`<strong>${label}:</strong>`).length - 1, 1, `HTML label ${label}`);
  }
});

test('owner email omits the owner and local lines when their offsets match', () => {
  const same = renderOwnerEmail('booked', { ...data, timezone: 'America/New_York', ownerTimezone: 'America/New_York' });
  assert.ok(!same.text.includes('your hours'));
  assert.ok(!same.text.includes('Your local time'));
  const localSame = renderOwnerEmail('booked', {
    ...data,
    timezone: 'America/Chicago',
    ownerTimezone: 'America/New_York',
    ownerLocalTimezone: 'America/Toronto',
  });
  assert.ok(!localSame.text.includes('Your local time'));
});

test('owner reschedule email labels the previous times the same way', () => {
  const mail = renderOwnerEmail('rescheduled', {
    ...data,
    timezone: 'America/New_York',
    ownerTimezone: 'Asia/Karachi',
    ownerLocalTimezone: 'Europe/Berlin',
    previousStartMs: Date.parse('2026-12-07T15:00:00Z'),
  });
  assert.match(mail.text, /^Previously, Customer: Monday, December 7, 2026 at 10:00 AM EST \(Eastern Time\)$/m);
  assert.match(mail.text, /^Previously, Pakistan \(your hours\): Monday, December 7, 2026 at 8:00 PM GMT\+5$/m);
  assert.match(mail.text, /^Previously, Your local time: /m);
  assert.match(mail.html, /<strong>Previously, Customer:<\/strong>/);
});

test('owner email leaves out empty optional fields instead of printing a dash', () => {
  const sparse = { ...data, company: '', website: '', need: '', reason: '', meetLink: null };
  const mail = renderOwnerEmail('booked', sparse);
  assert.ok(!/: -$/m.test(mail.text), 'no dash placeholders');
  assert.ok(!mail.text.includes('Company:'));
  assert.ok(!mail.text.includes('Website:'));
  assert.ok(!mail.text.includes('What they need help with'));
  assert.ok(!mail.html.includes('Website:'));
  assert.ok(!mail.html.includes('>-<'));
  assert.ok(mail.text.includes('Email: jane@example.com'));
});

test('owner cancellation email includes email, company, website, the times and the reason', () => {
  const mail = renderOwnerEmail('cancelled', {
    ...data,
    timezone: 'America/Chicago',
    ownerTimezone: 'America/New_York',
    reason: 'Budget moved to next year',
    meetLink: 'https://meet.google.com/abc-defg-hij',
  });
  assert.match(mail.text, /^Customer: Monday, December 7, 2026 at 4:00 AM CST \(Central Time\)$/m);
  assert.match(mail.text, /^Eastern \(your hours\): Monday, December 7, 2026 at 5:00 AM EST$/m);
  assert.match(mail.text, /^Email: jane@example\.com$/m);
  assert.match(mail.text, /^Company: Acme & <Co>$/m);
  assert.match(mail.text, /^Website: javascript:alert\(1\)$/m);
  assert.match(mail.text, /^Reason given: Budget moved to next year$/m);
  assert.ok(!mail.text.includes('Meeting link'), 'no meeting link on a cancellation');
  assert.ok(!mail.text.includes('What they need help with'), 'intake answers are not repeated on a cancellation');
  assert.match(mail.html, /Budget moved to next year/);
  assert.match(mail.html, /jane@example\.com/);
  assert.match(mail.html, /Acme &amp; &lt;Co&gt;/);
});

test('slack leads with a When field with labelled lines, one per zone', () => {
  const differs = renderSlack('rescheduled', {
    ...data,
    timezone: 'America/New_York',
    ownerTimezone: 'Asia/Karachi',
    ownerLocalTimezone: 'Europe/Berlin',
    previousStartMs: Date.parse('2026-12-07T15:00:00Z'),
  });
  const [when, previous] = differs.blocks[1].fields.map((f) => f.text);
  assert.equal(
    when,
    '*When:*\n*Customer:* Monday, December 7, 2026 at 5:00 AM EST (Eastern Time)\n*Pakistan (your hours):* Monday, December 7, 2026 at 3:00 PM GMT+5\n*Your local time:* Monday, December 7, 2026 at 11:00 AM GMT+1',
  );
  assert.match(previous, /^\*Previously:\*\n\*Customer:\* Monday, December 7, 2026 at 10:00 AM EST/);
  assert.match(previous, /\*Pakistan \(your hours\):\*/);

  const same = renderSlack('booked', { ...data, timezone: 'America/New_York', ownerTimezone: 'America/New_York' });
  assert.ok(!JSON.stringify(same).includes('GMT+5'));
  assert.ok(!JSON.stringify(same).includes('your hours'));
});

test('slack omits empty optional fields and never shows the raw visitor zone id', () => {
  const sparse = { ...data, company: '', website: '', need: '', reason: '', meetLink: null };
  const msg = renderSlack('booked', sparse);
  const fieldTexts = msg.blocks[1].fields.map((f) => f.text);
  assert.ok(fieldTexts.some((t) => t.startsWith('*Email:*')));
  assert.ok(!fieldTexts.some((t) => t.includes('Company')));
  assert.ok(!fieldTexts.some((t) => t.includes('Website')));
  assert.ok(!JSON.stringify(msg).includes('Visitor timezone'));
  assert.ok(!JSON.stringify(msg).includes('Europe/Berlin'));
  assert.equal(msg.blocks.length, 2, 'no need, reason or link blocks');
  assert.ok(!JSON.stringify(msg).includes('"-"'));
});

test('slack cancellation shows email, company, website, times and reason, but no link or intake', () => {
  const msg = renderSlack('cancelled', {
    ...data,
    timezone: 'America/Chicago',
    ownerTimezone: 'America/New_York',
    reason: 'Found another vendor',
  });
  const fieldTexts = msg.blocks[1].fields.map((f) => f.text);
  assert.ok(fieldTexts[0].startsWith('*When:*\n*Customer:* Monday, December 7, 2026 at 4:00 AM CST (Central Time)\n*Eastern (your hours):*'));
  assert.ok(fieldTexts.includes('*Email:*\njane@example.com'));
  assert.ok(!fieldTexts.some((t) => t.startsWith('*Name:*')), 'the name is in the headline only');
  assert.ok(fieldTexts.includes('*Company:*\nAcme &amp; &lt;Co&gt;'));
  assert.ok(fieldTexts.includes('*Website:*\njavascript:alert(1)'), 'website text is shown escaped, never linked');
  const texts = msg.blocks.map((b) => b.text?.text ?? '');
  assert.ok(texts.includes('*Reason given:*\nFound another vendor'));
  assert.ok(!texts.some((t) => t.includes('Needs help with')));
  assert.ok(!JSON.stringify(msg).includes('Join meeting'));
});

test('the owner local zone is printed only in owner messages', () => {
  const owner = { ...data, timezone: 'America/Chicago', ownerTimezone: 'America/New_York', ownerLocalTimezone: 'Asia/Karachi' };
  assert.ok(renderOwnerEmail('booked', owner).text.includes('Your local time'));
  assert.ok(JSON.stringify(renderSlack('booked', owner)).includes('Your local time'));
  for (const kind of visitorKinds) {
    const mail = renderVisitorEmail(kind, owner, { manageUrl: data.manageUrl });
    assert.ok(!(mail.text + mail.html + mail.subject).includes('Your local time'), kind);
  }
});

function originOf(d) {
  return { owner: renderOwnerEmail('booked', d).text, slack: renderSlack('booked', d) };
}

function bookedData(source) {
  return notificationData(
    { id: 'x', startMs: Date.parse('2026-12-07T14:00:00Z'), endMs: Date.parse('2026-12-07T14:20:00Z'), name: 'Jane', email: 'jane@example.com', source, timezone: 'America/Chicago' },
    { ownerTimezone: 'America/New_York', ownerName: 'Owner' },
  );
}

test('owner email and Slack show the link from and ref tags', () => {
  const d = bookedData(normalizeSource({ from: 'pricing', ref: 'linkedin-post', landing: '/services/seo/', pages: ['/services/seo/'] }));
  const { owner, slack } = originOf(d);
  assert.match(owner, /^Link from: pricing$/m);
  assert.match(owner, /^Link ref: linkedin-post$/m);
  const originText = slack.blocks.find((b) => b.text?.text?.startsWith('*Origin*'))?.text.text ?? '';
  assert.match(originText, /\*Link from:\* pricing/);
  assert.match(originText, /\*Link ref:\* linkedin-post/);
});

test('a source without from or ref shows no link lines', () => {
  const d = bookedData(normalizeSource({ landing: '/services/seo/', pages: ['/services/seo/'] }));
  const { owner, slack } = originOf(d);
  assert.equal(owner.includes('Link from'), false);
  assert.equal(owner.includes('Link ref'), false);
  assert.equal(JSON.stringify(slack).includes('Link'), false);
});

test('hostile from and ref are escaped in Slack and stay plain text in the owner email', () => {
  const d = bookedData(normalizeSource({ from: '<b>&x</b>', ref: '<script>alert(1)</script>', landing: '/a/' }));
  const { owner, slack } = originOf(d);
  const json = JSON.stringify(slack);
  assert.equal(json.includes('<b>'), false);
  assert.equal(json.includes('<script>'), false);
  assert.ok(json.includes('&lt;b&gt;&amp;x&lt;/b&gt;'));
  assert.ok(json.includes('&lt;script&gt;'));
  assert.match(owner, /^Link from: <b>&x<\/b>$/m);
});

test('from and ref never reach visitor emails', () => {
  const d = bookedData(normalizeSource({ from: 'marker-from', ref: 'marker-ref' }));
  const visitor = renderVisitorEmail('confirmed', d);
  const text = `${visitor.text}${visitor.html ?? ''}${visitor.subject ?? ''}`;
  assert.equal(text.includes('marker-from'), false);
  assert.equal(text.includes('marker-ref'), false);
});
