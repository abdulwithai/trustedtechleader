// The case studies index (/case-studies/) and the layout of each case study.
// Words for a build live in content/case-studies/<slug>.html. Its headline, two facts, industry and pictures are in content/case-studies.json.
import { esc } from '../lib.mjs';
import { forCase } from './related.mjs';
import { ic, crumb, hdg, sec, next, book, ARW } from './parts.mjs';

const label = (list, id) => list.find((x) => x.id === id).label;
const live = (c) => /^Live /.test(c.maturity);
const img = (a, eager) => `<img src="${a.src}" alt="${esc(a.alt)}" width="${a.w}" height="${a.h}"${eager ? '' : ' loading="lazy"'}>`;

/** The picture on a card: a screen, or three phones, on the color of its industry. */
const art = (c, tag = '') => `<div class="w-art g-${c.industry}${c.phones ? ' w-ph' : ''}">${tag}${c.phones ? c.art.map((a) => `<span class="w-phone">${img(a)}</span>`).join('') : `<span class="w-win">${img(c.art[0])}</span>`}${c.drawn ? '<span class="w-tag">Example screen</span>' : ''}</div>`;
const facts = (c) => `<ul class="w-facts">${c.facts.map(([a, b]) => `<li><b>${esc(a)}</b> ${esc(b)}</li>`).join('')}</ul>`;
const card = (c, cases, i = -1) => `<li class="w-card" data-i="${c.industry}" data-c="${c.category}">${art(c, i === 0 ? '<span class="w-tag w-tag--on">Featured</span>' : '')}<div class="w-bd"><h3><a href="/case-studies/${c.slug}/">${esc(c.headline)}</a></h3>${facts(c)}<p class="w-ind">${esc(label(cases.industries, c.industry))}</p></div></li>`;

export function workHub({ cases }) {
  const get = (s) => cases.items.find((c) => c.slug === s);
  const pick = (id, name, all, list) => `<div class="fld"><label for="w-${id}">${name}</label><select id="w-${id}" data-pick="${id}"><option value="">${all}</option>${list.map((x) => `<option value="${x.id}">${esc(x.label)}</option>`).join('')}</select></div>`;
  const [l, m, r] = ['ro-plant-monitoring-system', 'multi-tenant-pharmacy-erp-pos', 'ai-social-carousel-content-pipeline'].map(get);
  const n = (v, t) => `<li><span>${t}</span><b>${v}</b></li>`;
  return [
    `<section class="hero inner w-top"><div class="wrap">${crumb([['Home', '/'], ['Case studies']])}<div class="w-intro"><h1>Things we have built</h1><p class="lead">A pharmacy till that works offline. A sauna you book by the night. A cafe’s own app. Our team built all of these, and each page says what the problem was and what we did about it.</p></div><div class="w-stage"><span class="w-win w-side g-operations">${img(l.art[0], true)}</span><span class="w-win w-main g-health">${img(m.art[0], true)}</span><span class="w-win w-side g-media">${img(r.art[0], true)}</span></div></div></section>`,
    sec(`<div class="hdg"><h2>Our work</h2><p class="lead">Most are finished and some aren’t. Each page tells you which. Screens are real unless they’re marked as an example.</p></div><div class="w-pick" data-picks hidden>${pick('i', 'Industry', 'All industries', cases.industries)}${pick('c', 'Kind of build', 'All kinds', cases.categories)}<p class="sm" role="status" data-count></p></div><ul class="w-grid" data-list>${cases.items.map((c, i) => card(c, cases, i)).join('')}</ul><div class="w-none" data-none hidden><p>Nothing here matches both choices yet.</p><button type="button" class="btn btn-o" data-reset>Show everything</button></div><p class="w-more" data-more hidden><button type="button" class="btn btn-o">Show all ${cases.items.length} case studies</button></p>`, 'id="work"'),
    '<!-- include: proof/22-case-studies.html -->',
    sec(`${hdg('The count so far', 'Counted from this page, not rounded up.')}<ul class="w-nums">${n(cases.items.length, 'Projects written up')}${n(cases.items.filter(live).length, 'Open to the public when we last checked')}${n(cases.industries.length, 'Industries they come from')}${n(cases.items.filter((c) => c.category === 'ai-automation').length, 'Built around AI or automation')}</ul>`),
    next('/services/ai-engineers/', 'Need people who build things like this? See AI engineers'),
    book('Is one of these close to your problem?', 'Tell us which one, and what’s different about yours.', 'Example: our quoting lives in five spreadsheets'),
  ].join('\n\n');
}

/* ---------- one case study ---------- */
const between = (h, re) => h.match(re)?.[1] ?? '';
const cut = (h, slug) => {
  const s = {};
  for (const m of h.matchAll(/<section([^>]*)>([\s\S]*?)<\/section>/g)) {
    const id = between(m[1], / id="([^"]+)"/), cls = between(m[1], /class="([^"]+)"/);
    const k = /cs-hero/.test(cls) ? 'hero' : /cs-glance/.test(cls) ? 'glance' : /cs-showcase/.test(cls) ? 'show' : /cs-story/.test(cls) ? 'story' : /cs-arch-band/.test(cls) ? 'arch' : /cs-cta/.test(cls) ? 'cta' : id || 'words';
    s[k] = { id, inner: m[2] };
  }
  for (const k of ['hero', 'glance', 'show', 'words', 'features', 'stack', 'value']) if (!s[k]) throw new Error(`${slug}: section "${k}" not found`);
  return s;
};
const lis = (h) => [...h.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
const dds = (h) => [...h.matchAll(/<div\b[^>]*><dt>([\s\S]*?)<\/dt><dd>([\s\S]*?)<\/dd>/g)].map((m) => [m[1], m[2]]);
const clean = (h) => h.replace(/<span class="cs-index"[^>]*>\d+<\/span>/g, '');

export function casePage(c, html, d) {
  const { cases } = d;
  const s = cut(html, c.slug), meta = dds(s.hero.inner), glance = dds(s.glance.inner);
  const summary = between(s.hero.inner, /<p class="lead">([\s\S]*?)<\/p>/);
  const row = (id) => { const x = s.words.inner.match(new RegExp(`cs-row" id="${id}">[\\s\\S]*?<h2>([\\s\\S]*?)</h2>[\\s\\S]*?<div class="cs-prose">([\\s\\S]*?)</div>`)); if (!x) throw new Error(`${c.slug}: "${id}" not found`); return { h: x[1], p: x[2] }; };
  const problem = row('challenge'), answer = row('solution');
  const drawing = (h) => h.match(/<details class="cs-tech">[\s\S]*?(<figure[\s\S]*<\/figure>)[\s\S]*?<\/details>/)?.[1] ?? '';

  // Pictures: the first real one goes to the top of the page, the others stay in "What it looks like".
  const figs = (s.show.inner.match(/<figure class="cs-shot">[\s\S]*?<\/figure>/g) ?? []).sort((a, b) => b.includes(`/${c.first}.jpg`) - a.includes(`/${c.first}.jpg`)), drawn = s.show.inner.match(/<figure class="cs-screen"[\s\S]*?<\/figure>/)?.[0] ?? '';
  const used = c.phones ? 3 : figs.length ? 1 : 0, big = (f) => f.match(/<img\b[^>]*>/)[0].replace(/ loading="lazy"/, '').replace(/\/>$/, '>');
  const order = c.phones ? c.phones.map((n) => figs.find((f) => f.includes(`/${n}.jpg`))) : figs, rest = c.phones ? figs : figs.slice(used);
  const cap = used === 1 ? between(figs[0], /<figcaption>([\s\S]*?)<\/figcaption>/) : used ? between(s.show.inner, /<\/h2>\s*<p>([\s\S]*?)<\/p>/) : '';
  const stage = c.phones ? `<div class="w-big w-ph g-${c.industry}">${order.map((f) => `<span class="w-phone">${big(f)}</span>`).join('')}</div>` : used ? `<div class="w-big g-${c.industry}"><span class="w-win">${big(figs[0])}</span></div>` : `<div class="w-big w-drawn g-${c.industry}">${drawn}</div>`;
  const showHead = between(s.show.inner, /<div class="cs-showcase__head">([\s\S]*?)<\/div>/);
  const gallery = (used && drawn ? drawn : '') + (rest.length ? `<div class="cs-shots cs-shots--inner${c.phones ? ' w-phs' : ''}">${rest.join('')}</div>` : '');

  const feats = lis(s.features.inner).map((x) => `<li>${x.replace(/<span class="cs-feature__n">\d+<\/span>/, '')}</li>`), head = 6;
  const flist = (l) => `<ol class="w-sol">${l.join('')}</ol>`;
  const fnote = between(s.features.inner, /<p class="body-sm">([\s\S]*?)<\/p>/), fname = between(s.features.inner, /<h2[^>]*>([\s\S]*?)<\/h2>/);
  const deep = ['arch', 'implementation'].filter((k) => s[k]).map((k) => `<div class="w-deep${k === 'arch' ? ' band-dark cs-arch-band' : ''}"${s[k].id ? ` id="${s[k].id}"` : ''}>${clean(s[k].inner)}</div>`).join('');
  const names = ['arch', 'implementation'].filter((k) => s[k]).map((k) => between(s[k].inner, /<h2[^>]*>([\s\S]*?)<\/h2>/));
  const stack = dds(s.stack.inner);
  const sName = between(s.stack.inner, /<h2[^>]*>([\s\S]*?)<\/h2>/), sNote = between(s.stack.inner, /<p class="body-sm">([\s\S]*?)<\/p>/);
  const i = cases.items.indexOf(c), others = [...cases.items.slice(i + 1), ...cases.items.slice(0, i)];
  const more = [...others.filter((x) => x.industry === c.industry), ...others.filter((x) => x.industry !== c.industry && x.category === c.category), ...others].filter((x, n, a) => a.indexOf(x) === n).slice(0, 3);
  // The next build in the list is always linked, so every write-up can be reached from another one.
  if (!more.includes(others[0])) more[2] = others[0];
  const jump = [['problem', 'The problem', 'challenge'], ['solution', answer.h === 'The solution' ? 'The solution' : answer.h, 'solution'], ['result', 'What it changes', 'value'], ['tools', 'What it’s built with', 'stack']];

  return [
    `<section class="hero inner"><div class="wrap">${crumb([['Home', '/'], ['Case studies', '/case-studies/'], [c.title]])}<div class="w-head"><div><p class="w-kick">Case study: ${esc(c.categoryLabel.replace(/^(?!AI|SaaS|Word)./, (x) => x.toLowerCase()))}</p><h1>${esc(c.headline)}</h1></div><div class="w-side-t"><p class="lead">${esc(c.plain)}</p><a class="btn btn-p" href="#book">Book a call${ARW}</a></div></div><div class="w-key"><ul class="w-two">${c.facts.map(([a, b]) => `<li><b>${esc(a)}</b><span>${esc(b)}</span></li>`).join('')}</ul><dl class="w-meta">${meta.filter(([k]) => k !== 'Category').map(([k, v]) => `<div><dt>${k === 'Maturity' ? 'Where it stands' : k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>${stage}${cap ? `<p class="w-cap">${cap}</p>` : ''}<ul class="w-jump">${jump.map(([, t, id]) => `<li><a href="#${id}">${t}</a></li>`).join('')}</ul></div></section>`,
    sec(`<div class="w-say"><p class="w-kick">What sets it apart</p><p class="w-big-t">${c.apart ? esc(c.apart) : glance.find(([k]) => /apart/.test(k))[1]}</p></div>`),
    sec(`<div class="w-prob"><div><h2>${problem.h}</h2><p class="sm"><b>Who it’s for</b><br>${glance[0][1]}</p></div><div class="cs-prose">${problem.p}</div></div>`, 'id="challenge"'),
    `<section class="dark w-dark" id="solution"><div class="wrap"><div class="w-dh"><h2>${answer.h}</h2><div class="w-dp"><p>${summary}</p></div></div><h3 class="w-fh" id="features">${fname}</h3>${fnote ? `<p class="w-fn">${fnote}</p>` : ''}${flist(feats.slice(0, head))}${feats.length > head ? `<details class="w-rest"><summary>Show ${feats.length - head} more</summary>${flist(feats.slice(head)).replace('<ol class="w-sol"', `<ol class="w-sol" start="${head + 1}" style="counter-reset:s ${head}"`)}</details>` : ''}</div></section>`,
    gallery ? `<section class="sec cs-showcase"><div class="wrap"><div class="cs-showcase__head">${showHead}</div>${gallery}</div></section>` : '',
    s.flow ? `<section class="sec cs-section" id="flow">${clean(s.flow.inner)}</section>` : '',
    s.story ? `<section class="sec cs-story-sec"><div class="wrap">${s.story.inner}</div></section>` : '',
    sec(`<div class="hdg"><h2>What it changes</h2></div><ul class="w-res">${lis(s.value.inner).map((x) => `<li>${ic('check', 24)}<span>${x}</span></li>`).join('')}</ul>`, 'id="value"'),
    sec(`<div class="hdg"><h2>${sName}</h2>${sNote ? `<p class="lead">${sNote}</p>` : ''}</div><dl class="w-tech">${stack.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl><details class="w-fold"><summary><span><b>For your technical team</b><small>${['How it works', ...names].join(', ')}</small></span></summary><div class="w-in"><div class="cs-prose w-how">${answer.p}</div>${drawing(s.words.inner)}${deep}${drawing(s.stack.inner)}</div></details>`, 'id="stack"'),
    s.network ? `<section class="sec cs-section" id="network">${clean(s.network.inner)}</section>` : '',
    sec(`<div class="hdg"><h2>More case studies</h2><p class="lead"><a href="/case-studies/">See all ${cases.items.length}</a></p></div><ul class="w-grid">${more.map((x) => card(x, cases)).join('')}</ul>${forCase(c.slug, d)}`),
    book('Want something like this built?', 'Tell us the job it should do. We’ll tell you how we’d go about it.', 'Example: our quoting lives in five spreadsheets'),
  ].filter(Boolean).join('\n\n');
}
