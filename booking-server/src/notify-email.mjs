import { spawn } from 'node:child_process';
import { bareAddress, buildMime } from './mime.mjs';

const RESEND_URL = 'https://api.resend.com/emails';

const ZOHO_MAIL_DEFAULT_URL = 'https://mail.zoho.com';
/** Every Zoho Mail HTTP call (accounts, attachment upload, send). Shorter than the other transports so a slow Zoho cannot hold a booking request. */
const ZOHO_MAIL_TIMEOUT_MS = 8_000;

/** Marks an error as raised before the message is submitted (the engine pauses instead of failing the email). */
function markBeforeSend(err) {
  err.beforeSend = true;
  return err;
}

/** True when any string value in the object (nested a few levels deep) equals the target address. */
function containsAddress(value, target, depth = 0) {
  if (typeof value === 'string') return value.trim().toLowerCase() === target;
  if (depth > 3 || !value || typeof value !== 'object') return false;
  return Object.values(value).some((v) => containsAddress(v, target, depth + 1));
}

/**
 * Zoho Mail API sender (POST /api/accounts/{accountId}/messages).
 * Documented limits, as checked against https://www.zoho.com/mail/help/api/post-send-an-email.html:
 *   - No reply-to field exists, so replyTo is dropped.
 *   - Only html or plaintext bodies can be chosen. We send html only, so the plain-text part is not sent.
 *   - The sender is the bare address; a display name in EMAIL_FROM is not sent.
 * Attachments: https://www.zoho.com/mail/help/api/post-upload-attachments.html (raw upload, then the
 * returned storeName/attachmentPath/attachmentName go into "attachments" on send, per
 * https://www.zoho.com/mail/help/api/post-send-email-attachment.html).
 * Errors carry HTTP status codes only: no addresses, bodies, or tokens.
 */
function createZohoMail({ auth, mailApiUrl, accountId, from, fetchImpl, timeoutMs }) {
  /** @type {Promise<string> | null} */
  let accountIdPromise = null;

  /**
   * Authenticated request. On 401 or INVALID_OAUTHTOKEN the cached token is dropped and the request is
   * retried once with a fresh token. Response bodies are read only to spot that code, never kept.
   */
  async function zohoFetch(url, init, label) {
    for (let attempt = 0; ; attempt += 1) {
      const token = await auth.getAccessToken();
      let res;
      try {
        res = await fetchImpl(url, {
          ...init,
          headers: { ...init.headers, authorization: `Zoho-oauthtoken ${token}` },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new Error(`Zoho Mail ${label} request failed (network error or timeout)`);
      }
      if (res.ok) return res;
      const text = await res.text().catch(() => '');
      const stale = res.status === 401 || text.includes('INVALID_OAUTHTOKEN');
      if (stale) {
        auth.invalidate();
        if (attempt === 0) continue;
      }
      throw new Error(`Zoho Mail ${label} responded with HTTP ${res.status}`);
    }
  }

  async function lookupAccountId() {
    // Before the send POST, so any failure here is beforeSend.
    const res = await zohoFetch(`${mailApiUrl}/api/accounts`, { method: 'GET', headers: { accept: 'application/json' } }, 'accounts').catch((err) => {
      throw markBeforeSend(err);
    });
    const body = await res.json().catch(() => null);
    const target = bareAddress(from).toLowerCase();
    // The account-object field names for addresses were not confirmed from Zoho's docs (the
    // get-all-user-accounts page returned 404), so any string value equal to EMAIL_FROM counts.
    const match = (Array.isArray(body?.data) ? body.data : []).find(
      (account) => account && /^\d+$/.test(String(account.accountId ?? '')) && containsAddress(account, target),
    );
    if (!match) throw markBeforeSend(new Error('No Zoho Mail account has the EMAIL_FROM address; set ZOHO_MAIL_ACCOUNT_ID'));
    return String(match.accountId);
  }

  /** Looked up once per process; a failed lookup is retried on the next send. */
  function resolveAccountId() {
    if (accountId) return Promise.resolve(accountId);
    accountIdPromise ??= lookupAccountId().catch((err) => {
      accountIdPromise = null;
      throw err;
    });
    return accountIdPromise;
  }

  /** @returns {Promise<{ storeName: string, attachmentPath: string, attachmentName: string }>} */
  async function uploadAttachment(att, accId) {
    const url = `${mailApiUrl}/api/accounts/${accId}/messages/attachments?fileName=${encodeURIComponent(att.filename)}`;
    // Verified live (2026-12-05): raw upload accepts application/octet-stream; text/calendar returns HTTP 415.
    // Before the send POST, so beforeSend. An HTTP 4xx on one upload is about that attachment, not the
    // service, so it stays a normal refusal: otherwise one bad attachment would pause the whole queue forever.
    const res = await zohoFetch(
      url,
      { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/octet-stream' }, body: Buffer.from(att.content, 'base64') },
      'attachment upload',
    ).catch((err) => {
      throw /HTTP 4\d\d$/.test(err.message) ? err : markBeforeSend(err);
    });
    const body = await res.json().catch(() => null);
    const d = body?.data;
    if (!d || typeof d.storeName !== 'string' || typeof d.attachmentPath !== 'string' || typeof d.attachmentName !== 'string') {
      throw markBeforeSend(new Error('Zoho Mail attachment upload returned an unexpected response'));
    }
    return { storeName: d.storeName, attachmentPath: d.attachmentPath, attachmentName: d.attachmentName };
  }

  async function send({ to, subject, html, attachments }) {
    const accId = await resolveAccountId();
    const refs = [];
    for (const att of attachments ?? []) refs.push(await uploadAttachment(att, accId));
    const payload = {
      fromAddress: bareAddress(from),
      toAddress: (Array.isArray(to) ? to : [to]).join(','),
      subject,
      content: html,
      mailFormat: 'html',
      ...(refs.length ? { attachments: refs } : {}),
    };
    const res = await zohoFetch(
      `${mailApiUrl}/api/accounts/${accId}/messages`,
      { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(payload) },
      'send',
    );
    // Zoho can answer HTTP 200 with its own status object; anything but code 200 is a failure. Only the code is reported.
    const body = await res.json().catch(() => null);
    const code = body?.status?.code;
    if (code !== undefined && Number(code) !== 200) {
      const shown = Number.isFinite(Number(code)) ? Number(code) : 'unknown';
      throw new Error(`Zoho Mail send responded with status code ${shown}`);
    }
    return { ok: true };
  }

  return { send };
}

/**
 * Email sender. Three transports:
 *   'sendmail' (for servers running their own Postfix): pipes the message to the local sendmail
 *              binary. Postfix queues it and signs it with DKIM. No API key and no third party.
 *   'resend':  Resend HTTP API (needs an API key).
 *   'zoho':    Zoho Mail API (needs `zoho: { auth }` from zoho-auth.mjs). See createZohoMail.
 * Sending is skipped (not an error) when not configured.
 * @param {{
 *   apiKey?: string, from: string, transport?: 'sendmail' | 'resend' | 'zoho', sendmailPath?: string,
 *   zoho?: { auth: { getAccessToken: () => Promise<string>, invalidate: () => void }, mailApiUrl?: string, accountId?: string },
 *   fetchImpl?: typeof fetch, spawnImpl?: typeof spawn, timeoutMs?: number
 * }} options
 */
export function createEmailNotifier({
  apiKey = '',
  from,
  transport = 'resend',
  sendmailPath = '/usr/sbin/sendmail',
  zoho,
  fetchImpl = fetch,
  spawnImpl = spawn,
  timeoutMs = 10_000,
}) {
  const zohoMail = transport === 'zoho' && zoho?.auth
    ? createZohoMail({
        auth: zoho.auth,
        mailApiUrl: zoho.mailApiUrl || ZOHO_MAIL_DEFAULT_URL,
        accountId: zoho.accountId || '',
        from,
        fetchImpl,
        timeoutMs: ZOHO_MAIL_TIMEOUT_MS,
      })
    : null;
  const configured = Boolean(from && (transport === 'sendmail' || (transport === 'zoho' ? zohoMail : apiKey)));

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
      // A spawn failure happens before any mail is handed over.
      child.once('error', (err) => done(markBeforeSend(new Error(`sendmail failed to start (${err.code ?? 'error'})`))));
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
    // replyTo and text are not sent over Zoho: the Mail API has no reply-to field and no text part (see createZohoMail).
    if (transport === 'zoho') return zohoMail.send({ to, subject, html, attachments });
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
