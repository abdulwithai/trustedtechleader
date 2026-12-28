// The HTML shell every page is wrapped in: head (SEO, social, styles, scripts) and the header and footer around the body.
import { esc } from '../lib.mjs';
import { graph } from '../seo/schema.mjs';
import { withoutUpdates } from '../templates/updates.mjs';

/** Reads the header and footer partials. The footer gets the phone and city from site.config.json. */
export function loadParts(read, cfg) {
  const header = read('partials/header.html');
  const footer = read('partials/footer.html')
    .replace('<!-- phone -->', cfg.phone ? `<a href="tel:${cfg.phone.replace(/[^+\d]/g, '')}">${esc(cfg.phone)}</a>` : '').replace('<!-- city -->', cfg.city ? `<span>${esc(cfg.city)}</span>` : '');
  return { header, footer };
}

/**
 * Returns the full HTML of page p around its processed body.
 * env: { cfg, data, preview, header, footer, pictures, v }. Needs p.share, p.canonical and the other page fields set.
 */
export function renderDocument(p, body, { cfg, data, preview: PREVIEW, header, footer, pictures, v }) {
  const share = p.share;
  const css = ['site', ...(p.css ?? [])].map((c) => `<link rel="stylesheet" href="${v(`/assets/css/${c}.css`)}">`).join('\n');
  const js = [...(p.js ?? []), 'ui', ...(p.script ? [`pages/${p.script}`] : []), 'consent', 'attribution'].map((c) => `<script src="${v(`/assets/js/${c}.js`)}" defer></script>`).join('\n');
  return `<!DOCTYPE html>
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
}
