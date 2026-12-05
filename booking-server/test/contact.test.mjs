import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.mjs';
import { parseConfig } from '../src/config.mjs';
import { createLogger } from '../src/logger.mjs';
import { validateContactInput, renderContactSlack, renderContactEmail } from '../src/contact.mjs';

test('contact email shows the visitor address as a mailto link and never promises a reply', () => {
  const mail = renderContactEmail({ name: 'Jane Doe', email: 'jane@example.com', phone: '', company: '', message: 'Hello there' });
  assert.match(mail.text, /^Email them at jane@example\.com$/m);
  assert.ok(mail.html.includes('href="mailto:jane@example.com"'));
  assert.doesNotMatch(mail.text + mail.html, /reply/i);
  assert.match(mail.subject, /Jane Doe/);
});

// No Slack webhook is reached: every Slack send is a fake that records its payload.
const config = parseConfig({ ALLOWED_ORIGINS: 'https://trustedtechleader.com' });
const silent = createLogger({ level: 'error', write: () => {} });
const generous = { writes: { max: 1000, windowMs: 60_000 } };

/** Builds a server around a fake Slack notifier. */
function makeSlack({ configured = true, fail = false } = {}) {
  const sent = [];
  return {
    sent,
    slack: {
      configured,
      send: async (payload) => {
        if (fail) throw new Error('Slack responded with HTTP 500 for https://hooks.slack.com/services/SECRET');
        sent.push(payload);
        return { ok: true };
      },
    },
  };
}

async function withServer(slack, fn) {
  const server = createServer({ config, service: {}, log: silent, limits: generous, slack });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}/api/booking/contact`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const valid = () => ({
  name: 'Dana Example',
  email: 'dana@example.com',
  phone: '+1 555 0100',
  company: 'Example Plumbing',
  message: 'We need more local leads for our plumbing business.',
  consent: true,
  hp: '',
});

const post = (url, body) => fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

test('valid submission sends exactly one Slack payload with the visitor values escaped', async () => {
  const { sent, slack } = makeSlack();
  await withServer(slack, async (url) => {
    const res = await post(url, valid());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });
  assert.equal(sent.length, 1);
  const [payload] = sent;
  assert.match(payload.text, /New contact form message from Dana Example/);
  assert.match(payload.blocks[0].text.text, /:incoming_envelope: New contact form message: \*Dana Example\* \(Example Plumbing\)/);
  const all = JSON.stringify(payload);
  for (const value of ['dana@example.com', '+1 555 0100', 'Example Plumbing', 'We need more local leads']) {
    assert.ok(all.includes(value), `payload includes ${value}`);
  }
  assert.ok(!all.includes('"hp"'), 'the honeypot field is never sent');
});

test('invalid email is a 400 invalid_input and nothing is sent', async () => {
  const { sent, slack } = makeSlack();
  await withServer(slack, async (url) => {
    const res = await post(url, { ...valid(), email: 'not-an-email' });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'invalid_input');
    assert.match(body.message, /email/);
  });
  assert.equal(sent.length, 0);
});

test('consent false is a 400 and nothing is sent', async () => {
  const { sent, slack } = makeSlack();
  await withServer(slack, async (url) => {
    const res = await post(url, { ...valid(), consent: false });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'invalid_input');
  });
  assert.equal(sent.length, 0);
});

test('a string "true" does not count as consent', () => {
  assert.throws(() => validateContactInput({ ...valid(), consent: 'true' }), /consent is required/);
});

test('honeypot returns 200 ok and never sends to Slack', async () => {
  const { sent, slack } = makeSlack();
  await withServer(slack, async (url) => {
    const res = await post(url, { ...valid(), hp: 'spam' });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });
  assert.equal(sent.length, 0);
});

test('Slack not configured is a 503 contact_unavailable', async () => {
  const { sent, slack } = makeSlack({ configured: false });
  await withServer(slack, async (url) => {
    const res = await post(url, valid());
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error, 'contact_unavailable');
    assert.equal(body.message, 'The contact form is temporarily unavailable. Please email us instead.');
  });
  assert.equal(sent.length, 0);
});

test('Slack send rejecting is a 502 contact_failed, and the webhook URL is not echoed', async () => {
  const { slack } = makeSlack({ fail: true });
  await withServer(slack, async (url) => {
    const res = await post(url, valid());
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.ok(text.includes('contact_failed'));
    assert.ok(!text.includes('hooks.slack.com'));
    assert.ok(!text.includes('SECRET'));
  });
});

test('Slack mrkdwn injection is neutralised', () => {
  const data = validateContactInput({
    ...valid(),
    name: 'Eve <!channel>',
    company: '<http://x|y>',
    message: '<!channel> *bold* <http://x|y> <!here> & more text here',
  });
  const payload = renderContactSlack(data);
  const all = JSON.stringify(payload);
  assert.ok(!all.includes('<!channel>'), 'no raw channel mention');
  assert.ok(!all.includes('<!here>'), 'no raw here mention');
  assert.ok(!all.includes('<http'), 'no raw link');
  assert.ok(all.includes('&lt;!channel&gt;'));
  assert.ok(all.includes('&lt;http://x|y&gt;'));
  assert.ok(all.includes('&amp; more'));
});

test('validation covers length limits and rejects non-strings', () => {
  assert.throws(() => validateContactInput({ ...valid(), name: 'A' }), /name must be at least 2/);
  assert.throws(() => validateContactInput({ ...valid(), name: 'x'.repeat(101) }), /name must be at most 100/);
  assert.throws(() => validateContactInput({ ...valid(), message: 'short' }), /message must be at least 10/);
  assert.throws(() => validateContactInput({ ...valid(), message: 'x'.repeat(2001) }), /message must be at most 2000/);
  assert.throws(() => validateContactInput({ ...valid(), phone: '1'.repeat(41) }), /phone must be at most 40/);
  assert.throws(() => validateContactInput({ ...valid(), company: 'c'.repeat(121) }), /company must be at most 120/);
  assert.throws(() => validateContactInput({ ...valid(), email: `${'a'.repeat(250)}@b.co` }), /email must be at most 254/);
  assert.throws(() => validateContactInput({ ...valid(), name: 42 }), /name must be a string/);
  assert.throws(() => validateContactInput(['not', 'an', 'object']), /JSON object/);
});

test('optional fields may be omitted and control characters are removed', () => {
  const data = validateContactInput({
    name: 'Sam\u0007 Lee',
    email: 'sam@example.com',
    message: 'Hello there,\u0000 we would like a quote.',
    consent: true,
  });
  assert.equal(data.name, 'Sam Lee', 'bell character removed');
  assert.equal(data.phone, '');
  assert.equal(data.company, '');
  assert.ok(!data.message.includes('\u0000'));
});
