import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { FLAG_KEYS } from './flags.mjs';
import { parseStoredSource } from './validate.mjs';

/**
 * Local storage: all bookings in one JSON file, kept in memory and written atomically.
 * Used when Google Calendar is not configured. Cancelled bookings stay in the file.
 *
 * Normalized booking shape (shared with the Google store):
 *   { id, tokenHash, startMs, endMs, name, email, emailLower, company, website, need, timezone,
 *     status, meetLink, sequence, cancelReason, createdAt, updatedAt, flags, source }
 */

export const FILE_NAME = 'bookings.json';
const VERSION = 1;
const DIR_MODE = 0o700; // personal data: owner only
const FILE_MODE = 0o600;
const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const TMP_PATTERN = /^bookings\.json\..*\.tmp$/;

export class StoreError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'StoreError';
  }
}

const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
const sleepMs = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * rename() with a short retry on Windows-style transient locks (antivirus, indexers).
 * @param {string} from
 * @param {string} to
 * @param {{ rename?: typeof fs.rename, sleep?: (ms: number) => Promise<void>, attempts?: number }} [opts]
 */
export async function renameWithRetry(from, to, { rename = fs.rename, sleep = sleepMs, attempts = 5 } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await rename(from, to);
    } catch (err) {
      if (!isRetryable(err) || i >= attempts) throw err;
      await sleep(25 * i);
    }
  }
}

/** @param {any} err */
function isRetryable(err) {
  return RENAME_RETRY_CODES.has(err?.code);
}

/**
 * Validates the file content. Throws StoreError on anything unexpected, so the file is never overwritten.
 * @param {string} text
 * @param {string} file
 */
export function parseBookingsFile(text, file) {
  const refuse = (reason) =>
    new StoreError(`Booking data file ${reason}: ${file}. Refusing to start so nothing is overwritten. Fix or move the file aside, then start again.`);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw refuse('is corrupt (not valid JSON)');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.bookings)) throw refuse('has an unexpected shape');
  data.bookings.forEach((r, i) => {
    const ok = r && typeof r === 'object'
      && typeof r.id === 'string'
      && typeof r.tokenHash === 'string'
      && typeof r.start === 'string' && !Number.isNaN(Date.parse(r.start))
      && typeof r.end === 'string' && !Number.isNaN(Date.parse(r.end))
      && (r.status === 'confirmed' || r.status === 'cancelled');
    if (!ok) throw refuse(`has an invalid record at index ${i}`);
  });
  return data.bookings;
}

/** @param {any} r */
function toBooking(r) {
  return {
    id: r.id,
    tokenHash: r.tokenHash,
    startMs: Date.parse(r.start),
    endMs: Date.parse(r.end),
    name: r.name ?? null,
    email: r.email ?? null,
    emailLower: r.emailLower ?? null,
    company: r.company ?? '',
    website: r.website ?? '',
    need: r.need ?? '',
    timezone: r.timezone ?? null,
    status: r.status,
    meetLink: r.meetLink ?? null,
    sequence: r.sequence ?? 0,
    cancelReason: r.cancelReason ?? '',
    createdAt: r.createdAt ?? null,
    updatedAt: r.updatedAt ?? null,
    flags: Object.fromEntries(FLAG_KEYS.filter((k) => r[k] !== undefined).map((k) => [k, r[k]])),
    source: parseStoredSource(r.source),
  };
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
    // EISDIR, EPERM and similar: nothing more to do.
  }
}

/**
 * Loads (or creates) the file store.
 * @param {{ dataDir: string, now?: () => number, uuid?: () => string }} options dataDir must be absolute
 */
export async function createFileStore({ dataDir, now = () => Date.now(), uuid = randomUUID }) {
  const file = join(dataDir, FILE_NAME);
  await fs.mkdir(dataDir, { recursive: true, mode: DIR_MODE });
  // mkdir's mode does not apply to a directory that already exists (e.g. pre-created by an admin).
  await fs.chmod(dataDir, DIR_MODE).catch(() => {});

  // Leftover temp files from an interrupted write are never valid data: remove them.
  for (const name of await fs.readdir(dataDir)) {
    if (TMP_PATTERN.test(name)) await fs.rm(join(dataDir, name), { force: true }).catch(() => {});
  }

  let current;
  try {
    current = parseBookingsFile(await fs.readFile(file, 'utf8'), file);
    await fs.chmod(file, FILE_MODE).catch(() => {}); // ignored on Windows
  } catch (err) {
    if (err && err.code === 'ENOENT') current = [];
    else if (err instanceof StoreError) throw err;
    else throw new StoreError(`Cannot read booking data file ${file}: ${err.message}`);
  }

  // Writes are serialized: each mutation waits for the previous one to finish.
  let queue = Promise.resolve();
  const lock = (fn) => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  /** Writes the full list to a temp file (owner-only), fsyncs, renames over the real file. */
  async function persist(list) {
    const body = `${JSON.stringify({ version: VERSION, bookings: list }, null, 2)}\n`;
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
   * A failed write leaves the in-memory state unchanged.
   * @template T
   * @param {(draft: any[]) => T} fn
   * @returns {Promise<T>}
   */
  function mutate(fn) {
    return lock(async () => {
      const draft = structuredClone(current);
      const result = fn(draft);
      await persist(draft);
      current = draft;
      return result;
    });
  }

  return {
    kind: 'file',
    file,

    /**
     * Confirmed bookings overlapping [fromMs, toMs), as busy intervals.
     * @param {number} fromMs @param {number} toMs @param {{ excludeId?: string }} [opts]
     */
    async listBusy(fromMs, toMs, { excludeId } = {}) {
      return current
        .filter((r) => r.status === 'confirmed' && r.id !== excludeId)
        .filter((r) => Date.parse(r.start) < toMs && Date.parse(r.end) > fromMs)
        .map((r) => ({ start: Date.parse(r.start), end: Date.parse(r.end) }));
    },

    /**
     * @param {{ startMs: number, endMs: number, name: string, email: string, emailLower: string, company: string, website: string, need: string, timezone: string, tokenHash: string, meetLink?: string | null, flags?: Record<string, string> }} input
     */
    async create(input) {
      return mutate((list) => {
        const stamp = iso(now());
        const record = {
          id: uuid(),
          tokenHash: input.tokenHash,
          start: iso(input.startMs),
          end: iso(input.endMs),
          name: input.name,
          email: input.email,
          emailLower: input.emailLower,
          company: input.company ?? '',
          website: input.website ?? '',
          need: input.need ?? '',
          timezone: input.timezone,
          status: 'confirmed',
          meetLink: input.meetLink ?? null,
          sequence: 0,
          cancelReason: '',
          createdAt: stamp,
          updatedAt: stamp,
          ...(input.source ? { source: input.source } : {}),
          ...pickFlags(input.flags),
        };
        list.push(record);
        return toBooking(record);
      });
    },

    /** Prefers a confirmed booking when several share a hash. @param {string} tokenHash */
    async findByTokenHash(tokenHash) {
      const matches = current.filter((r) => r.tokenHash === tokenHash);
      const record = matches.find((r) => r.status === 'confirmed') ?? matches[0];
      return record ? toBooking(record) : null;
    },

    /** @param {string} id */
    async findById(id) {
      const record = current.find((r) => r.id === id);
      return record ? toBooking(record) : null;
    },

    /**
     * Patches a booking. Supported keys: startMs, endMs, status, cancelReason, sequence, flags.
     * @param {string} id
     * @param {{ startMs?: number, endMs?: number, status?: 'confirmed' | 'cancelled', cancelReason?: string, sequence?: number, meetLink?: string | null, flags?: Record<string, string> }} patch
     */
    async update(id, patch) {
      return mutate((list) => {
        const record = list.find((r) => r.id === id);
        if (!record) throw new StoreError(`booking ${id} not found`);
        if (patch.startMs !== undefined) record.start = iso(patch.startMs);
        if (patch.endMs !== undefined) record.end = iso(patch.endMs);
        if (patch.status !== undefined) record.status = patch.status;
        if (patch.cancelReason !== undefined) record.cancelReason = patch.cancelReason;
        if (patch.sequence !== undefined) record.sequence = patch.sequence;
        if (patch.meetLink !== undefined) record.meetLink = patch.meetLink;
        Object.assign(record, pickFlags(patch.flags));
        record.updatedAt = iso(now());
        return toBooking(record);
      });
    },

    /**
     * Writes reminder flags only if the booking is still confirmed and still starts at `expectStartMs`.
     * The check and the write happen under the same lock. Returns null when skipped.
     * @param {string} id
     * @param {Record<string, string>} flags
     * @param {{ expectStartMs?: number }} [opts]
     */
    async updateFlags(id, flags, { expectStartMs } = {}) {
      return mutate((list) => {
        const record = list.find((r) => r.id === id);
        if (!record || record.status !== 'confirmed') return null;
        if (expectStartMs !== undefined && Date.parse(record.start) !== expectStartMs) return null;
        Object.assign(record, pickFlags(flags));
        record.updatedAt = iso(now());
        return toBooking(record);
      });
    },

    /**
     * Confirmed bookings starting in [fromMs, toMs).
     * @param {number} fromMs @param {number} toMs
     */
    async listUpcoming(fromMs, toMs) {
      return current
        .filter((r) => r.status === 'confirmed')
        .filter((r) => Date.parse(r.start) >= fromMs && Date.parse(r.start) < toMs)
        .map(toBooking);
    },

    /** @param {string} emailLower @param {number} nowMs */
    async countUpcomingByEmail(emailLower, nowMs) {
      return current.filter((r) => r.status === 'confirmed' && r.emailLower === emailLower && Date.parse(r.start) > nowMs).length;
    },
  };
}

/** @param {Record<string, string> | undefined} flags */
function pickFlags(flags) {
  if (!flags) return {};
  return Object.fromEntries(Object.entries(flags).filter(([k]) => FLAG_KEYS.includes(k)));
}
