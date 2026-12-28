// Turns one page declaration into finished HTML and writes it to the output folder.
import fs from 'node:fs';
import path from 'node:path';
import { blocks } from '../templates/blocks.mjs';
import { form } from '../templates/parts.mjs';
import { withoutUpdates } from '../templates/updates.mjs';
import { renderDocument } from './document.mjs';
import { textsFor } from '../texts.mjs';

/**
 * Returns page(p). p is a page declaration: url, title, description, body (with <!-- block -->, <!-- form -->
 * and <!-- include --> markers) and optional fields. Title and description default to the live site's.
 * env: { cfg, data, live, ctx, read, out, preview, publicise, pictures, v, header, footer, pages }.
 * ctx is { ...data, byslug }. pages collects every page written, in order.
 */
export function createPageWriter({ cfg, data, live, ctx, read, out, preview: PREVIEW, publicise, pictures, v, header, footer, pages }) {
  const include = (h) => h.replace(/<!-- include: ([\w./-]+) -->/g, (m, f) => '\n' + read('partials/' + f));
  function expand(html) {
    return include(include(html)
      .replace(/<!-- block: ([\w-]+) ?([\w-]*) -->/g, (m, n, a) => { if (!blocks[n]) throw new Error('Unknown block ' + n); return blocks[n](ctx, a); }))
      .replace(/<!-- form: (.*?) -->/g, (m, p) => form(...p.split(' | ')));
  }

  return function page(p) {
    const old = live[p.url];
    p.title ??= old?.title; p.description ??= old?.description;
    Object.assign(p, textsFor(p.url, 'title', 'description'));  // site/content/page-texts.json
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
    p.share = p.image ? (p.image.startsWith('http') ? p.image : cfg.url + p.image) : `${cfg.url}/assets/img/og-default.png`;
    const doc = renderDocument(p, body, { cfg, data, preview: PREVIEW, header, footer, pictures, v });
    const f = p.url === '/404.html' ? '404.html' : path.join(p.url, 'index.html');
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), doc);
    pages.push(p);
  };
}
