// The services and industries index pages, and the small utility pages.
import { esc } from '../lib.mjs';
import { scene } from './scenes.mjs';
import { ic, dot, crumb, hdg, sec, lnk, pic, faq, next, book, ARW } from './parts.mjs';

const head = (cr, h, tag, lead, extra = '') => `<section class="hero inner"><div class="wrap">${crumb(cr)}<div class="hero-h" style="margin-bottom:0"><div class="hero-l"><h1>${h}</h1>${tag ? `<p class="tag">${tag}</p>` : ''}</div><div class="hero-t"><p class="lead">${lead}</p>${extra}</div></div></div></section>`;

export const AI = [
  ['/services/ai-agents/', 'AI agents', 'They take a routine job from start to finish, then ask for your OK.', 'agents', 'A manager on the phone at his desk with a laptop open', 'agents'],
  ['/services/first-ai-project/', 'Your first AI project', 'One job, built and tested beside your team before you decide on more.', 'first', 'A small business owner leaning on a packing box and smiling', 'first'],
  ['/services/ai-engineers/', 'AI engineers', 'Engineers who add AI features to the tools and code you already have.', 'engineers', 'Two software engineers working side by side at a laptop', 'team'],
  ['/services/ai-systems/', 'Chat and voice assistants', 'They pick up when your team can’t, and pass the tricky calls to a person.', 'voice', 'A service rep with a headset talking to a customer', 'voice'],
  ['/services/process-automation/', 'Process automation', 'Take the routine steps out of orders, invoices and paperwork.', 'automation', 'Two people packing orders and filling in shipping paperwork', 'process'],
  ['/services/system-modernization/', 'System modernization', 'Replace aging software in stages, while the business keeps running.', 'modern', 'A stockroom clerk working at an older desktop computer', 'modern'],
];
const aiCards = (list) => `<div class="x-3 rv">${list.map(([href, t, d, , , k]) => `<article class="card">${scene(k)}<div class="bd"><h3>${t}</h3><p class="sm">${d}</p>${lnk(href, 'See ' + (/^AI/.test(t) ? t : t[0].toLowerCase() + t.slice(1)))}</div></article>`).join('')}</div>`;

const VISIBILITY = [
  ['Check who gets named', 'We ask ChatGPT, Gemini, Perplexity and Google AI what your buyers ask, and write down the answers.'],
  ['Fix what they read', 'Clear service pages, and the same facts on your site, your Google profile and the main directories.'],
  ['Check again', 'The same questions, asked again. You see what changed, good or bad.'],
];

export function servicesHub({ plans }) {
  const tier = (p, k) => `<div class="x-mc"><p class="x-k">${p.flag ? esc(p.flag) : k}</p><h3>${esc(p.name)}</h3><p class="sm">${esc(p.bestFor ?? p.summary)}</p><p class="sm"><b>${esc(p.includesHeading)}</b></p><ul class="x-li">${p.includes.map((x) => `<li>${ic('check')}<span>${esc(x)}</span></li>`).join('')}</ul>${p.note ? `<p class="xs">${esc(p.note)}</p>` : ''}</div>`;
  return [
    head([['Home', '/'], ['Services']], 'Get found. Get answered. Get the work done.', 'AI visibility and automation for US small businesses', 'We get you found by AI, then make sure the lead is not lost. After that, AI can take on the routine work. Start with whichever hurts more.', `<div class="cta"><a class="btn btn-p" href="#book">Book a call${ARW}</a>${lnk('#ai', 'Just here for automation?')}</div>`),
    sec(hdg('AI Search Visibility', 'When buyers ask AI who to call, be one of the names it can give. Also called AEO or GEO.') + `<div class="x-3 rv">${VISIBILITY.map(([t, d]) => `<div class="x-mc"><h3>${t}</h3><p class="sm">${d}</p></div>`).join('')}</div><p class="t-tools">${lnk('/services/get-found/', 'See how Get Found works')}</p><p class="xs">No one can guarantee what an AI tool will say, and we don’t.</p>`, 'id="found"'),
    sec(hdg('Marketing and Lead Follow-Up', 'Being named only helps if someone answers. <a href="/marketing/">See all marketing services</a>.') + `<div class="x-3 rv">${MARKETING.flatMap((g) => g[3]).map((x) => mcard(...x)).join('')}</div>`, 'id="follow-up"'),
    sec(hdg('AI Automation', 'AI prepares the work. A person on your team approves it.') + aiCards(AI) + `<a class="x-next rv" style="margin-top:40px" href="/services/ai-security/"><b>Already running AI? Have us check what it can reach</b>${ic('arrow', 28, 'arw')}</a>`, 'id="ai"'),
    sec(`<div class="x-57 x-sp"><div class="x-tx"><h2>A small first project</h2><p class="lead">Your leads in one place, with instant replies and follow-up. You get the price in writing after a free 20-minute call.</p></div><div class="rv">${tier(plans.starters.find((p) => p.id === 'crm-automation'), 'One project')}</div></div>`, 'id="plans"'),
    faq('Before you ask', plans.faqs.filter((x) => /CRM|start|contract|based|pay/.test(x.q))),
    book('Not sure which one you need?', 'Tell us what’s slowing you down. We’ll tell you where we’d start.', 'Example: ChatGPT names our competitors, or we retype every order | What would you like help with?'),
  ].join('\n\n');
}

// The Marketing page: every marketing service, in the order a buyer meets them.
const mcard = (vis, t, d, href, label) => `<article class="card">${scene(vis)}<div class="bd"><h3>${t}</h3><p class="sm">${d}</p>${lnk(href, label)}</div></article>`;
const MARKETING = [
  ['noticed', 'Get noticed', 'Show up where your customers already scroll.', [
    ['social', 'Social media management', 'New posts and short videos every month, made and posted for you. You approve them first.', '/services/social-media/', 'See social media'],
    ['remake', 'Free video remake', 'We re-edit one video you’ve already posted, so you see our work before you pay for any.', '/services/social-media/#remake', 'See how it works'],
    ['ads', 'Paid ads', 'Meta and Google Search campaigns, set up and tuned every month. You pay the ad spend directly.', '/services/paid-ads/', 'See paid ads'],
  ]],
  ['found', 'Get found', 'Be there when someone is ready to buy.', [
    ['found', 'Get Found in AI answers', 'For what AI tools say. We fix what ChatGPT, Gemini, Perplexity and Google AI read about you.', '/services/get-found/', 'See Get Found'],
    ['seo', 'SEO', 'For Google’s list of links. Technical fixes, service pages and local content.', '/services/seo/', 'See SEO'],
    ['maps', 'Google Business Profile', 'The right facts, photos and review replies on Google Maps.', '/services/google-business-profile/', 'See Google Business Profile'],
  ]],
  ['leads', 'Win the lead', 'Attention only pays when someone follows up.', [
    ['web', 'Website design', 'A fast site that makes it easy to call, book or ask for a quote.', '/services/web-design-and-build/', 'See website design'],
    ['crm', 'CRM setup', 'Every lead in one place, so you can see who needs a call today.', '/services/crm-setup-and-management/', 'See CRM setup'],
    ['auto', 'Marketing automation', 'Instant replies, reminders and review requests that go out on time.', '/services/automation/', 'See marketing automation'],
  ]],
];
export const marketingHub = () => [
  head([['Home', '/'], ['Marketing']], 'Marketing that leads to sales', 'For US small businesses', 'Get noticed, get found and follow up on every lead. Start with one service and add more when it helps.', `<div class="cta"><a class="btn btn-p" href="#book">Book a call${ARW}</a>${lnk('/services/social-media/#remake', 'Get a free video remake')}</div>`),
  ...MARKETING.map(([id, h, p, list]) => sec(hdg(h, p) + `<div class="x-3 rv">${list.map((x) => mcard(...x)).join('')}</div>`, `id="${id}"`)),
  sec(hdg('From a view to a sale', 'Marketing brings the lead in. AI helps you follow up.') + `<ol class="m-flow rv"><li><b>They see you</b><span>A video, a post or an ad</span></li><li><b>They get in touch</b><span>By phone or on your website</span></li><li><b>AI follows up</b><span>An answer, then a reminder</span></li><li><b>You make the sale</b><span>Your team closes it</span></li></ol><p class="t-tools">${lnk('/services/ai-systems/', 'See how AI answers leads')}</p><p class="xs">We don’t promise views, rankings, leads or sales.</p>`, 'id="path"'),
  faq('Before you ask', [
    { q: 'Do I need all of it?', a: 'No. You can start with one. If nobody knows you, start with social media or ads. If people look but can’t find you, start with Get Found, SEO or your Google profile. If leads go quiet, start with follow-up.' },
    { q: 'What does it cost?', a: 'The first call is free and takes 20 minutes. After that you get a written price. Monthly work has no long-term contract, only 30 days’ notice.' },
    { q: 'Who owns the accounts?', a: 'You do. Your ad accounts, social profiles, website and CRM stay in your name. You pay ad spend and software fees directly.' },
    { q: 'Do you guarantee results?', a: 'No. Results depend on your market, your offer and your budget. We show you what we did and what changed.' },
  ]),
  book('Not sure where to start?', 'Tell us what you sell and how customers find you today. We’ll tell you what we’d do first.', 'Example: we get views but no calls | What would you like help with?'),
].join('\n\n');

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
