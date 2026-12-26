import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderSlack, slackText, SLACK_FIELD_MAX, SLACK_SECTION_MAX, SLACK_TEXT_MAX } from '../src/templates.mjs';

const base = {
  startMs: Date.parse('2026-12-07T10:00:00Z'),
  endMs: Date.parse('2026-12-07T10:20:00Z'),
  name: 'Jane',
  email: 'jane@example.com',
  company: 'Acme',
  website: 'https://acme.example',
  need: '',
  timezone: 'Europe/Berlin',
  ownerTimezone: 'America/New_York',
  ownerName: 'Owner',
  meetLink: 'https://meet.google.com/abc-defg-hij',
  reason: '',
};

/** Every entity must be complete: an "&" is only allowed as the start of &amp; &lt; or &gt;. */
const hasValidEscapes = (text) => !/&(?!amp;|lt;|gt;)/.test(text);

function assertWithinLimits(msg) {
  assert.ok(msg.text.length <= SLACK_TEXT_MAX, `fallback text ${msg.text.length}`);
  assert.ok(hasValidEscapes(msg.text), 'fallback text has a valid escape');
  for (const block of msg.blocks) {
    if (block.text) {
      assert.ok(block.text.text.length <= SLACK_SECTION_MAX, `section ${block.text.text.length}`);
      assert.ok(hasValidEscapes(block.text.text), 'section escapes are complete');
    }
    for (const field of block.fields ?? []) {
      assert.ok(field.text.length <= SLACK_FIELD_MAX, `field ${field.text.length}`);
      assert.ok(hasValidEscapes(field.text), 'field escapes are complete');
    }
  }
}

test('slackText escapes first, then clips without splitting an entity', () => {
  const out = slackText('&'.repeat(1000), 100);
  assert.ok(out.length <= 100);
  assert.ok(out.endsWith('…'));
  assert.ok(hasValidEscapes(out), out);
  // The clipped part is whole entities only.
  assert.match(out, /^(?:&amp;)+…$/);
});

test('slackText leaves short values alone and escapes them', () => {
  assert.equal(slackText('a & <b>', 100), 'a &amp; &lt;b&gt;');
  assert.equal(slackText(undefined, 10), '');
});

test('slackText never exceeds max, even when the cut lands inside a longer entity', () => {
  for (let max = 2; max < 30; max++) {
    const out = slackText('<<<&&&>>>', max);
    assert.ok(out.length <= max, `max ${max}: ${out}`);
    assert.ok(hasValidEscapes(out), `max ${max}: ${out}`);
  }
});

test('need of 1000 ampersands and reason of 500 ampersands keep every block within Slack limits', () => {
  const need = '&'.repeat(1000);
  const reason = '&'.repeat(500);

  const booked = renderSlack('booked', { ...base, need, reason: '' });
  assertWithinLimits(booked);
  const needBlock = booked.blocks.find((b) => b.text?.text.startsWith('*Needs help with:*'));
  assert.ok(needBlock, 'need block exists');
  assert.ok(needBlock.text.text.endsWith('…'));

  const cancelled = renderSlack('cancelled', { ...base, need: '', reason });
  assertWithinLimits(cancelled);
  const reasonBlock = cancelled.blocks.find((b) => b.text?.text.startsWith('*Reason given:*'));
  assert.ok(reasonBlock, 'reason block exists');
  assert.ok(reasonBlock.text.text.length <= SLACK_SECTION_MAX);
});

test('long names, companies, emails and websites are clipped as fields and in the headline', () => {
  const long = '&'.repeat(3000);
  const msg = renderSlack('rescheduled', {
    ...base,
    name: long,
    company: long,
    email: long,
    website: long,
    need: '&'.repeat(1000),
    reason: '&'.repeat(500),
  });
  assertWithinLimits(msg);
});
