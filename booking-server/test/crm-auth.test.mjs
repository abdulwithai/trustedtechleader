import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import {
  createLoginThrottle,
  createSessions,
  hashPassword,
  verifyPassword,
  DEFAULT_SESSION_TTL_MS,
  THROTTLE_GLOBAL,
} from '../src/crm/auth.mjs';

const SECRET = 'x'.repeat(32);

describe('password hashing', () => {
  test('hashPassword produces the scrypt$N$r$p$salt$hash format with N=2^17 and verifies only the right password', async () => {
    const hash = await hashPassword('correct horse battery');
    const parts = hash.split('$');
    assert.equal(parts.length, 6);
    assert.equal(parts[0], 'scrypt');
    assert.equal(parts[1], '131072');
    assert.equal(parts[2], '8');
    assert.equal(parts[3], '1');
    assert.equal(await verifyPassword('correct horse battery', hash), true);
    assert.equal(await verifyPassword('correct horse batterY', hash), false);
  });

  test('hashes made with the old N=16384 parameters still verify', async () => {
    const password = 'an older owner passphrase';
    const salt = randomBytes(16);
    const key = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const legacy = ['scrypt', 16384, 8, 1, salt.toString('base64'), key.toString('base64')].join('$');
    assert.equal(await verifyPassword(password, legacy), true);
    assert.equal(await verifyPassword('not the old passphrase', legacy), false);
  });

  test('two hashes of the same password differ (random salt)', async () => {
    const a = await hashPassword('same password here');
    const b = await hashPassword('same password here');
    assert.notEqual(a, b);
  });

  test('malformed or tampered hashes never verify and never throw', async () => {
    const hash = await hashPassword('another long password');
    const parts = hash.split('$');
    const tampered = [...parts.slice(0, 5), Buffer.alloc(64, 1).toString('base64')].join('$');
    assert.equal(await verifyPassword('another long password', tampered), false);
    for (const bad of ['', 'scrypt', 'bcrypt$1$2$3$4$5', 'scrypt$3$8$1$AAAA$AAAA', 'scrypt$16384$8$1$!!$!!', null, undefined]) {
      assert.equal(await verifyPassword('x', bad), false, `rejects ${String(bad)}`);
    }
    assert.equal(await verifyPassword(undefined, hash), false);
  });

  test('hashPassword rejects an empty password', async () => {
    await assert.rejects(hashPassword(''), TypeError);
  });
});

describe('session tokens', () => {
  test('issued tokens verify, have the v1 format, and expire', () => {
    let t = 1_000_000;
    const sessions = createSessions({ secret: SECRET, ttlMs: 60_000, now: () => t });
    const token = sessions.issue();
    assert.match(token, /^v1\.\d+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    assert.equal(sessions.verify(token), true);
    t += 59_999;
    assert.equal(sessions.verify(token), true);
    t += 2;
    assert.equal(sessions.verify(token), false, 'expired');
  });

  test('tokens signed with another secret are rejected', () => {
    const now = () => 1_000_000;
    const a = createSessions({ secret: SECRET, now }).issue();
    const b = createSessions({ secret: 'y'.repeat(32), now });
    assert.equal(b.verify(a), false);
  });

  test('tampered, malformed and missing values are rejected', () => {
    const now = () => 1_000_000;
    const sessions = createSessions({ secret: SECRET, now });
    const token = sessions.issue();
    const [v, exp, nonce, sig] = token.split('.');
    assert.equal(sessions.verify(`${v}.${Number(exp) + 999_999_999}.${nonce}.${sig}`), false, 'extended expiry');
    assert.equal(sessions.verify(`${v}.${exp}.${nonce}x.${sig}`), false, 'changed nonce');
    assert.equal(sessions.verify(`v2.${exp}.${nonce}.${sig}`), false, 'wrong version');
    assert.equal(sessions.verify(`${v}.${exp}.${nonce}`), false, 'missing signature');
    assert.equal(sessions.verify(`${v}.${exp}.${nonce}.${sig.slice(0, -2)}`), false, 'short signature');
    assert.equal(sessions.verify(''), false);
    assert.equal(sessions.verify(undefined), false);
    assert.equal(sessions.verify('a'.repeat(300)), false);
  });

  test('a revoked token stops verifying, and other tokens are unaffected', () => {
    const now = () => 1_000_000;
    const sessions = createSessions({ secret: SECRET, now });
    const copied = sessions.issue();
    const other = sessions.issue();
    assert.equal(sessions.revoke(copied), true);
    assert.equal(sessions.verify(copied), false, 'a copied token is dead after logout');
    assert.equal(sessions.verify(other), true);
  });

  test('revoke ignores values that are not correctly signed tokens', () => {
    const sessions = createSessions({ secret: SECRET, now: () => 1_000_000 });
    assert.equal(sessions.revoke(undefined), false);
    assert.equal(sessions.revoke('v1.9999999.abc.def'), false);
    const forged = sessions.issue().replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    assert.equal(sessions.revoke(forged), false);
  });

  test('default TTL is 12 hours', () => {
    assert.equal(DEFAULT_SESSION_TTL_MS, 12 * 60 * 60 * 1000);
  });

  test('a secret shorter than 32 characters is refused', () => {
    assert.throws(() => createSessions({ secret: 'short' }), /at least 32/);
    assert.throws(() => createSessions({ secret: undefined }), /at least 32/);
  });
});

describe('login throttle', () => {
  /** Runs one attempt that fails (the password check is simulated). */
  const failOnce = (throttle, ip) => {
    const a = throttle.attempt(ip);
    assert.equal(a.allowed, true, `attempt from ${ip} allowed`);
    a.finish(false);
  };

  test('blocks an IP after 5 failures in the window, but not other IPs', () => {
    let t = 0;
    const throttle = createLoginThrottle({ now: () => t });
    for (let i = 0; i < 5; i++) failOnce(throttle, '1.1.1.1');
    const blocked = throttle.attempt('1.1.1.1');
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 900);
    assert.equal(throttle.attempt('2.2.2.2').allowed, true);
  });

  test('attempts in flight count: the 6th of 6 parallel attempts from one IP is refused before any password check', () => {
    const throttle = createLoginThrottle({ now: () => 0 });
    const inFlight = [];
    for (let i = 0; i < 5; i++) inFlight.push(throttle.attempt('p'));
    assert.ok(inFlight.every((a) => a.allowed), 'five reservations granted');
    assert.equal(throttle.attempt('p').allowed, false, 'sixth is refused while five are still unresolved');
    inFlight.forEach((a) => a.finish(false));
    assert.equal(throttle.attempt('p').allowed, false, 'the five failures are recorded');
  });

  test('the block lifts when the window passes', () => {
    let t = 0;
    const throttle = createLoginThrottle({ now: () => t });
    for (let i = 0; i < 5; i++) failOnce(throttle, 'a');
    assert.equal(throttle.attempt('a').allowed, false);
    t += 15 * 60 * 1000 + 1;
    assert.equal(throttle.attempt('a').allowed, true);
  });

  test(`a global cap of ${THROTTLE_GLOBAL} failures blocks every IP, and lifts with the window`, () => {
    let t = 0;
    const throttle = createLoginThrottle({ now: () => t });
    assert.equal(THROTTLE_GLOBAL, 100);
    for (let i = 0; i < THROTTLE_GLOBAL; i++) failOnce(throttle, `ip-${i}`);
    assert.equal(throttle.attempt('brand-new-ip').allowed, false);
    t += 15 * 60 * 1000 + 1;
    assert.equal(throttle.attempt('brand-new-ip').allowed, true);
  });

  test('successful logins do not count toward the global cap', () => {
    const throttle = createLoginThrottle({ now: () => 0 });
    for (let i = 0; i < THROTTLE_GLOBAL + 5; i++) {
      const a = throttle.attempt(`owner-${i}`);
      assert.equal(a.allowed, true);
      a.finish(true);
    }
    assert.equal(throttle.attempt('anyone').allowed, true);
  });

  test('a successful login clears that IP failure count', () => {
    const throttle = createLoginThrottle({ now: () => 0 });
    for (let i = 0; i < 4; i++) failOnce(throttle, 'c');
    const ok = throttle.attempt('c');
    assert.equal(ok.allowed, true);
    ok.finish(true);
    for (let i = 0; i < 4; i++) failOnce(throttle, 'c');
    assert.equal(throttle.attempt('c').allowed, true);
  });

  test('finish is idempotent: a second call does not count twice', () => {
    const throttle = createLoginThrottle({ now: () => 0 });
    const a = throttle.attempt('d');
    a.finish(false);
    a.finish(false);
    for (let i = 0; i < 4; i++) failOnce(throttle, 'd');
    assert.equal(throttle.attempt('d').allowed, false, 'five failures in total');
  });
});
