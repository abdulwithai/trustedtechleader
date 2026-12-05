import { randomUUID } from 'node:crypto';
import { mergeValues, oneLine, renderEmail } from './render.mjs';
import { newTokenId, signToken, verifyToken } from './tokens.mjs';
import { TRIGGER_EVENT } from './validate.mjs';

/**
 * Campaign engine: the once-a-minute job and the operations it calls.
 *
 *   triggers   new leads whose first booking/form/chat/contact event (or tag) matches a sequence are enrolled
 *   broadcasts due broadcasts move their recipients into the outbox
 *   drips      due sequence steps are queued
 *   reviews    due review requests are queued
 *   send       the outbox is sent, at most maxPerHour emails in any rolling hour (and a 60th of that per tick), with
 *              retry, a 15-minute pause on 429/5xx or a beforeSend error, a 5-minute pause and a stopped run after an
 *              ambiguous failure, and at-most-once sends (see claim, markUncertain, recoverStuckSends)
 *
 * Nothing is sent while no postal address is configured. Every email is checked against the suppression list
 * when it is queued and again just before it is sent.
 */

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const RETRY_BASE_MS = 5 * 60 * 1000;
export const MAX_ATTEMPTS = 3;
export const MAX_RECIPIENTS = 500;
/** An item still 'sending' after this long was interrupted (the process stopped mid-send). It is failed, never resent. */
export const STUCK_SEND_MS = 10 * 60 * 1000;
/** After Zoho answers 429 or 5xx, all sending pauses for this long. No attempt is used up. */
export const PAUSE_MS = 15 * 60 * 1000;
/** After an ambiguous failure (the send may have gone out), the run stops and sending pauses this long. */
export const UNCERTAIN_PAUSE_MS = 5 * 60 * 1000;
/** The job runs once a minute, so this many ticks make an hour. Each tick sends at most a 60th of the hourly cap. */
export const TICKS_PER_HOUR = 60;
const KEEP_DONE_MS = 7 * DAY_MS;
export const REVIEW_SUBJECT = 'Thank you for speaking with us, {{firstName}}';

/** @param {string} url */
export function reviewBody(url) {
  return [
    'Hi {{firstName}},',
    '',
    'Thank you for your time on our call. If it was useful, a short review helps other business owners find us:',
    '',
    url,
    '',
    'If you have a question about what we discussed, just reply to this email.',
  ].join('\n');
}

const NOOP_LOG = { debug() {}, info() {}, warn() {}, error() {} };

/** Suppressed emails as a set. */
export function suppressedSet(data) {
  return new Set(data.suppression.map((s) => s.email));
}

/**
 * Whether a lead (summary from leadStore.list) is in a segment. Empty statuses/tags mean "any".
 * @param {any} lead
 * @param {{ statuses: string[], tags: string[], createdAfter: string | null }} segment
 */
export function matchesSegment(lead, segment) {
  if (segment.statuses.length && !segment.statuses.includes(lead.status)) return false;
  if (segment.tags.length) {
    const wanted = new Set(segment.tags.map((t) => t.toLowerCase()));
    if (!lead.tags.some((t) => wanted.has(String(t).toLowerCase()))) return false;
  }
  if (segment.createdAfter && !(Date.parse(lead.createdAt) >= Date.parse(segment.createdAfter))) return false;
  return true;
}

/**
 * Resolves a segment to recipients: one per email, minus suppressed addresses.
 * @param {{ statuses: string[], tags: string[], createdAfter: string | null }} segment
 * @param {any[]} leads summaries from leadStore.list()
 * @param {Set<string>} suppressed
 */
export function planRecipients(segment, leads, suppressed) {
  const seen = new Set();
  const eligible = [];
  let matched = 0;
  let suppressedCount = 0;
  let duplicates = 0;
  let noEmail = 0;
  for (const lead of leads) {
    if (!matchesSegment(lead, segment)) continue;
    matched += 1;
    const email = String(lead.emailLower ?? '').trim();
    if (!email) {
      noEmail += 1;
      continue;
    }
    if (seen.has(email)) {
      duplicates += 1;
      continue;
    }
    seen.add(email);
    if (suppressed.has(email)) {
      suppressedCount += 1;
      continue;
    }
    eligible.push(lead);
  }
  return {
    matched,
    eligible,
    suppressed: suppressedCount,
    duplicates,
    noEmail,
    skipped: suppressedCount + duplicates + noEmail,
  };
}

/** A short code for logs: the HTTP status when the message has one, else a safe short error code. Never an address. */
export function errorCode(err) {
  const match = /\b([1-5]\d\d)\b/.exec(String(err?.message ?? ''));
  if (match) return match[1];
  const code = String(err?.code ?? err?.name ?? 'error').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  return code || 'error';
}

/** The HTTP status in an error message ("... HTTP 429" or "... status code 503"), or null. Messages carry no addresses. */
export function httpStatusOf(err) {
  const match = /\b(?:HTTP|status code) (\d{3})\b/.exec(String(err?.message ?? ''));
  return match ? Number(match[1]) : null;
}

/**
 * How a failed send is treated:
 *   'pause'     429 or 5xx, or an error tagged beforeSend (token, account lookup, attachment upload, sendmail spawn):
 *               the message was never submitted. No attempt is used; the run stops and sending pauses (PAUSE_MS).
 *   'definite'  any other 4xx (auth, validation): refused before sending, so it counts as an attempt and may retry.
 *   'uncertain' no HTTP status (timeout, abort, dropped connection, sendmail crash): the message may have gone out,
 *               so it is failed and never resent. The run stops and sending pauses (UNCERTAIN_PAUSE_MS).
 * @param {unknown} err
 * @returns {'pause' | 'definite' | 'uncertain'}
 */
export function classifySendError(err) {
  const status = httpStatusOf(err);
  if (status === 429 || (status !== null && status >= 500 && status <= 599)) return 'pause';
  if (/** @type {any} */ (err)?.beforeSend === true) return 'pause';
  if (status !== null && status >= 400 && status < 500) return 'definite';
  return 'uncertain';
}

/** Most emails one tick may send: a 60th of the hourly cap, so a burst never uses the whole hour at once. */
export function perTickCap(maxPerHour) {
  return Math.max(1, Math.ceil(maxPerHour / TICKS_PER_HOUR));
}

/**
 * @param {{
 *   store: { read: () => any, update: <R>(fn: (draft: any) => R) => Promise<R> },
 *   leadStore: { list: Function, get: Function, recordEvent: Function },
 *   email: { configured: boolean, send: (msg: object) => Promise<any> },
 *   log?: { info: Function, warn: Function, error: Function },
 *   now?: () => number,
 *   settings: { maxPerHour: number, senderAddressLine: string, reviewUrl: string, reviewDelayHours: number },
 *   publicSiteUrl: string,
 * }} deps
 */
export function createCampaignEngine({ store, leadStore, email, log = NOOP_LOG, now = () => Date.now(), settings, publicSiteUrl }) {
  const address = settings.senderAddressLine;
  const unsubscribeBase = String(publicSiteUrl).replace(/\/+$/, '');
  /** Sequence/lead pairs whose trigger is settled (the first origin event is known), so they are not re-read. */
  const decided = new Set();
  let warnedNoEmail = false;

  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
  const isSuppressed = (/** @type {any} */ data, /** @type {string} */ emailLower) => data.suppression.some((s) => s.email === emailLower);

  /**
   * Adds one email to the outbox draft. The unsubscribe link is signed for the recipient. Rendering needs a
   * postal address, so this is only called when one is configured.
   * @param {any} draft
   * @param {{ to: string, leadId: string | null, kind: string, refId: string, subject: string, body: string, values: Record<string, string>, t: number }} input
   */
  function queueEmail(draft, { to, leadId, kind, refId, subject, body, values, t }) {
    const emailLower = to.toLowerCase();
    if (!draft.unsubscribeIds[emailLower]) draft.unsubscribeIds[emailLower] = newTokenId();
    const token = signToken(draft.secret, draft.unsubscribeIds[emailLower]);
    const rendered = renderEmail({
      body,
      subject,
      values,
      unsubscribeUrl: `${unsubscribeBase}/unsubscribe/?t=${token}`,
      address,
    });
    draft.outbox.push({
      id: randomUUID(),
      to,
      leadId,
      kind,
      refId,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      attempts: 0,
      notBefore: t,
      status: 'queued',
      lastError: null,
      createdAt: iso(t),
      sentAt: null,
    });
  }

  /** @param {any} draft @param {string} broadcastId @param {'sent' | 'failed' | 'skipped'} field */
  function bump(draft, broadcastId, field) {
    const broadcast = draft.broadcasts.find((b) => b.id === broadcastId);
    if (broadcast && broadcast.stats) broadcast.stats[field] += 1;
  }

  /** Runs one job step. A failure is logged by step name and error code only, and the other steps still run. */
  async function attempt(name, fn) {
    try {
      await fn();
    } catch (err) {
      log.error(`Campaign job step failed: ${name} (${errorCode(err)})`);
    }
  }

  /** Lead enrolment: a sequence enrols leads whose first origin event (or tag) matches, from its activation on. */
  async function enrollTriggers(t) {
    const active = store.read().sequences.filter((s) => s.active && Number.isFinite(s.activatedAt) && s.trigger !== 'manual');
    if (!active.length) return;
    const leads = await leadStore.list();
    for (const seq of active) {
      const data = store.read();
      const enrolled = new Set(data.enrollments.filter((e) => e.sequenceId === seq.id).map((e) => e.leadId));
      const suppressed = suppressedSet(data);
      const matched = [];
      for (const lead of leads) {
        if (enrolled.has(lead.id) || suppressed.has(lead.emailLower)) continue;
        if (seq.trigger === 'tag') {
          if (lead.tags.some((tag) => String(tag).toLowerCase() === seq.triggerTag)) matched.push(lead);
          continue;
        }
        const key = `${seq.id}:${lead.id}`;
        if (decided.has(key)) continue;
        if (!(Date.parse(lead.lastActivityAt) >= seq.activatedAt)) continue;
        const full = await leadStore.get(lead.id).catch(() => null);
        if (!full) continue;
        // The first booking, form, chat or contact event decides where the lead came from. It never changes.
        const origin = full.timeline.find((entry) => Object.values(TRIGGER_EVENT).includes(entry.type));
        if (!origin) continue;
        decided.add(key);
        if (origin.type === TRIGGER_EVENT[seq.trigger] && Date.parse(origin.at) >= seq.activatedAt) matched.push(lead);
      }
      if (!matched.length) continue;
      await store.update((d) => {
        const s = d.sequences.find((x) => x.id === seq.id);
        if (!s || !s.active || !s.steps.length) return;
        const have = new Set(d.enrollments.filter((e) => e.sequenceId === s.id).map((e) => e.leadId));
        const sup = suppressedSet(d);
        for (const lead of matched) {
          if (have.has(lead.id) || sup.has(lead.emailLower)) continue;
          d.enrollments.push({
            id: randomUUID(),
            sequenceId: s.id,
            leadId: lead.id,
            email: lead.emailLower,
            step: 0,
            nextAt: t + s.steps[0].delayDays * DAY_MS,
            done: false,
            doneReason: null,
            createdAt: iso(t),
          });
          have.add(lead.id);
        }
      });
    }
  }

  /** Broadcasts whose time has come: resolve the segment and queue one email per recipient. */
  async function startDueBroadcasts(t) {
    const due = store.read().broadcasts.filter((b) => b.status === 'scheduled' && b.scheduledAt <= t);
    for (const b of due) {
      const data = store.read();
      const tpl = data.templates.find((x) => x.id === b.templateId);
      if (!tpl) {
        await store.update((d) => {
          const cur = d.broadcasts.find((x) => x.id === b.id);
          if (cur) Object.assign(cur, { status: 'cancelled', cancelReason: 'template removed' });
        });
        continue;
      }
      const leads = await leadStore.list();
      const plan = planRecipients(b.segment, leads, suppressedSet(data));
      if (plan.eligible.length > MAX_RECIPIENTS) {
        await store.update((d) => {
          const cur = d.broadcasts.find((x) => x.id === b.id);
          if (cur) Object.assign(cur, { status: 'cancelled', cancelReason: `more than ${MAX_RECIPIENTS} recipients` });
        });
        continue;
      }
      await store.update((d) => {
        const cur = d.broadcasts.find((x) => x.id === b.id);
        if (!cur || cur.status !== 'scheduled') return;
        const sup = suppressedSet(d);
        let queued = 0;
        let skipped = plan.skipped;
        for (const lead of plan.eligible) {
          if (sup.has(lead.emailLower)) {
            skipped += 1;
            continue;
          }
          queueEmail(d, { to: lead.email, leadId: lead.id, kind: 'broadcast', refId: cur.id, subject: tpl.subject, body: tpl.body, values: mergeValues(lead), t });
          queued += 1;
        }
        cur.status = 'sending';
        cur.startedAt = iso(t);
        cur.stats = { queued, sent: 0, failed: 0, skipped };
      });
    }
  }

  /** Sending broadcasts whose outbox is empty are done. */
  async function finishBroadcasts() {
    const data = store.read();
    for (const b of data.broadcasts.filter((x) => x.status === 'sending')) {
      const pending = data.outbox.some((i) => i.refId === b.id && i.kind === 'broadcast' && (i.status === 'queued' || i.status === 'sending'));
      if (pending) continue;
      await store.update((d) => {
        const cur = d.broadcasts.find((x) => x.id === b.id);
        if (cur && cur.status === 'sending') Object.assign(cur, { status: 'done', finishedAt: iso(now()) });
      });
    }
  }

  /** @param {string} id @param {string} reason */
  async function finishEnrollment(id, reason) {
    await store.update((d) => {
      const cur = d.enrollments.find((x) => x.id === id);
      if (cur && !cur.done) Object.assign(cur, { done: true, doneReason: reason });
    });
  }

  /** Sequence steps that are due are queued, and the enrolment moves to its next step (or completes). */
  async function advanceEnrollments(t) {
    const due = store.read().enrollments.filter((e) => !e.done && e.nextAt <= t);
    for (const e of due) {
      const data = store.read();
      const seq = data.sequences.find((s) => s.id === e.sequenceId);
      if (!seq) {
        await finishEnrollment(e.id, 'sequence removed');
        continue;
      }
      if (!seq.active) continue;
      if (suppressedSet(data).has(e.email)) {
        await finishEnrollment(e.id, 'unsubscribed');
        continue;
      }
      if (e.step >= seq.steps.length) {
        await finishEnrollment(e.id, 'completed');
        continue;
      }
      const step = seq.steps[e.step];
      const tpl = data.templates.find((x) => x.id === step.templateId);
      if (!tpl) {
        await finishEnrollment(e.id, 'template removed');
        continue;
      }
      const lead = await leadStore.get(e.leadId).catch(() => null);
      if (!lead) {
        await finishEnrollment(e.id, 'lead removed');
        continue;
      }
      await store.update((d) => {
        const cur = d.enrollments.find((x) => x.id === e.id);
        if (!cur || cur.done || cur.step !== e.step) return;
        if (isSuppressed(d, lead.emailLower)) {
          Object.assign(cur, { done: true, doneReason: 'unsubscribed' });
          return;
        }
        queueEmail(d, { to: lead.email, leadId: lead.id, kind: 'drip', refId: cur.id, subject: tpl.subject, body: tpl.body, values: mergeValues(lead), t });
        cur.step += 1;
        cur.email = lead.emailLower;
        if (cur.step >= seq.steps.length) Object.assign(cur, { done: true, doneReason: 'completed' });
        else cur.nextAt = t + seq.steps[cur.step].delayDays * DAY_MS;
      });
    }
  }

  /** Review requests that are due. Off while REVIEW_REQUEST_URL is empty. */
  async function queueDueReviews(t) {
    if (!settings.reviewUrl) return;
    const due = store.read().reviews.filter((r) => r.status === 'scheduled' && r.dueAt <= t);
    if (!due.length) return;
    const leads = await leadStore.list();
    for (const r of due) {
      const lead = leads.find((l) => l.emailLower === r.email);
      await store.update((d) => {
        const cur = d.reviews.find((x) => x.id === r.id);
        if (!cur || cur.status !== 'scheduled') return;
        if (!lead) {
          Object.assign(cur, { status: 'skipped', reason: 'no lead for this email' });
          return;
        }
        if (isSuppressed(d, cur.email)) {
          Object.assign(cur, { status: 'skipped', reason: 'unsubscribed' });
          return;
        }
        queueEmail(d, { to: lead.email, leadId: lead.id, kind: 'review', refId: cur.id, subject: REVIEW_SUBJECT, body: reviewBody(settings.reviewUrl), values: mergeValues(lead), t });
        Object.assign(cur, { status: 'queued', queuedAt: iso(t) });
      });
    }
  }

  /**
   * Saves 'sending' before the transport is called. If the process dies during the send, the item is still
   * 'sending' on restart and is failed by recoverStuckSends, so it is never sent twice.
   * @param {string} id
   */
  async function claim(id) {
    return store.update((d) => {
      const cur = d.outbox.find((x) => x.id === id);
      if (!cur || cur.status !== 'queued') return false;
      Object.assign(cur, { status: 'sending', sendingAt: iso(now()) });
      return true;
    });
  }

  /** The transport refused before sending (a held queue): back to queued, no attempt used. @param {string} id */
  async function releaseClaim(id) {
    await store.update((d) => {
      const cur = d.outbox.find((x) => x.id === id);
      if (cur && cur.status === 'sending') Object.assign(cur, { status: 'queued', sendingAt: null });
    });
  }

  /** sentAt is the time the send completed, not the start of the job. @param {string} id */
  async function markSent(id) {
    return store.update((d) => {
      const cur = d.outbox.find((x) => x.id === id);
      if (!cur || cur.status !== 'sending') return false;
      Object.assign(cur, { status: 'sent', sentAt: now(), sendingAt: null, lastError: null, html: '', text: '' });
      if (cur.kind === 'broadcast') bump(d, cur.refId, 'sent');
      return true;
    });
  }

  /** A definite refusal before sending: counts as an attempt and retries with backoff. @param {string} id @param {number} t @param {string} code */
  async function recordFailure(id, t, code) {
    const result = await store.update((d) => {
      const cur = d.outbox.find((x) => x.id === id);
      if (!cur || cur.status !== 'sending') return null;
      cur.attempts += 1;
      cur.lastError = code;
      cur.sendingAt = null;
      if (cur.attempts >= MAX_ATTEMPTS) {
        cur.status = 'failed';
        if (cur.kind === 'broadcast') bump(d, cur.refId, 'failed');
      } else {
        cur.status = 'queued';
        cur.notBefore = t + RETRY_BASE_MS * 2 ** (cur.attempts - 1);
      }
      return { attempts: cur.attempts, status: cur.status };
    });
    if (result) log.warn(`Campaign email not sent (code ${code}), attempt ${result.attempts} of ${MAX_ATTEMPTS}`);
  }

  /**
   * The send may or may not have happened: failed, never retried. failedAt feeds the hourly budget, because the
   * message may have been delivered. @param {string} id @param {string} code
   */
  async function markUncertain(id, code) {
    const failed = await store.update((d) => {
      const cur = d.outbox.find((x) => x.id === id);
      if (!cur || cur.status !== 'sending') return false;
      cur.attempts += 1;
      Object.assign(cur, { status: 'failed', lastError: 'uncertain', sendingAt: null, failedAt: iso(now()) });
      if (cur.kind === 'broadcast') bump(d, cur.refId, 'failed');
      return true;
    });
    if (failed) log.warn(`Campaign email outcome unknown (code ${code}); not resent`);
  }

  /**
   * Stops the run and pauses all sending for `ms`. A 'sending' item goes back to queued with no attempt used
   * (used for 429/5xx and beforeSend errors). An item already failed as uncertain is left alone.
   * @param {string} id @param {number} t @param {string} code @param {number} [ms]
   */
  async function pauseSends(id, t, code, ms = PAUSE_MS) {
    await store.update((d) => {
      const cur = d.outbox.find((x) => x.id === id);
      if (cur && cur.status === 'sending') Object.assign(cur, { status: 'queued', sendingAt: null, lastError: code });
      d.sendPausedUntil = iso(t + ms);
    });
    log.warn(`Campaign sending paused for ${Math.round(ms / 60_000)} minutes (code ${code})`);
  }

  /** Items left in 'sending' by an interrupted run are failed as 'interrupted'. Never resent. @param {number} t */
  async function recoverStuckSends(t) {
    const stuck = (/** @type {any} */ i) => i.status === 'sending' && !(t - Date.parse(i.sendingAt) <= STUCK_SEND_MS);
    if (!store.read().outbox.some(stuck)) return;
    await store.update((d) => {
      for (const cur of d.outbox) {
        if (!stuck(cur)) continue;
        Object.assign(cur, { status: 'failed', lastError: 'interrupted', sendingAt: null });
        if (cur.kind === 'broadcast') bump(d, cur.refId, 'failed');
      }
    });
    log.warn('Campaign emails interrupted during a send were marked failed (not resent)');
  }

  /**
   * Sends queued emails, oldest first, within the rolling-hour cap. Emails for suppressed addresses are skipped.
   * An unconfigured email transport holds everything in the queue.
   */
  async function sendOutbox(t) {
    const data = store.read();
    if (data.sendPausedUntil && Date.parse(data.sendPausedUntil) > t) return;
    // 'sending' counts too: an item in flight (or stuck) has already used its place in the hour. So does an
    // uncertain failure: it may have been delivered.
    const used = data.outbox.filter(
      (i) =>
        i.status === 'sending' ||
        (i.status === 'sent' && t - i.sentAt < HOUR_MS) ||
        (i.status === 'failed' && i.lastError === 'uncertain' && i.failedAt && t - Date.parse(i.failedAt) < HOUR_MS),
    ).length;
    const budget = Math.min(settings.maxPerHour - used, perTickCap(settings.maxPerHour));
    if (budget <= 0) return;
    const queued = data.outbox
      .filter((i) => i.status === 'queued' && i.notBefore <= t)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
      .slice(0, budget);
    if (!queued.length) return;
    if (!email?.configured) {
      if (!warnedNoEmail) {
        log.warn('Campaign emails are held: the email transport is not configured');
        warnedNoEmail = true;
      }
      return;
    }
    for (const queuedItem of queued) {
      // Re-read each time: an unsubscribe during this run must stop the next send.
      const current = store.read();
      const live = current.outbox.find((i) => i.id === queuedItem.id);
      if (!live || live.status !== 'queued') continue;
      if (isSuppressed(current, live.to.toLowerCase())) {
        await store.update((d) => {
          const cur = d.outbox.find((x) => x.id === live.id);
          if (!cur || cur.status !== 'queued') return;
          Object.assign(cur, { status: 'skipped', lastError: 'suppressed', html: '', text: '' });
          if (cur.kind === 'broadcast') bump(d, cur.refId, 'skipped');
        });
        continue;
      }
      // Record 'sending' first. A send that never returns is then failed on the next run, not sent again.
      if (!(await claim(live.id))) continue;
      let result;
      try {
        result = await email.send({ to: live.to, subject: live.subject, html: live.html, text: live.text });
      } catch (err) {
        const code = errorCode(err);
        const kind = classifySendError(err);
        if (kind === 'pause') {
          await pauseSends(live.id, t, code);
          return;
        }
        if (kind === 'definite') {
          await recordFailure(live.id, t, code);
          continue;
        }
        // Ambiguous: this email is failed (never resent), and the run stops so an outage loses at most one email per pause.
        await markUncertain(live.id, code);
        await pauseSends(live.id, t, code, UNCERTAIN_PAUSE_MS);
        return;
      }
      if (result && result.skipped) {
        await releaseClaim(live.id); // transport refused to send: hold the queue
        return;
      }
      const marked = await markSent(live.id);
      if (!marked) continue;
      try {
        await leadStore.recordEvent({ email: live.to, type: 'campaign.email', text: `Email sent: ${oneLine(live.subject, 200)}`, data: { kind: live.kind } });
      } catch {
        log.warn('Could not record a campaign email on the lead timeline');
      }
    }
  }

  /** Removes finished outbox items older than a week. Queued items are never removed. */
  async function pruneOutbox(t) {
    const data = store.read();
    const stale = (/** @type {any} */ i) => i.status !== 'queued' && i.status !== 'sending' && (i.sentAt ?? Date.parse(i.createdAt)) < t - KEEP_DONE_MS;
    if (!data.outbox.some(stale)) return;
    await store.update((d) => {
      d.outbox = d.outbox.filter((i) => !stale(i));
    });
  }

  /** The once-a-minute job. */
  async function runJob() {
    const t = now();
    await attempt('recover', () => recoverStuckSends(t));
    await attempt('triggers', () => enrollTriggers(t));
    if (address) {
      await attempt('broadcasts', () => startDueBroadcasts(t));
      await attempt('drips', () => advanceEnrollments(t));
      await attempt('reviews', () => queueDueReviews(t));
      await attempt('send', () => sendOutbox(t));
      await attempt('broadcast-finish', () => finishBroadcasts());
    }
    await attempt('prune', () => pruneOutbox(t));
  }

  /** @param {string} bookingId @param {any} data */
  async function scheduleReview(bookingId, data) {
    const email = String(data?.email ?? '').trim().toLowerCase();
    const endMs = Number(data?.endMs);
    if (!email || !Number.isFinite(endMs)) return;
    const t = now();
    const dueAt = endMs + settings.reviewDelayHours * HOUR_MS;
    const name = oneLine(data?.name, 200);
    await store.update((d) => {
      const cur = d.reviews.find((r) => r.bookingId === String(bookingId));
      if (cur) {
        // Moves only while still waiting: a request already queued or sent is never repeated.
        if (cur.status !== 'scheduled') return;
        Object.assign(cur, { dueAt, email, name, updatedAt: iso(t) });
        return;
      }
      if (!settings.reviewUrl) return;
      d.reviews.push({
        id: randomUUID(),
        bookingId: String(bookingId),
        email,
        name,
        dueAt,
        status: 'scheduled',
        reason: null,
        queuedAt: null,
        createdAt: iso(t),
        updatedAt: iso(t),
      });
    });
  }

  /** @param {string} bookingId */
  async function cancelReview(bookingId) {
    const t = now();
    await store.update((d) => {
      const cur = d.reviews.find((r) => r.bookingId === String(bookingId));
      if (!cur) return;
      if (cur.status === 'scheduled') {
        Object.assign(cur, { status: 'cancelled', reason: 'booking cancelled', updatedAt: iso(t) });
        return;
      }
      // Already queued: stop its outbox item too, unless it is being sent or has been sent.
      if (cur.status === 'queued') {
        const item = d.outbox.find((i) => i.kind === 'review' && i.refId === cur.id);
        if (item && item.status === 'queued') {
          Object.assign(item, { status: 'cancelled', lastError: 'booking cancelled', html: '', text: '' });
          Object.assign(cur, { status: 'cancelled', reason: 'booking cancelled', updatedAt: iso(t) });
        }
      }
    });
  }

  /**
   * Unsubscribe by token. Returns false for an invalid token; true otherwise (also when already unsubscribed).
   * Stops queued emails, drips and review requests for that address.
   * @param {unknown} token
   */
  async function unsubscribe(token) {
    const data = store.read();
    const id = verifyToken(data.secret, token);
    if (!id) return false;
    const emailLower = Object.keys(data.unsubscribeIds).find((k) => data.unsubscribeIds[k] === id);
    if (!emailLower) return false;
    const t = now();
    const added = await store.update((d) => {
      if (isSuppressed(d, emailLower)) return false;
      d.suppression.push({ email: emailLower, reason: 'unsubscribed', at: iso(t) });
      for (const i of d.outbox) {
        if (i.status === 'queued' && i.to.toLowerCase() === emailLower) Object.assign(i, { status: 'cancelled', html: '', text: '' });
      }
      for (const e of d.enrollments) {
        if (!e.done && e.email === emailLower) Object.assign(e, { done: true, doneReason: 'unsubscribed' });
      }
      for (const r of d.reviews) {
        if (r.status === 'scheduled' && r.email === emailLower) Object.assign(r, { status: 'cancelled', reason: 'unsubscribed' });
      }
      return true;
    });
    if (added) {
      try {
        await leadStore.recordEvent({ email: emailLower, type: 'campaign.unsubscribed', text: 'Unsubscribed from campaign emails' });
      } catch {
        log.warn('Could not record the unsubscribe on the lead timeline');
      }
    }
    return true;
  }

  return {
    runJob,
    unsubscribe,
    bookingHook: {
      onBooked: (/** @type {string} */ id, /** @type {any} */ data) => scheduleReview(id, data),
      onRescheduled: (/** @type {string} */ id, /** @type {any} */ data) => scheduleReview(id, data),
      onCancelled: (/** @type {string} */ id) => cancelReview(id),
    },
    address,
    settings,
  };
}
