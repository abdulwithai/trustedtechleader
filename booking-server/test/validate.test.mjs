import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanText,
  isHoneypotTripped,
  isValidEmail,
  isValidTimezone,
  isValidToken,
  parseInstant,
  validateBookInput,
  validateCancelInput,
  validateManageInput,
  validateRescheduleInput,
  validateSlotsQuery,
} from '../src/validate.mjs';
import { ApiError, ValidationError } from '../src/errors.mjs';

const validBody = () => ({
  start: '2026-12-07T10:00:00Z',
  name: '  Jane Doe ',
  email: 'jane@example.com',
  company: 'Acme',
  website: 'https://acme.example',
  need: 'We need help with cloud costs.',
  timezone: 'Europe/Berlin',
});

test('validateBookInput accepts a complete body and trims text', () => {
  const out = validateBookInput(validBody());
  assert.equal(out.name, 'Jane Doe');
  assert.equal(out.startMs, Date.parse('2026-12-07T10:00:00Z'));
  assert.equal(out.company, 'Acme');
});

test('validateBookInput: company and website are optional', () => {
  const body = { ...validBody() };
  delete body.company;
  delete body.website;
  const out = validateBookInput(body);
  assert.equal(out.company, '');
  assert.equal(out.website, '');
});

test('validateBookInput rejects missing or overlong fields with ValidationError', () => {
  const cases = [
    [{ name: '' }, /name is required/],
    [{ name: 'x'.repeat(101) }, /name must be at most 100/],
    [{ email: 'not-an-email' }, /email must be a valid email/],
    [{ email: `${'a'.repeat(190)}@example.com` }, /email must be at most 200/],
    [{ company: 'c'.repeat(151) }, /company must be at most 150/],
    [{ website: 'w'.repeat(201) }, /website must be at most 200/],
    [{ need: '' }, /need is required/],
    [{ need: 'n'.repeat(1001) }, /need must be at most 1000/],
    [{ timezone: 'Mars/Olympus' }, /timezone must be a valid IANA timezone/],
    [{ start: '2026-12-07T10:00:00' }, /start must be an ISO 8601 date-time with a timezone/],
    [{ start: 'tomorrow' }, /start must be an ISO 8601/],
    [{ name: 42 }, /name must be a string/],
  ];
  for (const [patch, pattern] of cases) {
    assert.throws(() => validateBookInput({ ...validBody(), ...patch }), (err) => {
      assert.ok(err instanceof ValidationError, `expected ValidationError for ${JSON.stringify(patch)}`);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'invalid_input');
      assert.match(err.message, pattern);
      return true;
    });
  }
});

test('validateBookInput rejects non-object bodies', () => {
  assert.throws(() => validateBookInput([]), ValidationError);
  assert.throws(() => validateBookInput('hello'), ValidationError);
  assert.throws(() => validateBookInput(null), ValidationError);
});

test('honeypot: any non-empty hp is a bot, empty or missing is not', () => {
  assert.equal(isHoneypotTripped({ hp: 'http://spam.example' }), true);
  assert.equal(isHoneypotTripped({ hp: '  x ' }), true);
  assert.equal(isHoneypotTripped({ hp: '' }), false);
  assert.equal(isHoneypotTripped({ hp: '   ' }), false);
  assert.equal(isHoneypotTripped({}), false);
  assert.equal(isHoneypotTripped({ hp: null }), false);
});

test('email, timezone and token helpers', () => {
  assert.equal(isValidEmail('a@b.co'), true);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail('a b@c.de'), false);
  assert.equal(isValidEmail('"x"@c.de'), false);
  assert.equal(isValidTimezone('America/New_York'), true);
  assert.equal(isValidTimezone('Nope/Zone'), false);
  assert.equal(isValidTimezone(''), false);
  assert.equal(isValidTimezone(undefined), false);
  assert.equal(isValidToken('a'.repeat(43)), true);
  assert.equal(isValidToken('a'.repeat(42)), false);
  assert.equal(isValidToken('a'.repeat(42) + '!'), false);
});

test('parseInstant requires a timezone designator and a real instant', () => {
  assert.equal(parseInstant('2026-12-07T10:00:00.000Z'), Date.parse('2026-12-07T10:00:00Z'));
  assert.equal(parseInstant('2026-12-07T10:00:00+02:00'), Date.parse('2026-12-07T08:00:00Z'));
  assert.throws(() => parseInstant('2026-12-07T10:00:00'), ValidationError);
  assert.throws(() => parseInstant('2026-13-07T10:00:00Z'), ValidationError);
  assert.throws(() => parseInstant(12345), ValidationError);
});

test('validateSlotsQuery: inclusive day range, exclusive end, max 31 days', () => {
  const ok = validateSlotsQuery(new URLSearchParams('from=2026-12-01&to=2026-12-01'));
  assert.equal(ok.toMs - ok.fromMs, 86_400_000);

  const max = validateSlotsQuery(new URLSearchParams('from=2026-12-01&to=2026-12-31'));
  assert.equal((max.toMs - max.fromMs) / 86_400_000, 31);

  assert.throws(() => validateSlotsQuery(new URLSearchParams('from=2026-12-01&to=2027-01-01')), (err) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 400);
    assert.equal(err.code, 'range_too_large');
    return true;
  });
  assert.throws(() => validateSlotsQuery(new URLSearchParams('from=2026-12-05&to=2026-12-01')), /on or after from/);
  assert.throws(() => validateSlotsQuery(new URLSearchParams('from=2026-02-30&to=2026-03-01')), /not a real calendar date/);
  assert.throws(() => validateSlotsQuery(new URLSearchParams('from=2026-12-01')), /to must be a date/);
  assert.throws(() => validateSlotsQuery(new URLSearchParams('from=yesterday&to=2026-12-01')), /from must be a date/);
});

test('manage and cancel/reschedule input validation', () => {

  assert.deepEqual(validateCancelInput({ token: 't', reason: '  busy ' }), { token: 't', reason: 'busy' });
  assert.deepEqual(validateCancelInput({ token: 't' }), { token: 't', reason: '' });
  assert.throws(() => validateCancelInput({ token: '' }), /token is required/);
  assert.throws(() => validateCancelInput({ token: 't', reason: 'r'.repeat(501) }), /reason must be at most 500/);

  const r = validateRescheduleInput({ token: 't', start: '2026-12-08T09:00:00Z' });
  assert.equal(r.startMs, Date.parse('2026-12-08T09:00:00Z'));
  assert.throws(() => validateRescheduleInput({ token: 't', start: 'soon' }), ValidationError);
});

test('single-line fields collapse line breaks so they cannot inject headers or blocks', () => {
  const out = validateBookInput({ ...validBody(), name: 'Jane\r\nBcc: attacker@example.com', company: 'Acme\nInc', website: 'https://a.example\t/x' });
  assert.equal(out.name, 'Jane Bcc: attacker@example.com');
  assert.equal(out.company, 'Acme Inc');
  assert.equal(out.website, 'https://a.example /x');
  // The free-text need keeps its line breaks.
  assert.equal(validateBookInput({ ...validBody(), need: 'line one\nline two' }).need, 'line one\nline two');
});

test('validateManageInput requires a token in the body', () => {
  assert.deepEqual(validateManageInput({ token: ' abc ' }), { token: 'abc' });
  assert.throws(() => validateManageInput({}), /token is required/);
  assert.throws(() => validateManageInput('abc'), ValidationError);
});

test('cleanText strips control characters but keeps newlines and tabs', () => {
  assert.equal(cleanText('a\u0000b\u0007c\nd\te  '), 'abc\nd\te');
});
