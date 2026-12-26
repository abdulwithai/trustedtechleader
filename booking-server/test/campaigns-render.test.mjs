import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, mergeValues, renderEmail, renderInline, templateProblems, unknownMergeFields } from '../src/features/campaigns/render.mjs';
import { readCampaignSettings, parseWholeNumber } from '../src/features/campaigns/settings.mjs';
import { newTokenId, signToken, verifyToken } from '../src/features/campaigns/tokens.mjs';
import { emptyCampaignData } from '../src/features/campaigns/store.mjs';

const URL_ = 'https://site.test/unsubscribe/?t=abc';
const ADDRESS = '1 Test Street, Testville, CA 90000';

describe('merge fields and escaping', () => {
  test('merge values are HTML-escaped, so a lead name cannot add markup', () => {
    const values = mergeValues({ name: '<img src=x onerror=alert(1)> Jo', company: 'A & B "Co"' });
    const html = renderInline('Hi {{name}} at {{company}}', values, { html: true });
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; Jo/);
    assert.match(html, /A &amp; B &quot;Co&quot;/);
  });

  test('template text itself is escaped in HTML (no raw tags from the template)', () => {
    const html = renderInline('<script>x</script> {{firstName}}', { firstName: 'Jo' }, { html: true });
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;x&lt;\/script&gt; Jo/);
  });

  test('plain text keeps values unescaped', () => {
    assert.equal(renderInline('Hi {{name}}', { name: 'Ann & Bo' }), 'Hi Ann & Bo');
  });

  test('firstName is the first word of the name, or "there" when empty', () => {
    assert.equal(mergeValues({ name: 'Jane Example' }).firstName, 'Jane');
    assert.equal(mergeValues({ name: '' }).firstName, 'there');
    assert.equal(mergeValues({}).company, '');
  });

  test('escapeHtml covers the five characters', () => {
    assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  });

  test('unknown merge fields are reported; known ones are not', () => {
    assert.deepEqual(unknownMergeFields('Hi {{name}} {{ firstName }} {{ email }} {{phone}}'), ['email', 'phone']);
    assert.deepEqual(unknownMergeFields('{{company}}'), []);
  });

  test('templateProblems names unknown fields and length limits', () => {
    assert.deepEqual(templateProblems({ subject: 'Hi {{name}}', body: 'Body {{name}}' }), []);
    const problems = templateProblems({ subject: 'Hi {{email}}', body: 'x {{secret}}' });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /\{\{email\}\}/);
    assert.match(templateProblems({ subject: 'x'.repeat(201), body: 'ok' })[0], /Subject/);
  });
});

describe('renderEmail', () => {
  test('paragraphs, line breaks, footer with unsubscribe link and postal address', () => {
    const out = renderEmail({
      body: 'Hi {{firstName}},\n\nLine one\nLine two\n\nThanks',
      subject: 'News for {{name}}',
      values: mergeValues({ name: 'Jane Example' }),
      unsubscribeUrl: URL_,
      address: ADDRESS,
    });
    assert.equal(out.subject, 'News for Jane Example');
    assert.match(out.html, /<p>Hi Jane,<\/p>/);
    assert.match(out.html, /<p>Line one<br>Line two<\/p>/);
    assert.match(out.html, new RegExp(`href="${URL_.replace(/[.?/]/g, (c) => `\\${c}`)}"`));
    assert.ok(out.html.includes(ADDRESS));
    assert.ok(out.text.includes(URL_));
    assert.ok(out.text.includes(ADDRESS));
  });

  test('an email cannot be rendered without a postal address', () => {
    assert.throws(() => renderEmail({ body: 'x', subject: 'y', values: {}, unsubscribeUrl: URL_, address: '' }), /postal address/);
  });

  test('the subject is one line, even when the template or values contain line breaks', () => {
    const out = renderEmail({ body: 'x', subject: 'Hi\r\n{{name}}', values: mergeValues({ name: 'A\nB' }), unsubscribeUrl: URL_, address: ADDRESS });
    assert.equal(out.subject, 'Hi A B');
  });
});

describe('readCampaignSettings', () => {
  test('defaults when nothing is set, with a warning for the missing postal address', () => {
    const s = readCampaignSettings({});
    assert.equal(s.maxPerHour, 30);
    assert.equal(s.reviewDelayHours, 2);
    assert.equal(s.reviewUrl, '');
    assert.equal(s.senderAddressLine, '');
    assert.ok(s.warnings.some((w) => w.includes('CAMPAIGN_SENDER_ADDRESS_LINE')));
  });

  test('clamps out-of-range numbers and warns; bad text falls back to the default', () => {
    const high = readCampaignSettings({ CAMPAIGN_MAX_PER_HOUR: '999' });
    assert.equal(high.maxPerHour, 300);
    assert.ok(high.warnings.some((w) => w.includes('CAMPAIGN_MAX_PER_HOUR')));
    const low = readCampaignSettings({ CAMPAIGN_MAX_PER_HOUR: '0' });
    assert.equal(low.maxPerHour, 1);
    const junk = readCampaignSettings({ CAMPAIGN_MAX_PER_HOUR: 'lots' });
    assert.equal(junk.maxPerHour, 30);
    assert.ok(junk.warnings.length >= 1);
    assert.doesNotMatch(junk.warnings.join(' '), /lots/, 'the bad value is never echoed');
  });

  test('review URL must be https; otherwise review requests are off', () => {
    const ok = readCampaignSettings({ REVIEW_REQUEST_URL: 'https://g.page/r/x', REVIEW_REQUEST_DELAY_HOURS: '6', CAMPAIGN_SENDER_ADDRESS_LINE: ADDRESS });
    assert.equal(ok.reviewUrl, 'https://g.page/r/x');
    assert.equal(ok.reviewDelayHours, 6);
    assert.deepEqual(ok.warnings, []);
    const bad = readCampaignSettings({ REVIEW_REQUEST_URL: 'http://insecure.example/r' });
    assert.equal(bad.reviewUrl, '');
    assert.ok(bad.warnings.some((w) => w.includes('REVIEW_REQUEST_URL')));
  });

  test('the postal address is one line, control characters removed, and limited in length', () => {
    const s = readCampaignSettings({ CAMPAIGN_SENDER_ADDRESS_LINE: '  1 Main St\n\tSuite 2  ' });
    assert.equal(s.senderAddressLine, '1 Main St Suite 2');
    assert.equal(readCampaignSettings({ CAMPAIGN_SENDER_ADDRESS_LINE: 'x'.repeat(500) }).senderAddressLine.length, 300);
  });

  test('parseWholeNumber', () => {
    assert.deepEqual(parseWholeNumber(undefined, { fallback: 5, min: 1, max: 9 }), { value: 5, ok: true });
    assert.deepEqual(parseWholeNumber('7.5', { fallback: 5, min: 1, max: 9 }), { value: 5, ok: false });
    assert.deepEqual(parseWholeNumber('-3', { fallback: 5, min: 1, max: 9 }), { value: 1, ok: false });
  });
});

describe('unsubscribe tokens', () => {
  const secret = emptyCampaignData().secret;

  test('a signed id verifies; the token carries no email address', () => {
    const id = newTokenId();
    const token = signToken(secret, id);
    assert.equal(verifyToken(secret, token), id);
    assert.doesNotMatch(token, /@/);
  });

  test('a tampered signature, a changed id, another secret and junk are all rejected', () => {
    const id = newTokenId();
    const token = signToken(secret, id);
    const [, sig] = token.split('.');
    const flipped = sig[0] === 'A' ? `B${sig.slice(1)}` : `A${sig.slice(1)}`;
    assert.equal(verifyToken(secret, `${id}.${flipped}`), null);
    assert.equal(verifyToken(secret, `${newTokenId()}.${sig}`), null);
    assert.equal(verifyToken(emptyCampaignData().secret, token), null);
    for (const junk of ['', 'abc', `${id}.`, `${id}.${sig}.x`, 42, null, 'a'.repeat(200)]) {
      assert.equal(verifyToken(secret, junk), null);
    }
  });

  test('tokens are unique per id', () => {
    assert.notEqual(newTokenId(), newTokenId());
  });
});
