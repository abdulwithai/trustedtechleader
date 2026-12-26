// Shows the built site on this computer: node site/serve.mjs [--preview] [port]
// Requests to /api/booking/ go to the booking server on port 9300, as on the live server.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(ROOT, process.argv.includes('--preview') ? 'dist-preview' : 'dist');
const port = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 9100);
// The same security headers as the live server, so a blocked script shows up here first.
const HEADERS = Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'deploy/nginx/ttl-headers.conf'), 'utf8').matchAll(/^add_header (\S+) "(.*)" always;/gm)].map((m) => [m[1], m[2]]).filter(([k]) => k !== 'Strict-Transport-Security'));
const MOVED = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/content/services.json'), 'utf8')).filter((s) => s.retired).map((s) => [`/services/${s.slug}/`, s.retired]));
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', xml: 'application/xml', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', mp4: 'video/mp4' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/booking')) {
    const up = http.request({ host: '127.0.0.1', port: 9300, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end('{"error":"booking_server_off"}'); });
    return req.pipe(up);
  }
  for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
  const moved = MOVED[url.pathname.replace(/\/?$/, '/')];
  if (moved) { res.writeHead(301, { Location: moved }); return res.end(); }
  let f = path.join(dir, decodeURIComponent(url.pathname)), code = 200;
  if (!f.startsWith(dir)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!url.pathname.endsWith('/')) { res.writeHead(301, { Location: url.pathname + '/' }); return res.end(); }
    f = path.join(f, 'index.html');
  }
  if (!fs.existsSync(f)) { f = path.join(dir, '404.html'); code = 404; }
  // The build empties the folder for a second or two. Ask the browser to try again instead of stopping.
  if (!fs.existsSync(f)) { res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '2' }); return res.end('<meta http-equiv="refresh" content="2"><p>The site is being rebuilt. This page reloads by itself.</p>'); }
  const body = fs.readFileSync(f), type = TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream', range = req.headers.range?.match(/bytes=(\d+)-(\d*)/);
  if (range) { const a = +range[1], b = range[2] ? +range[2] : body.length - 1; res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${body.length}`, 'Accept-Ranges': 'bytes' }); return res.end(body.subarray(a, b + 1)); }
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
