import { randomUUID } from 'node:crypto';
import { ApiError, ValidationError } from '../../errors.mjs';
import { createChatStore } from './store.mjs';
import { createChatCore } from './core.mjs';
import { newToken } from './model.mjs';
import { AiError, createGeminiClient } from './ai.mjs';
import { buildSystemPrompt } from './ai-prompt.mjs';
import { createAiProvider, createAiSettings } from './ai-settings.mjs';
import { createDemo } from './demo.mjs';

/**
 * Website chat (Zoho SalesIQ-style): a visitor widget on the site, an automatic bot, live replies from the owner
 * in the CRM Inbox, and every chat becomes (or updates) a lead. See docs/chat.md.
 *
 * Public routes (under /api/booking): start, send, poll (GET, token in the X-Chat-Token header), identify.
 * CRM routes (under /crm/api, signed in): conversations list and detail, reply, status, bot settings, AI key settings.
 */

const SIX_HOURS_MS = 6 * 60 * 60_000;
/** Retries AI lead saves that failed (see core.retryQualifiedLeads). */
const TEN_MINUTES_MS = 10 * 60_000;
const ID = '([A-Za-z0-9-]{1,64})';
const STATUS_FILTER = ['open', 'closed', 'all'];

/** A honeypot hit gets the same shape of answer as a real start, but nothing is stored. */
function fakeStart() {
  return { id: randomUUID(), token: newToken(), messages: [], status: 'open', emailKnown: false, askEmail: false };
}

/** @param {Record<string, unknown>} body */
const isHoneypotHit = (body) => typeof body.hp === 'string' && body.hp.trim() !== '';

/**
 * @param {{
 *   config: any,
 *   leadStore: any,
 *   email: any,
 *   log: any,
 *   dataDir: string,
 *   now: () => number,
 *   publicSiteUrl: string,
 * }} deps
 */
export default async function createFeature({ config, leadStore, email, log, dataDir, now = Date.now }) {
  // The loader's contract check can call this with no deps. Then there is nothing to open, so the feature only
  // declares its name. The server always passes every dep, and then the data file is opened here (a corrupt file
  // stops startup).
  if (!dataDir || !leadStore) return { name: 'chat' };
  const store = await createChatStore({ dataDir });
  // AI mode needs a key (saved in the CRM, or GEMINI_API_KEY) and AI on. Without them the rule bot runs as before.
  // The client is looked up on each turn, so a key saved in the CRM takes effect without a restart.
  const aiSettings = await createAiSettings({
    dataDir,
    secret: config?.crm?.sessionSecret ?? null,
    env: config?.chatAi ?? {},
    now,
  });
  const getAi = createAiProvider(aiSettings);
  const core = createChatCore({ store, leadStore, mailer: email, config, log, now, getAi });
  const readOrder = createDemo({ getAi, log, now });

  /** @param {URL} url @param {string} key */
  const param = (url, key) => url.searchParams.get(key) ?? '';
  /** The visitor token from X-Chat-Token. A missing or repeated header is an empty token, which is a 403. */
  /** @param {Record<string, unknown>} headers */
  const headerToken = (headers) => (typeof headers['x-chat-token'] === 'string' ? headers['x-chat-token'] : '');

  /**
   * One tiny real model call with the key in use. It ignores the on/off switch, so the key can be tested before AI is on.
   * Only the AiError code, and Google's reason token and short detail, leave here. Never the key.
   */
  async function testConnection() {
    const target = aiSettings.testTarget();
    if (!target) throw new ApiError(409, 'no_key', 'Save a Gemini API key first.');
    if (!aiSettings.takeTestSlot()) {
      throw new ApiError(429, 'rate_limited', 'Too many connection tests. Please wait a minute and try again.', { 'retry-after': '60' });
    }
    try {
      const client = createGeminiClient({ apiKey: target.key, model: target.model });
      await client.reply({ system: buildSystemPrompt({ known: {}, stage: 'gathering' }), history: [{ from: 'visitor', text: 'Hi' }] });
      return { ok: true };
    } catch (err) {
      if (!(err instanceof AiError)) return { ok: false, code: 'ai_error' };
      // reason and detail are Google's own short text (detail is never logged). They are added only when present.
      return {
        ok: false,
        code: err.code,
        ...(err.reason ? { reason: err.reason } : {}),
        ...(err.detail ? { detail: err.detail } : {}),
      };
    }
  }

  return {
    name: 'chat',
    publicRoutes: {
      // Start: the 'contact' limiter (few new conversations per IP). A honeypot hit is answered but not stored.
      // The Turnstile check (when the CAPTCHA is on) runs inside core.start, after validation and before any write.
      // Only start is gated: send, poll and identify need the visitor token that start issues.
      'POST /chat/start': {
        limiter: 'contact',
        body: true,
        run: async ({ body, verifyCaptcha }) => {
          if (isHoneypotHit(body)) return { status: 201, body: fakeStart() };
          const source = body.source && typeof body.source === 'object' && !Array.isArray(body.source) ? body.source : undefined;
          const captcha = verifyCaptcha ? () => verifyCaptcha(body) : undefined;
          const out = await core.start({ name: body.name, email: body.email, text: body.text, source }, captcha);
          return { status: 201, body: out };
        },
      },
      'POST /chat/send': {
        limiter: 'chat',
        body: true,
        run: async ({ body }) => ({ body: await core.send({ id: body.id, token: body.token, text: body.text }) }),
      },
      // The token travels in the X-Chat-Token header, never in the query string (URLs end up in proxy and access logs).
      'GET /chat/poll': {
        limiter: 'chatPoll',
        run: async ({ url, headers }) => ({
          body: core.poll({ id: param(url, 'id'), token: headerToken(headers), after: param(url, 'after') }),
        }),
      },
      // The demo agent on /demo/. Same per-visitor limit as the chat, plus its own daily limit.
      'POST /demo/order': { limiter: 'chat', body: true, run: async ({ body }) => ({ body: await readOrder(body) }) },
      'POST /chat/identify': {
        limiter: 'chat',
        body: true,
        run: async ({ body }) => ({
          body: await core.identify({ id: body.id, token: body.token, name: body.name, email: body.email }),
        }),
      },
    },
    crmRoutes: [
      {
        method: 'GET',
        pattern: /^\/chat\/conversations$/,
        run: async ({ url }) => {
          const status = url.searchParams.get('status') ?? 'open';
          if (!STATUS_FILTER.includes(status)) throw new ValidationError('status must be open, closed or all');
          return { body: { conversations: core.listConversations({ status, q: url.searchParams.get('q') ?? '' }) } };
        },
      },
      {
        method: 'GET',
        pattern: new RegExp(`^/chat/conversations/${ID}$`),
        run: async ({ params }) => ({ body: await core.getConversation(params[1]) }),
      },
      {
        method: 'PATCH',
        pattern: new RegExp(`^/chat/conversations/${ID}$`),
        body: true,
        run: async ({ params, body }) => ({ body: await core.setStatus(params[1], body.status) }),
      },
      {
        method: 'POST',
        pattern: new RegExp(`^/chat/conversations/${ID}/reply$`),
        body: true,
        run: async ({ params, body }) => ({ status: 201, body: { message: await core.reply(params[1], body.text) } }),
      },
      {
        method: 'GET',
        pattern: /^\/chat\/settings$/,
        run: async () => ({ body: core.getSettings() }),
      },
      {
        method: 'PUT',
        pattern: /^\/chat\/settings$/,
        body: true,
        run: async ({ body }) => ({ body: await core.saveSettings(body) }),
      },
      // AI key settings. The key is never returned: every answer carries status() only (last 4 characters at most).
      {
        method: 'GET',
        pattern: /^\/chat\/ai-settings$/,
        run: async () => ({ body: aiSettings.status() }),
      },
      {
        method: 'PUT',
        pattern: /^\/chat\/ai-settings$/,
        body: true,
        run: async ({ body }) => ({ body: await aiSettings.save(body) }),
      },
      {
        method: 'DELETE',
        pattern: /^\/chat\/ai-settings\/key$/,
        body: false,
        run: async () => ({ body: await aiSettings.removeKey() }),
      },
      {
        method: 'POST',
        pattern: /^\/chat\/ai-settings\/test$/,
        body: false,
        run: async () => ({ body: await testConnection() }),
      },
    ],
    jobs: [
      { name: 'prune', intervalMs: SIX_HOURS_MS, run: () => core.prune() },
      { name: 'ai-lead-retry', intervalMs: TEN_MINUTES_MS, run: () => core.retryQualifiedLeads() },
    ],
    uiScript: 'chat.js',
  };
}
