// Turns the rows from export.sql into bookings.json and leads.json for the booking service.
// Run: node deploy/wp-export/convert.mjs rows.jsonl <new empty folder>
// It prints counts only, never names or emails. It stops on any bad record and never overwrites a file.
import fs from 'node:fs';
import path from 'node:path';
import { parseBookingsFile } from '../../booking-server/src/store-file.mjs';
import { parseLeadsFile } from '../../booking-server/src/crm/store.mjs';

const [input, out] = process.argv.slice(2);
if (!input || !out) { console.error('Use: node convert.mjs rows.jsonl <new empty folder>'); process.exit(1); }

const utc = (s) => (s ? new Date(`${s.replace(' ', 'T')}Z`).toISOString() : null); // the database stores UTC
const json = (s) => (s ? JSON.parse(s) : null);
const rows = fs.readFileSync(input, 'utf8').split('\n').filter((l) => l.trim()).map((l, i) => {
  try { return JSON.parse(l); } catch { throw new Error(`Line ${i + 1} is not valid JSON. Was --raw used?`); }
});
const of = (t) => rows.filter((r) => r.t === t);

const bookings = of('booking').map((r) => ({
  id: r.id, tokenHash: r.token_hash, start: utc(r.start_at), end: utc(r.end_at),
  name: r.name, email: r.email, emailLower: r.email_lower, company: r.company, website: r.website, need: r.need,
  timezone: r.timezone, status: r.status, meetLink: r.meet_link ?? null, sequence: Number(r.sequence), cancelReason: r.cancel_reason,
  createdAt: utc(r.created_at), updatedAt: utc(r.updated_at),
  ...(r.source ? { source: json(r.source) } : {}),
  ttlReminder24: String(r.reminder_24), ttlReminder1: String(r.reminder_1), ttlSlack1: String(r.slack_1), ttlOwnerEmail1: String(r.owner_email_1),
  ttlFail24: String(r.fail_24), ttlFail1: String(r.fail_1),
}));

const timelines = Map.groupBy(of('event'), (e) => e.lead_id);
const leads = of('lead').map((r) => ({
  id: r.id, name: r.name, email: r.email, emailLower: r.email_lower, phone: r.phone, company: r.company, website: r.website,
  status: r.status, tags: json(r.tags) ?? [], value: r.value == null ? null : Number(r.value), nextFollowUp: r.next_follow_up ?? null,
  firstSource: json(r.first_source), lastSource: json(r.last_source), createdAt: utc(r.created_at), updatedAt: utc(r.updated_at),
  timeline: (timelines.get(r.id) ?? []).map((e) => ({ id: e.id, at: utc(e.at), type: e.type, text: e.text, ...(e.data ? { data: json(e.data) } : {}) })),
}));

const files = {
  'bookings.json': [{ version: 1, bookings }, parseBookingsFile],
  'leads.json': [{ version: 1, leads }, parseLeadsFile],
};
// The booking service's own checks run on both files before anything is written.
for (const [name, [data, check]] of Object.entries(files)) check(JSON.stringify(data), name);
fs.mkdirSync(out, { recursive: true, mode: 0o700 });
for (const [name, [data]] of Object.entries(files)) fs.writeFileSync(path.join(out, name), `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', mode: 0o600 });

const upcoming = bookings.filter((b) => b.status === 'confirmed' && Date.parse(b.start) > Date.now()).length;
console.log(`Bookings: ${bookings.length} (${upcoming} upcoming). Leads: ${leads.length}. Timeline entries: ${of('event').length}.`);
const blocks = of('block').filter((b) => b.recurrence !== 'none' || Date.parse(utc(b.end_at)) > Date.now());
if (blocks.length) {
  console.log(`\nATTENTION: ${blocks.length} blocked time(s) in WordPress are still active. The booking service has no such list.`);
  console.log('Change WORKING_HOURS, or put these in the connected calendar, so nobody books them (times in UTC):');
  for (const b of blocks) console.log(`  ${b.start_at} to ${b.end_at}${b.recurrence === 'none' ? '' : `, repeats ${b.recurrence}`}`);
}
