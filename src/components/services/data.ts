import { SITE } from '@/lib/site';

export type Tier = {
  id: string;
  name: string;
  flag?: string;
  bestFor?: string;
  includesHeading: string;
  includes: string[];
  note?: string;
  cta: string;
  href: string;
};

export type Starter = Tier & { summary: string };

export const TIERS: Tier[] = [
  {
    id: 'social',
    name: 'Social',
    bestFor: 'Businesses that need to show up on social consistently.',
    includesHeading: 'Includes',
    includes: [
      '12 posts or carousels a month with captions',
      '8 short videos a month (Reels, TikToks, Shorts)',
      'Monthly content calendar you approve',
      'Scheduling and posting to Instagram, Facebook and TikTok',
      'Monthly report',
    ],
    cta: SITE.bookLabel,
    href: SITE.bookHref,
  },
  {
    id: 'growth',
    name: 'Growth',
    flag: 'Recommended start',
    bestFor: 'Businesses ready to turn attention into leads.',
    includesHeading: 'The Social plan (posts and short videos), plus',
    includes: [
      'Ads on one platform (Meta or Google Search), managed monthly',
      'CRM pipeline upkeep',
      'Up to 2 new or changed automations a month',
      'Monthly report and 30-minute review call',
    ],
    note: 'Ad spend is paid by you to the platform.',
    cta: SITE.bookLabel,
    href: SITE.bookHref,
  },
  {
    id: 'full-stack',
    name: 'Full-Stack',
    bestFor: 'Businesses that want content, ads, CRM and automation fully handled.',
    includesHeading: 'Includes',
    includes: [
      '16 posts or carousels and 12 short videos a month',
      'Ads on Meta and Google Search',
      'CRM management (pipelines, lead routing, clean-up)',
      'Up to 4 new or changed automations a month',
      'Twice-monthly check-in call',
    ],
    note: 'Ad spend is paid by you to the platforms.',
    cta: SITE.bookLabel,
    href: SITE.bookHref,
  },
];

export const STARTERS: Starter[] = [
  {
    id: 'content-starter',
    name: 'Content Starter Pack',
    summary: 'A month of content planned and ready to post.',
    includesHeading: 'Includes',
    includes: ['30-day content calendar', '12 posts with captions', '4 short videos, ready to post'],
    cta: SITE.bookLabel,
    href: SITE.bookHref,
  },
  {
    id: 'ads-launch',
    name: 'Ads Launch',
    summary: 'One ad campaign, set up and tuned for two weeks.',
    includesHeading: 'Includes',
    includes: [
      'Account check and research',
      'One Meta or Google Search campaign',
      '3 ad variations',
      'Landing-page notes',
      '14 days of tuning',
    ],
    cta: SITE.bookLabel,
    href: SITE.bookHref,
  },
  {
    id: 'crm-automation',
    name: 'CRM & Automation Setup',
    summary: 'Your leads in one pipeline, with instant replies and follow-up.',
    includesHeading: 'Includes',
    includes: [
      'CRM pipeline',
      'Lead capture form',
      'Instant reply',
      '3-step follow-up',
      'Review request',
      'Walkthrough and how-to',
    ],
    cta: SITE.bookLabel,
    href: SITE.bookHref,
  },
];

export const FAQS = [
  {
    q: 'Who films the videos?',
    a: 'You don’t need a film crew. You send short phone clips (we give you a simple shot list), or we create videos from stock footage, AI tools, motion graphics and voiceover. We don’t do on-location shoots.',
  },
  {
    q: 'Do you post for us?',
    a: 'Yes. We schedule and post to Instagram, Facebook and TikTok, and you approve the content calendar first.',
  },
  {
    q: 'Which ad platforms?',
    a: 'Meta (Facebook and Instagram) and Google Search. Ad spend is paid by you directly to the platform. We don’t promise a number of leads or sales; results depend on your market, budget and offer.',
  },
  {
    q: 'Which CRM do you use?',
    a: 'GoHighLevel or HubSpot, or the CRM you already have if it can do the job. Software fees are paid by you, so you own the accounts.',
  },
  {
    q: 'How fast do we start?',
    a: 'For monthly plans and starter projects, first deliverables within 7 days of kickoff. Websites, SEO and AI systems are quoted with their own timeline. Business texting in the US needs carrier registration, which can add days.',
  },
  {
    q: 'Is there a contract?',
    a: 'No long-term contract. You get a short written proposal. Monthly plans are month to month with 30 days’ notice.',
  },
  {
    q: 'Where are you based?',
    a: 'We work remotely with small businesses across the United States. We keep US Eastern mornings and early afternoons open for calls, and everything runs in accounts you own.',
  },
  {
    q: 'How do I pay?',
    a: 'By invoice. Payment terms are set out in your written quote.',
  },
  {
    q: 'Do you build websites?',
    a: 'Yes. We design and build fast, accessible sites in Next.js, WordPress or Webflow, around the calls, forms and bookings you want. Websites are scoped and quoted per project after a free call.',
  },
  {
    q: 'Do you do SEO and AI search?',
    a: 'Yes. SEO fixes the technical problems holding your site back and writes pages for the searches buyers make. GEO makes your business facts easy for AI assistants to check, and AEO writes direct answers that search engines can lift into snippets. Each is scoped and quoted per project.',
  },
];
