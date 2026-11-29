// `npm start`: serves the static export in out/ (run `npm run build` first) like production does,
// and forwards /api/booking/* to the booking server (booking-server/), which it starts too.
// Usage: node scripts/start.mjs   (env PORT overrides 9100, BOOKING_PORT overrides 9300)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'out');
const BOOKING_DIR = path.join(ROOT, 'booking-server');
const PORT = Number(process.env.PORT) || 9100;
const BOOKING_PORT = Number(process.env.BOOKING_PORT) || 9300;
const ORIGIN = `http://localhost:${PORT}`;

if (!fs.existsSync(path.join(OUT, 'index.html'))) {
  console.error('[start] out/ is missing. Run "npm run build" first.');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp4': 'video/mp4',
  '.webm': 'video/webm', '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf',
};

// Start the booking server with local defaults; booking-server/.env and the shell still win.
let booking = null;
if (fs.existsSync(path.join(BOOKING_DIR, 'node_modules'))) {
  const envFile = path.join(BOOKING_DIR, '.env');
  const fileVars = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const env = { ...process.env, PORT: String(BOOKING_PORT) };
  const local = { ALLOWED_ORIGINS: `${ORIGIN},http://127.0.0.1:${PORT}`, PUBLIC_SITE_URL: ORIGIN };
  for (const [key, value] of Object.entries(local)) {
    if (!process.env[key] && !new RegExp(`^\\s*${key}\\s*=\\s*\\S`, 'm').test(fileVars)) env[key] = value;
  }
  booking = spawn(process.execPath, ['src/server.mjs'], { cwd: BOOKING_DIR, stdio: 'inherit', env });
} else {
  console.log('[start] booking server skipped: run "npm install" in booking-server/ to enable /book/.');
}

function resolveFile(urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  const full = path.normalize(path.join(OUT, rel));
  if (full !== OUT && !full.startsWith(OUT + path.sep)) return null;
  for (const candidate of [full, path.join(full, 'index.html'), `${full}.html`]) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {}
  }
  return null;
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/booking')) {
    const proxied = http.request(
      { host: '127.0.0.1', port: BOOKING_PORT, method: req.method, path: req.url, headers: { ...req.headers, host: `127.0.0.1:${BOOKING_PORT}`, 'x-forwarded-for': req.socket.remoteAddress } },
      (upstream) => {
        res.writeHead(upstream.statusCode, upstream.headers);
        upstream.pipe(res);
      },
    );
    proxied.on('error', () => {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('Booking server is not running');
    });
    req.pipe(proxied);
    return;
  }

  const pathname = req.url.split('?')[0];
  // Same trailing-slash rule as the static export: /book -> /book/
  if (!path.extname(pathname) && !pathname.endsWith('/') && resolveFile(`${pathname}/`)) {
    res.writeHead(308, { location: `${pathname}/${req.url.slice(pathname.length)}` });
    res.end();
    return;
  }
  const file = resolveFile(req.url);
  if (file) {
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
    return;
  }
  res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(OUT, '404.html')).on('error', () => res.end('Not found')).pipe(res);
});

server.on('error', (err) => {
  console.error(`[start] cannot listen on ${PORT}: ${err.message}`);
  if (booking && booking.exitCode === null) booking.kill();
  process.exit(1);
});
server.listen(PORT, () => console.log(`[start] site: ${ORIGIN}  (booking API on 127.0.0.1:${BOOKING_PORT})`));

const stop = () => {
  if (booking && booking.exitCode === null) booking.kill();
  server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
