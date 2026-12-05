/**
 * Zoho OAuth access tokens, minted from a long-lived refresh token (self client flow).
 * Generic on purpose: used by the Zoho Mail sender now and by a Zoho Calendar sync later.
 *
 * - The token is cached until 60 seconds before Zoho's expires_in, then refreshed.
 * - Concurrent callers share one refresh request (single flight).
 * - Zoho can answer HTTP 200 with {"error": "invalid_code"} etc.; that is a failure.
 * - Errors carry the HTTP status or Zoho's short error code only, never the token,
 *   client secret or refresh token.
 *
 * @param {{
 *   clientId: string, clientSecret: string, refreshToken: string,
 *   accountsUrl?: string, fetchImpl?: typeof fetch, now?: () => number, timeoutMs?: number
 * }} options
 */
const REFRESH_MARGIN_MS = 60_000;

/** Zoho error codes are lowercase words such as "invalid_code". Anything else is reported as "unknown". */
function safeCode(value) {
  return typeof value === 'string' && /^[a-z_]{1,40}$/i.test(value) ? value : 'unknown';
}

/**
 * Every failure in this module happens before any mail is submitted. The campaign engine reads
 * `beforeSend` to pause sending instead of failing the email.
 */
function beforeSendError(message) {
  const err = new Error(message);
  err.beforeSend = true;
  return err;
}

export function createZohoAuth({
  clientId,
  clientSecret,
  refreshToken,
  accountsUrl = 'https://accounts.zoho.com',
  fetchImpl = fetch,
  now = Date.now,
  timeoutMs = 10_000,
}) {
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Zoho OAuth needs clientId, clientSecret and refreshToken');
  }
  /** @type {{ token: string, expiresAt: number } | null} */
  let cached = null;
  /** @type {Promise<string> | null} */
  let inflight = null;

  async function refresh() {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    });
    let res;
    try {
      res = await fetchImpl(`${accountsUrl}/oauth/v2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: body.toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      // The underlying error is dropped: it can carry request details.
      throw beforeSendError('Zoho token request failed (network error or timeout)');
    }
    if (!res.ok) throw beforeSendError(`Zoho token request responded with HTTP ${res.status}`);

    let data;
    try {
      data = await res.json();
    } catch {
      throw beforeSendError('Zoho token response was not JSON');
    }
    // Zoho reports most OAuth failures as HTTP 200 with an "error" field.
    if (data?.error) throw beforeSendError(`Zoho token refresh rejected (${safeCode(data.error)})`);
    if (typeof data?.access_token !== 'string' || data.access_token === '') {
      throw beforeSendError('Zoho token response had no access_token');
    }

    const expiresIn = Number(data.expires_in);
    const expiresAt = Number.isFinite(expiresIn) ? now() + expiresIn * 1000 - REFRESH_MARGIN_MS : now();
    // A token that is already inside the refresh margin is used once but not cached.
    cached = expiresAt > now() ? { token: data.access_token, expiresAt } : null;
    return data.access_token;
  }

  /** @returns {Promise<string>} a valid access token (refreshes when needed). */
  function getAccessToken() {
    if (cached && now() < cached.expiresAt) return Promise.resolve(cached.token);
    inflight ??= refresh().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  /** Drops the cached token, e.g. after Zoho rejected it. The next call refreshes. */
  function invalidate() {
    cached = null;
  }

  return { getAccessToken, invalidate };
}
