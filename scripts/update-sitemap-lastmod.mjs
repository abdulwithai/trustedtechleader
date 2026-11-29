#!/usr/bin/env node
/**
 * Updates <lastmod> values in public/sitemap.xml from git history.
 *
 * Usage (run before deploy):
 *   node scripts/update-sitemap-lastmod.mjs
 *
 * For each <loc> in the sitemap, the script maps the URL to the source files
 * that render it, then sets lastmod to the most recent of:
 *   - the last commit date of those files (git log -1 --format=%cs)
 *   - today's date (local), if any of those files has uncommitted changes
 *
 * Only the text of <lastmod> elements is rewritten; everything else in the
 * file (including line endings) is left byte-identical.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITEMAP = path.join(ROOT, 'public', 'sitemap.xml');
const BASE = 'https://trustedtechleader.com/';

const git = (args) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trimEnd();

// Use literal pathspecs so brackets in e.g. "[slug]" are not treated as globs.
const literal = (p) => `:(literal)${p}`;

const todayLocal = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const exists = (rel) => existsSync(path.join(ROOT, rel));

// Find the industry data file that declares this slug.
const industryDataFile = (slug) => {
  const dir = path.join(ROOT, 'src', 'lib', 'industries');
  const re = new RegExp(`slug:\\s*['"]${slug}['"]`);
  const hits = readdirSync(dir)
    .filter((f) => /^data-.*\.ts$/.test(f))
    .filter((f) => re.test(readFileSync(path.join(dir, f), 'utf8')))
    .map((f) => `src/lib/industries/${f}`);
  if (hits.length === 0) throw new Error(`No industry data file declares slug "${slug}"`);
  return hits;
};

// Map a sitemap path (without base URL, no trailing slash) to source files.
const sourcesFor = (urlPath) => {
  if (urlPath === '') return ['src/app/page.tsx', 'src/components/home'];

  const [first, ...rest] = urlPath.split('/');
  const slug = rest[0];

  if (first === 'industries' && slug) return industryDataFile(slug);
  if (first === 'services' && slug)
    return ['src/lib/service-pages.ts', 'src/app/services/[slug]/page.tsx'];
  if (first === 'work' && slug) return ['src/app/work/[slug]/page.tsx', 'src/lib/work'];

  // Static routes and dynamic index pages: src/app/<route>/page.tsx
  // (case studies: src/app/case-studies/<slug>/page.tsx is covered by the same rule).
  return [`src/app/${urlPath}/page.tsx`];
};

const readLocs = (xml) =>
  [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

const main = () => {
  const xml = readFileSync(SITEMAP, 'utf8');
  const locs = readLocs(xml);
  const today = todayLocal();
  const rows = [];

  for (const loc of locs) {
    if (!loc.startsWith(BASE)) throw new Error(`Unexpected loc: ${loc}`);
    const urlPath = loc.slice(BASE.length).replace(/\/$/, '');
    const files = sourcesFor(urlPath);

    for (const f of files) {
      if (!exists(f)) throw new Error(`Source missing for ${loc}: ${f}`);
    }
    const specs = files.map(literal);

    const committed = git(['log', '-1', '--format=%cs', '--', ...specs]) || null;
    const dirty = git(['status', '--porcelain', '--', ...specs]) !== '';

    let lastmod = committed;
    let reason;
    if (dirty) {
      lastmod = !committed || today > committed ? today : committed;
      reason = `uncommitted changes -> today (last commit ${committed ?? 'none'})`;
    } else if (committed) {
      reason = `last commit ${committed}`;
    } else {
      throw new Error(`No commit or uncommitted change found for ${loc}`);
    }
    rows.push({ loc, lastmod, reason, files: files.join(', ') });
  }

  // Rewrite only the <lastmod> text of each <url> entry.
  let out = xml;
  for (const { loc, lastmod } of rows) {
    const re = new RegExp(
      `(<loc>${loc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</loc><lastmod>)[^<]*(</lastmod>)`
    );
    if (!re.test(out)) throw new Error(`Could not locate lastmod for ${loc}`);
    out = out.replace(re, `$1${lastmod}$2`);
  }
  if (out !== xml) writeFileSync(SITEMAP, out, 'utf8');

  const w = Math.max(...rows.map((r) => r.loc.length));
  console.log(`${'LOC'.padEnd(w)}  LASTMOD     REASON`);
  for (const r of rows) {
    console.log(`${r.loc.padEnd(w)}  ${r.lastmod}  ${r.reason}`);
  }

  const dist = {};
  for (const r of rows) dist[r.lastmod] = (dist[r.lastmod] ?? 0) + 1;
  console.log('\nDate distribution:');
  for (const [d, n] of Object.entries(dist).sort()) console.log(`  ${d}: ${n}`);
  console.log(`\n${rows.length} URLs processed. ${out !== xml ? 'sitemap.xml updated.' : 'sitemap.xml unchanged.'}`);
};

main();
