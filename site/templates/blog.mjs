// The blog. Facts about each article are in content/blog.json, the words in content/blog/<slug>.md.
import { esc } from '../lib.mjs';
import { latestStrip } from './updates.mjs';
import { crumb, hdg, sec, book, toc as tocOf } from './parts.mjs';

const slugify = (t) => t.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/* ---------- the words: a small part of Markdown, plus boxes that start with "::" ---------- */
const inline = (s) => esc(s)
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, t, u) => `<a href="${u}"${/^https?:/.test(u) ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`)
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
const cells = (l) => l.replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));

function markdown(src) {
  const toc = [], out = [];
  for (const part of src.replace(/\r/g, '').trim().split(/\n{2,}/)) {
    const lines = part.split('\n'), first = lines[0];
    if (first.startsWith('## ')) { const t = first.slice(3); toc.push([slugify(t), t]); out.push(`<h2 id="${slugify(t)}">${inline(t)}</h2>`); continue; }
    if (first.startsWith(':: ')) {
      const [, kind, title] = first.match(/^:: (\w+) ?(.*)$/), rest = lines.slice(1);
      if (kind === 'short') out.push(`<div class="b-short"><p class="b-k">The short answer</p><p>${inline(rest.join(' '))}</p></div>`);
      else if (kind === 'note') out.push(`<div class="b-note"><p class="b-k">${esc(title)}</p><p>${inline(rest.join(' '))}</p></div>`);
      else if (kind === 'say') out.push(`<figure class="b-say"><figcaption>${esc(title)}</figcaption><p data-say>${esc(rest.join(' '))}</p><button type="button" class="b-copy" data-copy hidden>Copy this text</button></figure>`);
      else if (kind === 'check') out.push(`<ul class="b-check">${rest.map((l) => `<li><label><input type="checkbox"><span>${inline(l.replace(/^- /, ''))}</span></label></li>`).join('')}</ul>`);
      else throw new Error('Unknown box in an article: ' + kind);
      continue;
    }
    if (first.startsWith('|')) { const [h, ...rows] = lines.map(cells); out.push(`<table class="x-tb b-tb"><thead><tr>${h.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map((c, i) => `<td data-l="${h[i + 1]}"><span>${c}</span></td>`).join('')}</tr>`).join('')}</tbody></table>`); continue; }
    if (/^- /.test(first)) { out.push(`<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`); continue; }
    if (/^\d+\. /.test(first)) { out.push(`<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`); continue; }
    out.push(`<p>${inline(lines.join(' '))}</p>`);
  }
  return { html: out.join('\n'), toc };
}

/* ---------- one drawing for each article ---------- */
const ART = {
  call: '<div class="ba-ph"><p class="ba-miss"><b>Missed call</b><span>2:14 pm</span></p><p>Sorry we missed you, we’re probably on a job. What do you need help with?</p><p class="me">Burst pipe. 30309</p></div>',
  names: '<div class="ba-names"><span>SEO</span><span>AEO</span><span>GEO</span><b>One clear, correct page</b></div>',
  profile: '<div class="ba-prof"><b>Hill Plumbing</b><p class="no">24/7 Emergency Plumber Austin</p><ul><li>Hours</li><li>Phone</li><li>Main category</li></ul></div>',
  ask: '<div class="ba-ask"><p>If we stop working together next month, what do I keep?</p><span>Well, it depends…</span></div>',
  month: `<div class="ba-cal">${Array.from({ length: 28 }, (x, i) => `<i${[0, 1].includes(i) ? ' class="a"' : [9, 17].includes(i) ? ' class="b"' : i === 27 ? ' class="c"' : ''}></i>`).join('')}<p><span class="a">Billed</span><span class="b">Changes</span><span class="c">Report</span></p></div>`,
};
const art = (p) => `<div class="b-art ba-${p.art}-bg" aria-hidden="true">${ART[p.art]}</div>`;
const meta = (p) => `<p class="x-k">${esc(p.category)}, ${p.readingMinutes} min read</p>`;
const card = (p, big = false) => `<li class="b-card${big ? ' b-big' : ''}">${art(p)}<div class="b-bd"><p class="b-when">${esc(p.when)}</p><h${big ? 2 : 3}><a href="/blog/${p.slug}/">${esc(p.title)}</a></h${big ? 2 : 3}><p class="sm">${esc(p.description)}</p>${meta(p)}</div></li>`;
const newest = (posts) => [...posts].sort((x, y) => y.datePublished.localeCompare(x.datePublished));

export function blogHub({ posts, updates }) {
  const [a, ...rest] = newest(posts);
  return [
    `<section class="hero inner"><div class="wrap">${crumb([['Home', '/'], ['Blog']])}<div class="b-intro"><h1>Read this before you pay someone</h1><p class="lead">That includes us. These are the things we’d explain on a call, written down so you can do them yourself or ask better questions.</p></div><ul class="b-list">${card(a, true)}${rest.map((p) => card(p)).join('')}</ul></div></section>`,
    updates.length ? sec(`${hdg('AI security updates', 'Fake add-ons, leaked files and other trouble with AI tools. Short, and only what a small business can act on.')}${latestStrip(updates)}`, 'id="security"') : '',
    sec(`<div class="b-how"><h2>How we write these</h2><div><p>We only write about things we work with or get asked about. When we state a rule, we link to whoever made it, so you can check that it still applies.</p><p>Where we sell something related, the article says so. Found a mistake? <a href="mailto:hello@trustedtechleader.com">Email us</a> and we’ll correct it.</p></div></div>`),
    book('Got a question we haven’t covered?', 'Ask it on a call. You’ll get the answer there and then.', 'Example: why does ChatGPT name my competitor?'),
  ].filter(Boolean).join('\n\n');
}

export function post(p, { cfg, posts }) {
  const { html, toc } = markdown(p.md);
  const by = cfg.founder.name ? `By ${esc(cfg.founder.name)}, founder` : `By the team at ${cfg.legalName}`;
  const upd = p.dateModified > p.datePublished ? `Updated <time datetime="${p.dateModified}">${longDate(p.dateModified)}</time>` : `<time datetime="${p.datePublished}">${longDate(p.datePublished)}</time>`;
  const others = newest(posts).filter((x) => x.slug !== p.slug), more = [...others.filter((x) => x.category === p.category), ...others.filter((x) => x.category !== p.category)].slice(0, 2);
  return [
    `<article><header class="hero inner"><div class="wrap">${crumb([['Home', '/'], ['Blog', '/blog/'], [p.title]])}<div class="b-hd"><div><h1>${esc(p.title)}</h1><p class="lead">${esc(p.description)}</p><p class="sm">${by}. ${upd}. ${p.readingMinutes} min read.</p></div>${art(p)}</div></div></header><div class="wrap t-art">${tocOf(toc.map(([id, t]) => `<li><a href="#${id}">${esc(t)}</a></li>`).join(''))}<div class="prose b-prose">${html}</div></div></article>`,
    sec(`${hdg('Read next')}<ul class="b-list">${more.map((x) => card(x)).join('')}</ul>`),
    book('Rather talk it through?', 'Tell us what you’ve got and what’s bothering you. It’s free and takes 20 minutes.', 'Example: we miss calls while we’re on jobs'),
  ].join('\n\n');
}
