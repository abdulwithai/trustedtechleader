#!/usr/bin/env node
/**
 * Creates or deletes a throwaway form on the Node booking service, for the differential checks (tests/support/diff.mjs).
 *
 *   node node-diff-form.mjs create <slug>   prints the form id and slug as JSON
 *   node node-diff-form.mjs delete <id>     deletes it
 *
 * Uses the local CRM login (password from TTLB_NODE_CRM_PASSWORD, default for the local dev stack) and the CSRF header
 * X-CRM-Request: 1. Local 127.0.0.1 only. Nothing is written to the Node data files by this helper beyond the form the
 * CRM API creates; delete removes it again.
 */

const NODE = process.env.TTLB_NODE_CRM || 'http://127.0.0.1:9300/crm';
const PASSWORD = process.env.TTLB_NODE_CRM_PASSWORD || 'local-dev-only-crm';
const [action, arg] = process.argv.slice(2);

/** Same definition as the WordPress side of the differential check. */
const definition = (slug) => ({
  slug,
  title: 'Diff contact',
  description: 'Tell us about your project.',
  submitLabel: 'Send',
  successMessage: 'Thanks, we will reply soon.',
  notifyOwner: true,
  autoReply: { enabled: true, subject: 'Thanks for getting in touch', body: 'We got your message.\nSpeak soon.' },
  redirectUrl: '/thank-you/',
  active: true,
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    { id: 'email', type: 'email', label: 'Email', required: true },
    { id: 'message', type: 'textarea', label: 'Message', required: false },
  ],
});

async function login() {
  const res = await fetch(`${NODE}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-crm-request': '1' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  if (res.status !== 200 && res.status !== 204) throw new Error(`login failed (${res.status})`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return cookie;
}

async function main() {
  const cookie = await login();
  const headers = { 'content-type': 'application/json', 'x-crm-request': '1', cookie };
  if (action === 'create') {
    const def = definition(arg);
    if (process.env.DIFF_INACTIVE === '1') {
      // Inactive form: no email field is needed; the autoReply and owner mail are off.
      Object.assign(def, { active: false, notifyOwner: false, autoReply: { enabled: false, subject: '', body: '' }, fields: [def.fields[0]] });
    }
    const res = await fetch(`${NODE}/api/forms`, { method: 'POST', headers, body: JSON.stringify(def) });
    const body = await res.json();
    if (res.status !== 201) throw new Error(`create failed (${res.status}): ${JSON.stringify(body).slice(0, 200)}`);
    console.log(JSON.stringify({ id: body.form.id, slug: body.form.slug }));
    return;
  }
  if (action === 'delete') {
    const res = await fetch(`${NODE}/api/forms/${arg}`, { method: 'DELETE', headers });
    console.log(JSON.stringify({ deleted: res.status }));
    if (res.status !== 200) process.exitCode = 1;
    return;
  }
  throw new Error('usage: create <slug> | delete <id>');
}

main().catch((err) => {
  console.error('ERROR', err.message);
  process.exitCode = 2;
});
