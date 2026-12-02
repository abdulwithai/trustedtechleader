import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidEmail, isValidTimezone } from './validate.mjs';

/** Absolute path of booking-server/.env (may not exist). */
export const ENV_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env');

export class ConfigError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
/** Default data directory for the file store (booking-server/data). */
/** Booking server root directory (the folder that contains package.json). */
export const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/**
 * DATA_DIR: an absolute path is used as is. A relative path is resolved against the booking-server
 * directory (SERVER_ROOT), not the current working directory, so systemd and manual runs agree.
 */
export function resolveDataDir(raw) {
  return isAbsolute(raw) ? resolve(raw) : resolve(SERVER_ROOT, raw);
}
export const DEFAULT_DATA_DIR = resolve(SERVER_ROOT, 'data');

/**
 * MEETING_LINK: optional http(s) URL shown in emails and Slack in file mode.
 * @param {string} raw
 * @returns {string | null}
 */
export function parseMeetingLink(raw) {
  if (!raw) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new ConfigError('MEETING_LINK must be an absolute http(s) URL');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ConfigError('MEETING_LINK must be an http(s) URL');
  return u.href;
}
const WINDOW_RE = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_WORKING_HOURS_JSON =
  '{"mon":["09:00-17:00"],"tue":["09:00-17:00"],"wed":["09:00-17:00"],"thu":["09:00-17:00"],"fri":["09:00-17:00"]}';

/**
 * Parses WORKING_HOURS (JSON keyed by mon..sun, values are "HH:MM-HH:MM" windows in OWNER_TIMEZONE).
 * @param {string | undefined} raw
 * @returns {Record<string, { startMin: number, endMin: number }[]>}
 */
export function parseWorkingHours(raw) {
  const text = raw === undefined || raw.trim() === '' ? DEFAULT_WORKING_HOURS_JSON : raw;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ConfigError('WORKING_HOURS must be valid JSON, e.g. {"mon":["09:00-17:00"]}');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError('WORKING_HOURS must be a JSON object keyed by mon..sun');
  }
  /** @type {Record<string, { startMin: number, endMin: number }[]>} */
  const out = {};
  for (const day of DAY_KEYS) out[day] = [];
  for (const [day, list] of Object.entries(value)) {
    if (!DAY_KEYS.includes(day)) throw new ConfigError(`WORKING_HOURS has unknown day "${day}" (use mon..sun)`);
    if (!Array.isArray(list) || list.some((item) => typeof item !== 'string')) {
      throw new ConfigError(`WORKING_HOURS.${day} must be an array of "HH:MM-HH:MM" strings`);
    }
    out[day] = list.map((item) => {
      const m = WINDOW_RE.exec(item.trim());
      if (!m) throw new ConfigError(`WORKING_HOURS window "${item}" must look like 09:00-17:00`);
      const startMin = Number(m[1]) * 60 + Number(m[2]);
      const endMin = Number(m[3]) * 60 + Number(m[4]);
      if (endMin <= startMin) throw new ConfigError(`WORKING_HOURS window "${item}" must end after it starts`);
      return { startMin, endMin };
    });
  }
  return out;
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {string} name
 * @param {number} fallback
 * @param {{ min: number, max: number }} range
 */
function intVar(env, name, fallback, { min, max }) {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ConfigError(`${name} must be an integer between ${min} and ${max}`);
  }
  return n;
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {string} name
 * @param {string} [fallback]
 */
function strVar(env, name, fallback = '') {
  const raw = env[name];
  return raw === undefined || raw.trim() === '' ? fallback : raw.trim();
}

/**
 * Parses configuration from an env-like object. Pure: never reads files.
 * Missing integration variables are allowed (the integration is reported as not configured).
 * Malformed values throw ConfigError.
 * @param {Record<string, string | undefined>} env
 */
export function parseConfig(env = {}) {
  const publicSiteUrl = strVar(env, 'PUBLIC_SITE_URL', 'https://trustedtechleader.com').replace(/\/+$/, '');
  let siteOrigin;
  try {
    const u = new URL(publicSiteUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('protocol');
    siteOrigin = u.origin;
  } catch {
    throw new ConfigError('PUBLIC_SITE_URL must be an absolute http(s) URL');
  }

  const originsRaw = strVar(env, 'ALLOWED_ORIGINS', siteOrigin);
  const allowedOrigins = [...new Set(originsRaw.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean))];

  const timezone = strVar(env, 'OWNER_TIMEZONE', 'America/New_York');
  if (!isValidTimezone(timezone)) throw new ConfigError('OWNER_TIMEZONE must be a valid IANA timezone, e.g. Europe/Berlin');

  // Optional, owner-only: a second zone shown in owner emails and Slack. Invalid values are ignored with a warning.
  const warnings = [];
  const localRaw = strVar(env, 'OWNER_LOCAL_TIMEZONE');
  let localTimezone = null;
  if (localRaw) {
    if (isValidTimezone(localRaw)) localTimezone = localRaw;
    else warnings.push(`OWNER_LOCAL_TIMEZONE "${localRaw}" is not a valid IANA timezone; it is ignored`);
  }

  const ownerEmail = strVar(env, 'OWNER_EMAIL');
  if (ownerEmail && !isValidEmail(ownerEmail)) throw new ConfigError('OWNER_EMAIL must be a valid email address');
  // Everyone who gets lead notifications (bookings, reminders, contact form): OWNER_EMAIL plus NOTIFY_EMAILS.
  const extraNotify = strVar(env, 'NOTIFY_EMAILS').split(',').map((s) => s.trim()).filter(Boolean);
  for (const addr of extraNotify) {
    if (!isValidEmail(addr)) throw new ConfigError('NOTIFY_EMAILS must be a comma-separated list of valid email addresses');
  }
  const seen = new Set();
  const notifyEmails = [ownerEmail, ...extraNotify].filter((a) => a && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()));

  const clientId = strVar(env, 'GOOGLE_CLIENT_ID');
  const clientSecret = strVar(env, 'GOOGLE_CLIENT_SECRET');
  const refreshToken = strVar(env, 'GOOGLE_REFRESH_TOKEN');
  const googleConfigured = Boolean(clientId && clientSecret && refreshToken);
  const busyCalendarIds = [
    ...new Set(strVar(env, 'BUSY_CALENDAR_IDS', 'primary').split(',').map((s) => s.trim()).filter(Boolean)),
  ];

  const resendKey = strVar(env, 'RESEND_API_KEY');
  const emailFrom = strVar(env, 'EMAIL_FROM');
  // 'sendmail' uses the server's own mail system (Postfix); no API key needed. Default 'resend' keeps old setups working.
  const emailTransport = strVar(env, 'EMAIL_TRANSPORT', 'resend') || 'resend';
  if (!['resend', 'sendmail'].includes(emailTransport)) throw new ConfigError('EMAIL_TRANSPORT must be "resend" or "sendmail"');

  const slackUrl = strVar(env, 'SLACK_WEBHOOK_URL');
  if (slackUrl && !slackUrl.startsWith('https://')) throw new ConfigError('SLACK_WEBHOOK_URL must be an https URL');

  // Optional Cloudflare Turnstile on POST /book. Both keys are needed; setting only one is a mistake, not "off".
  const turnstileSiteKey = strVar(env, 'TURNSTILE_SITE_KEY');
  const turnstileSecretKey = strVar(env, 'TURNSTILE_SECRET_KEY');
  if (Boolean(turnstileSiteKey) !== Boolean(turnstileSecretKey)) {
    throw new ConfigError('TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must both be set, or both left empty to turn the CAPTCHA off');
  }

  return {
    port: intVar(env, 'PORT', 9300, { min: 1, max: 65535 }),
    host: strVar(env, 'HOST', '127.0.0.1') || '127.0.0.1',
    publicSiteUrl,
    allowedOrigins,
    owner: {
      name: strVar(env, 'OWNER_NAME', 'Trusted Tech Leader'),
      email: ownerEmail,
      notifyEmails,
      timezone,
      localTimezone,
    },
    google: {
      configured: googleConfigured,
      clientId,
      clientSecret,
      refreshToken,
      bookingCalendarId: strVar(env, 'BOOKING_CALENDAR_ID', 'primary') || 'primary',
      busyCalendarIds: busyCalendarIds.length ? busyCalendarIds : ['primary'],
    },
    availability: {
      meetingMinutes: intVar(env, 'MEETING_MINUTES', 20, { min: 5, max: 480 }),
      bufferMinutes: intVar(env, 'BUFFER_MINUTES', 10, { min: 0, max: 240 }),
      stepMinutes: intVar(env, 'SLOT_STEP_MINUTES', 30, { min: 5, max: 480 }),
      minNoticeHours: intVar(env, 'MIN_NOTICE_HOURS', 12, { min: 0, max: 8760 }),
      maxDaysAhead: intVar(env, 'MAX_DAYS_AHEAD', 30, { min: 1, max: 365 }),
      workingHours: parseWorkingHours(env.WORKING_HOURS),
    },
    email: {
      configured: Boolean(emailFrom && (emailTransport === 'sendmail' || resendKey)),
      transport: emailTransport,
      sendmailPath: strVar(env, 'SENDMAIL_PATH', '/usr/sbin/sendmail') || '/usr/sbin/sendmail',
      apiKey: resendKey,
      from: emailFrom,
    },
    slack: {
      configured: Boolean(slackUrl),
      webhookUrl: slackUrl,
    },
    turnstile: {
      enabled: Boolean(turnstileSiteKey && turnstileSecretKey),
      // siteKey is public (sent to the page). secretKey is private: never log it, never return it.
      siteKey: turnstileSiteKey || null,
      secretKey: turnstileSecretKey || null,
    },
    reminders: {
      intervalMinutes: intVar(env, 'REMINDER_INTERVAL_MINUTES', 5, { min: 1, max: 60 }),
    },
    // Global cap on new bookings (POST /book) across all clients. See booking-cap.mjs.
    bookingCap: {
      maxPerHour: intVar(env, 'BOOKING_MAX_PER_HOUR', 10, { min: 1, max: 1000 }),
      maxPerDay: intVar(env, 'BOOKING_MAX_PER_DAY', 30, { min: 1, max: 10000 }),
    },
    storage: {
      // Google Calendar when GOOGLE_* is fully configured, otherwise the local JSON file store.
      mode: googleConfigured ? 'google' : 'file',
      dataDir: resolveDataDir(strVar(env, 'DATA_DIR', DEFAULT_DATA_DIR)),
      meetingLink: parseMeetingLink(strVar(env, 'MEETING_LINK')),
    },
    envFileLoaded: false,
    /** Non-fatal configuration problems, logged as warnings at startup. */
    warnings,
  };
}

/** Addresses that receive lead notifications. Falls back to OWNER_EMAIL for hand-built configs. @param {any} config */
export function ownerRecipients(config) {
  return config.owner.notifyEmails?.length ? config.owner.notifyEmails : [config.owner.email].filter(Boolean);
}

/**
 * Loads booking-server/.env (if present) into process.env, then parses config.
 * Values already set in the real environment win over the file.
 * @param {{ env?: Record<string, string | undefined>, envFile?: string }} [options]
 */
export function loadConfig({ env = process.env, envFile = ENV_FILE } = {}) {
  let envFileLoaded = false;
  if (env === process.env && existsSync(envFile)) {
    process.loadEnvFile(envFile);
    envFileLoaded = true;
  }
  const config = parseConfig(env);
  config.envFileLoaded = envFileLoaded;
  return config;
}

/**
 * Non-secret summary for the startup log.
 * @param {ReturnType<typeof parseConfig>} config
 */
export function describeConfig(config) {
  return {
    port: config.port,
    host: config.host,
    publicSiteUrl: config.publicSiteUrl,
    allowedOrigins: config.allowedOrigins,
    envFileLoaded: config.envFileLoaded,
    storage: config.storage.mode,
    dataDir: config.storage.mode === 'file' ? config.storage.dataDir : undefined,
    meetingLink: Boolean(config.storage.meetingLink),
    ownerTimezone: config.owner.timezone,
    ownerLocalTimezone: config.owner.localTimezone,
    bookingCalendarId: config.google.bookingCalendarId,
    busyCalendarCount: config.google.busyCalendarIds.length,
    google: config.google.configured,
    email: config.email.configured,
    slack: config.slack.configured,
    turnstile: config.turnstile.enabled,
    meetingMinutes: config.availability.meetingMinutes,
    bufferMinutes: config.availability.bufferMinutes,
    stepMinutes: config.availability.stepMinutes,
    minNoticeHours: config.availability.minNoticeHours,
    maxDaysAhead: config.availability.maxDaysAhead,
  };
}
