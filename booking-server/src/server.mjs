import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { describeConfig, loadConfig } from './config.mjs';
import { ApiError } from './errors.mjs';
import { createLogger, errorText } from './logger.mjs';
import { createGoogleClient } from './google.mjs';
import { createEmailNotifier } from './notify-email.mjs';
import { createSlackNotifier } from './notify-slack.mjs';
import { createBookingService } from './bookings.mjs';
import { createBookingCap } from './booking-cap.mjs';
import { createGoogleStore } from './store-google.mjs';
import { createFileStore } from './store-file.mjs';
import { createReminderJob } from './reminders.mjs';
import { resolveCalendarIds } from './calendars.mjs';
import { createAuthMonitor } from './auth-monitor.mjs';
import { createTurnstileVerifier } from './turnstile.mjs';
import {
  isHoneypotTripped,
  parseInstant,
  validateBookInput,
  validateCancelInput,
  validateManageInput,
  validateRescheduleInput,
  validateSlotsQuery,
} from './validate.mjs';
import { renderContactEmail, renderContactSlack, validateContactInput } from './contact.mjs';
import { ownerRecipients } from './config.mjs';

export const API_PREFIX = '/api/booking';
export const MAX_BODY_BYTES = 16 * 1024;
const MINUTE_MS = 60_000;
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const SHUTDOWN_GRACE_MS = 10_000;
const TOKEN_HEADER = 'x-booking-token';
const TURNSTILE_TOKEN_MAX = 2048;
const CAPTCHA_FAILED_MESSAGE = 'Please complete the security check and try again.';
const CAPTCHA_UNAVAILABLE_MESSAGE =
  'The security check is temporarily unavailable. Please try again in a few minutes or email hello@trustedtechleader.com.';

/**
 * Fixed-window rate limiter keyed by string (IP).
 * @param {{ max: number, windowMs: number, now?: () => number }} options
 */
export function createRateLimiter({ max, windowMs, now = () => Date.now() }) {
  /** @type {Map<string, number[]>} */
  const hits = new Map();
  return {
    /** @param {string} key @returns {boolean} true when the request is allowed */
    take(key) {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((ts) => t - ts < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(t);
      hits.set(key, recent);
      return true;
    },
    prune() {
      const t = now();
      for (const [key, list] of hits) {
        const kept = list.filter((ts) => t - ts < windowMs);
        if (kept.length) hits.set(key, kept);
        else hits.delete(key);
      }
    },
  };
}

/**
 * Client IP. X-Forwarded-For is trusted (first hop only) only when the TCP peer is loopback,
 * i.e. the reverse proxy on the same machine.
 * @param {http.IncomingMessage} req
 */
export function clientIp(req) {
  const remote = req.socket.remoteAddress ?? '';
  if (LOOPBACK_ADDRESSES.has(remote)) {
    const forwarded = req.headers['x-forwarded-for'];
    const first = String(forwarded ?? '').split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return remote || 'unknown';
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string, string>} [headers]
 */
function sendJson(res, status, body, headers = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(json),
    ...headers,
  });
  res.end(json);
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {string} code
 * @param {string} message
 * @param {Record<string, string>} [headers]
 */
function sendError(res, status, code, message, headers) {
  sendJson(res, status, { error: code, message }, headers);
}

/**
 * Reads a JSON object body. Requires application/json, which also blocks cross-site form posts.
 * @param {http.IncomingMessage} req
 * @returns {Promise<Record<string, unknown>>}
 */
async function readJsonBody(req) {
  const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    throw new ApiError(415, 'unsupported_media_type', 'Send the request body as application/json.');
  }
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > MAX_BODY_BYTES) throw new ApiError(413, 'payload_too_large', 'The request is too large.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new ApiError(413, 'payload_too_large', 'The request is too large.');
    chunks.push(chunk);
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, 'invalid_json', 'The request body must be valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ApiError(400, 'invalid_json', 'The request body must be a JSON object.');
  }
  return /** @type {Record<string, unknown>} */ (parsed);
}

/**
 * Builds the request handler. Routes return { status?, body }.
 * @param {{
 *   config: ReturnType<typeof import('./config.mjs').parseConfig>,
 *   service: ReturnType<typeof createBookingService>,
 *   log: ReturnType<typeof createLogger>,
 *   now?: () => number,
 *   googleAuth?: () => string,
 *   limits?: Record<'reads' | 'writes' | 'manage' | 'contact', { max: number, windowMs: number }> & { bookings?: { maxPerHour: number, maxPerDay: number } },
 *   slack?: { configured: boolean, send: (payload: { text: string, blocks: unknown[] }) => Promise<unknown> },
 *   email?: { configured: boolean, send: (msg: any) => Promise<unknown> },
 *   turnstile?: { verify: (token: string, remoteIp?: string) => Promise<{ ok: true } | { ok: false, reason: string }> }
 * }} deps
 *   `turnstile` is only used when config.turnstile.enabled. Defaults to a verifier built from config.
 */
export function createHandler({ config, service, log, now = () => Date.now(), googleAuth = () => 'unknown', limits = {}, slack = null, email = null, turnstile = null }) {
  const readLimit = limits.reads ?? { max: 30, windowMs: MINUTE_MS };
  const writeLimit = limits.writes ?? { max: 10, windowMs: 10 * MINUTE_MS };
  const manageLimit = limits.manage ?? { max: 30, windowMs: MINUTE_MS };
  const reads = createRateLimiter({ ...readLimit, now });
  const writes = createRateLimiter({ ...writeLimit, now });
  const manages = createRateLimiter({ ...manageLimit, now });
  // The contact form posts to Slack, so it gets its own, stricter limit (separate from booking writes).
  const contacts = createRateLimiter({ ...(limits.contact ?? { max: 3, windowMs: 10 * MINUTE_MS }), now });
  const bookingCap = createBookingCap({ ...(limits.bookings ?? config.bookingCap), now });
  const captcha = config.turnstile.enabled
    ? turnstile ?? createTurnstileVerifier({ secretKey: config.turnstile.secretKey })
    : null;
  const allowed = new Set(config.allowedOrigins);
  const pruner = setInterval(() => {
    reads.prune();
    writes.prune();
    manages.prune();
    contacts.prune();
  }, MINUTE_MS);
  pruner.unref();

  /**
   * @typedef {{ url: URL, body: Record<string, unknown>, headers: http.IncomingHttpHeaders, ip: string }} Ctx
   * @typedef {{ limiter: ReturnType<typeof createRateLimiter> | null, body?: boolean, run: (ctx: Ctx) => Promise<{ status?: number, body: unknown }> }} Route
   */
  /** @type {Record<string, Route>} */
  const routes = {
    'GET /health': {
      limiter: null,
      run: async () => ({
        body: {
          ok: true,
          google: config.google.configured,
          email: config.email.configured,
          slack: config.slack.configured,
          storage: config.storage.mode,
          googleAuth: config.google.configured ? googleAuth() : 'unknown',
        },
      }),
    },
    'GET /config': {
      limiter: reads,
      run: async () => ({
        body: {
          meetingMinutes: config.availability.meetingMinutes,
          ownerName: config.owner.name,
          maxDaysAhead: config.availability.maxDaysAhead,
          // True when Resend is configured. The page only promises an emailed invite when this is true.
          emailEnabled: config.email.configured,
          // Public site key for the Turnstile widget. Null when the CAPTCHA is off. The secret is never sent.
          turnstileSiteKey: config.turnstile.enabled ? config.turnstile.siteKey : null,
        },
      }),
    },
    'GET /slots': {
      limiter: reads,
      run: async ({ url, headers }) => {
        const { fromMs, toMs } = validateSlotsQuery(url.searchParams);
        const header = headers[TOKEN_HEADER];
        const token = typeof header === 'string' ? header.trim() : undefined;
        return { body: { slots: await service.freeSlots(fromMs, toMs, { token }) } };
      },
    },
    'POST /manage': {
      limiter: manages,
      body: true,
      run: async ({ body }) => {
        const { token } = validateManageInput(body);
        return { body: await service.manage(token) };
      },
    },
    'POST /book': {
      limiter: writes,
      body: true,
      run: async ({ body, ip }) => {
        // Honeypot: a plausible fake success with no side effects.
        if (isHoneypotTripped(body)) {
          const submitted = typeof body.start === 'string' ? safeInstant(body.start) : null;
          const startMs = submitted ?? now();
          const meetingMs = config.availability.meetingMinutes * 60_000;
          return {
            status: 200,
            body: {
              ok: true,
              booking: {
                start: new Date(startMs).toISOString(),
                end: new Date(startMs + meetingMs).toISOString(),
                meetLink: null,
                manageUrl: `${config.publicSiteUrl}/book/`,
              },
            },
          };
        }
        const input = validateBookInput(body);
        // Checked before the cap is reserved, so a failed check never uses up a booking slot.
        if (captcha) {
          const token = body.turnstileToken;
          if (typeof token !== 'string' || token.trim() === '' || token.length > TURNSTILE_TOKEN_MAX) {
            throw new ApiError(400, 'captcha_failed', CAPTCHA_FAILED_MESSAGE);
          }
          // A verifier that throws is treated as unavailable (fail closed), never as a 500.
          const verdict = await captcha.verify(token.trim(), ip).catch(() => ({ ok: false, reason: 'unavailable' }));
          if (!verdict.ok) {
            if (verdict.reason === 'unavailable') {
              throw new ApiError(503, 'captcha_unavailable', CAPTCHA_UNAVAILABLE_MESSAGE);
            }
            throw new ApiError(400, 'captcha_failed', CAPTCHA_FAILED_MESSAGE);
          }
        }
        // Reserve after validation, before the booking is created. Refused requests are not recorded.
        const reservation = bookingCap.reserve();
        if (!reservation.allowed) {
          if (reservation.firstTrip) {
            log.warn(`Booking cap reached (${reservation.max} per ${reservation.window}); refusing new bookings`);
            alertBookingCapReached(reservation);
          }
          throw new ApiError(
            429,
            'booking_capacity',
            'We are receiving a lot of bookings right now. Please try again later or email hello@trustedtechleader.com.',
            { 'retry-after': String(reservation.retryAfterSeconds) },
          );
        }
        let result;
        try {
          result = await service.book(input);
        } catch (err) {
          // Nothing was created (slot taken, booking limit, store error), so the slot goes back.
          reservation.release();
          throw err;
        }
        return { status: 201, body: { ok: true, booking: result.booking } };
      },
    },
    'POST /cancel': {
      limiter: writes,
      body: true,
      run: async ({ body }) => {
        const input = validateCancelInput(body);
        await service.cancel(input);
        return { body: { ok: true } };
      },
    },
    'POST /reschedule': {
      limiter: writes,
      body: true,
      run: async ({ body }) => {
        const input = validateRescheduleInput(body);
        const result = await service.reschedule(input);
        return { body: { ok: true, booking: result.booking } };
      },
    },
    'POST /contact': {
      limiter: contacts,
      body: true,
      run: async ({ body }) => {
        // Honeypot: report success without validating or sending anything.
        if (isHoneypotTripped(body)) return { body: { ok: true } };
        const data = validateContactInput(body);
        const recipients = ownerRecipients(config);
        const emailReady = Boolean(email?.configured && recipients.length);
        if (!slack?.configured && !emailReady) {
          throw new ApiError(503, 'contact_unavailable', 'The contact form is temporarily unavailable. Please email us instead.');
        }
        // Slack and email are independent: the message counts as delivered if either one gets through.
        /** @type {[string, () => Promise<unknown>][]} */
        const tasks = [];
        if (slack?.configured) tasks.push(['Slack', () => slack.send(renderContactSlack(data))]);
        if (emailReady) {
          tasks.push(['email', () => email.send({
            to: recipients.length === 1 ? recipients[0] : recipients,
            ...renderContactEmail(data),
            replyTo: data.email,
          })]);
        }
        const results = await Promise.allSettled(tasks.map(([, fn]) => fn()));
        // Logged without the message body or the email address.
        results.forEach((r, i) => {
          if (r.status === 'rejected') log.error(`Contact form ${tasks[i][0]} send failed`, errorText(r.reason));
        });
        if (!results.some((r) => r.status === 'fulfilled')) {
          throw new ApiError(502, 'contact_failed', 'We could not send your message. Please email us instead.');
        }
        return { body: { ok: true } };
      },
    },
  };

  /**
   * One Slack alert when the booking cap first trips. Fire-and-forget: a Slack failure is logged and
   * never changes the response. The text has no visitor data.
   * @param {{ window: 'hour' | 'day', max: number }} info
   */
  function alertBookingCapReached({ window, max }) {
    if (!slack?.configured) return;
    const text = `:warning: Booking cap reached: ${max} new bookings per ${window}. New bookings are refused until capacity frees up. Check for abuse.`;
    Promise.resolve()
      .then(() => slack.send({ text, blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }] }))
      .catch((err) => log.error('Booking cap Slack alert failed', errorText(err)));
  }

  return async function handle(req, res) {
    res.setHeader('Vary', 'Origin');
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Booking-Token');
      res.setHeader('Access-Control-Max-Age', '600');
    }

    let key = '';
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== API_PREFIX && !url.pathname.startsWith(`${API_PREFIX}/`)) {
        return sendError(res, 404, 'not_found', 'Not found.');
      }
      const route = url.pathname.slice(API_PREFIX.length).replace(/\/+$/, '') || '/';

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }

      key = `${req.method} ${route}`;
      const def = routes[key];
      if (!def) {
        const pathExists = Object.keys(routes).some((k) => k.endsWith(` ${route}`));
        return pathExists
          ? sendError(res, 405, 'method_not_allowed', 'That method is not allowed for this endpoint.')
          : sendError(res, 404, 'not_found', 'Not found.');
      }

      if (def.limiter && !def.limiter.take(clientIp(req))) {
        const limit = def.limiter === writes ? writeLimit : def.limiter === manages ? manageLimit : readLimit;
        const windowSeconds = Math.ceil(limit.windowMs / 1000);
        return sendError(
          res,
          429,
          'rate_limited',
          'Too many requests. Please wait a few minutes and try again.',
          { 'retry-after': String(windowSeconds) },
        );
      }

      const body = def.body ? await readJsonBody(req) : {};
      const result = await def.run({ url, body, headers: req.headers, ip: clientIp(req) });
      return sendJson(res, result.status ?? 200, result.body);
    } catch (err) {
      if (res.headersSent) return res.end();
      if (err instanceof ApiError) {
        if (err.status === 503) log.warn(`${key} unavailable (${err.code})`);
        else if (err.status >= 500) log.error(`${key || 'request'} failed (${err.code})`, /** @type {any} */ (err).detail ?? err);
        else if (err.status === 429 || err.status === 404) log.debug(`${key} ${err.status} ${err.code}`);
        return sendError(res, err.status, err.code, err.message, err.headers);
      }
      log.error(`${key || 'request'} unexpected error`, errorText(err));
      return sendError(res, 500, 'internal_error', 'Something went wrong. Please try again.');
    }
  };
}

/** @param {string} value */
function safeInstant(value) {
  try {
    return parseInstant(value, 'start');
  } catch {
    return null;
  }
}

/**
 * HTTP server around the handler.
 * @param {Parameters<typeof createHandler>[0]} deps
 */
export function createServer(deps) {
  const handler = createHandler(deps);
  return http.createServer((req, res) => {
    handler(req, res).catch((err) => {
      deps.log.error('Unhandled request error', errorText(err));
      if (!res.headersSent) sendError(res, 500, 'internal_error', 'Something went wrong. Please try again.');
    });
  });
}

/** Starts the service: config, integrations, calendar resolution, auth check, reminders, graceful shutdown. */
export async function main() {
  const log = createLogger({ level: process.env.LOG_LEVEL ?? 'info' });
  const config = loadConfig();

  const google = config.google.configured
    ? createGoogleClient({
        clientId: config.google.clientId,
        clientSecret: config.google.clientSecret,
        refreshToken: config.google.refreshToken,
      })
    : null;
  const email = createEmailNotifier({
    apiKey: config.email.apiKey,
    from: config.email.from,
    transport: config.email.transport,
    sendmailPath: config.email.sendmailPath,
  });
  const slack = createSlackNotifier({ webhookUrl: config.slack.webhookUrl });

  if (google) {
    const resolved = await resolveCalendarIds({
      google,
      bookingCalendarId: config.google.bookingCalendarId,
      busyCalendarIds: config.google.busyCalendarIds,
      log,
    });
    config.google.bookingCalendarId = resolved.bookingCalendarId;
    config.google.busyCalendarIds = resolved.busyCalendarIds;
  }

  // Storage: Google Calendar when configured, otherwise the local JSON file (no external calendar needed).
  // A corrupt file throws here, so the server refuses to start instead of overwriting it.
  const store = google
    ? createGoogleStore({ google, config, log })
    : await createFileStore({ dataDir: config.storage.dataDir });
  const service = createBookingService({ config, store, email, slack, log });
  const authMonitor = createAuthMonitor({ google, slack, log });

  log.info('Booking server configuration', describeConfig(config));
  for (const warning of config.warnings ?? []) log.warn(warning);
  if (!config.envFileLoaded) log.info('No booking-server/.env file loaded; using process environment only');
  if (google) {
    log.info('Storage mode: google (Google Calendar is the source of truth)');
  } else {
    log.info('Storage mode: file (Google not configured). Bookings are stored in ' + store.file + '; no calendar sync.');
    if (!config.storage.meetingLink) log.warn('MEETING_LINK is not set; confirmation emails will have no meeting link');
  }
  if (!email.configured) log.warn('Email (EMAIL_FROM, plus RESEND_API_KEY or EMAIL_TRANSPORT=sendmail) is not configured; emails are skipped');
  if (!slack.configured) log.warn('Slack (SLACK_WEBHOOK_URL) is not configured; Slack messages are skipped');
  if (!config.owner.email) log.warn('OWNER_EMAIL is not set; owner emails are skipped');
  log.info(`Owner time zone (WORKING_HOURS are in this zone): ${config.owner.timezone}`);

  const reminders = createReminderJob({ config, store, email, slack, log });

  const server = createServer({ config, service, log, slack, email, googleAuth: () => authMonitor.status() });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => resolve(undefined));
  });
  log.info(`Listening on http://${config.host}:${config.port}${API_PREFIX}`);
  reminders.start();
  // Verified in the background so a slow Google response never delays startup.
  if (google) {
    void authMonitor.check();
    authMonitor.start();
  }

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info(`${signal} received, shutting down`);
    reminders.stop();
    authMonitor.stop();
    server.close(() => process.exit(0));
    server.closeIdleConnections?.();
    setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
  return server;
}

const isEntry = process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isEntry) {
  main().catch((err) => {
    console.error(`Failed to start booking server: ${errorText(err)}`);
    process.exit(1);
  });
}
