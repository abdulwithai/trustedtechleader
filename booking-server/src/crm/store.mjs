import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ApiError, ValidationError } from '../errors.mjs';
import { renameWithRetry, StoreError } from '../store-file.mjs';

/**
 * CRM lead store: all leads in one JSON file (dataDir/leads.json), kept in memory and written atomically.
 * Same rules as store-file.mjs: owner-only permissions, serialized writes, temp file + rename,
 * and refuse to start on a corrupt file so nothing is overwritten.
 *
 * Lead shape:
 *   { id, name, email, emailLower, phone, company, website, status, tags, value, nextFollowUp,
 *     firstSource, lastSource, createdAt, updatedAt, timeline: [{ id, at, type, text, data? }] }
 */

export const FILE_NAME = 'leads.json';
export const STATUSES = Object.freeze(['new', 'contacted', 'qualified', 'proposal', 'won', 'lost']);
export const TIMELINE_TYPES = Object.freeze([
  'created',
  'booking.booked',
  'booking.rescheduled',
  'booking.cancelled',
  'contact.message',
  'note',
  'status',
  'edit',
  // Feature plug-ins (src/features): forms, chat, campaigns.
  'form.submitted',
  'chat.started',
  'chat.message',
  'campaign.email',
  'campaign.unsubscribed',
]);
/** Event types that may create a lead when none exists for the email. */
const LEAD_CREATING_TYPES = Object.freeze(['booking.booked', 'contact.message', 'form.submitted', 'chat.started']);
export const TIMELINE_MAX = 500;
export const SOURCE_JSON_MAX = 2048;
export const LIMITS = Object.freeze({
  name: 200,
  email: 254,
  company: 200,
  website: 300,
  phone: 50,
  note: 5000,
  tag: 40,
  tags: 20,
  query: 200,
});

const SORTS = Object.freeze(['updated', 'created', 'name', 'nextFollowUp', 'value']);
const EDITABLE = Object.freeze(['name', 'email', 'phone', 'company', 'website', 'status', 'tags', 'value', 'nextFollowUp']);
const EDIT_LABELS = { nextFollowUp: 'next follow-up' };
const VERSION = 1;
const DIR_MODE = 0o700; // personal data: owner only
const FILE_MODE = 0o600;
const TMP_PATTERN = /^leads\.json\..*\.tmp$/;
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const MAX_MS = 8.64e15;

const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();

/**
 * Validates the file content. Throws StoreError on anything unexpected.
 * @param {string} raw
 * @param {string} file
 */
export function parseLeadsFile(raw, file) {
  const refuse = (reason) =>
    new StoreError(`Lead data file ${reason}: ${file}. Refusing to start so nothing is overwritten. Fix or move the file aside, then start again.`);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw refuse('is corrupt (not valid JSON)');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.leads)) throw refuse('has an unexpected shape');
  data.leads.forEach((lead, i) => {
    const ok = lead && typeof lead === 'object'
      && typeof lead.id === 'string'
      && typeof lead.name === 'string'
      && typeof lead.emailLower === 'string'
      && STATUSES.includes(lead.status)
      && Array.isArray(lead.tags)
      && Array.isArray(lead.timeline)
      && typeof lead.createdAt === 'string'
      && typeof lead.updatedAt === 'string';
    if (!ok) throw refuse(`has an invalid record at index ${i}`);
  });
  return data.leads;
}

/**
 * Cleans text: strips control characters and clamps length. Single-line fields also lose line breaks.
 * @param {string} field
 * @param {unknown} value
 * @param {number} max
 * @param {{ multiline?: boolean }} [opts]
 */
function text(field, value, max, { multiline = false } = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' && typeof value !== 'number') throw new ValidationError(`${field} must be text`);
  let out = String(value).replace(CONTROL_RE, '');
  out = multiline ? out.trim() : out.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  return out.length > max ? out.slice(0, max).trim() : out;
}

/** Returns the value only when its JSON form fits in SOURCE_JSON_MAX bytes; otherwise null. */
function capJson(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  let json;
  try {
    json = JSON.stringify(value);
  } catch {
    return null;
  }
  return Buffer.byteLength(json) <= SOURCE_JSON_MAX ? JSON.parse(json) : null;
}

/** @param {unknown} value */
function normalizeEmail(value) {
  const email = text('email', value, LIMITS.email);
  if (!EMAIL_RE.test(email)) throw new ValidationError('email must be a valid email address');
  return email;
}

/** @param {unknown} value */
function normalizeTags(value) {
  if (value === undefined || value === null || value === '') return [];
  let list;
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') list = value.split(',');
  else throw new ValidationError('tags must be a list');
  const out = [];
  const seen = new Set();
  for (const raw of list.slice(0, 200)) {
    if (typeof raw !== 'string') throw new ValidationError('tags must be text');
    const tag = text('tag', raw, LIMITS.tag);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= LIMITS.tags) break;
  }
  return out;
}

/** @param {unknown} value */
function normalizeValue(value) {
  if (value === undefined || value === null) return null;
  const number = typeof value === 'string' ? (value.trim() === '' ? null : Number(value.trim())) : value;
  if (number === null) return null;
  if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 || number > 1e12) {
    throw new ValidationError('value must be a number from 0 to 1000000000000');
  }
  return Math.round(number * 100) / 100;
}

/** Accepts YYYY-MM-DD (stored as is) or any Date-parsable instant (stored as ISO). */
function normalizeFollowUp(value) {
  if (value === undefined || value === null || value === '') return null;
  const raw = text('nextFollowUp', value, 40);
  if (DATE_ONLY_RE.test(raw)) {
    const probe = new Date(`${raw}T00:00:00Z`);
    if (Number.isNaN(probe.getTime()) || probe.toISOString().slice(0, 10) !== raw) {
      throw new ValidationError('nextFollowUp must be a valid date');
    }
    return raw;
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) throw new ValidationError('nextFollowUp must be a valid date');
  return iso(ms);
}

/** @param {unknown} value */
function normalizeStatus(value) {
  if (!STATUSES.includes(/** @type {string} */ (value))) {
    throw new ValidationError(`status must be one of: ${STATUSES.join(', ')}`);
  }
  return /** @type {string} */ (value);
}

/** Field normalizers. Each throws ValidationError on bad input. */
const NORMALIZERS = {
  name: (/** @type {unknown} */ v) => {
    const name = text('name', v, LIMITS.name);
    if (!name) throw new ValidationError('name is required');
    return name;
  },
  email: normalizeEmail,
  phone: (/** @type {unknown} */ v) => text('phone', v, LIMITS.phone),
  company: (/** @type {unknown} */ v) => text('company', v, LIMITS.company),
  website: (/** @type {unknown} */ v) => text('website', v, LIMITS.website),
  status: normalizeStatus,
  tags: normalizeTags,
  value: normalizeValue,
  nextFollowUp: normalizeFollowUp,
};

/** @param {unknown} value @param {number} fallback */
function parseAt(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const ms = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_MS ? ms : fallback;
}

/** Summary for lists and CSV: everything except the timeline, plus lastActivityAt. */
function summarize(lead) {
  const { timeline, ...rest } = lead;
  const last = timeline[timeline.length - 1];
  return structuredClone({ ...rest, lastActivityAt: last ? last.at : lead.updatedAt });
}

const SORT_FNS = {
  updated: (/** @type {any} */ a, /** @type {any} */ b) => b.updatedAt.localeCompare(a.updatedAt),
  created: (/** @type {any} */ a, /** @type {any} */ b) => b.createdAt.localeCompare(a.createdAt),
  name: (/** @type {any} */ a, /** @type {any} */ b) => a.name.localeCompare(b.name),
  nextFollowUp: (/** @type {any} */ a, /** @type {any} */ b) => {
    if (!a.nextFollowUp || !b.nextFollowUp) return a.nextFollowUp ? -1 : b.nextFollowUp ? 1 : 0;
    return a.nextFollowUp.localeCompare(b.nextFollowUp);
  },
  value: (/** @type {any} */ a, /** @type {any} */ b) => {
    if (a.value === null || b.value === null) return a.value === null ? (b.value === null ? 0 : 1) : -1;
    return b.value - a.value;
  },
};

/** Leading = + - @ tab or CR can start a spreadsheet formula. Plain phone-style numbers ("+1 555 0100") are exempt. */
const FORMULA_START = /^[\t\r\n ]*[=+\-@]/;
const PLAIN_NUMBER = /^\+?[0-9 ()\-.]{3,}$/;

/** Quotes a CSV cell and neutralises spreadsheet formulas (a single quote is prefixed). */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let out = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (FORMULA_START.test(out) && !PLAIN_NUMBER.test(out)) out = `'${out}`;
  return /[",\r\n]/.test(out) ? `"${out.replace(/"/g, '""')}"` : out;
}

const CSV_COLUMNS = [
  ['id', 'id'],
  ['name', 'name'],
  ['email', 'email'],
  ['phone', 'phone'],
  ['company', 'company'],
  ['website', 'website'],
  ['status', 'status'],
  ['tags', 'tags'],
  ['value', 'value'],
  ['nextFollowUp', 'nextFollowUp'],
  ['firstSource', 'firstSource'],
  ['lastSource', 'lastSource'],
  ['createdAt', 'createdAt'],
  ['updatedAt', 'updatedAt'],
  ['lastActivityAt', 'lastActivityAt'],
];

/** Parses and validates the lead file. Returns the leads array. */
async function loadLeads(file) {
  try {
    const leads = parseLeadsFile(await fs.readFile(file, 'utf8'), file);
    await fs.chmod(file, FILE_MODE).catch(() => {}); // ignored on Windows
    return leads;
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    if (err instanceof StoreError) throw err;
    throw new StoreError(`Cannot read lead data file ${file}: ${err.message}`);
  }
}

/** Best effort: makes a rename durable on POSIX. Not possible on Windows, so skipped there. */
async function fsyncDir(dir) {
  if (process.platform === 'win32') return;
  try {
    const handle = await fs.open(dir, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Nothing more to do.
  }
}

/**
 * Loads (or creates) the lead store.
 * @param {{ dataDir: string, now?: () => number, uuid?: () => string }} options dataDir must be absolute
 */
export async function createLeadStore({ dataDir, now = () => Date.now(), uuid = randomUUID } = {}) {
  if (!dataDir) throw new TypeError('dataDir is required');
  const file = join(dataDir, FILE_NAME);
  await fs.mkdir(dataDir, { recursive: true, mode: DIR_MODE });
  await fs.chmod(dataDir, DIR_MODE).catch(() => {});
  // Leftover temp files from an interrupted write are never valid data: remove them.
  for (const name of await fs.readdir(dataDir)) {
    if (TMP_PATTERN.test(name)) await fs.rm(join(dataDir, name), { force: true }).catch(() => {});
  }

  /** @type {any[]} */
  let current = await loadLeads(file);

  // Writes are serialized: each mutation waits for the previous one to finish.
  let queue = Promise.resolve();
  const lock = (/** @type {() => Promise<any>} */ fn) => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  /** Writes the full list to a temp file (owner-only), fsyncs, renames over the real file. */
  async function persist(leads) {
    const body = `${JSON.stringify({ version: VERSION, leads }, null, 2)}\n`;
    const tmp = join(dataDir, `${FILE_NAME}.${process.pid}.${now()}.${randomUUID()}.tmp`);
    try {
      const handle = await fs.open(tmp, 'w', FILE_MODE);
      try {
        await handle.writeFile(body, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await renameWithRetry(tmp, file);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
    await fsyncDir(dataDir);
  }

  /**
   * Applies a change to a copy of the list, persists it, and only then makes it current.
   * A thrown error (validation, 404, 409) or a failed write leaves the stored state unchanged.
   * @template T
   * @param {(draft: any[]) => T} fn
   * @returns {Promise<T>}
   */
  function mutate(fn) {
    return lock(async () => {
      const draft = structuredClone(current);
      const result = fn(draft);
      if (result === null) return null; // the change is a no-op: nothing to write
      await persist(draft);
      current = draft;
      return result;
    });
  }

  /** @param {number} stamp @param {string} type @param {string} entryText @param {unknown} [data] */
  function makeEntry(stamp, type, entryText, data) {
    const item = { id: uuid(), at: iso(stamp), type, text: entryText };
    const safe = data === undefined ? null : capJson(data);
    if (safe) Object.assign(item, { data: safe });
    return item;
  }

  /** @param {any} lead @param {Record<string, unknown>} item */
  function pushEntry(lead, item) {
    lead.timeline.push(item);
    if (lead.timeline.length > TIMELINE_MAX) lead.timeline.splice(0, lead.timeline.length - TIMELINE_MAX);
  }

  /** @param {any[]} list @param {string} id */
  const findIn = (list, id) => list.find((l) => l.id === id);
  const notFound = () => new ApiError(404, 'not_found', 'Lead not found.');
  const duplicate = () => new ApiError(409, 'duplicate', 'A lead with this email already exists.');

  /** @param {{ q?: string, status?: string, tag?: string, sort?: string }} opts */
  function query({ q, status, tag, sort = 'updated' } = {}) {
    const needle = text('q', q, LIMITS.query).toLowerCase();
    if (status && !STATUSES.includes(status)) throw new ValidationError(`status must be one of: ${STATUSES.join(', ')}`);
    if (!SORTS.includes(sort)) throw new ValidationError(`sort must be one of: ${SORTS.join(', ')}`);
    const tagKey = tag ? text('tag', tag, LIMITS.tag).toLowerCase() : '';
    const rows = current.filter((lead) => {
      if (status && lead.status !== status) return false;
      if (tagKey && !lead.tags.some((t) => t.toLowerCase() === tagKey)) return false;
      if (needle) {
        const haystack = [lead.name, lead.email, lead.company, ...lead.tags];
        if (!haystack.some((v) => String(v ?? '').toLowerCase().includes(needle))) return false;
      }
      return true;
    });
    return rows.slice().sort(SORT_FNS[sort]).map(summarize);
  }

  return {
    file,

    /**
     * Lead summaries (no timeline), filtered and sorted. Default sort: updatedAt, newest first.
     * @param {{ q?: string, status?: string, tag?: string, sort?: 'updated' | 'created' | 'name' | 'nextFollowUp' | 'value' }} [opts]
     */
    async list(opts) {
      return query(opts);
    },

    /** @param {string} id */
    async get(id) {
      const lead = findIn(current, id);
      if (!lead) throw notFound();
      return structuredClone(lead);
    },

    /**
     * Manual lead. Rejects a duplicate email with ApiError 409 'duplicate'.
     * @param {Record<string, unknown>} input
     */
    async create(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Request body must be an object');
      const data = {
        name: NORMALIZERS.name(input.name),
        email: NORMALIZERS.email(input.email),
        phone: NORMALIZERS.phone(input.phone),
        company: NORMALIZERS.company(input.company),
        website: NORMALIZERS.website(input.website),
        status: input.status === undefined ? 'new' : NORMALIZERS.status(input.status),
        tags: NORMALIZERS.tags(input.tags),
        value: NORMALIZERS.value(input.value),
        nextFollowUp: NORMALIZERS.nextFollowUp(input.nextFollowUp),
      };
      return mutate((list) => {
        const emailLower = data.email.toLowerCase();
        if (list.some((l) => l.emailLower === emailLower)) throw duplicate();
        const stamp = now();
        const lead = {
          id: uuid(),
          ...data,
          emailLower,
          firstSource: null,
          lastSource: null,
          createdAt: iso(stamp),
          updatedAt: iso(stamp),
          timeline: [],
        };
        pushEntry(lead, makeEntry(stamp, 'created', 'Added manually'));
        list.push(lead);
        return structuredClone(lead);
      });
    },

    /**
     * Patches whitelisted fields. Records 'status' and 'edit' timeline entries. Unchanged values are not recorded.
     * @param {string} id
     * @param {Record<string, unknown>} patch
     */
    async update(id, patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new ValidationError('Request body must be an object');
      /** @type {Record<string, unknown>} */
      const changes = {};
      for (const key of EDITABLE) {
        if (patch[key] !== undefined) changes[key] = NORMALIZERS[/** @type {keyof typeof NORMALIZERS} */ (key)](patch[key]);
      }
      return mutate((list) => {
        const lead = findIn(list, id);
        if (!lead) throw notFound();
        if (typeof changes.email === 'string') {
          const emailLower = changes.email.toLowerCase();
          if (list.some((l) => l.id !== id && l.emailLower === emailLower)) throw duplicate();
        }
        const stamp = now();
        const statusBefore = lead.status;
        const changed = [];
        for (const [key, next] of Object.entries(changes)) {
          if (JSON.stringify(lead[key] ?? null) === JSON.stringify(next ?? null)) continue;
          lead[key] = next;
          if (key === 'email') lead.emailLower = String(next).toLowerCase();
          changed.push(key);
        }
        if (!changed.length) return structuredClone(lead);
        if (changed.includes('status')) {
          pushEntry(lead, makeEntry(stamp, 'status', `Status changed from ${statusBefore} to ${lead.status}`));
        }
        const others = changed.filter((k) => k !== 'status').map((k) => EDIT_LABELS[k] ?? k);
        if (others.length) pushEntry(lead, makeEntry(stamp, 'edit', `Edited ${others.join(', ')}`));
        lead.updatedAt = iso(stamp);
        return structuredClone(lead);
      });
    },

    /** @param {string} id @param {unknown} value */
    async addNote(id, value) {
      const note = text('note', value, LIMITS.note, { multiline: true });
      if (!note) throw new ValidationError('Note text is required');
      return mutate((list) => {
        const lead = findIn(list, id);
        if (!lead) throw notFound();
        const stamp = now();
        pushEntry(lead, makeEntry(stamp, 'note', note));
        lead.updatedAt = iso(stamp);
        return structuredClone(lead);
      });
    },

    /** @param {string} id */
    async remove(id) {
      return mutate((list) => {
        const index = list.findIndex((l) => l.id === id);
        if (index < 0) throw notFound();
        list.splice(index, 1);
        return { id };
      });
    },

    /**
     * Upserts by email from a booking or contact event. Creates the lead (status new) only for booking.booked and
     * contact.message. Other events for an unknown email are ignored (returns null), so a cancelled or rescheduled
     * booking never brings back a lead the owner deleted. Otherwise fills only empty fields, updates lastSource,
     * and appends the timeline entry. Never changes an existing lead's status.
     * @param {{ email: string, name?: string, company?: string, website?: string, phone?: string, source?: object, type: string, text?: string, data?: object, at?: string | number }} input
     * @returns {Promise<object | null>} the lead, or null when nothing was recorded
     */
    async recordEvent(input) {
      if (!input || typeof input !== 'object') throw new ValidationError('Event must be an object');
      const email = normalizeEmail(input.email);
      if (!TIMELINE_TYPES.includes(input.type)) throw new ValidationError('Unknown timeline type');
      const emailLower = email.toLowerCase();
      const incoming = {
        name: text('name', input.name, LIMITS.name),
        phone: text('phone', input.phone, LIMITS.phone),
        company: text('company', input.company, LIMITS.company),
        website: text('website', input.website, LIMITS.website),
      };
      const source = capJson(input.source);
      const eventText = text('text', input.text, LIMITS.note, { multiline: true });
      return mutate((list) => {
        const stamp = now();
        let lead = list.find((l) => l.emailLower === emailLower);
        if (!lead) {
          if (!LEAD_CREATING_TYPES.includes(input.type)) return null;
          lead = {
            id: uuid(),
            name: incoming.name || email,
            email,
            emailLower,
            phone: incoming.phone,
            company: incoming.company,
            website: incoming.website,
            status: 'new',
            tags: [],
            value: null,
            nextFollowUp: null,
            firstSource: source,
            lastSource: source,
            createdAt: iso(stamp),
            updatedAt: iso(stamp),
            timeline: [],
          };
          list.push(lead);
          pushEntry(lead, makeEntry(stamp, 'created', 'Created automatically'));
        } else {
          for (const key of /** @type {const} */ (['name', 'phone', 'company', 'website'])) {
            if (!lead[key] && incoming[key]) lead[key] = incoming[key];
          }
          if (source) {
            lead.lastSource = source;
            if (!lead.firstSource) lead.firstSource = source;
          }
        }
        pushEntry(lead, makeEntry(parseAt(input.at, stamp), input.type, eventText, input.data));
        lead.updatedAt = iso(stamp);
        return structuredClone(lead);
      });
    },

    /** Lead count per status, plus total. */
    async counts() {
      /** @type {Record<string, number>} */
      const out = { total: current.length };
      for (const status of STATUSES) out[status] = 0;
      for (const lead of current) out[lead.status] += 1;
      return out;
    },

    /** CSV of all leads in list order (updatedAt, newest first). RFC 4180 quoting, formula-safe cells. */
    async toCsv() {
      const header = CSV_COLUMNS.map(([, label]) => csvCell(label)).join(',');
      const rows = query({}).map((row) => {
        const cells = CSV_COLUMNS.map(([key]) => (key === 'tags' ? row.tags.join('; ') : row[key]));
        return cells.map(csvCell).join(',');
      });
      return [header, ...rows].join('\r\n') + '\r\n';
    },
  };
}
