// Reads the Next.js static export (out/) and writes content.json (+ shells.json) for import.php.
// Usage: node extract.mjs [--out <dir>] [--write-to <dir>]   (defaults: ../../../out, this folder)
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'parse5';
import { HERE, DEFAULT_OUT_DIR, listSourcePages, analyzePage, walk, attrsOf, classesOf } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const OUT_DIR = path.resolve(flag('--out', DEFAULT_OUT_DIR));
const WRITE_DIR = path.resolve(flag('--write-to', HERE));

// Content model (contract.md): source path -> WP object.
const CPT_HUBS = { 'case-studies': 'case_study', industries: 'industry', services: 'service', blog: 'post' };
const PARENT_DEPTH_FIRST = (a, b) => a.depth - b.depth || a.sourcePath.localeCompare(b.sourcePath);

function classify(sourcePath) {
  const segs = sourcePath.split('/').filter(Boolean);
  if (segs.length === 0) return { postType: 'page', slug: 'home', parent: null };
  if (segs.length === 1) return { postType: 'page', slug: segs[0], parent: null };
  if (segs.length === 2 && CPT_HUBS[segs[0]]) return { postType: CPT_HUBS[segs[0]], slug: segs[1], parent: null };
  return { postType: 'page', slug: segs[segs.length - 1], parent: `/${segs.slice(0, -1).join('/')}/` };
}
const depthOf = (sourcePath) => sourcePath.split('/').filter(Boolean).length;

const CE_PANEL_HTML = {
  pick: [
  '<div class="ha-stack-fade ha-ce-fade"><div class="ha-head-row"><p class="ha-muted13">This month’s content</p>',
  '<span class="ha-muted13">Watched · Saved · Shared</span></div><div class="ha-post-body">',
  '<div class="ha-grid3" aria-hidden="true"><div class="ha-tile ha-v-pi ha-tile--m ha-dim">',
  '<img class="ha-tile-media" src="/media/reels/before.webp" alt="" loading="lazy" decoding="async"/>',
  '<span class="ha-tile-pb"><i></i><i></i></span><span class="ha-tile-cap">Before → after</span><span class="ha-tile-sw">',
  '<i></i><i></i><i></i><i></i></span></div><div class="ha-tile ha-v-ci ha-tile--m ha-dim">',
  '<img class="ha-tile-media" src="/media/reels/day.webp" alt="" loading="lazy" decoding="async"/><span class="ha-tile-pb">',
  '<i></i><i></i></span><span class="ha-tile-cap">Day in the life</span><span class="ha-tile-sw"><i></i><i></i><i></i><i>',
  '</i></span></div><div class="ha-tile ha-v-ib ha-tile--m ha-dim">',
  '<img class="ha-tile-media" src="/media/reels/behind.webp" alt="" loading="lazy" decoding="async"/>',
  '<span class="ha-tile-pb"><i></i><i></i></span><span class="ha-tile-cap">Behind the counter</span>',
  '<span class="ha-tile-sw"><i></i><i></i><i></i><i></i></span></div><div class="ha-tile ha-v-ib ha-tile--m ha-dim">',
  '<img class="ha-tile-media" src="/media/reels/myth.webp" alt="" loading="lazy" decoding="async"/>',
  '<span class="ha-tile-pb"><i></i><i></i></span><span class="ha-tile-cap">Myth vs. fact</span><span class="ha-tile-sw"><i>',
  '</i><i></i><i></i><i></i></span></div><div class="ha-tile ha-v-bp ha-tile--m ha-win">',
  '<img class="ha-tile-media" src="/media/reels/meet.webp" alt="" loading="lazy" decoding="async"/>',
  '<span class="ha-tile-pb"><i></i><i></i></span><span class="ha-tile-cap">Meet the team</span><span class="ha-tile-sw"><i>',
  '</i><i></i><i></i><i></i></span><span class="ha-tag ha-ce-pop" style="--d:1.75s">Top pick</span></div>',
  '<div class="ha-tile ha-v-pi ha-tile--m ha-dim">',
  '<img class="ha-tile-media" src="/media/reels/start.webp" alt="" loading="lazy" decoding="async"/>',
  '<span class="ha-tile-pb"><i></i><i></i></span><span class="ha-tile-cap">Start to finish</span><span class="ha-tile-sw">',
  '<i></i><i></i><i></i><i></i></span></div><span class="ha-vf"><i></i><i></i><i></i><i></i></span></div>',
  '<div class="ha-side"><p class="ha-side-label">How people responded</p><div class="ha-bars-group">',
  '<span class="ha-bars-name">Watched</span><span class="ha-track" aria-hidden="true">',
  '<span class="ha-track-fill ha-ce-bar" style="--w:92%;--c:#FF7A59;--d:1.70s"></span></span>',
  '<span class="ha-track" aria-hidden="true"><span class="ha-track-fill ha-ce-bar" style="--w:48%;--c:#4A5690;--d:1.80s">',
  '</span></span></div><div class="ha-bars-group"><span class="ha-bars-name">Saved</span>',
  '<span class="ha-track" aria-hidden="true"><span class="ha-track-fill ha-ce-bar" style="--w:84%;--c:#FF7A59;--d:1.82s">',
  '</span></span><span class="ha-track" aria-hidden="true">',
  '<span class="ha-track-fill ha-ce-bar" style="--w:40%;--c:#4A5690;--d:1.92s"></span></span></div>',
  '<div class="ha-bars-group"><span class="ha-bars-name">Shared</span><span class="ha-track" aria-hidden="true">',
  '<span class="ha-track-fill ha-ce-bar" style="--w:88%;--c:#FF7A59;--d:1.94s"></span></span>',
  '<span class="ha-track" aria-hidden="true"><span class="ha-track-fill ha-ce-bar" style="--w:36%;--c:#4A5690;--d:2.04s">',
  '</span></span></div><p class="ha-legend ha-ce-pop" style="--d:2.1s"><span>',
  '<span class="ha-sq ha-sq-c" aria-hidden="true"></span>Top pick</span><span>',
  '<span class="ha-sq ha-sq-a" aria-hidden="true"></span>Average</span></p>',
  '<p class="ha-muted13">Illustrative example, not measured results</p></div></div></div>',
].join(''),
  push: [
  '<div class="ha-stack-fade ha-ce-fade"><div class="ha-head-row">',
  '<p class="ha-muted13">Your top pick, now running as a Meta ad</p></div><div class="ha-push-area" aria-hidden="true">',
  '<span class="ha-rings"><i class="ha-ring" style="--d:0.6s"></i><i class="ha-ring" style="--d:1.5s"></i>',
  '<i class="ha-ring" style="--d:2.4s"></i></span><div class="ha-phone ha-ce-rise">',
  '<div class="ha-tile ha-v-bp ha-tile--xl">',
  '<video class="ha-tile-media" data-ce-video="" data-ce-poster="/media/reels/ad-dental-poster.webp" src="/media/reels/ad-dental.mp4" poster="/media/reels/ad-dental-poster.webp" muted="" loop="" playsinline="" autoplay="" preload="metadata" aria-hidden="true">',
  '</video><span class="ha-tile-pb"><i></i><i></i></span><span class="ha-tile-cap">Meet the team</span>',
  '<span class="ha-tile-sw"><i></i><i></i><i></i><i></i></span><span class="ha-spon ha-ce-down" style="--d:0.5s"><i></i><i>',
  '</i><span>Sponsored</span></span><span class="ha-cta-bar ha-ce-up" style="--d:0.8s"><span>Book now</span>',
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="ha-arr" aria-hidden="true" focusable="false">',
  '<path d="M5 12h14M13 6l6 6-6 6"></path></svg></span></div></div></div><div class="ha-runs-wrap">',
  '<ul aria-label="Where the ad runs" class="ha-runs"><li class="ha-ce-pop" style="--d:1.05s"><span aria-hidden="true">',
  '</span>Facebook</li><li class="ha-ce-pop" style="--d:1.17s"><span aria-hidden="true"></span>Instagram</li></ul>',
  '<p class="ha-ad-spend ha-ce-pop" style="--d:1.35s">Ad spend: paid by you, directly to Meta</p></div></div>',
].join(''),
  leads: [
  '<div class="ha-stack-fade ha-ce-fade"><div class="ha-head-row">',
  '<p class="ha-muted13">In your CRM: GoHighLevel or HubSpot</p></div><div class="ha-pipe-card ha-ce-rise">',
  '<ol aria-label="Pipeline stages" class="ha-pipe"><li class="ha-pipe-stage">New lead</li>',
  '<li aria-hidden="true" class="ha-pipe-arrow">',
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#AEB6D3" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="ha-arr" aria-hidden="true" focusable="false">',
  '<path d="M5 12h14M13 6l6 6-6 6"></path></svg></li><li class="ha-pipe-stage">Instant reply sent</li>',
  '<li aria-hidden="true" class="ha-pipe-arrow">',
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#AEB6D3" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="ha-arr" aria-hidden="true" focusable="false">',
  '<path d="M5 12h14M13 6l6 6-6 6"></path></svg></li><li class="ha-pipe-stage">Booked</li></ol>',
  '<ul aria-label="New leads" class="ha-leads"><li class="ha-lead ha-ce-drop" style="--d:0.30s">',
  '<span aria-hidden="true" class="ha-av ha-av-b"></span><span aria-hidden="true" class="ha-lead-text">',
  '<span class="ha-lead-l1" style="--w:58%"></span><span class="ha-lead-l2" style="--w:84%"></span></span>',
  '<span class="ha-sent ha-ce-pop" style="--d:0.75s">',
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#2F4BFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">',
  '<path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>Instant reply sent</span></li>',
  '<li class="ha-lead ha-ce-drop" style="--d:0.80s"><span aria-hidden="true" class="ha-av ha-av-c"></span>',
  '<span aria-hidden="true" class="ha-lead-text"><span class="ha-lead-l1" style="--w:46%"></span>',
  '<span class="ha-lead-l2" style="--w:72%"></span></span><span class="ha-sent ha-ce-pop" style="--d:1.25s">',
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#2F4BFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">',
  '<path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>Instant reply sent</span></li>',
  '<li class="ha-lead ha-ce-drop" style="--d:1.30s"><span aria-hidden="true" class="ha-av ha-av-w"></span>',
  '<span aria-hidden="true" class="ha-lead-text"><span class="ha-lead-l1" style="--w:64%"></span>',
  '<span class="ha-lead-l2" style="--w:78%"></span></span><span class="ha-sent ha-ce-pop" style="--d:1.75s">',
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#2F4BFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">',
  '<path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>Instant reply sent</span></li></ul></div>',
  '<div class="ha-reply ha-ce-rise" style="--d:2.05s">',
  '<span class="ha-reply-t">Text and email reply, sent automatically</span>',
  '<span aria-hidden="true" class="ha-reply-l" style="--w:92%"></span>',
  '<span aria-hidden="true" class="ha-reply-l" style="--w:64%"></span></div></div>',
].join(''),
};
// Home page: the Post / Pick / Push / Leads stage (see wordpress/docs/behaviors.md, data gap 1). The Next export only
// has the "post" panel: React renders the other three after a tab is picked. They are emitted here as siblings in
// #ha-ce-stage, each with data-ce-panel and hidden. The markup was rendered once from src/components/home/ContentEngine.tsx
// with react-dom/server (flow = that step, reduced motion off), and the post panel is the exported one.
// The inline display:none is needed because .ha-stack-fade sets display:flex, which overrides the hidden attribute
// (content-engine.js sets style.display as well).
const CE_STAGE_POST_OPEN = '<div class="ha-stack-fade ha-ce-fade">';
function injectContentEnginePanels(mainHtml) {
  const doc = parse(mainHtml, { sourceCodeLocationInfo: true });
  const stage = walk(doc, (n) => attrsOf(n).id === 'ha-ce-stage')[0];
  const kids = stage ? stage.childNodes.filter((n) => n.tagName) : [];
  if (kids.length !== 1 || !classesOf(kids[0]).includes('ha-stack-fade')) {
    throw new Error('home: #ha-ce-stage does not hold exactly the exported post panel');
  }
  const gt = kids[0].sourceCodeLocation.startTag.endOffset - 1;
  const close = stage.sourceCodeLocation.endTag.startOffset;
  if (mainHtml[gt] !== '>' || close < gt) throw new Error('home: unexpected stage markup');
  const panel = (step) => {
    const html = CE_PANEL_HTML[step];
    if (!html.startsWith(CE_STAGE_POST_OPEN)) throw new Error(`home: ${step} panel root changed`);
    return html.replace(CE_STAGE_POST_OPEN, `<div class="ha-stack-fade ha-ce-fade" data-ce-panel="${step}" hidden style="display:none">`);
  };
  return mainHtml.slice(0, gt) + ' data-ce-panel="post"' + mainHtml.slice(gt, close)
    + ['pick', 'push', 'leads'].map(panel).join('') + mainHtml.slice(close);
}

const pages = listSourcePages(OUT_DIR);
const failures = [];
const analyzed = new Map();
for (const p of pages) {
  try {
    const a = analyzePage(fs.readFileSync(p.file, 'utf8'));
    if (p.sourcePath === '/') a.mainHtml = injectContentEnginePanels(a.mainHtml);
    analyzed.set(p.sourcePath, { ...p, ...a });
  } catch (err) {
    failures.push({ sourcePath: p.sourcePath, error: err.message });
  }
}

// Menu order for CPT items: position of the item in its hub page (designed listing order).
const hubOrder = {};
for (const [hub, postType] of Object.entries(CPT_HUBS)) {
  const hubPage = analyzed.get(`/${hub}/`);
  const order = new Map();
  if (hubPage) {
    const re = new RegExp(`href="(/${hub}/[^"/]+/)"`, 'g');
    let m;
    while ((m = re.exec(hubPage.mainHtml))) if (!order.has(m[1])) order.set(m[1], order.size + 1);
  }
  hubOrder[hub] = order;
}

const entries = [];
const oddNotes = [];
for (const page of analyzed.values()) {
  const c = classify(page.sourcePath);
  const seg = page.sourcePath.split('/').filter(Boolean)[0];
  let menuOrder = 0;
  // Blog posts too: their order in the /blog/ hub is the order of the old /blog/feed.xml (same-date ties).
  if (c.postType !== 'page') {
    const found = hubOrder[seg]?.get(page.sourcePath);
    if (found) menuOrder = found;
    else { menuOrder = 1000; oddNotes.push(`${page.sourcePath}: not listed on /${seg}/ hub, menu_order 1000`); }
  }
  const entry = {
    source_path: page.sourcePath,
    post_type: c.postType,
    slug: c.slug,
    parent: c.parent,
    status: 'publish',
    menu_order: menuOrder,
    title: page.postTitle,
    content: `<!-- wp:html -->\n${page.mainHtml}\n<!-- /wp:html -->`,
    excerpt: null,
    post_date: null,
    post_modified: null,
    depth: depthOf(page.sourcePath),
    meta: {
      _ttl_source_path: page.sourcePath,
      _ttl_seo_title: page.seoTitle,
      _ttl_seo_description: page.description,
      _ttl_canonical: page.canonical,
      _ttl_robots: page.robots,
      _ttl_head_meta: JSON.stringify(page.headMeta),
      _ttl_jsonld: JSON.stringify(page.jsonldOutsideMain),
      _ttl_html_class: page.htmlClass,
      _ttl_body_class: page.bodyClass,
      _ttl_shell: page.shell,
    },
  };
  if (c.postType === 'post') {
    entry.excerpt = page.description;
    const article = page.jsonld.map((b) => { try { return JSON.parse(b); } catch { return null; } })
      .find((o) => o && /^(Blog)?Posting$|^Article$/.test(o['@type'] || ''));
    const pub = article?.datePublished, mod = article?.dateModified || pub;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pub || '')) oddNotes.push(`${page.sourcePath}: no datePublished in JSON-LD`);
    else {
      entry.post_date = `${pub} 00:00:00`;
      entry.post_modified = `${mod} 00:00:00`;
    }
  }
  if (page.hasSuffix === false) oddNotes.push(`${page.sourcePath}: <title> has no " | TrustedTechLeader" suffix, title is the full <title>`);
  if (!page.description) oddNotes.push(`${page.sourcePath}: empty meta description`);
  if (!page.canonical) oddNotes.push(`${page.sourcePath}: no canonical link`);
  if (page.bodyExtras.length) oddNotes.push(`${page.sourcePath}: body content outside shell: ${page.bodyExtras.join(', ')}`);
  if (page.jsonldCounts.head || page.jsonldCounts.body) oddNotes.push(`${page.sourcePath}: JSON-LD outside main ${JSON.stringify(page.jsonldCounts)}`);
  entries.push(entry);
}

// Placeholder parents referenced but not built (notipad, video-assets): draft so they are not public.
const have = new Set(entries.map((e) => e.source_path));
for (const e of [...entries]) {
  if (!e.parent || have.has(e.parent)) continue;
  have.add(e.parent);
  const seg = e.parent.split('/').filter(Boolean)[0];
  const title = seg.replace(/-/g, ' ').replace(/^./, (ch) => ch.toUpperCase());
  entries.push({
    source_path: e.parent, post_type: 'page', slug: seg, parent: null, status: 'draft', menu_order: 0,
    title, content: '', excerpt: null, post_date: null, post_modified: null, depth: depthOf(e.parent),
    placeholder: true,
    meta: {
      _ttl_source_path: e.parent, _ttl_seo_title: '', _ttl_seo_description: '', _ttl_canonical: '', _ttl_robots: '',
      _ttl_head_meta: '[]', _ttl_jsonld: '[]', _ttl_html_class: '', _ttl_body_class: '', _ttl_shell: 'default',
    },
  });
  oddNotes.push(`${e.parent}: not in out/, created as draft placeholder parent`);
}

// Consistency checks across pages.
const countBy = (arr, fn) => arr.reduce((m, x) => ((m[fn(x)] = (m[fn(x)] || 0) + 1), m), {});
const realEntries = entries.filter((e) => !e.placeholder);
const headerVariants = countBy(realEntries.filter((e) => analyzed.get(e.source_path).shell === 'default'), (e) => analyzed.get(e.source_path).headerSignature);
const majorityHeader = Object.entries(headerVariants).sort((a, b) => b[1] - a[1])[0]?.[0];
for (const e of realEntries) {
  const a = analyzed.get(e.source_path);
  if (a.shell === 'default' && a.headerSignature !== majorityHeader) oddNotes.push(`${e.source_path}: shell markup differs from majority (after removing aria-current)`);
}
const rawMarkers = pages.filter((p) => analyzed.get(p.sourcePath) && /<!--\s*\/?\s*wp:/i.test(analyzed.get(p.sourcePath).mainHtml));
const commentCloseCount = [...analyzed.values()].filter((a) => a.mainHtml.includes('-->')).length;

entries.sort((a, b) => a.depth - b.depth || a.source_path.localeCompare(b.source_path));
entries.forEach((e) => delete e.depth);
// parents-before-children holds because depth increases and every parent is at a smaller depth
for (const [i, e] of entries.entries()) {
  if (e.parent) {
    const pi = entries.findIndex((x) => x.source_path === e.parent);
    if (pi < 0 || pi > i) failures.push({ sourcePath: e.source_path, error: `parent ${e.parent} not before child` });
  }
}

if (rawMarkers.length) failures.push(...rawMarkers.map((p) => ({ sourcePath: p.sourcePath, error: 'main contains <!-- wp: block delimiter text' })));

if (failures.length) {
  console.error('FAILED pages (nothing written):');
  for (const f of failures) console.error(`  ${f.sourcePath}: ${f.error}`);
  process.exit(1);
}

fs.writeFileSync(path.join(WRITE_DIR, 'content.json'), JSON.stringify(entries, null, 2) + '\n', 'utf8');

// Shell reference for the theme (exact source markup around <main>, aria-current removed from the default one).
const shellsByPath = {};
for (const e of realEntries) {
  const a = analyzed.get(e.source_path);
  shellsByPath[e.source_path] = { shell: a.shell, activeNav: a.activeNav };
}
const firstOf = (shell) => realEntries.map((e) => analyzed.get(e.source_path)).find((a) => a.shell === shell);
const defaultRef = realEntries.map((e) => analyzed.get(e.source_path)).find((a) => a.shell === 'default' && a.headerSignature === majorityHeader);
const bookingRef = firstOf('booking');
fs.writeFileSync(path.join(WRITE_DIR, 'shells.json'), JSON.stringify({
  note: 'Exact source markup around <main> per shell. Theme must reproduce these (default: header/nav with the active link carrying aria-current="page" as in activeNav; booking: BookingShell wrapper, no footer; bare: nothing).',
  default: { before: defaultRef.before.replace(/ aria-current="page"/g, ''), after: defaultRef.after },
  booking: { before: bookingRef.before, after: bookingRef.after },
  bare: { before: '', after: '' },
  chatLauncherOutsideMain: analyzed.get('/')?.chatWidgetSnippet ?? null,
  pages: shellsByPath,
}, null, 2) + '\n', 'utf8');

// ---- Summary ----
const byType = countBy(entries, (e) => e.post_type);
const byStatus = countBy(entries, (e) => e.status);
const byShell = countBy(realEntries, (e) => analyzed.get(e.source_path).shell);
const pad = (s, n) => String(s).padEnd(n);
console.log(`Source pages read: ${pages.length} (404 and _not-found skipped)`);
console.log(`Entries written: ${entries.length} (${realEntries.length} from out/, ${entries.length - realEntries.length} placeholder parents)\n`);
console.log(pad('post_type', 14) + pad('count', 8) + 'status');
for (const t of Object.keys(byType)) {
  const st = countBy(entries.filter((e) => e.post_type === t), (e) => e.status);
  console.log(pad(t, 14) + pad(byType[t], 8) + Object.entries(st).map(([k, v]) => `${k}=${v}`).join(' '));
}
console.log(`\nShell counts: ${JSON.stringify(byShell)}`);
console.log(`Entries by status: ${JSON.stringify(byStatus)}`);
console.log(`Pages whose main contains "-->": ${commentCloseCount} (harmless: Next Suspense/React comments, no "<!-- wp:" delimiters found)`);
console.log(`Pages with block-delimiter text in main: ${rawMarkers.length}`);
console.log(`Default-shell markup variants (header, mobile menu, footer; aria-current removed): ${Object.keys(headerVariants).length} variant(s), majority on ${Object.values(headerVariants).sort((a,b)=>b-a)[0]} pages`);
console.log(`\nNotes (${oddNotes.length}):`);
for (const n of oddNotes) console.log(`  - ${n}`);
console.log(`\nWrote ${path.join(WRITE_DIR, 'content.json')}`);
console.log(`Wrote ${path.join(WRITE_DIR, 'shells.json')}`);
