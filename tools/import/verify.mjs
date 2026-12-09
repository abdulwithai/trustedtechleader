// Compares the running WordPress site with the Next.js build in out/.
// Usage: node verify.mjs [baseUrl=http://localhost:9200] [--out <dir>] [--concurrency 6]
// Exit code 0 when every page passes, 1 otherwise.
import fs from 'node:fs';
import { parse } from 'parse5';
import { DEFAULT_OUT_DIR, listSourcePages, analyzePage, walk, attrsOf, textOf, sliceOf } from './lib.mjs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const BASE = (positional[0] || 'http://localhost:9200').replace(/\/+$/, '');
const OUT_DIR = path.resolve(flag('--out', DEFAULT_OUT_DIR));
const CONCURRENCY = Number(flag('--concurrency', 6));
const TIMEOUT_MS = 20000;

const normalizeWs = (s) => s.replace(/>\s+</g, '><').trim();
const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const canon = (v) => JSON.stringify(sortKeys(v));

// The home page's content-engine stage carries the Pick / Push / Leads panels and a data-ce-panel="post" attribute
// that the export does not have (extract.mjs injects them). Remove those so main is compared with the export.
function stripInjectedPanels(mainHtml) {
  const doc = parse(mainHtml, { sourceCodeLocationInfo: true });
  const injected = walk(doc, (n) => {
    const v = attrsOf(n)['data-ce-panel'];
    return v !== undefined && v !== 'post';
  });
  let out = mainHtml;
  for (const n of injected.sort((a, b) => b.sourceCodeLocation.startOffset - a.sourceCodeLocation.startOffset)) {
    out = out.slice(0, n.sourceCodeLocation.startOffset) + out.slice(n.sourceCodeLocation.endOffset);
  }
  return out.replace(' data-ce-panel="post"', '');
}

// Facts from a rendered HTML document, using the same extraction as the source side.
function renderedFacts(html) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const head = walk(doc, (n) => n.tagName === 'head')[0];
  const mains = walk(doc, (n) => n.tagName === 'main');
  const titleEl = head ? walk(head, (n) => n.tagName === 'title')[0] : null;
  const metas = walk(doc, (n) => n.tagName === 'meta');
  const links = walk(doc, (n) => n.tagName === 'link');
  const metaContent = (name) => { const m = metas.find((x) => attrsOf(x).name === name); return m ? attrsOf(m).content ?? '' : ''; };
  const canonicalEl = links.find((l) => (attrsOf(l).rel || '').split(/\s+/).includes('canonical'));
  const og = metas.map((m) => attrsOf(m)).filter((a) => /^(og|twitter):/.test(a.property || a.name || ''))
    .map((a) => canon(a));
  const ld = walk(doc, (n) => n.tagName === 'script' && attrsOf(n).type === 'application/ld+json').map((s) => textOf(s));
  return {
    main: mains.length === 1 ? stripInjectedPanels(sliceOf(html, mains[0])) : null,
    mainCount: mains.length,
    title: titleEl ? textOf(titleEl) : null,
    description: metaContent('description'),
    canonical: canonicalEl ? attrsOf(canonicalEl).href ?? '' : '',
    robots: metaContent('robots'),
    og: [...new Set(og)].sort(),
    jsonld: ld,
  };
}

function compareOne(expected, actual, status) {
  const checks = {};
  checks.http200 = status === 200;
  if (!actual) return { checks, failures: ['no document'] };
  const failures = [];
  checks.main = actual.main !== null && normalizeWs(actual.main) === normalizeWs(expected.mainHtml);
  if (!checks.main) failures.push(actual.main === null ? `main count ${actual.mainCount}` : 'main differs');
  const meta = {
    title: actual.title === expected.seoTitle,
    description: actual.description === expected.description,
    canonical: actual.canonical === expected.canonical,
    robots: actual.robots === expected.robots,
    og_twitter: canon(actual.og) === canon(expected.og),
    jsonld: canon(actual.jsonld.map((b) => { try { return JSON.parse(b); } catch { return b; } }))
      === canon(expected.jsonld.map((b) => { try { return JSON.parse(b); } catch { return b; } })),
  };
  for (const [k, ok] of Object.entries(meta)) { checks[k] = ok; if (!ok) failures.push(`${k} differs`); }
  return { checks, failures };
}

async function fetchText(url) {
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = res.status === 200 ? await res.text() : '';
  return { status: res.status, body };
}

const pages = listSourcePages(OUT_DIR);
const expectedByPath = new Map();
for (const p of pages) {
  const html = fs.readFileSync(p.file, 'utf8');
  const a = analyzePage(html);
  expectedByPath.set(p.sourcePath, {
    mainHtml: a.mainHtml,
    seoTitle: a.seoTitle,
    description: a.description,
    canonical: a.canonical,
    robots: a.robots,
    og: [...new Set(a.headMeta.filter((m) => /^(og|twitter):/.test(m.attrs.property || m.attrs.name || '')).map((m) => canon(m.attrs)))].sort(),
    jsonld: a.jsonld,
  });
}
// The og/twitter set on the source side was built from headMeta; the rendered side keeps the same key format.
const rows = [];
let next = 0;
async function worker() {
  while (next < pages.length) {
    const p = pages[next++];
    const exp = expectedByPath.get(p.sourcePath);
    try {
      const res = await fetchText(`${BASE}${p.sourcePath}`);
      const actual = res.status === 200 ? renderedFacts(res.body) : null;
      const { checks, failures } = compareOne(exp, actual, res.status);
      rows.push({ path: p.sourcePath, pass: failures.length === 0 && checks.http200, checks, failures });
    } catch (err) {
      rows.push({ path: p.sourcePath, pass: false, checks: {}, failures: [`request failed: ${err.cause?.code || err.message}`] });
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
rows.sort((a, b) => a.path.localeCompare(b.path));

// Unknown URL must be 404.
const probe = `${BASE}/__ttl_verify_missing_${Date.now()}/`;
let unknownOk = false, unknownStatus = 'error';
try { const r = await fetch(probe, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) }); unknownStatus = r.status; unknownOk = r.status === 404; } catch (e) { unknownStatus = e.cause?.code || e.message; }

// Placeholder parents must not be publicly served (draft pages return 404 to anonymous visitors).
const placeholders = ['/notipad/', '/video-assets/'];
const placeholderRows = [];
for (const ph of placeholders) {
  try { const r = await fetch(`${BASE}${ph}`, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) }); placeholderRows.push({ path: ph, status: r.status, pass: r.status !== 200 }); }
  catch (e) { placeholderRows.push({ path: ph, status: e.cause?.code || e.message, pass: false }); }
}

const CHECKS = ['http200', 'main', 'title', 'description', 'canonical', 'robots', 'og_twitter', 'jsonld'];
const pad = (s, n) => String(s).padEnd(n);
const mark = (v) => (v === undefined ? '-' : v ? 'ok' : 'FAIL');
console.log(`Base URL: ${BASE}   pages: ${rows.length}\n`);
console.log(pad('path', 46) + CHECKS.map((c) => pad(c, 11)).join('') + 'result');
for (const r of rows) {
  console.log(pad(r.path, 46) + CHECKS.map((c) => pad(mark(r.checks[c]), 11)).join('') + (r.pass ? 'PASS' : 'FAIL'));
}
const passed = rows.filter((r) => r.pass).length;
const failedRows = rows.filter((r) => !r.pass);
if (failedRows.length) {
  console.log('\nFailure details:');
  for (const r of failedRows) console.log(`  ${r.path}: ${r.failures.join('; ') || 'unknown'}`);
}
console.log(`\nUnknown path ${probe.replace(BASE, '')} -> HTTP ${unknownStatus} ${unknownOk ? 'PASS' : 'FAIL'}`);
for (const p of placeholderRows) console.log(`Placeholder parent ${p.path} -> HTTP ${p.status} ${p.pass ? 'PASS (not public)' : 'FAIL (publicly served)'}`);
console.log(`\nPages: ${passed}/${rows.length} PASS`);
const allPass = failedRows.length === 0 && unknownOk && placeholderRows.every((p) => p.pass);
console.log(allPass ? 'OVERALL: PASS' : 'OVERALL: FAIL');
process.exit(allPass ? 0 : 1);
