#!/usr/bin/env node
/*
 * Copies the built Next.js CSS chunks and fonts from out/ into the ttl theme.
 *
 * Usage:  node wordpress/wp-content/themes/ttl/tools/sync-assets.mjs [--out <dir of the static build>]
 *
 * Output (all under the theme folder):
 *   assets/css/chunk-<id>.css   one file per Next CSS chunk, content unchanged except font URLs
 *   assets/fonts/<file>.woff2   every font file referenced by those chunks
 *   assets/css/manifest.json    chunk list, page -> ordered chunk ids, preloaded fonts, html font classes
 *
 * Why one file per chunk and not one concatenated site.css: see README.md ("CSS approach"). In short, the
 * chunks are not all scoped to their page (some use bare id selectors), so concatenating them would let one
 * page's rules apply on other pages. The theme enqueues exactly the chunks each source page loaded, in the
 * same order, so every page gets the same CSS as the source.
 *
 * No dependencies. Re-running replaces the generated files (chunk-*.css, fonts, manifest.json) and nothing else.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, copyFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const themeDir = resolve(scriptDir, '..');
const repoRoot = resolve(themeDir, '../../../..');
const argOut = process.argv.indexOf('--out');
const outDir = argOut > -1 ? resolve(process.argv[argOut + 1]) : join(repoRoot, 'out');

const cssOutDir = join(themeDir, 'assets', 'css');
const fontOutDir = join(themeDir, 'assets', 'fonts');
const CHUNK_PREFIX = '/_next/static/chunks/';
const MEDIA_PREFIX = '/_next/static/media/';

const problems = [];
const warn = (msg) => { problems.push(msg); console.warn('WARN  ' + msg); };
const info = (msg) => console.log(msg);

if (!existsSync(outDir)) {
  console.error(`ERROR  build output not found: ${outDir}\n       run "npm run build" in the Next app first.`);
  process.exit(1);
}

/* ---------- 1. find every page (index.html) and its key (its source URL path) ---------- */

function walkIndexHtml(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_next')) continue; // hashed assets, never pages
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkIndexHtml(full, acc);
    else if (entry.name === 'index.html') acc.push(full);
  }
  return acc;
}

function pageKey(file) {
  const rel = relative(outDir, dirname(file)).split(sep).join('/');
  return rel === '' ? '/' : `/${rel}/`;
}

const pageFiles = walkIndexHtml(outDir).sort();
info(`pages found: ${pageFiles.length} (out/**/index.html)`);

/* ---------- 2. read each page: stylesheet order, font preloads, html classes ---------- */

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? m[1] : null;
};

const pages = {}; // key -> { chunks: [file names in source order], fonts: [basenames], htmlClass }
for (const file of pageFiles) {
  const html = readFileSync(file, 'utf8');
  const key = pageKey(file);
  const chunks = [];
  const fonts = [];
  for (const tag of html.match(/<link\b[^>]*>/g) || []) {
    const rel = attr(tag, 'rel');
    const href = attr(tag, 'href');
    if (rel === 'stylesheet' && href) {
      if (!href.startsWith(CHUNK_PREFIX) || !href.endsWith('.css')) {
        warn(`${key}: stylesheet outside the chunk folder is not copied: ${href}`);
        continue;
      }
      chunks.push(href.slice(CHUNK_PREFIX.length));
    }
    if (rel === 'preload' && attr(tag, 'as') === 'font' && href) {
      fonts.push(href.split('/').pop());
    }
  }
  const htmlTag = html.match(/<html\b[^>]*>/);
  const htmlClass = htmlTag ? attr(htmlTag[0], 'class') : null;
  pages[key] = { chunks, fonts, htmlClass };
}

/* Cross-check: out/404.html is the same 404 page as out/404/index.html, so it must load the same chunks. */
const flat404 = join(outDir, '404.html');
if (existsSync(flat404) && pages['/404/']) {
  const html = readFileSync(flat404, 'utf8');
  const flat = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map((m) => attr(m[0], 'href'));
  const same = JSON.stringify(flat.map((h) => h.split('/').pop())) === JSON.stringify(pages['/404/'].chunks);
  info(`out/404.html stylesheet list matches out/404/index.html: ${same}`);
  if (!same) warn('out/404.html loads different chunks than out/404/index.html; theme uses /404/');
}

/* ---------- 3. global chunk order: shared-by-all first, then first-seen order ---------- */

const pagesWithCss = Object.keys(pages).filter((k) => pages[k].chunks.length > 0);
const usage = new Map(); // chunk -> Set(page keys)
const firstSeen = [];
for (const key of Object.keys(pages).sort()) {
  for (const c of pages[key].chunks) {
    if (!usage.has(c)) { usage.set(c, new Set()); firstSeen.push(c); }
    usage.get(c).add(key);
  }
}
const sharedByAll = firstSeen.filter((c) => usage.get(c).size === pagesWithCss.length);
const others = firstSeen.filter((c) => !sharedByAll.includes(c));
const chunkOrder = [...sharedByAll, ...others];
info(`css chunks: ${chunkOrder.length} (shared by all ${pagesWithCss.length} pages that load CSS: ${sharedByAll.length})`);

/* ---------- 4. analysis: is it safe to concatenate? ---------- */

/* Collects top-level-or-nested style rule selectors. Skips @keyframes and @font-face bodies. */
function selectorsOf(css) {
  const out = [];
  const stack = []; // entries: 'at' (at-rule block) or 'skip' (keyframes/font-face) or 'rule'
  let buf = '';
  for (const ch of css) {
    if (ch === '{') {
      const prelude = buf.trim();
      buf = '';
      const inSkip = stack.includes('skip');
      if (prelude.startsWith('@keyframes') || prelude.startsWith('@font-face') || prelude.startsWith('@-webkit-keyframes')) {
        stack.push('skip');
      } else if (prelude.startsWith('@')) {
        stack.push('at');
      } else {
        if (!inSkip) out.push(prelude);
        stack.push('rule');
      }
    } else if (ch === '}') {
      stack.pop();
      buf = '';
    } else {
      buf += ch;
    }
  }
  return out;
}

/* Splits a selector list on commas that are not inside parentheses (so :where(h1,h2) stays whole). */
function splitTopLevel(sel) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  parts.push(cur.trim());
  return parts.filter(Boolean);
}

const analysis = { unscoped: new Map(), duplicates: new Map() };
const selectorChunks = new Map();
for (const c of chunkOrder) {
  const css = readFileSync(join(outDir, '_next', 'static', 'chunks', c), 'utf8');
  for (const sel of selectorsOf(css)) {
    for (const part of splitTopLevel(sel)) {
      if (!selectorChunks.has(part)) selectorChunks.set(part, new Set());
      selectorChunks.get(part).add(c);
      if (!/^\.[\w-]/.test(part) && !/^:where\(\.[\w-]/.test(part) && !/^body:has\(\.[\w-]/.test(part)) {
        if (!analysis.unscoped.has(c)) analysis.unscoped.set(c, []);
        analysis.unscoped.get(c).push(part);
      }
    }
  }
}
for (const [sel, set] of selectorChunks) if (set.size > 1) analysis.duplicates.set(sel, [...set]);

info('--- concatenation check (informational) ---');
for (const [c, list] of analysis.unscoped) {
  const unique = [...new Set(list)];
  info(`  ${c}: ${unique.length} selector(s) not scoped to a class, e.g. ${unique.slice(0, 4).join(' | ')}`);
}
info(`  selectors defined in more than one chunk: ${analysis.duplicates.size}`);
info('---');

/* ---------- 5. fonts + CSS output ---------- */

rmSync(cssOutDir, { recursive: true, force: true }) ;
mkdirSync(cssOutDir, { recursive: true });
rmSync(fontOutDir, { recursive: true, force: true });
mkdirSync(fontOutDir, { recursive: true });

const copiedFonts = new Set();
const cssFontRefs = [];
const chunkEntries = [];

for (const c of chunkOrder) {
  const srcFile = join(outDir, '_next', 'static', 'chunks', c);
  if (!existsSync(srcFile)) { warn(`missing chunk file ${srcFile}`); continue; }
  let css = readFileSync(srcFile, 'utf8');

  css = css.replace(/url\((['"]?)([^'")]+)\1\)/g, (whole, q, target) => {
    if (target.startsWith('data:')) return whole;
    const m = target.match(/^(?:\.\.\/media\/|\/_next\/static\/media\/)([^/?#]+)$/);
    if (!m) {
      warn(`${c}: url() not rewritten (not a media file): ${target}`);
      return whole;
    }
    const name = m[1];
    const src = join(outDir, '_next', 'static', 'media', name);
    if (!existsSync(src)) { warn(`${c}: font referenced but missing in out/: ${name}`); return whole; }
    if (!copiedFonts.has(name)) {
      copyFileSync(src, join(fontOutDir, name));
      copiedFonts.add(name);
    }
    cssFontRefs.push({ chunk: c, file: name });
    return `url(${q}../fonts/${name}${q})`;
  });

  const id = c.replace(/\.css$/, '');
  const outName = `chunk-${id}.css`;
  writeFileSync(join(cssOutDir, outName), css);
  chunkEntries.push({
    id,
    file: `assets/css/${outName}`,
    shared: sharedByAll.includes(c),
    pages: [...usage.get(c)].sort(),
  });
}

/* ---------- 6. fonts the source preloads ---------- */

const preloadFonts = [];
const preloadSets = new Set();
for (const key of Object.keys(pages).sort()) {
  preloadSets.add(pages[key].fonts.join(','));
  for (const f of pages[key].fonts) if (!preloadFonts.includes(f)) preloadFonts.push(f);
}
if (preloadSets.size > 1) warn('font preloads differ between pages; manifest lists the union');
for (const f of preloadFonts) {
  if (!copiedFonts.has(f)) warn(`preloaded font not referenced by any chunk: ${f}`);
}

/* ---------- 7. html classes (font variables) ---------- */

const htmlClasses = new Set(Object.values(pages).map((p) => p.htmlClass || ''));
if (htmlClasses.size > 1) warn(`html class differs between pages: ${[...htmlClasses].join(' ; ')}`);
const classCounts = new Map();
for (const p of Object.values(pages)) if (p.htmlClass) classCounts.set(p.htmlClass, (classCounts.get(p.htmlClass) || 0) + 1);
const htmlClass = [...classCounts].sort((a, b) => b[1] - a[1])[0]?.[0] || '';

/* ---------- 8. manifest ---------- */

const manifest = {
  source: 'out (static Next.js build)',
  cssMode: 'per-chunk',
  note: 'Theme enqueues pages[<source path>] in order. Concatenation was rejected, see README.md.',
  pageCount: pageFiles.length,
  htmlClass,
  fonts: {
    preload: preloadFonts.map((f) => ({ file: `assets/fonts/${f}`, type: 'font/woff2' })),
    files: [...copiedFonts].sort().map((f) => `assets/fonts/${f}`),
  },
  chunks: chunkEntries,
  pages: Object.fromEntries(
    Object.keys(pages).sort().map((k) => [k, pages[k].chunks.map((c) => c.replace(/\.css$/, ''))]),
  ),
};
writeFileSync(join(cssOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

/* ---------- 9. self-check ---------- */

let failures = 0;
for (const e of chunkEntries) {
  if (!existsSync(join(themeDir, e.file))) { failures++; console.error('FAIL  missing ' + e.file); }
}
for (const ref of cssFontRefs) {
  const abs = join(cssOutDir, `chunk-${ref.chunk.replace(/\.css$/, '')}.css`);
  const css = readFileSync(abs, 'utf8');
  const rel = `../fonts/${ref.file}`;
  const resolved = resolve(cssOutDir, rel);
  if (!css.includes(rel) || !existsSync(resolved)) { failures++; console.error(`FAIL  font ${ref.file} does not resolve from ${abs}`); }
}
for (const f of preloadFonts) if (!existsSync(join(fontOutDir, f))) { failures++; console.error('FAIL  preload font missing ' + f); }
for (const f of manifest.fonts.preload) if (!existsSync(join(themeDir, f.file))) { failures++; console.error('FAIL  ' + f.file); }

const totalBytes = chunkOrder.reduce((n, c) => n + statSync(join(cssOutDir, `chunk-${c.replace(/\.css$/, '')}.css`)).size, 0);
info(`wrote ${chunkEntries.length} css chunks (${totalBytes} bytes), ${copiedFonts.size} fonts, manifest.json`);
info(`font urls rewritten: ${cssFontRefs.length}; self-check failures: ${failures}`);
if (problems.length) info(`warnings: ${problems.length}`);
process.exit(failures ? 1 : 0);
