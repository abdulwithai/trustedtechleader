// Downloads stock media listed in scripts/media-plan.json and writes optimized
// assets to public/media/ plus src/lib/media-manifest.json.
//
// Usage: node scripts/fetch-stock-media.mjs
// Idempotent: existing outputs are skipped (their manifest entries are rebuilt from disk).
// Entries without a sourceUrl (status "needs-search") are skipped and reported.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, writeFile, stat, rm, access } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAN_PATH = path.join(ROOT, 'scripts', 'media-plan.json');
const PUBLIC_MEDIA = path.join(ROOT, 'public', 'media');
const MANIFEST_PATH = path.join(ROOT, 'src', 'lib', 'media-manifest.json');

const ALLOWED_HOSTS = new Set(['images.unsplash.com', 'assets.mixkit.co']);
const KEY_PATTERN = /^(industry|service)\/[a-z0-9-]+\/(hero|detail|video)$/;
const CONCURRENCY = 3;
const MAX_BYTES = { image: 25 * 1024 * 1024, video: 60 * 1024 * 1024 };
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const stats = { written: 0, skipped: 0, pending: 0, rejected: 0, failed: 0, bytesWritten: 0 };
const log = (...args) => console.log(...args);

function validateEntry(entry) {
  if (!KEY_PATTERN.test(entry.key)) return `invalid key "${entry.key}"`;
  if (entry.type === 'image' && !entry.key.endsWith('/hero') && !entry.key.endsWith('/detail')) return 'image key must end in /hero or /detail';
  if (entry.type === 'video' && !entry.key.endsWith('/video')) return 'video key must end in /video';
  if (entry.type !== 'image' && entry.type !== 'video') return `unknown type "${entry.type}"`;
  if (!entry.alt || entry.alt.length > 120) return 'alt missing or longer than 120 chars';
  if (!entry.credit || !entry.creditUrl || !entry.license) return 'credit, creditUrl or license missing';
  if (!entry.creditUrl.startsWith('https://')) return 'creditUrl must be https';
  let url;
  try {
    url = new URL(entry.sourceUrl);
  } catch {
    return 'sourceUrl is not a valid URL';
  }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) return `host "${url.hostname}" not allowed`;
  return null;
}

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function downloadOnce(url, dest, maxBytes) {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, redirect: 'follow' });
  if (!ALLOWED_HOSTS.has(new URL(res.url).hostname)) throw new Error(`redirected off allowlist: ${res.url}`);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared && declared > maxBytes) throw new Error(`source too large (${declared} bytes)`);
  let received = 0;
  const counter = new TransformCounter(maxBytes, (n) => (received = n));
  await pipeline(Readable.fromWeb(res.body), counter, createWriteStream(dest));
  return received;
}

// Minimal byte-count + size guard transform.
class TransformCounter extends Transform {
  constructor(maxBytes, onTotal) {
    super();
    this.maxBytes = maxBytes;
    this.total = 0;
    this.onTotal = onTotal;
  }
  _transform(chunk, _enc, cb) {
    this.total += chunk.length;
    if (this.total > this.maxBytes) return cb(new Error('download exceeded size limit'));
    this.onTotal(this.total);
    cb(null, chunk);
  }
}

async function download(url, dest, type) {
  try {
    return await downloadOnce(url, dest, MAX_BYTES[type]);
  } catch (err) {
    log(`  retry after: ${err.message}`);
    await new Promise((r) => setTimeout(r, 1500));
    return downloadOnce(url, dest, MAX_BYTES[type]);
  }
}

async function processImage(entry, tmp, outBase) {
  const outPath = `${outBase}.webp`;
  const tmpFile = path.join(tmp, `${entry.key.split("/").join("__")}-src`);
  await download(entry.sourceUrl, tmpFile, 'image');
  await mkdir(path.dirname(outPath), { recursive: true });
  await sharp(tmpFile)
    .rotate()
    .resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 72 })
    .toFile(outPath);
  return { outPath, ...(await imageSize(outPath)) };
}

async function processVideo(entry, tmp, outBase) {
  const outVideo = `${outBase}.mp4`;
  const outPoster = `${outBase}-poster.webp`;
  const src = path.join(tmp, `${entry.key.split("/").join("__")}-src.mp4`);
  const framePng = path.join(tmp, `${entry.key.split("/").join("__")}-frame.png`);
  await download(entry.sourceUrl, src, 'video');
  await mkdir(path.dirname(outVideo), { recursive: true });

  // 8 seconds starting at 1s, 1280px wide, H.264, no audio, web-friendly.
  await execFileAsync(
    'ffmpeg',
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-ss', '1', '-i', src, '-t', '8',
      '-vf', 'scale=1280:-2',
      '-c:v', 'libx264', '-crf', '30', '-preset', 'slow',
      '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart',
      outVideo,
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );

  // Poster: first frame at 1s.
  await execFileAsync(
    'ffmpeg',
    ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', src, '-frames:v', '1', '-vf', 'scale=1280:-2', framePng],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  await sharp(framePng).webp({ quality: 70 }).toFile(outPoster);
  const size = await imageSize(outPoster);
  return { outPath: outVideo, posterPath: outPoster, ...size };
}

async function imageSize(p) {
  const meta = await sharp(p).metadata();
  return { width: meta.width, height: meta.height };
}

function publicPath(absFile) {
  return '/' + path.relative(path.join(ROOT, 'public'), absFile).split(path.sep).join('/');
}

async function buildManifestEntry(entry, outBase) {
  const common = {
    alt: entry.alt,
    credit: entry.credit,
    creditUrl: entry.creditUrl,
    license: entry.license,
  };
  if (entry.type === 'image') {
    const file = `${outBase}.webp`;
    const { width, height } = await imageSize(file);
    return { type: 'image', src: publicPath(file), width, height, ...common };
  }
  const posterFile = `${outBase}-poster.webp`;
  const { width, height } = await imageSize(posterFile);
  return {
    type: 'video',
    src: publicPath(`${outBase}.mp4`),
    poster: publicPath(posterFile),
    width,
    height,
    ...common,
  };
}

async function outputsExist(entry, outBase) {
  if (entry.type === 'image') return exists(`${outBase}.webp`);
  return (await exists(`${outBase}.mp4`)) && (await exists(`${outBase}-poster.webp`));
}

async function sizeOf(p) {
  try {
    return (await stat(p)).size;
  } catch {
    return 0;
  }
}

async function runEntry(entry, tmp, manifest) {
  const outBase = path.join(PUBLIC_MEDIA, ...entry.key.split('/'));

  if (!entry.sourceUrl) {
    stats.pending++;
    log(`PENDING  ${entry.key} (no sourceUrl yet, status=${entry.status || 'n/a'})`);
    return;
  }

  const problem = validateEntry(entry);
  if (problem) {
    stats.rejected++;
    log(`REJECT   ${entry.key}: ${problem}`);
    return;
  }

  if (await outputsExist(entry, outBase)) {
    stats.skipped++;
    log(`SKIP     ${entry.key} (already exists)`);
  } else {
    try {
      const result = entry.type === 'image' ? await processImage(entry, tmp, outBase) : await processVideo(entry, tmp, outBase);
      const written = entry.type === 'image' ? [result.outPath] : [result.outPath, result.posterPath];
      for (const f of written) stats.bytesWritten += await sizeOf(f);
      stats.written++;
      log(`WROTE    ${entry.key} (${result.width}x${result.height})`);
    } catch (err) {
      stats.failed++;
      log(`FAILED   ${entry.key}: ${err.message}`);
      return;
    }
  }

  manifest[entry.key] = await buildManifestEntry(entry, outBase);
}

async function mapLimit(items, limit, fn) {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

async function main() {
  const plan = JSON.parse(await readFile(PLAN_PATH, 'utf8'));
  if (!Array.isArray(plan)) throw new Error('media-plan.json must be an array');

  const tmp = await mkdtemp(path.join(tmpdir(), 'stock-media-'));
  const manifest = {};
  try {
    await mapLimit(plan, CONCURRENCY, (entry) => runEntry(entry, tmp, manifest));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  // Sorted for stable diffs.
  const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
  await writeFile(MANIFEST_PATH, JSON.stringify(sorted, null, 2) + '\n');
  stats.bytesWritten += await sizeOf(MANIFEST_PATH);

  log('');
  log('Summary');
  log(`  written:   ${stats.written}`);
  log(`  skipped:   ${stats.skipped} (already on disk)`);
  log(`  pending:   ${stats.pending} (no sourceUrl yet)`);
  log(`  rejected:  ${stats.rejected}`);
  log(`  failed:    ${stats.failed}`);
  log(`  manifest:  ${Object.keys(sorted).length} keys -> ${path.relative(ROOT, MANIFEST_PATH)}`);
  log(`  bytes written (new outputs + manifest): ${stats.bytesWritten.toLocaleString('en-US')}`);
  if (stats.failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
