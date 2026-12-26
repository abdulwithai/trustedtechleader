// Weekly security updates: the index page, one page per week, and the short list on the AI security page.
// Content lives in content/security-updates.json. See "Publish a weekly security update" in README.md.
import { esc } from '../lib.mjs';
import { ic, dot, crumb, lnk, ARW } from './parts.mjs';

const LEVEL = { now: ['Do today', ''], week: ['Do this week', 'ok'], know: ['Good to know', 'off'] };
const HUB = '/security-updates/';
export const urlOf = (u) => `${HUB}${u.slug}/`;
/** Shown on the live site only when a person has read it and put their name on it. The preview shows everything. */
export const isLive = (u) => u.status === 'published' && !!u.reviewedBy?.trim();
/** Before the first update is live, no page may point to them. */
export const withoutUpdates = (html) => html.replace(/<li><a href="\/security-updates\/">[^<]*<\/a><\/li>\n?/g, '')
  .replace(/<section\b(?:(?!<\/section>)[\s\S])*?<a class="x-next" href="\/security-updates\/"[\s\S]*?<\/section>/g, '')
  .replace(/<a\b[^>]*href="\/security-updates\/"[^>]*>[\s\S]*?<\/a>/g, '');
export const newest = (list) => [...list].sort((a, b) => b.slug.localeCompare(a.slug));
const tt = (t) => esc(t).replace(/add-ons/g, 'add\u2011ons'); // keeps the word on one line
const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const level = (k) => `<span class="x-tag">${dot(LEVEL[k][1])}${LEVEL[k][0]}</span>`;
const time = (u) => `<time datetime="${u.datePublished}">${day(u.datePublished)}</time>`;

/** Stops the build when an update is missing its source or its advice. */
export function checkUpdates(list) {
  const seen = new Set();
  for (const u of list) {
    const bad = (m) => { throw new Error(`security-updates.json, ${u.slug}: ${m}`); };
    if (!/^\d{4}-\d\d-\d\d$/.test(u.slug) || seen.has(u.slug)) bad('the slug must be a date, used once'); seen.add(u.slug);
    if (!['draft', 'published'].includes(u.status)) bad('status must be draft or published');
    if (u.status === 'draft') continue;
    const words = [u.title, u.week, u.description, u.seoTitle, ...u.items.flatMap((i) => [i.title, i.short, i.who, i.take, ...i.what, ...i.do, ...i.sources.map((x) => x.label)])];
    if (words.some((t) => /\[[^\]]+\]/.test(t))) bad('there is still text in [brackets] to fill in');
    if (!u.items.length) bad('has no stories');
    for (const i of u.items) {
      if (!LEVEL[i.level]) bad(`"${i.title}" needs a level: now, week or know`);
      if (!i.do?.length || !i.what?.length || !i.who || !i.short || !i.take) bad(`"${i.title}" needs short, who, what, take and do`);
      if (!i.sources?.length || i.sources.some((s) => !s.url.startsWith('https://') || !s.label)) bad(`"${i.title}" needs a source with an https link`);
    }
  }
}

const brief = (u, base = '') => `<ol class="su-brief">${u.items.map((i, k) => `<li><a href="${base}#story-${k + 1}">${level(i.level)}<b>${tt(i.short)}</b>${ic('arrow', 20, 'arw')}</a></li>`).join('')}</ol>`;

export function updatesHub(list) {
  const [a, ...rest] = newest(list);
  return `<section class="hero inner"><div class="wrap">${crumb([['Home', '/'], ['Blog', '/blog/'], ['Security updates']])}<div class="hero-h"><div class="hero-l"><h1>AI security, in plain words</h1><p class="tag">For owners, not security experts</p></div><div class="hero-t"><p class="lead">What went wrong with AI tools, whether it touches your business, and what to do about it. Each update takes about five minutes to read.</p><div class="cta"><a class="btn btn-p" href="${urlOf(a)}">Read the latest${ARW}</a>${lnk('/services/ai-security/', 'Have yours checked')}</div></div></div>
<article class="x-box x-lift su-now"><div class="su-h"><p class="x-k">${esc(a.week)}</p><h2><a href="${urlOf(a)}">${tt(a.title)}</a></h2><p class="sm">Published ${time(a)}</p></div>${brief(a, urlOf(a))}</article></div></section>
${rest.length ? `<section class="sec"><div class="wrap"><div class="x-57 t-list"><h2 class="t-h">Earlier updates</h2><ul class="t-rows">${rest.map((u) => `<li><a href="${urlOf(u)}"><h4>${esc(u.title)}</h4><p class="sm">${esc(u.week)}, ${u.items.length} stories</p>${ic('arrow', 20, 'arw')}</a></li>`).join('')}</ul></div></div></section>` : ''}
<section class="sec"><div class="wrap"><div class="x-57 x-sp"><h2>How we write these</h2><div><ul class="x-li"><li>${ic('check')}<span>We start with public reports from security companies, software makers and government agencies. We don’t do the research ourselves.</span></li><li>${ic('check')}<span>A person on our side reads the original report, and we always link to it.</span></li><li>${ic('check')}<span>We put it in plain words, and add what it means for a small business.</span></li><li>${ic('check')}<span>If we get something wrong, we correct it and change the date.</span></li></ul><p class="sm x-note">Use a news reader? <a href="${HUB}feed.xml">Follow the feed</a>.</p></div></div></div></section>`;
}

export function updatePage(u, list, review = false) {
  const all = newest(list), older = all[all.indexOf(u) + 1];
  const mail = `mailto:?subject=${encodeURIComponent('Can you check these? ' + u.title)}&amp;body=${encodeURIComponent(`This AI security update has ${u.items.length} things to check:\n\nhttps://trustedtechleader.com${urlOf(u)}`)}`;
  return `<article><header class="hero inner su-top"><div class="wrap">${crumb([['Home', '/'], ['Blog', '/blog/'], ['Security updates', HUB], [u.week]])}<div class="x-57 x-sp"><div class="su-t"><h1>${tt(u.title)}</h1><p class="sm">Published ${time(u)}${u.dateModified !== u.datePublished ? `, updated ${day(u.dateModified)}` : ''}</p>${u.reviewedBy ? `<p class="sm">Read and edited by ${esc(u.reviewedBy)}</p>` : '<p class="sm" data-todo>Read and edited by [Your name]</p>'}<a class="lnk" href="${mail}">Send it to whoever looks after your computers${ARW}</a></div><div class="x-box x-lift"><div class="x-h"><span>The one-minute version</span></div>${brief(u)}</div></div></div></header>
${u.items.map((i, k) => `<section class="su-s" id="story-${k + 1}"><div class="wrap"><div class="x-57 x-sp"><div class="su-side">${level(i.level)}<h2>${tt(i.title)}</h2></div><div class="su-b">${i.what.map((p) => `<p>${esc(p)}</p>`).join('')}<div class="su-who"><p class="x-k">Does this affect you?</p><p>${esc(i.who)}.</p></div><div class="su-take"><h3>Our take</h3><p>${esc(i.take)}</p></div><fieldset class="su-do"><legend>What to do</legend>${i.do.map((d) => `<label><input type="checkbox"><span>${esc(d)}</span></label>`).join('')}</fieldset><p class="sm">Source: ${i.sources.map((s) => `<a href="${s.url}">${esc(s.label)}</a>`).join(' and ')}</p>${review && i.confirm?.length ? `<div class="su-rev"><p><b>For your review, never shown on the live site.</b> Open the source and find each of these:</p><ul>${i.confirm.map(([c, w]) => `<li><b>${esc(c)}</b><br>Where: ${esc(w)}</li>`).join('')}</ul></div>` : ''}</div></div></div></section>`).join('\n')}</article>
<section class="sec su-note"><div class="wrap"><p class="sm">We didn’t discover these problems. The credit goes to the teams we link to. This is general information, not advice about your own systems.</p></div></section>
${older ? `<section class="sec"><div class="wrap"><a class="x-next" href="${urlOf(older)}"><b>The one before: ${esc(older.title)}</b>${ic('arrow', 28, 'arw')}</a></div></section>` : ''}`;
}

export function latestStrip(list) {
  const u = newest(list)[0];
  if (!u) return '';
  return `<div class="x-box su-strip"><div class="x-h"><span>${esc(u.week)}</span><span>${u.items.length} stories</span></div>${brief({ ...u, items: u.items.slice(0, 4) }, urlOf(u))}<div class="su-f">${lnk(urlOf(u), 'Read the full update')}${lnk(HUB, 'All updates')}</div></div>`;
}
