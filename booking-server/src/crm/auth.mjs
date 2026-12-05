import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

/**
 * CRM authentication: scrypt password hashes, HMAC session tokens with server-side revocation, and a login throttle.
 */

const scrypt = promisify(scryptCb);

// New hashes use N=2^17 (about 128 MiB of scrypt memory). Older N=16384 hashes still verify.
const HASH = { N: 131072, r: 8, p: 1, keyLen: 64, saltLen: 16 };
const SCRYPT_MAXMEM = 256 * 1024 * 1024;
const MIN_SECRET_LENGTH = 32;
const TOKEN_VERSION = 'v1';
export const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
export const THROTTLE_PER_IP = 5;
export const THROTTLE_GLOBAL = 100;

/**
 * Hashes a password. Output: 'scrypt$N$r$p$saltB64$hashB64'.
 * @param {string} password
 * @returns {Promise<string>}
 */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) throw new TypeError('password must be a non-empty string');
  const salt = randomBytes(HASH.saltLen);
  const key = await scrypt(password, salt, HASH.keyLen, { N: HASH.N, r: HASH.r, p: HASH.p, maxmem: SCRYPT_MAXMEM });
  return ['scrypt', HASH.N, HASH.r, HASH.p, salt.toString('base64'), key.toString('base64')].join('$');
}

/**
 * Checks a password against a stored hash. Returns false for any malformed hash.
 * @param {string} password
 * @param {string} stored
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(password, stored) {
  try {
    if (typeof password !== 'string' || typeof stored !== 'string') return false;
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [N, r, p] = [parts[1], parts[2], parts[3]].map((v) => (/^\d{1,7}$/.test(v) ? Number(v) : NaN));
    if (!(N >= 2 && N <= 2 ** 20 && (N & (N - 1)) === 0)) return false;
    if (!(r >= 1 && r <= 32 && p >= 1 && p <= 16)) return false;
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (salt.length < 8 || expected.length < 16 || expected.length > 128) return false;
    const actual = await scrypt(password, salt, expected.length, { N, r, p, maxmem: SCRYPT_MAXMEM });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/**
 * Signed session tokens: 'v1.<expiryMs>.<nonce>.<sigB64url>', HMAC-SHA256 over the first three parts.
 * Logout revokes the presented token in memory until its expiry. Revocations are lost on restart, and
 * changing the secret signs everyone out.
 * @param {{ secret: string, ttlMs?: number, now?: () => number }} options
 */
export function createSessions({ secret, ttlMs = DEFAULT_SESSION_TTL_MS, now = () => Date.now() }) {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`CRM session secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  const sign = (/** @type {string} */ payload) => createHmac('sha256', secret).update(payload).digest('base64url');
  /** @type {Map<string, number>} signature -> expiry ms. Entries are pruned once the token would have expired. */
  const revoked = new Map();

  /** Checks the format and signature only. Returns { sig, expiry } or null. */
  function parseSigned(/** @type {unknown} */ value) {
    if (typeof value !== 'string' || value.length > 256) return null;
    const parts = value.split('.');
    if (parts.length !== 4 || parts[0] !== TOKEN_VERSION || !/^\d{1,15}$/.test(parts[1])) return null;
    const expected = Buffer.from(sign(parts.slice(0, 3).join('.')));
    const actual = Buffer.from(parts[3]);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    return { sig: parts[3], expiry: Number(parts[1]) };
  }

  return {
    /** @returns {string} cookie value */
    issue() {
      const payload = `${TOKEN_VERSION}.${now() + ttlMs}.${randomBytes(18).toString('base64url')}`;
      return `${payload}.${sign(payload)}`;
    },
    /** @param {unknown} value @returns {boolean} */
    verify(value) {
      const parsed = parseSigned(value);
      if (!parsed) return false;
      const t = now();
      for (const [sig, expiry] of revoked) if (expiry <= t) revoked.delete(sig);
      return parsed.expiry > t && !revoked.has(parsed.sig);
    },
    /**
     * Revokes a token so it stops verifying before its expiry. Only well-formed, correctly signed tokens are stored.
     * @param {unknown} value
     * @returns {boolean} true when a valid token was revoked
     */
    revoke(value) {
      const parsed = parseSigned(value);
      if (!parsed) return false;
      const t = now();
      for (const [sig, expiry] of revoked) if (expiry <= t) revoked.delete(sig);
      if (parsed.expiry > t) revoked.set(parsed.sig, parsed.expiry);
      return true;
    },
  };
}

/**
 * Login throttle: at most THROTTLE_PER_IP failures per IP and THROTTLE_GLOBAL failures overall per window.
 * attempt() reserves a slot before the password is checked, so parallel requests are counted together.
 * Call finish(ok) when the check is done: a failure stays counted, and a success clears that IP's count.
 * @param {{ now?: () => number, windowMs?: number, perIpMax?: number, globalMax?: number }} [options]
 */
export function createLoginThrottle({
  now = () => Date.now(),
  windowMs = THROTTLE_WINDOW_MS,
  perIpMax = THROTTLE_PER_IP,
  globalMax = THROTTLE_GLOBAL,
} = {}) {
  /** @type {Map<string, number[]>} */
  const perIp = new Map();
  /** @type {number[]} */
  let global = [];
  const recent = (/** @type {number[]} */ list, /** @type {number} */ t) => list.filter((ts) => t - ts < windowMs);
  const retryAfter = (/** @type {number[]} */ list, /** @type {number} */ t) =>
    Math.max(1, Math.ceil((windowMs - (t - list[0])) / 1000));
  const denied = (/** @type {number} */ retryAfterSeconds) => ({ allowed: false, retryAfterSeconds, finish() {} });

  return {
    /**
     * @param {string} ip
     * @returns {{ allowed: boolean, retryAfterSeconds: number, finish: (ok: boolean) => void }}
     */
    attempt(ip) {
      const t = now();
      global = recent(global, t);
      const list = recent(perIp.get(ip) ?? [], t);
      perIp.set(ip, list);
      if (global.length >= globalMax) return denied(retryAfter(global, t));
      if (list.length >= perIpMax) return denied(retryAfter(list, t));
      if (perIp.size > 1000) {
        for (const [key, entries] of perIp) if (!recent(entries, t).length) perIp.delete(key);
        perIp.set(ip, list);
      }
      global.push(t);
      list.push(t);
      let settled = false;
      return {
        allowed: true,
        retryAfterSeconds: 0,
        finish(ok) {
          if (settled) return;
          settled = true;
          if (!ok) return;
          // Success: drop this attempt from the global count and clear the IP's failures.
          const index = global.indexOf(t);
          if (index >= 0) global.splice(index, 1);
          perIp.delete(ip);
        },
      };
    },
  };
}
