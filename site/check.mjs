// Checks the built site: node site/check.mjs  (run node site/build.mjs first)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { text } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(path.dirname(HERE), 'dist');
const live = JSON.parse(fs.readFileSync(path.join(HERE, 'seo/live-2026-12.json'), 'utf8'));
const MOVED = { '/f/': '/contact/' }; // redirected by the web server
for (const s of JSON.parse(fs.readFileSync(path.join(HERE, 'content/services.json'), 'utf8'))) if (s.retired) MOVED[`/services/${s.slug}/`] = s.retired;
const nginx = fs.readFileSync(path.join(HERE, '../deploy/nginx/trustedtechleader.conf'), 'utf8');
const ALLOWED = ['[your trade]', '[your town]', '[your business name]', '[first name]', '[link]', '[fee]', '[Customer Order Maintenance]', '[city]', '[county]', '[practice]', '[name]', '[business name]']; // meant to be read as examples
const errors = [], notes = [], titles = {}, descs = {}, pages = {};
const err = (u, m) => errors.push(`${u}  ${m}`);

for (const f of fs.readdirSync(OUT, { recursive: true }).map((x) => x.replaceAll('\\', '/')).filter((x) => x.endsWith('.html'))) pages['/' + f.replace(/index\.html$/, '')] = fs.readFileSync(path.join(OUT, f), 'utf8');
const exists = (p) => pages[p] !== undefined || (fs.existsSync(path.join(OUT, p)) && fs.statSync(path.join(OUT, p)).isFile());
const idsOf = Object.fromEntries(Object.entries(pages).map(([u, h]) => [u, [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])]));

for (const [u, to] of Object.entries(MOVED)) {
  if (pages[u]) err(u, 'has a page, but is marked as moved');
  if (!exists(to)) err(u, 'forwards to a page that is not here: ' + to);
  if (u !== '/f/' && !nginx.includes(`location ~ ^${u}?$ { return 301 ${to}; }`)) err(u, 'has no redirect in deploy/nginx/trustedtechleader.conf');
}
for (const u of Object.keys(live)) if (!pages[u] && !MOVED[u]) err(u, 'exists on the old site but not here');
const inSitemap = [...fs.readFileSync(path.join(OUT, 'sitemap.xml'), 'utf8').matchAll(/<loc>https:\/\/trustedtechleader\.com([^<]+)<\/loc><lastmod>|<loc>https:\/\/trustedtechleader\.com([^<]+)<\/loc><\/url>/g)].map((m) => m[1] ?? m[2]);

for (const [u, h] of Object.entries(pages)) {
  if (u.startsWith('/notipad/') || u.startsWith('/video-assets/')) continue;
  const one = (re) => h.match(re)?.[1] ?? '';
  const title = text(one(/<title>([^<]*)/)), desc = text(one(/name="description" content="([^"]*)/)), noindex = /name="robots" content="noindex/.test(h);
  const body = h.slice(h.indexOf('<body'));
  if ((h.match(/<h1\b/g) ?? []).length !== 1) err(u, 'needs exactly one h1');
  if (!noindex) {
    if (titles[title]) err(u, `same title as ${titles[title]}`); titles[title] = u;
    if (descs[desc]) err(u, `same description as ${descs[desc]}`); descs[desc] = u;
    if (title.length > 74) err(u, `title is ${title.length} characters`);
    if (desc.length < 70 || desc.length > 165) err(u, `description is ${desc.length} characters`);
    if (!inSitemap.includes(u)) err(u, 'missing from sitemap.xml');
  } else if (inSitemap.includes(u)) err(u, 'hidden from search but listed in sitemap.xml');
  if (u !== '/404.html' && one(/rel="canonical" href="([^"]*)/) !== 'https://trustedtechleader.com' + u) err(u, 'wrong canonical address');
  if (live[u] && !/noindex/.test(live[u].robots) && noindex) err(u, 'was open to search engines and now is not');
  try {
    const g = JSON.parse(one(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/))['@graph'];
    const ids = new Set(g.map((x) => x['@id']));
    JSON.stringify(g, (k, v) => { if (v && typeof v === 'object' && v['@id'] && Object.keys(v).length === 1 && !ids.has(v['@id'])) err(u, 'structured data points to nothing: ' + v['@id']); return v; });
    for (const q of g.find((x) => x['@type'] === 'FAQPage')?.mainEntity ?? []) if (q.acceptedAnswer.text.length < 8) err(u, `question without an answer: ${q.name}`);
    for (const b of g.find((x) => x['@type'] === 'BreadcrumbList')?.itemListElement ?? []) if (!exists(b.item.replace('https://trustedtechleader.com', ''))) err(u, 'breadcrumb link broken: ' + b.item);
  } catch (e) { err(u, 'structured data does not parse: ' + e.message); }
  for (const m of body.matchAll(/(?:href|src|poster)="([^"]+)"/g)) {
    const [p, hash] = m[1].replace('https://trustedtechleader.com', '').split('#');
    if (/^(https?:|mailto:|tel:|data:)/.test(p)) continue;
    const to = p.split('?')[0] || u;
    if (!to.startsWith('/')) { err(u, 'relative link: ' + m[1]); continue; }
    if (!exists(to)) err(u, 'broken link: ' + m[1]);
    else if (hash && !idsOf[to]?.includes(hash)) err(u, 'link to a missing part of the page: ' + m[1]);
  }
  for (const m of h.matchAll(/srcset="([^"]+)"/g)) for (const s of m[1].split(', ')) if (!exists(s.split(' ')[0])) err(u, 'missing picture: ' + s);
  for (const m of body.matchAll(/<img\b[^>]*>/g)) { if (!/ alt="/.test(m[0])) err(u, 'picture without alt text: ' + m[0].slice(0, 90)); if (!/ width="/.test(m[0])) notes.push(`${u}  picture without a size: ${m[0].match(/src="([^"]+)/)[1]}`); }
  const dup = idsOf[u].filter((x, i, a) => a.indexOf(x) !== i); if (dup.length) err(u, 'id used twice: ' + dup);
  for (const m of text(body).matchAll(/\[[^\]]{2,}\]/g)) if (!ALLOWED.includes(m[0])) err(u, 'unfilled placeholder is visible: ' + m[0]);
  if (/@img\/|<!-- (?:block|include|form)|\bundefined\b|\bNaN\b|data-todo|data-picture-slot/.test(h)) err(u, 'build leftovers in the page: ' + h.match(/.{0,40}(?:@img\/|<!-- (?:block|include|form)|\bundefined\b|\bNaN\b|data-todo|data-picture-slot).{0,40}/)[0]);
  if (live[u]?.words) { const n = text(h.match(/<main[\s\S]*<\/main>/)[0]).split(' ').length; if (n < live[u].words * 0.75 && !noindex) notes.push(`${u}  ${n} words, was ${live[u].words}`); }
}
for (const x of JSON.parse(fs.readFileSync(path.join(HERE, 'content/security-updates.json'), 'utf8'))) if (x.status === 'published' && !x.reviewedBy) notes.push(`/security-updates/${x.slug}/  held back from the live site until a person reads it and adds their name to reviewedBy`);
const linked = new Set(Object.entries(pages).flatMap(([u, h]) => [...h.matchAll(/<a\b[^>]*href="(\/[^"#?]*)/g)].filter((m) => m[1] !== u).map((m) => m[1])));
for (const u of inSitemap) if (!linked.has(u) && !/notipad|video-assets/.test(u)) err(u, 'no other page links here');

// Pages people land on from Google need a way in from the text of at least two others, not only from the menu.
const MAIN = /^\/(services|industries|case-studies|blog)\/[\w-]+\/$/, inText = {};
for (const [u, h] of Object.entries(pages)) for (const m of (h.match(/<main[\s\S]*<\/main>/)?.[0] ?? '').matchAll(/<a\b[^>]*href="(\/[^"#?]*)/g)) if (m[1] !== u) (inText[m[1]] ??= new Set()).add(u);
for (const u of inSitemap) if (MAIN.test(u) && (inText[u]?.size ?? 0) < 2) err(u, 'fewer than two pages link here in their text. Add it to content/related.json');

// The security headers block inline scripts, and nothing made for testing may be published.
for (const [u, h] of Object.entries(pages)) {
  if (/<script(?![^>]*(?:\ssrc=|ld\+json))[^>]*>/.test(h) || /<[^>]+\son(?:click|load|error|submit|change|input)=/.test(h)) err(u, 'inline script: the live server blocks it. Move it to site/assets/js/');
  if (/^\/blog\/./.test(u) && /\b(test|testing|sample|dummy|lorem|hello world|untitled)\b/i.test(u + ' ' + (h.match(/<title>([^<]*)/)?.[1] ?? ''))) err(u, 'looks like a test post');
}

// Class names without a style. A lost block of CSS shows up here as many names at once.
const styled = new Set(fs.readdirSync(path.join(OUT, 'assets/css')).flatMap((f) => [...fs.readFileSync(path.join(OUT, 'assets/css', f), 'utf8').matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1])));
const PLAIN = new Set('gfm book-card--booking legal-head legal-body legal-section muted small cs-glance__cell d s-chk after m-split n-keep n-found f-sans them g-sun t-light i-cmp fl-split'.split(' ')); // hooks that need no style
const bare = {};
for (const [u, h] of Object.entries(pages)) if (!/^\/(notipad|video-assets)\//.test(u)) for (const m of h.matchAll(/\sclass="([^"]+)"/g)) for (const c of m[1].split(/\s+/)) if (c && !styled.has(c) && !PLAIN.has(c)) bare[c] ??= u;
for (const [c, u] of Object.entries(bare)) err(u, `no style for class "${c}"`);

if (notes.length) console.log('Notes\n' + notes.map((x) => '  ' + x).join('\n'));
console.log(errors.length ? `\n${errors.length} problems\n` + errors.map((x) => '  ' + x).join('\n') : `\nAll good: ${Object.keys(pages).length} pages checked against ${Object.keys(live).length} old addresses.`);
process.exitCode = errors.length ? 1 : 0;
