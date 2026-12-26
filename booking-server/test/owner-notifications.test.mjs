import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBookingService } from '../src/bookings.mjs';
import { parseConfig } from '../src/config.mjs';
import { createFileStore } from '../src/store-file.mjs';
import { createFakeEmail, createFakeSlack, createCapturingLog } from './support/fake-google.mjs';

const OWNER = 'owner@example.com';
const VISITOR = 'jane@example.com';
/** Owner-only zone: must never reach a visitor email, ICS file, /config or any API response. */
const LEAKS = ['Karachi', 'Pakistan', 'PKT', 'GMT+5'];

let dataDir;
before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'ttl-owner-notify-'));
});
after(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

/** Service in file mode with fake email and Slack. Monday 2026-12-07 09:00 New York is bookable. */
async function setup(env = {}) {
  const config = parseConfig({
    DATA_DIR: dataDir,
    OWNER_EMAIL: OWNER,
    OWNER_TIMEZONE: 'America/New_York',
    PUBLIC_SITE_URL: 'https://trustedtechleader.com',
    ...env,
  });
  let clock = Date.parse('2026-12-01T00:00:00Z');
  const store = await createFileStore({ dataDir: join(dataDir, String(Math.random())) });
  const email = createFakeEmail();
  const slack = createFakeSlack();
  const service = createBookingService({
    config,
    store,
    email,
    slack,
    log: createCapturingLog(),
    now: () => clock,
  });
  return { config, service, email, slack };
}

const bookInput = {
  startMs: Date.parse('2026-12-07T14:00:00Z'),
  name: 'Jane',
  email: VISITOR,
  company: 'Acme & <Co>',
  website: 'https://acme.example',
  need: 'Help with costs',
  timezone: 'America/Chicago',
};

/** Every outbound payload, as text: visitor emails, owner emails (text, html, subject), Slack and decoded ICS files. */
function allText(messages) {
  return messages.map((m) => {
    const attachments = (m.attachments ?? []).map((a) => Buffer.from(a.content, 'base64').toString('utf8'));
    return JSON.stringify({ text: m.text, html: m.html, subject: m.subject, attachments });
  }).join('\n');
}

test('owner-local zone appears in owner emails and Slack, and in no visitor email or ICS', async () => {
  const { service, email, slack } = await setup({ OWNER_LOCAL_TIMEZONE: 'Asia/Karachi' });
  const { booking } = await service.book(bookInput);
  const token = booking.manageUrl.split('#token=')[1];

  await service.reschedule({ token, startMs: Date.parse('2026-12-07T15:00:00Z') });
  await service.cancel({ token, reason: 'Budget moved' });

  const visitorMessages = email.sent.filter((m) => m.to === VISITOR);
  const ownerMessages = email.sent.filter((m) => m.to === OWNER);
  assert.ok(visitorMessages.length >= 3, 'visitor email for book, reschedule and cancel');
  assert.ok(ownerMessages.length >= 3, 'owner email for book, reschedule and cancel');

  for (const leak of LEAKS) {
    assert.ok(!allText(visitorMessages).includes(leak), `visitor email / ICS leaked "${leak}"`);
  }
  // Owner messages do show the local line.
  assert.ok(ownerMessages.every((m) => m.text.includes('Your local time')), 'owner emails show the local time');
  const slackText = JSON.stringify(slack.sent);
  assert.ok(slackText.includes('Your local time'), 'owner Slack shows the local time');
  assert.ok(slackText.includes('GMT+5'));
});

test('a cancellation tells the owner who cancelled, how to reach them, and why', async () => {
  const { service, email, slack } = await setup();
  const { booking } = await service.book(bookInput);
  const token = booking.manageUrl.split('#token=')[1];
  const before = email.sent.length;
  const slackBefore = slack.sent.length;

  await service.cancel({ token, reason: 'Found another vendor' });

  const ownerCancel = email.sent.slice(before).find((m) => m.to === OWNER);
  assert.ok(ownerCancel, 'owner is emailed');
  assert.match(ownerCancel.text, /^Email: jane@example\.com$/m);
  assert.match(ownerCancel.text, /^Company: Acme & <Co>$/m);
  assert.match(ownerCancel.text, /^Website: https:\/\/acme\.example$/m);
  assert.match(ownerCancel.text, /^Reason given: Found another vendor$/m);
  assert.match(ownerCancel.text, /^Customer: Monday, December 7, 2026 at 8:00 AM CST \(Central Time\)$/m);
  assert.match(ownerCancel.text, /^Eastern \(your hours\): Monday, December 7, 2026 at 9:00 AM EST$/m);

  const slackCancel = slack.sent[slackBefore];
  const fields = slackCancel.blocks[1].fields.map((f) => f.text).join('\n');
  assert.match(fields, /\*Email:\*\njane@example\.com/);
  assert.match(fields, /\*Company:\*\nAcme &amp; &lt;Co&gt;/);
  assert.match(JSON.stringify(slackCancel), /Reason given/);
});

test('a visitor email never carries the owner-local zone even when the owner local zone is set', async () => {
  const { service, email } = await setup({ OWNER_LOCAL_TIMEZONE: 'Asia/Karachi' });
  await service.book(bookInput);
  const visitor = email.sent.filter((m) => m.to === VISITOR);
  assert.ok(visitor.length >= 1);
  for (const leak of LEAKS) assert.ok(!allText(visitor).includes(leak), leak);
});

test('an invalid OWNER_LOCAL_TIMEZONE is ignored with a warning, not an error', () => {
  const config = parseConfig({ OWNER_LOCAL_TIMEZONE: 'Mars/Olympus' });
  assert.equal(config.owner.localTimezone, null);
  assert.equal(config.warnings.length, 1);
  assert.match(config.warnings[0], /OWNER_LOCAL_TIMEZONE "Mars\/Olympus" is not a valid IANA timezone/);
});

test('a valid OWNER_LOCAL_TIMEZONE has no warning; an unset one is silent', () => {
  assert.equal(parseConfig({ OWNER_LOCAL_TIMEZONE: 'Asia/Karachi' }).owner.localTimezone, 'Asia/Karachi');
  assert.equal(parseConfig({ OWNER_LOCAL_TIMEZONE: 'Asia/Karachi' }).warnings.length, 0);
  assert.equal(parseConfig({}).owner.localTimezone, null);
  assert.equal(parseConfig({ OWNER_LOCAL_TIMEZONE: '   ' }).owner.localTimezone, null);
});

test('with Zoho Calendar sync on, the owner email carries no .ics (the API creates the event) but the visitor keeps theirs', async () => {
  const { config, service, email } = await setup();
  config.zohoCalendar = { ...(config.zohoCalendar ?? {}), enabled: true };
  await service.book(bookInput);
  const visitor = email.sent.find((m) => m.to === VISITOR);
  const owner = email.sent.find((m) => m.to === OWNER);
  assert.equal(visitor.attachments?.length, 1, 'visitor still gets the calendar invite');
  assert.ok(!owner.attachments || owner.attachments.length === 0, 'owner copy would duplicate the Zoho API event');
});

test('without Zoho Calendar sync, the owner email still carries its .ics', async () => {
  const { service, email } = await setup();
  await service.book(bookInput);
  const owner = email.sent.find((m) => m.to === OWNER);
  assert.equal(owner.attachments?.length, 1);
});
