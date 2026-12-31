// Building blocks for the industry pages. Each page in this folder supplies its own colors, drawing and words.
// Color meaning is the same on every page: the accent is what AI does, yellow is what waits for a person.
import { esc } from '../lib.mjs';
import { ic as arrowIcon, crumb, faq, book, sec, cta, lnk, dot, ARW } from '../templates/parts.mjs';

export { sec, dot, lnk, esc, ARW };

const I = {
  phone: '<path d="M6 3h4l2 5-2.500 1.500a11 11 0 0 0 5 5L16 12l5 2v4a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/>',
  chat: '<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
  cal: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/><path d="M9 15l2 2 4-4"/>',
  doc: '<path d="M6 3h8l4 4v14H6zM14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
  pen: '<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M13 7l4 4"/>',
  money: '<path d="M3 6h18v12H3z"/><circle cx="12" cy="12" r="3"/><path d="M6 9v0M18 15v0"/>',
  star: '<path d="M12 3l2.700 5.800 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3.100 1.200-6.200L3 9.600l6.300-.800z"/>',
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  sort: '<path d="M4 5h16l-6 8v6l-4 2v-8z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  truck: '<path d="M2 6h12v11H2zM14 10h4l4 4v3h-8z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  box: '<path d="M3 8l9-5 9 5v9l-9 5-9-5zM3 8l9 5 9-5M12 13v9"/>',
  part: '<circle cx="12" cy="12" r="3"/><path d="M12 2l2 3 4-1 1 4 3 2-2 3 1 4-4 1-2 4-3-2-4 1-1-4-4-1 1-4-2-3 3-2 1-4 4 1z"/>',
  photo: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  loop: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/>',
  find: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/>',
  hand: '<path d="M4 13l4-1 5 4h4M8 20l8 1 5-6-2-1-4 2M12 9V3M9 6l3-3 3 3"/>',
};
export const icon = (k, s = 28) => { if (!I[k]) throw new Error('No icon ' + k); return `<svg class="ic" aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24">${I[k]}</svg>`; };

/** A drawing. Without a label it is decoration, because the words next to it say the same. */
export const svg = (w, h, inner, label = '', cls = '') => `<svg class="n-svg${cls ? ' ' + cls : ''}" viewBox="0 0 ${w} ${h}" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${inner}</svg>`;
export const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
export const t = (x, y, s, cls = 'fi', size = 17, anchor = 'start') => `<text x="${x}" y="${y}" class="${cls}" style="font-size:${size}px" text-anchor="${anchor}">${s}</text>`;

export const EX = '<span class="n-ex">Example</span>';
export const key = (a = 'AI does it', b = 'Waits for your OK') => `<p class="n-key"><span><i class="ai"></i>${a}</span><span><i class="you"></i>${b}</span></p>`;

/** A record: title, rows of [label, value, needsPerson]. */
export const card = (title, rows, foot = '', cls = '') => `<div class="n-card ${cls}"><p class="n-ch"><b>${title}</b>${EX}</p><dl>${rows.map(([k, v, f]) => `<div${f ? ' class="you"' : ''}><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>${foot ? `<p class="n-cf">${foot}</p>` : ''}</div>`;
/** A conversation: [who, words, side]. Side "us" is the assistant, "you" is a person on the team. */
export const chat = (title, lines) => `<div class="n-card n-chat"><p class="n-ch"><b>${title}</b>${EX}</p><ol>${lines.map(([who, words, side = 'them']) => `<li class="${side}"><small>${who}</small><p>${words}</p></li>`).join('')}</ol></div>`;

/** Choices that switch what is shown, with no script. Parts marked .o1 to .o5 inside `body` follow the choice too. */
export const pick = (name, label, options, body, cls = '') => `<div class="n-sw ${cls}"><fieldset class="n-seg"><legend class="n-vh">${label}</legend>${options.map((o, i) => `<label><input type="radio" name="${name}"${i ? '' : ' checked'}><span>${o}</span></label>`).join('')}</fieldset>${body}</div>`;
export const panels = (list, cls = '') => `<div class="n-ps ${cls}">${list.map((x) => `<div>${x}</div>`).join('')}</div>`;

export const head2 = (h, p = '') => `<div class="n-hd rv"><h2>${h}</h2>${p ? `<p class="lead">${p}</p>` : ''}</div>`;
/** Words on one side, something to look at on the other. */
export const duo = (h, p, thing, { flip = false, extra = '', tone = '' } = {}) => `<section class="sec${tone ? ` n-band ${tone}` : ''}"><div class="wrap"><div class="n-duo${flip ? ' flip' : ''}"><div class="n-tx"><h2 class="rv">${h}</h2><p class="lead">${p}</p>${extra}</div><div class="rv">${thing}</div></div></div></section>`;
export const wide = (h, p, thing, tone = '') => `<section class="sec${tone ? ` n-band ${tone}` : ''}"><div class="wrap">${head2(h, p)}<div class="rv">${thing}</div></div></section>`;

const SVC = { 'ai-agents': 'AI agents', 'ai-systems': 'Chat and voice assistants', 'process-automation': 'Process automation', 'system-modernization': 'System modernization', 'get-found': 'Get Found in AI answers', 'crm-setup-and-management': 'CRM setup', automation: 'Marketing automation', 'ai-engineers': 'AI engineers', 'first-ai-project': 'Your first AI project' };
const S = { agents: 'ai-agents', voice: 'ai-systems', process: 'process-automation', modern: 'system-modernization', found: 'get-found', crm: 'crm-setup-and-management', follow: 'automation', engineers: 'ai-engineers' };

function hero(p) {
  const h = p.hero;
  return `<section class="n-hero m-${h.mode ?? 'split'} t-${h.tone ?? 'light'}${h.cls ? ' ' + h.cls : ''}"><div class="wrap">${crumb([['Home', '/'], ['Industries', '/industries/'], [p.nav]])}<div class="n-hg"><div class="n-ht"><p class="n-who">${p.eyebrow ?? p.who}</p><h1>${p.h1}</h1><p class="lead">${p.lead}</p>${cta(lnk('#jobs', 'What we take on'))}</div><div class="n-art">${h.art}</div></div></div></section>`;
}
function jobs(p) {
  const j = p.jobs, look = j.look ?? 'tiles';
  return `<section class="sec n-jobs j-${look}" id="jobs"><div class="wrap">${head2(j.h, j.p)}<ol class="rv">${j.list.map(([i, h, d, s]) => `<li>${icon(i, 32)}<div><h3>${h}</h3><p>${d}</p></div><a href="/services/${S[s]}/">${SVC[S[s]]}${ARW}</a></li>`).join('')}</ol></div></section>`;
}
function keep(p, photo) {
  const k = p.keep;
  return `<section class="sec n-keep k-${k.look ?? 'side'}"><div class="wrap"><div class="n-kg rv"><div class="n-kp">${photo}</div><div class="n-kt"><h2>${k.h}</h2><ul>${k.list.map((x) => `<li>${dot()}<span>${x}</span></li>`).join('')}</ul></div></div></div></section>`;
}
const found = (p) => `<section class="sec n-found" id="found"><div class="wrap"><div class="n-fg rv fl-${p.found.look}"><div class="n-fq"><p>Someone asks an AI assistant</p><blockquote>“${p.found.q}”</blockquote></div><div class="n-fa"><h2>${p.found.h}</h2><p class="lead">${p.found.p}</p>${lnk('/services/get-found/', 'How Get Found works')}</div></div></div></section>`;

const COST = { q: 'What does it cost?', a: 'You get the price in writing before we start, for one agreed job. The first call is free.' };
const TOOLS = { q: 'Will it work with the software we have?', a: 'Often, yes. We check your tools on the first call and tell you before you pay for anything.' };

const VARS = { ink: '--ink', ink2: '--ink2', ground: '--ground', panel: '--panel', acc: '--blue', accH: '--blue-h', accS: '--blue-s', deep: '--deep', pop: '--pop', r: '--r' };
const style = (c) => Object.entries(c).map(([k, v]) => `${VARS[k]}:${v}`).join(';') + `;--blue-a:${c.accH}`;

/** Puts a page together. `order` changes the running order, so pages do not all read the same way. */
export function render(p, { photo, related = '', proof = '' }) {
  const part = { jobs: () => jobs(p), keep: () => keep(p, photo), found: () => found(p), proof: () => proof, scene: () => p.scene(), more: () => (p.more ? p.more() : '') };
  const order = p.order ?? ['jobs', 'scene', 'keep', 'more', 'proof', 'found'];
  for (const k of ['jobs', 'scene', 'keep', 'found']) if (!order.includes(k)) throw new Error(`${p.nav}: ${k} is missing from order`);
  const list = [hero(p), ...order.map((k) => part[k]()), faq(p.who.length < 40 ? `Questions from ${p.who.slice(4)}` : 'Good questions', [...p.faqs.map(([q, a]) => ({ q, a })), p.tools ?? TOOLS, p.cost ?? COST]), related, book(...p.book)];
  return `<div class="n f-${p.face ?? 'sans'}" style="${style(p.colors)}">${list.filter(Boolean).join('\n\n')}</div>`;
}
