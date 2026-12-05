import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfig } from '../src/config.mjs';
import { ApiError } from '../src/errors.mjs';
import { createLeadStore } from '../src/crm/store.mjs';
import { createChatStore } from '../src/features/chat/store.mjs';
import { createChatCore, IDLE_CLOSE_MS, SENDS_PER_MINUTE, SILENCE_MS } from '../src/features/chat/core.mjs';
import { ASK_EMAIL_MESSAGE, DEFAULT_OFFLINE, hashToken, normalizeSettings, PRUNE_AFTER_MS } from '../src/features/chat/model.mjs';
import { renderOwnerChatEmail } from '../src/features/chat/notify.mjs';
import { createFakeEmail, createCapturingLog } from './support/fake-google.mjs';

const MIN = 60_000;
const START = Date.parse('2026-12-07T12:00:00Z');

/** A fresh store, lead store, fake mailer and controllable clock. Nothing leaves the machine. */
async function setup(settings, { maxOpenConversations } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ttl-chat-core-'));
  const dataDir = join(root, 'data');
  let clock = START;
  const now = () => clock;
  const config = parseConfig({
    DATA_DIR: dataDir,
    OWNER_TIMEZONE: 'UTC',
    OWNER_EMAIL: 'owner@example.com',
    PUBLIC_SITE_URL: 'https://trustedtechleader.com',
  });
  const leadStore = await createLeadStore({ dataDir, now });
  const store = await createChatStore({ dataDir });
  if (settings) await store.update((d) => { d.settings = normalizeSettings(settings, d.settings); });
  const mailer = createFakeEmail();
  const log = createCapturingLog();
  const core = createChatCore({ store, leadStore, mailer, config, log, now, maxOpenConversations });
  return {
    core,
    store,
    leadStore,
    mailer,
    log,
    dataDir,
    advance: (ms) => { clock += ms; },
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

const texts = (messages) => messages.map((m) => `${m.from}:${m.text}`);

describe('bot replies', () => {
  test('a keyword rule answers a matching visitor message, whole words only, case-insensitive', async () => {
    const env = await setup({
      rules: [{ keywords: ['pricing', 'price'], answer: 'Plans start at a fixed monthly fee.', active: true }],
      askEmailAfter: 0,
    });
    try {
      const started = await env.core.start({ text: 'Hi, what is the PRICE?' });
      assert.ok(texts(started.messages).includes('bot:Plans start at a fixed monthly fee.'));

      // 'pricey' is not the keyword 'price': the rule must not fire again (the offline message may).
      const later = await env.core.send({ id: started.id, token: started.token, text: 'a pricey mistake' });
      assert.ok(!later.messages.some((m) => m.text.includes('fixed monthly')));
    } finally {
      await env.cleanup();
    }
  });

  test('an inactive rule never answers', async () => {
    const env = await setup({ rules: [{ keywords: ['hours'], answer: 'We are open 9 to 5.', active: false }], askEmailAfter: 0 });
    try {
      const out = await env.core.start({ text: 'what hours do you keep?' });
      assert.ok(!texts(out.messages).some((t) => t.includes('9 to 5')));
    } finally {
      await env.cleanup();
    }
  });

  test('the offline message is sent once per conversation while the owner has not replied', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'Is anyone there?' });
      assert.equal(started.messages.filter((m) => m.text === DEFAULT_OFFLINE).length, 1);

      const second = await env.core.send({ id: started.id, token: started.token, text: 'Hello again' });
      assert.equal(second.messages.filter((m) => m.text === DEFAULT_OFFLINE).length, 0);

      const poll = env.core.poll({ id: started.id, token: started.token });
      assert.equal(poll.messages.filter((m) => m.text === DEFAULT_OFFLINE).length, 1);
    } finally {
      await env.cleanup();
    }
  });

  test('no offline message once the owner has replied', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'first question' });
      // The owner answers from the CRM; this message is the owner's, so the offline logic stops.
      await env.core.reply(started.id, 'Sure, happy to help.');
      const after = await env.core.send({ id: started.id, token: started.token, text: 'thanks, one more thing' });
      assert.deepEqual(after.messages.filter((m) => m.from === 'bot'), []);
    } finally {
      await env.cleanup();
    }
  });

  test('no offline message while inside business hours', async () => {
    // Monday 12:00 UTC is inside 09:00-17:00 on Monday in the owner zone (UTC in this test).
    const env = await setup({
      askEmailAfter: 0,
      businessHours: { days: [1], start: '09:00', end: '17:00' },
    });
    try {
      const out = await env.core.start({ text: 'hello' });
      assert.equal(out.messages.filter((m) => m.from === 'bot').length, 1, 'only the greeting');
    } finally {
      await env.cleanup();
    }
  });

  test('the email request is sent once, after the configured number of visitor messages', async () => {
    const env = await setup({ askEmailAfter: 2, rules: [] });
    try {
      const started = await env.core.start({ text: 'one' });
      assert.equal(started.askEmail, false);
      const second = await env.core.send({ id: started.id, token: started.token, text: 'two' });
      assert.equal(second.askEmail, true);
      assert.equal(second.messages.filter((m) => m.text === ASK_EMAIL_MESSAGE).length, 1);
      const third = await env.core.send({ id: started.id, token: started.token, text: 'three' });
      assert.equal(third.messages.filter((m) => m.text === ASK_EMAIL_MESSAGE).length, 0);
    } finally {
      await env.cleanup();
    }
  });

  test('a disabled bot sends nothing automatic', async () => {
    const env = await setup({ enabled: false, askEmailAfter: 1, rules: [{ keywords: ['price'], answer: 'X', active: true }] });
    try {
      const out = await env.core.start({ text: 'price?' });
      assert.deepEqual(out.messages.map((m) => m.from), ['visitor']);
    } finally {
      await env.cleanup();
    }
  });
});

describe('email capture and leads', () => {
  test('giving an email records a lead with chat.started and the transcript so far', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'Can you help with a migration?' });
      const out = await env.core.identify({ id: started.id, token: started.token, name: 'Jane', email: 'jane@example.com' });
      assert.equal(out.emailKnown, true);
      assert.equal(out.askEmail, false);

      const [conv] = env.core.listConversations({ status: 'all' });
      assert.ok(conv.leadId, 'the conversation is linked to a lead');
      const lead = await env.leadStore.get(conv.leadId);
      assert.equal(lead.email, 'jane@example.com');
      assert.equal(lead.name, 'Jane');
      const startedEvent = lead.timeline.find((e) => e.type === 'chat.started');
      assert.ok(startedEvent, 'chat.started event on the lead');
      assert.match(startedEvent.text, /Visitor: Can you help with a migration\?/);
    } finally {
      await env.cleanup();
    }
  });

  test('a visitor message after identifying is appended to the lead timeline, and owner replies too', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'hello' });
      await env.core.identify({ id: started.id, token: started.token, email: 'sam@example.com' });
      await env.core.send({ id: started.id, token: started.token, text: 'a follow-up' });
      await env.core.reply(started.id, 'Thanks, we will call you.');
      const [conv] = env.core.listConversations({ status: 'all' });
      const lead = await env.leadStore.get(conv.leadId);
      const chatMessages = lead.timeline.filter((e) => e.type === 'chat.message').map((e) => e.text);
      assert.ok(chatMessages.includes('Visitor: a follow-up'));
      assert.ok(chatMessages.includes('Reply from us: Thanks, we will call you.'));
    } finally {
      await env.cleanup();
    }
  });

  test('a start with an email creates the lead straight away', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'hi', email: 'kim@example.com', name: 'Kim' });
      const [conv] = env.core.listConversations({ status: 'all' });
      assert.equal(conv.leadId !== null, true);
      assert.equal(started.emailKnown, true);
      const lead = await env.leadStore.get(conv.leadId);
      assert.equal(lead.email, 'kim@example.com');
    } finally {
      await env.cleanup();
    }
  });
});

describe('owner replies and polling', () => {
  test('an owner reply is visible to the visitor on the next poll, after the last id they saw', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'question' });
      const seen = started.messages[started.messages.length - 1].id;
      const reply = await env.core.reply(started.id, 'Here is the answer.');
      const poll = env.core.poll({ id: started.id, token: started.token, after: seen });
      assert.equal(poll.messages.length, 1);
      assert.equal(poll.messages[0].id, reply.id);
      assert.equal(poll.messages[0].from, 'owner');
      assert.equal(poll.messages[0].text, 'Here is the answer.');
    } finally {
      await env.cleanup();
    }
  });

  test('an unknown after id returns the whole transcript (the client dedupes)', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'question' });
      const poll = env.core.poll({ id: started.id, token: started.token, after: 'not-a-real-id' });
      assert.equal(poll.messages.length, started.messages.length);
    } finally {
      await env.cleanup();
    }
  });
});

describe('tokens', () => {
  test('the raw token is never written to disk; only its SHA-256 hash is', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'secret check' });
      const raw = await readFile(join(env.dataDir, 'chat.json'), 'utf8');
      assert.equal(raw.includes(started.token), false, 'raw token must not be in chat.json');
      assert.ok(raw.includes(hashToken(started.token)), 'the hash is stored');
    } finally {
      await env.cleanup();
    }
  });

  test('a wrong token, or an unknown conversation, is 403 for send, poll and identify', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'hi' });
      const wrong = 'x'.repeat(43);
      const checks = [
        env.core.send({ id: started.id, token: wrong, text: 'hey' }),
        env.core.identify({ id: started.id, token: wrong, email: 'a@example.com' }),
      ];
      for (const p of checks) await assert.rejects(p, (err) => err.status === 403 && err.code === 'forbidden');
      assert.throws(() => env.core.poll({ id: started.id, token: wrong }), (err) => err.status === 403);
      assert.throws(() => env.core.poll({ id: 'no-such-id', token: started.token }), (err) => err.status === 403);
      assert.throws(() => env.core.poll({ id: started.id }), (err) => err.status === 403);
    } finally {
      await env.cleanup();
    }
  });
});

describe('owner notifications', () => {
  test('a new chat emails the owner once; a burst of messages sends no more email', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'first' });
      assert.equal(env.mailer.sent.length, 1);
      assert.deepEqual(env.mailer.sent[0].to, ['owner@example.com']);
      for (let i = 0; i < 5; i += 1) {
        env.advance(30_000);
        await env.core.send({ id: started.id, token: started.token, text: `burst ${i}` });
      }
      assert.equal(env.mailer.sent.length, 1);
    } finally {
      await env.cleanup();
    }
  });

  test('a visitor who writes after 10+ minutes of silence triggers one more email, then the debounce holds', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'first' });
      env.advance(SILENCE_MS + MIN);
      await env.core.send({ id: started.id, token: started.token, text: 'I am back' });
      assert.equal(env.mailer.sent.length, 2);
      assert.match(env.mailer.sent[1].subject, /resumed/);

      env.advance(MIN);
      await env.core.send({ id: started.id, token: started.token, text: 'still here' });
      assert.equal(env.mailer.sent.length, 2, 'no email inside the 10-minute gap');
    } finally {
      await env.cleanup();
    }
  });

  test('owner emails escape visitor text and show the visitor email as a mailto link', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      await env.core.start({ text: '<img src=x onerror=alert(1)>', name: '<b>Eve</b>', email: 'eve@example.com' });
      const mail = env.mailer.sent[0];
      assert.ok(!mail.html.includes('<img'), 'no raw tag from the visitor');
      assert.ok(mail.html.includes('&lt;img'));
      assert.ok(mail.html.includes('href="mailto:eve@example.com"'));
      assert.ok(!/[\r\n]/.test(mail.subject), 'subject is one line');
    } finally {
      await env.cleanup();
    }
  });

  test('a failing mailer is logged by error code and does not fail the visitor request', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      env.mailer.failAll = true;
      const out = await env.core.start({ text: 'hello there' });
      assert.ok(out.id);
      assert.ok(env.log.lines.some((l) => l.level === 'error' && /Chat owner email failed/.test(l.msg)));
    } finally {
      await env.cleanup();
    }
  });
});

describe('limits and lifecycle', () => {
  test('a conversation may send SENDS_PER_MINUTE messages a minute, then gets 429, and recovers after a minute', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'start' });
      // start() does not use a send slot, so SENDS_PER_MINUTE sends fit in the window.
      for (let i = 1; i <= SENDS_PER_MINUTE; i += 1) {
        await env.core.send({ id: started.id, token: started.token, text: `m${i}` });
      }
      await assert.rejects(
        env.core.send({ id: started.id, token: started.token, text: 'one too many' }),
        (err) => err.status === 429 && err.code === 'rate_limited',
      );
      env.advance(MIN + 1);
      await env.core.send({ id: started.id, token: started.token, text: 'after the minute' });
    } finally {
      await env.cleanup();
    }
  });

  test('visitor text over 2000 characters is refused, not cut', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      await assert.rejects(env.core.start({ text: 'a'.repeat(2001) }), (err) => err.status === 400);
      const ok = await env.core.start({ text: 'a'.repeat(2000) });
      assert.equal(ok.messages.find((m) => m.from === 'visitor').text.length, 2000);
    } finally {
      await env.cleanup();
    }
  });

  test('a conversation keeps at most 200 messages (the oldest go first)', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'm0' });
      // Spread the sends over minutes so the per-minute limit never applies.
      for (let i = 1; i < 205; i += 1) {
        if (i % 15 === 0) env.advance(MIN + 1);
        await env.core.send({ id: started.id, token: started.token, text: `m${i}` });
      }
      const all = env.core.poll({ id: started.id, token: started.token });
      assert.equal(all.messages.length, 200);
      assert.equal(all.messages[all.messages.length - 1].text, 'm204');
    } finally {
      await env.cleanup();
    }
  });

  test('a closed conversation reopens when the visitor writes; an owner reply to a closed one is 409', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'hi' });
      const [conv] = env.core.listConversations({ status: 'all' });
      await env.core.setStatus(conv.id, 'closed');
      await assert.rejects(env.core.reply(conv.id, 'hello?'), (err) => err.status === 409);
      const out = await env.core.send({ id: started.id, token: started.token, text: 'back again' });
      assert.equal(out.status, 'open');
    } finally {
      await env.cleanup();
    }
  });

  test('open conversations idle for over 30 days are closed by prune, then pruned once closed for 180 days', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      await env.core.start({ text: 'left open' });
      env.advance(IDLE_CLOSE_MS + MIN);
      assert.equal(await env.core.prune(), 0);
      const [conv] = env.core.listConversations({ status: 'all' });
      assert.equal(conv.status, 'closed');
      env.advance(PRUNE_AFTER_MS - IDLE_CLOSE_MS + MIN);
      assert.equal(await env.core.prune(), 1);
      assert.equal(env.core.listConversations({ status: 'all' }).length, 0);
    } finally {
      await env.cleanup();
    }
  });

  test('when open conversations reach the cap, start is refused with 503 and the owner is not emailed', async () => {
    const env = await setup({ askEmailAfter: 0 }, { maxOpenConversations: 2 });
    try {
      await env.core.start({ text: 'one' });
      await env.core.start({ text: 'two' });
      assert.equal(env.mailer.sent.length, 2);
      await assert.rejects(env.core.start({ text: 'three' }), (err) => err.status === 503 && err.code === 'chat_busy');
      assert.equal(env.mailer.sent.length, 2);
      assert.equal(env.core.listConversations({ status: 'all' }).length, 2);
      // Closing one frees a slot.
      const [first] = env.core.listConversations({ status: 'all' });
      await env.core.setStatus(first.id, 'closed');
      await env.core.start({ text: 'four' });
      assert.equal(env.mailer.sent.length, 3);
    } finally {
      await env.cleanup();
    }
  });

  test('closed conversations older than 180 days are pruned; open ones are kept', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      await env.core.start({ text: 'old and closed' });
      const [conv] = env.core.listConversations({ status: 'all' });
      await env.core.setStatus(conv.id, 'closed');
      env.advance(PRUNE_AFTER_MS + MIN);
      await env.core.start({ text: 'still open' });
      assert.equal(await env.core.prune(), 1);
      const left = env.core.listConversations({ status: 'all' });
      assert.equal(left.length, 1);
      assert.equal(left[0].status, 'open');
    } finally {
      await env.cleanup();
    }
  });
});

describe('CRM inbox operations', () => {
  test('opening a conversation marks visitor messages read; a new visitor message makes it unread again', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const started = await env.core.start({ text: 'one' });
      let [row] = env.core.listConversations({ status: 'all' });
      assert.equal(row.unread, 1);
      await env.core.getConversation(started.id);
      [row] = env.core.listConversations({ status: 'all' });
      assert.equal(row.unread, 0);
      env.advance(MIN);
      await env.core.send({ id: started.id, token: started.token, text: 'two' });
      [row] = env.core.listConversations({ status: 'all' });
      assert.equal(row.unread, 1);
    } finally {
      await env.cleanup();
    }
  });

  test('bot settings are validated: bad input is a 400 and leaves the saved settings alone', async () => {
    const env = await setup();
    try {
      await assert.rejects(env.core.saveSettings({ askEmailAfter: 99 }), (err) => err.status === 400);
      await assert.rejects(env.core.saveSettings({ rules: [{ keywords: [], answer: 'x' }] }), (err) => err.status === 400);
      await assert.rejects(
        env.core.saveSettings({ businessHours: { days: [1], start: '17:00', end: '09:00' } }),
        (err) => err.status === 400,
      );
      const saved = await env.core.saveSettings({
        greeting: 'Hello!',
        rules: [{ keywords: ['Refund'], answer: 'Refunds take 5 days.', active: true }],
      });
      assert.equal(saved.greeting, 'Hello!');
      assert.equal(saved.rules[0].keywords[0], 'Refund');
      assert.match(saved.rules[0].id, /^[a-z0-9-]{1,40}$/);
      assert.equal(env.core.getSettings().rules.length, 1);
    } finally {
      await env.cleanup();
    }
  });

  test('a list filter outside open, closed or all is refused', async () => {
    const env = await setup();
    try {
      assert.throws(() => env.core.listConversations({ status: 'deleted' }), (err) => err.status === 400);
    } finally {
      await env.cleanup();
    }
  });
});

describe('CAPTCHA check on start', () => {
  test('a failed check rejects the start and writes nothing: no conversation, no lead, no owner email', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      let leadCalls = 0;
      const recordEvent = env.leadStore.recordEvent;
      env.leadStore.recordEvent = async (...args) => { leadCalls += 1; return recordEvent(...args); };
      const failed = new ApiError(400, 'captcha_failed', 'The CAPTCHA check failed. Please try again.');
      await assert.rejects(
        env.core.start({ text: 'hello', email: 'cap@example.com', name: 'Cap' }, async () => { throw failed; }),
        (err) => err === failed && err.status === 400 && err.code === 'captcha_failed',
      );
      assert.equal(env.core.listConversations({ status: 'all' }).length, 0, 'no conversation stored');
      assert.equal(leadCalls, 0, 'no lead recorded');
      assert.equal(env.mailer.sent.length, 0, 'no owner email sent');
    } finally {
      await env.cleanup();
    }
  });

  test('a passing check lets the start succeed, and the check runs once', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      let calls = 0;
      const out = await env.core.start({ text: 'hello there' }, async () => { calls += 1; });
      assert.equal(calls, 1);
      assert.ok(out.id && out.token);
      assert.equal(env.core.listConversations({ status: 'all' }).length, 1);
      assert.equal(env.mailer.sent.length, 1);
    } finally {
      await env.cleanup();
    }
  });

  test('invalid input is refused before the check runs (empty text)', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      let calls = 0;
      await assert.rejects(env.core.start({ text: '   ' }, async () => { calls += 1; }), (err) => err.status === 400);
      assert.equal(calls, 0, 'check never called for invalid input');
      assert.equal(env.core.listConversations({ status: 'all' }).length, 0);
    } finally {
      await env.cleanup();
    }
  });

  test('with no check given (CAPTCHA off), start works as before', async () => {
    const env = await setup({ askEmailAfter: 0 });
    try {
      const out = await env.core.start({ text: 'no captcha here' });
      assert.ok(out.id && out.token);
      assert.equal(env.core.listConversations({ status: 'all' }).length, 1);
    } finally {
      await env.cleanup();
    }
  });
});

describe('model helpers', () => {
  test('renderOwnerChatEmail escapes and keeps the subject on one line', () => {
    const mail = renderOwnerChatEmail({ kind: 'new', name: 'A\r\nB <i>', email: 'a@example.com', text: '<script>x</script>' });
    assert.ok(!mail.subject.includes('\n') && !mail.subject.includes('\r'));
    assert.ok(mail.html.includes('&lt;script&gt;'));
    assert.ok(!mail.html.includes('<script>'));
  });

  test('settings reject a keyword longer than 40 characters and too many rules', () => {
    assert.throws(() => normalizeSettings({ rules: [{ keywords: ['x'.repeat(41)], answer: 'a' }] }), /40 characters/);
    const many = Array.from({ length: 51 }, () => ({ keywords: ['k'], answer: 'a' }));
    assert.throws(() => normalizeSettings({ rules: many }), /up to 50/);
  });
});
