import { randomUUID } from 'node:crypto';
import { ValidationError } from '../../errors.mjs';
import { createChatStore } from './store.mjs';
import { createChatCore } from './core.mjs';
import { newToken } from './model.mjs';

/**
 * Website chat (Zoho SalesIQ-style): a visitor widget on the site, an automatic bot, live replies from the owner
 * in the CRM Inbox, and every chat becomes (or updates) a lead. See docs/chat.md.
 *
 * Public routes (under /api/booking): start, send, poll (GET, token in the X-Chat-Token header), identify.
 * CRM routes (under /crm/api, signed in): conversations list and detail, reply, status, bot settings.
 */

const SIX_HOURS_MS = 6 * 60 * 60_000;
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
export default async function createFeature({ config, leadStore, email, log, dataDir, now }) {
  // The loader's contract check can call this with no deps. Then there is nothing to open, so the feature only
  // declares its name. The server always passes every dep, and then the data file is opened here (a corrupt file
  // stops startup).
  if (!dataDir || !leadStore) return { name: 'chat' };
  const store = await createChatStore({ dataDir });
  const core = createChatCore({ store, leadStore, mailer: email, config, log, now });

  /** @param {URL} url @param {string} key */
  const param = (url, key) => url.searchParams.get(key) ?? '';
  /** The visitor token from X-Chat-Token. A missing or repeated header is an empty token, which is a 403. */
  /** @param {Record<string, unknown>} headers */
  const headerToken = (headers) => (typeof headers['x-chat-token'] === 'string' ? headers['x-chat-token'] : '');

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
    ],
    jobs: [{ name: 'prune', intervalMs: SIX_HOURS_MS, run: () => core.prune() }],
    uiScript: 'chat.js',
  };
}
