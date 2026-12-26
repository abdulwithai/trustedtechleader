import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { ApiError, ValidationError } from '../../errors.mjs';
import { createJsonFile } from '../json-file.mjs';
import { createGeminiClient, DEFAULT_MODEL } from './ai.mjs';

/**
 * The Gemini key and model for the website chat, set from the CRM settings page.
 *
 * The file is DATA_DIR/ai-settings.json (owner-only, atomic). The key is stored only as AES-256-GCM ciphertext.
 * The AES key comes from HKDF over config.crm.sessionSecret. Rotating that secret makes the stored key unreadable:
 * then the key counts as not set and status().needsReentry is true.
 *
 * Precedence: the saved key wins over GEMINI_API_KEY. Env is the fallback. CHAT_AI_ENABLED=false turns AI off either way.
 * Nothing in this module returns or logs the key. Only status() (last 4 characters) leaves it.
 */

export const FILE_NAME = 'ai-settings.json';
export const VERSION = 1;
export const KEY_MIN = 20;
export const KEY_MAX = 200;
export const MODEL_RE = /^[A-Za-z0-9._-]{1,100}$/;
/** Visible ASCII only (no spaces or control characters), so the key is safe in an HTTP header. Newer Google keys contain dots. */
const KEY_CHARS_RE = /^[!-~]+$/;
const HKDF_SALT = 'ttl-ai-settings';
/** HKDF info. Changing it makes every stored key unreadable. */
const CONTEXT = 'ttl-gemini-key';
/** GCM additional data: binds the ciphertext to this context and format version. */
const AAD = Buffer.from(`${CONTEXT}|v1`);
const TAG_BYTES = 16;
export const TEST_PER_MINUTE = 5;
const MINUTE_MS = 60_000;

/** @param {unknown} value @returns {string} */
export function validateApiKey(value) {
  if (typeof value !== 'string') throw new ValidationError('The API key must be text.');
  if (value.length < KEY_MIN || value.length > KEY_MAX) {
    throw new ValidationError(`The API key must be ${KEY_MIN} to ${KEY_MAX} characters.`);
  }
  if (!KEY_CHARS_RE.test(value)) {
    throw new ValidationError('The API key has characters that are not allowed. Copy it again from Google AI Studio, with no spaces.');
  }
  return value;
}

/** @param {unknown} value @returns {string} */
export function validateModel(value) {
  if (typeof value !== 'string' || !MODEL_RE.test(value)) {
    throw new ValidationError('The model must be a model id such as gemini-3.5-flash.');
  }
  return value;
}

/**
 * Checks a PUT body. apiKey undefined or '' means keep the saved key. model '' means use the env or default model.
 * @param {unknown} input
 * @returns {{ apiKey?: string, model?: string | null, enabled?: boolean }}
 */
export function parseAiSettingsInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Send an object with apiKey, model or enabled.');
  const record = /** @type {Record<string, unknown>} */ (input);
  for (const name of Object.keys(record)) {
    if (!['apiKey', 'model', 'enabled'].includes(name)) throw new ValidationError('Unknown field in the request.');
  }
  /** @type {{ apiKey?: string, model?: string | null, enabled?: boolean }} */
  const out = {};
  if (record.apiKey !== undefined && record.apiKey !== '') out.apiKey = validateApiKey(record.apiKey);
  if (record.model !== undefined) out.model = record.model === '' ? null : validateModel(record.model);
  if (record.enabled !== undefined) {
    if (typeof record.enabled !== 'boolean') throw new ValidationError('enabled must be true or false.');
    out.enabled = record.enabled;
  }
  return out;
}

/** @param {Buffer | string} secret */
function deriveKey(secret) {
  return Buffer.from(hkdfSync('sha256', secret, HKDF_SALT, CONTEXT, 32));
}

/**
 * Encrypts the key. Format: v1.<iv>.<tag>.<ciphertext>, each part base64url. A fresh random IV on every call.
 * @param {string} plain
 * @param {string} secret
 */
export function encryptKey(plain, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(AAD);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}

/**
 * Returns the key, or null when the text is malformed or the secret does not match. Never throws, never says why.
 * @param {string} cipherText
 * @param {string | null} secret
 * @returns {string | null}
 */
export function decryptKey(cipherText, secret) {
  try {
    if (!secret) return null;
    const [version, iv, tag, body] = String(cipherText).split('.');
    if (version !== 'v1' || !iv || !tag || !body) return null;
    const tagBuf = Buffer.from(tag, 'base64url');
    if (tagBuf.length !== TAG_BYTES) return null;
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret), Buffer.from(iv, 'base64url'), { authTagLength: TAG_BYTES });
    decipher.setAAD(AAD);
    decipher.setAuthTag(tagBuf);
    const plain = Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
    return KEY_CHARS_RE.test(plain) && plain.length >= KEY_MIN && plain.length <= KEY_MAX ? plain : null;
  } catch {
    return null;
  }
}

export function defaultAiData() {
  return { version: VERSION, model: null, enabled: true, keyCipher: null };
}

/**
 * Startup and pre-write check. Messages go in the startup error, so they carry no secrets.
 * @param {any} data
 */
export function validateAiData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
  if (data.version !== VERSION) throw new Error('unsupported version');
  if (typeof data.enabled !== 'boolean') throw new Error('enabled must be true or false');
  if (data.model !== null && (typeof data.model !== 'string' || !MODEL_RE.test(data.model))) throw new Error('model is not valid');
  if (data.keyCipher !== null && typeof data.keyCipher !== 'string') throw new Error('keyCipher must be text or null');
}

/**
 * @param {{
 *   dataDir: string,
 *   secret?: string | null,
 *   env?: { apiKey?: string | null, model?: string, envEnabled?: boolean },
 *   now?: () => number,
 * }} options
 *   secret: config.crm.sessionSecret. env: the GEMINI_* and CHAT_AI_ENABLED values from config.chatAi.
 */
export async function createAiSettings({ dataDir, secret = null, env = {}, now = Date.now }) {
  const store = await createJsonFile({ file: resolve(dataDir, FILE_NAME), initial: defaultAiData, validate: validateAiData });
  const envKey = env.apiKey || null;
  const envModel = env.model || DEFAULT_MODEL;
  const envSwitch = env.envEnabled !== false;

  /** @param {string | null} cipher */
  const loadKey = (cipher) => {
    if (!cipher) return { key: null, needsReentry: false };
    const key = decryptKey(cipher, secret);
    return key ? { key, needsReentry: false } : { key: null, needsReentry: true };
  };
  /** In-memory copy of the saved key (decrypted once per change, not per request). */
  let saved = loadKey(store.read().keyCipher);
  /** @type {number[]} */
  let testTimes = [];

  /** The key in use and its source. A saved key that cannot be decrypted is ignored, so env applies. */
  function snapshot() {
    const data = store.read();
    const key = saved.key ?? envKey;
    const source = saved.key ? 'ui' : envKey ? 'env' : 'none';
    const model = data.model ?? envModel;
    const enabled = data.enabled;
    return { key, source, model, enabled, needsReentry: saved.needsReentry, active: Boolean(key) && enabled && envSwitch };
  }

  const api = {
    /** What the settings page shows. Only the last 4 characters of the key. */
    status() {
      const s = snapshot();
      return {
        configured: s.source !== 'none',
        source: s.source,
        last4: s.key ? s.key.slice(-4) : null,
        model: s.model,
        enabled: s.enabled,
        needsReentry: s.needsReentry,
        active: s.active,
      };
    },

    /** Used by the chat core on each turn: the key and model when AI is on, else null. */
    effective() {
      const s = snapshot();
      return s.active ? { key: /** @type {string} */ (s.key), model: s.model } : null;
    },

    /** Used by the connection test: the key in use, whether or not AI is switched on. Null when there is no key. */
    testTarget() {
      const s = snapshot();
      return s.key ? { key: s.key, model: s.model } : null;
    },

    /** @param {unknown} input */
    async save(input) {
      const changes = parseAiSettingsInput(input);
      let cipher = null;
      if (changes.apiKey !== undefined) {
        if (!secret) throw new ApiError(503, 'ai_settings_unavailable', 'Saving a key needs the CRM session secret on the server.');
        cipher = encryptKey(changes.apiKey, secret);
      }
      await store.update((draft) => {
        if (cipher !== null) draft.keyCipher = cipher;
        if (changes.model !== undefined) draft.model = changes.model;
        if (changes.enabled !== undefined) draft.enabled = changes.enabled;
      });
      if (changes.apiKey !== undefined) saved = { key: changes.apiKey, needsReentry: false };
      return api.status();
    },

    /** Removes the saved key. Env GEMINI_API_KEY takes over if it is set. */
    async removeKey() {
      await store.update((draft) => {
        draft.keyCipher = null;
      });
      saved = { key: null, needsReentry: false };
      return api.status();
    },

    /** One slot per call. False past TEST_PER_MINUTE calls in the last minute (in-process only). */
    takeTestSlot() {
      const t = now();
      testTimes = testTimes.filter((ts) => t - ts < MINUTE_MS);
      if (testTimes.length >= TEST_PER_MINUTE) return false;
      testTimes.push(t);
      return true;
    },
  };
  return api;
}

/**
 * Returns getAi() for the chat core: the current client, or null when AI is off. A new client is built only when the key
 * or model changes, so a saved key takes effect on the next turn without a restart.
 * @param {{ effective: () => { key: string, model: string } | null }} settings
 * @returns {() => ReturnType<typeof createGeminiClient> | null}
 */
export function createAiProvider(settings) {
  /** @type {{ key: string, model: string, client: ReturnType<typeof createGeminiClient> } | null} */
  let cached = null;
  return function getAi() {
    const eff = settings.effective();
    if (!eff) return null;
    if (!cached || cached.key !== eff.key || cached.model !== eff.model) {
      cached = { key: eff.key, model: eff.model, client: createGeminiClient({ apiKey: eff.key, model: eff.model }) };
    }
    return cached.client;
  };
}
