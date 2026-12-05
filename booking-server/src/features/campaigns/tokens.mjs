import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Unsubscribe tokens carry no personal data: `<id>.<hmac>`. The id is random and maps to the email in the store.
 * The HMAC (keyed with the store secret, with a fixed label) stops anyone forging or guessing a token.
 */

const ID_RE = /^[A-Za-z0-9_-]{16}$/;
const TOKEN_RE = /^([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/;
const LABEL = 'campaigns-unsubscribe-v1:';

/** @param {string} secretBase64 @param {string} id */
function mac(secretBase64, id) {
  return createHmac('sha256', Buffer.from(secretBase64, 'base64')).update(LABEL + id).digest('base64url');
}

/** New random id: 16 url-safe characters (96 bits). */
export function newTokenId() {
  return randomBytes(12).toString('base64url');
}

/** @param {string} secretBase64 @param {string} id */
export function signToken(secretBase64, id) {
  if (!ID_RE.test(id)) throw new Error('bad token id');
  return `${id}.${mac(secretBase64, id)}`;
}

/**
 * The id when the token is well formed and its HMAC matches; otherwise null. Constant-time comparison.
 * @param {string} secretBase64
 * @param {unknown} token
 * @returns {string | null}
 */
export function verifyToken(secretBase64, token) {
  if (typeof token !== 'string' || token.length > 100) return null;
  const match = TOKEN_RE.exec(token);
  if (!match) return null;
  const [, id, sig] = match;
  const expected = Buffer.from(mac(secretBase64, id));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return id;
}
