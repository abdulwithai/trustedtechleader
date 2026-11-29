#!/usr/bin/env node
/*
 * Submit site URLs to IndexNow (Bing, Copilot and other IndexNow engines).
 *
 * The key file public/<KEY>.txt must exist on the live site at keyLocation
 * (it is copied into out/ by `next build`).
 *
 * Usage:
 *   npm run indexnow                  # submit every <loc> in public/sitemap.xml
 *   npm run indexnow -- --from-out    # read out/sitemap.xml instead (after a build)
 *   npm run indexnow -- --dry-run     # show payload size and first 3 URLs, send nothing
 *
 * Run after each deploy. No dependencies (Node 18+ for global fetch).
 */

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY = 'a3c0fc53926cfb6e6b324a660dacefaa'; // must match public/<KEY>.txt
const HOST = 'trustedtechleader.com';
const KEY_LOCATION = `https://${HOST}/${KEY}.txt`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_URLS_PER_REQUEST = 10000;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const fromOut = args.has('--from-out');

function decodeXml(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

async function readUrls(sitemapPath) {
  const xml = await readFile(sitemapPath, 'utf8');
  const urls = [];
  for (const m of xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)) {
    urls.push(decodeXml(m[1]));
  }
  return [...new Set(urls)];
}

async function main() {
  const sitemapPath = resolve(root, fromOut ? 'out/sitemap.xml' : 'public/sitemap.xml');
  if (!existsSync(sitemapPath)) {
    console.error(`Sitemap not found: ${sitemapPath}${fromOut ? ' (run npm run build first)' : ''}`);
    process.exit(1);
  }

  const keyFile = resolve(root, fromOut ? `out/${KEY}.txt` : `public/${KEY}.txt`);
  if (!existsSync(keyFile)) {
    console.error(`Key file missing: ${keyFile}. IndexNow will reject the submission.`);
    process.exit(1);
  }

  const urls = await readUrls(sitemapPath);
  const bad = urls.filter((u) => !u.startsWith(`https://${HOST}/`));
  if (bad.length) {
    console.error(`URLs outside https://${HOST}/ found, refusing to submit:\n  ${bad.join('\n  ')}`);
    process.exit(1);
  }
  if (urls.length === 0) {
    console.error(`No <loc> URLs found in ${sitemapPath}`);
    process.exit(1);
  }

  const batches = [];
  for (let i = 0; i < urls.length; i += MAX_URLS_PER_REQUEST) {
    batches.push(urls.slice(i, i + MAX_URLS_PER_REQUEST));
  }

  console.log(`Sitemap: ${sitemapPath}`);
  console.log(`URLs: ${urls.length} (${batches.length} request${batches.length > 1 ? 's' : ''})`);

  for (const [i, urlList] of batches.entries()) {
    const payload = { host: HOST, key: KEY, keyLocation: KEY_LOCATION, urlList };
    const body = JSON.stringify(payload);
    const size = Buffer.byteLength(body, 'utf8');

    if (dryRun) {
      console.log(`[dry-run] request ${i + 1}: POST ${ENDPOINT}`);
      console.log(`[dry-run] payload size: ${size} bytes, ${urlList.length} URLs`);
      console.log('[dry-run] first 3 URLs:');
      for (const u of urlList.slice(0, 3)) console.log(`  ${u}`);
      console.log('[dry-run] nothing was sent.');
      continue;
    }

    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body,
    });
    const text = (await res.text()).trim();
    console.log(`request ${i + 1}: HTTP ${res.status} ${res.statusText} (${urlList.length} URLs, ${size} bytes)`);
    if (text) console.log(`response: ${text.slice(0, 500)}`);
    // 200 and 202 both mean accepted; 429 and 5xx should be retried later.
    if (!res.ok) process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
