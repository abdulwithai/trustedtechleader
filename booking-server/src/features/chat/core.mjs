import { randomUUID } from 'node:crypto';
import { ApiError, ValidationError } from '../../errors.mjs';
import { ownerRecipients } from '../../config.mjs';
import {
  ASK_EMAIL_MESSAGE,
  capSource,
  cleanEmail,
  cleanText,
  hashToken,
  isWithinHours,
  LIMITS,
  matchRule,
  newToken,
  normalizeSettings,
  PRUNE_AFTER_MS,
  publicMessage,
  pruneClosed,
  STATUSES,
  tokenMatches,
  transcriptText,
  unreadCount,
} from './model.mjs';
import { renderOwnerChatEmail } from './notify.mjs';

/** Owner is emailed when a visitor writes after this much silence... */
export const SILENCE_MS = 10 * 60_000;
/** ...and never more than once per conversation within this gap. */
export const NOTIFY_GAP_MS = 10 * 60_000;
/** Visitor messages per conversation per minute. */
export const SENDS_PER_MINUTE = 20;
/** An open conversation with no activity for this long is closed by the prune job (then pruned after 180 days). */
export const IDLE_CLOSE_MS = 30 * 24 * 60 * 60_000;
/** Global cap on open conversations. Past it, chat/start is refused and the visitor is pointed at the contact form. */
export const MAX_OPEN_CONVERSATIONS = 2000;
const MINUTE_MS = 60_000;

/**
 * The chat logic, without HTTP. Routes (index.mjs) map requests onto these methods.
 * Every write goes through store.update, so a check and its write are one step.
 *
 * @param {{
 *   store: { read: () => any, update: (fn: (draft: any) => any) => Promise<any> },
 *   leadStore: { recordEvent: (input: object) => Promise<{ id: string } | null> },
 *   mailer: { configured: boolean, send: (msg: object) => Promise<unknown> },
 *   config: { owner: { email: string | null, notifyEmails?: string[], timezone: string } },
 *   log: { error: (msg: string) => void, warn?: (msg: string) => void },
 *   now: () => number,
 *   maxOpenConversations?: number,
 * }} deps
 */
export function createChatCore({ store, leadStore, mailer, config, log, now, maxOpenConversations = MAX_OPEN_CONVERSATIONS }) {
  /** @type {Map<string, number[]>} send times per conversation, for the per-minute limit */
  const sendTimes = new Map();

  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
  const findConv = (/** @type {any} */ data, /** @type {string} */ id) => data.conversations.find((c) => c.id === id);
  const forbidden = () => new ApiError(403, 'forbidden', 'This chat could not be verified. Start a new chat to continue.');
  const notFound = () => new ApiError(404, 'not_found', 'That conversation was not found.');
  const rateLimited = () =>
    new ApiError(429, 'rate_limited', 'Too many messages in a short time. Please wait a minute and try again.', { 'retry-after': '60' });
  const chatBusy = () =>
    new ApiError(503, 'chat_busy', 'Chat is busy right now. Please use the contact form and we will reply as soon as we can.');

  /** The conversation when the token matches, otherwise 403 (same answer for unknown ids: nothing leaks). */
  function verified(/** @type {any} */ data, /** @type {string} */ id, /** @type {unknown} */ token) {
    const conv = typeof id === 'string' ? findConv(data, id) : undefined;
    if (!conv || !tokenMatches(conv, token)) throw forbidden();
    return conv;
  }

  function takeSendSlot(/** @type {string} */ id, /** @type {number} */ t) {
    const recent = (sendTimes.get(id) ?? []).filter((ts) => t - ts < MINUTE_MS);
    if (recent.length >= SENDS_PER_MINUTE) {
      sendTimes.set(id, recent);
      return false;
    }
    recent.push(t);
    sendTimes.set(id, recent);
    return true;
  }

  /** Appends a message and keeps the newest LIMITS.messages. */
  function addMessage(/** @type {any} */ conv, /** @type {'visitor' | 'bot' | 'owner'} */ from, /** @type {string} */ text, /** @type {number} */ t) {
    const msg = { id: randomUUID(), at: iso(t), from, text };
    conv.messages.push(msg);
    if (conv.messages.length > LIMITS.messages) conv.messages.splice(0, conv.messages.length - LIMITS.messages);
    return msg;
  }

  const hoursOpen = (/** @type {any} */ settings, /** @type {number} */ t) =>
    isWithinHours(settings.businessHours, new Date(t), config.owner.timezone);

  /** The email prompt shows when the visitor has not given an address and has written enough messages. */
  function askEmailNow(/** @type {any} */ conv, /** @type {any} */ settings) {
    const visitorMessages = conv.messages.filter((m) => m.from === 'visitor').length;
    return !conv.email && settings.askEmailAfter > 0 && visitorMessages >= settings.askEmailAfter;
  }

  function viewState(/** @type {any} */ conv, /** @type {any} */ settings) {
    return { status: conv.status, emailKnown: Boolean(conv.email), askEmail: askEmailNow(conv, settings) };
  }

  /**
   * Automatic replies to one visitor message. Order: keyword rule, else the offline message (once, and only while
   * the owner has not replied and is not inside business hours), then the email request (once).
   * @returns {object[]} the messages added
   */
  function runBot(/** @type {any} */ conv, /** @type {any} */ settings, /** @type {string} */ text, /** @type {number} */ t) {
    const added = [];
    if (!settings.enabled) return added;
    const rule = matchRule(settings.rules, text);
    if (rule) {
      added.push(addMessage(conv, 'bot', rule.answer, t));
    } else {
      const ownerReplied = conv.messages.some((m) => m.from === 'owner');
      if (!ownerReplied && !conv.offlineSentAt && settings.offlineMessage && !hoursOpen(settings, t)) {
        conv.offlineSentAt = iso(t);
        added.push(addMessage(conv, 'bot', settings.offlineMessage, t));
      }
    }
    if (!conv.email && !conv.emailAskedAt && settings.askEmailAfter > 0 && askEmailNow(conv, settings)) {
      conv.emailAskedAt = iso(t);
      added.push(addMessage(conv, 'bot', ASK_EMAIL_MESSAGE, t));
    }
    return added;
  }

  /** Owner email. Failures are logged by error code only; the visitor's request still succeeds. */
  async function notifyOwner(/** @type {'new' | 'returned'} */ kind, /** @type {{ name: string, email: string, text: string }} */ info) {
    const to = ownerRecipients(config);
    if (!to.length || !mailer.configured) return;
    try {
      await mailer.send({ to, ...renderOwnerChatEmail({ kind, ...info }) });
    } catch (err) {
      log.error(`Chat owner email failed (${/** @type {any} */ (err)?.code ?? /** @type {any} */ (err)?.name ?? 'error'})`);
    }
  }

  /** Records a lead for the conversation (chat.started, with the transcript so far) and keeps its id. */
  async function linkLead(/** @type {string} */ id) {
    const conv = findConv(store.read(), id);
    if (!conv || !conv.email) return;
    const lead = await leadStore.recordEvent({
      email: conv.email,
      name: conv.name || undefined,
      type: 'chat.started',
      text: transcriptText(conv.messages),
      source: conv.source ?? undefined,
    });
    if (!lead) return;
    await store.update((data) => {
      const c = findConv(data, id);
      if (c) c.leadId = lead.id;
    });
  }

  /** Appends a line to the lead timeline when the conversation has a lead. Never creates a lead. */
  async function appendToLead(/** @type {{ email: string, name: string }} */ who, /** @type {string} */ text) {
    if (!who.email) return;
    try {
      await leadStore.recordEvent({ email: who.email, name: who.name || undefined, type: 'chat.message', text });
    } catch (err) {
      log.error(`Chat lead timeline update failed (${/** @type {any} */ (err)?.code ?? 'error'})`);
    }
  }

  return {
    /**
     * Starts a conversation with the first visitor message. Returns the id and token (the only time the token is shown).
     * When verifyCaptcha is given (the CAPTCHA is on), it runs after validation and before any write: it throws on a
     * failed check, so nothing is stored, no lead is linked and no owner email is sent.
     * @param {{ name?: unknown, email?: unknown, text: unknown, source?: unknown }} input
     * @param {(() => Promise<void>) | undefined} [verifyCaptcha] the CAPTCHA check for this request (the route binds the body)
     */
    async start(input, verifyCaptcha) {
      const t = now();
      const text = cleanText('message', input.text, LIMITS.message);
      const name = cleanText('name', input.name, LIMITS.name, { required: false, multiline: false });
      const email = input.email === undefined || input.email === null || input.email === '' ? '' : cleanEmail(input.email);
      const source = capSource(input.source);
      if (verifyCaptcha) await verifyCaptcha();
      const token = newToken();
      const id = randomUUID();

      const out = await store.update((data) => {
        // Refused before anything is written or emailed, so no owner email goes out for a rejected start.
        if (data.conversations.filter((c) => c.status === 'open').length >= maxOpenConversations) throw chatBusy();
        const settings = data.settings;
        const conv = {
          id,
          visitorTokenHash: hashToken(token),
          name,
          email,
          status: 'open',
          messages: [],
          leadId: null,
          source,
          lastVisitorAt: iso(t),
          lastOwnerReadAt: null,
          lastOwnerReplyAt: null,
          lastActivityAt: iso(t),
          lastNotifiedAt: iso(t),
          offlineSentAt: null,
          emailAskedAt: null,
          createdAt: iso(t),
          closedAt: null,
        };
        if (settings.enabled && settings.greeting) addMessage(conv, 'bot', settings.greeting, t);
        addMessage(conv, 'visitor', text, t);
        runBot(conv, settings, text, t);
        data.conversations.push(conv);
        return { messages: conv.messages.map(publicMessage), ...viewState(conv, settings) };
      });

      if (email) await linkLead(id);
      await notifyOwner('new', { name, email, text });
      return { id, token, ...out };
    },

    /**
     * A visitor message. Reopens a closed conversation. Returns the messages this call added (visitor and bot).
     * @param {{ id: unknown, token: unknown, text: unknown }} input
     */
    async send(input) {
      const t = now();
      const text = cleanText('message', input.text, LIMITS.message);
      let notify = null;
      let lead = null;
      const out = await store.update((data) => {
        const conv = verified(data, input.id, input.token);
        if (!takeSendSlot(conv.id, t)) throw rateLimited();
        const settings = data.settings;
        const quiet = t - Date.parse(conv.lastActivityAt) >= SILENCE_MS;
        const gapOk = !conv.lastNotifiedAt || t - Date.parse(conv.lastNotifiedAt) >= NOTIFY_GAP_MS;

        const added = [addMessage(conv, 'visitor', text, t)];
        conv.status = 'open';
        conv.closedAt = null;
        conv.lastVisitorAt = iso(t);
        conv.lastActivityAt = iso(t);
        added.push(...runBot(conv, settings, text, t));

        if (quiet && gapOk) {
          conv.lastNotifiedAt = iso(t);
          notify = { kind: 'returned', name: conv.name, email: conv.email, text };
        }
        lead = { email: conv.email, name: conv.name };
        return { messages: added.map(publicMessage), ...viewState(conv, settings) };
      });

      if (notify) await notifyOwner(notify.kind, notify);
      await appendToLead(lead, `Visitor: ${text}`);
      return out;
    },

    /**
     * New messages after `after` (a message id). Unknown or missing `after` returns the whole transcript.
     * The client dedupes by id, so a trimmed history is harmless.
     * @param {{ id: unknown, token: unknown, after?: unknown }} input
     */
    poll(input) {
      const data = store.read();
      const conv = verified(data, input.id, input.token);
      const after = typeof input.after === 'string' && input.after.length <= LIMITS.after ? input.after : '';
      const idx = after ? conv.messages.findIndex((/** @type {any} */ m) => m.id === after) : -1;
      const list = idx >= 0 ? conv.messages.slice(idx + 1) : conv.messages;
      return { messages: list.map(publicMessage), ...viewState(conv, data.settings) };
    },

    /**
     * Records the visitor's name and email. A new email creates or updates the lead (chat.started with the transcript).
     * @param {{ id: unknown, token: unknown, name?: unknown, email: unknown }} input
     */
    async identify(input) {
      const email = cleanEmail(input.email);
      const name = cleanText('name', input.name, LIMITS.name, { required: false, multiline: false });
      const changed = await store.update((data) => {
        const conv = verified(data, input.id, input.token);
        if (name) conv.name = name;
        const same = conv.email !== '' && conv.email.toLowerCase() === email.toLowerCase();
        if (!same) conv.email = email;
        return !same;
      });
      if (changed) await linkLead(/** @type {string} */ (input.id));
      const data = store.read();
      const conv = findConv(data, input.id);
      return { ...viewState(conv, data.settings), emailKnown: true, askEmail: false };
    },

    // ----- CRM side -----

    /**
     * Summaries for the Inbox, newest activity first.
     * @param {{ status?: string, q?: string }} [opts]
     */
    listConversations({ status = 'open', q = '' } = {}) {
      if (!['open', 'closed', 'all'].includes(status)) throw new ValidationError('status must be open, closed or all');
      const needle = String(q).trim().toLowerCase().slice(0, 100);
      const data = store.read();
      return data.conversations
        .filter((c) => status === 'all' || c.status === status)
        .filter((c) => !needle || c.name.toLowerCase().includes(needle) || c.email.toLowerCase().includes(needle))
        .sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt))
        .slice(0, 200)
        .map((c) => {
          const last = c.messages[c.messages.length - 1];
          return {
            id: c.id,
            name: c.name,
            email: c.email,
            status: c.status,
            leadId: c.leadId,
            createdAt: c.createdAt,
            lastActivityAt: c.lastActivityAt,
            messageCount: c.messages.length,
            unread: unreadCount(c),
            lastFrom: last ? last.from : null,
            preview: last ? String(last.text).slice(0, 140) : '',
          };
        });
    },

    /** Full transcript. Opening it marks the visitor messages as read. */
    async getConversation(/** @type {string} */ id) {
      const t = now();
      const data = store.read();
      const conv = findConv(data, id);
      if (!conv) throw notFound();
      const unread = unreadCount(conv);
      if (unread > 0 || (!conv.lastOwnerReadAt && conv.messages.length)) {
        await store.update((d) => {
          const c = findConv(d, id);
          if (c) c.lastOwnerReadAt = iso(t);
        });
      }
      return {
        id: conv.id,
        name: conv.name,
        email: conv.email,
        status: conv.status,
        leadId: conv.leadId,
        source: conv.source,
        createdAt: conv.createdAt,
        lastActivityAt: conv.lastActivityAt,
        closedAt: conv.closedAt,
        unread,
        messages: conv.messages.map(publicMessage),
      };
    },

    /** An owner reply. Needs an open conversation. Also appended to the lead timeline. */
    async reply(/** @type {string} */ id, /** @type {unknown} */ rawText) {
      const t = now();
      const text = cleanText('message', rawText, LIMITS.message);
      const result = await store.update((data) => {
        const conv = findConv(data, id);
        if (!conv) throw notFound();
        if (conv.status !== 'open') throw new ApiError(409, 'conversation_closed', 'Reopen this conversation before replying.');
        const msg = addMessage(conv, 'owner', text, t);
        conv.lastActivityAt = iso(t);
        conv.lastOwnerReplyAt = iso(t);
        conv.lastOwnerReadAt = iso(t);
        return { message: publicMessage(msg), email: conv.email, name: conv.name };
      });
      await appendToLead({ email: result.email, name: result.name }, `Reply from us: ${text}`);
      return result.message;
    },

    /** Closes or reopens a conversation. Closed conversations are pruned after 180 days of inactivity. */
    async setStatus(/** @type {string} */ id, /** @type {unknown} */ status) {
      if (!STATUSES.includes(/** @type {string} */ (status))) throw new ValidationError('status must be open or closed');
      const t = now();
      return store.update((data) => {
        const conv = findConv(data, id);
        if (!conv) throw notFound();
        conv.status = status;
        conv.closedAt = status === 'closed' ? iso(t) : null;
        return { id: conv.id, status: conv.status, closedAt: conv.closedAt };
      });
    },

    getSettings() {
      return store.read().settings;
    },

    /** @param {unknown} input */
    async saveSettings(input) {
      return store.update((data) => {
        data.settings = normalizeSettings(input, data.settings);
        return data.settings;
      });
    },

    /**
     * Closes open conversations idle for IDLE_CLOSE_MS, then removes closed conversations past the retention period.
     * Also drops stale per-conversation send counters. Returns the number of conversations removed.
     */
    async prune() {
      const t = now();
      for (const [id, times] of sendTimes) {
        if (!times.some((ts) => t - ts < MINUTE_MS)) sendTimes.delete(id);
      }
      const idle = (/** @type {any} */ c) => t - Date.parse(c.lastActivityAt) > IDLE_CLOSE_MS;
      const expired = (/** @type {any} */ c) => c.status === 'closed' && t - Date.parse(c.lastActivityAt) > PRUNE_AFTER_MS;
      const conversations = store.read().conversations;
      const due = conversations.some((c) => (c.status === 'open' && idle(c)) || expired(c));
      if (!due) return 0;
      return store.update((data) => {
        for (const c of data.conversations) {
          if (c.status === 'open' && idle(c)) {
            c.status = 'closed';
            c.closedAt = iso(t);
          }
        }
        return pruneClosed(data, t);
      });
    },
  };
}
