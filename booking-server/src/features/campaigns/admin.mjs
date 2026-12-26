import { randomUUID } from 'node:crypto';
import { ApiError } from '../../errors.mjs';
import { DAY_MS, MAX_RECIPIENTS, planRecipients, suppressedSet } from './engine.mjs';
import { mergeValues, renderEmail, renderInline, templateProblems } from './render.mjs';
import { cleanBody, cleanDateTime, cleanEmail, cleanSegment, cleanSteps, cleanText, cleanTrigger, invalid, requireObject } from './validate.mjs';

/**
 * CRM operations for campaigns. Each function returns { status?, body } and throws ApiError for bad input.
 * The CRM handler turns ApiError into the JSON error response. Messages never echo a submitted value.
 */

const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
const SAMPLE = { name: 'Jane Example', firstName: 'Jane', company: 'Example Co' };
const BROADCAST_EDITABLE = ['draft'];

/**
 * @template T
 * @param {T[]} list
 * @param {string} id
 * @param {string} what
 * @returns {T}
 */
function findOr404(list, id, what) {
  const found = list.find((x) => /** @type {any} */ (x).id === id);
  if (!found) throw new ApiError(404, 'not_found', `${what} not found.`);
  return found;
}

/** @param {number} recipients @param {number} perHour */
const estimateHours = (recipients, perHour) => Math.ceil((recipients / perHour) * 10) / 10;

/**
 * @param {{
 *   store: { read: () => any, update: <R>(fn: (draft: any) => R) => Promise<R> },
 *   leadStore: { list: Function },
 *   engine: { address: string, settings: { maxPerHour: number, reviewUrl: string, reviewDelayHours: number, warnings: string[] } },
 *   email: { configured: boolean },
 *   now?: () => number,
 * }} deps
 */
export function createCampaignAdmin({ store, leadStore, engine, email, now = () => Date.now() }) {
  const { settings } = engine;
  const address = engine.address;

  /** Only checks that a template id exists in the store snapshot. */
  const requireTemplate = (/** @type {any} */ data, /** @type {string} */ id) => {
    if (!data.templates.some((t) => t.id === id)) throw invalid('Choose a template that exists.');
    return id;
  };

  return {
    /** Settings and queue counts for the Overview panel. */
    async overview() {
      const data = store.read();
      const t = now();
      return {
        body: {
          settings: {
            maxPerHour: settings.maxPerHour,
            postalAddressSet: Boolean(address),
            emailConfigured: Boolean(email?.configured),
            reviewRequests: { enabled: Boolean(settings.reviewUrl), delayHours: settings.reviewDelayHours },
            maxRecipients: MAX_RECIPIENTS,
          },
          counts: {
            templates: data.templates.length,
            broadcastsActive: data.broadcasts.filter((b) => ['scheduled', 'sending'].includes(b.status)).length,
            sequencesActive: data.sequences.filter((s) => s.active).length,
            queued: data.outbox.filter((i) => i.status === 'queued' || i.status === 'sending').length,
            sentLastHour: data.outbox.filter((i) => i.status === 'sent' && t - i.sentAt < 3_600_000).length,
            failed: data.outbox.filter((i) => i.status === 'failed').length,
            suppressed: data.suppression.length,
          },
          warnings: settings.warnings,
        },
      };
    },

    // ---- Templates ----------------------------------------------------------------------------

    async listTemplates() {
      return { body: { templates: store.read().templates } };
    },

    /** @param {unknown} input */
    async createTemplate(input) {
      const body = requireObject(input);
      const t = now();
      const tpl = {
        id: randomUUID(),
        name: cleanText(body.name, 'Name', 120),
        subject: cleanText(body.subject, 'Subject', 300),
        body: cleanBody(body.body),
        createdAt: iso(t),
        updatedAt: iso(t),
      };
      const problems = templateProblems(tpl);
      if (problems.length) throw invalid(problems.join(' '));
      await store.update((d) => d.templates.push(tpl));
      return { status: 201, body: { template: tpl } };
    },

    /** @param {string} id @param {unknown} input */
    async updateTemplate(id, input) {
      const body = requireObject(input);
      const current = findOr404(store.read().templates, id, 'Template');
      const next = {
        name: body.name !== undefined ? cleanText(body.name, 'Name', 120) : current.name,
        subject: body.subject !== undefined ? cleanText(body.subject, 'Subject', 300) : current.subject,
        body: body.body !== undefined ? cleanBody(body.body) : current.body,
      };
      const problems = templateProblems(next);
      if (problems.length) throw invalid(problems.join(' '));
      const updated = await store.update((d) => {
        const cur = d.templates.find((t) => t.id === id);
        if (!cur) return null;
        Object.assign(cur, next, { updatedAt: iso(now()) });
        return structuredClone(cur);
      });
      if (!updated) throw new ApiError(404, 'not_found', 'Template not found.');
      return { body: { template: updated } };
    },

    /** @param {string} id */
    async deleteTemplate(id) {
      const data = store.read();
      findOr404(data.templates, id, 'Template');
      const used = data.broadcasts.some((b) => b.templateId === id && ['draft', 'scheduled', 'sending'].includes(b.status))
        || data.sequences.some((s) => s.steps.some((st) => st.templateId === id));
      if (used) throw new ApiError(409, 'template_in_use', 'This template is used by a sequence or an open broadcast. Remove it from those first.');
      await store.update((d) => {
        d.templates = d.templates.filter((t) => t.id !== id);
      });
      return { body: { ok: true } };
    },

    /** Renders a template with sample values. Nothing is sent. */
    async previewTemplate(input) {
      const body = requireObject(input);
      const draft = { subject: String(body.subject ?? ''), body: cleanBody(body.body) };
      const problems = templateProblems(draft);
      const rendered = renderEmail({
        body: draft.body || ' ',
        subject: draft.subject || ' ',
        values: mergeValues(SAMPLE),
        unsubscribeUrl: 'https://trustedtechleader.com/unsubscribe/?t=preview',
        address: address || '[postal address appears here once CAMPAIGN_SENDER_ADDRESS_LINE is set]',
      });
      return { body: { subject: renderInline(draft.subject, mergeValues(SAMPLE)), text: rendered.text, problems } };
    },

    // ---- Segments and broadcasts --------------------------------------------------------------

    /** @param {unknown} input */
    async segmentCount(input) {
      const body = requireObject(input);
      const segment = cleanSegment(body.segment);
      const leads = await leadStore.list();
      const plan = planRecipients(segment, leads, suppressedSet(store.read()));
      return {
        body: {
          matched: plan.matched,
          eligible: plan.eligible.length,
          suppressed: plan.suppressed,
          duplicates: plan.duplicates,
          noEmail: plan.noEmail,
          maxRecipients: MAX_RECIPIENTS,
          estimatedHours: estimateHours(plan.eligible.length, settings.maxPerHour),
        },
      };
    },

    async listBroadcasts() {
      const data = store.read();
      return { body: { broadcasts: [...data.broadcasts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) } };
    },

    /** @param {unknown} input */
    async createBroadcast(input) {
      const body = requireObject(input);
      const data = store.read();
      const t = now();
      const broadcast = {
        id: randomUUID(),
        name: cleanText(body.name, 'Name', 120),
        templateId: requireTemplate(data, String(body.templateId ?? '')),
        segment: cleanSegment(body.segment),
        status: 'draft',
        scheduledAt: null,
        startedAt: null,
        finishedAt: null,
        cancelReason: null,
        stats: { queued: 0, sent: 0, failed: 0, skipped: 0 },
        createdAt: iso(t),
        updatedAt: iso(t),
      };
      await store.update((d) => d.broadcasts.push(broadcast));
      return { status: 201, body: { broadcast } };
    },

    /** @param {string} id @param {unknown} input */
    async updateBroadcast(id, input) {
      const body = requireObject(input);
      const data = store.read();
      const current = findOr404(data.broadcasts, id, 'Broadcast');
      if (!BROADCAST_EDITABLE.includes(current.status)) throw new ApiError(409, 'not_editable', 'Only drafts can be edited. Unschedule or cancel it first.');
      const next = {
        name: body.name !== undefined ? cleanText(body.name, 'Name', 120) : current.name,
        templateId: body.templateId !== undefined ? requireTemplate(data, String(body.templateId)) : current.templateId,
        segment: body.segment !== undefined ? cleanSegment(body.segment) : current.segment,
      };
      const updated = await store.update((d) => {
        const cur = d.broadcasts.find((b) => b.id === id);
        if (!cur || cur.status !== 'draft') return null;
        Object.assign(cur, next, { updatedAt: iso(now()) });
        return structuredClone(cur);
      });
      if (!updated) throw new ApiError(409, 'not_editable', 'Only drafts can be edited.');
      return { body: { broadcast: updated } };
    },

    /** @param {string} id */
    async deleteBroadcast(id) {
      const current = findOr404(store.read().broadcasts, id, 'Broadcast');
      if (current.status !== 'draft') throw new ApiError(409, 'not_deletable', 'Only drafts can be deleted. Cancel a scheduled broadcast instead.');
      await store.update((d) => {
        d.broadcasts = d.broadcasts.filter((b) => b.id !== id || b.status !== 'draft');
      });
      return { body: { ok: true } };
    },

    /**
     * Schedules a broadcast for a time, or now. Refused without a postal address and for lists over the limit.
     * @param {string} id @param {unknown} input
     */
    async scheduleBroadcast(id, input) {
      const body = requireObject(input);
      const data = store.read();
      const current = findOr404(data.broadcasts, id, 'Broadcast');
      if (!['draft', 'scheduled'].includes(current.status)) throw new ApiError(409, 'not_schedulable', 'This broadcast cannot be scheduled.');
      if (!address) {
        throw new ApiError(409, 'postal_address_missing', 'Set CAMPAIGN_SENDER_ADDRESS_LINE on the server before sending. Campaign emails are refused until a postal address is set.');
      }
      requireTemplate(data, current.templateId);
      const t = now();
      let at;
      if (body.sendNow === true) {
        at = t;
      } else {
        const iso8601 = cleanDateTime(body.scheduledAt);
        if (!iso8601) throw invalid('Pick a date and time to schedule, or send now.');
        at = Date.parse(iso8601);
        if (at < t) throw invalid('Pick a time in the future.');
      }
      const plan = planRecipients(current.segment, await leadStore.list(), suppressedSet(data));
      if (!plan.eligible.length) throw invalid('No one in this segment can be emailed (after suppression). Change the segment.');
      if (plan.eligible.length > MAX_RECIPIENTS) {
        throw invalid(`This segment has ${plan.eligible.length} recipients. Broadcasts are limited to ${MAX_RECIPIENTS} per send. Narrow the segment.`);
      }
      const updated = await store.update((d) => {
        const cur = d.broadcasts.find((b) => b.id === id);
        if (!cur || !['draft', 'scheduled'].includes(cur.status)) return null;
        Object.assign(cur, { status: 'scheduled', scheduledAt: at, updatedAt: iso(t) });
        return structuredClone(cur);
      });
      if (!updated) throw new ApiError(409, 'not_schedulable', 'This broadcast cannot be scheduled.');
      const warnings = email?.configured ? [] : ['Email is not configured on the server, so nothing will be sent until it is.'];
      return {
        body: {
          broadcast: updated,
          eligible: plan.eligible.length,
          estimatedHours: estimateHours(plan.eligible.length, settings.maxPerHour),
          warnings,
        },
      };
    },

    /** @param {string} id */
    async unscheduleBroadcast(id) {
      const current = findOr404(store.read().broadcasts, id, 'Broadcast');
      if (current.status !== 'scheduled') throw new ApiError(409, 'not_unschedulable', 'Only scheduled broadcasts can be unscheduled.');
      const updated = await store.update((d) => {
        const cur = d.broadcasts.find((b) => b.id === id);
        if (!cur || cur.status !== 'scheduled') return null;
        Object.assign(cur, { status: 'draft', scheduledAt: null, updatedAt: iso(now()) });
        return structuredClone(cur);
      });
      if (!updated) throw new ApiError(409, 'not_unschedulable', 'Only scheduled broadcasts can be unscheduled.');
      return { body: { broadcast: updated } };
    },

    /** Cancels a broadcast. Emails still in the queue for it are cancelled too; emails already sent stay sent. */
    async cancelBroadcast(id) {
      const current = findOr404(store.read().broadcasts, id, 'Broadcast');
      if (!['draft', 'scheduled', 'sending'].includes(current.status)) throw new ApiError(409, 'not_cancellable', 'This broadcast has already finished.');
      const t = now();
      const updated = await store.update((d) => {
        const cur = d.broadcasts.find((b) => b.id === id);
        if (!cur || !['draft', 'scheduled', 'sending'].includes(cur.status)) return null;
        for (const i of d.outbox) {
          if (i.refId === id && i.kind === 'broadcast' && i.status === 'queued') Object.assign(i, { status: 'cancelled', html: '', text: '' });
        }
        Object.assign(cur, { status: 'cancelled', cancelReason: 'cancelled by owner', finishedAt: iso(t), updatedAt: iso(t) });
        return structuredClone(cur);
      });
      if (!updated) throw new ApiError(409, 'not_cancellable', 'This broadcast has already finished.');
      return { body: { broadcast: updated } };
    },

    // ---- Sequences ----------------------------------------------------------------------------

    async listSequences() {
      const data = store.read();
      const sequences = data.sequences.map((s) => {
        const mine = data.enrollments.filter((e) => e.sequenceId === s.id);
        return { ...s, enrolled: mine.length, inProgress: mine.filter((e) => !e.done).length };
      });
      return { body: { sequences, templates: data.templates.map((t) => ({ id: t.id, name: t.name })) } };
    },

    /** @param {unknown} input */
    async createSequence(input) {
      const body = requireObject(input);
      const data = store.read();
      const t = now();
      const trig = cleanTrigger(body.trigger, body.triggerTag);
      const steps = cleanSteps(body.steps);
      for (const step of steps) requireTemplate(data, step.templateId);
      const sequence = {
        id: randomUUID(),
        name: cleanText(body.name, 'Name', 120),
        ...trig,
        steps,
        active: false,
        activatedAt: null,
        createdAt: iso(t),
        updatedAt: iso(t),
      };
      await store.update((d) => d.sequences.push(sequence));
      return { status: 201, body: { sequence } };
    },

    /** @param {string} id @param {unknown} input */
    async updateSequence(id, input) {
      const body = requireObject(input);
      const data = store.read();
      const current = findOr404(data.sequences, id, 'Sequence');
      const trig = body.trigger !== undefined || body.triggerTag !== undefined
        ? cleanTrigger(body.trigger ?? current.trigger, body.triggerTag ?? current.triggerTag)
        : { trigger: current.trigger, triggerTag: current.triggerTag };
      const steps = body.steps !== undefined ? cleanSteps(body.steps) : current.steps;
      for (const step of steps) requireTemplate(data, step.templateId);
      const activate = body.active !== undefined ? body.active === true : current.active;
      if (activate && !steps.length) throw invalid('Add at least one step before activating.');
      const t = now();
      const updated = await store.update((d) => {
        const cur = d.sequences.find((s) => s.id === id);
        if (!cur) return null;
        const wasActive = cur.active;
        Object.assign(cur, {
          name: body.name !== undefined ? cleanText(body.name, 'Name', 120) : cur.name,
          ...trig,
          steps,
          active: activate,
          updatedAt: iso(t),
        });
        // Activating (or re-activating after a pause) only enrols leads whose trigger happens from now on.
        if (activate && !wasActive) cur.activatedAt = t;
        return structuredClone(cur);
      });
      if (!updated) throw new ApiError(404, 'not_found', 'Sequence not found.');
      const warnings = activate && !address ? ['Set CAMPAIGN_SENDER_ADDRESS_LINE on the server, or no emails will be sent.'] : [];
      return { body: { sequence: updated, warnings } };
    },

    /** Adds one lead to an active sequence by email. */
    async enrollLead(id, input) {
      const body = requireObject(input);
      const emailLower = cleanEmail(body.email);
      const seqData = findOr404(store.read().sequences, id, 'Sequence');
      if (!seqData.active) throw new ApiError(409, 'not_active', 'Activate the sequence before enrolling leads.');
      const lead = (await leadStore.list()).find((l) => l.emailLower === emailLower);
      if (!lead) throw new ApiError(404, 'not_found', 'No lead has that email address.');
      const t = now();
      const result = await store.update((d) => {
        const s = d.sequences.find((x) => x.id === id);
        if (!s || !s.active) return 'inactive';
        if (suppressedSet(d).has(emailLower)) return 'suppressed';
        if (d.enrollments.some((e) => e.sequenceId === id && e.leadId === lead.id)) return 'already';
        d.enrollments.push({
          id: randomUUID(),
          sequenceId: id,
          leadId: lead.id,
          email: emailLower,
          step: 0,
          nextAt: t + s.steps[0].delayDays * DAY_MS,
          done: false,
          doneReason: null,
          createdAt: iso(t),
        });
        return 'enrolled';
      });
      if (result === 'inactive') throw new ApiError(409, 'not_active', 'Activate the sequence before enrolling leads.');
      if (result === 'suppressed') throw new ApiError(409, 'suppressed', 'This address has unsubscribed or been suppressed.');
      if (result === 'already') throw new ApiError(409, 'already_enrolled', 'This lead is already in this sequence.');
      return { status: 201, body: { ok: true } };
    },

    // ---- Review requests ----------------------------------------------------------------------

    async reviewRequests() {
      const data = store.read();
      const byDue = (/** @type {any} */ a, /** @type {any} */ b) => a.dueAt - b.dueAt;
      const upcoming = data.reviews.filter((r) => r.status === 'scheduled').sort(byDue).slice(0, 100);
      const recent = data.reviews
        .filter((r) => r.status !== 'scheduled')
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
        .slice(0, 50);
      return {
        body: {
          enabled: Boolean(settings.reviewUrl),
          delayHours: settings.reviewDelayHours,
          upcoming: upcoming.map((r) => ({ id: r.id, name: r.name, email: r.email, dueAt: iso(r.dueAt) })),
          recent: recent.map((r) => ({ id: r.id, name: r.name, email: r.email, status: r.status, reason: r.reason, updatedAt: r.updatedAt })),
        },
      };
    },

    // ---- Suppression --------------------------------------------------------------------------

    async listSuppression() {
      const list = [...store.read().suppression].sort((a, b) => String(b.at).localeCompare(String(a.at)));
      return { body: { suppression: list } };
    },

    /** Adds an address to the suppression list and stops its queued emails, drips and review requests. */
    async addSuppression(input) {
      const body = requireObject(input);
      const emailLower = cleanEmail(body.email);
      const t = now();
      await store.update((d) => {
        if (!d.suppression.some((s) => s.email === emailLower)) d.suppression.push({ email: emailLower, reason: 'manual', at: iso(t) });
        for (const i of d.outbox) {
          if (i.status === 'queued' && i.to.toLowerCase() === emailLower) Object.assign(i, { status: 'cancelled', html: '', text: '' });
        }
        for (const e of d.enrollments) {
          if (!e.done && e.email === emailLower) Object.assign(e, { done: true, doneReason: 'suppressed' });
        }
        for (const r of d.reviews) {
          if (r.status === 'scheduled' && r.email === emailLower) Object.assign(r, { status: 'cancelled', reason: 'suppressed' });
        }
      });
      return { status: 201, body: { ok: true } };
    },

    /** Removes an address from the suppression list. Future campaign emails to it are allowed again. */
    async removeSuppression(input) {
      const body = requireObject(input);
      const emailLower = cleanEmail(body.email);
      let removed = false;
      await store.update((d) => {
        const before = d.suppression.length;
        d.suppression = d.suppression.filter((s) => s.email !== emailLower);
        removed = d.suppression.length < before;
      });
      return { body: { ok: true, removed } };
    },
  };
}
