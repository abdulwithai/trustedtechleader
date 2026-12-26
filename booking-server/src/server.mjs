import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describeConfig, loadConfig } from './config.mjs';
import { ApiError } from './errors.mjs';
import { createLogger, errorText } from './logger.mjs';
import { createGoogleClient } from './google.mjs';
import { createEmailNotifier } from './notify-email.mjs';
import { createZohoAuth } from './zoho-auth.mjs';
import { createZohoCalendar, withZohoBusy } from './zoho-calendar.mjs';
import { createZohoCalendarSync } from './zoho-calendar-sync.mjs';
import { createSlackNotifier } from './notify-slack.mjs';
import { createBookingService } from './bookings.mjs';
import { clientIp } from './client-ip.mjs';
import { createBookingCap } from './booking-cap.mjs';
import { availabilityFor } from './call-types.mjs';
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
import { createCrmHandler, CRM_PREFIX, crmEventFromBooking, crmEventFromContact } from './crm/handler.mjs';
import { createLeadStore } from './crm/store.mjs';
import { collectPublicRoutes, FEATURE_JOB_DRAIN_MS, loadFeatures, startFeatureJobs, stopFeatureJobs } from './features/index.mjs';

export const API_PREFIX = '/api/booking';
/** Directory of the CRM web UI (booking-server/crm-ui), resolved from this file. */
const CRM_UI_DIR = fileURLToPath(new URL('../crm-ui/', import.meta.url));
export const MAX_BODY_BYTES = 16 * 1024;
const MINUTE_MS = 60_000;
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

export { clientIp };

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
 *   limits?: Record<'reads' | 'writes' | 'manage' | 'contact' | 'chat' | 'chatPoll' | 'forms', { max: number, windowMs: number }> & { bookings?: { maxPerHour: number, maxPerDay: number } },
 *   slack?: { configured: boolean, send: (payload: { text: string, blocks: unknown[] }) => Promise<unknown> },
 *   email?: { configured: boolean, send: (msg: any) => Promise<unknown> },
 *   turnstile?: { verify: (token: string, remoteIp?: string) => Promise<{ ok: true } | { ok: false, reason: string }> },
 *   crm?: { handler: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => Promise<boolean>, leadStore: { recordEvent: (input: object) => Promise<unknown> } } | null,
 *   featureRoutes?: Record<string, { limiter: 'reads' | 'writes' | 'contact' | 'chat' | 'chatPoll' | 'forms' | 'none', body?: boolean, run: Function }>
 * }} deps
 *   `turnstile` is only used when config.turnstile.enabled. Defaults to a verifier built from config.
 *   `crm` is null when the CRM is off. /crm requests go to crm.handler; contact messages are also recorded as leads.
 *   `featureRoutes` is the merged public routes of the feature plug-ins (see src/features). A key that
 *   collides with a built-in route throws. Each route's run gets `verifyCaptcha(body)` in its ctx.
 */
export function createHandler({ config, service, log, now = () => Date.now(), googleAuth = () => 'unknown', limits = {}, slack = null, email = null, turnstile = null, crm = null, featureRoutes = {} }) {
  const readLimit = limits.reads ?? { max: 30, windowMs: MINUTE_MS };
  const writeLimit = limits.writes ?? { max: 10, windowMs: 10 * MINUTE_MS };
  const manageLimit = limits.manage ?? { max: 30, windowMs: MINUTE_MS };
  const contactLimit = limits.contact ?? { max: 3, windowMs: 10 * MINUTE_MS };
  // Feature limiters (src/features): chat messages per IP, the chat poll (one widget polls about every 4 s),
  // and form submissions. Each is separate, so a chat cannot use up the booking or contact allowance.
  const chatLimit = limits.chat ?? { max: 60, windowMs: 10 * MINUTE_MS };
  const chatPollLimit = limits.chatPoll ?? { max: 40, windowMs: MINUTE_MS };
  const formLimit = limits.forms ?? { max: 10, windowMs: 10 * MINUTE_MS };
  const reads = createRateLimiter({ ...readLimit, now });
  const writes = createRateLimiter({ ...writeLimit, now });
  const manages = createRateLimiter({ ...manageLimit, now });
  // The contact form posts to Slack, so it gets its own, stricter limit (separate from booking writes).
  const contacts = createRateLimiter({ ...contactLimit, now });
  const chats = createRateLimiter({ ...chatLimit, now });
  const chatPolls = createRateLimiter({ ...chatPollLimit, now });
  const formSubmits = createRateLimiter({ ...formLimit, now });
  /** Each limiter with its window, for the Retry-After header. */
  const limiterWindows = new Map([
    [reads, readLimit],
    [writes, writeLimit],
    [manages, manageLimit],
    [contacts, contactLimit],
    [chats, chatLimit],
    [chatPolls, chatPollLimit],
    [formSubmits, formLimit],
  ]);
  const bookingCap = createBookingCap({ ...(limits.bookings ?? config.bookingCap), now });
  const captcha = config.turnstile.enabled
    ? turnstile ?? createTurnstileVerifier({ secretKey: config.turnstile.secretKey })
    : null;

  /**
   * Server-side Turnstile check for the booking, contact and CRM forms. A no-op when the CAPTCHA is off.
   * Reads `turnstileToken` from the body. Throws ApiError 400 captcha_failed, or 503 captcha_unavailable when
   * the verifier cannot be reached (fail closed).
   * @param {Record<string, unknown>} body
   * @param {string} ip
   */
  async function requireCaptcha(body, ip) {
    if (!captcha) return;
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

  const allowed = new Set(config.allowedOrigins);
  const pruner = setInterval(() => {
    for (const limiter of limiterWindows.keys()) limiter.prune();
  }, MINUTE_MS);
  pruner.unref();

  /**
   * @typedef {{ url: URL, body: Record<string, unknown>, headers: http.IncomingHttpHeaders, ip: string, verifyCaptcha: (body: Record<string, unknown>) => Promise<void> }} Ctx
   *   verifyCaptcha runs the Turnstile check (no-op when the CAPTCHA is off). Feature routes call it after validation.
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
          zohoCalendar: config.zohoCalendar?.enabled === true,
          crm: config.crm?.enabled === true,
          googleAuth: config.google.configured ? googleAuth() : 'unknown',
        },
      }),
    },
    'GET /config': {
      limiter: reads,
      run: async () => ({
        body: {
          meetingMinutes: config.availability.meetingMinutes,
          auditMinutes: config.availability.auditMinutes,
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
        const { fromMs, toMs, type } = validateSlotsQuery(url.searchParams);
        const header = headers[TOKEN_HEADER];
        const token = typeof header === 'string' ? header.trim() : undefined;
        return { body: { slots: await service.freeSlots(fromMs, toMs, { token, type }) } };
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
          const meetingMs = availabilityFor(config.availability, body.type).meetingMinutes * 60_000;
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
        await requireCaptcha(body, ip);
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
      run: async ({ body, ip }) => {
        // Honeypot: report success without validating or sending anything.
        if (isHoneypotTripped(body)) return { body: { ok: true } };
        const data = validateContactInput(body);
        await requireCaptcha(body, ip);
        const recipients = ownerRecipients(config);
        const emailReady = Boolean(email?.configured && recipients.length);
        const crmReady = Boolean(crm?.leadStore);
        if (!slack?.configured && !emailReady && !crmReady) {
          throw new ApiError(503, 'contact_unavailable', 'The contact form is temporarily unavailable. Please email us instead.');
        }
        // Slack, email and the CRM are independent: the message counts as delivered if any one of them gets through.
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
        if (crmReady) {
          tasks.push(['CRM', async () => {
            try {
              return await crm.leadStore.recordEvent(crmEventFromContact(data));
            } catch (err) {
              // The store error message can echo field values, so only the error type is kept.
              throw new Error(`lead not recorded (${/** @type {any} */ (err)?.name ?? 'error'})`);
            }
          }]);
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

  // Feature public routes: limiter names map to the limiters above ('none' = no limit). A built-in key cannot be reused.
  const featureLimiters = { reads, writes, contact: contacts, chat: chats, chatPoll: chatPolls, forms: formSubmits, none: null };
  for (const [key, def] of Object.entries(featureRoutes)) {
    if (Object.hasOwn(routes, key)) throw new Error(`Feature route collides with a built-in route: ${key}`);
    if (!Object.hasOwn(featureLimiters, def.limiter)) throw new Error(`Feature route ${key} has an unknown limiter`);
    routes[key] = { limiter: featureLimiters[def.limiter], body: def.body === true, run: def.run };
  }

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
    // The CRM has its own headers and no CORS: it is served same-origin under /crm only.
    if (crm?.handler) {
      const target = new URL(req.url ?? '/', 'http://localhost');
      if (target.pathname === CRM_PREFIX || target.pathname.startsWith(`${CRM_PREFIX}/`)) {
        return crm.handler(req, res, target);
      }
    }
    res.setHeader('Vary', 'Origin');
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Booking-Token, X-Chat-Token');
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
        const limit = limiterWindows.get(def.limiter) ?? readLimit;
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
      const ip = clientIp(req);
      const result = await def.run({ url, body, headers: req.headers, ip, verifyCaptcha: (b) => requireCaptcha(b, ip) });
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

/**
 * Booking hook that writes booking changes to the CRM as timeline events on the lead (matched by email).
 * The service logs hook failures (see BookingHook in bookings.mjs), so a store error never reaches the visitor.
 * @param {{ recordEvent: (input: object) => Promise<unknown> }} leadStore
 * @returns {import('./bookings.mjs').BookingHook}
 */
export function createCrmBookingHook(leadStore) {
  return {
    onBooked: (_id, data) => leadStore.recordEvent(crmEventFromBooking('booked', /** @type {any} */ (data))),
    onRescheduled: (_id, data) => leadStore.recordEvent(crmEventFromBooking('rescheduled', /** @type {any} */ (data))),
    onCancelled: (_id, data) => leadStore.recordEvent(crmEventFromBooking('cancelled', /** @type {any} */ (data))),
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
  // shared with Zoho Calendar sync: one token cache for the whole process
  const zohoAuth = config.zoho.configured
    ? createZohoAuth({
        clientId: config.zoho.clientId,
        clientSecret: config.zoho.clientSecret,
        refreshToken: config.zoho.refreshToken,
        accountsUrl: config.zoho.accountsUrl,
      })
    : null;
  const email = createEmailNotifier({
    apiKey: config.email.apiKey,
    from: config.email.from,
    transport: config.email.transport,
    sendmailPath: config.email.sendmailPath,
    zoho: zohoAuth
      ? { auth: zohoAuth, mailApiUrl: config.zoho.mailApiUrl, accountId: config.zoho.mailAccountId || undefined }
      : undefined,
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
  // Zoho Calendar (file mode only; see config.zohoCalendar). Sync is a booking hook; busy blocking wraps the store.
  const zohoCalendarOn = config.zohoCalendar.enabled || config.zohoCalendar.blockBusy;
  const zohoCalendar = zohoCalendarOn && zohoAuth
    ? createZohoCalendar({
        auth: zohoAuth,
        apiUrl: config.zohoCalendar.apiUrl,
        calendarUid: config.zohoCalendar.calendarUid || undefined,
        ownerEmail: config.owner.email || undefined,
        log,
      })
    : null;
  // CRM lead store (leads.json in DATA_DIR). Off unless CRM_PASSWORD_HASH and CRM_SESSION_SECRET are set.
  const leadStore = config.crm.enabled ? await createLeadStore({ dataDir: config.storage.dataDir }) : null;
  // Feature plug-ins (src/features) build on the lead store, so they load only when the CRM is on.
  const features = leadStore
    ? await loadFeatures({
        config,
        leadStore,
        email,
        log,
        dataDir: config.storage.dataDir,
        now: () => Date.now(),
        publicSiteUrl: config.publicSiteUrl,
      })
    : [];
  const featureRoutes = collectPublicRoutes(features);
  const crm = leadStore
    ? {
        leadStore,
        handler: createCrmHandler({
          leadStore,
          passwordHash: config.crm.passwordHash,
          sessionSecret: config.crm.sessionSecret,
          cookieSecure: config.crm.cookieSecure,
          uiDir: CRM_UI_DIR,
          log,
          extraRoutes: features.flatMap((feature) => feature.crmRoutes ?? []),
          uiScripts: features.map((feature) => feature.uiScript).filter(Boolean),
        }),
      }
    : null;
  const hooks = [];
  if (config.zohoCalendar.enabled && zohoCalendar) {
    hooks.push(createZohoCalendarSync({ calendar: zohoCalendar, dataDir: config.storage.dataDir, log }));
  }
  if (leadStore) hooks.push(createCrmBookingHook(leadStore));
  for (const feature of features) {
    if (feature.bookingHook) hooks.push(feature.bookingHook);
  }
  const serviceStore = config.zohoCalendar.blockBusy && zohoCalendar ? withZohoBusy(store, { calendar: zohoCalendar, log }) : store;
  const service = createBookingService({ config, store: serviceStore, email, slack, log, hooks });
  const authMonitor = createAuthMonitor({ google, slack, log });

  log.info('Booking server configuration', describeConfig(config));
  if (config.zohoCalendar.enabled && zohoCalendar) log.info(`Zoho Calendar sync: on (calendar ${config.zohoCalendar.calendarUid || 'default'})`);
  if (zohoCalendar && config.zohoCalendar.blockBusy) log.info('Zoho Calendar busy blocking: on');
  if (crm) log.info(`CRM: on at ${CRM_PREFIX} (proxy crm.trustedtechleader.com here)`);
  if (features.length) log.info(`Features loaded: ${features.map((feature) => feature.name).join(', ')}`);
  for (const warning of config.warnings ?? []) log.warn(warning);
  if (!config.envFileLoaded) log.info('No booking-server/.env file loaded; using process environment only');
  if (google) {
    log.info('Storage mode: google (Google Calendar is the source of truth)');
  } else {
    const zohoSyncOn = Boolean(config.zohoCalendar.enabled);
    log.info('Storage mode: file (Google not configured). Bookings are stored in ' + store.file + (zohoSyncOn
      ? '; no Google Calendar sync (Zoho Calendar sync is on)'
      : '; no calendar sync.'));
    if (config.zohoCalendar.meetingLinks) {
      log.info('ZOHO_MEETING_LINKS is on: each booking gets its own Zoho Meeting link; MEETING_LINK is the fallback');
      if (!config.storage.meetingLink) log.info('MEETING_LINK is not set; bookings that fall back to it will have no meeting link');
    } else if (!config.storage.meetingLink) {
      log.warn('MEETING_LINK is not set; confirmation emails will have no meeting link');
    }
  }
  if (!email.configured) log.warn('Email is not configured (EMAIL_FROM, plus RESEND_API_KEY, EMAIL_TRANSPORT=sendmail, or EMAIL_TRANSPORT=zoho with ZOHO_* credentials); emails are skipped');
  if (!slack.configured) log.warn('Slack (SLACK_WEBHOOK_URL) is not configured; Slack messages are skipped');
  if (!config.owner.email) log.warn('OWNER_EMAIL is not set; owner emails are skipped');
  log.info(`Owner time zone (WORKING_HOURS are in this zone): ${config.owner.timezone}`);

  const reminders = createReminderJob({ config, store, email, slack, log });

  const server = createServer({ config, service, log, slack, email, crm, googleAuth: () => authMonitor.status(), featureRoutes });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => resolve(undefined));
  });
  log.info(`Listening on http://${config.host}:${config.port}${API_PREFIX}`);
  reminders.start();
  const featureJobs = startFeatureJobs(features, { log });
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
    // A feature job in progress (e.g. a campaign send) gets up to FEATURE_JOB_DRAIN_MS to finish before exit.
    const featureDrain = stopFeatureJobs(featureJobs, { timeoutMs: FEATURE_JOB_DRAIN_MS });
    server.close(() => {
      void featureDrain.then(() => process.exit(0));
    });
    server.closeIdleConnections?.();
    setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS + FEATURE_JOB_DRAIN_MS).unref();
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
