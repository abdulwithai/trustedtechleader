import { promises as fs } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { renameWithRetry, StoreError } from '../store-file.mjs';

/**
 * A single JSON document on disk, kept in memory and written atomically. For feature data (one file per feature).
 * Same rules as the lead and booking stores: owner-only permissions, serialized writes, temp file + fsync + rename,
 * and refuse to load a corrupt file so nothing is overwritten.
 */

const DIR_MODE = 0o700; // may hold personal data: owner only
const FILE_MODE = 0o600;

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

/** @param {string} text */
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Opens (or prepares) a JSON file. Nothing is written until the first update().
 *
 * - `initial` is the value used when the file does not exist yet (a value, or a function returning one).
 * - `validate(data)` must throw when the data is not acceptable. It runs on load and before every write,
 *   so an invalid change is never saved. Its messages are shown in the startup error: keep them free of personal data.
 *
 * @template T
 * @param {{ file: string, initial: T | (() => T), validate?: (data: T) => void }} options file must be absolute
 * @returns {Promise<{
 *   file: string,
 *   read: () => T,
 *   update: <R>(fn: (draft: T) => R | Promise<R>) => Promise<R>
 * }>}
 */
export async function createJsonFile({ file, initial, validate = () => {} }) {
  if (typeof file !== 'string' || file === '') throw new TypeError('file is required');
  if (typeof validate !== 'function') throw new TypeError('validate must be a function');
  const dir = dirname(file);
  const base = basename(file);
  const tmpPattern = new RegExp(`^${escapeRegExp(base)}\\..*\\.tmp$`);

  await fs.mkdir(dir, { recursive: true, mode: DIR_MODE });
  // mkdir's mode does not apply to a directory that already exists.
  await fs.chmod(dir, DIR_MODE).catch(() => {});
  // Leftover temp files from an interrupted write are never valid data.
  for (const name of await fs.readdir(dir)) {
    if (tmpPattern.test(name)) await fs.rm(join(dir, name), { force: true }).catch(() => {});
  }

  /** @returns {Promise<any>} */
  async function load() {
    let raw;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') return structuredClone(typeof initial === 'function' ? initial() : initial);
      throw new StoreError(`Cannot read data file ${file}: ${err?.code ?? 'error'}`);
    }
    await fs.chmod(file, FILE_MODE).catch(() => {}); // ignored on Windows
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new StoreError(`Data file ${file} is corrupt (not valid JSON). Refusing to start so nothing is overwritten. Fix or move the file aside, then start again.`);
    }
    try {
      validate(data);
    } catch (err) {
      throw new StoreError(`Data file ${file} is invalid (${err?.message ?? 'unexpected shape'}). Refusing to start so nothing is overwritten. Fix or move the file aside, then start again.`);
    }
    return data;
  }

  /** Writes the full document to a temp file (owner-only), fsyncs, then renames it over the real file. */
  async function persist(data) {
    const body = `${JSON.stringify(data, null, 2)}\n`;
    const tmp = join(dir, `${base}.${process.pid}.${randomUUID()}.tmp`);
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
    await fsyncDir(dir);
  }

  let current = await load();
  let queue = Promise.resolve();

  return {
    file,

    /** A deep copy of the current data. Changing it does not change the store. */
    read() {
      return structuredClone(current);
    },

    /**
     * Applies `fn` to a copy of the data. If fn (or validate) throws, or the write fails, nothing changes.
     * Otherwise the copy is saved and becomes current. Writes are serialized. Resolves to a deep copy of fn's result.
     * @template R
     * @param {(draft: any) => R | Promise<R>} fn
     * @returns {Promise<R>}
     */
    update(fn) {
      if (typeof fn !== 'function') return Promise.reject(new TypeError('update expects a function'));
      const run = queue.then(async () => {
        const draft = structuredClone(current);
        const result = await fn(draft);
        validate(draft);
        await persist(draft);
        current = draft;
        return structuredClone(result);
      });
      queue = run.catch(() => {});
      return run;
    },
  };
}
