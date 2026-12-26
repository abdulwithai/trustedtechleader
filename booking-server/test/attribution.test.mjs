import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBookingService, hashToken, notificationData } from '../src/bookings.mjs';
import { parseConfig } from '../src/config.mjs';
import { eventToData } from '../src/events.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createGoogleStore } from '../src/store-google.mjs';
import { renderOwnerEmail, renderSlack, SLACK_FIELD_MAX, SLACK_SECTION_MAX } from '../src/templates.mjs';
import { normalizeSource, parseStoredSource, sourceToJson, SOURCE_JSON_MAX, validateBookInput } from '../src/validate.mjs';
import { createFakeEmail, createFakeGoogle, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

const OWNER = 'owner@example.com';
const VISITOR = 'jane@example.com';
const SITE_URL = 'https://trustedtechleader.com';
const NOW = Date.parse('2026-12-01T00:00:00Z');
const START = '2026-12-07T14:00:00Z';
const NEXT_DAY = Date.parse('2026-12-08T14:00:00Z');
const KINDS = ['file', 'google'];

const SOURCE_BODY = {
  landing: '/services/seo/',
  referrer: 'https://www.google.com/search',
  bookFrom: '/industries/hvac/',
  utm: { source: 'newsletter', medium: 'email', campaign: 'spring-launch' },
  clickId: 'gclid',
  pages: ['/services/seo/', '/industries/hvac/', '/book/'],
};

/** Distinct values that must never reach visitor-facing output. */
const LEAK_SOURCE = {
  landing: '/marker-landing/',
  referrer: 'https://marker-ref.example/page',
  bookFrom: '/marker-from/',
  utm: { source: 'marker-src', campaign: 'marker-campaign' },
  clickId: 'msclkid',
  pages: ['/marker-landing/', '/marker-from/', '/book/'],
};
const LEAKS = ['marker', 'msclkid'];

const dirs = [];
after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

/** Service in either store mode, with fake email, Slack and (Google mode) fake calendar. */
async function makeService(kind) {
  const email = createFakeEmail();
  const slack = createFakeSlack();
  const log = createCapturingLog();
  const now = () => NOW;
  if (kind === 'file') {
    const dataDir = await mkdtemp(join(tmpdir(), 'ttl-attribution-'));
    dirs.push(dataDir);
    const config = parseConfig({ DATA_DIR: dataDir, OWNER_EMAIL: OWNER, OWNER_TIMEZONE: 'America/New_York', PUBLIC_SITE_URL: SITE_URL });
    const store = await createFileStore({ dataDir, now });
    const service = createBookingService({ config, store, email, slack, log, now });
    return { service, store, email, slack, google: null };
  }
  const google = createFakeGoogle({ calendarId: OWNER });
  const config = parseConfig({
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_REFRESH_TOKEN: 'refresh',
    OWNER_EMAIL: OWNER,
    OWNER_TIMEZONE: 'America/New_York',
    PUBLIC_SITE_URL: SITE_URL,
    BOOKING_CALENDAR_ID: OWNER,
    BUSY_CALENDAR_IDS: OWNER,
  });
  const store = createGoogleStore({ google, config, log, sleep: async () => {} });
  const service = createBookingService({ config, store, email, slack, log, now });
  return { service, store, email, slack, google };
}

function bookBody(extra = {}) {
  return {
    start: START,
    name: 'Jane',
    email: VISITOR,
    company: 'Acme & <Co>',
    website: 'https://acme.example',
    need: 'Help with costs',
    timezone: 'America/Chicago',
    ...extra,
  };
}

/** Books through the same validation the HTTP route uses. */
async function book(ctx, body) {
  const result = await ctx.service.book(validateBookInput(body));
  return { ...result, token: result.booking.manageUrl.split('#token=')[1] };
}

const attachmentTexts = (messages) => messages.flatMap((m) => (m.attachments ?? []).map((a) => Buffer.from(a.content, 'base64').toString('utf8')));

/** Asserts the origin lines for the owner email (text part). */
function assertOriginText(text) {
  assert.match(text, /^Origin:$/m);
  assert.match(text, /^Came from: https:\/\/www\.google\.com\/search$/m);
  assert.match(text, /^Landing page: \/services\/seo\/$/m);
  assert.match(text, /^Viewed: \/services\/seo\/ > \/industries\/hvac\/ > \/book\/$/m);
  assert.match(text, /^Campaign: newsletter \/ email \/ spring-launch$/m);
  assert.match(text, /^Click id: gclid$/m);
}

/** The origin section text from a Slack payload. */
function slackOrigin(message) {
  const block = message.blocks.find((b) => b.text?.text?.startsWith('*Origin*'));
  return block ? block.text.text : null;
}

// ---- validation ----------------------------------------------------------

test('validateBookInput keeps a valid source and normalizes it', () => {
  const out = validateBookInput({ ...bookBody(), source: SOURCE_BODY });
  assert.deepEqual(out.source, {
    landing: '/services/seo/',
    referrer: 'https://www.google.com/search',
    bookFrom: '/industries/hvac/',
    from: '',
    ref: '',
    utm: { source: 'newsletter', medium: 'email', campaign: 'spring-launch' },
    clickId: 'gclid',
    pages: ['/services/seo/', '/industries/hvac/', '/book/'],
  });
});

test('source is optional: without it the booking validates exactly as before', () => {
  const out = validateBookInput(bookBody());
  assert.equal('source' in out, false);
  assert.equal(out.name, 'Jane');
});

test('malformed source is dropped silently and never rejects the booking', () => {
  const bad = ['text', 42, null, [], ['/a/'], { clickId: 'evil', utm: 'x', pages: 'nope', landing: 42 }];
  for (const value of bad) {
    const out = validateBookInput({ ...bookBody(), source: value });
    assert.equal('source' in out, false, JSON.stringify(value));
    assert.equal(out.email, VISITOR);
  }
});

test('unknown keys are ignored and never stored', () => {
  const out = validateBookInput({
    ...bookBody(),
    source: { landing: '/a/', cookie: 'secret-cookie', utm: { source: 'a', secret: 'y' }, pages: ['/a/'], clickId: 'gclid' },
  });
  assert.deepEqual(out.source.utm, { source: 'a' });
  assert.equal(JSON.stringify(out.source).includes('secret'), false);
  assert.equal(out.source.landing, '/a/');
});

test('control characters and line breaks are stripped from attribution values', () => {
  const out = validateBookInput({ ...bookBody(), source: { landing: '/a\u0007/b\n/c', pages: ['/x/\r\n<!channel>'] } });
  assert.equal(out.source.landing, '/a/b /c');
  assert.equal(out.source.pages[0], '/x/ <!channel>');
});

test('attribution values are capped in length and page count', () => {
  const out = validateBookInput({
    ...bookBody(),
    source: {
      landing: 'x'.repeat(500),
      referrer: 'r'.repeat(500),
      utm: { source: 'y'.repeat(300), medium: 'm'.repeat(100) },
      pages: [...Array.from({ length: 15 }, (_, i) => `/p${i}/`), 'p'.repeat(500)],
    },
  });
  assert.equal(out.source.landing.length, 200);
  assert.equal(out.source.referrer.length, 200);
  assert.equal(out.source.utm.source.length, 100);
  assert.equal(out.source.utm.medium.length, 100);
  assert.equal(out.source.pages.length, 10);
  assert.equal(out.source.pages[0], '/p0/');
});

test('non-string pages are skipped and only whitelisted click ids are kept', () => {
  const out = validateBookInput({ ...bookBody(), source: { pages: [1, '/ok/', null, { a: 1 }], clickId: 'GCLID' } });
  assert.deepEqual(out.source.pages, ['/ok/']);
  assert.equal(out.source.clickId, '');
  const clicked = validateBookInput({ ...bookBody(), source: { clickId: 'msclkid' } });
  assert.equal(clicked.source.clickId, 'msclkid');
});

test('stored source: JSON string or object, invalid values give null', () => {
  const normalized = normalizeSource(SOURCE_BODY);
  assert.deepEqual(parseStoredSource(JSON.stringify(normalized)), normalized);
  assert.deepEqual(parseStoredSource(normalized), normalized);
  assert.equal(parseStoredSource('{not json'), null);
  assert.equal(parseStoredSource(undefined), null);
  assert.equal(parseStoredSource('"just a string"'), null);
});

test('sourceToJson always fits the Google limit, dropping the oldest pages first', () => {
  const huge = normalizeSource({
    landing: 'a'.repeat(200),
    referrer: 'r'.repeat(200),
    bookFrom: 'b'.repeat(200),
    utm: { source: 's'.repeat(100), medium: 'm'.repeat(100), campaign: 'c'.repeat(100), term: 't'.repeat(100), content: 'x'.repeat(100) },
    clickId: 'gclid',
    pages: Array.from({ length: 10 }, (_, i) => `/${i}/`.padEnd(200, 'p')),
  });
  const json = sourceToJson(huge);
  assert.ok(json.length <= SOURCE_JSON_MAX, `length ${json.length}`);
  assert.ok(json.length < 1024);
  const back = parseStoredSource(json);
  assert.equal(back.clickId, 'gclid');
  assert.ok(back.pages.length < 10);
});

test('sourceToJson keeps everything when it already fits', () => {
  const normalized = normalizeSource(SOURCE_BODY);
  assert.deepEqual(parseStoredSource(sourceToJson(normalized)), normalized);
});

// ---- persistence, both stores ---------------------------------------------

for (const kind of KINDS) {
  test(`${kind}: source is stored and read back through reschedule and cancel`, async () => {
    const ctx = await makeService(kind);
    const { token } = await book(ctx, bookBody({ source: SOURCE_BODY }));
    const expected = normalizeSource(SOURCE_BODY);
    const hash = hashToken(token);
    assert.deepEqual((await ctx.store.findByTokenHash(hash)).source, expected);

    await ctx.service.reschedule({ token, startMs: NEXT_DAY });
    assert.deepEqual((await ctx.store.findByTokenHash(hash)).source, expected, 'after reschedule');

    await ctx.service.cancel({ token, reason: '' });
    const cancelled = await ctx.store.findByTokenHash(hash);
    assert.equal(cancelled.status, 'cancelled');
    assert.deepEqual(cancelled.source, expected, 'after cancel');
  });

  test(`${kind}: a booking without source stores no source`, async () => {
    const ctx = await makeService(kind);
    const { token } = await book(ctx, bookBody());
    assert.equal((await ctx.store.findByTokenHash(hashToken(token))).source, null);
  });

  test(`${kind}: owner Slack and email show origin for booked, rescheduled and cancelled`, async () => {
    const ctx = await makeService(kind);
    const { token } = await book(ctx, bookBody({ source: SOURCE_BODY }));
    const ownerMail = () => ctx.email.sent.filter((m) => m.to === OWNER).at(-1);

    assertOriginText(ownerMail().text);
    assert.match(slackOrigin(ctx.slack.sent.at(-1)), /\*Came from:\* https:\/\/www\.google\.com\/search/);

    await ctx.service.reschedule({ token, startMs: NEXT_DAY });
    assertOriginText(ownerMail().text);
    assert.match(slackOrigin(ctx.slack.sent.at(-1)), /\*Click id:\* gclid/);

    await ctx.service.cancel({ token, reason: 'Changed plans' });
    assertOriginText(ownerMail().text);
    // Slack mrkdwn escapes ">" as "&gt;", which Slack displays as ">"
    assert.match(slackOrigin(ctx.slack.sent.at(-1)), /\*Viewed:\* \/services\/seo\/ &gt; \/industries\/hvac\/ &gt; \/book\/$/m);
  });

  test(`${kind}: attribution never reaches visitor emails, ICS, the event description or public responses`, async () => {
    const ctx = await makeService(kind);
    const result = await book(ctx, bookBody({ source: LEAK_SOURCE }));
    await ctx.service.reschedule({ token: result.token, startMs: NEXT_DAY });
    await ctx.service.cancel({ token: result.token, reason: 'Changed plans' });

    const visitorMessages = ctx.email.sent.filter((m) => m.to === VISITOR);
    assert.ok(visitorMessages.length >= 3, 'visitor got booked, rescheduled and cancelled emails');
    const visitorText = JSON.stringify(visitorMessages) + attachmentTexts(ctx.email.sent).join('\n');
    for (const leak of LEAKS) assert.equal(visitorText.includes(leak), false, `visitor output has ${leak}`);

    if (ctx.google) {
      for (const call of ctx.google.calls.filter((c) => c.op === 'insertEvent' || c.op === 'patchEvent')) {
        const description = call.body?.description ?? call.patch?.description ?? '';
        for (const leak of LEAKS) assert.equal(description.includes(leak), false, `event description has ${leak}`);
      }
      const stored = ctx.google.calls.find((c) => c.op === 'insertEvent').body.extendedProperties.private.ttlSource;
      assert.ok(stored.includes('marker-landing'), 'the owner-only private property does hold it');
    }

    const publicText = JSON.stringify(result) + JSON.stringify(await ctx.service.manage(result.token));
    for (const leak of LEAKS) assert.equal(publicText.includes(leak), false, `public response has ${leak}`);
  });

  test(`${kind}: a booking without source produces the same owner messages as before`, async () => {
    const ctx = await makeService(kind);
    await book(ctx, bookBody());
    const owner = ctx.email.sent.find((m) => m.to === OWNER);
    assert.equal(owner.text.includes('Origin'), false);
    assert.equal(owner.text.includes('Came from'), false);
    assert.equal(JSON.stringify(ctx.slack.sent.at(-1)).includes('Origin'), false);
    assert.equal(slackOrigin(ctx.slack.sent.at(-1)), null);
  });
}

test('google: a stored source is well under the 1024-character private property limit', async () => {
  const ctx = await makeService('google');
  const big = {
    landing: 'a'.repeat(200),
    referrer: 'https://example.com/' + 'r'.repeat(180),
    bookFrom: 'b'.repeat(200),
    utm: { source: 's'.repeat(100), medium: 'm'.repeat(100), campaign: 'c'.repeat(100), term: 't'.repeat(100), content: 'x'.repeat(100) },
    clickId: 'fbclid',
    pages: Array.from({ length: 10 }, (_, i) => `/${i}/`.padEnd(200, 'p')),
  };
  const { token } = await book(ctx, bookBody({ source: big }));
  const json = ctx.google.calls.find((c) => c.op === 'insertEvent').body.extendedProperties.private.ttlSource;
  assert.ok(json.length <= SOURCE_JSON_MAX, `length ${json.length}`);
  assert.ok(json.length < 1024);
  const record = await ctx.store.findByTokenHash(hashToken(token));
  assert.equal(record.source.clickId, 'fbclid');
});

// ---- owner message rendering ----------------------------------------------

test('hostile attribution values are escaped in Slack and the owner email', async () => {
  const ctx = await makeService('file');
  const hostile = {
    landing: '/x/<!channel>/',
    referrer: '*bold* <!channel> <http://evil|x>',
    utm: { campaign: '<img src=x onerror=alert(1)>&"' },
    clickId: 'gclid',
    pages: ['/<script>alert(1)</script>/', '/book/'],
  };
  await book(ctx, bookBody({ source: hostile }));
  const origin = slackOrigin(ctx.slack.sent.at(-1));
  assert.equal(origin.includes('<!channel>'), false);
  assert.equal(origin.includes('<http://evil|x>'), false);
  assert.ok(origin.includes('&lt;!channel&gt;'));
  assert.ok(origin.includes('&lt;http://evil|x&gt;'));

  const mail = ctx.email.sent.find((m) => m.to === OWNER);
  assert.equal(mail.html.includes('<script>'), false);
  assert.equal(mail.html.includes('<img'), false);
  assert.ok(mail.html.includes('&lt;script&gt;'));
  assert.ok(mail.html.includes('&lt;img src=x'));
});

test('origin blocks stay within Slack section and field limits at maximum size', () => {
  const source = normalizeSource({
    landing: 'l'.repeat(200),
    referrer: '&'.repeat(200),
    utm: { source: '<'.repeat(100), medium: '>'.repeat(100), campaign: '&'.repeat(100) },
    clickId: 'gclid',
    pages: Array.from({ length: 10 }, () => '<'.repeat(200)),
  });
  const d = notificationData(
    { id: 'x', startMs: Date.parse(START), endMs: Date.parse(START) + 1200000, name: 'Jane', email: VISITOR, source, timezone: 'America/Chicago' },
    { ownerTimezone: 'America/New_York', ownerName: 'Owner' },
  );
  const message = renderSlack('booked', d);
  for (const block of message.blocks) {
    if (block.text) assert.ok(block.text.text.length <= SLACK_SECTION_MAX, `section ${block.text.text.length}`);
    for (const field of block.fields ?? []) assert.ok(field.text.length <= SLACK_FIELD_MAX);
  }
  assert.ok(message.blocks.length <= 50);
  assert.ok(slackOrigin(message), 'origin block is present');
});

test('reminders never show origin', () => {
  const source = normalizeSource(SOURCE_BODY);
  const d = notificationData(
    { id: 'x', startMs: Date.parse(START), endMs: Date.parse(START) + 1200000, name: 'Jane', email: VISITOR, source, timezone: 'America/Chicago' },
    { ownerTimezone: 'America/New_York', ownerName: 'Owner' },
  );
  assert.equal(slackOrigin(renderSlack('reminder1', d)), null);
  assert.equal(renderOwnerEmail('reminder1', d).text.includes('Origin'), false);
});

test('a source with no referrer shows "Came from: Direct"', () => {
  const source = normalizeSource({ landing: '/services/seo/', pages: ['/services/seo/'] });
  const d = notificationData(
    { id: 'x', startMs: Date.parse(START), endMs: Date.parse(START) + 1200000, name: 'Jane', email: VISITOR, source, timezone: 'America/Chicago' },
    { ownerTimezone: 'America/New_York', ownerName: 'Owner' },
  );
  assert.match(renderOwnerEmail('booked', d).text, /^Came from: Direct$/m);
});

test('absent source leaves owner output identical to a source of null', () => {
  const base = { id: 'x', startMs: Date.parse(START), endMs: Date.parse(START) + 1200000, name: 'Jane', email: VISITOR, timezone: 'America/Chicago' };
  const ctx = { ownerTimezone: 'America/New_York', ownerName: 'Owner' };
  const without = notificationData(base, ctx);
  const withNull = notificationData({ ...base, source: null }, ctx);
  assert.deepEqual(renderSlack('booked', without), renderSlack('booked', withNull));
  assert.deepEqual(renderOwnerEmail('booked', without), renderOwnerEmail('booked', withNull));
});

test('eventToData reads ttlSource and tolerates missing or invalid values', () => {
  const ctx = { ownerTimezone: 'America/New_York', ownerName: 'Owner' };
  const event = {
    id: 'evt1',
    start: { dateTime: START },
    end: { dateTime: '2026-12-07T14:20:00Z' },
    attendees: [{ email: VISITOR, displayName: 'Jane' }],
    description: '',
  };
  const withSource = eventToData(
    { ...event, extendedProperties: { private: { ttlSource: sourceToJson(normalizeSource(SOURCE_BODY)) } } },
    ctx,
  );
  assert.equal(withSource.source.landing, '/services/seo/');
  assert.equal(withSource.source.clickId, 'gclid');
  assert.equal(eventToData(event, ctx).source, null);
  assert.equal(eventToData({ ...event, extendedProperties: { private: { ttlSource: '{broken' } } }, ctx).source, null);
});
