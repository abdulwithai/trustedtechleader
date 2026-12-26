// Tells Bing and the other IndexNow engines which pages changed. Run only after the new site is live:
//   node site/indexnow.mjs          shows what would be sent
//   node site/indexnow.mjs --send   sends it
import fs from 'node:fs';

const cfg = JSON.parse(fs.readFileSync(new URL('./site.config.json', import.meta.url), 'utf8'));
const key = 'a3c0fc53926cfb6e6b324a660dacefaa'; // public by design: the same value is served at /<key>.txt
const map = fs.readFileSync(new URL('../dist/sitemap.xml', import.meta.url), 'utf8');
const urlList = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
console.log(`${urlList.length} pages`);
if (process.argv.includes('--send')) {
  const r = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(cfg.url).host, key, keyLocation: `${cfg.url}/${key}.txt`, urlList }),
  });
  console.log(`IndexNow answered ${r.status} (200 or 202 means accepted)`);
} else console.log('Nothing sent. Add --send when the new site is live.');
