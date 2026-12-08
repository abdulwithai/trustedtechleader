import { SITE } from '@/lib/site';

/** A link inside a paragraph. `text` must appear verbatim in the paragraph; the first match is linked. */
export type InlineLink = {
  text: string;
  href: string;
  /** True for other sites (rendered with target="_blank" and rel="noopener"). */
  external?: boolean;
};

export type RelatedLink = { label: string; href: string };

export type BlogBlock =
  | { type: 'p'; text: string; links?: InlineLink[] }
  | { type: 'h2'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'related'; items: RelatedLink[] };

export type BlogPost = {
  slug: string;
  title: string;
  /** Optional <title> when the H1 is too long for a 60-character title tag. Falls back to title. */
  metaTitle?: string;
  /** Meta description and card summary. Keep at or under 160 characters. */
  description: string;
  category: string;
  /** ISO date, YYYY-MM-DD. */
  datePublished: string;
  /** ISO date, YYYY-MM-DD. */
  dateModified: string;
  /** Computed from the body word count at 200 words per minute, rounded up. */
  readingMinutes: number;
  body: BlogBlock[];
};

type BlogPostSource = Omit<BlogPost, 'readingMinutes'>;

const WORDS_PER_MINUTE = 200;

/** Counts words across every text field in the body. */
function countWords(body: BlogBlock[]): number {
  const text = body
    .map((block) => {
      if (block.type === 'ul' || block.type === 'ol') return block.items.join(' ');
      if (block.type === 'related') return block.items.map((item) => item.label).join(' ');
      return block.text;
    })
    .join(' ');
  return text.split(/\s+/).filter(Boolean).length;
}

export function readingMinutesFor(body: BlogBlock[]): number {
  return Math.max(1, Math.ceil(countWords(body) / WORDS_PER_MINUTE));
}

const GOOGLE_SEARCH_ESSENTIALS = 'https://developers.google.com/search/docs/essentials';
const GOOGLE_BUSINESS_GUIDELINES = 'https://support.google.com/business/answer/3038177';

const SOURCE_POSTS: BlogPostSource[] = [
  {
    slug: 'seo-geo-aeo-small-business',
    title: 'SEO, GEO and AEO: what each one does for a small business',
    metaTitle: 'SEO, GEO and AEO for small businesses',
    description:
      'SEO, GEO and AEO explained in plain language: how each one works, where they overlap, and what a small business should fix first.',
    category: 'Search',
    datePublished: '2026-12-02',
    dateModified: '2026-12-02',
    body: [
      {
        type: 'p',
        text: 'SEO, GEO and AEO are three ways a small business gets found and described online: SEO earns placement in search results, GEO makes sure AI assistants describe you accurately, and AEO structures pages so they answer questions directly. At TrustedTechLeader, a done-for-you marketing partner for US small businesses, we see these three overlap constantly, so this article explains each one in plain terms, shows where they meet and suggests what to fix first if your time and budget are limited.',
      },
      { type: 'h2', text: 'What is SEO, and how does it get you found in classic search results?' },
      {
        type: 'p',
        text: 'Search engine optimization, or SEO, is the work of helping your pages appear in the ranked results of search engines such as Google and Bing when someone types a query. For a local business, those queries usually combine a service and a place, such as a roofer in a specific town or a dentist open on Saturday. SEO covers three broad areas: the technical health of the site, meaning pages load, can be crawled and have clear titles; the content on each page, meaning it answers what the searcher wants; and the signals that other sites and directories give about your business.',
      },
      {
        type: 'p',
        text: 'Search engines publish guidance on what they expect from websites. Google’s Search Essentials (Google Search Central), for example, describe the basic requirements for appearing in Google Search and warn against manipulative tactics. Following that guidance is the unglamorous part of SEO, and it is where many small business sites lose ground.',
        links: [
          { text: 'Google’s Search Essentials (Google Search Central)', href: GOOGLE_SEARCH_ESSENTIALS, external: true },
        ],
      },
      { type: 'h2', text: 'What is GEO, and how do AI assistants describe your business?' },
      {
        type: 'p',
        text: 'Generative engine optimization, or GEO, is a newer term. It refers to making sure AI assistants such as ChatGPT, Claude, Gemini and Perplexity can find accurate facts about your business and describe it correctly when someone asks for a recommendation or a comparison. An assistant answers from what it can find and check: your website, your business profiles, directory listings, reviews and articles that mention you.',
      },
      {
        type: 'p',
        text: 'GEO is less about a ranking and more about accuracy. If your listings show an old phone number, a former address or services you no longer offer, an assistant may repeat those errors. The practical work is to keep your facts consistent everywhere they appear and to make the key facts easy to find on your own site.',
      },
      {
        type: 'p',
        text: 'No one can guarantee that an AI assistant will recommend your business. Assistants change over time, and no outside observer can see exactly how a given answer was put together. Anyone who promises a specific placement in AI answers is selling a hope, not a method.',
      },
      { type: 'h2', text: 'What is AEO, and how do you give direct answers?' },
      {
        type: 'p',
        text: 'Answer engine optimization, or AEO, is about writing pages that answer a specific question clearly and directly, so that a search engine can show that answer in a featured snippet, a short answer box or a spoken reply. A typical example is a page that asks how long a water heater installation takes and answers in the first two sentences before going into detail.',
      },
      {
        type: 'p',
        text: 'AEO does not require special tricks. It requires that each question has a clear heading, a short direct answer near the top and supporting detail below. An FAQ section can help, as long as the questions are ones real customers ask and the answers match what is visible on the page.',
      },
      { type: 'h2', text: 'Where do SEO, GEO and AEO overlap?' },
      {
        type: 'p',
        text: 'All three depend on the same foundation. A page that is easy to crawl, clearly about one topic, accurate and useful has a better chance in every channel. Accurate business facts help local search, AI assistants and answer boxes alike. A helpful answer to a real question supports SEO and AEO, and it gives an assistant something specific to repeat.',
      },
      {
        type: 'p',
        text: 'The differences are mostly about what you measure. SEO is judged by where pages rank and the visits they bring. AEO is judged by which answers get shown. GEO is judged by what assistants say about you when a buyer asks. No single report shows all three clearly, so agree on what you will look at before you start.',
      },
      { type: 'h2', text: 'What should a small business fix first?' },
      {
        type: 'p',
        text: 'If time is short, start with the basics that affect all three. Check that your business name, address and phone number are the same on your website, your Google Business Profile and the main directories where you appear. Make sure each service you offer has its own page with a clear title, a plain description and a short answer to the most common question about it. Confirm that the site is secure, loads quickly on a phone and can be crawled by search engines.',
      },
      {
        type: 'p',
        text: 'Next, look at your Google Business Profile. It is one of the most visible places a local customer sees your business, and our checklist for local service businesses covers it step by step. After that, write short answer-style sections for the questions your sales calls hear most often. Those three steps cover most of what a small business needs before adding anything more advanced.',
        links: [
          { text: 'our checklist for local service businesses', href: '/blog/google-business-profile-checklist/' },
        ],
      },
      { type: 'h2', text: 'What can we promise, and what can we not?' },
      {
        type: 'p',
        text: 'We can make your site and listings clearer, more consistent and easier to read. We can report what we changed and what happened in the measures you chose. We cannot promise a ranking position, a featured snippet or a recommendation from an AI assistant. Results depend on competition, on decisions that search engines and AI companies make on their own, and on changes outside anyone’s control. Be wary of any provider who guarantees otherwise.',
      },
      {
        type: 'p',
        text: 'Next step: if you want to know which of these three areas matters most for your business right now, book a free 20-minute call. We will look at your current site and listings with you and tell you honestly where we would start.',
        links: [{ text: 'book a free 20-minute call', href: '/book/' }],
      },
      {
        type: 'related',
        items: [
          { label: 'SEO services', href: '/services/seo/' },
          { label: 'GEO services', href: '/services/geo/' },
          { label: 'AEO services', href: '/services/aeo/' },
          { label: 'Google Business Profile services', href: '/services/google-business-profile/' },
          { label: 'Book a free 20-minute call', href: '/book/' },
        ],
      },
    ],
  },
  {
    slug: 'google-business-profile-checklist',
    title: 'A Google Business Profile checklist for local service businesses',
    metaTitle: 'Google Business Profile checklist',
    description:
      'A practical checklist for keeping your Google Business Profile accurate: name, categories, hours, services, photos, reviews and details that match your website.',
    category: 'Google Business Profile',
    datePublished: '2026-12-02',
    dateModified: '2026-12-02',
    body: [
      {
        type: 'p',
        text: 'A Google Business Profile is the free listing that shows your name, hours, services and reviews on Google Maps and in local search results. At TrustedTechLeader, a done-for-you marketing partner for US small businesses, we review these profiles for local service companies, and a complete, accurate profile helps people decide whether to call you. A neglected one can send them to a competitor with wrong hours or no photos.',
      },
      {
        type: 'p',
        text: 'This checklist covers what we check first when we review a profile. It follows Google’s published guidelines for business profiles (Google Business Profile Help). It does not promise a ranking, because nobody outside Google can promise where a profile will appear.',
        links: [
          {
            text: 'Google’s published guidelines for business profiles (Google Business Profile Help)',
            href: GOOGLE_BUSINESS_GUIDELINES,
            external: true,
          },
        ],
      },
      { type: 'h2', text: '1. Is your business name, address and phone number correct?' },
      {
        type: 'p',
        text: 'Your business name should match the name on your sign, your invoices and your website. Do not add keywords or a city name to it. Google’s guidelines ask for the name your business is known by in the real world, and profiles that break that rule can be suspended.',
      },
      {
        type: 'p',
        text: 'Check the address and phone number next. Use a number that customers can actually reach, and use an address where people can visit or post something to you. If you serve customers at their homes or job sites and do not have a public storefront, Google lets you set a service area and hide your street address. Choose the setting that matches how the business really works.',
      },
      { type: 'h2', text: '2. Have you chosen the right categories?' },
      {
        type: 'p',
        text: 'Pick one primary category that describes your main service most accurately, then add secondary categories only where they truly match what you sell. A plumber might choose plumber as the primary category and add water heater installation or drain cleaning if those are real services. Categories come from Google’s own list, so search for the closest match rather than typing your own label.',
      },
      { type: 'h2', text: '3. Are your hours accurate, including holidays?' },
      {
        type: 'p',
        text: 'Enter your regular hours for every day, then add special hours for holidays and for any day you close early. Customers who arrive at a closed door are frustrated, and out-of-date hours are a common source of complaints on local profiles. Update the hours before a holiday weekend, not after the phone starts ringing.',
      },
      { type: 'h2', text: '4. Have you listed your services and described them plainly?' },
      {
        type: 'p',
        text: 'Add each service you offer as its own entry, with a short plain description. Use the words your customers use. If you do emergency work, say so. If you only work within a certain area, say that in the description or the service area. Do not list services you do not perform, because customers read that list and it shapes what people expect when they call.',
      },
      { type: 'h2', text: '5. Do you have real photos, and are they current?' },
      {
        type: 'p',
        text: 'Upload clear photos of your vehicles, your team at work, finished jobs and your premises. The photos should show your real business. Stock images and generated pictures of work you have not done do not belong on a profile, and they can get it flagged. Add new photos every month or two, so the profile reflects the work you are doing now.',
      },
      { type: 'h2', text: '6. How do you ask for reviews and reply to every one?' },
      {
        type: 'p',
        text: 'Ask every customer for a review in the same way, and make it easy by sending a direct link once a job is finished. Google’s review policy rules out offering incentives for reviews, and it also rules out asking only the customers you expect to be happy.',
      },
      {
        type: 'p',
        text: 'Reply to every review, positive and negative. Thank customers for good reviews in a short, specific sentence. For a negative review, respond calmly, describe what you will do about it, and move the detailed conversation offline. Future customers read the replies as well as the star ratings.',
      },
      { type: 'h2', text: '7. Does the profile match your website?' },
      {
        type: 'p',
        text: 'Customers and search engines compare what your profile says with what your website says. Match the business name, address, phone number, hours and main services exactly. If you move, change your number or add a location, update the profile and the website on the same day. Inconsistent details are one of the easiest problems to fix and one of the easiest to overlook.',
      },
      { type: 'h2', text: '8. Is the profile verified, and is owner access kept tidy?' },
      {
        type: 'p',
        text: 'Google asks you to verify a profile before it appears publicly. Use an account that your business controls, not a personal account that only one employee can reach. Add a second manager when more than one person needs to edit the profile, and remove access for anyone who leaves. Profiles can be suspended for breaking Google’s guidelines, so keep every detail truthful and avoid creating duplicate listings for the same business.',
      },
      { type: 'h2', text: '9. Do you check the profile every month?' },
      {
        type: 'p',
        text: 'Once a month, read the profile the way a customer would. Check the hours, the phone number, the photos and the newest reviews. Look at the insights Google shows for searches, views and calls, and note what changed. A short monthly check catches most problems before they cost you calls.',
      },
      {
        type: 'p',
        text: 'Next step: if you would like us to review your profile against this checklist and tell you what to fix first, book a free 20-minute call. We will look at your current profile together and be clear about what we would change.',
        links: [{ text: 'book a free 20-minute call', href: '/book/' }],
      },
      {
        type: 'related',
        items: [
          { label: 'Google Business Profile services', href: '/services/google-business-profile/' },
          { label: 'SEO, GEO and AEO: what each one does for a small business', href: '/blog/seo-geo-aeo-small-business/' },
          { label: 'Book a free 20-minute call', href: '/book/' },
        ],
      },
    ],
  },
  {
    slug: 'questions-before-hiring-a-marketing-partner',
    title: 'What to ask before you hire a marketing partner',
    metaTitle: 'Questions to ask a marketing partner',
    description:
      'Eight areas to cover before you hire a marketing partner: scope, account ownership, term, costs, reporting, measurement, how you exit and how you communicate.',
    category: 'Hiring',
    datePublished: '2026-12-02',
    dateModified: '2026-12-02',
    body: [
      {
        type: 'p',
        text: 'Before you hire a marketing partner, get the scope, account ownership, term, costs and exit terms in writing, so you can compare providers on what you will own when the engagement ends. At TrustedTechLeader, a done-for-you marketing partner for US small businesses, we think these are fair questions to ask any provider, including us. Marketing partners are easy to find and hard to compare. Most sell a monthly fee with a list of deliverables, and a sales call often focuses on what they can make rather than on what you will own, pay for and be able to take with you. The questions below help you compare providers on the things that matter when the engagement ends.',
      },
      { type: 'h2', text: 'What exactly is included in the scope?' },
      {
        type: 'p',
        text: 'Ask for the scope in writing. A good proposal lists each deliverable, how many of each you receive in a month, who creates it, who approves it and when it goes live. Be wary of phrases such as social media management or SEO support without a list behind them. Ask what is not included too. Common exclusions include filming, photo shoots, press work and custom software.',
      },
      { type: 'h2', text: 'Whose accounts are these?' },
      {
        type: 'p',
        text: 'Ask who creates and holds each account: your social profiles, ad accounts, website, domain, email sending, CRM and Google Business Profile. The safest answer is that the accounts are opened in your name, with you as the owner and the provider added as a manager or user. A provider who keeps the ad account or the CRM in its own name can make it hard to leave, and you may lose your history and your audiences.',
      },
      {
        type: 'p',
        text: 'Also ask for a list of logins and admin roles, and confirm that you can remove the provider’s access yourself at any time.',
      },
      { type: 'h2', text: 'Is the term month-to-month, or a longer contract?' },
      {
        type: 'p',
        text: 'Ask how long the commitment lasts and how you end it. Month-to-month terms let you leave after notice, which is a reasonable expectation for an ongoing service. If a provider wants a long contract, ask why, and ask what happens to your accounts and files if you stop early. Read the notice period and any fee for ending early before you sign.',
      },
      { type: 'h2', text: 'Who pays for what?' },
      {
        type: 'p',
        text: 'Separate the provider’s fee from the costs you pay to third parties. Ad spend should be paid by you directly to the ad platform, not routed through the agency, so the cost stays easy to see. Software subscriptions, texting services and similar tools should also be paid by you directly to each provider, in your name. Ask for a written list of every recurring cost before you sign.',
      },
      { type: 'h2', text: 'What will you see in each monthly report?' },
      {
        type: 'p',
        text: 'Ask what the monthly report contains and who writes it. A useful report says what was done, what changed, what the numbers were and what happens next. It should track the measures you agreed on, such as calls, form submissions or booked appointments, rather than figures that look impressive but do not connect to your business. Ask to see a sample report with client details removed.',
      },
      { type: 'h2', text: 'How will results be judged?' },
      {
        type: 'p',
        text: 'Agree on how results will be measured before any work starts. Decide which actions count as a result, where they are tracked and how you will tell the effect of a campaign apart from seasonal changes. Be cautious of any provider who promises a specific number of leads or a guaranteed ranking. Honest providers describe what they will do, how they will measure it and what they cannot control.',
      },
      { type: 'h2', text: 'What happens if you leave?' },
      {
        type: 'p',
        text: 'Ask what you receive when the engagement ends. You should be able to keep your content files, your website source or editor login, your email and CRM data, and a written how-to for the systems the provider set up. Ask how long your data is kept after you cancel and whether you can export it yourself.',
      },
      { type: 'h2', text: 'Who will you talk to day to day?' },
      {
        type: 'p',
        text: 'Ask who your day-to-day contact is, how you reach them and how quickly they usually reply. Ask how often you will talk and what happens when something breaks, such as an ad that stops running or a form that stops sending leads. A provider who cannot answer these plainly will be harder to work with later.',
      },
      { type: 'h2', text: 'What red flags should you notice?' },
      {
        type: 'ul',
        items: [
          'Guaranteed rankings, leads or revenue',
          'Accounts that stay in the agency’s name',
          'Long contracts before any work has been reviewed',
          'Ad spend billed through the agency with no visible breakdown',
          'Vague deliverables that cannot be checked',
          'Pressure to sign on the first call',
        ],
      },
      {
        type: 'p',
        text: 'None of these rules a provider out on its own, but each one deserves a clear answer in writing.',
      },
      { type: 'h2', text: 'How do we answer these questions?' },
      {
        type: 'p',
        text: 'We put the scope, the fee, the notice period and the account ownership in a written quote before you commit. The accounts we set up are opened in your name. Ad spend and software fees are paid by you directly to each provider. You can end a monthly plan with 30 days’ notice. We would rather you ask these questions of us than sign with someone who avoids them.',
      },
      {
        type: 'p',
        text: 'Next step: if you are comparing providers, book a free 20-minute call and we will go through these questions with you. You are welcome to use the same list with anyone else you talk to.',
        links: [{ text: 'book a free 20-minute call', href: '/book/' }],
      },
      {
        type: 'related',
        items: [
          { label: 'Our services', href: '/services/' },
          { label: 'How a month-to-month marketing plan works', href: '/blog/how-a-month-to-month-marketing-plan-works/' },
          { label: 'Book a free 20-minute call', href: '/book/' },
        ],
      },
    ],
  },
  {
    slug: 'how-a-month-to-month-marketing-plan-works',
    title: 'How a month-to-month marketing plan works',
    metaTitle: 'How month-to-month marketing plans work',
    description:
      'A step-by-step look at a month-to-month marketing plan: the free call, kickoff, the monthly cycle, who pays for what, account ownership and how to end it.',
    category: 'Planning',
    datePublished: '2026-12-02',
    dateModified: '2026-12-02',
    body: [
      {
        type: 'p',
        text: 'A month-to-month marketing plan is ongoing work billed each month with no long contract, and you can end it with notice. At TrustedTechLeader, a done-for-you marketing partner for US small businesses, we follow the steps below from the first call to the monthly report. It uses the terms we publish on this site, so you can check each point. It is meant to help you decide whether the rhythm suits your business. It is not a promise of any result.',
      },
      { type: 'h2', text: 'Step 1: what happens on the free 20-minute call?' },
      {
        type: 'p',
        text: 'The first step is a free 20-minute call. We talk about your business, the customers you want and where marketing feels stuck. We tell you honestly whether we can help and which of our services would make the most sense. There is no obligation to sign up at the end of the call.',
      },
      {
        type: 'p',
        text: 'After the call, we quote the plan in writing. The quote shows what is included, what is not, the monthly fee and the notice period, so you can compare it with other options at your own pace.',
      },
      { type: 'h2', text: 'Step 2: what happens at kickoff?' },
      {
        type: 'p',
        text: 'Once you accept the quote, we hold a kickoff. We ask about your customers, your offers, the accounts you already use and the things you want people to know about your business. We also list any accounts that need to be opened or connected, such as a Facebook page, an ad account, a Google Business Profile or a CRM.',
      },
      {
        type: 'p',
        text: 'For monthly plans, the first deliverables arrive within 7 days of kickoff. Depending on the services you chose, that might be the first pieces of content, the first campaign setup or the first review of your profile and listings. Nothing goes live until you approve it.',
      },
      { type: 'h2', text: 'Step 3: what does the monthly rhythm look like?' },
      {
        type: 'p',
        text: 'After the first week, the work runs on a regular monthly cycle. Content is planned on a calendar that you approve before anything is posted. Ads are set up, adjusted and reviewed against the goals you agreed on. Your CRM pipelines and follow-up automations are checked, so that new leads are routed correctly and none are left waiting.',
      },
      {
        type: 'p',
        text: 'Each month you receive a report in plain English. It explains what we did, what changed, what the numbers show and what we plan to do next. If something is not working, the report says so, and the plan changes.',
      },
      { type: 'h2', text: 'Step 4: who pays for what?' },
      {
        type: 'p',
        text: 'Our fee covers the work itself: planning, creation, setup, management and reporting. The costs of the tools behind the work are separate. Ad spend is paid by you directly to Meta or Google. Software fees, such as a CRM or a texting service, are paid by you directly to each provider. This keeps every cost visible, and the money for those tools never passes through us.',
      },
      {
        type: 'p',
        text: 'Monthly fees are billed in advance, each month, as set out in your quote.',
      },
      { type: 'h2', text: 'Step 5: who owns the accounts?' },
      {
        type: 'p',
        text: 'The accounts we set up for you, such as your CRM, texting, email and forms, are opened in your name, and you own them along with your customer data. Your social profiles and ad accounts stay in your name too. If you stop working with us, you keep those accounts and the content you approved. We also provide a written how-to for the systems we set up, so your team can run them.',
      },
      { type: 'h2', text: 'Step 6: how does a month-to-month plan end?' },
      {
        type: 'p',
        text: 'Monthly plans are month to month, with no long contract. You can stop with 30 days’ written notice. If our fees change for future months, we give at least 30 days’ written notice before the change takes effect. Any fees already owed for work completed still apply, as set out in your quote.',
      },
      { type: 'h2', text: 'What does the plan not promise?' },
      {
        type: 'p',
        text: 'A monthly plan is a set of actions, not a guarantee. We do not promise specific results such as booked jobs, revenue, reviews or a number of leads. Platforms such as Google, Meta and the mobile carriers also change their rules without notice, and those changes can affect how your content and ads perform. We report what happens honestly and adjust the plan.',
      },
      { type: 'h2', text: 'Is this rhythm right for your business?' },
      {
        type: 'p',
        text: 'A month-to-month plan suits a business that wants steady, ongoing work and can review a short report each month. It suits you less well if you want a one-time project with a finished end date, or if you need on-location filming, photo shoots or TikTok ads, which are not part of our monthly plans. Larger or different needs, such as a new website or AI systems, are scoped as a separate project after the call.',
      },
      {
        type: 'p',
        text: 'Next step: if this rhythm sounds right for you, book a free 20-minute call. We will tell you what we would start with, and we will send the written quote afterwards.',
        links: [{ text: 'book a free 20-minute call', href: '/book/' }],
      },
      {
        type: 'related',
        items: [
          { label: 'Our services', href: '/services/' },
          { label: 'Questions to ask before you hire a marketing partner', href: '/blog/questions-before-hiring-a-marketing-partner/' },
          { label: 'Book a free 20-minute call', href: '/book/' },
        ],
      },
    ],
  },
  {
    slug: 'gohighlevel-missed-call-text-back',
    title: 'GoHighLevel Missed Call Text Back Setup: Step by Step',
    description: 'How to set up GoHighLevel missed call text back: the settings path, ring timeout, message, A2P registration, testing and how to limit duplicate texts.',
    category: 'CRM and automation',
    datePublished: '2026-12-08',
    dateModified: '2026-12-08',
    body: [
      { type: 'p', text: 'To set up missed call text back in GoHighLevel, open your sub-account, go to Settings, Phone System, Voice, then Voicemail & Missed Call Text Back. Select Missed Call Text Back, tick Enable Missed Call Text Back, write your message and save. When an incoming call is missed, the caller gets that text.' },
      { type: 'p', text: 'The steps below follow HighLevel\'s own help articles. Menu names can change, so trust what you see in your account if it differs.' },
      { type: 'h2', text: 'Before you start: make sure your number can send texts' },
      { type: 'p', text: 'If you text people in the US from a standard 10-digit local number, A2P 10DLC registration is required. Toll-free numbers use a separate toll-free verification. You register under Settings, Phone System, Trust Center.' },
      { type: 'p', text: 'Have these ready before you register:' },
      { type: 'ul', items: [
          'A live public website that matches your business',
          'Your legal business name, address and EIN or other registration number, matching official records',
          'A description of how people agree to receive your texts',
          'HELP and STOP information',
          'A privacy policy and terms and conditions',
        ] },
      { type: 'p', text: 'After the campaign is approved, link each number to it and wait until the number shows A2P Verified before you rely on it for texts.', links: [
          { text: 'A2P Verified', href: 'https://help.gohighlevel.com/support/solutions/articles/155000002380-what-is-a2p-10-dlc-brand-and-campaign-registration', external: true },
        ] },
      { type: 'h2', text: 'How to turn on missed call text back' },
      { type: 'ol', items: [
          'Open the sub-account and click Settings in the bottom-left corner.',
          'Click Phone System, then the Voice tab.',
          'Open Voicemail & Missed Call Text Back.',
          'In the side panel, click Missed Call Text Back.',
          'Tick Enable Missed Call Text Back, then click Customize.',
          'Type your text in the Enter message field.',
          'Send a test to your own phone.',
          'Click Save.',
        ] },
      { type: 'h2', text: 'Set the ring timeout' },
      { type: 'p', text: 'The Incoming call timeout slider in the voicemail settings decides when a call counts as missed. HighLevel recommends 10 to 20 seconds. You can also upload your own voicemail recording there, so callers hear your greeting instead of the carrier\'s.' },
      { type: 'h2', text: 'What to write in the message' },
      { type: 'p', text: 'Say who you are, that you missed the call, and what the caller should do next. For example: "Sorry we missed your call. This is [business name]. Reply here and tell us what you need. Reply STOP to opt out."' },
      { type: 'p', text: 'Be careful with name placeholders. They only fill in if the system already knows the contact, so a first-time caller may have no name to insert.' },
      { type: 'h2', text: 'Which number the text comes from' },
      { type: 'p', text: 'GoHighLevel tries these in order:' },
      { type: 'ol', items: [
          'The number the caller dialled, if it can send SMS',
          'A number that has messaged this contact successfully before',
          'Your default outbound number',
          'Another eligible messaging number in the location',
        ] },
      { type: 'p', text: 'So the text may arrive from a different number than the one the person called. If no number can send it, the failed attempt and the reason are logged in the contact\'s conversation.' },
      { type: 'h2', text: 'How to test it' },
      { type: 'ol', items: [
          'Call your business number from a different phone.',
          'Let it ring without answering.',
          'Check that the text arrives on that phone.',
          'Open the contact\'s conversation and confirm the message is logged.',
          'Call again and answer. No text should be sent for an answered call.',
        ] },
      { type: 'h2', text: 'Stop repeat callers getting several texts' },
      { type: 'p', text: 'The built-in feature sends a text for every missed call, even when the same person calls several times in a few minutes. To control this, build it as a workflow instead:' },
      { type: 'ol', items: [
          'In Automation, create a workflow and add the Call details trigger.',
          'Filter for incoming calls with the status you treat as missed, such as not answered. Check the exact options in your account.',
          'Add your SMS step.',
          'Limit repeats, for example with a wait step of about 20 minutes or with tags for first and second calls.',
          'Turn off the built-in toggle so one call does not send two texts.',
          'Test it, then publish the workflow.',
        ] },
      { type: 'h2', text: 'If no text arrives' },
      { type: 'ul', items: [
          'Check that Enable Missed Call Text Back is ticked and saved.',
          'Check that the number shows A2P Verified, or is a verified toll-free number.',
          'Check whether the contact is set to Do Not Disturb. GoHighLevel will not text them.',
          'Make sure the call was really missed and not answered by a person.',
          'Read the failure reason in the contact\'s conversation.',
        ] },
      { type: 'h2', text: 'Want it set up for you?' },
      { type: 'p', text: 'We handle CRM setup and management, including GoHighLevel, and wider marketing automation.', links: [
          { text: 'CRM setup and management', href: '/services/crm-setup-and-management/' },
          { text: 'marketing automation', href: '/services/automation/' },
        ] },
      { type: 'related', items: [
          { label: 'CRM setup and management', href: '/services/crm-setup-and-management/' },
          { label: 'Automation', href: '/services/automation/' },
          { label: 'Book a call', href: '/book/' },
        ] },
    ],
  },
];

/** Sorted newest first; posts with the same date keep their order in this file. */
export const BLOG_POSTS: BlogPost[] = SOURCE_POSTS.map((post) => ({
  ...post,
  readingMinutes: readingMinutesFor(post.body),
})).sort((a, b) => b.datePublished.localeCompare(a.datePublished));

export function getPost(slug: string): BlogPost | undefined {
  return BLOG_POSTS.find((post) => post.slug === slug);
}

/** Formats an ISO date (YYYY-MM-DD) as, for example, "December 2, 2026" in en-US. */
export function formatBlogDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

export function blogUrl(slug: string): string {
  return `${SITE.url}/blog/${slug}/`;
}
