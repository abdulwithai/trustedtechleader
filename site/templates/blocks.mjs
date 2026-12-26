// Shared sections that pages pull in with <!-- block: name argument -->.
import { esc } from '../lib.mjs';
import { hdg, sec, lnk, faq, table } from './parts.mjs';
import { industryPage } from './industry.mjs';
import { latestStrip } from './updates.mjs';

const BUILDS = [
  ['multi-tenant-pharmacy-erp-pos', 'screen-1-till.jpg', 'The till screen of a pharmacy system we built'],
  ['supplier-catalog-sync-platform', 'screen-2-mapping.jpg', 'The field-matching screen of a supplier catalog tool we built'],
  ['local-first-outreach-crm', 'screen-1-dashboard.jpg', 'The dashboard of an outreach CRM we built'],
];

export const blocks = {
  'security-latest': (d) => latestStrip(d.updates),

  industry: (d, slug) => industryPage(slug, d),

  'ai-controls': (d) => {
    const s = d.services['ai-systems'];
    return sec(hdg(esc(s.technical.heading), esc(s.technical.intro)) + table(['Control', 'How it works'], s.technical.items.map((x) => [esc(x.label), esc(x.detail)])).replace('x-tb', 'x-tb t-wide') + `<p class="sm t-tools"><b>We work with</b> ${s.tools.map(esc).join(', ')}.</p>`)
      + faq('More about AI assistants', s.faqs, 6).replace('id="questions"', 'id="more-questions"');
  },

  'aeo-included': () => sec(hdg('What’s included', 'In the trade this is called AEO, short for answer engine optimization.') + table(['The work', 'What we do'], [
    ['Find the questions', 'We collect the real questions your buyers ask, from search suggestions, your sales calls and your emails.'],
    ['Check today’s answers', 'We put them to ChatGPT, Gemini, Perplexity and Google AI, and write down who gets named.'],
    ['Write the answers', 'Pages on your site that answer each question in the first lines, then give the detail.'],
    ['Make the facts match', 'The same name, hours, address and services on your site, your Google profile and the main directories.'],
    ['Label the pages', 'Hidden labels (structured data) that tell search engines and AI tools what each page is about.'],
    ['Get listed elsewhere', 'A plan for honest mentions on directories, associations and local press, so AI tools have more than your word.'],
    ['Check again every month', 'The same questions, asked again. You see what changed, good or bad.'],
  ]).replace('x-tb', 'x-tb t-wide'), 'id="services"'),

  'past-builds': (d) => sec(hdg('Things we have built', 'Working software, written up from the code. No invented numbers, and we say what wasn’t finished.') + `<div class="x-3 rv">${BUILDS.map(([slug, img, alt]) => { const c = d.cases.items.find((x) => x.slug === slug); return `<article class="card t-shot"><div class="vis"><img width="1440" height="900" src="/case-studies/${slug}/${img}" alt="${alt}"></div><div class="bd"><h3>${esc(c.title)}</h3><p class="sm">${esc(c.summary)}</p>${lnk(`/case-studies/${slug}/`, 'Read about this build')}</div></article>`; }).join('')}</div><p class="t-tools">${lnk('/case-studies/', `See all ${d.cases.items.length} past builds`)}</p>`, 'id="work"'),

  'home-questions': () => faq('Quick answers', [
    { q: 'What does Trusted Tech Leader do?', a: 'We build AI agents, chat and voice assistants, and process automation for US businesses. We also help businesses get named in AI answers, and set up the CRM and follow-up behind their leads. A person on your team approves the work before it counts.' },
    { q: 'What does it cost?', a: 'The first call is free and takes 20 minutes. After that you get a written price for one agreed job. Anything ongoing runs month to month, with 30 days’ notice.' },
    { q: 'Do you do marketing?', a: 'Three parts of it: getting your business named in AI answers, CRM setup, and automatic follow-up. We don’t run ads or social media accounts.' },
    { q: 'Who owns the accounts and the software?', a: 'You do. Everything runs in accounts you own, and software fees are paid by you directly.' },
    { q: 'Where are you based?', a: 'We’re based in Lahore, Pakistan, and work remotely with small businesses across the United States. We keep US Eastern mornings and early afternoons open for calls.' },
  ]),

  'about-facts': (d) => sec(`<div class="x-57"><h2 class="rv">The plain facts</h2><div class="t-spec rv"><dl>${[
    ['What we do', 'AI agents, assistants and process automation, plus AI search, CRM setup and lead follow-up for small businesses.'],
    ['Who we work with', 'Small and mid-size businesses across the United States.'],
    ['Who runs it', '<a href="https://www.linkedin.com/in/abdulwithai/" target="_blank" rel="noopener">Abdul Rahman</a>, the founder. The first call is with Abdul.'],
    ['Where we are', 'Lahore, Pakistan. We work remotely and keep US Eastern mornings and early afternoons open for calls.'],
    ['What we’ve built', `<a href="/case-studies/">${d.cases.items.length} projects, most of them finished</a>. Each write-up says where it stands.`],
    ['How you pay', 'A written price for one agreed job. Ongoing work is month to month, with 30 days’ notice. By invoice.'],
    ['Who owns it', 'You do. Everything runs in accounts you own.'],
  ].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></div></div>`),
};
