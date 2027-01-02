// The service pages carried over from the old site. Only services without "retired" in services.json get a page.
// Each opens with a small picture of the work itself, so no two pages look the same.
import { esc } from '../lib.mjs';
import { ic, dot, crumb, hdg, sec, cta, lnk, faq, table, next, book } from './parts.mjs';

const ex = '<span>Example</span>';
const bar = (w, c = 'var(--blue)') => `<i style="display:block;height:12px;border-radius:3px;width:${w}%;background:${c}"></i>`;
const row = (a, b) => `<div class="x-row"><span>${a}</span><span>${b}</span></div>`;
const PIC = {
  'web-design-and-build': () => `<div class="x-box x-lift"><p class="x-h">What a phone visitor waits for${ex}</p><div class="x-p t-stack"><div><p class="x-k">A slow site</p>${bar(100, '#D9DCE6')}<p class="sm">6 seconds. Many people have already left.</p></div><div><p class="x-k">What we build to</p>${bar(41)}<p class="sm">Under 2.5 seconds, on a phone.</p></div><div class="t-phone"><b>Leaking tap? We’re open now.</b><span class="chip">Call</span><span class="chip g">Book a visit</span></div></div></div>`,
  seo: () => `<div class="x-box x-lift x-srch" style="margin:0;width:100%"><p class="x-in">${ic('search', 22)}<span>water heater repair near me</span></p><ol class="t-res"><li><small>A national directory</small><b>10 best plumbers in your area</b></li><li class="me"><small>Your business, your town</small><b>Water heater repair, same day</b><span>What it costs, what we check first, and when we can come.</span></li><li><small>A competitor</small><b>Home</b></li></ol><p class="x-ft">An example, not a promised ranking</p></div>`,
  geo: () => `<div class="x-box x-lift"><p class="x-h">Ask an AI about a business${ex}</p><div class="x-talk" style="min-height:0"><p class="c">Are they open on Saturdays?</p><p class="r">Their website says 9 to 1. An old directory says closed. I’d call first.</p></div><div class="x-p" style="border-top:1px solid var(--line)">${row('Website', '9 to 1')}${row('Google profile', '9 to 1')}${row('Old directory', '<b>Closed, needs fixing</b>')}</div></div>`,
  aeo: () => `<div class="x-box x-lift x-srch" style="margin:0;width:100%"><p class="x-in">${ic('search', 22)}<span>how long does a roof last</span></p><p class="x-an" style="min-height:0"><mark>An asphalt shingle roof usually lasts 20 to 30 years.</mark> Heat, storms and poor airflow shorten that. After 20 years, have it looked at once a year.</p><p class="x-ft"><span>The answer first, the detail after</span><span>Example</span></p></div>`,
  'google-business-profile': () => `<div class="x-box x-lift"><p class="x-h">${ic('pin', 20)}Your profile on Google Maps${ex}</p><ul class="x-slotl t-prof"><li><span>${ic('check')}</span><b>Name matches the sign</b><span>Done</span></li><li><span>${ic('check')}</span><b>Main category is right</b><span>Done</span></li><li><span>${dot()}</span><b>Holiday hours</b><span>Missing</span></li><li><span>${dot()}</span><b>Three new reviews</b><span>Reply drafted</span></li><li><span>${dot()}</span><b>Photos</b><span>Two years old</span></li></ul></div>`,
  'paid-ads': () => `<div class="x-box x-lift"><p class="x-h">A monthly report you can read${ex}</p><div class="x-p t-stack">${row('You spent', '$1,200')}${row('People who called', '24')}${row('Cost per call', '<b>$50</b>')}${row('Stopped', 'One ad that brought clicks but no calls')}${row('Next month', 'More budget on the ad that brings calls')}</div></div>`,
  'social-media-content': () => `<div class="x-box x-lift"><p class="x-h">Next week, waiting for your yes${ex}</p><ul class="x-slotl t-prof"><li><span>Mon</span><b>Before and after: a kitchen in 9 days</b><span>${dot('ok')}</span></li><li><span>Tue</span><b>Short video: the one tool we won’t work without</b><span>${dot('ok')}</span></li><li><span>Thu</span><b>Three questions to ask any contractor</b><span>${dot()}</span></li><li><span>Sat</span><b>Meet the crew</b><span>${dot()}</span></li></ul><p class="x-ft"><span>${dot('ok')} Approved</span><span>${dot()} Waiting for you</span></p></div>`,
  'crm-setup-and-management': () => `<div class="x-box x-lift"><p class="x-h">Every lead, one board${ex}</p><div class="x-p x-kan t-kan"><div><p>New</p><span>Website form<small>2 minutes ago</small></span><span>Missed call<small>Text sent</small></span></div><div><p>Quoted</p><span>Deck repair<small>Follow up today</small></span></div><div><p>Won</p><span>Fence, 40 ft<small>Starts Monday</small></span></div></div></div>`,
  automation: () => `<div class="x-box x-lift"><p class="x-h">What happens after a form is sent${ex}</p><ol class="x-p x-time t-flow"><li><span>9:14 PM</span>${dot()}<div>A customer asks for a quote</div></li><li><span>9:14 PM</span>${dot('ok')}<div>They get a text: “Got it. Can we call at 8:30?”</div></li><li><span>8:00 AM</span>${dot('ok')}<div>Your team sees it at the top of the list</div></li><li><span>Two days later</span>${dot('ok')}<div>No reply yet, so a polite nudge goes out</div></li></ol></div>`,
};
const STAGES = [
  ['Get noticed', ['social-media', 'paid-ads']],
  ['Get found', ['get-found', 'seo', 'google-business-profile']],
  ['Win the lead', ['web-design-and-build', 'ai-systems', 'automation', 'crm-setup-and-management']],
];
export { STAGES };

export function servicePage(s, { services, plans, cases }) {
  const i = Object.keys(PIC).indexOf(s.slug);
  const hero = [
    // three openings, so neighbours differ
    () => `<section class="hero inner"><div class="wrap">${cr}<div class="x-2 x-sp x-mid"><div class="x-tx t-h1">${h}</div><div class="sq on">${PIC[s.slug]()}</div></div></div></section>`,
    () => `<section class="x-dkh"><div class="wrap">${cr}<div class="x-2 x-sp x-mid t-dkh"><div class="x-tx t-h1">${h}</div><div class="sq on">${PIC[s.slug]()}</div></div></div></section>`,
    () => `<section class="hero inner"><div class="wrap">${cr}<div class="hero-h"><div class="hero-l"><h1>${esc(s.h1)}</h1></div><div class="hero-t"><p class="lead">${esc(s.lead)}</p>${go}</div></div><div class="t-stage"><div><div class="sq on">${PIC[s.slug]()}</div></div></div></div></section>`,
  ][i % 3];
  const cr = crumb([['Home', '/'], ['Services', '/services/'], [s.navLabel]]);
  const go = cta(lnk('#get', 'See what’s included'));
  const h = `<h1>${esc(s.h1)}</h1><p class="lead">${esc(s.lead)}</p>${go}`;
  const probs = `<ul class="x-li no">${s.problem.points.map((x) => `<li>${dot('off')}<span>${esc(x)}</span></li>`).join('')}</ul>`;
  const gets = `<ul class="t-rows">${s.deliverables.items.map((x) => `<li><h3>${esc(x.t)}</h3><p class="sm">${esc(x.d)}</p></li>`).join('')}</ul>`;
  const what = i % 2
    ? sec(`<div class="x-band rv"><h2>${esc(s.problem.heading)}</h2><ul class="t-dkl">${s.problem.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`) + sec(`<div class="x-57"><h2 class="rv">${esc(s.deliverables.heading)}</h2>${gets}</div>`, 'id="get"')
    : sec(`<div class="x-57 x-sp"><div class="t-stick"><h2 class="rv">${esc(s.problem.heading)}</h2><div class="t-m">${probs}</div></div><div class="x-box rv"><p class="x-h">${esc(s.deliverables.heading)}</p><div class="x-p">${gets}</div></div></div>`, 'id="get"');
  const how = sec(hdg('How it works') + `<ol class="steps rv">${s.process.map((x, n) => `<li><span class="n">Step ${n + 1}</span><h3>${esc(x.t)}</h3><p class="sm">${esc(x.d)}</p></li>`).join('')}</ol>`);
  const tools = `<p class="sm t-tools"><b>We work with</b> ${s.tools.map(esc).join(', ')}.</p>`;
  const tech = s.technical ? sec(hdg(esc(s.technical.heading), esc(s.technical.intro)) + table(['What', 'How we do it'], s.technical.items.map((x) => [esc(x.label), esc(x.detail)])).replace('x-tb', 'x-tb t-wide') + tools) : sec(tools);
  const mine = plans.plans.filter((p) => s.planIds.includes(p.id)), st = plans.starters.find((x) => x.id === s.starterId);
  const card = (p, k) => `<div class="x-mc"><p class="x-k">${k}</p><h3>${esc(p.name)}</h3><p class="sm">${esc(p.bestFor ?? p.summary)}</p><p class="sm"><b>${esc(p.includesHeading)}</b></p><ul class="x-li">${p.includes.map((x) => `<li>${ic('check')}<span>${esc(x)}</span></li>`).join('')}</ul>${p.note ? `<p class="xs">${esc(p.note)}</p>` : ''}</div>`;
  const price = mine.length || st
    ? sec(hdg('A simple way to start', 'One project. You get the price in writing after a free 20-minute call.') + `<div class="x-3 rv">${st ? card(st, 'One-time start') : ''}${mine.map((p) => card(p, 'Monthly plan')).join('')}</div>`)
    : sec(`<div class="t-quoted rv"><b>Quoted for your business</b><span class="sm">Scoped and quoted after a free 20-minute call, because it depends on your site and market.</span></div>`);
  const builds = (s.relatedBuilds ?? []).map((b) => cases.find((c) => c.slug === b)).filter(Boolean);
  const work = builds.length ? sec(hdg('Builds that used the same skills', 'Written up from the code or the public site. No invented numbers.') + `<div class="x-3 rv">${builds.map((c) => `<article class="x-mc"><p class="x-k">${esc(c.categoryLabel)}</p><h3>${esc(c.title)}</h3><p class="sm">${esc(c.summary)}</p>${lnk(`/case-studies/${c.slug}/`, 'Read about this build')}</article>`).join('')}</div>`) : '';
  const note = s.industryNote ? sec(`<div class="t-quote rv"><p>${esc(s.industryNote)}</p></div>`) : '';
  const map = sec(hdg('Where this fits', 'Most clients start with one service and add the next when it pays off.') + `<ol class="x-3 rv t-map">${STAGES.map(([t, list], n) => `<li class="x-mc"><p class="x-k">Stage ${n + 1}</p><h3>${t}</h3><ul class="x-li">${list.map((k) => (k === s.slug ? `<li>${dot('ok')}<span aria-current="page"><b>${esc(services[k].navLabel)}</b></span></li>` : `<li>${dot('off')}<a href="/services/${k}/">${esc(services[k].navLabel)}</a></li>`)).join('')}</ul></li>`).join('')}</ol>`);
  const body = i % 2 ? [what, how, tech, note, price, work] : [what, note, how, price, tech, work];
  return [hero(), ...body, faq('Questions about this service', s.faqs), map, next('/services/get-found/', 'Want buyers and AI tools to find you? See Get Found'), book('Show us what you have today', 'We’ll look at how leads reach you and what happens next, and tell you what to fix first.', 'Example: we forget to follow up on quotes')].filter(Boolean).join('\n\n');
}
