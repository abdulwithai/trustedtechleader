import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

/** Saves a file so that a crash or power cut leaves either the old version or the new one, never half of each. */

const FILE_MODE = 0o600; // personal data: owner only
const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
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
      if (!RENAME_RETRY_CODES.has(err?.code) || i >= attempts) throw err;
      await sleep(25 * i);
    }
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
 * Writes JSON to a temp file (`<file>.*.tmp`, owner-only), fsyncs, then renames it over the real file.
 * @param {string} file absolute path
 * @param {unknown} data
 */
export async function writeJsonAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const handle = await fs.open(tmp, 'w', FILE_MODE);
    try {
      await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  await fsyncDir(dirname(file));
}
