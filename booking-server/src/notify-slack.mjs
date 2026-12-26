/**
 * Slack incoming-webhook sender. The webhook URL is a secret and is never logged.
 * @param {{ webhookUrl: string, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 */
export function createSlackNotifier({ webhookUrl, fetchImpl = fetch, timeoutMs = 10_000 }) {
  const configured = Boolean(webhookUrl);

  /** @param {{ text: string, blocks: unknown[] }} payload */
  async function send(payload) {
    if (!configured) return { skipped: true };
    const res = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Slack responded with HTTP ${res.status}`);
    return { ok: true };
  }

  return { configured, send };
}
