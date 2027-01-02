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
    ['Label the pages', 'Hidden labels (structured data) that tell search engines what each page is about. Google says its AI answers don’t need them, so we treat them as a helper, not a fix.'],
    ['Get listed elsewhere', 'A plan for honest mentions on directories, associations and local press, so AI tools have more than your word.'],
    ['Check again every month', 'On a monthly plan: the same questions, asked again. You see what changed, good or bad.'],
  ]).replace('x-tb', 'x-tb t-wide'), 'id="services"'),

  // Checked on 2027-01-02 against the pages linked under the table. Check again when one of them changes.
  'ai-platforms': () => sec(hdg('What each tool needs to read you', 'Being readable doesn’t mean being named. But a tool that can’t read your site has to rely on what others say.') + table(['The tool', 'How it finds pages', 'Our part'], [
    ['ChatGPT', 'Its search has its own crawler, OAI-SearchBot. OpenAI says a site that blocks it won’t be shown in ChatGPT’s search answers.', 'We check that your site, your host or a security tool isn’t blocking it.'],
    ['Gemini', 'Google can give it pages from its search index. A setting called Google-Extended lets a site opt out.', 'We check that nobody opted you out by accident.'],
    ['Perplexity', 'Its crawler, PerplexityBot, finds pages to show and link in its results.', 'We check that it can get in, and your main facts are there as text.'],
    ['Google AI', 'AI Overviews and AI Mode use pages that Google has indexed and is allowed to quote.', 'We check that your key pages are indexed and quotable, and that AI features are switched on in Search Console.'],
  ]).replace('x-tb', 'x-tb t-wide') + '<p class="xs x-note">From the public guides by <a href="https://developers.openai.com/api/docs/bots">OpenAI</a>, <a href="https://docs.perplexity.ai/guides/bots">Perplexity</a> and Google (<a href="https://developers.google.com/search/docs/fundamentals/ai-optimization-guide">AI search</a>, <a href="https://developers.google.com/crawling/docs/google-extended">Google-Extended</a>). Checked January 2, 2027.</p>', 'id="platforms"'),

  'past-builds': (d) => sec(hdg('Things we have built', 'Working software, written up from the code. No invented numbers, and we say what wasn’t finished.') + `<div class="x-3 rv">${BUILDS.map(([slug, img, alt]) => { const c = d.cases.items.find((x) => x.slug === slug); return `<article class="card t-shot"><div class="vis"><img width="1440" height="900" src="/case-studies/${slug}/${img}" alt="${alt}"></div><div class="bd"><h3>${esc(c.title)}</h3><p class="sm">${esc(c.summary)}</p>${lnk(`/case-studies/${slug}/`, 'Read about this build')}</div></article>`; }).join('')}</div><p class="t-tools">${lnk('/case-studies/', `See all ${d.cases.items.length} past builds`)}</p>`, 'id="work"'),

  'home-questions': () => faq('Quick answers', [
    { q: 'What does Trusted Tech Leader do?', a: 'Two things for US small businesses. We work on how ChatGPT, Gemini, Perplexity and Google AI describe you, so buyers can find you. And we build the AI that answers calls, follows up on leads and takes on routine work. A person on your team approves the work before it counts.' },
    { q: 'Can you guarantee ChatGPT will name my business?', a: 'No, and nobody can. The AI companies decide what their tools say, and the same question can get different answers on different days. We fix what those tools read about you, ask the same questions again and show you what changed.' },
    { q: 'Do I need both services?', a: 'No. Start with the one that hurts more. If buyers can’t find you, start with visibility. If leads go unanswered or paperwork piles up, start with automation.' },
    { q: 'What does it cost?', a: 'The first call is free and takes 20 minutes. After that you get a written price for one agreed job. Anything ongoing runs month to month, with 30 days’ notice.' },
    { q: 'Do you do marketing?', a: 'Yes. Social media and video, paid ads, SEO, getting your business named in AI answers, your Google profile, websites, CRM setup and automatic follow-up. You can start with one.' },
    { q: 'Who owns the accounts and the software?', a: 'You do. Everything runs in accounts you own, and software fees are paid by you directly.' },
    { q: 'Where are you based?', a: 'We’re based in Lahore, Pakistan, and work remotely with small businesses across the United States. We keep US Eastern mornings and early afternoons open for calls.' },
  ]),

  'social-questions': () => faq('Questions about social media and video', [
    { q: 'Is the video remake really free?', a: 'Yes, one per business. It’s how we show our work. You can post it whether or not you hire us.' },
    { q: 'Who films the videos?', a: 'You don’t need a film crew. Send short phone clips, or we can work with stock footage. We don’t come out to film.' },
    { q: 'Do you post for us?', a: 'Yes, on the monthly plan. We schedule and post to Instagram, Facebook and TikTok, and you approve everything before it goes out.' },
    { q: 'What does it cost?', a: 'The remake and the first call are free. After that you get a written price. Monthly work has no long-term contract, only 30 days’ notice.' },
    { q: 'Will this bring us more sales?', a: 'We can’t promise views, leads or sales. We make videos with a clear next step, and we can set up AI so the people who do get in touch hear back.' },
    { q: 'Do you run paid ads?', a: 'Yes, on Meta and Google, as a separate service. You pay the ad spend straight to the platform.' },
  ]),

  'about-facts': (d) => sec(`<div class="x-57"><h2 class="rv">The plain facts</h2><div class="t-spec rv"><dl>${[
    ['What we do', 'AI agents, assistants and process automation, plus <a href="/marketing/">marketing</a> for small businesses: social media, ads, search, websites, CRM setup and lead follow-up.'],
    ['Who we work with', 'Small and mid-size businesses across the United States.'],
    ['Who runs it', '<a href="https://www.linkedin.com/in/abdulwithai/" target="_blank" rel="noopener">Abdul Rahman</a>, the founder. The first call is with Abdul.'],
    ['Where we are', 'Lahore, Pakistan. We work remotely and keep US Eastern mornings and early afternoons open for calls.'],
    ['What we’ve built', `<a href="/case-studies/">${d.cases.items.length} projects, most of them finished</a>. Each write-up says where it stands.`],
    ['How you pay', 'A written price for one agreed job. Ongoing work is month to month, with 30 days’ notice. By invoice.'],
    ['Who owns it', 'You do. Everything runs in accounts you own.'],
  ].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></div></div>`),
};
