// Files for search engines, AI assistants and feed readers: sitemap.xml, robots.txt, the two RSS feeds and llms.txt.
import fs from 'node:fs';
import path from 'node:path';
import { esc } from '../lib.mjs';
import { newest, urlOf } from '../templates/updates.mjs';

const write = (out, f, s) => fs.writeFileSync(path.join(out, f), s);
const rfc = (d) => new Date(d + 'T12:00:00Z').toUTCString();
export const STANDALONE = ['/notipad/privacy/', '/notipad/support/', '/video-assets/privacy/'];
const BOTS = 'GPTBot OAI-SearchBot ChatGPT-User ClaudeBot Claude-SearchBot Claude-User anthropic-ai PerplexityBot Perplexity-User Google-Extended Applebot Applebot-Extended Bingbot Meta-ExternalAgent Amazonbot DuckAssistBot'.split(' ');

/** The pages search engines should list: everything not marked noindex, by address. */
export function listedPages(pages) {
  return pages.filter((p) => !p.robots.startsWith('noindex')).sort((a, b) => a.url.localeCompare(b.url));
}

export function writeSitemap(out, cfg, pages) {
  const listed = listedPages(pages);
  write(out, 'sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${listed.map((p) => `<url><loc>${p.canonical}</loc><lastmod>${p.modified.slice(0, 10)}</lastmod>${p.image ? `<image:image><image:loc>${p.share}</image:loc></image:image>` : ''}</url>`).join('\n')}\n${STANDALONE.map((u) => `<url><loc>${cfg.url}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
}

/** In preview, every robot is told to stay out, so nothing from the preview gets indexed. */
export function writeRobots(out, cfg, preview) {
  write(out, 'robots.txt', preview ? 'User-agent: *\nDisallow: /\n' : `# Search engines and AI assistants are welcome to read this site.\nUser-agent: *\nAllow: /\n\n${BOTS.map((b) => `User-agent: ${b}\nAllow: /\n`).join('\n')}\nSitemap: ${cfg.url}/sitemap.xml\n`);
}

/** One RSS 2.0 document. items are already-built <item> strings; description is already escaped. */
function rss({ cfg, title, path: feedPath, description, lastBuild, items }) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>\n<title>${title}</title>\n<link>${cfg.url}${feedPath.replace(/feed\.xml$/, '')}</link>\n<description>${description}</description>\n<language>en-US</language>\n<lastBuildDate>${lastBuild}</lastBuildDate>\n<atom:link href="${cfg.url}${feedPath}" rel="self" type="application/rss+xml"/>\n${items.join('\n')}\n</channel>\n</rss>\n`;
}

/** The blog feed: newest post first. blog is the blog's description, as plain text. */
export function writeBlogFeed(out, cfg, posts, blog) {
  const sorted = [...posts].sort((a, b) => b.datePublished.localeCompare(a.datePublished));
  write(out, 'blog/feed.xml', rss({
    cfg, title: 'TrustedTechLeader blog', path: '/blog/feed.xml', description: esc(blog),
    lastBuild: rfc(posts.map((p) => p.dateModified).sort().at(-1)),
    items: sorted.map((p) => `<item><title>${esc(p.title)}</title><link>${cfg.url}/blog/${p.slug}/</link><guid isPermaLink="true">${cfg.url}/blog/${p.slug}/</guid><pubDate>${rfc(p.datePublished)}</pubDate><category>${esc(p.category)}</category><description>${esc(p.description)}</description></item>`),
  }));
}

/** The AI security updates feed. Written only when at least one update is published. */
export function writeSecurityFeed(out, cfg, updates) {
  const ups = newest(updates).filter((u) => u.status === 'published');
  if (!ups.length) return;
  write(out, 'security-updates/feed.xml', rss({
    cfg, title: 'AI security updates from TrustedTechLeader', path: '/security-updates/feed.xml', description: 'What went wrong with AI tools and what a small business should do.',
    lastBuild: rfc(ups.map((u) => u.dateModified).sort().at(-1)),
    items: ups.map((u) => `<item><title>${esc(u.title)}</title><link>${cfg.url}${urlOf(u)}</link><guid isPermaLink="true">${cfg.url}${urlOf(u)}</guid><pubDate>${rfc(u.datePublished)}</pubDate><description>${esc(u.description)}</description></item>`),
  }));
}

/** llms.txt: a plain-text summary of the business and its pages for AI assistants. */
export function writeLlms(out, cfg, pages) {
  const listed = listedPages(pages);
  const short = (p) => p.title.replace(/ \| TrustedTechLeader$/, '');
  const list = (t, f) => !listed.some(f) ? '' : `## ${t}\n\n${listed.filter(f).map((p) => `- [${short(p)}](${p.canonical}): ${p.description}`).join('\n')}\n`;
  write(out, 'llms.txt', `# Trusted Tech Leader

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
${list('Company', (p) => ['/', '/about/', '/contact/', '/book/', '/services/', '/marketing/', '/industries/', '/case-studies/', '/blog/', '/privacy/', '/terms/'].includes(p.url))}`);
}
