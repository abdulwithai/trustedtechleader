// Builds the homepage reel media in public/media/reels from existing licensed stock files
// in public/media/industry (Unsplash License / Mixkit Free License). No downloads.
// Idempotent: any output that already exists is skipped.
// Usage: node scripts/build-reel-media.mjs
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const inDir = join(root, 'public/media/industry');
const outDir = join(root, 'public/media/reels');

/** 9:16 thumbnails: output name <- source (relative to public/media/industry). */
const THUMBS = {
  before: 'remodeling/detail.webp',
  mistakes: 'plumbing/hero.webp',
  watch: 'electricians/detail.webp',
  behind: 'med-spas/detail.webp',
  day: 'roofing/hero.webp',
  meet: 'dental/hero.webp',
  question: 'orthodontists/hero.webp',
  start: 'foundation-repair/hero.webp',
  changed: 'med-spas/hero.webp',
  opening: 'remodeling/hero.webp',
  asked: 'medical-practices/hero.webp',
  tip: 'chiropractic/detail.webp',
  favorite: 'electricians/hero.webp',
  never: 'roofing/detail.webp',
  'ask-owner': 'family-law/hero.webp',
  myth: 'chiropractic/hero.webp',
};

/** Larger 480x854 versions of the reel cards shown in the homepage reels marquee (same sources). */
const LG_NAMES = ['before', 'mistakes', 'watch', 'behind', 'day', 'meet', 'start', 'opening'];
const LG_DIR = join(outDir, 'lg');

const AD_SRC = join(inDir, 'dental/video.mp4');
const AD_OUT = join(outDir, 'ad-dental.mp4');
const POSTER_OUT = join(outDir, 'ad-dental-poster.webp');
// 9:16 centre crop of a 16:9 source, then scale to 360x640.
const AD_VF = 'crop=ih*9/16:ih:(iw-ih*9/16)/2:0,scale=360:640';

const kb = (p) => `${(statSync(p).size / 1024).toFixed(1)} KB`;

function run(cmd, args) {
  const res = spawnSync(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} failed (${res.status}): ${res.stderr.slice(-800)}`);
}

async function buildThumbs() {
  for (const [name, rel] of Object.entries(THUMBS)) {
    const out = join(outDir, `${name}.webp`);
    if (existsSync(out)) {
      console.log(`skip  ${name}.webp (exists)`);
      continue;
    }
    await sharp(join(inDir, rel))
      .resize(300, 534, { fit: 'cover', position: 'attention' })
      .webp({ quality: 62 })
      .toFile(out);
    console.log(`made  ${name}.webp  ${kb(out)}`);
  }
}

async function buildLgThumbs() {
  mkdirSync(LG_DIR, { recursive: true });
  for (const name of LG_NAMES) {
    const out = join(LG_DIR, `${name}.webp`);
    if (existsSync(out)) {
      console.log(`skip  lg/${name}.webp (exists)`);
      continue;
    }
    await sharp(join(inDir, THUMBS[name]))
      .resize(480, 854, { fit: 'cover', position: 'attention' })
      .webp({ quality: 64 })
      .toFile(out);
    console.log(`made  lg/${name}.webp  ${kb(out)}`);
  }
}

async function buildAd() {
  if (existsSync(AD_OUT)) {
    console.log('skip  ad-dental.mp4 (exists)');
  } else {
    run('ffmpeg', [
      '-y', '-loglevel', 'error', '-i', AD_SRC,
      '-vf', AD_VF, '-t', '8',
      '-c:v', 'libx264', '-crf', '28', '-preset', 'slow', '-pix_fmt', 'yuv420p',
      '-an', '-movflags', '+faststart', AD_OUT,
    ]);
    console.log(`made  ad-dental.mp4  ${kb(AD_OUT)}`);
  }

  if (existsSync(POSTER_OUT)) {
    console.log('skip  ad-dental-poster.webp (exists)');
    return;
  }
  const framePng = join(tmpdir(), `ad-dental-frame-${process.pid}.png`);
  try {
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', AD_SRC, '-vf', AD_VF, '-frames:v', '1', framePng]);
    await sharp(framePng).resize(360, 640, { fit: 'cover' }).webp({ quality: 65 }).toFile(POSTER_OUT);
    console.log(`made  ad-dental-poster.webp  ${kb(POSTER_OUT)}`);
  } finally {
    if (existsSync(framePng)) unlinkSync(framePng);
  }
}

/** Homepage hero photo (service/google-business-profile/hero.webp) at two smaller widths for srcset. */
const HERO_SRC = join(root, 'public/media/service/google-business-profile/hero.webp');
const HERO_DIR = join(root, 'public/media/hero');
const HERO_WIDTHS = [800, 1200];

async function buildHero() {
  mkdirSync(HERO_DIR, { recursive: true });
  for (const w of HERO_WIDTHS) {
    const out = join(HERO_DIR, `open-${w}.webp`);
    if (existsSync(out)) {
      console.log(`skip  hero/open-${w}.webp (exists)`);
      continue;
    }
    await sharp(HERO_SRC).resize({ width: w }).webp({ quality: 72 }).toFile(out);
    console.log(`made  hero/open-${w}.webp  ${kb(out)}`);
  }
}

/** Industry index cards: 640x400 cover crops of each industry's detail-page still (same source as heroMedia()
 *  in src/components/industries/lib.ts: the video poster when the industry has a video, else its hero photo). */
const CARD_DIR = join(root, 'public/media/industry-cards');
const CARD_W = 640;
const CARD_H = 400;

async function buildIndustryCards() {
  const manifest = JSON.parse(readFileSync(join(root, 'src/lib/media-manifest.json'), 'utf8'));
  mkdirSync(CARD_DIR, { recursive: true });
  const slugs = Object.keys(manifest)
    .map((k) => k.match(/^industry\/([^/]+)\/hero$/)?.[1])
    .filter(Boolean);
  let made = 0;
  let skipped = 0;
  let total = 0;
  for (const slug of slugs) {
    const out = join(CARD_DIR, `${slug}.webp`);
    const media = manifest[`industry/${slug}/video`] ?? manifest[`industry/${slug}/hero`];
    const src = join(root, 'public', media.type === 'video' ? media.poster : media.src);
    if (existsSync(out)) {
      skipped++;
      total += statSync(out).size;
      continue;
    }
    if (!existsSync(src)) {
      console.log(`miss  ${slug}: source ${src} not found`);
      continue;
    }
    await sharp(src)
      .resize(CARD_W, CARD_H, { fit: 'cover', position: 'attention' })
      .webp({ quality: 66 })
      .toFile(out);
    made++;
    total += statSync(out).size;
    console.log(`made  industry-cards/${slug}.webp  ${kb(out)}`);
  }
  console.log(`industry-cards: ${made} made, ${skipped} skipped, ${(total / 1024 / 1024).toFixed(2)} MB total`);
}

/** Services index cards: 640x360 cover crops of each service's hero photo (service/<slug>/hero in the manifest).
 *  The index falls back to the full hero when a variant is missing. */
const SERVICE_CARD_DIR = join(root, 'public/media/service-cards');
const SERVICE_CARD_W = 640;
const SERVICE_CARD_H = 360;

async function buildServiceCards() {
  const manifest = JSON.parse(readFileSync(join(root, 'src/lib/media-manifest.json'), 'utf8'));
  mkdirSync(SERVICE_CARD_DIR, { recursive: true });
  const slugs = Object.keys(manifest)
    .map((k) => k.match(/^service\/([^/]+)\/hero$/)?.[1])
    .filter(Boolean);
  let made = 0;
  let skipped = 0;
  let total = 0;
  for (const slug of slugs) {
    const out = join(SERVICE_CARD_DIR, `${slug}.webp`);
    const media = manifest[`service/${slug}/hero`];
    const src = join(root, 'public', media.type === 'video' ? media.poster : media.src);
    if (existsSync(out)) {
      skipped++;
      total += statSync(out).size;
      continue;
    }
    if (!existsSync(src)) {
      console.log(`miss  service-cards/${slug}: source ${src} not found`);
      continue;
    }
    await sharp(src)
      .resize(SERVICE_CARD_W, SERVICE_CARD_H, { fit: 'cover', position: 'attention' })
      .webp({ quality: 66 })
      .toFile(out);
    made++;
    total += statSync(out).size;
    console.log(`made  service-cards/${slug}.webp  ${kb(out)}`);
  }
  console.log(`service-cards: ${made} made, ${skipped} skipped, ${(total / 1024 / 1024).toFixed(2)} MB total`);
}

mkdirSync(outDir, { recursive: true });
await buildThumbs();
await buildLgThumbs();
await buildAd();
await buildHero();
await buildIndustryCards();
await buildServiceCards();
