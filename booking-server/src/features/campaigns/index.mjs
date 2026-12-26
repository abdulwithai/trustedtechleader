import { createCampaignAdmin } from './admin.mjs';
import { createCampaignEngine } from './engine.mjs';
import { createPublicRoutes, createCrmRoutes } from './routes.mjs';
import { readCampaignSettings } from './settings.mjs';
import { createCampaignStore } from './store.mjs';

/**
 * Campaigns feature: email broadcasts to lead segments, drip sequences, and review requests after calls.
 * Sends go through the shared email sender, at most CAMPAIGN_MAX_PER_HOUR per rolling hour, and every email
 * carries an unsubscribe link and the postal address. See docs/campaigns.md.
 *
 * Loaded with deps from server.mjs. With no leadStore or dataDir it registers only its name (for example in tests
 * that call loadFeatures({})).
 *
 * @param {import('../index.mjs').FeatureDeps | Record<string, never>} [deps]
 */
export default async function createFeature(deps = {}) {
  const { leadStore, email, dataDir } = /** @type {any} */ (deps);
  const log = /** @type {any} */ (deps).log ?? { debug() {}, info() {}, warn() {}, error() {} };
  const settings = readCampaignSettings(process.env);
  for (const warning of settings.warnings) log.warn(warning);
  if (!leadStore || !dataDir) return { name: 'campaigns' };

  const now = /** @type {any} */ (deps).now ?? (() => Date.now());
  const store = await createCampaignStore({ dataDir });
  const engine = createCampaignEngine({
    store,
    leadStore,
    email,
    log,
    now,
    settings,
    publicSiteUrl: /** @type {any} */ (deps).publicSiteUrl || 'https://trustedtechleader.com',
  });
  const admin = createCampaignAdmin({ store, leadStore, engine, email, now });

  return {
    name: 'campaigns',
    publicRoutes: createPublicRoutes(engine),
    crmRoutes: createCrmRoutes(admin),
    jobs: [{ name: 'tick', intervalMs: 60_000, run: () => engine.runJob() }],
    bookingHook: engine.bookingHook,
    uiScript: 'campaigns.js',
  };
}
