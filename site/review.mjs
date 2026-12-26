// A plain report on the words and links of the whole site: node site/review.mjs
// It builds nothing and changes nothing. The result is saved in content-review.md, which stays on your computer.
// Add --offline to skip the links to other websites.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE), OUT = path.join(ROOT, 'dist');
if (!fs.existsSync(OUT)) { console.error('Build the site first: node site/build.mjs'); process.exit(1); }
const json = (f) => JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8'));
const pages = {};
for (const f of fs.readdirSync(OUT, { recursive: true }).map((x) => x.replaceAll('\\', '/'))) {
  if (!f.endsWith('index.html') || /^(notipad|video-assets)\//.test(f)) continue;
  const h = fs.readFileSync(path.join(OUT, f), 'utf8');
  if (!/name="robots" content="noindex/.test(h)) pages['/' + f.replace(/index\.html$/, '')] = h.match(/<main[\s\S]*<\/main>/)?.[0] ?? '';
}
const urls = Object.keys(pages);
const plain = (h) => h.replace(/<(script|style|svg|form|figure)\b[\s\S]*?<\/\1>/g, '\n').replace(/<\/(p|li|h\d|div|td|th|a|dt|dd|summary|button|b|small)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/g, ' ');
const days = (d) => Math.floor((Date.now() - Date.parse(d)) / 864e5);
const out = [], part = (title, why, lines, fine) => out.push(`## ${title}\n\n${why}\n\n${lines.length ? lines.map((x) => `- ${x}`).join('\n') : `Nothing to do. ${fine}`}\n`);

/* 1. stock phrases */
const STOCK = /\b(in today[’']s (?:fast-paced|digital|modern)|fast-paced|game[- ]chang\w+|cutting[- ]edge|state[- ]of[- ]the[- ]art|unlock(?:s|ing)? (?:the|your|new)|unleash\w*|seamless\w*|leverag(?:e|es|ing)|elevat(?:e|es|ing) your|delv(?:e|es|ing)|empower\w*|revolutioni[sz]\w*|supercharg\w*|take your \w+ to the next level|robust|holistic|synerg\w*|navigat(?:e|ing) the (?:complex|world)|it[’']s not just|look no further|tailored solutions?|one-stop|in conclusion|testament to)\b/gi;
const stock = [];
for (const u of urls) for (const m of plain(pages[u]).replace('Empowering Small Business report', '').matchAll(STOCK)) stock.push(`${u} says “${m[0]}”`);
part('Worn-out phrases', 'Words that make a page sound like nobody wrote it.', [...new Set(stock)], 'None found.');

/* 2. the same sentence on many pages */
const said = {};
for (const u of urls) for (const s of new Set(plain(pages[u].replace(/<section id="book"[\s\S]*/, '')).split(/\n|(?<=[.?!])\s+/).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 7))) (said[s] ??= []).push(u);
const twice = Object.entries(said).filter(([, l]) => l.length > 3 && !l.includes('/case-studies/') && !l.includes('/blog/')).sort((a, b) => b[1].length - a[1].length);
part('The same sentence on many pages', 'A few shared facts are fine. Whole paragraphs that repeat are not. The booking form is left out.', twice.slice(0, 25).map(([s, l]) => `on ${l.length} pages: “${s}”`), 'No sentence is on more than three pages.');

/* 3. pages that read alike: how many five-word runs two pages share */
const runs = Object.fromEntries(urls.filter((u) => /^\/(industries|services|blog|case-studies)\/./.test(u)).map((u) => {
  const w = plain(pages[u].replace(/<section id="book"[\s\S]*/, '')).toLowerCase().match(/[a-z0-9’']+/g) ?? [];
  return [u, new Set(w.slice(4).map((x, i) => w.slice(i, i + 5).join(' ')))];
}));
const pairs = [], R = Object.keys(runs);
for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) { const [a, b] = [runs[R[i]], runs[R[j]]]; let n = 0; for (const x of a) if (b.has(x)) n++; pairs.push([n / Math.min(a.size, b.size), R[i], R[j]]); }
pairs.sort((a, b) => b[0] - a[0]);
part('Pages that read alike', 'Google’s spam rules cover pages that are copies with a few words changed. Google gives no number. We use 30% as a sign to look again.', pairs.filter((x) => x[0] > 0.3).map(([n, a, b]) => `${Math.round(n * 100)}% shared: ${a} and ${b}`), `The two closest pages share ${Math.round(pairs[0][0] * 100)}%: ${pairs[0][1]} and ${pairs[0][2]}.`);

/* 4. links */
const inText = {}, ext = {};
for (const u of urls) for (const m of pages[u].matchAll(/<a\b[^>]*href="([^"]+)"/g)) { const h = m[1].replace(/&amp;/g, '&'); if (/^https?:/.test(h)) (ext[h] ??= new Set()).add(u); else if (h.startsWith('/') && h.split(/[?#]/)[0] !== u) (inText[h.split(/[?#]/)[0]] ??= new Set()).add(u); }
part('Pages that are hard to reach', 'Fewer than three pages link here in their text. Add it to site/content/related.json.', urls.filter((u) => /^\/(services|industries|case-studies|blog)\/[\w-]+\/$/.test(u) && (inText[u]?.size ?? 0) < 3).map((u) => `${u} (${inText[u]?.size ?? 0})`), 'Every service, trade, case study and article has three or more links to it.');
if (!process.argv.includes('--offline')) {
  const res = await Promise.all(Object.keys(ext).map(async (h) => {
    const get = async () => { try { return (await fetch(h, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; link check)' } })).status; } catch { return 0; } };
    let s = await get(); if (!s) s = await get();
    return [h, s];
  }));
  part('Links to other websites', 'Gone means fix it. No answer or refused can be the other site blocking a program, so open those by hand.', res.filter(([, s]) => s < 200 || s > 299).map(([h, s]) => `${s === 404 || s === 410 ? 'Gone' : s ? `Refused (${s})` : 'No answer'}: ${h} (on ${[...ext[h]].join(', ')})`), `All ${res.length} answer.`);
}

/* 5. dates */
const old = json('content/blog.json').filter((p) => days(p.dateModified) > 180).map((p) => `/blog/${p.slug}/ was last checked ${days(p.dateModified)} days ago. Open its sources, correct it, then change dateModified`);
for (const u of json('content/security-updates.json')) if (u.status === 'draft') old.push(`Security update ${u.slug} is still a draft`); else if (!u.reviewedBy?.trim()) old.push(`Security update ${u.slug} is held back until a person reads it and adds their name in reviewedBy`);
const last = json('content/security-updates.json').filter((u) => u.status === 'published' && u.reviewedBy?.trim()).map((u) => u.slug).sort().at(-1);
if (last && days(last) > 45) old.push(`The newest security update is ${days(last)} days old`);
part('Things that go out of date', 'Rules, prices and menus change. Articles are due every six months.', old, 'Everything was checked recently.');

/* 6. what only a person can answer */
const cfg = json('site.config.json');
part('Who is behind the site', 'Google asks who wrote a page and why anybody should trust it.', cfg.founder?.name ? [] : ['There is no founder name yet. Add it in site/site.config.json, and articles will carry it'], 'The founder is named.');

const report = `# Content review\n\n${urls.length} pages, ${new Date().toISOString().slice(0, 10)}. A program can’t judge if a page is useful or true. Read it yourself for that.\n\n${out.join('\n')}`;
fs.writeFileSync(path.join(ROOT, 'content-review.md'), report);
console.log(report + '\nSaved in content-review.md');
