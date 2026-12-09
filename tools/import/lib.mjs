// Shared helpers for extract.mjs and verify.mjs. Parsing uses parse5 with source offsets so that
// <main> is cut out of the source file byte-for-byte (no re-serialisation).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../../..');
export const DEFAULT_OUT_DIR = process.env.TTL_OUT_DIR
  ? path.resolve(process.env.TTL_OUT_DIR)
  : path.join(REPO_ROOT, 'out');

export const SKIPPED_SOURCE_PATHS = new Set(['/404/', '/_not-found/']);
const TITLE_SUFFIX = ' | TrustedTechLeader';
const FONT_CLASS = /_variable$/;
const HEAD_META_SKIP_NAMES = new Set(['viewport', 'theme-color', 'description', 'robots']);
const HEAD_LINK_SKIP_RELS = new Set(['icon', 'apple-touch-icon', 'stylesheet', 'preload', 'modulepreload', 'canonical']);

/** Every page in out/ as { sourcePath: '/about/', file: absolute path }, excluding SKIPPED_SOURCE_PATHS. */
export function listSourcePages(outDir = DEFAULT_OUT_DIR) {
  const pages = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'index.html') {
        const rel = path.relative(outDir, dir).split(path.sep).join('/');
        const sourcePath = rel === '' ? '/' : `/${rel}/`;
        if (!SKIPPED_SOURCE_PATHS.has(sourcePath)) pages.push({ sourcePath, file: full });
      }
    }
  };
  walk(outDir);
  return pages.sort((a, b) => a.sourcePath.localeCompare(b.sourcePath));
}

const kids = (n) => n.childNodes || [];
export function walk(node, pred, acc = []) {
  if (node.tagName && pred(node)) acc.push(node);
  for (const c of kids(node)) walk(c, pred, acc);
  return acc;
}
export const attrsOf = (n) => Object.fromEntries((n.attrs || []).map((a) => [a.name, a.value]));
export const classesOf = (n) => (attrsOf(n).class || '').split(/\s+/).filter(Boolean);
export function textOf(n) {
  let s = '';
  const go = (x) => {
    if (x.nodeName === '#text') s += x.value;
    for (const c of kids(x)) go(c);
  };
  go(n);
  return s;
}
export const sliceOf = (html, n) => html.slice(n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset);
const within = (inner, outer) =>
  inner.sourceCodeLocation.startOffset >= outer.sourceCodeLocation.startOffset &&
  inner.sourceCodeLocation.endOffset <= outer.sourceCodeLocation.endOffset;

/** Derive everything the importer and verifier need from one built index.html. */
export function analyzePage(html) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const htmlEl = walk(doc, (n) => n.tagName === 'html')[0];
  const head = walk(doc, (n) => n.tagName === 'head')[0];
  const body = walk(doc, (n) => n.tagName === 'body')[0];
  const mains = walk(doc, (n) => n.tagName === 'main');
  if (mains.length !== 1) throw new Error(`expected exactly one <main>, found ${mains.length}`);
  const main = mains[0];

  // Title: the <title> text with " | TrustedTechLeader" removed (the h1 is not used, see README).
  const titleEl = walk(head, (n) => n.tagName === 'title')[0];
  const seoTitle = titleEl ? textOf(titleEl) : '';
  const hasSuffix = seoTitle.endsWith(TITLE_SUFFIX);
  const postTitle = hasSuffix ? seoTitle.slice(0, -TITLE_SUFFIX.length) : seoTitle;

  const metas = walk(head, (n) => n.tagName === 'meta');
  const links = walk(head, (n) => n.tagName === 'link');
  const metaContent = (name) => {
    const m = metas.find((x) => attrsOf(x).name === name);
    return m ? attrsOf(m).content ?? '' : '';
  };
  const description = metaContent('description');
  const robots = metaContent('robots');
  const canonicalEl = links.find((l) => (attrsOf(l).rel || '').split(/\s+/).includes('canonical'));
  const canonical = canonicalEl ? attrsOf(canonicalEl).href ?? '' : '';

  // Head tags that go to _ttl_head_meta: everything in <head> except the ones the contract excludes.
  const headMeta = [];
  for (const el of kids(head)) {
    if (el.tagName === 'meta') {
      const a = attrsOf(el);
      if ('charset' in a || 'charSet' in a) continue;
      if (HEAD_META_SKIP_NAMES.has(a.name)) continue;
      headMeta.push({ tag: 'meta', attrs: a });
    } else if (el.tagName === 'link') {
      const a = attrsOf(el);
      const tokens = (a.rel || '').split(/\s+/).filter(Boolean);
      if (tokens.some((t) => HEAD_LINK_SKIP_RELS.has(t) || t.includes('icon'))) continue;
      headMeta.push({ tag: 'link', attrs: a });
    }
  }

  // JSON-LD: collected from the whole document, in source order.
  const ldEls = walk(doc, (n) => n.tagName === 'script' && attrsOf(n).type === 'application/ld+json');
  const jsonld = ldEls.map((s) => textOf(s));
  // Only JSON-LD outside <main> goes into post meta; the rest is already inside the imported content.
  const jsonldOutsideMain = ldEls.filter((s) => !within(s, main)).map((s) => textOf(s));
  const jsonldInMain = ldEls.filter((s) => within(s, main)).length;
  const jsonldInHead = ldEls.filter((s) => within(s, head)).length;
  const jsonldInBody = ldEls.length - jsonldInMain - jsonldInHead;

  const extraClasses = (el) => classesOf(el).filter((c) => !FONT_CLASS.test(c)).join(' ');
  const htmlClass = extraClasses(htmlEl);
  const bodyClass = extraClasses(body);

  // Shell detection. booking = BookingShell wrapper div.book-standalone; bare = no site header at all.
  const bodyKids = kids(body).filter((n) => n.tagName);
  const bookWrap = bodyKids.find((n) => n.tagName === 'div' && classesOf(n).includes('book-standalone'));
  const topHeader = bodyKids.find((n) => n.tagName === 'header' && classesOf(n).includes('site-header'));
  const topFooter = bodyKids.find((n) => n.tagName === 'footer' && classesOf(n).includes('site-footer'));
  const shell = bookWrap ? 'booking' : topHeader ? 'default' : 'bare';

  // Markup around <main> that the theme must reproduce for the shell (exact source slices).
  let before = '';
  let after = '';
  if (shell === 'default') {
    const skip = bodyKids.find((n) => n.tagName === 'a' && classesOf(n).includes('skip-link'));
    before = html.slice(skip.sourceCodeLocation.startOffset, main.sourceCodeLocation.startOffset);
    after = topFooter ? html.slice(main.sourceCodeLocation.endOffset, topFooter.sourceCodeLocation.endOffset) : '';
  } else if (shell === 'booking') {
    before = html.slice(bookWrap.sourceCodeLocation.startOffset, main.sourceCodeLocation.startOffset);
    after = html.slice(main.sourceCodeLocation.endOffset, bookWrap.sourceCodeLocation.endOffset);
  }
  const activeNav = [...new Set(walk(body, (n) => n.tagName === 'a' && attrsOf(n)['aria-current'] === 'page')
    .filter((a) => !within(a, main))
    .map((a) => attrsOf(a).href))];

  // Body content outside main that is not shell: Next infrastructure and the chat widget are recorded, not imported.
  const knownTop = (n) =>
    (n.tagName === 'div' && 'hidden' in attrsOf(n)) ||
    (n.tagName === 'a' && classesOf(n).includes('skip-link')) ||
    (n.tagName === 'header' && classesOf(n).includes('site-header')) ||
    (n.tagName === 'div' && attrsOf(n).id === 'mobile-menu') ||
    (n.tagName === 'a' && classesOf(n).includes('float-cta')) ||
    n.tagName === 'main' ||
    (n.tagName === 'footer' && classesOf(n).includes('site-footer')) ||
    (n.tagName === 'div' && classesOf(n).includes('book-standalone')) ||
    (n.tagName === 'div' && walk(n, (x) => x.tagName === 'button' && attrsOf(x)['aria-label'] === 'Chat with us').length > 0);
  const bodyExtras = bodyKids.filter((n) => n.tagName !== 'script' && !knownTop(n)).map((n) => `${n.tagName}.${classesOf(n).join('.')}`);
  const chatWidget = bodyKids.find((n) => n.tagName === 'div' && walk(n, (x) => x.tagName === 'button' && attrsOf(x)['aria-label'] === 'Chat with us').length > 0);

  return {
    mainHtml: sliceOf(html, main),
    postTitle,
    seoTitle,
    hasSuffix,
    description,
    robots,
    canonical,
    headMeta,
    jsonld,
    jsonldOutsideMain,
    jsonldCounts: { main: jsonldInMain, head: jsonldInHead, body: jsonldInBody },
    htmlClass,
    bodyClass,
    shell,
    before,
    after,
    headerSignature: (before || '').replace(/ aria-current="page"/g, ''),
    activeNav,
    bodyExtras,
    chatWidgetSnippet: chatWidget ? sliceOf(html, chatWidget) : null,
  };
}
