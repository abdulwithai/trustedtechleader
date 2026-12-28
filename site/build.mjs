// Builds the website: node site/build.mjs            -> dist/          (what goes live)
//                     node site/build.mjs --preview  -> dist-preview/  (also shows the placeholders still to fill)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { esc, frontMatter, replaceEl, text } from './lib.mjs';
import { form, crumb } from './templates/parts.mjs';
import { blocks } from './templates/blocks.mjs';
import { industryPage, industryInfo, INDUSTRY_IMAGE } from './templates/industry.mjs';
import { servicePage } from './templates/service.mjs';
import * as hub from './templates/hubs.mjs';
import { workHub, casePage } from './templates/work.mjs';
import { blogHub, post } from './templates/blog.mjs';
import { legal, privacyChoices } from './templates/legal.mjs';
import { bookPage, managePage } from './templates/book.mjs';
import { graph } from './seo/schema.mjs';
import { forService } from './templates/related.mjs';
import { checkUpdates, isLive, newest, withoutUpdates, updatesHub, updatePage, urlOf } from './templates/updates.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE);
const PREVIEW = process.argv.includes('--preview');
const OUT = path.join(ROOT, PREVIEW ? 'dist-preview' : 'dist');
const read = (f) => fs.readFileSync(path.join(HERE, f), 'utf8').replace(/\r\n/g, '\n');
// A file name taken from page or content text must stay inside its folder (no "../", no absolute paths).
const under = (dir, f) => {
  const p = path.resolve(dir, f), r = path.relative(dir, p);
  if (!r || r === '..' || r.startsWith('..' + path.sep) || path.isAbsolute(r)) throw new Error(`Path outside ${path.relative(ROOT, dir)}/: ${f}`);
  return p;
};
const readIn = (dir, f) => fs.readFileSync(under(path.join(HERE, dir), f), 'utf8').replace(/\r\n/g, '\n');
const json = (f) => JSON.parse(read(f));
const cfg = json('site.config.json');
const live = json('seo/live-2026-12.json');
const images = json('content/images.json');
const data = {
  cfg, images, media: json('content/media.json'), industries: json('content/industries.json'), groups: json('content/industry-groups.json'),
  services: Object.fromEntries(json('content/services.json').map((s) => [s.slug, s])), plans: json('content/plans.json'), posts: json('content/blog.json').map((p) => ({ ...p, md: readIn('content/blog', `${p.slug}.md`) })), updates: json('content/security-updates.json').filter((u) => PREVIEW || isLive(u)), cases: json('content/case-studies.json'), related: json('content/related.json'),
  serviceNames: Object.fromEntries(hub.AI.concat([['/services/ai-security/', 'AI security']]).map(([u, navLabel]) => [u.split('/')[2], { navLabel }])),
};
// The assistants page has a new name in the menus. Its address and search title stay the same.
data.services['ai-systems'].navLabel = 'Chat and voice assistants';
// Services we stopped offering. Their words stay in services.json, their old addresses forward (see deploy/nginx).
// To bring one back, delete its "retired" line and its redirect.
data.retired = Object.fromEntries(Object.values(data.services).filter((s) => s.retired).map((s) => [`/services/${s.slug}/`, s.retired]));
for (const s of Object.values(data.services)) if (s.retired) delete data.services[s.slug];
data.services['get-found'] = { slug: 'get-found', navLabel: 'Get Found in AI answers', summary: 'Be one of the businesses ChatGPT, Gemini, Perplexity and Google AI name. Also called AEO.' };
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
const v = (u) => (stamps[u] ??= `${u}?v=${createHash('sha256').update(fs.readFileSync(path.join(OUT, u))).digest('hex').slice(0, 8)}`);

/* ---------- pictures ---------- */
function picture(tag, first) {
  let src = tag.match(/ src="([^"]+)"/)[1], set = '', w, h;
  if (src.startsWith('@img/')) {
    const k = src.slice(5), m = images[k];
    if (!m) throw new Error('Unknown picture ' + src);
    src = `/assets/img/${k}-${m.sizes.at(-1)}.webp`; w = m.w; h = m.h;
    set = m.sizes.map((n) => `/assets/img/${k}-${n}.webp ${n}w`).join(', ');
  } else if (fs.existsSync(path.join(OUT, src.replace(/\.webp$/, '-800.webp'))) && src.endsWith('.webp')) {
    w = tag.match(/ width="(\d+)"/)?.[1]; h = tag.match(/ height="(\d+)"/)?.[1];
    set = `${src.replace(/\.webp$/, '-800.webp')} 800w, ${src} 1600w`;
  }
  let t = tag.replace(/ src="[^"]+"/, ` src="${src}"`);
  if (w && !/ width=/.test(t)) t = t.replace(/ src=/, ` width="${w}" height="${h}" src=`);
  if (set) t = t.replace(/ src=/, ` srcset="${set}" sizes="${first ? '(max-width: 1320px) 95vw, 1280px' : '(max-width: 760px) 94vw, 640px'}" src=`);
  t = t.replace(/ (loading|fetchpriority|decoding)="[^"]*"/g, '');
  return t.replace(/<img/, `<img ${first ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"`);
}
function pictures(html, hero) {
  let first = hero;
  html = html.replace(/<video[^>]*data-video[^>]*>/, (t) => { first = false; return t.replace('@img/video', '/assets/img/hero.mp4').replace('@img/hero', '/assets/img/hero-1120.webp').replace('<video', '<video muted loop playsinline preload="metadata"'); });
  return html.replace(/<img\b[^>]*>/g, (t) => { const o = picture(t, first && !/class="cs-|logo/.test(t)); first = false; return o; });
}

/* ---------- placeholders ---------- */
const OPEN = /\[[^\]\n<>]{2,}\]|data-picture-slot/;
export const todos = [];
/** Removes every part marked data-todo that still has a [bracket] or an empty picture slot. Unmarks the ones you filled in. */
function publicise(html, url) {
  return replaceEl(html, /<[a-zA-Z][\w-]*(?=\s)(?:"[^"]*"|[^">])*?\sdata-todo(?=[\s>])/, (el) => {
    const end = el.indexOf('>') + 1;
    const inner = publicise(el.slice(end), url), whole = el.slice(0, end) + inner;
    const label = text(el.replace(/<(span|b|h\d|p)\b/g, ' <$1')).slice(0, 110);
    if (OPEN.test(whole.replace(/<p class="x-ph">[\s\S]*?<\/p>/, ''))) {
      todos.push({ url, label });
      return PREVIEW ? el : '';
    }
    return whole.replace(/\sdata-todo(?=[\s>])/, '').replace(/<p class="x-ph">[\s\S]*?<\/p>\n?/, '').replace('class="x-prf rv"', 'class="rv"');
  });
}

/* ---------- one page ---------- */
const pages = [];
const header = read('partials/header.html');
const footer = read('partials/footer.html')
  .replace('<!-- phone -->', cfg.phone ? `<a href="tel:${cfg.phone.replace(/[^+\d]/g, '')}">${esc(cfg.phone)}</a>` : '').replace('<!-- city -->', cfg.city ? `<span>${esc(cfg.city)}</span>` : '');
if (!cfg.city) todos.push({ url: 'every page', label: 'Address: add it to site/site.config.json (or leave it out)' });
if (!cfg.founder.name) todos.push({ url: 'every page', label: 'Founder name: add it to site/site.config.json, so search engines know who runs the business' });

function expand(html) {
  const include = (h) => h.replace(/<!-- include: ([\w./-]+) -->/g, (m, f) => '\n' + readIn('partials', f));
  return include(include(html)
    .replace(/<!-- block: ([\w-]+) ?([\w-]*) -->/g, (m, n, a) => { if (!blocks[n]) throw new Error('Unknown block ' + n); return blocks[n]({ ...data, byslug, imageOf }, a); }))
    .replace(/<!-- form: (.*?) -->/g, (m, p) => form(...p.split(' | ')));
}

function page(p) {
  const old = live[p.url];
  p.title ??= old?.title; p.description ??= old?.description;
  if (!p.title || !p.description) throw new Error('Title or description missing: ' + p.url);
  p.robots ??= 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  p.canonical = cfg.url + p.url;
  let body = publicise(expand(p.body), p.url);
  if (!data.updates.length) body = withoutUpdates(body);
  // links to a part of the page that is not published
  const ids = new Set([...body.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  body = body.replace(/<a\b[^>]*href="#([^"]+)"[^>]*>[\s\S]*?<\/a>/g, (m, id) => (ids.has(id) ? m : ''));
  body = pictures(body, true).replace(/<\/span><span>/g, (m, i) => (/<h1[^>]*>(?:(?!<\/h1>)[\s\S])*$/.test(body.slice(Math.max(0, i - 400), i)) ? '</span> <span>' : m));
  p.html = body;
  const share = p.image ? (p.image.startsWith('http') ? p.image : cfg.url + p.image) : `${cfg.url}/assets/img/og-default.png`;
  p.share = share;
  const css = ['site', ...(p.css ?? [])].map((c) => `<link rel="stylesheet" href="${v(`/assets/css/${c}.css`)}">`).join('\n');
  const js = [...(p.js ?? []), 'ui', ...(p.script ? [`pages/${p.script}`] : []), 'consent', 'attribution'].map((c) => `<script src="${v(`/assets/js/${c}.js`)}" defer></script>`).join('\n');
  const doc = `<!DOCTYPE html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<meta name="robots" content="${PREVIEW ? 'noindex, nofollow' : p.robots}">
<link rel="canonical" href="${p.canonical}">
<meta property="og:type" content="${p.article ? 'article' : 'website'}">
<meta property="og:site_name" content="${cfg.name}">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${p.canonical}">
<meta property="og:image" content="${share}">
<meta property="og:image:alt" content="${esc(p.imageAlt ?? 'Trusted Tech Leader: hand off the busywork, keep the final say')}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(p.title)}">
<meta name="twitter:description" content="${esc(p.description)}">
<meta name="twitter:image" content="${share}">${p.article ? `
<meta property="article:published_time" content="${p.article.published}">
<meta property="article:modified_time" content="${p.article.modified}">` : ''}
<meta name="theme-color" content="#F6F6F5">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="TrustedTechLeader blog" href="/blog/feed.xml">${p.feed && data.updates.length ? '\n<link rel="alternate" type="application/rss+xml" title="AI security updates" href="/security-updates/feed.xml">' : ''}
<link rel="preload" href="/assets/fonts/dm-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
${p.url === '/' ? '<link rel="preload" href="/assets/img/hero-1120.webp" as="image" fetchpriority="high">\n' : ''}${css}
<script type="application/ld+json">${JSON.stringify(graph(p, data)).replace(/</g, '\\u003c')}</script>
${js}
</head>
<body style="margin:0">
<a class="skip" href="#main">Skip to content</a>
<div class="hd-fix">${pictures(header, false).replace(/sizes="[^"]*"/g, 'sizes="360px"')}</div>
<div class="ttl"><main id="main"${p.mainClass ? ` class="${p.mainClass}"` : ''}>
${body}
</main></div>
${data.updates.length ? footer : withoutUpdates(footer)}
</body>
</html>
`;
  const f = p.url === '/404.html' ? '404.html' : path.join(p.url, 'index.html');
  fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true });
  fs.writeFileSync(path.join(OUT, f), doc);
  pages.push(p);
}

/* ---------- pages ---------- */
const imageOf = (slug) => {
  const m = data.media[`industry/${slug}/hero`];
  if (m) return { src: m.src, alt: m.alt, w: m.width, h: m.height };
  const k = INDUSTRY_IMAGE[slug] ?? 'shop';
  return { src: `@img/${k}`, alt: '', w: images[k].w, h: images[k].h };
};
const ctx = { ...data, byslug, imageOf };

/** Adds the related links to a service page, just above its booking form. */
const beforeForm = (html, url) => {
  const more = url.startsWith('/services/') ? forService(url.split('/')[2], ctx) : '';
  if (more && !html.includes('<section id="book"')) throw new Error('No booking form to put the related links above: ' + url);
  return more ? html.replace('<section id="book"', () => more + '\n\n<section id="book"') : html;
};
for (const f of fs.readdirSync(path.join(HERE, 'pages'))) {
  const { meta, body: words } = frontMatter(read('pages/' + f));
  const body = beforeForm(words, meta.url);
  page({ ...meta, body, css: meta.type === 'industry' ? ['industry'] : meta.css ? [meta.css] : undefined, script: meta.script, modified: meta.updated ?? cfg.updated });
}
const done = new Set(pages.map((p) => p.url));

for (const p of data.industries) {
  const url = `/industries/${p.slug}/`;
  if (done.has(url)) continue;
  const m = data.media[`industry/${p.slug}/hero`];
  const info = industryInfo(p.slug);
  page({ url, type: 'industry', title: info.title, service: info.service, description: info.description, body: industryPage(p.slug, ctx), css: ['industry'], image: m?.src, imageAlt: m?.alt, modified: cfg.updated });
}
for (const s of Object.values(data.services)) {
  const url = `/services/${s.slug}/`;
  if (!done.has(url)) page({ url, type: 'service', service: s.navLabel, body: beforeForm(servicePage(s, { ...ctx, cases: data.cases.items }), url), modified: cfg.updated });
}
page({ url: '/services/', title: 'AI Automation Services for Small Business | TrustedTechLeader', description: 'AI agents, assistants and process automation, plus help to get named in AI answers, CRM setup and lead follow-up. See what each service includes.', type: 'collection', body: hub.servicesHub(ctx), modified: cfg.updated });
page({ url: '/industries/', title: 'AI Automation by Industry | TrustedTechLeader', description: 'See which jobs AI can take in your line of work, and which should stay with your people, for clinics, law firms, contractors, manufacturers, logistics and more.', type: 'collection', body: hub.industriesHub(ctx), modified: cfg.updated });
const BLOG = 'Plain guides for small businesses: missed calls, AI search, your Google profile, and what to ask before you hire an agency. With texts you can copy.';
page({ url: '/case-studies/', type: 'collection', title: 'Case Studies: AI, Business Systems and Apps | TrustedTechLeader', body: workHub(ctx), css: ['work'], script: 'work', modified: cfg.updated });
checkUpdates(data.updates);
if (data.updates.length) page({ url: '/security-updates/', title: 'AI Security Updates for Small Business | TrustedTechLeader', description: 'What went wrong with AI tools lately, whether it affects your business and what to do. Plain English, linked sources, about five minutes to read.', type: 'updates', body: hub.withBook(updatesHub(data.updates), 'Not sure if a story affects you?', 'Tell us which tools you use. We’ll tell you what to check first.', 'Example: we built our booking page with an AI tool | What should we look at?'), feed: true, modified: data.updates.map((u) => u.dateModified).sort().at(-1) });
for (const u of data.updates) page({ url: urlOf(u), title: `${u.seoTitle} | TrustedTechLeader`.length <= 74 ? `${u.seoTitle} | TrustedTechLeader` : u.seoTitle, description: u.description, type: 'update', feed: true, robots: u.status === 'draft' ? 'noindex, nofollow' : undefined, body: hub.withBook(updatePage(u, data.updates, PREVIEW), 'Want us to check these for you?', 'Tell us what you run. We’ll look at the risky parts first.', 'Example: two developers, one AI agent on our inbox | What should we look at?'), article: { headline: u.title, section: 'AI security', published: u.datePublished, modified: u.dateModified }, modified: u.dateModified });
page({ url: '/blog/', type: 'blog', title: 'Blog: AI, Calls and Hiring Help | TrustedTechLeader', description: BLOG, body: blogHub(ctx), feed: true, css: ['blog'], modified: data.posts.map((p) => p.dateModified).sort().at(-1) });
for (const p of data.posts) page({ url: `/blog/${p.slug}/`, type: 'post', title: `${p.seoTitle} | TrustedTechLeader`.length <= 74 ? `${p.seoTitle} | TrustedTechLeader` : p.seoTitle, description: p.description, body: post(p, ctx), css: ['blog'], script: 'blog', article: { headline: p.title, section: p.category, published: p.datePublished, modified: p.dateModified }, modified: p.dateModified });

for (const c of data.cases.items) {
  const url = `/case-studies/${c.slug}/`, old = live[url];
  const body = casePage(c, readIn('content/case-studies', `${c.slug}.html`).replace(/href="https:\/\/trustedtechleader\.com\//g, 'href="/'), ctx);
  page({ url, type: 'case', description: c.summary, body, css: ['case-study', 'work'], mainClass: 'cs-page', image: old.image?.includes('og-default') ? undefined : old.image?.replace(cfg.url, ''), imageAlt: c.title, article: { headline: c.title, section: c.categoryLabel, published: old.published, modified: cfg.updated }, modified: cfg.updated });
}
for (const [k, h] of [['privacy', 'Privacy Policy'], ['terms', 'Terms of Service']]) {
  const html = read(`content/${k}.html`).replace(/<h1>[\s\S]*?<\/h1>/, '').replace(/<p class="eyebrow">[\s\S]*?<\/p>/, '').replaceAll('hello@trustedtechleader.com', '<a href="mailto:hello@trustedtechleader.com">hello@trustedtechleader.com</a>').replace(/<a [^>]*>(<a [^>]*>[^<]*<\/a>)<\/a>/g, '$1');
  const d = new Date(html.match(/Last updated: ([A-Z]\w+ \d+, \d{4})/)[1] + ' UTC').toISOString().slice(0, 10);
  page({ url: `/${k}/`, type: 'legal', body: legal(k, h, html, k === 'privacy' ? 'Privacy' : 'Terms'), css: ['company'], modified: d });
}
page({ url: '/privacy-choices/', type: 'legal', title: 'Your Privacy Choices | TrustedTechLeader', description: 'Turn analytics on or off for this website, see what that changes, and find out how to have your information deleted.', body: privacyChoices(), css: ['company'], script: 'privacy-choices', modified: cfg.updated });
page({ url: '/book/', title: 'Book a Free 20-Minute Call | TrustedTechLeader', description: 'Pick a time for a free 20-minute call. Tell us the job that eats your team’s week, and leave with a clear first step. No pitch deck.', type: 'book', body: bookPage(cfg), css: ['booking'], js: ['api', 'booking'], modified: cfg.updated });
page({ url: '/book/security-audit/', title: 'Book a Free AI Security Audit | TrustedTechLeader', description: 'Pick a time for a free 60-minute AI security audit. You share your screen, we go through your AI tools with you, and you get a written list of what to fix first.', type: 'book', body: bookPage(cfg, 'audit'), css: ['booking'], js: ['api', 'booking'], modified: cfg.updated });
page({ url: '/book/manage/', type: 'utility', robots: 'noindex, follow', body: managePage(cfg), css: ['booking'], js: ['api', 'booking', 'manage'] });
page({ url: '/unsubscribe/', title: 'Unsubscribe | TrustedTechLeader', description: 'Stop emails from Trusted Tech Leader.', type: 'utility', robots: 'noindex, nofollow', body: hub.unsubscribe(cfg) });
page({ url: '/404.html', title: 'Page not found | TrustedTechLeader', description: 'This page isn’t here. Find our services, industries or book a call.', type: 'utility', robots: 'noindex, follow', body: hub.notFound() });

/* ---------- sitemap, robots, feed, llms.txt ---------- */
const listed = pages.filter((p) => !p.robots.startsWith('noindex')).sort((a, b) => a.url.localeCompare(b.url));
const standalone = ['/notipad/privacy/', '/notipad/support/', '/video-assets/privacy/'];
const w = (f, s) => fs.writeFileSync(path.join(OUT, f), s);
w('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${listed.map((p) => `<url><loc>${p.canonical}</loc><lastmod>${p.modified.slice(0, 10)}</lastmod>${p.image ? `<image:image><image:loc>${p.share}</image:loc></image:image>` : ''}</url>`).join('\n')}\n${standalone.map((u) => `<url><loc>${cfg.url}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
const BOTS = 'GPTBot OAI-SearchBot ChatGPT-User ClaudeBot Claude-SearchBot Claude-User anthropic-ai PerplexityBot Perplexity-User Google-Extended Applebot Applebot-Extended Bingbot Meta-ExternalAgent Amazonbot DuckAssistBot'.split(' ');
w('robots.txt', PREVIEW ? 'User-agent: *\nDisallow: /\n' : `# Search engines and AI assistants are welcome to read this site.\nUser-agent: *\nAllow: /\n\n${BOTS.map((b) => `User-agent: ${b}\nAllow: /\n`).join('\n')}\nSitemap: ${cfg.url}/sitemap.xml\n`);
const rfc = (d) => new Date(d + 'T12:00:00Z').toUTCString();
const posts = [...data.posts].sort((a, b) => b.datePublished.localeCompare(a.datePublished));
w('blog/feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>\n<title>TrustedTechLeader blog</title>\n<link>${cfg.url}/blog/</link>\n<description>${esc(BLOG)}</description>\n<language>en-US</language>\n<lastBuildDate>${rfc(posts.map((p) => p.dateModified).sort().at(-1))}</lastBuildDate>\n<atom:link href="${cfg.url}/blog/feed.xml" rel="self" type="application/rss+xml"/>\n${posts.map((p) => `<item><title>${esc(p.title)}</title><link>${cfg.url}/blog/${p.slug}/</link><guid isPermaLink="true">${cfg.url}/blog/${p.slug}/</guid><pubDate>${rfc(p.datePublished)}</pubDate><category>${esc(p.category)}</category><description>${esc(p.description)}</description></item>`).join('\n')}\n</channel>\n</rss>\n`);
const ups = newest(data.updates).filter((u) => u.status === 'published');
if (ups.length) w('security-updates/feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>\n<title>AI security updates from TrustedTechLeader</title>\n<link>${cfg.url}/security-updates/</link>\n<description>What went wrong with AI tools and what a small business should do.</description>\n<language>en-US</language>\n<lastBuildDate>${rfc(ups.map((u) => u.dateModified).sort().at(-1))}</lastBuildDate>\n<atom:link href="${cfg.url}/security-updates/feed.xml" rel="self" type="application/rss+xml"/>\n${ups.map((u) => `<item><title>${esc(u.title)}</title><link>${cfg.url}${urlOf(u)}</link><guid isPermaLink="true">${cfg.url}${urlOf(u)}</guid><pubDate>${rfc(u.datePublished)}</pubDate><description>${esc(u.description)}</description></item>`).join('\n')}\n</channel>\n</rss>\n`);
const short = (p) => p.title.replace(/ \| TrustedTechLeader$/, '');
const list = (t, f) => !listed.some(f) ? '' : `## ${t}\n\n${listed.filter(f).map((p) => `- [${short(p)}](${p.canonical}): ${p.description}`).join('\n')}\n`;
w('llms.txt', `# Trusted Tech Leader

> ${cfg.description}

- Also written: TrustedTechLeader, TTL
- Founder: ${cfg.founder.name}
- Based in: ${cfg.city}
- Clients: small and mid-size businesses in the United States. We work remotely, on US Eastern hours.
- Demo agent anyone can try: ${cfg.url}/demo/
- First step: a free 20-minute call, booked at ${cfg.url}/book/
- Free AI security audit: a 60-minute guided review by screen share, booked at ${cfg.url}/book/security-audit/
- Price: a written quote for one agreed job. Ongoing work is month to month, with 30 days’ notice.
- We don’t guarantee rankings, leads or what an AI tool will say about a business.
- Contact: ${cfg.email}

${list('AI and automation', (p) => /^\/services\/(ai-|first-ai|process|system)/.test(p.url))}
${list('Leads and follow-up', (p) => p.type === 'service' && !/^\/services\/(ai-|first-ai|process|system)/.test(p.url))}
${list('Industries', (p) => p.type === 'industry')}
${list('Case studies', (p) => p.type === 'case')}
${list('AI security updates', (p) => p.type === 'update' || p.type === 'updates')}
${list('Blog', (p) => p.type === 'post')}
${list('Company', (p) => ['/', '/about/', '/contact/', '/book/', '/services/', '/industries/', '/case-studies/', '/blog/', '/privacy/', '/terms/'].includes(p.url))}`);

/* ---------- what is still to fill ---------- */
const lines = todos.map((t) => `- [ ] ${t.url}: ${t.label}`);
if (!PREVIEW) fs.writeFileSync(path.join(ROOT, 'PLACEHOLDERS.md'), `# Still to fill in\n\nWritten by the build. These parts are hidden on the live site until you fill them in.\nSee "Fill in a placeholder" in README.md.\n\n${lines.join('\n')}\n`);
console.log(`${PREVIEW ? 'Preview' : 'Site'}: ${pages.length} pages, ${listed.length + standalone.length} in the sitemap, ${todos.length} placeholders ${PREVIEW ? 'shown' : 'hidden'} -> ${path.relative(ROOT, OUT)}/`);
