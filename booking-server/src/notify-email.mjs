import { spawn } from 'node:child_process';
import { bareAddress, buildMime } from './mime.mjs';

const RESEND_URL = 'https://api.resend.com/emails';

/**
 * Email sender. Two transports:
 *   'sendmail' (for servers running their own Postfix): pipes the message to the local sendmail
 *              binary. Postfix queues it and signs it with DKIM. No API key and no third party.
 *   'resend':  Resend HTTP API (needs an API key).
 * Sending is skipped (not an error) when not configured.
 * @param {{
 *   apiKey?: string, from: string, transport?: 'sendmail' | 'resend', sendmailPath?: string,
 *   fetchImpl?: typeof fetch, spawnImpl?: typeof spawn, timeoutMs?: number
 * }} options
 */
export function createEmailNotifier({
  apiKey = '',
  from,
  transport = 'resend',
  sendmailPath = '/usr/sbin/sendmail',
  fetchImpl = fetch,
  spawnImpl = spawn,
  timeoutMs = 10_000,
}) {
  const configured = Boolean(from && (transport === 'sendmail' || apiKey));

  /** @param {string} raw */
  function sendViaSendmail(raw, envelopeFrom) {
    return new Promise((resolve, reject) => {
      // -t: recipients from the headers. -i: a lone "." line does not end the message. -f: envelope sender.
      const child = spawnImpl(sendmailPath, ['-t', '-i', '-f', envelopeFrom], { stdio: ['pipe', 'ignore', 'pipe'] });
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        err ? reject(err) : resolve({ ok: true });
      };
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        done(new Error('sendmail timed out'));
      }, Math.max(timeoutMs, 15_000));
      child.once('error', (err) => done(new Error(`sendmail failed to start (${err.code ?? 'error'})`)));
      // Exit status only: stderr and the message can contain recipient addresses.
      child.once('close', (code) => done(code === 0 ? null : new Error(`sendmail exited with status ${code}`)));
      child.stdin.on('error', () => {});
      child.stdin.end(raw);
    });
  }

  /**
   * @param {{ to: string | string[], subject: string, html: string, text: string, replyTo?: string, attachments?: { filename: string, content: string, content_type?: string }[] }} message
   */
  async function send({ to, subject, html, text, replyTo, attachments }) {
    if (!configured) return { skipped: true };
    if (transport === 'sendmail') {
      const raw = buildMime({ from, to, subject, text, html, replyTo, attachments });
      return sendViaSendmail(raw, bareAddress(from));
    }
    const res = await fetchImpl(RESEND_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: Array.isArray(to) ? to : [to],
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
