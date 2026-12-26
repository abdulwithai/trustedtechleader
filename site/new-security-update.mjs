// Starts a new weekly security update as a draft: node site/new-security-update.mjs [YYYY-MM-DD]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'content/security-updates.json');
const now = new Date(), slug = process.argv[2] ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
if (!/^\d{4}-\d\d-\d\d$/.test(slug) || Number.isNaN(Date.parse(slug))) { console.error('Use a date like 2027-01-02.'); process.exit(1); }
const list = JSON.parse(fs.readFileSync(FILE, 'utf8'));
if (list.some((u) => u.slug === slug)) { console.error(`There is already an update for ${slug}.`); process.exit(1); }
const monday = new Date(slug + 'T12:00:00Z'); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
const week = 'Week of ' + monday.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const story = { level: 'week', title: '[What happened, in one line]', short: '[The one thing to do]', who: '[Who it affects]', what: ['[Two or three plain sentences]'], take: '[Your own view: what this means for a small business]', confirm: [['[A number, date or version you used]', '[Where it is in the source]']], do: ['[First step]'], sources: [{ label: '[Who reported it, and the date]', url: 'https://' }] };
list.unshift({ slug, status: 'draft', week, title: '[The main story, in plain words]', seoTitle: '[AI Security Update, date: main story]', description: '[70 to 165 characters: what happened and what to do]', datePublished: slug, dateModified: slug, reviewedBy: '', items: [story, story, story] });
fs.writeFileSync(FILE, JSON.stringify(list, null, 2) + '\n');
console.log(`Draft ${slug} added to site/content/security-updates.json. It shows only in the preview until you change "draft" to "published".`);
