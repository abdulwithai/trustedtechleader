/**
 * Feature plug-ins. Each feature lives in its own folder (forms/, chat/, campaigns/) and is wired in here
 * and in server.mjs, so feature work never edits the shared files. Loaded only when the CRM is on.
 *
 * A feature module default-exports `async createFeature(deps)` and returns a Feature:
 *
 * @typedef {{
 *   config: object,
 *   leadStore: { recordEvent: Function, get: Function, update: Function, list: Function },
 *   email: { configured: boolean, send: (msg: object) => Promise<unknown> },
 *   log: { debug: Function, info: Function, warn: Function, error: Function },
 *   dataDir: string,
 *   now: () => number,
 *   publicSiteUrl: string,
 * }} FeatureDeps
 *
 * @typedef {'reads' | 'writes' | 'contact' | 'chat' | 'chatPoll' | 'forms' | 'none'} FeatureLimiter
 *   Which rate limiter guards a public route ('none' = no limit). reads, writes and contact are the built-in
 *   booking limiters. chat (60 per 10 min per IP), chatPoll (40 per min) and forms (10 per 10 min) are
 *   feature limiters defined in server.mjs and overridable through the `limits` option.
 *
 * @typedef {{
 *   limiter: FeatureLimiter,
 *   body?: boolean,
 *   run: (ctx: { url: URL, body: Record<string, unknown>, headers: Record<string, unknown>, ip: string,
 *     verifyCaptcha: (body: Record<string, unknown>) => Promise<void> }) =>
 *     Promise<{ status?: number, body: unknown }>,
 * }} FeaturePublicRoute
 *   Served under /api/booking. Key is 'METHOD /path' (e.g. 'POST /forms/submit'). No auth. CORS as booking routes.
 *
 * @typedef {{
 *   req: import('node:http').IncomingMessage,
 *   url: URL,
 *   params: RegExpMatchArray,
 *   body: Record<string, unknown>,
 * }} CrmRouteContext
 *
 * @typedef {{ status?: number, body: unknown }
 *   | { status?: number, raw: { contentType: string, body: string | Buffer, filename?: string } }} CrmRouteResult
 *   A raw result is sent as is (e.g. CSV). `filename` adds a download header.
 *
 * @typedef {{
 *   method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
 *   pattern: RegExp,
 *   body?: boolean,
 *   run: (ctx: CrmRouteContext) => Promise<CrmRouteResult>,
 * }} FeatureCrmRoute
 *   Served under /crm/api/. `pattern` is matched against the path after /crm/api (e.g. /^\/forms\/([a-z0-9-]+)$/).
 *   Login, the CSRF header (X-CRM-Request: 1) and the JSON body check apply exactly as for built-in CRM routes.
 *   `body` defaults to true for non-GET methods, false for GET.
 *
 * @typedef {{
 *   onBooked?: (bookingId: string, data: object) => unknown,
 *   onRescheduled?: (bookingId: string, data: object) => unknown,
 *   onCancelled?: (bookingId: string, data: object) => unknown,
 * }} FeatureBookingHook
 *
 * @typedef {{ name: string, intervalMs: number, run: () => unknown }} FeatureJob
 *   Started with setInterval (unref'd). A run never overlaps the previous one. Errors are logged without data.
 *
 * @typedef {{
 *   name: string,
 *   publicRoutes?: Record<string, FeaturePublicRoute>,
 *   crmRoutes?: FeatureCrmRoute[],
 *   bookingHook?: FeatureBookingHook,
 *   jobs?: FeatureJob[],
 *   uiScript?: string,
 * }} Feature
 *   uiScript is a file in crm-ui/ (lowercase letters and hyphens, ending in .js), e.g. 'forms.js'.
 *   The CRM loads it after sign-in; the script calls window.TTLCRM.registerView().
 */

/** Feature modules, in load order. Each folder's index.mjs default-exports createFeature. */
const FEATURE_MODULES = Object.freeze(['./forms/index.mjs', './chat/index.mjs', './campaigns/index.mjs']);
const LIMITERS = Object.freeze(['reads', 'writes', 'contact', 'chat', 'chatPoll', 'forms', 'none']);
const CRM_METHODS = Object.freeze(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const HOOK_METHODS = Object.freeze(['onBooked', 'onRescheduled', 'onCancelled']);
const NAME_RE = /^[a-z][a-z0-9-]*$/;
const PUBLIC_KEY_RE = /^(GET|POST|PUT|PATCH|DELETE) \/\S*$/;

/**
 * Checks a feature's shape. Throws with the feature name on the first problem, so a bad feature stops startup.
 * @param {any} feature
 * @param {string} where module path, for the error message
 * @returns {Feature}
 */
export function validateFeature(feature, where = 'feature') {
  const fail = (/** @type {string} */ reason) => {
    throw new Error(`Invalid feature from ${where}: ${reason}`);
  };
  if (!feature || typeof feature !== 'object') fail('createFeature must return an object');
  if (typeof feature.name !== 'string' || !NAME_RE.test(feature.name)) fail('name must be lowercase letters, digits and hyphens');
  const who = `feature "${feature.name}"`;

  if (feature.publicRoutes !== undefined) {
    if (!feature.publicRoutes || typeof feature.publicRoutes !== 'object') fail(`${who}: publicRoutes must be an object`);
    for (const [key, def] of Object.entries(feature.publicRoutes)) {
      if (!PUBLIC_KEY_RE.test(key)) fail(`${who}: route key "${key}" must look like 'METHOD /path'`);
      if (!def || !LIMITERS.includes(def.limiter)) fail(`${who}: route "${key}" needs limiter one of ${LIMITERS.join(', ')}`);
      if (typeof def.run !== 'function') fail(`${who}: route "${key}" needs a run function`);
    }
  }
  if (feature.crmRoutes !== undefined) {
    if (!Array.isArray(feature.crmRoutes)) fail(`${who}: crmRoutes must be an array`);
    for (const route of feature.crmRoutes) {
      if (!CRM_METHODS.includes(route?.method)) fail(`${who}: crm route method must be one of ${CRM_METHODS.join(', ')}`);
      if (!(route.pattern instanceof RegExp)) fail(`${who}: crm route needs a RegExp pattern`);
      if (typeof route.run !== 'function') fail(`${who}: crm route needs a run function`);
    }
  }
  if (feature.bookingHook !== undefined) {
    if (!feature.bookingHook || typeof feature.bookingHook !== 'object') fail(`${who}: bookingHook must be an object`);
    for (const method of HOOK_METHODS) {
      if (feature.bookingHook[method] !== undefined && typeof feature.bookingHook[method] !== 'function') {
        fail(`${who}: bookingHook.${method} must be a function`);
      }
    }
  }
  if (feature.jobs !== undefined) {
    if (!Array.isArray(feature.jobs)) fail(`${who}: jobs must be an array`);
    for (const job of feature.jobs) {
      if (typeof job?.name !== 'string' || job.name === '') fail(`${who}: each job needs a name`);
      if (!Number.isInteger(job.intervalMs) || job.intervalMs < 1) fail(`${who}: job "${job.name}" needs a whole-number intervalMs`);
      if (typeof job.run !== 'function') fail(`${who}: job "${job.name}" needs a run function`);
    }
  }
  if (feature.uiScript !== undefined && typeof feature.uiScript !== 'string') fail(`${who}: uiScript must be a file name`);
  return feature;
}

/**
 * Loads every feature module in FEATURE_MODULES order and validates the result.
 * @param {FeatureDeps} deps
 * @returns {Promise<Feature[]>}
 */
export async function loadFeatures(deps) {
  /** @type {Feature[]} */
  const features = [];
  for (const spec of FEATURE_MODULES) {
    const mod = await import(spec);
    if (typeof mod.default !== 'function') throw new Error(`Feature module ${spec} has no default createFeature export`);
    const feature = validateFeature(await mod.default(deps), spec);
    if (features.some((f) => f.name === feature.name)) throw new Error(`Duplicate feature name: ${feature.name}`);
    features.push(feature);
  }
  collectPublicRoutes(features); // throws on a duplicate public route
  collectCrmRoutes(features); // throws on a duplicate CRM route
  return features;
}

/**
 * Merges the public routes of all features into one table. A key defined twice is an error.
 * @param {Feature[]} features
 * @returns {Record<string, FeaturePublicRoute>}
 */
export function collectPublicRoutes(features) {
  /** @type {Record<string, FeaturePublicRoute>} */
  const out = {};
  for (const feature of features) {
    for (const [key, def] of Object.entries(feature.publicRoutes ?? {})) {
      if (Object.hasOwn(out, key)) throw new Error(`Route collision: ${key} is defined by more than one feature`);
      out[key] = def;
    }
  }
  return out;
}

/**
 * Merges the CRM routes of all features. The same method and pattern source defined twice is an error.
 * @param {Feature[]} features
 * @returns {FeatureCrmRoute[]}
 */
export function collectCrmRoutes(features) {
  /** @type {Map<string, string>} */
  const seen = new Map();
  /** @type {FeatureCrmRoute[]} */
  const out = [];
  for (const feature of features) {
    for (const route of feature.crmRoutes ?? []) {
      const key = `${route.method} ${route.pattern.source}`;
      if (seen.has(key)) throw new Error(`CRM route collision: ${key} is defined by feature "${seen.get(key)}" and feature "${feature.name}"`);
      seen.set(key, feature.name);
      out.push(route);
    }
  }
  return out;
}

/** How long shutdown waits for a running feature job before exiting anyway. */
export const FEATURE_JOB_DRAIN_MS = 15_000;

/**
 * Starts every feature job on its own interval. A run that is still going when the next tick comes is skipped,
 * so a job never overlaps itself. Errors are logged by name and error code only, never the error message.
 * @param {Feature[]} features
 * @param {{ log: { error: (msg: string) => void, info?: (msg: string) => void } }} options
 * @returns {{ stop: () => void, settled: () => Promise<void>, count: number }}
 */
export function startFeatureJobs(features, { log }) {
  /** @type {ReturnType<typeof setInterval>[]} */
  const timers = [];
  /** @type {Set<Promise<void>>} */
  const inFlight = new Set();
  for (const feature of features) {
    for (const job of feature.jobs ?? []) {
      let running = false;
      const label = `${feature.name}/${job.name}`;
      const timer = setInterval(() => {
        if (running) return;
        running = true;
        const run = (async () => {
          try {
            await job.run();
          } catch (err) {
            log.error(`Feature job failed: ${label} (${/** @type {any} */ (err)?.code ?? /** @type {any} */ (err)?.name ?? 'error'})`);
          } finally {
            running = false;
          }
        })();
        inFlight.add(run);
        run.finally(() => inFlight.delete(run));
      }, job.intervalMs);
      timer.unref();
      timers.push(timer);
    }
  }
  let stopped = false;
  return {
    count: timers.length,
    stop() {
      if (stopped) return;
      stopped = true;
      for (const timer of timers) clearInterval(timer);
    },
    /** Resolves when no job run is in progress. */
    async settled() {
      while (inFlight.size) await Promise.allSettled([...inFlight]);
    },
  };
}

/**
 * Stops the feature jobs (no new runs) and waits for a run already in progress, up to timeoutMs.
 * @param {{ stop: () => void, settled: () => Promise<void> }} jobs the handle from startFeatureJobs
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ timedOut: boolean }>}
 */
export async function stopFeatureJobs(jobs, { timeoutMs = FEATURE_JOB_DRAIN_MS } = {}) {
  jobs.stop();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
    timer.unref();
  });
  const outcome = await Promise.race([jobs.settled().then(() => 'done'), timeout]);
  clearTimeout(timer);
  return { timedOut: outcome === 'timeout' };
}
