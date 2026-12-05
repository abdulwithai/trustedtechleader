/**
 * HTTP wiring for campaigns: the public unsubscribe route and the CRM routes (served under /crm/api, behind login).
 */

const ID = '([A-Za-z0-9-]{1,80})';
const re = (/** @type {string} */ source) => new RegExp(`^${source}$`);

/**
 * @param {{ unsubscribe: (token: unknown) => Promise<boolean> }} engine
 */
export function createPublicRoutes(engine) {
  return {
    'POST /campaigns/unsubscribe': {
      // Same answer for every valid token, whether or not the address was already suppressed (no email leak).
      limiter: 'contact',
      body: true,
      run: async ({ body }) => {
        const ok = await engine.unsubscribe(body.t);
        if (!ok) {
          return { status: 400, body: { error: 'invalid_token', message: 'This unsubscribe link is not valid. Reply to any campaign email and we will remove you.' } };
        }
        return { body: { ok: true, message: 'You have been unsubscribed from campaign emails.' } };
      },
    },
  };
}

/**
 * @param {ReturnType<typeof import('./admin.mjs').createCampaignAdmin>} admin
 * @returns {Array<{ method: string, pattern: RegExp, body?: boolean, run: (ctx: { params: RegExpMatchArray, body: Record<string, unknown> }) => Promise<{ status?: number, body: unknown }> }>}
 */
export function createCrmRoutes(admin) {
  const id = (/** @type {{ params: RegExpMatchArray }} */ ctx) => String(ctx.params[1]);
  return [
    { method: 'GET', pattern: re('/campaigns/overview'), run: () => admin.overview() },

    { method: 'GET', pattern: re('/campaigns/templates'), run: () => admin.listTemplates() },
    { method: 'POST', pattern: re('/campaigns/templates'), run: ({ body }) => admin.createTemplate(body) },
    { method: 'POST', pattern: re('/campaigns/templates/preview'), run: ({ body }) => admin.previewTemplate(body) },
    { method: 'PATCH', pattern: re(`/campaigns/templates/${ID}`), run: (ctx) => admin.updateTemplate(id(ctx), ctx.body) },
    { method: 'DELETE', pattern: re(`/campaigns/templates/${ID}`), run: (ctx) => admin.deleteTemplate(id(ctx)) },

    { method: 'POST', pattern: re('/campaigns/segment-count'), run: ({ body }) => admin.segmentCount(body) },
    { method: 'GET', pattern: re('/campaigns/broadcasts'), run: () => admin.listBroadcasts() },
    { method: 'POST', pattern: re('/campaigns/broadcasts'), run: ({ body }) => admin.createBroadcast(body) },
    { method: 'PATCH', pattern: re(`/campaigns/broadcasts/${ID}`), run: (ctx) => admin.updateBroadcast(id(ctx), ctx.body) },
    { method: 'DELETE', pattern: re(`/campaigns/broadcasts/${ID}`), run: (ctx) => admin.deleteBroadcast(id(ctx)) },
    { method: 'POST', pattern: re(`/campaigns/broadcasts/${ID}/schedule`), run: (ctx) => admin.scheduleBroadcast(id(ctx), ctx.body) },
    { method: 'POST', pattern: re(`/campaigns/broadcasts/${ID}/unschedule`), run: (ctx) => admin.unscheduleBroadcast(id(ctx)) },
    { method: 'POST', pattern: re(`/campaigns/broadcasts/${ID}/cancel`), run: (ctx) => admin.cancelBroadcast(id(ctx)) },

    { method: 'GET', pattern: re('/campaigns/sequences'), run: () => admin.listSequences() },
    { method: 'POST', pattern: re('/campaigns/sequences'), run: ({ body }) => admin.createSequence(body) },
    { method: 'PATCH', pattern: re(`/campaigns/sequences/${ID}`), run: (ctx) => admin.updateSequence(id(ctx), ctx.body) },
    { method: 'POST', pattern: re(`/campaigns/sequences/${ID}/enroll`), run: (ctx) => admin.enrollLead(id(ctx), ctx.body) },

    { method: 'GET', pattern: re('/campaigns/reviews'), run: () => admin.reviewRequests() },

    { method: 'GET', pattern: re('/campaigns/suppression'), run: () => admin.listSuppression() },
    // Addresses go in the body, not the URL.
    { method: 'POST', pattern: re('/campaigns/suppression'), run: ({ body }) => admin.addSuppression(body) },
    { method: 'POST', pattern: re('/campaigns/suppression/remove'), run: ({ body }) => admin.removeSuppression(body) },
  ];
}
