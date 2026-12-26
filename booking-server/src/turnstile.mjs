/**
 * Cloudflare Turnstile server-side check (siteverify). Only used when TURNSTILE_SITE_KEY and
 * TURNSTILE_SECRET_KEY are both set. The secret and the token are never logged or put in errors.
 */

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Error codes that mean the server's own setup is wrong or Cloudflare failed. These are "unavailable"
 * (fail closed, 503), not "the visitor's check was bad".
 */
const SERVER_SIDE_CODES = new Set(['internal-error', 'missing-input-secret', 'invalid-input-secret']);

/**
 * @param {{ secretKey: string, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 * @returns {{ verify: (token: string, remoteIp?: string) => Promise<{ ok: true } | { ok: false, reason: 'invalid' | 'unavailable' }> }}
 */
export function createTurnstileVerifier({ secretKey, fetchImpl = fetch, timeoutMs = 5000 }) {
  return {
    /**
     * Checks one token. Single-use on Cloudflare's side. Never throws.
     * @param {string} token
     * @param {string} [remoteIp] client IP, optional; "unknown" is skipped
     */
    async verify(token, remoteIp) {
      const form = new URLSearchParams({ secret: secretKey, response: token });
      if (remoteIp && remoteIp !== 'unknown') form.set('remoteip', remoteIp);
      let data;
      try {
        const res = await fetchImpl(SITEVERIFY_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: form,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return { ok: false, reason: 'unavailable' };
        data = await res.json();
      } catch {
        // Network error, timeout, or a body that is not JSON.
        return { ok: false, reason: 'unavailable' };
      }
      if (data && data.success === true) return { ok: true };
      const codes = Array.isArray(data?.['error-codes']) ? data['error-codes'] : [];
      if (codes.some((code) => SERVER_SIDE_CODES.has(code))) return { ok: false, reason: 'unavailable' };
      return { ok: false, reason: 'invalid' };
    },
  };
}
