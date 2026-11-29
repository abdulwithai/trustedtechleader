// `npm run dev`: starts the Next dev server, the local social helper (admin -> Social tab) and,
// when its dependencies are installed, the booking server (/book/) together.
// Usage: node scripts/dev.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOOKING_DIR = path.join(ROOT, 'booking-server');
const BOOKING_URL = 'http://localhost:9300/api/booking';

const helper = spawn(process.execPath, ['scripts/social-server.mjs'], { cwd: ROOT, stdio: 'inherit' });

let booking = null;
if (fs.existsSync(path.join(BOOKING_DIR, 'node_modules'))) {
  // Local defaults so the dev site (localhost:9100) may call the booking server and manage links
  // point at localhost. Values from the shell or booking-server/.env still win.
  const localEnv = {
    ALLOWED_ORIGINS: 'http://localhost:9100,http://127.0.0.1:9100',
    PUBLIC_SITE_URL: 'http://localhost:9100',
  };
  const envFile = path.join(BOOKING_DIR, '.env');
  const fileVars = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const bookingEnv = { ...process.env };
  for (const [key, value] of Object.entries(localEnv)) {
    if (!bookingEnv[key] && !new RegExp(`^\\s*${key}\\s*=\\s*\\S`, 'm').test(fileVars)) bookingEnv[key] = value;
  }
  booking = spawn(process.execPath, ['src/server.mjs'], { cwd: BOOKING_DIR, stdio: 'inherit', env: bookingEnv });
} else {
  console.log('[dev] booking server skipped: run "npm install" in booking-server/ to enable /book/ locally.');
}

const next = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', '9100'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, NEXT_PUBLIC_BOOKING_API: process.env.NEXT_PUBLIC_BOOKING_API || BOOKING_URL },
});

// Ctrl+C (or Next exiting) stops the helper and the booking server too.
const stop = () => {
  if (helper.exitCode === null) helper.kill();
  if (booking && booking.exitCode === null) booking.kill();
};
next.on('exit', (code) => { stop(); process.exit(code ?? 0); });
process.on('SIGINT', stop);
process.on('SIGTERM', () => { stop(); next.kill(); });
