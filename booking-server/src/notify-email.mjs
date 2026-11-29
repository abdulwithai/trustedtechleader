const RESEND_URL = 'https://api.resend.com/emails';

/**
 * Resend email sender. Sending is skipped (not an error) when not configured.
 * @param {{ apiKey: string, from: string, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 */
export function createEmailNotifier({ apiKey, from, fetchImpl = fetch, timeoutMs = 10_000 }) {
  const configured = Boolean(apiKey && from);

  /**
   * @param {{ to: string, subject: string, html: string, text: string, replyTo?: string, attachments?: { filename: string, content: string, content_type?: string }[] }} message
   */
  async function send({ to, subject, html, text, replyTo, attachments }) {
    if (!configured) return { skipped: true };
    const res = await fetchImpl(RESEND_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html,
        text,
        ...(replyTo ? { reply_to: replyTo } : {}),
        // Resend attachments: base64 content, filename, optional content_type (calendar invites).
        ...(attachments?.length ? { attachments } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      // Status only: the response body can echo recipient addresses.
      throw new Error(`Resend responded with HTTP ${res.status}`);
    }
    return { ok: true };
  }

  return { configured, send };
}
