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
import { buildSystemPrompt } from './ai-prompt.mjs';

/** AI replies per conversation. Past it the rule bot answers, so a long chat cannot run up the Gemini bill. */
export const MAX_AI_REPLIES = 40;
/** Model calls per conversation, failed ones included. */
export const MAX_AI_ATTEMPTS = 60;
/** Process-wide cap on Gemini calls per hour. Past it the rule bot answers. */
export const GEMINI_CALLS_PER_HOUR = 300;
/** Context sent to the model: the last messages, capped in total characters. */
export const AI_HISTORY_MESSAGES = 30;
export const AI_HISTORY_CHARS = 12000;
/** Used when the model call fails and the rule bot has nothing to say. */
export const AI_FALLBACK_MESSAGE = 'Thanks for your message. We will reply as soon as we can.';
export const AI_FALLBACK_ASK_EMAIL =
  'Thanks for your message. We will reply as soon as we can. Could you leave your email address so we can follow up?';
/** Used when the model's reply claims a save or confirmation the server has not done. */
export const AI_GATHER_REPLY = 'Thanks for that. Could you tell me a bit more about what you need?';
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
const HOUR_MS = 60 * MINUTE_MS;

/** Yes words, checked on the visitor's latest message only. */
const YES_RE =
  /\b(yes|yep|yeah|yup|correct|confirm|looks good|look good|sounds good|thats right|that is right|all good|perfect|exactly|sure|ok|okay|go ahead|proceed|that works|all correct|yes please)\b/;
/** A leading no (not "not", "nothing" or "know"). */
const NO_LEAD_RE = /^\s*(no|nope|nah)\b/;
/** Words that mean "something is wrong or should change", even after a yes. */
const NO_WORD_RE = /\b(wrong|incorrect|change|update|fix|typo|mistake)\b/;
/** A model reply that claims a save, a confirmation or a hand-off. The server replaces it unless the stage is confirmed. */
const SAVED_CLAIM_RE =
  /\b(i['’]?ve (?:saved|recorded|passed)|i have (?:saved|recorded|passed)|your (?:details|information) (?:are|is|have been|were) (?:saved|recorded|confirmed)|passed your details to abdul)\b/i;
/** A yes that opens with a yes word (after punctuation and emoji are stripped). */
const YES_START_RE = /^(yes|yep|yeah|yup|correct|confirm|looks good|sounds good|all good|perfect|exactly|sure|ok|okay|go ahead|proceed|that works|all correct|thats right|that is right)\b/;
/** A yes followed by more text: "yes but...", "that's right, I also need...". Never a plain confirmation. */
const CONTINUE_RE = /\b(but|also|actually|and)\b/;

/**
 * Deterministic yes check. The model never decides a confirmation.
 * @param {string} text
 */
export function looksLikeYes(text) {
  const s = String(text).toLowerCase().replace(/['’]/g, '');
  if (NO_LEAD_RE.test(s) || NO_WORD_RE.test(s)) return false;
  return YES_RE.test(s) || s.includes('\u{1F44D}');
}

/**
 * A yes that stands alone: it reads as a yes, has no question mark, no "but/also/actually/and" continuation, and either
 * opens with a yes word (or is just a thumbs-up), in at most 12 words. Only this turn may confirm without the model.
 * @param {string} text
 */
export function isStandaloneYes(text) {
  const raw = String(text).trim();
  if (raw.includes('?') || !looksLikeYes(raw)) return false;
  const s = raw.toLowerCase().replace(/['’]/g, '');
  if (CONTINUE_RE.test(s)) return false;
  const stripped = s.replace(/^[\s\p{P}\p{S}]+/u, '');
  const words = s.split(/\s+/).filter(Boolean).length;
  if (words > 12) return false;
  // Opens with a yes word, or is only a thumbs-up. A yes word mid-sentence ("the price is perfect") never confirms.
  return YES_START_RE.test(stripped) || (stripped === '' && s.includes('\u{1F44D}'));
}

/**
 * The summary the visitor confirms. The server builds it from the snapshot, so the visitor sees exactly what gets saved.
 * @param {{ name: string, email: string, phone: string, company: string, requirements: string }} s
 */
export const OFF_TOPIC_REPLY = "I can only help with TrustedTechLeader's services. What would you like help with for your business?";

/** True when text looks like source code or a code block (fences, definitions, imports, or braces with statements). */
export function looksLikeCode(/** @type {string} */ text) {
  const t = String(text ?? '');
  if (t.includes('```')) return true;
  if (/^\s*(def |class |import |from \w+ import |function |const |let |var |public |#include|SELECT .+ FROM )/m.test(t)) return true;
  if (/\b(def|function)\s+\w+\s*\(/.test(t) || /=>\s*[{(]/.test(t)) return true;
  return /[{};]\s*\n.*[{};]/s.test(t) && /[=(]/.test(t);
}

const REPLY_MAX_CHARS = 200;
const REPLY_MAX_SENTENCES = 2;

/**
 * Backstop for the prompt's length rule: one line of chat, two sentences at most. Whitespace is flattened, whole sentences
 * are kept while they fit, and a single over-long sentence is cut at a word boundary.
 * @param {string} text
 */
export function limitReply(text) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= REPLY_MAX_CHARS && (flat.match(/[.!?](\s|$)/g) ?? []).length <= REPLY_MAX_SENTENCES) return flat;
  const sentences = flat.split(/(?<=[.!?])\s+/);
  let out = '';
  for (const s of sentences.slice(0, REPLY_MAX_SENTENCES)) {
    const next = out ? `${out} ${s}` : s;
    if (next.length > REPLY_MAX_CHARS) break;
    out = next;
  }
  if (out) return out;
  const cut = flat.slice(0, REPLY_MAX_CHARS);
  const at = cut.lastIndexOf(' ');
  return `${(at > 60 ? cut.slice(0, at) : cut).replace(/[\s,;:-]+$/, '')}…`;
}

export function serverSummary(s) {
  const lines = [`Name: ${s.name}`, `Email: ${s.email}`, `Phone: ${s.phone || 'not given'}`];
  if (s.company) lines.push(`Business: ${s.company}`);
  lines.push(`Project: ${s.requirements}`);
  return `Here's what I have so far:\n${lines.map((l) => `• ${l}`).join('\n')}\nIs that all correct? Reply yes to confirm, or tell me what to change.`;
}

/** @param {{ name: string }} s */
const thankYou = (s) =>
  `Thanks, ${s.name.split(' ')[0]}! I've passed your details to Abdul, who will follow up by email. If you'd like to talk sooner, you can book a free 20-minute call at /book/.`;

const AI_FIELDS = Object.freeze(['name', 'email', 'phone', 'company', 'requirements']);
const emptyAi = () => ({
  name: '',
  email: '',
  phone: '',
  company: '',
  requirements: '',
  stage: 'gathering',
  replies: 0,
  aiAttempts: 0,
  confirmedAt: null,
  /** Id of the bot message that carries the latest server summary. A yes only confirms when it answers that message. */
  summaryMsgId: null,
  /** The fields the visitor was asked to confirm. The lead is saved from this, never from a later model answer. */
  summary: null,
});
const pickFields = (/** @type {any} */ s) => ({
  name: s?.name ?? '',
  email: s?.email ?? '',
  phone: s?.phone ?? '',
  company: s?.company ?? '',
  requirements: s?.requirements ?? '',
});
const normName = (/** @type {unknown} */ v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const normEmail = (/** @type {unknown} */ v) => String(v ?? '').trim().toLowerCase();
const normPhone = (/** @type {unknown} */ v) => String(v ?? '').replace(/\D/g, '');
const normText = (/** @type {unknown} */ v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
/** Identity for matching: name, email and phone, normalised. */
const sameIdentity = (/** @type {any} */ a, /** @type {any} */ b) =>
  normName(a.name) === normName(b.name) && normEmail(a.email) === normEmail(b.email) && normPhone(a.phone) === normPhone(b.phone);
/** The rest of the summary. Drift here does not block a yes. */
const sameOther = (/** @type {any} */ a, /** @type {any} */ b) =>
  normText(a.company) === normText(b.company) && normText(a.requirements) === normText(b.requirements);
/** AI replies after which the server shows the summary even if the model has not said it is ready (name, email and project known). */
const MAX_GATHER_REPLIES = 8;
const summaryComplete = (/** @type {any} */ s) => Boolean(s && s.name && s.email && s.requirements);

/** Strips control characters and caps length. Used for lead fields the model returned. */
const tidy = (/** @type {unknown} */ value, /** @type {number} */ max) =>
  String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);

/** A valid email or '' (an address that fails cleanEmail is dropped). */
function safeEmail(/** @type {unknown} */ value) {
  if (!value) return '';
  try {
    return cleanEmail(value);
  } catch {
    return '';
  }
}

/**
 * The chat logic, without HTTP. Routes (index.mjs) map requests onto these methods.
 * Every write goes through store.update, so a check and its write are one step.
 *
 * @param {{
 *   store: { read: () => any, update: (fn: (draft: any) => any) => Promise<any> },
 *   leadStore: { recordEvent: (input: object) => Promise<{ id: string } | null>, get?: (id: string) => Promise<any> },
 *   mailer: { configured: boolean, send: (msg: object) => Promise<unknown> },
 *   config: { owner: { email: string | null, notifyEmails?: string[], timezone: string } },
 *   log: { error: (msg: string) => void, warn?: (msg: string) => void },
 *   now: () => number,
 *   maxOpenConversations?: number,
 *   getAi?: (() => { reply: (input: any) => Promise<any> } | null),
 *   ai?: { reply: (input: { system: string, history: { from: string, text: string }[] }) => Promise<{ reply: string, lead: any, stage: string }> } | null,
 *   aiCallsPerHour?: number,
 * }} deps
 *   ai: a fixed Gemini client (tests), or null when AI is off. getAi: returns the current client on each call, so a key saved
 *   in the CRM takes effect without a restart. When getAi is given it wins over ai.
 */
export function createChatCore({
  store,
  leadStore,
  mailer,
  config,
  log,
  now,
  maxOpenConversations = MAX_OPEN_CONVERSATIONS,
  ai = null,
  getAi = null,
  aiCallsPerHour = GEMINI_CALLS_PER_HOUR,
}) {
  /** @type {Map<string, number[]>} send times per conversation, for the per-minute limit */
  const sendTimes = new Map();
  /** @type {number[]} model call times in the last hour */
  const aiCallTimes = [];
  const currentAi = getAi ?? (() => ai);
  /** @type {Map<string, Promise<unknown>>} turns in progress per conversation (per instance) */
  const turnChains = new Map();

  /** Runs fn after the previous turn of the same conversation has finished. */
  function serialTurn(/** @type {string} */ key, /** @type {() => Promise<any>} */ fn) {
    const prev = turnChains.get(key) ?? Promise.resolve();
    const run = prev.then(fn);
    /** @type {Promise<unknown>} */
    const tail = run.then(settle, settle);
    function settle() {
      if (turnChains.get(key) === tail) turnChains.delete(key);
    }
    turnChains.set(key, tail);
    return run;
  }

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

  /** One model call per slot. False when the hourly cap is used up. */
  function takeAiCallSlot(/** @type {number} */ t) {
    while (aiCallTimes.length && t - aiCallTimes[0] >= HOUR_MS) aiCallTimes.shift();
    if (aiCallTimes.length >= aiCallsPerHour) return false;
    aiCallTimes.push(t);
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

  /**
   * AI mode for this conversation: a client is configured, the bot is on, the owner has not taken over (lastOwnerReplyAt
   * is sticky even when old messages are trimmed) and the caps are not reached.
   */
  function aiOn(/** @type {any} */ conv, /** @type {any} */ settings) {
    return (
      Boolean(currentAi()) &&
      settings.enabled &&
      !conv.lastOwnerReplyAt &&
      (conv.ai?.replies ?? 0) < MAX_AI_REPLIES &&
      (conv.ai?.aiAttempts ?? 0) < MAX_AI_ATTEMPTS
    );
  }

  /**
   * Lead writes are held while AI mode runs and the visitor has not confirmed. Once confirmed, the owner has taken over,
   * or the AI has stopped, the legacy behaviour applies again.
   */
  function leadWritesHeld(/** @type {any} */ conv, /** @type {any} */ settings) {
    return aiOn(conv, settings) && !conv.ai?.confirmedAt;
  }

  function viewState(/** @type {any} */ conv, /** @type {any} */ settings) {
    return {
      status: conv.status,
      emailKnown: Boolean(conv.email),
      askEmail: !aiOn(conv, settings) && askEmailNow(conv, settings),
      ai: aiOn(conv, settings),
    };
  }

  /**
   * Automatic replies to one visitor message (rule bot). Order: keyword rule, else the offline message (once, and only
   * while the owner has not replied and is not inside business hours), then the email request (once).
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

  // ----- AI turn -----

  /** The last messages for the model, newest kept, within AI_HISTORY_MESSAGES and AI_HISTORY_CHARS. */
  function aiHistory(/** @type {any[]} */ messages) {
    /** @type {{ from: string, text: string }[]} */
    const picked = [];
    let chars = 0;
    for (let i = messages.length - 1; i >= 0 && picked.length < AI_HISTORY_MESSAGES; i--) {
      const m = messages[i];
      if (chars + m.text.length > AI_HISTORY_CHARS) break;
      picked.unshift({ from: m.from, text: m.text });
      chars += m.text.length;
    }
    return picked;
  }

  /** What one model turn needs. Built inside store.update (counts the attempt); the call itself happens outside it. */
  function aiPlan(/** @type {any} */ conv) {
    const state = (conv.ai ??= emptyAi());
    state.aiAttempts = (state.aiAttempts ?? 0) + 1;
    // Visitor-typed name and email are hints only (unconfirmed), so the model does not ask for them again.
    const known = {
      name: state.name || conv.name || '',
      email: state.email || conv.email || '',
      phone: state.phone || '',
      company: state.company || '',
      requirements: state.requirements || '',
    };
    return { system: buildSystemPrompt({ known, stage: state.stage }), history: aiHistory(conv.messages) };
  }

  /** Model call. Never throws: failures are logged by code only, and null means "use the rule-bot path". */
  async function callAi(/** @type {{ system: string, history: any[] }} */ plan) {
    const client = currentAi();
    if (!client) return null;
    if (!takeAiCallSlot(now())) {
      log.warn?.('Chat AI skipped (hourly limit)');
      return null;
    }
    try {
      return await client.reply(plan);
    } catch (err) {
      log.error(`Chat AI failed (${/** @type {any} */ (err)?.code ?? 'error'})`);
      return null;
    }
  }

  /**
   * Merges one model answer into the conversation (inside store.update) and decides the stage. The model is untrusted:
   * it can set 'gathering' or 'confirming' and nothing else. Its 'confirmed' is ignored. The reply the visitor sees is
   * the server summary whenever the stage becomes confirming, and never a claim of saving before confirmation.
   * @returns {{ reply: string, note: string }} note: a timeline line when the visitor changed details after confirming
   */
  function applyAi(/** @type {any} */ conv, /** @type {any} */ result, /** @type {string} */ visitorText) {
    const state = (conv.ai ??= emptyAi());
    const prevStage = state.stage;
    const wasConfirmed = Boolean(state.confirmedAt);
    const before = pickFields(state);

    // Merge: only non-empty, validated values overwrite. The email stays in conv.ai until the visitor confirms.
    const lead = result.lead;
    const incoming = {
      name: tidy(lead.name, LIMITS.name),
      email: safeEmail(tidy(lead.email, LIMITS.email)),
      phone: tidy(lead.phone, 50),
      company: tidy(lead.company, 200),
      requirements: tidy(lead.requirements, 2000),
    };
    for (const k of AI_FIELDS) if (incoming[k]) state[k] = incoming[k];
    const after = pickFields(state);

    let reply = limitReply(result.reply);
    // Backstop for the prompt's scope rule: a reply that carries code never reaches the visitor, whatever the model was told.
    if (looksLikeCode(result.reply)) reply = OFF_TOPIC_REPLY;
    let posted = false;
    let stage = 'gathering';
    // The summary starts only when the model says it has everything (it keeps asking for phone and business name until then),
    // or after MAX_GATHER_REPLIES so a model that never says so cannot stall a qualified lead. Once past gathering, stay past it.
    const readyForSummary = result.stage !== 'gathering' || prevStage !== 'gathering' || state.replies >= MAX_GATHER_REPLIES;
    if (summaryComplete(after) && readyForSummary) {
      const sum = state.summary;
      const yes = looksLikeYes(visitorText);
      // Re-snapshot when the identity changed, or when other details changed on a turn that is not a yes.
      const resnap = !sum || !sameIdentity(after, sum) || (!sameOther(after, sum) && !yes);
      if (prevStage === 'confirmed' && !resnap) {
        stage = 'confirmed';
      } else {
        stage = 'confirming';
        if (resnap) state.summary = pickFields(after);
        if (prevStage !== 'confirming' || resnap) {
          reply = serverSummary(state.summary);
          posted = true;
        } else if (!yes) {
          // The visitor asked something while confirming: answer it, then show the summary again so a later "yes" has
          // a summary to answer. The server text, not the model's claims, is what ends the turn.
          reply = SAVED_CLAIM_RE.test(reply) ? serverSummary(state.summary) : `${reply}\n\n${serverSummary(state.summary)}`;
          posted = true;
        }
      }
    }
    if (stage !== 'confirmed' && SAVED_CLAIM_RE.test(reply)) {
      reply = stage === 'confirming' ? serverSummary(state.summary) : AI_GATHER_REPLY;
      posted = stage === 'confirming';
    }
    state.stage = stage;
    state.replies += 1;

    // After confirmation, a changed detail is noted on the lead timeline (validated values only).
    let note = '';
    if (wasConfirmed) {
      const changed = AI_FIELDS.filter((k) => after[k] && after[k] !== before[k]);
      if (changed.length) note = `Visitor updated details: ${changed.map((k) => `${k} ${after[k].slice(0, 200)}`).join(', ')}`;
    }
    return { reply, note, posted };
  }

  /**
   * The visitor said yes to the server summary. Confirms from the snapshot, with no model call. Sets the conversation's
   * email and name from the snapshot, which is the first time an address reaches the conversation.
   */
  function confirmSummary(/** @type {any} */ conv) {
    const state = conv.ai;
    state.stage = 'confirmed';
    conv.email = state.summary.email;
    conv.name = state.summary.name;
  }

  /** The lead to record, once: stage confirmed, a complete summary, and not recorded before. Null otherwise. */
  function qualifiedLead(/** @type {any} */ conv) {
    const state = conv.ai;
    if (!state || state.stage !== 'confirmed' || state.confirmedAt || !summaryComplete(state.summary)) return null;
    const s = state.summary;
    return {
      email: s.email,
      name: s.name,
      phone: s.phone,
      company: s.company,
      requirements: s.requirements,
      source: conv.source ?? undefined,
      text: `AI-qualified chat lead\nRequirements: ${s.requirements}\n\n${transcriptText(conv.messages)}`,
    };
  }

  /** Records the AI-qualified lead. confirmedAt is set only on success, so a failure is retried on a later turn. */
  async function recordQualifiedLead(/** @type {string} */ id, /** @type {any} */ q) {
    try {
      const lead = await leadStore.recordEvent({
        email: q.email,
        name: q.name || undefined,
        phone: q.phone || undefined,
        company: q.company || undefined,
        type: 'chat.started',
        text: q.text,
        source: q.source,
        data: { qualifiedBy: 'ai' },
      });
      if (!lead) {
        log.error('Chat AI lead save returned no lead');
        return false;
      }
      await store.update((data) => {
        const c = findConv(data, id);
        if (c?.ai) {
          c.leadId = lead.id;
          c.ai.confirmedAt = iso(now());
        }
      });
      return true;
    } catch (err) {
      log.error(`Chat AI lead save failed (${/** @type {any} */ (err)?.code ?? 'error'})`);
      return false;
    }
  }

  /**
   * Second half of a model turn, after the visitor message is stored. Runs the model outside store.update, then writes the
   * reply (or the rule-bot fallback). If the owner took over while the model was thinking, the result is discarded.
   * Call it with the conversation's turn lock held.
   * @returns {Promise<object[]>} the bot messages added (raw, not yet public)
   */
  async function completeAiTurn(/** @type {string} */ id, /** @type {{ system: string, history: any[] }} */ plan, /** @type {string} */ text) {
    const result = await callAi(plan);
    /** @type {{ who: { email: string, name: string }, text: string } | null} */
    let note = null;
    const added = await store.update((data) => {
      const conv = findConv(data, id);
      if (!conv) return [];
      const settings = data.settings;
      const t = now();
      // Takeover while the model was running: add nothing, apply nothing, save nothing.
      if (conv.lastOwnerReplyAt || !settings.enabled) return [];
      if (result) {
        const applied = applyAi(conv, result, text);
        if (applied.note) note = { who: { email: conv.ai.summary?.email || '', name: conv.name }, text: applied.note };
        const msg = addMessage(conv, 'bot', applied.reply, t);
        if (applied.posted) conv.ai.summaryMsgId = msg.id;
        return [msg];
      }
      // Model failed or was skipped: the rule bot answers as before. If it has nothing, a plain fallback line goes out.
      const out = runBot(conv, settings, text, t);
      if (!out.length) out.push(addMessage(conv, 'bot', conv.email ? AI_FALLBACK_MESSAGE : AI_FALLBACK_ASK_EMAIL, t));
      return out;
    });
    if (note) await appendToLead(note.who, note.text);
    return added;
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

      /** @type {any} */
      let plan = null;
      let held = false;
      await store.update((data) => {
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
          ai: null,
        };
        if (settings.enabled && settings.greeting) addMessage(conv, 'bot', settings.greeting, t);
        addMessage(conv, 'visitor', text, t);
        held = leadWritesHeld(conv, settings);
        if (aiOn(conv, settings)) plan = aiPlan(conv);
        else runBot(conv, settings, text, t);
        data.conversations.push(conv);
      });

      // The model call and the owner email run side by side. Neither waits for the other.
      const jobs = [];
      if (email && !held) jobs.push(linkLead(id));
      jobs.push(notifyOwner('new', { name, email, text }));
      if (plan) jobs.push(completeAiTurn(id, plan, text));
      await Promise.all(jobs);

      const data = store.read();
      const conv = findConv(data, id);
      return { id, token, messages: conv.messages.map(publicMessage), ...viewState(conv, data.settings) };
    },

    /**
     * A visitor message. Reopens a closed conversation. Returns the messages this call added (visitor and bot).
     * A yes to the server summary confirms with no model call. Every other turn asks the model.
     * @param {{ id: unknown, token: unknown, text: unknown }} input
     */
    async send(input) {
      const text = cleanText('message', input.text, LIMITS.message);
      return serialTurn(String(input.id), async () => {
        const t = now();
        let notify = null;
        let lead = null;
        let held = false;
        /** @type {any} */
        let plan = null;
        /** @type {any} */
        let pendingLead = null;
        /** @type {{ who: { email: string, name: string }, text: string } | null} */
        let reconfirm = null;
        const added = await store.update((data) => {
          const conv = verified(data, input.id, input.token);
          if (!takeSendSlot(conv.id, t)) throw rateLimited();
          const settings = data.settings;
          const quiet = t - Date.parse(conv.lastActivityAt) >= SILENCE_MS;
          const gapOk = !conv.lastNotifiedAt || t - Date.parse(conv.lastNotifiedAt) >= NOTIFY_GAP_MS;

          const out = [addMessage(conv, 'visitor', text, t)];
          conv.status = 'open';
          conv.closedAt = null;
          conv.lastVisitorAt = iso(t);
          conv.lastActivityAt = iso(t);
          held = leadWritesHeld(conv, settings);

          const live = Boolean(currentAi()) && settings.enabled && !conv.lastOwnerReplyAt;
          // Only a standalone yes to the latest bot message, and that message must be the server summary.
          const lastBot = [...conv.messages].reverse().find((m) => m.from === 'bot');
          const onSummary = Boolean(lastBot) && lastBot.id === conv.ai?.summaryMsgId;
          const yesToSummary =
            live && conv.ai?.stage === 'confirming' && summaryComplete(conv.ai.summary) && onSummary && isStandaloneYes(text);
          if (yesToSummary) {
            const s = conv.ai.summary;
            const wasRecorded = Boolean(conv.ai.confirmedAt);
            confirmSummary(conv);
            out.push(addMessage(conv, 'bot', thankYou(s), t));
            if (wasRecorded) {
              reconfirm = {
                who: { email: s.email, name: s.name },
                text: `Visitor confirmed details: ${s.name}, ${s.email}, ${s.phone || 'no phone'}`,
              };
            }
          } else if (aiOn(conv, settings)) {
            plan = aiPlan(conv);
          } else {
            out.push(...runBot(conv, settings, text, t));
          }
          // A confirmed summary whose save failed earlier is retried on this turn.
          pendingLead = qualifiedLead(conv);

          if (quiet && gapOk) {
            conv.lastNotifiedAt = iso(t);
            notify = { kind: 'returned', name: conv.name, email: conv.email, text };
          }
          lead = { email: conv.email, name: conv.name };
          return out;
        });

        if (notify) await notifyOwner(notify.kind, notify);
        if (pendingLead) await recordQualifiedLead(String(input.id), pendingLead);
        if (reconfirm) await appendToLead(reconfirm.who, reconfirm.text);
        if (!held) await appendToLead(lead, `Visitor: ${text}`);
        const bot = plan ? await completeAiTurn(String(input.id), plan, text) : [];

        const data = store.read();
        const conv = findConv(data, input.id);
        return { messages: [...added, ...bot].map(publicMessage), ...viewState(conv, data.settings) };
      });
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
     * While AI mode holds lead writes (before confirmation), only the conversation is updated.
     * @param {{ id: unknown, token: unknown, name?: unknown, email: unknown }} input
     */
    async identify(input) {
      const email = cleanEmail(input.email);
      const name = cleanText('name', input.name, LIMITS.name, { required: false, multiline: false });
      const { changed, held } = await store.update((data) => {
        const conv = verified(data, input.id, input.token);
        if (name) conv.name = name;
        const same = conv.email !== '' && conv.email.toLowerCase() === email.toLowerCase();
        if (!same) conv.email = email;
        return { changed: !same, held: leadWritesHeld(conv, data.settings) };
      });
      if (changed && !held) await linkLead(/** @type {string} */ (input.id));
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

    /** An owner reply. Needs an open conversation. Also appended to the lead timeline. An owner reply is a takeover. */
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
        return { message: publicMessage(msg), email: conv.email, name: conv.name, leadId: conv.leadId };
      });
      // After a takeover the lead is linked from the email, as before AI mode (held lead writes are released here).
      if (!result.leadId && result.email) await linkLead(id);
      await appendToLead({ email: result.email, name: result.name }, `Reply from us: ${text}`);
      return result.message;
    },

    /**
     * Retry sweep (job 'ai-lead-retry'): records any confirmed summary whose lead save failed. Each conversation runs
     * under its turn lock, so the sweep never races a visitor turn. Returns the number of leads saved.
     */
    async retryQualifiedLeads() {
      const ids = store.read().conversations.filter((c) => qualifiedLead(c)).map((c) => c.id);
      let saved = 0;
      for (const id of ids) {
        const ok = await serialTurn(id, async () => {
          const c = findConv(store.read(), id);
          const q = c ? qualifiedLead(c) : null;
          return q ? recordQualifiedLead(id, q) : false;
        });
        if (ok) saved += 1;
      }
      return saved;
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
