// Page texts that can be changed without touching program files: site/content/page-texts.json.
// Per address: title and description for any page; eyebrow, h1 and lead for the pages built from site/industries/.
import fs from 'node:fs';

const KEYS = ['title', 'description', 'eyebrow', 'h1', 'lead'];
export const PAGE_TEXTS = JSON.parse(fs.readFileSync(new URL('./content/page-texts.json', import.meta.url), 'utf8'));
const used = new Set();

for (const [url, texts] of Object.entries(PAGE_TEXTS)) {
  for (const [key, value] of Object.entries(texts)) {
    if (!KEYS.includes(key)) throw new Error(`page-texts.json ${url}: "${key}" is not one of ${KEYS.join(', ')}`);
    if (typeof value !== 'string' || !value.trim() || /[<>]/.test(value)) throw new Error(`page-texts.json ${url}: "${key}" must be plain text, without < or >`);
  }
}

/** The changed texts of one page, {} if none. */
export function textsFor(url, ...keys) {
  const found = PAGE_TEXTS[url] ?? {};
  return Object.fromEntries(keys.filter((k) => k in found).map((k) => { used.add(url + ' ' + k); return [k, found[k]]; }));
}

/** An entry that changed nothing is a mistake: a wrong address, or a key that page does not take. */
export function checkAllUsed() {
  const unused = Object.entries(PAGE_TEXTS).flatMap(([url, t]) => Object.keys(t).map((k) => url + ' ' + k)).filter((x) => !used.has(x));
  if (unused.length) throw new Error('page-texts.json has entries that changed nothing: ' + unused.join(', '));
}
