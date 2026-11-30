import { FAQS } from '@/components/services/data';

export type ServiceTechnical = {
  heading: string;
  intro: string;
  items: { label: string; detail: string }[]; // 5-7
};

export type ServicePage = {
  slug: string;
  footerLabel: string;
  navLabel: string;
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  h1: string;
  lead: string;
  summary: string; // one line, used in the "one partner" grid
  problem: { heading: string; points: string[] };
  deliverables: { heading: string; items: { t: string; d: string }[] };
  process: { t: string; d: string }[]; // 4 steps
  tools: string[];
  technical?: ServiceTechnical;
  industryNote?: string;
  planIds: string[]; // ids from TIERS that include this service. Empty = scoped, quoted after a call.
  starterId?: string; // id from STARTERS
  sample?: { href: string; label: string };
  faqs: { q: string; a: string }[];
};

/** Pick a shared FAQ by its question so the answer text stays in sync with data.ts. */
function faq(q: string): { q: string; a: string } {
  const item = FAQS.find((f) => f.q === q);
  if (!item) throw new Error(`FAQ not found in services/data.ts: ${q}`);
  return { q: item.q, a: item.a };
}

export const SERVICE_PAGES: ServicePage[] = [
  {
    slug: 'web-design-and-build',
    footerLabel: 'Web design and build',
    navLabel: 'Web design and build',
    metaTitle: 'Website Design and Build for Small Businesses',
    metaDescription:
      'Fast, accessible websites built in Next.js, WordPress or Webflow to turn visitors into calls and bookings. Quoted after a short call. US small businesses.',
    eyebrow: 'Web design and build',
    h1: 'A website that loads fast and makes it easy to call you.',
    lead: 'I design and build your site around the calls, forms and bookings you want. It works well on a phone, and it is set up so you can see what it brings in.',
    summary: 'A fast, accessible site built to turn visits into calls and bookings.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'Your site is slow on a phone, and people leave before it loads.',
        'You cannot tell which pages bring in calls or forms.',
        'The site was built years ago and still shows old services.',
        'Every change needs a developer you cannot easily reach.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'Design and layout', d: 'Pages designed around your main action, whether that is a call, a form or a booking. Phones come first.' },
        { t: 'Build', d: 'Built in Next.js, WordPress or Webflow, depending on who edits the site and what it has to do.' },
        { t: 'Search basics', d: 'Page titles, clear page structure, redirects from old URLs and a sitemap, so search engines can read the site.' },
        { t: 'Tracking', d: 'Analytics and conversion tracking for calls and form submissions, so you know which pages work.' },
      ],
    },
    process: [
      { t: 'Discovery call', d: 'We talk about your customers, the services you sell and the action you want visitors to take.' },
      { t: 'Sitemap and design', d: 'I map the pages and send design drafts for you to review before anything is built.' },
      { t: 'Build and test', d: 'I build the site, then test it on phones, tablets and desktops, and check accessibility and speed.' },
      { t: 'Launch and handover', d: 'I launch with redirects in place, show you how to make edits, and check the numbers after launch.' },
    ],
    tools: ['Next.js', 'WordPress', 'Webflow', 'Google Analytics 4', 'Google Search Console'],
    technical: {
      heading: 'What I build to, and how I check it',
      intro: 'These are the standards I build to and test against. They are not promises about rankings or sales.',
      items: [
        { label: 'Accessibility', detail: 'Built to WCAG 2.2 AA: text contrast, keyboard navigation, visible focus, alt text and labelled form fields.' },
        { label: 'Core Web Vitals', detail: 'Targets of LCP under 2.5 seconds, INP under 200 milliseconds and CLS under 0.1, checked before launch.' },
        { label: 'Stack', detail: 'Next.js for fast static pages, or WordPress and Webflow when your team needs a visual editor. I explain the trade-off in writing before we choose.' },
        { label: 'Analytics', detail: 'Google Analytics 4 with events for calls, form submits and booking clicks, so each page shows its leads.' },
        { label: 'Conversion tracking', detail: 'Call and form tracking connected to Google Ads and Meta when you run ads, so ad reports count real leads.' },
        { label: 'Hosting and ownership', detail: 'SSL, backups and redirects from the old URLs. The domain, hosting and analytics accounts stay in your name.' },
      ],
    },
    industryNote:
      'Trade and professional sites need the phone number and booking path visible on every screen, plus service-area pages with real local detail instead of copies of one page.',
    planIds: [],
    faqs: [
      {
        q: 'How long does a website take?',
        a: 'It depends on the number of pages and how much content you already have. The fixed quote includes a timeline, and nothing starts until you approve it.',
      },
      {
        q: 'Can you build on WordPress or Webflow?',
        a: 'Yes. I build in Next.js, WordPress or Webflow. I choose based on who will edit the site and what it needs to do, and I tell you why.',
      },
      {
        q: 'Do I own the site?',
        a: 'Yes. The domain, hosting and analytics accounts stay in your name, and you get the editor login or source files.',
      },
      {
        q: 'Will my Google rankings survive a redesign?',
        a: 'They can, if every old URL is redirected to its new page and the content and titles are kept or improved. I check this before launch, but I cannot promise rankings.',
      },
    ],
  },
  {
    slug: 'seo',
    footerLabel: 'SEO',
    navLabel: 'SEO',
    metaTitle: 'SEO for Small Businesses: Technical and Content Work',
    metaDescription:
      'Technical SEO, service pages and local content so your business shows up in Google for the searches buyers make. Monthly work, quoted after a short call.',
    eyebrow: 'SEO',
    h1: 'Show up in Google for the searches your buyers actually make.',
    lead: 'I fix the technical problems that hold a site back, write pages for the searches that bring in real customers, and report what moved in plain English.',
    summary: 'Technical fixes, service pages and local content that get found in Google.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'Competitors with weaker work show up above you.',
        'Your site is missing pages for the services people search for.',
        'Search Console shows errors, and nobody has looked at them.',
        'You paid for SEO before and cannot see what it did.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'Technical audit', d: 'Crawling, indexing, speed and mobile checks, with a ranked list of fixes.' },
        { t: 'Keyword and page plan', d: 'The searches that match your services and area, each mapped to the page that should answer it.' },
        { t: 'Content and on-page work', d: 'New or improved service and location pages, titles and internal links.' },
        { t: 'Monthly report', d: 'Rankings, clicks and calls in plain English, with what I changed and why.' },
      ],
    },
    process: [
      { t: 'Audit', d: 'I check how Google reads your site and which pages it can find.' },
      { t: 'Plan', d: 'We agree on the services and areas to focus on first.' },
      { t: 'Fix and write', d: 'I fix the technical issues, then write or improve the pages we agreed on.' },
      { t: 'Measure and adjust', d: 'Each month I report what moved and adjust the plan based on it.' },
    ],
    tools: ['Google Search Console', 'Bing Webmaster Tools', 'Google Analytics 4', 'Screaming Frog'],
    technical: {
      heading: 'The technical checks I run',
      intro: 'Specific, checkable items. I show you each one in the audit, with the URL and the fix.',
      items: [
        { label: 'Crawlability', detail: 'A robots.txt that does not block key pages, clean 200 and 301 status codes, no soft 404s and no orphan pages.' },
        { label: 'XML sitemaps', detail: 'A sitemap that lists only indexable, canonical URLs, submitted in Google Search Console and Bing Webmaster Tools.' },
        { label: 'Canonicalization', detail: 'One preferred URL per page. The www, trailing slash and http to https redirects are set once and tested.' },
        { label: 'Internal linking', detail: 'Service pages link to related services and areas with descriptive anchor text, so the pages that bring in work get the links.' },
        { label: 'Structured data', detail: 'schema.org markup that matches what is visible on the page: Organization, LocalBusiness where there is a real location, Service and BreadcrumbList.' },
        { label: 'Core Web Vitals', detail: 'LCP under 2.5 seconds, INP under 200 milliseconds and CLS under 0.1, checked in Search Console field data.' },
      ],
    },
    planIds: [],
    faqs: [
      {
        q: 'How long until SEO shows results?',
        a: 'Search changes usually take months, not weeks, and I cannot promise a date. Each month I report on the pages and searches I am working on, so you can see progress.',
      },
      {
        q: 'Do you guarantee first page rankings?',
        a: 'No. Nobody can honestly guarantee a Google ranking. I focus on the work I control: technical health, pages that answer real searches and links from trusted sites.',
      },
      {
        q: 'Do you need access to my accounts?',
        a: 'Yes, access to Google Search Console and Google Analytics, so I can see what is indexed, what people search and which pages bring in calls or forms. You keep ownership of both.',
      },
      {
        q: 'Can you work with the site I already have?',
        a: 'Yes. I start with an audit of what is there, then tell you what to fix first and what can wait.',
      },
    ],
  },
  {
    slug: 'geo',
    footerLabel: 'GEO',
    navLabel: 'GEO (AI assistants)',
    metaTitle: 'GEO: Accurate Facts in AI Assistants',
    metaDescription:
      'Help ChatGPT, Claude, Gemini and Perplexity describe your business accurately, with consistent facts, schema and third-party mentions. Checked monthly.',
    eyebrow: 'GEO (AI assistants)',
    h1: 'Make AI assistants describe your business accurately.',
    lead: 'When someone asks an AI assistant about a service like yours, the answer depends on what it can verify. I make your business facts consistent and easy to check across the web, then review what ChatGPT, Claude, Gemini and Perplexity say each month.',
    summary: 'Accurate, checkable business facts for ChatGPT, Claude, Gemini and Perplexity.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'An AI assistant describes your business with old, partial or wrong details.',
        'Your name, address and services are listed differently across the web.',
        'Your site has no clear page that says what you do and where.',
        'Nobody can tell you whether AI tools mention you at all.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'Business data clean-up', d: 'One consistent set of business facts across your site, Google Business Profile and key directories.' },
        { t: 'Answer-ready pages', d: 'Key pages that say what you do, where and for whom in the first lines, with facts an assistant can quote.' },
        { t: 'Third-party mentions', d: 'A plan to earn listings and mentions on trusted directories, associations and local press.' },
        { t: 'Monthly answer check', d: 'The same buyer questions asked across the main assistants each month, with what they said logged.' },
      ],
    },
    process: [
      { t: 'Baseline', d: 'I ask the questions your customers use and record what the assistants say today.' },
      { t: 'Foundations', d: 'I fix business data, structured data and the key pages first.' },
      { t: 'Sources', d: 'We build the listings and mentions that give assistants sources to cite.' },
      { t: 'Check and repeat', d: 'Each month I re-run the questions and report what changed. I do not promise a result.' },
    ],
    tools: ['ChatGPT', 'Perplexity', 'Gemini', 'Google AI Overviews', 'Bing Webmaster Tools'],
    technical: {
      heading: 'How AI assistants find and cite businesses',
      intro: 'What I do, and where the evidence is thin. AI assistants change often and do not publish how they pick sources.',
      items: [
        { label: 'llms.txt', detail: 'A plain-text file at /llms.txt that points AI tools to your key pages. This is a proposed convention, not a web standard, so no assistant is guaranteed to read it. It costs little to add.' },
        { label: 'Entity consistency', detail: 'The same legal name, address, phone, services and founder name across your site, Google Business Profile, LinkedIn and directories.' },
        { label: 'Third-party citations', detail: 'Assistants lean on sources they can check. Listings on independent directories, association sites, review platforms and local press give them sources other than your own pages.' },
        { label: 'Bing indexing', detail: 'Several AI assistants draw on web search results, and some use Bing-indexed content. I submit the site to Bing Webmaster Tools. I cannot confirm which index any one assistant uses.' },
        { label: 'Structured data', detail: 'Organization, Person for the founder, Service and FAQPage markup that matches the visible page, so roles and offers are machine-readable.' },
        { label: 'Answer-ready pages', detail: 'The answer in the first paragraph of each key page, with specifics such as service areas, process steps and what is included.' },
      ],
    },
    planIds: [],
    faqs: [
      {
        q: 'Can you guarantee ChatGPT or Perplexity will recommend my business?',
        a: 'No. AI assistants change often and do not publish how they choose sources. I make your business easy to verify and cite, measure the answers over time and report what I see.',
      },
      {
        q: 'Is GEO different from SEO?',
        a: 'It builds on SEO. Search engines rank pages, while AI assistants pick sources to quote in a written answer, so clear facts, consistent business details and third-party mentions carry extra weight.',
      },
      {
        q: 'What is llms.txt, and is it required?',
        a: 'It is a proposed plain-text file that lists your key pages for AI tools. It is not an official standard and it is not required. I add it because it costs little, but it is not the strategy.',
      },
      {
        q: 'How do you measure GEO?',
        a: 'Each month I ask the same set of buyer questions across the main assistants and log whether your business is named, cited or linked. You see the log as it stands.',
      },
    ],
  },
  {
    slug: 'aeo',
    footerLabel: 'AEO',
    navLabel: 'AEO (answers and snippets)',
    metaTitle: 'AEO: Snippet-Ready Answers for Google',
    metaDescription:
      'Write answer-first pages for the questions people type into Google, with FAQ structure aimed at featured snippets, People Also Ask and voice answers.',
    eyebrow: 'AEO (answers and snippets)',
    h1: 'Lead every question-led page with the answer.',
    lead: 'I find the questions your customers type into Google, write a direct answer under each one and structure the page so Google can lift it into a snippet, a People Also Ask box or a voice reply.',
    summary: 'Direct answers to the searches buyers type, for snippets and People Also Ask.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'Customers ask the same questions on every call, and your site does not answer them.',
        'Your pages describe services but skip the plain answers people look for.',
        'Competitors with clear FAQ sections win the featured snippet.',
        'Voice assistants read out someone else’s answer.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'Question research', d: 'A list of real questions from search suggestions, People Also Ask, your sales calls and customer emails.' },
        { t: 'Answer writing', d: 'A direct answer under each question heading, then the detail a buyer needs.' },
        { t: 'Page structure', d: 'FAQ sections, numbered steps and comparison tables with clean headings and matching schema.' },
        { t: 'Snippet tracking', d: 'A monthly check of which queries show a snippet, and an update where a competitor takes it.' },
      ],
    },
    process: [
      { t: 'Question list', d: 'We agree on the questions that matter most to buying decisions.' },
      { t: 'Map', d: 'Each question gets one page or section, so answers do not repeat across the site.' },
      { t: 'Write and mark up', d: 'I write answer-first copy and add structured data that matches what is on the page.' },
      { t: 'Track and update', d: 'Each month I check which answers are picked up and refresh the ones that are not.' },
    ],
    tools: ['Google Search Console', 'Google Trends', 'People Also Ask', 'FAQPage markup', 'Google Analytics 4'],
    technical: {
      heading: 'How I structure an answer',
      intro: 'The format I use on each page, and what each markup type can and cannot do.',
      items: [
        { label: 'Question research', detail: 'Questions taken from search suggestions, People Also Ask, sales calls and emails, grouped so each page targets one intent.' },
        { label: 'Answer first', detail: 'A direct answer in the first 40 to 60 words under each question heading, followed by the detail.' },
        { label: 'FAQPage markup', detail: 'Markup that matches the visible questions. Google limited FAQ rich results in 2023 to well-known government and health sites. The markup helps machines read the page. It does not guarantee a display.' },
        { label: 'Numbered steps', detail: 'Process pages use numbered headings and ordered lists. Google no longer shows HowTo rich results, so the structure is for readers and machines.' },
        { label: 'Speakable', detail: 'Speakable markup only where a search product supports it. Support is limited, so I never rely on it.' },
        { label: 'Snippet tracking', detail: 'Search Console queries checked monthly for snippet wins and losses, with the answer rewritten when one is lost.' },
      ],
    },
    planIds: [],
    faqs: [
      {
        q: 'What is answer engine optimization?',
        a: 'Writing and structuring pages so a search engine or voice assistant can lift a direct answer from them. That means answering real questions in the first lines, with clear headings and accurate structured data.',
      },
      {
        q: 'Does FAQ markup still help?',
        a: 'It helps machines read your questions and answers. Google limited FAQ rich results in 2023, so I do not promise a special display in search results.',
      },
      {
        q: 'Will you get us featured snippets?',
        a: 'I cannot promise that. I target the questions that already show snippets, write the best answer I can and track whether it is picked up.',
      },
      {
        q: 'How do you choose which questions to answer?',
        a: 'From what buyers actually ask: search suggestions, People Also Ask, your sales calls and customer emails. Each question gets one page or section, not a copy of the same answer.',
      },
    ],
  },
  {
    slug: 'google-business-profile',
    footerLabel: 'Google Business Profile',
    navLabel: 'Google Business Profile',
    metaTitle: 'Google Business Profile Setup and Management',
    metaDescription:
      'Set up, verify and keep your Google Business Profile accurate, with categories, photos, posts and review replies that help you show up on Google Maps.',
    eyebrow: 'Google Business Profile',
    h1: 'Be easy to find and easy to trust on Google Maps.',
    lead: 'I set up your Google Business Profile correctly, keep it accurate and active, and draft review replies for you to approve. The profile stays under your real business name.',
    summary: 'A correct, active profile so you show up on Google Maps and in local results.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'Your profile has the wrong category, hours or phone number.',
        'Photos are old, or there are none.',
        'Reviews sit unanswered for months.',
        'You are not sure who manages the profile, or whether you own it.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'Setup and verification', d: 'Profile created or claimed under your real business name, with verification done with you.' },
        { t: 'Categories and services', d: 'The right primary category, secondary categories that are true, and each service listed.' },
        { t: 'Photos and posts', d: 'A photo plan and regular posts that describe what you actually do.' },
        { t: 'Review replies', d: 'A reply to each review, drafted for your approval. Replies are never written to look like reviews.' },
      ],
    },
    process: [
      { t: 'Access check', d: 'I check whether a profile exists, who owns it and what is wrong with it.' },
      { t: 'Fix', d: 'I correct the name, category, hours, service areas and contact details.' },
      { t: 'Build content', d: 'We set up a photo and post plan you can keep up with.' },
      { t: 'Maintain', d: 'Each month I check the profile, draft review replies for you to approve and report what changed.' },
    ],
    tools: ['Google Business Profile', 'Google Maps', 'Google Search Console', 'Local directories'],
    technical: {
      heading: 'What a healthy profile looks like',
      intro: 'The fields I check first, and the mistakes that cause the most trouble.',
      items: [
        { label: 'Primary category', detail: 'One primary category that matches your main service, plus secondary categories only where they are true for the business.' },
        { label: 'Services', detail: 'Each service listed with a short, plain description, and products where you sell them.' },
        { label: 'Photos', detail: 'Real photos of the team, the work and the location, added on a schedule. Stock images and fake locations are a common cause of problems.' },
        { label: 'Posts', detail: 'Updates and offers posted regularly, each one true to the business and linked to a page on your site.' },
        { label: 'Review replies', detail: 'A reply to every review, in your voice, approved by you. Google policy rules out incentives for reviews, so I never ask for them.' },
        { label: 'NAP consistency', detail: 'Name, address and phone number exactly the same on your site, your profile and the directories.' },
        { label: 'Suspension risk', detail: 'Keyword stuffing in the business name, such as adding a city or a service to it, is a common cause of suspension. The name stays your real trading name.' },
      ],
    },
    industryNote:
      'Service-area businesses such as plumbers and roofers usually hide their street address and set the areas they serve. That is the right setup for them.',
    planIds: [],
    faqs: [
      {
        q: 'Can you set up a profile I do not have yet?',
        a: 'Yes. I create it under your business name. Google needs to confirm the owner, so verification is done with you or by someone you authorize.',
      },
      {
        q: 'Will I get more calls from Google Maps?',
        a: 'I cannot promise a number. A complete, accurate profile with fresh photos and reviews gives Google more to work with, and I report what changes.',
      },
      {
        q: 'Can you respond to our reviews?',
        a: 'I draft replies in your voice for you to approve, and they are posted after you say yes. I never write fake reviews and never offer incentives for them.',
      },
      {
        q: 'What could get my profile suspended?',
        a: 'Keyword stuffing in the business name, fake addresses, duplicate listings and incentivized reviews are common causes. I keep the profile to your real trading name and address.',
      },
    ],
  },
  {
    slug: 'paid-ads',
    footerLabel: 'Paid ads',
    navLabel: 'Paid ads (Meta and Google)',
    metaTitle: 'Meta and Google Ads Management for Small Businesses',
    metaDescription:
      'Facebook, Instagram and Google Search ad campaigns set up and tuned every month, with a plain-English report. You pay ad spend directly. Clear monthly management.',
    eyebrow: 'Paid ads',
    h1: 'Meta and Google ads, run by someone who reports in plain English.',
    lead: 'I set up and manage your Facebook, Instagram and Google Search campaigns, tune them every month and tell you what is working in words you can use.',
    summary: 'Meta and Google Search campaigns, set up and tuned every month.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'You boosted a few posts and could not tell if it did anything.',
        'Your ad account was set up years ago and nobody has touched it since.',
        'You get reports full of numbers but no clear answer.',
        'Leads from ads come in, then nobody follows up fast enough.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'Research', d: 'Audience and keyword research before any money is spent.' },
        { t: 'Campaign setup', d: 'Meta (Facebook and Instagram) and Google Search campaigns built around one clear offer.' },
        { t: 'Ad copy and creative', d: 'Ad copy and creative made for each platform, with variations to test.' },
        { t: 'Monthly tuning and report', d: 'Budgets, audiences and ads adjusted every month, with a plain-English report on what changed and why.' },
      ],
    },
    process: [
      { t: 'Account check', d: 'I look at your current ad accounts and the page your ads send people to.' },
      { t: 'Plan', d: 'We agree on the offer, the audience and the monthly budget you pay to the platform.' },
      { t: 'Launch', d: 'You approve the ads before anything goes live.' },
      { t: 'Tune and report', d: 'I adjust the campaigns each month and send a plain-English report.' },
    ],
    tools: ['Meta Ads', 'Google Search Ads'],
    planIds: ['growth', 'full-stack'],
    starterId: 'ads-launch',
    faqs: [
      faq('Which ad platforms?'),
      {
        q: 'Is ad spend included in the price?',
        a: 'No. Ad spend is paid by you directly to Meta or Google. My fee covers setup, management and reporting.',
      },
      {
        q: 'Do you guarantee leads?',
        a: 'No. Results depend on your market, budget and offer. I will tell you honestly what I see and what I would change.',
      },
    ],
  },
  {
    slug: 'social-media-content',
    footerLabel: 'Social media content',
    navLabel: 'Social media content',
    metaTitle: 'Social Media Content Management for Small Businesses',
    metaDescription:
      'Posts, carousels and short videos made, scheduled and posted to Instagram, Facebook and TikTok. You approve each month. Quoted after a free call, for US businesses.',
    eyebrow: 'Social media content',
    h1: 'Social content that shows up every week, without you doing it.',
    lead: 'I plan, make and post your posts, carousels and short videos. You approve the calendar once a month and get back to running the business.',
    summary: 'Posts, carousels and short videos made, scheduled and posted for you.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'You know you should post more, but there is never time.',
        'Your last post was weeks ago, and it shows.',
        'You have phone clips sitting in your camera roll that never get used.',
        'Hiring a full-time social person is more than you need right now.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'Posts and carousels', d: 'Designed posts and carousels with captions written for your customers, in your voice.' },
        { t: 'Short videos', d: 'Reels, TikToks and Shorts edited from your phone clips, or made with stock footage, AI tools and voiceover. No film crew needed.' },
        { t: 'A monthly content calendar', d: 'One calendar, one approval. Nothing goes live until you say yes.' },
        { t: 'Scheduling and posting', d: 'Scheduled and posted to Instagram, Facebook and TikTok, plus a monthly report.' },
      ],
    },
    process: [
      { t: 'Kickoff call', d: 'We talk about your customers, offers and what you want to be known for.' },
      { t: 'Calendar', d: 'I send a month of content ideas and scripts, plus a simple shot list if you want to film on your phone.' },
      { t: 'You approve', d: 'You review the calendar and ask for changes. Nothing goes out without your OK.' },
      { t: 'I make and post', d: 'I create, schedule and post the content, then report on what worked.' },
    ],
    tools: ['Instagram', 'Facebook', 'TikTok', 'Stock footage and AI tools'],
    planIds: ['social', 'growth', 'full-stack'],
    starterId: 'content-starter',
    sample: { href: '/work/sample-30-day-content-plan/', label: '30-day social content plan' },
    faqs: [
      faq('Who films the videos?'),
      faq('Do you post for us?'),
      {
        q: 'How many posts do I get?',
        a: 'The Social plan includes 12 posts or carousels and 8 short videos a month. Full-Stack includes 16 posts or carousels and 12 short videos.',
      },
    ],
  },
  {
    slug: 'ai-systems',
    footerLabel: 'AI systems',
    navLabel: 'AI systems',
    metaTitle: 'AI Chat, Voice Receptionists and Workflows for Business',
    metaDescription:
      'AI chat and voice receptionists, lead qualification and internal AI workflows, built with guardrails, human handoff and logs. Scoped after a short call.',
    eyebrow: 'AI systems',
    h1: 'AI that answers, qualifies and follows up, with a person in the loop.',
    lead: 'I build AI chat and voice receptionists, lead qualification and internal workflows on OpenAI and Anthropic APIs, with n8n where it fits. Every assistant has clear limits and hands off to a person when it should.',
    summary: 'AI chat and voice receptionists, lead qualification and internal agents, with guardrails.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'Calls and chat messages come in after hours and nobody answers.',
        'Your team answers the same five questions all day.',
        'Leads wait while staff sort them by hand.',
        'You want to use AI, but you are not sure it will say the wrong thing to a customer.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'AI chat and voice receptionist', d: 'Answers questions about your services, hours and booking, then takes a message or books a time.' },
        { t: 'Lead qualification', d: 'Asks the questions that matter, scores each lead and sends it to the right person or pipeline.' },
        { t: 'Internal workflows and agents', d: 'AI steps inside your own tools, such as drafting replies, tagging records or summarizing calls, with a person approving the output.' },
        { t: 'Guardrails and handoff', d: 'Scope limits, a clear handoff to a person and a log of every conversation.' },
      ],
    },
    process: [
      { t: 'Scope', d: 'We list what the assistant should answer, what it should not, and when it hands over to a person.' },
      { t: 'Build', d: 'I build the assistant or workflow in your CRM and tools, with n8n or code where needed.' },
      { t: 'Test', d: 'I run a test set of real questions and fix the failures before anything goes live.' },
      { t: 'Watch and improve', d: 'I review logs with you each month and tighten the answers and limits.' },
    ],
    tools: ['OpenAI API', 'Anthropic API', 'n8n', 'GoHighLevel', 'HubSpot', 'Speech-to-text and text-to-speech'],
    technical: {
      heading: 'How I keep AI systems within limits',
      intro: 'The controls I build in before launch, so you can see and change what the assistant does.',
      items: [
        { label: 'Models and tools', detail: 'OpenAI or Anthropic models through their APIs, with n8n or code for the workflow and your CRM as the system of record.' },
        { label: 'Guardrails', detail: 'Scope limits so the assistant answers only what you allow. It never invents prices, availability or medical or legal advice.' },
        { label: 'Human handoff', detail: 'A handoff to a person by call, text or email, with the conversation summary attached, during the hours you set.' },
        { label: 'Data privacy', detail: 'Customer data goes only to providers you agree to. Retention settings are reviewed with you, and access is limited to accounts you own.' },
        { label: 'Logging', detail: 'Every conversation and automated action is logged, so you can see what was said and what was done.' },
        { label: 'Evaluation', detail: 'A test set of real questions run before launch and after every change, with a pass or fail record.' },
        { label: 'Call recording', detail: 'Voice receptionists follow your state’s recording consent rules, and the disclosure line is set before launch.' },
      ],
    },
    industryNote:
      'Healthcare and legal intake need tighter scope and stricter data handling, so I set those limits more carefully.',
    planIds: [],
    faqs: [
      {
        q: 'Will an AI receptionist replace my staff?',
        a: 'No. It handles first contact and routine questions, then hands over to a person when it should. You decide what it can and cannot do.',
      },
      {
        q: 'Which AI models do you use?',
        a: 'I build on OpenAI or Anthropic models through their APIs, and choose per job based on accuracy, cost and where the data is processed.',
      },
      {
        q: 'What happens if the AI gets something wrong?',
        a: 'Every conversation is logged, scope limits stop it from answering outside what you allowed, and a handoff to a person is built in. I review the logs with you during the first weeks.',
      },
      {
        q: 'Is my customer data safe?',
        a: 'I send data only to providers you agree to, review their retention settings with you and keep access limited to accounts you own. I cannot promise zero risk, so I design to keep the data to the minimum needed.',
      },
    ],
  },
  {
    slug: 'crm-setup-and-management',
    footerLabel: 'CRM setup and management',
    navLabel: 'CRM setup and management',
    metaTitle: 'CRM Setup and Management for Small Businesses',
    metaDescription:
      'GoHighLevel or HubSpot set up around how you sell: pipelines, lead sources and routing, kept clean every month. Accounts stay in your name, so you keep control.',
    eyebrow: 'CRM setup and management',
    h1: 'Every lead in one place, and nobody falls through the cracks.',
    lead: 'I set up GoHighLevel or HubSpot around how you actually sell, then keep it clean every month so you always know where each lead stands.',
    summary: 'Pipelines, lead routing and clean data in GoHighLevel or HubSpot.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'Leads live in your inbox, your phone and a spreadsheet.',
        'You are not sure which leads came from ads and which from referrals.',
        'Your CRM was set up once and nobody uses it now.',
        'Follow-ups depend on someone remembering.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'CRM setup', d: 'GoHighLevel or HubSpot, or the CRM you already have if it can do the job.' },
        { t: 'Pipelines', d: 'Pipeline stages that match how you sell, from new lead to paying customer.' },
        { t: 'Lead sources and routing', d: 'Leads from your website, ads and social land in one place and go to the right person.' },
        { t: 'Monthly upkeep', d: 'Your pipeline kept clean and up to date every month.' },
      ],
    },
    process: [
      { t: 'Walkthrough', d: 'You show me how a lead becomes a customer today.' },
      { t: 'Design', d: 'I map the pipeline, lead sources and who gets what.' },
      { t: 'Build', d: 'I set it up in your account and connect your forms and lead sources.' },
      { t: 'Handover and upkeep', d: 'You get a walkthrough and how-to, then I keep it clean every month.' },
    ],
    tools: ['GoHighLevel', 'HubSpot'],
    planIds: ['growth', 'full-stack'],
    starterId: 'crm-automation',
    faqs: [
      faq('Which CRM do you use?'),
      {
        q: 'Who owns the CRM account?',
        a: 'You do. The account stays in your name and software fees are paid by you directly to the provider.',
      },
      {
        q: 'Can you work with the CRM I already have?',
        a: 'Yes, if it can do the job. I will tell you after the walkthrough if it cannot.',
      },
    ],
  },
  {
    slug: 'automation',
    footerLabel: 'Marketing automation',
    navLabel: 'Marketing automation',
    metaTitle: 'Marketing Automation and Lead Follow-Up for Small Businesses',
    metaDescription:
      'Instant lead replies, email and text follow-up, review requests and reminders, built in n8n, Make or Zapier. Quoted after a free call, for US small businesses.',
    eyebrow: 'Automation',
    h1: 'Follow-ups that happen on time, every time.',
    lead: 'I build the automations that reply to new leads instantly, follow up by email and text, ask for reviews and send reminders, so nothing depends on memory.',
    summary: 'Instant replies, follow-ups, review requests and reminders that run on time.',
    problem: {
      heading: 'Sound familiar?',
      points: [
        'New leads wait hours, or days, for a reply.',
        'Quotes go out and nobody follows up.',
        'Happy customers never get asked for a review.',
        'Your team copies the same details between apps by hand.',
      ],
    },
    deliverables: {
      heading: 'What you get',
      items: [
        { t: 'Lead capture and instant replies', d: 'New leads get an instant reply, so nobody waits to hear back.' },
        { t: 'Email and text follow-up', d: 'Follow-up sequences for new leads and open quotes.' },
        { t: 'Review requests and reminders', d: 'Review requests after a job and reminders before appointments.' },
        { t: 'Workflows between your apps', d: 'Workflows in n8n, Make or Zapier, with AI where it helps.' },
      ],
    },
    process: [
      { t: 'Find the gaps', d: 'We list where leads and customers wait or get forgotten.' },
      { t: 'Design', d: 'I map each automation step by step, in plain English.' },
      { t: 'Build and test', d: 'I build it in your accounts and test it end to end before it goes live.' },
      { t: 'Improve', d: 'On monthly plans I add or change automations each month.' },
    ],
    tools: ['n8n', 'Make', 'Zapier', 'GoHighLevel', 'HubSpot'],
    planIds: ['growth', 'full-stack'],
    starterId: 'crm-automation',
    sample: { href: '/work/sample-lead-follow-up-automation/', label: 'Lead follow-up automation' },
    faqs: [
      faq('How fast do we start?'),
      {
        q: 'How many automations are included?',
        a: 'Growth includes up to 2 new or changed automations a month. Full-Stack includes up to 4. The CRM & Automation Setup starter includes an instant reply, a 3-step follow-up and a review request.',
      },
    ],
  },
];

export const getServicePage = (slug: string): ServicePage | undefined =>
  SERVICE_PAGES.find((s) => s.slug === slug);
