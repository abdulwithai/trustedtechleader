// Builds the website: node site/build.mjs            -> dist/          (what goes live)
//                     node site/build.mjs --preview  -> dist-preview/  (also shows the placeholders still to fill)
// The steps live in site/build/: data, pictures, placeholders, document, page, feeds.
import { menuTiles } from './templates/scenes.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { frontMatter } from './lib.mjs';
import { industryPage, industryInfo } from './templates/industry.mjs';
import { servicePage } from './templates/service.mjs';
import * as hub from './templates/hubs.mjs';
import { workHub, casePage } from './templates/work.mjs';
import { blogHub, post } from './templates/blog.mjs';
import { legal, privacyChoices } from './templates/legal.mjs';
import { bookPage, managePage } from './templates/book.mjs';
import { checkAllUsed } from './texts.mjs';
import { forService } from './templates/related.mjs';
import { checkUpdates, updatesHub, updatePage, urlOf } from './templates/updates.mjs';
import { readSource, loadData } from './build/data.mjs';
import { createPictures } from './build/pictures.mjs';
import { createPlaceholders, writePlaceholders } from './build/placeholders.mjs';
import { loadParts } from './build/document.mjs';
import { createPageWriter } from './build/page.mjs';
import { writeSitemap, writeRobots, writeBlogFeed, writeSecurityFeed, writeLlms, listedPages, STANDALONE } from './build/feeds.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE);
const PREVIEW = process.argv.includes('--preview');
const OUT = path.join(ROOT, PREVIEW ? 'dist-preview' : 'dist');
const read = (f, folder) => readSource(HERE, f, folder);
const { data, live } = loadData(read, PREVIEW);
const { cfg, images } = data;
const byslug = Object.fromEntries(data.industries.map((x) => [x.slug, x]));

/* ---------- output folder ---------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), OUT, { recursive: true });
for (const d of ['fonts', 'img', 'js']) fs.cpSync(path.join(HERE, 'assets', d), path.join(OUT, 'assets', d), { recursive: true });
fs.mkdirSync(path.join(OUT, 'assets/css'), { recursive: true });
for (const f of fs.readdirSync(path.join(HERE, 'assets/css'))) {
  fs.writeFileSync(path.join(OUT, 'assets/css', f), read('assets/css/' + f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '\n').replace(/\n+/g, '\n').trim());
}
const stamps = {};
// Adds a content hash to a styles or scripts address, so browsers fetch a new file after each change.
const v = (u) => (stamps[u] ??= `${u}?v=${createHash('sha256').update(fs.readFileSync(path.join(OUT, u))).digest('hex').slice(0, 8)}`);

const pictures = createPictures(images, OUT);
const { todos, publicise } = createPlaceholders(PREVIEW);
const parts = loadParts(read, cfg);
const footer = parts.footer, header = parts.header.replace(/<!-- scenes: (\w+) -->/g, (m, k) => menuTiles(k));
if (!cfg.city) todos.push({ url: 'every page', label: 'Address: add it to site/site.config.json (or leave it out)' });
if (!cfg.founder.name) todos.push({ url: 'every page', label: 'Founder name: add it to site/site.config.json, so search engines know who runs the business' });

/* ---------- pages ---------- */
const pages = [];
const ctx = { ...data, byslug };
const page = createPageWriter({ cfg, data, live, ctx, read, out: OUT, preview: PREVIEW, publicise, pictures, v, header, footer, pages });

/** Adds the related links to a service page, just above its booking form. */
const beforeForm = (html, url) => {
  const more = url.startsWith('/services/') ? forService(url.split('/')[2], ctx) : '';
  if (more && !html.includes('<section id="book"')) throw new Error('No booking form to put the related links above: ' + url);
  return more ? html.replace('<section id="book"', () => more + '\n\n<section id="book"') : html;
};
for (const f of fs.readdirSync(path.join(HERE, 'pages'))) {
  const { meta, body: words } = frontMatter(read('pages/' + f));
  const body = beforeForm(words, meta.url);
  page({
    ...meta, body,
    css: meta.type === 'industry' ? ['industry'] : meta.css ? [meta.css] : undefined,
    script: meta.script,
    modified: meta.updated ?? cfg.updated,
  });
}
const done = new Set(pages.map((p) => p.url));

for (const p of data.industries) {
  const url = `/industries/${p.slug}/`;
  if (done.has(url)) continue;
  const m = data.media[`industry/${p.slug}/hero`];
  const info = industryInfo(p.slug);
  page({
    url, type: 'industry', title: info.title, service: info.service, description: info.description,
    body: industryPage(p.slug, ctx), css: ['industry'], image: m?.src, imageAlt: m?.alt, modified: cfg.updated,
  });
}
for (const s of Object.values(data.services)) {
  const url = `/services/${s.slug}/`;
  if (!done.has(url)) page({ url, type: 'service', service: s.navLabel, body: beforeForm(servicePage(s, { ...ctx, cases: data.cases.items }), url), modified: cfg.updated });
}
page({
  url: '/services/',
  title: 'AI Automation Services for Small Business | TrustedTechLeader',
  description: 'AI agents, assistants and process automation, plus help to get named in AI answers, CRM setup and lead follow-up. See what each service includes.',
  type: 'collection',
  body: hub.servicesHub(ctx), modified: '2027-01-02',
});
page({
  url: '/marketing/',
  title: 'Marketing Services for Small Business | TrustedTechLeader',
  description: 'Social media and video, paid ads, SEO, AI search visibility, Google profile, websites, CRM setup and automatic follow-up for US small businesses. Start with one.',
  type: 'collection', css: ['social-media'],
  body: hub.marketingHub(), modified: '2027-01-03',
});
page({
  url: '/industries/',
  title: 'AI Automation by Industry | TrustedTechLeader',
  description: 'See which jobs AI can take in your line of work, and which should stay with your people, for clinics, law firms, contractors, manufacturers, logistics and more.',
  type: 'collection',
  body: hub.industriesHub(ctx), modified: cfg.updated,
});
const BLOG = 'Plain guides for small businesses: missed calls, AI search, your Google profile, and what to ask before you hire an agency. With texts you can copy.';
page({
  url: '/case-studies/', type: 'collection', title: 'Case Studies: AI, Business Systems and Apps | TrustedTechLeader',
  body: workHub(ctx), css: ['work'], script: 'work', modified: cfg.updated,
});
checkUpdates(data.updates);
if (data.updates.length) {
  page({
    url: '/security-updates/',
    title: 'AI Security Updates for Small Business | TrustedTechLeader',
    description: 'What went wrong with AI tools lately, whether it affects your business and what to do. Plain English, linked sources, about five minutes to read.',
    type: 'updates',
    body: hub.withBook(updatesHub(data.updates), 'Not sure if a story affects you?', 'Tell us which tools you use. We’ll tell you what to check first.', 'Example: we built our booking page with an AI tool | What should we look at?'),
    feed: true, modified: data.updates.map((u) => u.dateModified).sort().at(-1),
  });
}
for (const u of data.updates) {
  page({
    url: urlOf(u),
    title: `${u.seoTitle} | TrustedTechLeader`.length <= 74 ? `${u.seoTitle} | TrustedTechLeader` : u.seoTitle,
    description: u.description,
    type: 'update', feed: true,
    robots: u.status === 'draft' ? 'noindex, nofollow' : undefined,
    body: hub.withBook(updatePage(u, data.updates, PREVIEW), 'Want us to check these for you?', 'Tell us what you run. We’ll look at the risky parts first.', 'Example: two developers, one AI agent on our inbox | What should we look at?'),
    article: { headline: u.title, section: 'AI security', published: u.datePublished, modified: u.dateModified },
    modified: u.dateModified,
  });
}
page({
  url: '/blog/', type: 'blog', title: 'Blog: AI, Calls and Hiring Help | TrustedTechLeader', description: BLOG,
  body: blogHub(ctx), feed: true, css: ['blog'], modified: data.posts.map((p) => p.dateModified).sort().at(-1),
});
for (const p of data.posts) {
  page({
    url: `/blog/${p.slug}/`, type: 'post',
    title: `${p.seoTitle} | TrustedTechLeader`.length <= 74 ? `${p.seoTitle} | TrustedTechLeader` : p.seoTitle,
    description: p.description, body: post(p, ctx), css: ['blog'], script: 'blog',
    article: { headline: p.title, section: p.category, published: p.datePublished, modified: p.dateModified },
    modified: p.dateModified,
  });
}

for (const c of data.cases.items) {
  const url = `/case-studies/${c.slug}/`, old = live[url];
  const body = casePage(c, read(`${c.slug}.html`, 'content/case-studies').replace(/href="https:\/\/trustedtechleader\.com\//g, 'href="/'), ctx);
  page({
    url, type: 'case', description: c.summary, body, css: ['case-study', 'work'], mainClass: 'cs-page',
    image: old.image?.includes('og-default') ? undefined : old.image?.replace(cfg.url, ''), imageAlt: c.title,
    article: { headline: c.title, section: c.categoryLabel, published: old.published, modified: cfg.updated },
    modified: cfg.updated,
  });
}
for (const [k, h] of [['privacy', 'Privacy Policy'], ['terms', 'Terms of Service']]) {
  const html = read(`content/${k}.html`).replace(/<h1>[\s\S]*?<\/h1>/, '').replace(/<p class="eyebrow">[\s\S]*?<\/p>/, '').replaceAll('hello@trustedtechleader.com', '<a href="mailto:hello@trustedtechleader.com">hello@trustedtechleader.com</a>').replace(/<a [^>]*>(<a [^>]*>[^<]*<\/a>)<\/a>/g, '$1');
  const d = new Date(html.match(/Last updated: ([A-Z]\w+ \d+, \d{4})/)[1] + ' UTC').toISOString().slice(0, 10);
  page({ url: `/${k}/`, type: 'legal', body: legal(k, h, html, k === 'privacy' ? 'Privacy' : 'Terms'), css: ['company'], modified: d });
}
page({
  url: '/privacy-choices/', type: 'legal', title: 'Your Privacy Choices | TrustedTechLeader',
  description: 'Turn analytics on or off for this website, see what that changes, and find out how to have your information deleted.',
  body: privacyChoices(), css: ['company'], script: 'privacy-choices', modified: cfg.updated,
});
page({
  url: '/book/', title: 'Book a Free 20-Minute Call | TrustedTechLeader',
  description: 'Pick a time for a free 20-minute call. Tell us the job that eats your team’s week, and leave with a clear first step. No pitch deck.',
  type: 'book', body: bookPage(cfg), css: ['booking'], js: ['api', 'booking'], modified: cfg.updated,
});
page({
  url: '/book/security-audit/', title: 'Book a Free AI Security Audit | TrustedTechLeader',
  description: 'Pick a time for a free 60-minute AI security audit. You share your screen, we go through your AI tools with you, and you get a written list of what to fix first.',
  type: 'book', body: bookPage(cfg, 'audit'), css: ['booking'], js: ['api', 'booking'], modified: cfg.updated,
});
page({
  url: '/book/visibility-check/', title: 'Book a Free AI Visibility Check | TrustedTechLeader',
  description: 'Pick a time for your free AI visibility check: 10 questions your buyers ask, four AI tools and a short written report to keep.',
  type: 'book', robots: 'noindex, follow', body: bookPage(cfg, 'visibility'), css: ['booking'], js: ['api', 'booking'], modified: '2027-01-02',
});
page({ url: '/book/manage/', type: 'utility', robots: 'noindex, follow', body: managePage(cfg), css: ['booking'], js: ['api', 'booking', 'manage'] });
page({
  url: '/unsubscribe/', title: 'Unsubscribe | TrustedTechLeader', description: 'Stop emails from Trusted Tech Leader.',
  type: 'utility', robots: 'noindex, nofollow', body: hub.unsubscribe(cfg),
});
page({
  url: '/404.html', title: 'Page not found | TrustedTechLeader',
  description: 'This page isn’t here. Find our services, industries or book a call.',
  type: 'utility', robots: 'noindex, follow', body: hub.notFound(),
});

checkAllUsed();

/* ---------- sitemap, robots, feeds, llms.txt ---------- */
writeSitemap(OUT, cfg, pages);
writeRobots(OUT, cfg, PREVIEW);
writeBlogFeed(OUT, cfg, data.posts, BLOG);
writeSecurityFeed(OUT, cfg, data.updates);
writeLlms(OUT, cfg, pages);

/* ---------- what is still to fill ---------- */
if (!PREVIEW) writePlaceholders(ROOT, todos);
console.log(`${PREVIEW ? 'Preview' : 'Site'}: ${pages.length} pages, ${listedPages(pages).length + STANDALONE.length} in the sitemap, ${todos.length} placeholders ${PREVIEW ? 'shown' : 'hidden'} -> ${path.relative(ROOT, OUT)}/`);
