import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { ApiError, ValidationError } from '../../errors.mjs';
import { ownerRecipients } from '../../config.mjs';
import { isHoneypotTripped, normalizeSource } from '../../validate.mjs';
import { createJsonFile } from '../json-file.mjs';
import {
  capSubmissions,
  DEFAULT_SUCCESS,
  fitSource,
  isPlainObject,
  leadFields,
  leadText,
  MAX_FORMS,
  normalizeForm,
  normalizeSlug,
  normalizeValues,
  publicForm,
  SLUG_MAX,
  SLUG_RE,
} from './model.mjs';
import { submissionsCsv } from './csv.mjs';
import { renderAutoReply, renderOwnerEmail } from './emails.mjs';

/**
 * Forms feature: owners build forms in the CRM, embed them on the website, and every submission becomes a
 * lead (type form.submitted) with the submission attached. Data lives in dataDir/forms.json.
 *
 * Public (under /api/booking):
 *   GET  /forms/definition?slug=...   the form to render (active forms only)            limiter: reads
 *   POST /forms/submit                { slug, values, hp, source?, turnstileToken? }      limiter: forms
 *     The Turnstile token is checked when the CAPTCHA is on (see verifyCaptcha in src/server.mjs). Off by default.
 * CRM (under /crm/api, signed in):
 *   GET/POST /forms, GET/PUT/DELETE /forms/:id, POST /forms/:id/duplicate,
 *   GET /forms/:id/submissions?offset&limit, GET /forms/:id/submissions.csv
 *
 * Public routes cannot take path parameters (the server looks routes up by exact key), so the slug travels
 * in the query string or the body.
 */

export const FILE_NAME = 'forms.json';
const STORE_VERSION = 1;
const SUBMISSIONS_DEFAULT_LIMIT = 50;
const SUBMISSIONS_MAX_LIMIT = 200;
const ID_PATH = /^\/forms\/([A-Za-z0-9-]{1,64})$/;

const randomHex = (/** @type {number} */ bytes) => randomBytes(bytes).toString('hex');

/** @returns {{ version: number, forms: any[], submissions: any[] }} */
const emptyStore = () => ({ version: STORE_VERSION, forms: [], submissions: [] });

/**
 * Shape check run on load and before every write. Messages end up in the startup error, so no visitor data here.
 * @param {any} data
 */
function validateStore(data) {
  if (!isPlainObject(data) || data.version !== STORE_VERSION || !Array.isArray(data.forms) || !Array.isArray(data.submissions)) {
    throw new Error('unexpected shape');
  }
  const slugs = new Set();
  const ids = new Set();
  for (const form of data.forms) {
    if (!isPlainObject(form) || typeof form.id !== 'string' || typeof form.slug !== 'string' || !SLUG_RE.test(form.slug) || !Array.isArray(form.fields)) {
      throw new Error('invalid form record');
    }
    if (slugs.has(form.slug) || ids.has(form.id)) throw new Error('duplicate form slug or id');
    slugs.add(form.slug);
    ids.add(form.id);
  }
  for (const submission of data.submissions) {
    if (!isPlainObject(submission) || typeof submission.formId !== 'string' || !isPlainObject(submission.values)) {
      throw new Error('invalid submission record');
    }
  }
}

/** A slug that is not valid cannot exist, so it is reported as "not found" to the public. */
function parseSlug(value) {
  if (typeof value !== 'string') throw notFound();
  const slug = value.trim().toLowerCase();
  if (!SLUG_RE.test(slug)) throw notFound();
  return slug;
}

const notFound = () => new ApiError(404, 'not_found', 'Form not found.');
const slugTaken = () => new ApiError(409, 'slug_taken', 'Another form already uses this link name (slug). Choose a different one.');

/** @param {{ forms: any[] }} data @param {string} id */
function mustFind(data, id) {
  const form = data.forms.find((f) => f.id === id);
  if (!form) throw notFound();
  return form;
}

/** Candidate slug for a copy: "<base>-copy", then "<base>-copy-2", and so on, within SLUG_MAX. */
function copySlug(base, n) {
  const suffix = n === 1 ? '-copy' : `-copy-${n}`;
  return `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
}

/** Form summary for the CRM list: submission count and the time of the last one. */
function withStats(form, data) {
  let count = 0;
  let lastSubmissionAt = null;
  for (const s of data.submissions) {
    if (s.formId !== form.id) continue;
    count += 1;
    lastSubmissionAt = s.at;
  }
  return { ...form, submissionCount: count, lastSubmissionAt };
}

/** @param {unknown} raw @param {number} fallback @param {number} min @param {number} max */
function intParam(raw, fallback, min, max) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * @param {object} deps see src/features/index.mjs
 */
export default async function createFeature(deps) {
  const { config, leadStore, email, log, dataDir, now } = deps;
  const publicSiteUrl = deps.publicSiteUrl ?? '';
  const store = await createJsonFile({ file: join(dataDir, FILE_NAME), initial: emptyStore, validate: validateStore });
  const clock = () => new Date(now()).toISOString();
  /** Logs the error type only: messages can echo visitor data. */
  const errorType = (/** @type {any} */ err) => err?.code ?? err?.name ?? 'error';

  /** @param {string} slug */
  function findActive(slug) {
    const form = store.read().forms.find((f) => f.slug === slug && f.active);
    if (!form) throw notFound();
    return form;
  }

  /**
   * POST /forms/submit. Honeypot first (fake success, nothing stored). Then the submission is validated, the
   * CAPTCHA is checked when on (verifyCaptcha throws on failure), and the submission is stored, the lead is
   * recorded, and the owner and auto-reply emails are sent. Email and lead failures are logged and never fail
   * the submission.
   * @param {Record<string, unknown>} body
   * @param {((body: Record<string, unknown>) => Promise<void>) | undefined} [verifyCaptcha]
   */
  async function submit(body, verifyCaptcha) {
    if (isHoneypotTripped(body)) return { status: 201, body: { ok: true, message: DEFAULT_SUCCESS, redirectUrl: null } };
    const form = findActive(parseSlug(body.slug));
    const values = normalizeValues(form, body.values);
    const details = leadFields(form, values);
    const source = fitSource(normalizeSource(body.source));
    if (verifyCaptcha) await verifyCaptcha(body);
    const id = randomUUID();
    const at = clock();

    await store.update((draft) => {
      const current = draft.forms.find((f) => f.id === form.id);
      if (!current || !current.active) throw notFound();
      draft.submissions.push({ id, formId: form.id, at, values, email: details.email, source, leadId: null });
      draft.submissions = capSubmissions(draft.submissions, form.id);
    });

    let leadId = null;
    try {
      const record = await leadStore.recordEvent({
        email: details.email,
        name: details.name || undefined,
        company: details.company || undefined,
        phone: details.phone || undefined,
        source: source ?? undefined,
        type: 'form.submitted',
        text: leadText(form, values),
        data: { formId: form.id, formTitle: form.title, submissionId: id },
      });
      leadId = record?.id ?? null;
    } catch (err) {
      log.error(`Form lead not recorded (${errorType(err)})`);
    }
    if (leadId) {
      await store.update((draft) => {
        const stored = draft.submissions.find((s) => s.id === id);
        if (stored) stored.leadId = leadId;
      }).catch((err) => log.error(`Form submission not linked to its lead (${errorType(err)})`));
    }

    const tasks = [];
    if (email.configured) {
      const recipients = ownerRecipients(config);
      if (form.notifyOwner && recipients.length) {
        const msg = renderOwnerEmail(form, values, { email: details.email, at });
        tasks.push(['owner', () => email.send({
          to: recipients.length === 1 ? recipients[0] : recipients,
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
        })]);
      }
      if (form.autoReply.enabled && details.email) {
        const msg = renderAutoReply(form);
        tasks.push(['auto-reply', () => email.send({ to: details.email, subject: msg.subject, html: msg.html, text: msg.text })]);
      }
    }
    const results = await Promise.allSettled(tasks.map(([, send]) => send()));
    results.forEach((result, i) => {
      if (result.status === 'rejected') log.error(`Form ${tasks[i][0]} email failed (${errorType(result.reason)})`);
    });

    return { status: 201, body: { ok: true, message: form.successMessage, redirectUrl: form.redirectUrl } };
  }

  /** @param {Record<string, unknown>} body */
  async function createForm(body) {
    const slug = normalizeSlug(body.slug);
    const definition = normalizeForm(body, { randomHex });
    const stamp = clock();
    const form = { id: randomUUID(), slug, ...definition, createdAt: stamp, updatedAt: stamp };
    return store.update((draft) => {
      if (draft.forms.length >= MAX_FORMS) throw new ValidationError(`The CRM holds at most ${MAX_FORMS} forms`);
      if (draft.forms.some((f) => f.slug === slug)) throw slugTaken();
      draft.forms.push(form);
      return structuredClone(form);
    });
  }

  /** @param {string} id @param {Record<string, unknown>} body */
  async function updateForm(id, body) {
    const existing = mustFind(store.read(), id);
    if (body.slug !== undefined && normalizeSlug(body.slug) !== existing.slug) {
      throw new ValidationError('The link name (slug) cannot change after a form is created, because embeds use it. Duplicate the form to make a new one.');
    }
    const definition = normalizeForm(body, { randomHex });
    return store.update((draft) => {
      const current = mustFind(draft, id);
      Object.assign(current, definition, { updatedAt: clock() });
      return structuredClone(current);
    });
  }

  /** @param {string} id */
  async function deleteForm(id) {
    await store.update((draft) => {
      mustFind(draft, id);
      draft.forms = draft.forms.filter((f) => f.id !== id);
      draft.submissions = draft.submissions.filter((s) => s.formId !== id);
    });
    return { ok: true };
  }

  /**
   * Copy with a new id and slug, inactive so it cannot take submissions until the owner turns it on.
   * Submissions are not copied.
   * @param {string} id
   */
  async function duplicateForm(id) {
    const stamp = clock();
    return store.update((draft) => {
      if (draft.forms.length >= MAX_FORMS) throw new ValidationError(`The CRM holds at most ${MAX_FORMS} forms`);
      const source = mustFind(draft, id);
      const base = source.slug.slice(0, SLUG_MAX).replace(/-+$/, '');
      const taken = new Set(draft.forms.map((f) => f.slug));
      let slug = copySlug(base, 1);
      for (let n = 2; taken.has(slug); n += 1) {
        if (n > 100) throw new ValidationError('Could not find a free link name for the copy');
        slug = copySlug(base, n);
      }
      const copy = {
        ...structuredClone(source),
        id: randomUUID(),
        slug,
        title: `${source.title} (copy)`.slice(0, 120),
        active: false,
        createdAt: stamp,
        updatedAt: stamp,
      };
      draft.forms.push(copy);
      return structuredClone(copy);
    });
  }

  /** @param {string} id @param {URL} url */
  function listSubmissions(id, url) {
    const data = store.read();
    const form = mustFind(data, id);
    const offset = intParam(url.searchParams.get('offset'), 0, 0, 1_000_000);
    const limit = intParam(url.searchParams.get('limit'), SUBMISSIONS_DEFAULT_LIMIT, 1, SUBMISSIONS_MAX_LIMIT);
    const mine = data.submissions.filter((s) => s.formId === id);
    const rows = mine.slice().reverse().slice(offset, offset + limit).map((s) => ({
      id: s.id,
      at: s.at,
      values: s.values,
      email: s.email,
      leadId: s.leadId,
      source: s.source,
    }));
    return { body: { form: { id: form.id, title: form.title, slug: form.slug, fields: form.fields }, total: mine.length, offset, limit, submissions: rows } };
  }

  /** @param {string} id */
  function exportCsv(id) {
    const data = store.read();
    const form = mustFind(data, id);
    const rows = data.submissions.filter((s) => s.formId === id);
    return {
      raw: {
        contentType: 'text/csv; charset=utf-8',
        body: submissionsCsv(form, rows),
        filename: `${form.slug}-submissions-${clock().slice(0, 10)}.csv`,
      },
    };
  }

  return {
    name: 'forms',
    publicRoutes: {
      'GET /forms/definition': {
        limiter: 'reads',
        run: async ({ url }) => ({ body: { form: publicForm(findActive(parseSlug(url.searchParams.get('slug')))) } }),
      },
      'POST /forms/submit': {
        limiter: 'forms',
        body: true,
        run: async ({ body, verifyCaptcha }) => submit(body, verifyCaptcha),
      },
    },
    crmRoutes: [
      {
        method: 'GET',
        pattern: /^\/forms$/,
        body: false,
        run: async () => {
          const data = store.read();
          const forms = data.forms
            .map((f) => withStats(f, data))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          return { body: { forms, siteUrl: publicSiteUrl } };
        },
      },
      {
        method: 'POST',
        pattern: /^\/forms$/,
        body: true,
        run: async ({ body }) => ({ status: 201, body: { form: await createForm(body) } }),
      },
      {
        method: 'GET',
        pattern: ID_PATH,
        body: false,
        run: async ({ params }) => {
          const data = store.read();
          return { body: { form: withStats(mustFind(data, params[1]), data) } };
        },
      },
      {
        method: 'PUT',
        pattern: ID_PATH,
        body: true,
        run: async ({ params, body }) => ({ body: { form: await updateForm(params[1], body) } }),
      },
      {
        method: 'DELETE',
        pattern: ID_PATH,
        body: false,
        run: async ({ params }) => ({ body: await deleteForm(params[1]) }),
      },
      {
        method: 'POST',
        pattern: /^\/forms\/([A-Za-z0-9-]{1,64})\/duplicate$/,
        body: false,
        run: async ({ params }) => ({ status: 201, body: { form: await duplicateForm(params[1]) } }),
      },
      {
        method: 'GET',
        pattern: /^\/forms\/([A-Za-z0-9-]{1,64})\/submissions$/,
        body: false,
        run: async ({ params, url }) => listSubmissions(params[1], url),
      },
      {
        method: 'GET',
        pattern: /^\/forms\/([A-Za-z0-9-]{1,64})\/submissions\.csv$/,
        body: false,
        run: async ({ params }) => exportCsv(params[1]),
      },
    ],
    uiScript: 'forms.js',
  };
}
