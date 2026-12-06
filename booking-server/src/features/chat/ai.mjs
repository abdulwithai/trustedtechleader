/**
 * Gemini client for the website chat. This is the only module that talks to Google.
 *
 * The API key travels only in the x-goog-api-key header. It never goes in the URL, an error message or a log line.
 * Errors are AiError with a short `code` (ai_timeout, ai_network, ai_http_<status>, ai_bad_output). Callers log the code only.
 *
 * Endpoint and body shape follow the Gemini REST docs (generateContent with JSON response mode).
 */

export const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';
export const DEFAULT_MODEL = 'gemini-3.8-flash';
export const STAGES = Object.freeze(['gathering', 'confirming', 'confirmed']);
/** Maximum length of each lead field the model returns. Longer values are cut, not rejected. */
export const LEAD_LIMITS = Object.freeze({ name: 100, email: 254, phone: 50, company: 200, requirements: 2000 });
export const REPLY_MAX = 1500;
const MAX_OUTPUT_TOKENS = 2048;
/**
 * Thinking is turned off only for gemini-2.5 models, the only ones documented to accept thinkingBudget 0.
 * Other models (Gemini 3.x uses thinkingLevel) get no thinkingConfig. maxOutputTokens still caps the answer.
 */
const THINKING_BUDGET = 0;
/**
 * Some model/body combinations answer HTTP 400 to thinkingConfig. On a 400 that carried it, the client retries once
 * without it. If that works, this client stops sending it (see createGeminiClient).
 */
const RETRY_WITHOUT_THINKING_ON_400 = true;
/** The error body is read up to this many bytes. Only a few short fields are used from it. */
const ERROR_BODY_MAX_BYTES = 4096;
const DETAIL_MAX = 240;
const REASON_RE = /^[A-Z][A-Z0-9_]{2,60}$/;
/** Per request. The frontend waits up to 30 s, so the model call must end well before that. */
export const DEFAULT_TIMEOUT_MS = 9000;

export class AiError extends Error {
  /**
   * @param {string} code
   * @param {string} message fixed text, never provider text
   * @param {{ reason?: string, detail?: string }} [extra] Google's reason token and a short cleaned message, when present
   */
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'AiError';
    this.code = code;
    if (extra.reason) this.reason = extra.reason;
    if (extra.detail) this.detail = extra.detail;
  }
}

/** JSON schema the model must follow (Gemini responseSchema subset). */
export const RESPONSE_SCHEMA = Object.freeze({
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING', description: 'The next chat message to the visitor. 2 to 4 short sentences.' },
    lead: {
      type: 'OBJECT',
      description: 'Every lead detail known so far. Use an empty string for anything unknown.',
      properties: {
        name: { type: 'STRING' },
        email: { type: 'STRING' },
        phone: { type: 'STRING' },
        company: { type: 'STRING' },
        requirements: { type: 'STRING' },
      },
      required: ['name', 'email', 'phone', 'company', 'requirements'],
    },
    stage: { type: 'STRING', enum: [...STAGES] },
  },
  required: ['reply', 'lead', 'stage'],
});

const bad = () => new AiError('ai_bad_output', 'Chat AI returned an unusable answer');
const isObject = (/** @type {unknown} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * Checks the model's JSON and returns the validated shape. Throws ai_bad_output for anything else.
 * @param {string} text
 * @returns {{ reply: string, lead: Record<keyof typeof LEAD_LIMITS, string>, stage: string }}
 */
export function parseAiOutput(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw bad();
  }
  if (!isObject(value)) throw bad();
  const reply = typeof value.reply === 'string' ? value.reply.trim() : '';
  if (reply.length < 1 || reply.length > REPLY_MAX) throw bad();
  if (!isObject(value.lead)) throw bad();
  if (!STAGES.includes(/** @type {string} */ (value.stage))) throw bad();

  /** @type {Record<string, string>} */
  const lead = {};
  for (const [key, max] of Object.entries(LEAD_LIMITS)) {
    const raw = value.lead[key] ?? '';
    if (typeof raw !== 'string') throw bad();
    lead[key] = raw.trim().slice(0, max);
  }
  return { reply, lead: /** @type {any} */ (lead), stage: /** @type {string} */ (value.stage) };
}

/**
 * Maps chat messages to Gemini contents: visitor is 'user', bot and owner are 'model'.
 * Consecutive turns with the same role are merged, and leading 'model' turns are dropped (Gemini wants a user turn first).
 * @param {{ from: string, text: string }[]} history
 */
export function toContents(history) {
  /** @type {{ role: 'user' | 'model', parts: { text: string }[] }[]} */
  const out = [];
  for (const m of history) {
    const text = String(m.text ?? '');
    if (!text) continue;
    const role = m.from === 'visitor' ? 'user' : 'model';
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts[0].text += `\n${text}`;
    else out.push({ role, parts: [{ text }] });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

/**
 * @param {{
 *   apiKey: string,
 *   model?: string,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 * }} options
 */
export function createGeminiClient({ apiKey, model = DEFAULT_MODEL, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  if (!apiKey) throw new Error('createGeminiClient needs an API key');
  const url = `${GEMINI_ORIGIN}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  /** Only gemini-2.5 models are sent thinkingConfig at all. */
  const canSendThinking = /^gemini-2\.5/.test(model);
  /** Set once a retry without thinkingConfig has succeeded. From then on this client omits it. */
  let thinkingRejected = false;

  /**
   * One HTTP call plus parsing of its answer. Throws AiError.
   * @param {{ system: string, history: { from: string, text: string }[] }} input
   * @param {boolean} withThinking
   */
  async function send({ system, history }, withThinking) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: toContents(history),
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
        temperature: 0.6,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        ...(withThinking ? { thinkingConfig: { thinkingBudget: THINKING_BUDGET } } : {}),
      },
    };
    const signal = AbortSignal.timeout(timeoutMs);
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (isTimeout(err)) throw new AiError('ai_timeout', 'Chat AI timed out');
      throw new AiError('ai_network', 'Chat AI request failed');
    }
    if (!res.ok) {
      const info = await readGoogleError(res, apiKey);
      throw new AiError(`ai_http_${res.status}`, `Chat AI returned HTTP ${res.status}`, info);
    }

    let json;
    try {
      json = await res.json();
    } catch (err) {
      if (isTimeout(err)) throw new AiError('ai_timeout', 'Chat AI timed out');
      throw bad();
    }
    // Blocked or filtered: no candidate, a block reason, or a SAFETY finish. Not a model format problem.
    const candidate = Array.isArray(json?.candidates) ? json.candidates[0] : undefined;
    if (!candidate || json?.promptFeedback?.blockReason || candidate.finishReason === 'SAFETY') {
      throw new AiError('ai_blocked', 'Chat AI blocked the request');
    }
    // A cut-off answer is not usable JSON for our shape. It is a format problem, not a block.
    if (candidate.finishReason === 'MAX_TOKENS') throw bad();
    const parts = candidate.content?.parts;
    const text = Array.isArray(parts) ? parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('') : '';
    if (!text) throw bad();
    return parseAiOutput(text);
  }

  return {
    /**
     * One model turn. Resolves with { reply, lead, stage } or throws AiError.
     * A 400 on a request that carried thinkingConfig is retried once without it (RETRY_WITHOUT_THINKING_ON_400).
     * @param {{ system: string, history: { from: string, text: string }[] }} input
     */
    async reply(input) {
      const withThinking = canSendThinking && !thinkingRejected;
      if (!withThinking || !RETRY_WITHOUT_THINKING_ON_400) return send(input, withThinking);
      try {
        return await send(input, true);
      } catch (err) {
        if (!(err instanceof AiError) || err.code !== 'ai_http_400') throw err;
        const out = await send(input, false);
        thinkingRejected = true;
        return out;
      }
    },
  };
}

/**
 * Reads the start of a failed response (at most ERROR_BODY_MAX_BYTES) and keeps Google's reason token and a cleaned
 * message. Never throws: a body that is not JSON gives no extra fields. The API key is removed from the message.
 * @param {Response} res
 * @param {string} apiKey
 * @returns {Promise<{ reason?: string, detail?: string }>}
 */
async function readGoogleError(res, apiKey) {
  try {
    const reader = res.body?.getReader?.();
    if (!reader) return {};
    const chunks = [];
    let total = 0;
    while (total < ERROR_BODY_MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    reader.cancel().catch(() => {});
    const bytes = new Uint8Array(Math.min(total, ERROR_BODY_MAX_BYTES));
    let offset = 0;
    for (const chunk of chunks) {
      const part = chunk.subarray(0, bytes.length - offset);
      bytes.set(part, offset);
      offset += part.length;
    }
    const error = JSON.parse(new TextDecoder().decode(bytes))?.error;
    if (!isObject(error)) return {};

    const details = Array.isArray(error.details) ? error.details : [];
    const detailReason = details
      .map((d) => (isObject(d) ? d.reason : undefined))
      .find((r) => typeof r === 'string' && REASON_RE.test(r));
    const status = typeof error.status === 'string' && REASON_RE.test(error.status) ? error.status : undefined;
    const reason = detailReason ?? status;

    let detail;
    if (typeof error.message === 'string') {
      detail = error.message
        .replaceAll(apiKey, '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, DETAIL_MAX)
        .trim();
    }
    return { ...(reason ? { reason } : {}), ...(detail ? { detail } : {}) };
  } catch {
    return {};
  }
}

/** @param {unknown} err */
function isTimeout(err) {
  const name = /** @type {any} */ (err)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}
