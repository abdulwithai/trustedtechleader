#!/usr/bin/env node
/**
 * One-time helper: obtains a Google refresh token for the owner's calendar.
 * Usage: npm run auth   (needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in booking-server/.env)
 *
 * Uses the loopback flow for Desktop OAuth clients: a temporary server on 127.0.0.1 receives the code.
 * Prints the refresh token once. Copy it into .env and do not share it.
 */
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const envFile = resolve(here, '..', '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
if (!clientId || !clientSecret) {
  console.error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in booking-server/.env first (see README.md).');
  process.exit(1);
}

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.freebusy',
];
const TIMEOUT_MS = 5 * 60_000;
const state = randomBytes(16).toString('base64url');

/** @param {string} text */
const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** @param {http.ServerResponse} res @param {number} status @param {string} message */
function page(res, status, message) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta charset="utf-8"><title>Google authorization</title><p>${escapeHtml(message)}</p>`);
}

/**
 * @param {string} code
 * @param {string} redirectUri
 */
async function exchangeCode(code, redirectUri) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Token exchange failed (HTTP ${res.status}: ${json.error ?? 'unknown error'})`);
  return json;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname !== '/oauth2callback') {
    page(res, 404, 'Not found.');
    return;
  }
  if (url.searchParams.get('state') !== state) {
    page(res, 400, 'State mismatch. Run npm run auth again.');
    console.error('State mismatch on callback; aborting.');
    finish(1);
    return;
  }
  const error = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  if (error || !code) {
    page(res, 400, `Authorization was not granted (${error ?? 'no code'}).`);
    console.error(`Authorization was not granted: ${error ?? 'no code returned'}`);
    finish(1);
    return;
  }
  try {
    const tokens = await exchangeCode(code, redirectUri);
    if (!tokens.refresh_token) {
      page(res, 400, 'Google did not return a refresh token.');
      console.error(
        'Google returned no refresh token. Remove the app at https://myaccount.google.com/permissions and run npm run auth again.',
      );
      finish(1);
      return;
    }
    page(res, 200, 'Done. You can close this tab and return to the terminal.');
    console.log('\nRefresh token obtained. Add this line to booking-server/.env (keep it secret):\n');
    console.log(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`);
    console.log('Make sure the OAuth consent screen is "In production", otherwise the token expires after 7 days.');
    finish(0);
  } catch (err) {
    page(res, 500, 'Token exchange failed. See the terminal.');
    console.error(err instanceof Error ? err.message : String(err));
    finish(1);
  }
});

/** @param {number} code */
function finish(code) {
  server.close();
  setTimeout(() => process.exit(code), 200);
}

let redirectUri = '';
server.listen(0, '127.0.0.1', () => {
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state,
  }).toString();
  console.log('Open this URL in your browser and approve access with the owner Google account:\n');
  console.log(auth.href);
  console.log(`\nWaiting for the redirect on ${redirectUri} (timeout 5 minutes)...`);
});

setTimeout(() => {
  console.error('Timed out waiting for authorization.');
  process.exit(1);
}, TIMEOUT_MS).unref();
