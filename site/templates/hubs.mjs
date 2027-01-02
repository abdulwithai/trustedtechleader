// The services and industries index pages, and the small utility pages.
import { esc } from '../lib.mjs';
import { ic, dot, crumb, hdg, sec, lnk, pic, faq, next, book, ARW } from './parts.mjs';

const head = (cr, h, tag, lead, extra = '') => `<section class="hero inner"><div class="wrap">${crumb(cr)}<div class="hero-h" style="margin-bottom:0"><div class="hero-l"><h1>${h}</h1>${tag ? `<p class="tag">${tag}</p>` : ''}</div><div class="hero-t"><p class="lead">${lead}</p>${extra}</div></div></div></section>`;

export const AI = [
  ['/services/ai-agents/', 'AI agents', 'They take a routine job from start to finish, then ask for your OK.', 'agents', 'A manager on the phone at his desk with a laptop open'],
  ['/services/first-ai-project/', 'Your first AI project', 'One job, built and tested beside your team before you decide on more.', 'first', 'A small business owner leaning on a packing box and smiling'],
  ['/services/ai-engineers/', 'AI engineers', 'Engineers who add AI features to the tools and code you already have.', 'engineers', 'Two software engineers working side by side at a laptop'],
  ['/services/ai-systems/', 'Chat and voice assistants', 'They pick up when your team can’t, and pass the tricky calls to a person.', 'voice', 'A service rep with a headset talking to a customer'],
  ['/services/process-automation/', 'Process automation', 'Take the routine steps out of orders, invoices and paperwork.', 'automation', 'Two people packing orders and filling in shipping paperwork'],
  ['/services/system-modernization/', 'System modernization', 'Replace aging software in stages, while the business keeps running.', 'modern', 'A stockroom clerk working at an older desktop computer'],
];
const aiCards = (list) => `<div class="x-3 rv">${list.map(([href, t, d, k, alt]) => `<article class="card"><div class="vis"><img class="ph" src="@img/${k}" alt="${alt}"></div><div class="bd"><h3>${t}</h3><p class="sm">${d}</p>${lnk(href, 'See ' + (/^AI/.test(t) ? t : t[0].toLowerCase() + t.slice(1)))}</div></article>`).join('')}</div>`;

// The Services page lists the same services as STAGES, in the order a buyer meets them.
const FOLLOW_UP = [
  ['Answer every lead', ['ai-systems']],
  ['Follow up and keep track', ['automation', 'crm-setup-and-management']],
];
const VISIBILITY = [
  ['Check who gets named', 'We ask ChatGPT, Gemini, Perplexity and Google AI what your buyers ask, and write down the answers.'],
  ['Fix what they read', 'Clear service pages, and the same facts on your site, your Google profile and the main directories.'],
  ['Check again', 'The same questions, asked again. You see what changed, good or bad.'],
];

export function servicesHub({ services, plans }) {
  const rows = (stages) => stages.map(([t, list]) => `<div class="x-57 t-list rv"><h3 class="t-h">${t}</h3><ul class="t-rows">${list.map((k) => `<li><a href="/services/${k}/"><h4>${esc(services[k].navLabel)}</h4><p class="sm">${esc(services[k].summary)}</p>${ic('arrow', 20, 'arw')}</a></li>`).join('')}</ul></div>`).join('');
  const tier = (p, k) => `<div class="x-mc"><p class="x-k">${p.flag ? esc(p.flag) : k}</p><h3>${esc(p.name)}</h3><p class="sm">${esc(p.bestFor ?? p.summary)}</p><p class="sm"><b>${esc(p.includesHeading)}</b></p><ul class="x-li">${p.includes.map((x) => `<li>${ic('check')}<span>${esc(x)}</span></li>`).join('')}</ul>${p.note ? `<p class="xs">${esc(p.note)}</p>` : ''}</div>`;
  return [
    head([['Home', '/'], ['Services']], 'Get found. Get answered. Get the work done.', 'AI visibility and automation for US small businesses', 'We get you found by AI, then make sure the lead is not lost. After that, AI can take on the routine work. Start with whichever hurts more.', `<div class="cta"><a class="btn btn-p" href="#book">Book a call${ARW}</a>${lnk('#ai', 'Just here for automation?')}</div>`),
    sec(hdg('AI Search Visibility', 'When buyers ask AI who to call, be one of the names it can give. Also called AEO or GEO.') + `<div class="x-3 rv">${VISIBILITY.map(([t, d]) => `<div class="x-mc"><h3>${t}</h3><p class="sm">${d}</p></div>`).join('')}</div><p class="t-tools">${lnk('/services/get-found/', 'See how Get Found works')}</p><p class="xs">No one can guarantee what an AI tool will say, and we don’t.</p>`, 'id="found"'),
    sec(hdg('AI Marketing and Lead Follow-Up', 'Being named only helps if someone answers. We don’t run ads or social media accounts.') + rows(FOLLOW_UP), 'id="follow-up"'),
    sec(hdg('AI Automation', 'AI prepares the work. A person on your team approves it.') + aiCards(AI) + `<a class="x-next rv" style="margin-top:40px" href="/services/ai-security/"><b>Already running AI? Have us check what it can reach</b>${ic('arrow', 28, 'arw')}</a>`, 'id="ai"'),
    sec(`<div class="x-57 x-sp"><div class="x-tx"><h2>A small first project</h2><p class="lead">Your leads in one place, with instant replies and follow-up. You get the price in writing after a free 20-minute call.</p></div><div class="rv">${tier(plans.starters.find((p) => p.id === 'crm-automation'), 'One project')}</div></div>`, 'id="plans"'),
    faq('Before you ask', plans.faqs.filter((x) => /CRM|start|contract|based|pay/.test(x.q))),
    book('Not sure which one you need?', 'Tell us what’s slowing you down. We’ll tell you where we’d start.', 'Example: ChatGPT names our competitors, or we retype every order | What would you like help with?'),
  ].join('\n\n');
}

const INDUSTRY_AI = [
  ['healthcare', 'Healthcare', 'healthcare', 'A patient checking in at a clinic front desk'], ['insurance', 'Insurance', 'insurance', 'An insurance agent with a headset reading a form at a desk'],
  ['logistics', 'Logistics and supply chain', 'logistics', 'A warehouse worker checking stock on a tablet'], ['professional-services', 'Professional services', 'professional', 'Colleagues reviewing documents around a table'],
  ['financial-services', 'Finance', 'finance', 'A bookkeeper working through a stack of statements'], ['manufacturing', 'Manufacturing', 'manufacturing', 'A machinist working beside a computer-controlled mill'], ['real-estate', 'Real estate', 'realestate', 'An agent showing a home to a couple'],
];
export function industriesHub({ industries, groups }) {
  const order = ['home-services', 'health', 'legal', 'b2b-services', 'manufacturing', 'industrial-logistics'];
  return [
    head([['Home', '/'], ['Industries']], 'We start with how your work really runs', 'Forty industries, one question: what repeats?', 'A roofer’s busy week isn’t a clinic’s busy week. Find yours to see which jobs AI can take, and which it shouldn’t.', `<div class="cta"><a class="btn btn-p" href="#book">Book a call${ARW}</a></div>`),
    sec(hdg('AI for your back office', 'The paperwork, calls and follow-ups we see most in each one.') + `<div class="inds rv">${INDUSTRY_AI.map(([s, t, k, alt]) => `<a class="it" href="/industries/${s}/"><img class="ph" src="@img/${k}" alt="${alt}"><span class="lb">${t}${ARW}</span></a>`).join('')}<a class="it alt" href="#book">${ARW}<b>Not on the list?</b><span>If your team repeats a job every week, it’s worth a call.</span></a></div>`),
    sec(hdg('Find your trade', 'Each page shows four jobs AI could take on, and what stays with your people.') + order.map((g) => `<div class="x-57 t-list rv"><h3 class="t-h">${esc(groups[g])}</h3><ul class="t-cols">${industries.filter((x) => x.group === g).map((x) => `<li><a href="/industries/${x.slug}/">${esc(x.navLabel)}</a></li>`).join('')}</ul></div>`).join('')),
    book('Don’t see your industry?', 'Tell us what you do and which job eats the most time.'),
  ].join('\n\n');
}

export const withBook = (html, h, p, ex) => html + '\n\n' + book(h, p, ex);

export const notFound = () => `<section class="hero inner last"><div class="wrap"><div class="t-ed"><p class="x-k">Error 404</p><h1>This page isn’t here.</h1><p class="lead">It may have moved, or the link has a typo. These are the pages people usually want.</p><div class="x-3" style="margin-top:48px"><div class="x-mc"><h3>Hand off busywork</h3><p class="sm">AI agents, assistants and process automation.</p>${lnk('/services/', 'See services')}</div><div class="x-mc"><h3>Find your industry</h3><p class="sm">What repeats in your line of work.</p>${lnk('/industries/', 'See industries')}</div><div class="x-mc"><h3>Talk to a person</h3><p class="sm">Free, and it takes 20 minutes.</p>${lnk('/book/', 'Pick a time')}</div></div></div></div></section>`;

export const unsubscribe = (cfg) => `<section class="hero inner last"><div class="wrap"><div class="t-ed"><h1>Stop our emails</h1><p class="lead">Send us an email from the address you want removed. We’ll take it off our list and won’t add it again.</p><div class="cta" style="margin-top:32px"><a class="btn btn-p" href="mailto:${cfg.email}?subject=Unsubscribe&amp;body=Please%20remove%20this%20address%20from%20your%20list.">Email us to unsubscribe</a></div></div></div></section>`;
