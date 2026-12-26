// Which page points to which. The choices are in content/related.json:
// "case:<slug>", "trade:<slug>", "post:<slug>", "service:<slug>" or "updates" (the security updates, left out while none are live).
import { esc } from '../lib.mjs';
import { ic, lnk, sec } from './parts.mjs';

const LABEL = { insurance: 'Insurance', 'real-estate': 'Real estate', logistics: 'Logistics', 'financial-services': 'Finance' };
/** The short name of an industry, as the menus show it. */
export const tradeName = (slug, byslug) => LABEL[slug] ?? byslug[slug]?.navLabel ?? slug;

function find(ref, d) {
  const [kind, slug] = ref.split(':');
  const need = (x) => { if (!x) throw new Error('related.json points to nothing: ' + ref); return x; };
  if (kind === 'case') return { kind: 'We built this', url: `/case-studies/${slug}/`, name: need(d.cases.items.find((c) => c.slug === slug)).headline };
  if (kind === 'post') return { kind: 'Read this', url: `/blog/${slug}/`, name: need(d.posts.find((p) => p.slug === slug)).title };
  if (kind === 'trade') return { kind: 'Your trade', url: `/industries/${slug}/`, name: tradeName(need(d.byslug[slug] || LABEL[slug]) && slug, d.byslug) };
  if (kind === 'service') return { kind: 'The service', url: `/services/${slug}/`, name: need(d.services[slug] ?? d.serviceNames[slug]).navLabel };
  if (kind === 'updates') return d.updates.length ? { kind: 'Keep up', url: '/security-updates/', name: 'AI security updates, in plain words' } : null;
  throw new Error('Unknown kind of link in related.json: ' + ref);
}
const all = (refs, d) => (refs ?? []).map((x) => find(x, d)).filter(Boolean);

/** A list near the end of a service page. */
export function forService(slug, d) {
  const [h, refs] = d.related.services[slug] ?? [];
  return h ? sec(`<div class="x-57 t-list"><h2 class="t-h">${esc(h)}</h2><ul class="t-rows">${all(refs, d).map((x) => `<li><a href="${x.url}"><h3>${esc(x.name)}</h3><p class="sm">${x.kind}</p>${ic('arrow', 20, 'arw')}</a></li>`).join('')}</ul></div>`) : '';
}
/** One line under a case study. */
export const forCase = (slug, d) => `<p class="t-near"><b>If this is close to your problem</b>${all(d.related.cases[slug], d).map((x) => lnk(x.url, esc(x.name))).join('')}</p>`;
/** Extra links for the line at the end of an industry page. */
export const forTrade = (slug, d) => all(d.related.trades[slug], d).map((x) => lnk(x.url, esc(x.name))).join('');
