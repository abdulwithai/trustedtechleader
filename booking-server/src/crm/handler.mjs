import { callLabel } from '../call-types.mjs';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiError } from '../errors.mjs';
import { clientIp } from '../client-ip.mjs';
import { errorText } from '../logger.mjs';
import { createLoginThrottle, createSessions, DEFAULT_SESSION_TTL_MS, verifyPassword } from './auth.mjs';

/**
 * CRM HTTP handler, mounted under /crm. Returns false for paths outside /crm so the caller can continue routing.
 * Served by the same Node process as the booking API; nginx maps the CRM host onto /crm/.
 */

export const CRM_PREFIX = '/crm';
const COOKIE_NAME = 'ttl_crm';
const BODY_MAX_BYTES = 64 * 1024;
const PASSWORD_MAX = 1024;
const CSRF_HEADER = 'x-crm-request';
const LEAD_ID = '([A-Za-z0-9-]{1,80})';
const DEFAULT_UI_DIR = fileURLToPath(new URL('../../crm-ui/', import.meta.url));
const NOOP_LOG = { debug() {}, info() {}, warn() {}, error() {} };

const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cache-control': 'no-store',
};

/** Static files served from uiDir. Anything not listed here is a 404, so there is no path traversal surface. */
const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/assets/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/assets/app.css': ['app.css', 'text/css; charset=utf-8'],
  // Brand and icons. Public (no login), like the stylesheet, so the browser can fetch them before sign-in.
  '/favicon.ico': ['favicon.ico', 'image/x-icon'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
  '/assets/ttl-mark.svg': ['ttl-mark.svg', 'image/svg+xml'],
};
/** Feature UI scripts (see uiScripts): lowercase letters and hyphens only, so no path can be built from them. */
const UI_SCRIPT_RE = /^[a-z-]+\.js$/;
const CRM_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

const UTC_TEXT = (/** @type {number} */ ms) => {
  if (!Number.isFinite(ms)) return 'an unknown time';
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
};

/**
 * A "\nMeeting: <url>" line for a timeline entry, or '' when the value is not an https URL. The URL is normalised
 * by the URL parser, so control characters cannot add lines.
 * @param {unknown} value
 */
function httpsLinkLine(value) {
  if (typeof value !== 'string' || value.trim() === '') return '';
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' ? `\nMeeting: ${url.href}` : '';
  } catch {
    return '';
  }
}

/**
 * Maps a booking notification to a CRM timeline event.
 * @param {'booked' | 'rescheduled' | 'cancelled'} kind
 * @param {{ name?: string, email: string, company?: string, website?: string, need?: string, startMs?: number, timezone?: string, source?: object, reason?: string, previousStartMs?: number, meetLink?: string | null }} data
 */
export function crmEventFromBooking(kind, data = /** @type {any} */ ({})) {
  const base = { email: data.email, name: data.name, company: data.company, website: data.website, source: data.source };
  // Booked and rescheduled timeline entries show the meeting link when it is an https URL (never any other scheme).
  const meeting = httpsLinkLine(data.meetLink);
  if (kind === 'booked') {
    const need = String(data.need ?? '').trim();
    return {
      ...base,
      type: 'booking.booked',
      text: `Booked ${callLabel(data.type)} for ${UTC_TEXT(data.startMs)}${need ? `\nNeed: ${need}` : ''}${meeting}`,
      data: { startMs: data.startMs, timezone: data.timezone },
    };
  }
  if (kind === 'rescheduled') {
    return {
      ...base,
      type: 'booking.rescheduled',
      text: `Rescheduled ${callLabel(data.type)} from ${UTC_TEXT(data.previousStartMs)} to ${UTC_TEXT(data.startMs)}${meeting}`,
      data: { startMs: data.startMs, previousStartMs: data.previousStartMs, timezone: data.timezone },
    };
  }
  if (kind === 'cancelled') {
    const reason = String(data.reason ?? '').trim();
    return {
      ...base,
      type: 'booking.cancelled',
      text: `Cancelled ${callLabel(data.type)} for ${UTC_TEXT(data.startMs)}${reason ? `. Reason: ${reason}` : ''}`,
      data: { startMs: data.startMs },
    };
  }
  throw new Error(`Unknown booking event kind: ${kind}`);
}

/**
 * Maps a contact form submission (validateContactInput output) to a CRM timeline event.
 * @param {{ name: string, email: string, phone?: string, company?: string, message: string, source?: object }} data
 */
export function crmEventFromContact(data = /** @type {any} */ ({})) {
  return {
    email: data.email,
    name: data.name,
    phone: data.phone,
    company: data.company,
    source: data.source,
    type: 'contact.message',
    text: data.message ?? '',
  };
}

/**
 * Sends a feature's raw result (e.g. CSV) unchanged. `filename`, when given, makes it a download.
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {{ contentType: string, body: string | Buffer, filename?: string }} raw
 */
function sendRaw(res, status, raw) {
  const headers = { 'content-type': raw.contentType, 'content-length': Buffer.byteLength(raw.body) };
  if (raw.filename) {
    headers['content-disposition'] = `attachment; filename="${String(raw.filename).replace(/[^A-Za-z0-9._-]/g, '_')}"`;
  }
  res.writeHead(status, headers);
  res.end(raw.body);
}

/** @param {string | undefined} header */
function readCookie(header) {
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === COOKIE_NAME) return part.slice(index + 1).trim();
  }
  return undefined;
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string, string>} [headers]
 */
function sendJson(res, status, body, headers = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(json),
    ...headers,
  });
  res.end(json);
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {string} code
 * @param {string} message
 * @param {Record<string, string>} [headers]
 */
function sendError(res, status, code, message, headers) {
  sendJson(res, status, { error: { code, message } }, headers);
}

const tooLarge = () => new ApiError(413, 'payload_too_large', 'The request is too large.');

/**
 * Collects the body up to `max` bytes. Past the cap it pauses the request and rejects at once, so the client
 * cannot keep streaming. (A for-await loop would destroy the stream before the 413 could be sent.)
 * @param {import('node:http').IncomingMessage} req
 * @param {number} max
 * @returns {Promise<Buffer>}
 */
function readBodyCapped(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (/** @type {unknown} */ err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on('data', (/** @type {Buffer} */ chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > max) {
        req.pause();
        fail(tooLarge());
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', fail);
    req.on('close', () => fail(new ApiError(400, 'incomplete_body', 'The request body was incomplete.')));
  });
}

/**
 * After a 413 the rest of the body is never read. The request stays paused (TCP flow control then stops the
 * client), and the socket is half-closed once the reply has been sent. Destroying it instead would reset the
 * connection and could cost the client the 413. Connection: close is not used because Node would then destroy it.
 */
function stopReadingAfterReply(/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res) {
  res.once('finish', () => req.socket?.end());
}

/** Reads a JSON object body. Requires application/json, which also blocks cross-site form posts. */
async function readJsonBody(/** @type {import('node:http').IncomingMessage} */ req) {
  const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new ApiError(415, 'unsupported_media_type', 'Send the request body as application/json.');
  const raw = await readBodyCapped(req, BODY_MAX_BYTES);
  let parsed;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new ApiError(400, 'invalid_json', 'The request body must be valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ApiError(400, 'invalid_json', 'The request body must be a JSON object.');
  }
  return /** @type {Record<string, any>} */ (parsed);
}

/**
 * @param {{
 *   leadStore: ReturnType<typeof import('./store.mjs').createLeadStore> extends Promise<infer T> ? T : never,
 *   passwordHash: string,
 *   // sessionSecret must be at least 32 characters (see createSessions).
 *   sessionSecret: string,
 *   cookieSecure?: boolean,
 *   log?: { debug: Function, info: Function, warn: Function, error: Function },
 *   now?: () => number,
 *   uiDir?: string,
 *   extraRoutes?: Array<{ method: string, pattern: RegExp, body?: boolean, run: (ctx: { req, url, params, body }) => Promise<object> }>,
 *   uiScripts?: string[],
 * }} deps
 *   extraRoutes: feature routes under /crm/api/ (see src/features). Matched after the built-in routes, against the path
 *   after /crm/api. They get the same login, CSRF and JSON-body checks.
 *   uiScripts: file names in uiDir (e.g. 'forms.js') served as assets/<name> and listed by GET /crm/api/features.
 *   Names that are not lowercase-hyphen .js files, or do not exist, are skipped.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, url?: URL | string) => Promise<boolean>}
 */
export function createCrmHandler({
  leadStore,
  passwordHash,
  sessionSecret,
  cookieSecure = true,
  log = NOOP_LOG,
  now = () => Date.now(),
  uiDir = DEFAULT_UI_DIR,
  extraRoutes = [],
  uiScripts = [],
}) {
  if (!leadStore) throw new Error('leadStore is required');
  if (typeof passwordHash !== 'string' || !passwordHash.startsWith('scrypt$')) {
    throw new Error('CRM passwordHash is missing or malformed (generate one with: node scripts/crm-password.mjs)');
  }
  const sessions = createSessions({ secret: sessionSecret, now });
  const throttle = createLoginThrottle({ now });
  const ttlSeconds = Math.floor(DEFAULT_SESSION_TTL_MS / 1000);

  // Static whitelist: the built-in files plus one assets/<name> entry per usable feature script.
  const staticFiles = { ...STATIC_FILES };
  /** @type {string[]} */
  const scripts = [];
  for (const name of uiScripts) {
    if (typeof name !== 'string' || !UI_SCRIPT_RE.test(name)) {
      log.warn('CRM UI script skipped: the name is not a lowercase-hyphen .js file');
      continue;
    }
    if (scripts.includes(name) || Object.hasOwn(staticFiles, `/assets/${name}`)) continue;
    if (!existsSync(join(uiDir, name))) {
      log.warn(`CRM UI script skipped: ${name} not found`);
      continue;
    }
    scripts.push(name);
    staticFiles[`/assets/${name}`] = [name, 'text/javascript; charset=utf-8'];
    // Optional stylesheet with the same base name (forms.js -> forms.css); the script adds the <link> itself.
    const css = name.replace(/\.js$/, '.css');
    if (existsSync(join(uiDir, css))) staticFiles[`/assets/${css}`] = [css, 'text/css; charset=utf-8'];
  }

  // Feature routes: same checks as built-in routes (auth, CSRF, JSON body); raw results are sent unchanged.
  /** @type {Array<{ method: string, pattern: RegExp, auth: boolean, body: boolean, run: (ctx: any) => Promise<void> }>} */
  const featureRoutes = extraRoutes.map((route) => {
    if (!CRM_METHODS.includes(route?.method) || !(route.pattern instanceof RegExp) || typeof route.run !== 'function') {
      throw new Error('Invalid CRM feature route (needs method, RegExp pattern and run)');
    }
    return {
      method: route.method,
      pattern: route.pattern,
      auth: true,
      body: route.body ?? (route.method !== 'GET'),
      run: async ({ req, res, url, params, body }) => {
        const out = await route.run({ req, url, params, body });
        if (out && out.raw) return sendRaw(res, out.status ?? 200, out.raw);
        return sendJson(res, out?.status ?? 200, out?.body ?? null);
      },
    };
  });

  const sessionCookie = (/** @type {string} */ value, /** @type {number} */ maxAge) =>
    `${COOKIE_NAME}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${cookieSecure ? '; Secure' : ''}`;

  /** Same-origin check for unsafe methods: the Origin host, if sent, must equal the Host header. */
  function csrfOk(/** @type {import('node:http').IncomingMessage} */ req) {
    if (req.headers[CSRF_HEADER] !== '1') return false;
    if (req.headers.origin === undefined) return true;
    try {
      return new URL(String(req.headers.origin)).host.toLowerCase() === String(req.headers.host ?? '').toLowerCase();
    } catch {
      return false;
    }
  }

  const isAuthenticated = (/** @type {import('node:http').IncomingMessage} */ req) => sessions.verify(readCookie(req.headers.cookie));

  /** @type {Array<{ method: string, pattern: RegExp, auth: boolean, body: boolean, run: (ctx: any) => Promise<void> }>} */
  const routes = [
    {
      method: 'POST', pattern: /^\/api\/login$/, auth: false, body: true,
      run: async ({ req, res, body }) => {
        const password = body.password;
        if (typeof password !== 'string' || password.length === 0 || password.length > PASSWORD_MAX) {
          throw new ApiError(400, 'invalid_input', 'Enter your password.');
        }
        // Reserve the attempt before the (slow) scrypt check, so parallel requests cannot all pass the gate.
        const attempt = throttle.attempt(clientIp(req));
        if (!attempt.allowed) {
          throw new ApiError(429, 'rate_limited', 'Too many sign-in attempts. Please wait a few minutes and try again.', {
            'retry-after': String(attempt.retryAfterSeconds),
          });
        }
        let ok = false;
        try {
          ok = await verifyPassword(password, passwordHash);
        } finally {
          attempt.finish(ok);
        }
        if (!ok) {
          log.warn('CRM sign-in failed');
          throw new ApiError(401, 'invalid_credentials', 'That password is not correct.');
        }
        sendJson(res, 200, { authenticated: true }, { 'set-cookie': sessionCookie(sessions.issue(), ttlSeconds) });
      },
    },
    {
      method: 'POST', pattern: /^\/api\/logout$/, auth: false, body: false,
      run: async ({ req, res }) => {
        // Revoke the presented token server side, so a copied cookie stops working too.
        sessions.revoke(readCookie(req.headers.cookie));
        sendJson(res, 200, { ok: true }, { 'set-cookie': sessionCookie('', 0) });
      },
    },
    {
      method: 'GET', pattern: /^\/api\/session$/, auth: false, body: false,
      run: async ({ req, res }) => sendJson(res, 200, { authenticated: isAuthenticated(req) }),
    },
    {
      // UI scripts the CRM page loads after sign-in (see uiScripts).
      method: 'GET', pattern: /^\/api\/features$/, auth: true, body: false,
      run: async ({ res }) => sendJson(res, 200, { scripts: [...scripts] }),
    },
    {
      method: 'GET', pattern: /^\/api\/leads$/, auth: true, body: false,
      run: async ({ res, url }) => {
        const leads = await leadStore.list({
          q: url.searchParams.get('q') ?? undefined,
          status: url.searchParams.get('status') ?? undefined,
          tag: url.searchParams.get('tag') ?? undefined,
          sort: url.searchParams.get('sort') ?? undefined,
        });
        sendJson(res, 200, { leads });
      },
    },
    {
      method: 'GET', pattern: /^\/api\/leads\/counts$/, auth: true, body: false,
      run: async ({ res }) => sendJson(res, 200, { counts: await leadStore.counts() }),
    },
    {
      method: 'GET', pattern: /^\/api\/leads\.csv$/, auth: true, body: false,
      run: async ({ res }) => {
        const csv = await leadStore.toCsv();
        const date = new Date(now()).toISOString().slice(0, 10);
        res.writeHead(200, {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="ttl-crm-leads-${date}.csv"`,
          'content-length': Buffer.byteLength(csv),
        });
        res.end(csv);
      },
    },
    {
      method: 'POST', pattern: /^\/api\/leads$/, auth: true, body: true,
      run: async ({ res, body }) => sendJson(res, 201, { lead: await leadStore.create(body) }),
    },
    {
      method: 'GET', pattern: new RegExp(`^/api/leads/${LEAD_ID}$`), auth: true, body: false,
      run: async ({ res, params }) => sendJson(res, 200, { lead: await leadStore.get(params[0]) }),
    },
    {
      method: 'PATCH', pattern: new RegExp(`^/api/leads/${LEAD_ID}$`), auth: true, body: true,
      run: async ({ res, params, body }) => sendJson(res, 200, { lead: await leadStore.update(params[0], body) }),
    },
    {
      method: 'DELETE', pattern: new RegExp(`^/api/leads/${LEAD_ID}$`), auth: true, body: false,
      run: async ({ res, params }) => sendJson(res, 200, { ok: true, ...(await leadStore.remove(params[0])) }),
    },
    {
      method: 'POST', pattern: new RegExp(`^/api/leads/${LEAD_ID}/notes$`), auth: true, body: true,
      run: async ({ res, params, body }) => sendJson(res, 201, { lead: await leadStore.addNote(params[0], body.text) }),
    },
  ];

  /**
   * Matches a route. Built-in routes match the path as is (/api/...). Feature routes match the path after /api.
   * Returns { route, params }, or throws 405 when the path exists under another method.
   */
  function matchRoute(/** @type {string} */ method, /** @type {string} */ path) {
    let pathExists = false;
    for (const route of routes) {
      const match = route.pattern.exec(path);
      if (!match) continue;
      pathExists = true;
      if (route.method === method) return { route, params: match.slice(1) };
    }
    const sub = path.slice('/api'.length);
    for (const route of featureRoutes) {
      const match = route.pattern.exec(sub);
      if (!match) continue;
      pathExists = true;
      if (route.method === method) return { route, params: match };
    }
    if (pathExists) throw new ApiError(405, 'method_not_allowed', 'That method is not allowed for this endpoint.');
    throw new ApiError(404, 'not_found', 'Not found.');
  }

  async function serveStatic(/** @type {import('node:http').ServerResponse} */ res, /** @type {string} */ rel) {
    const [file, type] = staticFiles[rel];
    const body = await readFile(join(uiDir, file));
    res.writeHead(200, { 'content-type': type, 'content-length': body.length });
    res.end(body);
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   */
  async function route(req, res, url) {
    const method = String(req.method);
    const rel = url.pathname.slice(CRM_PREFIX.length) || '';

    if (rel === '') {
      if (method !== 'GET') throw new ApiError(405, 'method_not_allowed', 'That method is not allowed for this endpoint.');
      res.writeHead(301, { location: `${CRM_PREFIX}/${url.search}` });
      return res.end();
    }

    if (Object.hasOwn(staticFiles, rel)) {
      if (method !== 'GET') throw new ApiError(405, 'method_not_allowed', 'That method is not allowed for this endpoint.');
      return serveStatic(res, rel);
    }

    if (!rel.startsWith('/api/')) throw new ApiError(404, 'not_found', 'Not found.');
    const { route: match, params } = matchRoute(method, rel.replace(/\/+$/, '') || '/');

    if (method !== 'GET' && !csrfOk(req)) {
      throw new ApiError(403, 'csrf_rejected', 'This request must come from the CRM page.');
    }
    if (match.auth && !isAuthenticated(req)) {
      throw new ApiError(401, 'unauthorized', 'Sign in to continue.');
    }
    const body = match.body ? await readJsonBody(req) : {};
    return match.run({ req, res, url, params, body });
  }

  return async function handle(req, res, url) {
    const target = url instanceof URL ? url : new URL(url ?? req.url ?? '/', 'http://localhost');
    const path = target.pathname;
    if (path !== CRM_PREFIX && !path.startsWith(`${CRM_PREFIX}/`)) return false;

    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    try {
      await route(req, res, target);
    } catch (err) {
      if (res.headersSent) return true;
      if (err instanceof ApiError) {
        if (err.status >= 500) log.error(`CRM request failed (${err.code})`);
        if (err.status === 413) stopReadingAfterReply(req, res);
        sendError(res, err.status, err.code, err.message, err.headers);
      } else if (err && err.code === 'ENOENT') {
        sendError(res, 404, 'not_found', 'Not found.');
      } else {
        log.error('CRM request error', errorText(err));
        sendError(res, 500, 'internal_error', 'Something went wrong. Please try again.');
      }
    }
    return true;
  };
}
