import type { IndustryPage } from './types';

/* Legal and B2B industry pages: personal injury, family law, criminal defense, law firms,
   financial services, professional services and software. Team voice, first person plural, no invented results. */

export const LEGAL_B2B: IndustryPage[] = [
  {
    slug: 'personal-injury-law',
    name: 'Personal Injury',
    navLabel: 'Personal injury law',
    serviceName: 'Personal injury marketing',
    group: 'legal',
    layout: 'editorial',
    accent: 'coral',
    metaTitle: 'Personal Injury Marketing: Case Pages, Ads and Intake',
    metaDescription:
      'We write case pages, put ads behind pages already drawing calls, and add missed-call text-back. AI assistants can describe your firm accurately when people ask.',
    eyebrow: 'Personal injury firms',
    h1: 'Be the injury firm that answers first: case pages, ads and intake',
    lead: 'Injured people search late and call whoever replies first. Ads go behind the case pages that already pull calls, missed-call text-back feeds your CRM, and firm facts stay consistent across pages, so an assistant asked who to call after an injury has accurate details to cite.',
    buyerContext:
      'People searching after a crash, fall or workplace injury usually type the injury type plus a city, such as "car accident lawyer" or "slip and fall attorney near me". Many of them compare two or three firms on the same afternoon and call the first one that responds. Most of the search volume sits in the Google local pack, Google Maps and paid search, so your listing, reviews and call speed matter as much as the page itself.',
    painPoints: [
      {
        t: 'Generic pages that all say the same thing',
        d: 'Most injury firm sites have one services page that lists every case type. Search engines and callers both have a hard time telling who handles what, so the firm rarely ranks for the specific case a person is searching for.',
      },
      {
        t: 'Calls that go to voicemail after hours',
        d: 'Injury inquiries come in at night and on weekends. If the first response is a voicemail box, the caller has often already booked someone else by the next morning.',
      },
      {
        t: 'Ad spend that cannot be traced to signed cases',
        d: 'Without call tracking and a clear link between a campaign and an intake outcome, it is hard to tell which keywords produce cases and which only produce noise.',
      },
      {
        t: 'Advertising claims that drift past the rules',
        d: 'Fee claims, results language and comparisons can create state bar problems. The marketing has to be accurate and reviewed, not just persuasive.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Practice-area and city pages that are actually different',
        d: 'We plan pages around the injury types your firm really takes, such as motor vehicle, truck, premises and workplace claims. Each page gets its own local context, FAQs and intake path. We do not generate pages for cities where the firm has no real presence.',
      },
      {
        service: 'google-business-profile',
        t: 'Local pack visibility for each office',
        d: 'Every office gets a complete, accurate profile with the right categories, service areas and photos. We set up a review request process your team can run, and we keep responses factual and consistent with the firm’s advertising rules.',
      },
      {
        service: 'paid-ads',
        t: 'Google Ads tied to specific case types',
        d: 'We run search campaigns split by injury type and geography, with call and form tracking on each ad group. Budgets move toward the campaigns that produce intakes that turn into signed cases, not just clicks.',
      },
      {
        service: 'ai-systems',
        t: 'After-hours intake that qualifies without pressure',
        d: 'An AI intake chat or voice assistant can answer at 11 pm, collect the basics such as date of injury, injury type and whether there is an attorney already, and route urgent cases to on-call staff. It should never give legal advice, and we set it up with your team’s script.',
      },
      {
        service: 'web-design-and-build',
        t: 'A fast mobile site built around the phone call',
        d: 'The call button, the intake form and the case type selector sit above the fold on a phone. We keep pages light so they load quickly on mobile connections, which is where most injury searches happen.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Every lead lands in one pipeline with a clear owner',
        d: 'We connect forms, calls and chat to your CRM or intake software so each inquiry has a source, a timestamp and a next step. Your team sees response time per lead, which is the number that most often decides who gets the case.',
      },
    ],
    technical: {
      heading: 'Site architecture, intake tracking and compliance',
      intro:
        'The technical work is what keeps the pages findable and the leads measurable. Each item below is something we can show you in the source, in Search Console or in your analytics.',
      items: [
        {
          label: 'Practice-area and city URL structure',
          detail:
            'Clean paths such as /car-accident-lawyer/ with city sub-pages only where the firm serves that area. Each page has a unique title, one H1, internal links back to the practice hub and a canonical URL. Thin or duplicate city pages are not published.',
        },
        {
          label: 'Call tracking and call recording notice',
          detail:
            'Dynamic number insertion by campaign and source, with call duration and outcome logged. Call recording notices are added to the phone flow where your state requires them, and the tracking script is loaded only after consent is recorded.',
        },
        {
          label: 'Mobile field data',
          detail:
            'We aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, measured on mobile field data in Search Console and PageSpeed Insights. Hero images are sized and preloaded, and third-party scripts are deferred.',
        },
        {
          label: 'Consent Mode v2 and ad conversion data',
          detail:
            'Google Consent Mode v2 is configured so conversion modeling works within the consent choices a visitor makes. Conversions are defined as form submits, click-to-call taps and completed intakes, with the event names documented for your team.',
        },
        {
          label: 'Attorney and firm schema',
          detail:
            'LegalService and LocalBusiness markup on the firm and office pages, with Attorney or Person markup on attorney bios that match the visible content. Bar admission details are included only when they are verified and current.',
        },
        {
          label: 'Lead response time tracking',
          detail:
            'A timestamp for first contact on every form, call and chat lead, pushed into the CRM. This gives you a measurable response time per office and per shift rather than an estimate.',
        },
      ],
    },
    schemaTypes: ['LegalService', 'Attorney', 'LocalBusiness', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'car accident lawyer near me',
      'personal injury attorney free consultation',
      'truck accident lawyer',
      'slip and fall lawyer',
      'how much does a personal injury lawyer cost',
      'workplace injury attorney',
      'motorcycle accident lawyer near me',
      'do i need a lawyer after a car accident',
    ],
    journey: [
      {
        stage: 'Searches after an injury',
        t: 'Finds the firm on a local result or ad',
        d: 'The person searches the injury type and city. The local profile, the practice page and the ad copy all describe the same case type, so the match feels clear.',
      },
      {
        stage: 'Lands on a clear page',
        t: 'Sees how to reach a person',
        d: 'The mobile page shows the call button, the intake form and a plain statement of what happens next. Nothing on the page promises a result.',
      },
      {
        stage: 'Makes first contact',
        t: 'Gets an answer, not a voicemail',
        d: 'A call is answered by staff or routed to a qualified after-hours process. A form or chat gets a confirmation and a named follow-up time.',
      },
      {
        stage: 'Intake and follow-up',
        t: 'Tracked from first touch to signed case',
        d: 'Each lead carries its source and response time into the CRM. The firm can see which campaigns produce signed matters and adjust spend from that data.',
      },
    ],
    calculator: {
      leadLabel: 'Case inquiries per month',
      valueLabel: 'Average fee per case',
      defaultLeads: 40,
      defaultCloseRate: 15,
      defaultValue: 4000,
    },
    pullQuote:
      'In injury work, the firm that answers first is often the firm that gets the case. Speed is not a marketing trick, it is part of the service.',
    faqs: [
      {
        q: 'Can you guarantee case results or rankings?',
        a: 'No. We cannot guarantee rankings, case results or lead volume, and we would not sell you a site that promised them. What we can do is show you the work, the tracking and the monthly numbers so you can judge it yourself.',
      },
      {
        q: 'Do you write our advertising claims?',
        a: 'We write and edit copy for the firm, but your attorneys and your state bar rules decide what can run. Fee statements, results language and comparisons all need a review against your state’s advertising rules. Check your state bar rules, and have your ethics counsel sign off on anything sensitive.',
      },
      {
        q: 'Does an AI intake assistant give legal advice?',
        a: 'It should not. We set the assistant up to collect basic facts, explain next steps and route urgent matters to a person. The scripts are written with your attorneys, and the assistant identifies itself so the caller knows what they are speaking with.',
      },
      {
        q: 'How do you measure whether the marketing works?',
        a: 'Each call, form and chat is tagged with its source and logged in your CRM or intake software. We track response time, qualified intakes and signed cases, not only traffic. The reports show which campaigns produce cases, and which only produce clicks.',
      },
      {
        q: 'Do I need to change our whole website?',
        a: 'Not always. We start with an audit of the site, the local profiles and the tracking. Often the first changes are the practice pages, the mobile call path and the tracking setup. A full rebuild is only recommended when the current site cannot support those changes.',
      },
    ],
    related: ['law-firms', 'criminal-defense-law', 'family-law'],
  },
  {
    slug: 'family-law',
    name: 'Family Law',
    navLabel: 'Family law',
    serviceName: 'Family law marketing',
    group: 'legal',
    layout: 'split',
    accent: 'green',
    metaTitle: 'Family Law Marketing: Matter Pages, Ads and Intake',
    metaDescription:
      'We write county pages, put ads behind pages drawing calls, and track each inquiry in your CRM. Facts stay accurate so Claude and Gemini can describe the firm.',
    eyebrow: 'Family law firms',
    h1: 'Matter pages and discreet intake for divorce and custody searchers',
    lead: 'Someone going through a separation reads slowly and decides carefully. The pages already bringing consultations get the ad budget, while we write plain county pages, track each inquiry in your CRM, and firm facts stay consistent across county pages, so an assistant asked for a family lawyer has a clear firm profile to cite.',
    buyerContext:
      'People looking for family law help often search in the middle of a separation, a custody dispute or a support question. Searches tend to be specific, such as "divorce lawyer in [city]" or "child custody attorney near me", and many visitors are on a shared phone or computer. They are reading slowly and deciding whether they feel safe contacting a firm.',
    painPoints: [
      {
        t: 'Visitors do not know what the firm handles',
        d: 'Divorce, custody, support, modification and mediation are different matters. A single generic services page makes it hard for someone to see whether the firm can help with their situation.',
      },
      {
        t: 'Sensitive details entered into the wrong place',
        d: 'Long intake forms that ask for finances, abuse history or children’s details on a public page create privacy and security risk. The form should collect only what is needed to make first contact.',
      },
      {
        t: 'Reviews and client stories that do not fit the rules',
        d: 'Family law clients often want privacy, so case stories and testimonials need extra care. Anything published must meet your state bar rules and your client confidentiality obligations.',
      },
      {
        t: 'Local search that is hard to win without real presence',
        d: 'Competition in larger metros is heavy. Firms that try to rank for every suburb with thin pages usually lose to firms with a clear local footprint and well-organized practice content.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Pages for each matter type and each county you serve',
        d: 'We plan separate pages for divorce, custody, child support, spousal support, modification and mediation. Local pages cover the courts and counties where the firm actually practices, with content written for that area.',
      },
      {
        service: 'geo',
        t: 'Clear answers that AI assistants can quote accurately',
        d: 'People ask ChatGPT, Perplexity and Google AI Overviews questions such as "what happens in a custody hearing". We write plain, accurate explainers that cite the firm’s own pages, so the answer points back to the firm when it is correct.',
      },
      {
        service: 'aeo',
        t: 'FAQ content built around real questions',
        d: 'We organize questions people actually ask, such as how long a divorce takes or whether a parent can move, into structured Q&A. The content is reviewed by attorneys before publishing, and no answer is written to promise an outcome.',
      },
      {
        service: 'web-design-and-build',
        t: 'A calm site with a discreet contact path',
        d: 'The site uses plain language, clear navigation and a contact form that asks for first name, a phone number and a short note. Nothing requires the visitor to disclose details on a public page.',
      },
      {
        service: 'google-business-profile',
        t: 'Accurate local listings for each office',
        d: 'Each office has a complete profile with the correct categories, hours and service areas. Review requests are managed by your team, and responses avoid discussing any client matter.',
      },
      {
        service: 'ai-systems',
        t: 'Intake that asks for less and routes faster',
        d: 'An AI chat or voice assistant can take a name, a callback number and the matter type, then hand off to a person. It does not ask for financial records or case details, and it tells the caller that its replies are not legal advice.',
      },
    ],
    technical: {
      heading: 'Privacy-aware architecture and local search',
      intro:
        'Family law sites carry more privacy risk than most. These are the technical decisions that protect the visitor and keep the firm findable.',
      items: [
        {
          label: 'Minimal intake fields',
          detail:
            'Public forms collect name, callback number, email and matter type. Financial and children’s details are not collected on the web. Form submissions go to the CRM over an encrypted connection, and access is limited to named staff.',
        },
        {
          label: 'Matter and county URL structure',
          detail:
            'Pages such as /child-custody-lawyer/[county]/ with unique content for each county. Internal links connect each matter page to its county hub and to the main practice page. Duplicate pages with swapped city names are not published.',
        },
        {
          label: 'Analytics without sensitive page data',
          detail:
            'Analytics events record page category and form submission status, not the text a visitor typed. Session replay and form field capture are turned off on pages that discuss legal matters.',
        },
        {
          label: 'Consent banner and consent mode',
          detail:
            'A cookie banner with a decline option that is as easy to use as accept. Google Consent Mode v2 is set so ad and analytics tags respond to the visitor’s choice.',
        },
        {
          label: 'Local business and attorney schema',
          detail:
            'LegalService and LocalBusiness markup for each office, with Person markup on attorney pages that matches the visible bios. Schema is validated in the Rich Results Test before release.',
        },
        {
          label: 'Practice page speed',
          detail:
            'The targets for practice pages are Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile. Practice pages are text-first with no heavy video on the initial load.',
        },
      ],
    },
    schemaTypes: ['LegalService', 'Attorney', 'LocalBusiness', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'divorce lawyer near me',
      'child custody attorney',
      'how long does a divorce take',
      'child support modification lawyer',
      'family law mediation attorney',
      'spousal support lawyer consultation',
      'can i move out of state with my child',
    ],
    journey: [
      {
        stage: 'Searches privately',
        t: 'Finds a page that matches the situation',
        d: 'The visitor finds a matter page or county page that explains the process in plain language. The page does not require any personal details to read.',
      },
      {
        stage: 'Reads and decides',
        t: 'Learns what happens next',
        d: 'The page explains the first consultation, what to bring and how the firm handles confidential information. The visitor can leave at any point without submitting anything.',
      },
      {
        stage: 'Makes first contact',
        t: 'Shares only what is needed',
        d: 'A short form or a call connects them to a person. Nothing sensitive is asked for on the first contact, and the response time is tracked.',
      },
      {
        stage: 'Consultation',
        t: 'Handled by the firm, with clear records',
        d: 'The intake record carries the source and status, and the firm decides what to collect next under its own confidentiality practices.',
      },
    ],
    calculator: {
      leadLabel: 'Case inquiries per month',
      valueLabel: 'Average fee per case',
      defaultLeads: 30,
      defaultCloseRate: 20,
      defaultValue: 3500,
    },
    pullQuote:
      'A family law page should read like a careful attorney would talk. If it sounds like an ad for a quick win, people in a hard situation will notice and leave.',
    faqs: [
      {
        q: 'Can our client stories or reviews be used in marketing?',
        a: 'Only with clear consent, and only where your state bar rules allow it. Family law clients often want anonymity, so we default to no client stories. Check your state bar rules and your confidentiality practice before using any testimonial.',
      },
      {
        q: 'Are you giving legal advice with the content?',
        a: 'No. The content explains general processes and terms. Your attorneys review everything before it is published, and each page should make clear that reading it does not create an attorney-client relationship.',
      },
      {
        q: 'Will you collect detailed information through the website?',
        a: 'We recommend against it. The public forms collect contact details and the matter type. Detailed information belongs in a secure, firm-controlled consultation process, not a marketing form.',
      },
      {
        q: 'Can you target a specific county or court area?',
        a: 'Yes, through county-specific pages and local profiles, and through paid search location targeting where your firm practices. The pages are written for the local courts and processes, not copied across the map.',
      },
      {
        q: 'What should we check before launching a new site?',
        a: 'Review the matter content with your attorneys, confirm the intake fields with your privacy practices, test the forms and call tracking on a phone, and check the consent banner. We can walk your team through each step.',
      },
    ],
    related: ['criminal-defense-law', 'personal-injury-law', 'law-firms'],
  },
  {
    slug: 'criminal-defense-law',
    name: 'Criminal Defense',
    navLabel: 'Criminal defense',
    serviceName: 'Criminal defense marketing',
    group: 'legal',
    layout: 'cinematic',
    accent: 'blue',
    metaTitle: 'Criminal Defense Marketing: Offense Pages, Ads and Intake',
    metaDescription:
      'We build offense pages, put ads behind pages drawing consultations, and add missed-call replies to your CRM. AI tools can describe your practice accurately.',
    eyebrow: 'Criminal defense firms',
    h1: 'Criminal defense marketing for the arrest call that cannot wait',
    lead: 'A family member facing an arrest searches late and calls whichever firm replies first. Budget goes to offense pages already drawing consultations, missed-call text-back and a CRM record keep every lead moving, and we keep firm facts consistent so AI assistants can find you when someone asks for a lawyer.',
    buyerContext:
      'Criminal defense searches are urgent and often specific, such as "DUI lawyer near me" or "federal drug charge attorney" with a county name added. Many searches happen after hours or on weekends, and the person searching may be a family member rather than the defendant. The first firm that answers usually gets the consultation.',
    painPoints: [
      {
        t: 'Urgent calls at the wrong hour',
        d: 'Arrests and arraignments do not follow business hours. If the only path is a voicemail, the person calls the next firm on the list.',
      },
      {
        t: 'Pages that blur offense types',
        d: 'DUI, drug, theft, domestic and federal matters have different processes and different sentencing rules. A single page for all of them ranks poorly and confuses the visitor.',
      },
      {
        t: 'Paid clicks that cannot be matched to intake',
        d: 'Without call tracking and a clear outcome for each lead, the firm cannot tell whether its ads produce consultations or only calls from people whose matter the firm does not handle.',
      },
      {
        t: 'Claims about outcomes that are hard to support',
        d: 'Words such as "guaranteed dismissal" or "we always win" create bar and consumer risk. Accurate, measured language is both safer and more credible.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Offense-type pages for each court area',
        d: 'We plan separate pages for DUI, drug offenses, theft, assault, domestic matters and federal charges, with county pages only where the firm appears in those courts. Each page explains the process without promising a result.',
      },
      {
        service: 'paid-ads',
        t: 'Search campaigns split by offense and county',
        d: 'Google Ads campaigns are organized by offense type and county, with call extensions and tracked calls. Negative keywords filter out searches for free advice, DIY forms and unrelated practice areas.',
      },
      {
        service: 'google-business-profile',
        t: 'Local listings for each office and courthouse area',
        d: 'Each office profile lists the correct categories and service areas, with hours that match the phone routing. Review management is run by staff and avoids discussing any matter.',
      },
      {
        service: 'ai-systems',
        t: 'After-hours intake that routes urgent calls',
        d: 'An AI voice or chat assistant answers after hours, captures the name, callback number, county and whether someone is in custody, then routes urgent cases to on-call staff. It does not give legal advice, and it says so.',
      },
      {
        service: 'automation',
        t: 'Follow-up that starts within minutes',
        d: 'When a lead comes in, an automated text or email confirms the call-back time, and a task goes to the right attorney. If no one responds within an agreed window, the lead escalates to a backup contact.',
      },
      {
        service: 'web-design-and-build',
        t: 'A fast mobile site with a call button at the top',
        d: 'The phone number and a short intake form sit at the top of every page. Pages are light enough to load quickly on a cellular connection, which is how many urgent searches happen.',
      },
    ],
    technical: {
      heading: 'Urgent-intake architecture and compliance',
      intro:
        'The technical plan focuses on speed of response and clean measurement. Each item is checkable in the site source, the ad account or the CRM.',
      items: [
        {
          label: 'Offense and county URL structure',
          detail:
            'Paths such as /dui-lawyer/[county]/ with a unique H1, title and intro for each combination that the firm truly serves. Internal links connect each county page to the offense hub and to the main practice page. Pages without real content are not published.',
        },
        {
          label: 'After-hours call routing',
          detail:
            'Tracking numbers route to a live line during business hours and to an after-hours intake flow outside them. The routing rules are documented and tested each month, and the call log shows which path each call took.',
        },
        {
          label: 'Phone button and mobile speed',
          detail:
            'We aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile, and we check the results in Search Console field data. The phone button has a fixed position so it does not shift the layout as the page loads.',
        },
        {
          label: 'Conversion tracking and consent',
          detail:
            'Calls longer than an agreed duration, form submissions and intake completions are tracked as separate events. Google Consent Mode v2 is configured for ad conversion modeling, and the consent banner is tested on mobile.',
        },
        {
          label: 'Attorney and firm markup',
          detail:
            'LegalService and LocalBusiness schema on office pages, and Attorney markup on bios that match the page content. Bar admission details are included only when verified.',
        },
        {
          label: 'Call recording notices',
          detail:
            'Where recording a call requires notice, the after-hours flow and the tracking numbers play or show the required notice. Your attorneys confirm the wording for your state.',
        },
      ],
    },
    schemaTypes: ['LegalService', 'Attorney', 'LocalBusiness', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'dui lawyer near me',
      'criminal defense attorney free consultation',
      'federal drug charge lawyer',
      'what to do after being arrested',
      'domestic violence defense lawyer',
      'expungement lawyer near me',
      'theft charge attorney',
    ],
    journey: [
      {
        stage: 'Urgent search',
        t: 'Finds a match for the charge and county',
        d: 'The person searches the offense and the county. The ad, the local profile and the page all describe the same practice area, so the match is clear within seconds.',
      },
      {
        stage: 'Makes contact',
        t: 'Reaches a person or a clear next step',
        d: 'A call during business hours reaches staff. After hours, the call is handled by the intake assistant, which captures the basics and confirms a call-back time.',
      },
      {
        stage: 'Triage',
        t: 'Urgent matters move first',
        d: 'Custody status, court dates and deadlines are flagged for the attorney on duty. The routing rules are set by the firm, not by the marketing agency.',
      },
      {
        stage: 'Consultation',
        t: 'Tracked from search to consultation',
        d: 'Each lead keeps its source, response time and outcome in the CRM, so the firm can see which offense pages and campaigns produce consultations.',
      },
    ],
    calculator: {
      leadLabel: 'Case inquiries per month',
      valueLabel: 'Average fee per case',
      defaultLeads: 35,
      defaultCloseRate: 25,
      defaultValue: 2500,
    },
    pullQuote:
      'The first call from someone facing charges is rarely a marketing moment. It is a moment of need, and the firm that handles it well earns the right to help.',
    faqs: [
      {
        q: 'Can you promise dismissals or favorable outcomes?',
        a: 'No, and the site should not either. Outcome claims are risky under state bar rules and they are not something a marketing agency can judge. The pages describe the process and the firm’s experience in accurate terms.',
      },
      {
        q: 'How does after-hours intake work without giving advice?',
        a: 'The assistant collects contact details, the county, the charge type and whether there is a court date or custody issue. It explains that it cannot give legal advice and that a person will follow up. The script is written with the attorneys.',
      },
      {
        q: 'Do we need to label our ads with attorney advertising notices?',
        a: 'Some states require labels or disclaimers on advertising. Check your state bar rules for the wording and placement that apply to your firm, and have your ethics counsel review the ad copy before it runs.',
      },
      {
        q: 'Can we target specific courts or counties?',
        a: 'Yes, through location targeting in paid search and through county pages where the firm actually appears. Pages for courts the firm does not practice in are not created, since they would be inaccurate.',
      },
      {
        q: 'How quickly can you launch the intake changes?',
        a: 'The phone routing and tracking can often be set up in a few days once the scripts are approved. The site and page work usually takes longer, and we would rather launch the core pages carefully than rush the whole build.',
      },
    ],
    related: ['personal-injury-law', 'family-law', 'law-firms'],
  },
  {
    slug: 'law-firms',
    name: 'Law Firm',
    navLabel: 'Law firms',
    serviceName: 'Law firm marketing',
    group: 'legal',
    layout: 'dashboard',
    accent: 'violet',
    metaTitle: 'Law Firm Marketing: Practice Pages, Ads and Intake CRM',
    metaDescription:
      'We build practice hubs and attorney pages, put ads behind pages drawing matters, and route intake into your CRM. AI tools can describe each attorney accurately.',
    eyebrow: 'Multi-practice law firms',
    h1: 'Practice pages and tracked intake for clients who search by problem',
    lead: 'One page for every practice leaves visitors guessing which attorney fits. Ad spend follows the practice pages already bringing matters, each intake lands in your CRM with alerts, and firm facts stay accurate across pages, so a client asking an assistant who handles their problem has the right attorney listed.',
    buyerContext:
      'Law firm buyers search by practice area and location, and increasingly ask AI assistants for recommendations. Clients also check attorney bios, office pages and reviews before calling. A firm with several practices needs each area to stand on its own while the firm as a whole stays easy to understand.',
    painPoints: [
      {
        t: 'One site that tries to cover every practice at once',
        d: 'Practice areas are often squeezed onto a single page with a short paragraph each. Visitors and search engines cannot tell which attorney handles what, so the firm loses matters it could win.',
      },
      {
        t: 'Attorney bios that do not show expertise',
        d: 'Bios that list a generic bar admission and a stock photo do little for trust. Bios that show experience, practice focus and published work are more useful to both people and search engines.',
      },
      {
        t: 'Intake spread across inboxes and phones',
        d: 'Forms go to one inbox, calls go to a front desk and chats go nowhere. Without one pipeline, no one knows how long leads wait or which source produced a signed matter.',
      },
      {
        t: 'Marketing that is hard to measure against revenue',
        d: 'Traffic reports do not show which practice area brings in clients. A firm needs practice-level tracking tied to the intake outcome before it can decide where to invest.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Practice hubs with supporting pages underneath',
        d: 'Each practice gets a hub page and supporting pages for the matters it covers. Internal links connect each attorney to the pages they work on, so authority flows to the practice that needs it.',
      },
      {
        service: 'geo',
        t: 'Content that AI assistants can cite accurately',
        d: 'Firm and practice pages are written in plain, factual language so ChatGPT, Perplexity and Google AI Overviews can describe the firm correctly. We check how the firm appears in those answers over time and update pages where the description is wrong.',
      },
      {
        service: 'aeo',
        t: 'Structured Q&A on practice and process pages',
        d: 'Common questions about cost structure, timelines and what to bring to a consultation are answered in short, structured blocks. These suit featured snippets and voice search, and they are reviewed by attorneys before publishing.',
      },
      {
        service: 'google-business-profile',
        t: 'Profiles for each office and each core practice',
        d: 'Every office has an accurate profile with correct categories and hours. Review requests are handled by staff, and responses stay factual and within the firm’s advertising rules.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'One pipeline from form, call and chat to signed matter',
        d: 'We connect the website, phone tracking and chat to your CRM or intake software, with the source and practice area recorded on every lead. The integration uses the tools your firm already has, and we do not claim partner status with any vendor.',
      },
      {
        service: 'automation',
        t: 'Lead alerts, reminders and reporting',
        d: 'New leads trigger alerts to the right intake owner, with reminders if no response is logged within an agreed window. A monthly report shows lead volume, response time and conversions by practice area.',
      },
      {
        service: 'social-media-content',
        t: 'Attorney-led content on a steady schedule',
        d: 'Short articles and posts written by attorneys, reviewed for accuracy and for the firm’s advertising rules. The goal is credibility with referral sources and clients, not volume.',
      },
    ],
    technical: {
      heading: 'Site structure, attorney schema and intake tracking',
      intro:
        'Multi-practice sites need more structure than single-practice sites. The items below are what keep the firm legible to search engines, AI assistants and the intake team.',
      items: [
        {
          label: 'Practice and attorney URL structure',
          detail:
            'Hubs such as /practice-areas/[practice]/ with supporting pages and attorney profiles at /attorneys/[name]/. Each attorney page links to the practices they work in, and each practice links back to its attorneys. Breadcrumbs reflect the same path.',
        },
        {
          label: 'Attorney and firm schema',
          detail:
            'LegalService on the firm, LocalBusiness on each office and Person or Attorney on attorney profiles. Markup mirrors the visible content, and fields such as bar admissions are included only after verification.',
        },
        {
          label: 'Intake source tracking',
          detail:
            'Each form, call and chat carries a source, practice area and landing page into the CRM. UTM parameters are captured on the first visit and kept with the lead record, so the firm can attribute matters to channels.',
        },
        {
          label: 'Attorney page speed',
          detail:
            'Attorney pages target Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile. Attorney photos are sized and compressed, and the practice index loads without heavy scripts.',
        },
        {
          label: 'Consent and analytics configuration',
          detail:
            'Cookie consent with an equal decline option, and Google Consent Mode v2 for analytics and ad tags. Events are named consistently across practice pages so reports compare fairly.',
        },
        {
          label: 'Sitemap and crawl hygiene',
          detail:
            'XML sitemaps split by section, canonical tags on every page, and redirects mapped for any retired practice URLs. Search Console is checked for indexing issues after each release.',
        },
      ],
    },
    schemaTypes: ['LegalService', 'Attorney', 'LocalBusiness', 'Person', 'Organization', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'estate planning attorney near me',
      'business lawyer for small companies',
      'employment law firm',
      'real estate attorney consultation',
      'how much does a business attorney cost',
      'best law firm for contract disputes',
      'immigration lawyer near me',
    ],
    journey: [
      {
        stage: 'Searches by need',
        t: 'Finds the right practice page',
        d: 'The visitor searches a practice area or a problem. The practice hub and its supporting pages answer the question and show which attorneys handle it.',
      },
      {
        stage: 'Checks the attorney',
        t: 'Reads a bio that shows real focus',
        d: 'The attorney profile lists practice focus, offices and relevant published work. Bar details are shown only where verified, and the page links to the practice pages the attorney works in.',
      },
      {
        stage: 'Makes contact',
        t: 'Reaches the right intake owner',
        d: 'The form, call or chat routes to the intake owner for that practice. The lead is logged with its source and the time it arrived.',
      },
      {
        stage: 'Matter opened',
        t: 'Measured back to the channel',
        d: 'When a matter opens, the firm records the practice and source. The reporting shows which practices and channels bring in matters, not just visits.',
      },
    ],
    calculator: {
      leadLabel: 'Case inquiries per month',
      valueLabel: 'Average fee per case',
      defaultLeads: 50,
      defaultCloseRate: 18,
      defaultValue: 5000,
    },
    pullQuote:
      'A law firm website should make it obvious which attorney to call for which problem. If a visitor has to guess, the firm has already lost a fair share of matters.',
    faqs: [
      {
        q: 'Will you write attorney bios and practice pages?',
        a: 'We draft them from interviews and your existing material, and the attorneys approve every word. Bios should state only facts the attorney can confirm, such as bar admissions, education and practice focus.',
      },
      {
        q: 'Does GEO mean we can control what AI assistants say?',
        a: 'No one can fully control that. What we can do is make the firm’s pages accurate, clearly structured and easy to cite, then check how the firm is described over time and fix the sources that are wrong.',
      },
      {
        q: 'Do you integrate with our intake software?',
        a: 'We can connect the website, forms, call tracking and chat to the intake software or CRM your firm already uses, using its available integration methods. We will tell you up front if a connection needs a custom build or a vendor feature you do not have.',
      },
      {
        q: 'How do we handle reviews and testimonials?',
        a: 'Reviews should be requested and answered by staff, with responses that never discuss a client matter. Testimonials on the site must meet your state bar rules. Check those rules before publishing any review or client story.',
      },
      {
        q: 'What does a typical first step look like?',
        a: 'An audit of the site, the attorney profiles, the local listings and the intake path. You get a clear list of what to fix first. Nothing is changed until your team agrees on the priorities.',
      },
    ],
    related: ['personal-injury-law', 'criminal-defense-law', 'professional-services'],
  },
  {
    slug: 'financial-services',
    name: 'Financial Services',
    navLabel: 'Financial services',
    serviceName: 'Financial services marketing',
    group: 'b2b-services',
    layout: 'editorial',
    accent: 'green',
    metaTitle: 'Financial Services Marketing: Content, Ads and CRM',
    metaDescription:
      'We build service pages, run ads behind pages drawing requests, and add CRM follow-up inside your compliance review. AI assistants can describe your services.',
    eyebrow: 'Advisory and wealth firms',
    h1: 'Review-ready content and follow-up for prospects who compare advisors',
    lead: 'Advisory clients research for weeks, and every page and ad has to clear your review first. Consultation requests get tracked in your CRM with consent-aware follow-up, the service pages already drawing requests get the budget, and we keep advisor details consistent so AI assistants can describe your services accurately when prospects ask for an advisor.',
    buyerContext:
      'People searching for financial help tend to look for a specific need, such as retirement planning, business succession or tax-aware investing, and often compare a few firms before booking. Those searches are commercially valuable and heavily regulated, so the wording, disclosures and approval records matter as much as the design.',
    painPoints: [
      {
        t: 'Content that needs a review step nobody has defined',
        d: 'Without a written approval process, marketing ships before compliance sees it. That creates risk for the firm and slows every campaign down when someone finally asks for a review.',
      },
      {
        t: 'Testimonials and performance claims that are hard to support',
        d: 'Client quotes, ratings and performance figures carry specific conditions under the SEC Marketing Rule and FINRA rules. Many firms publish them without the disclosures those rules require.',
      },
      {
        t: 'Paid search that is slow to clear platform checks',
        d: 'Google Ads applies verification and policy checks to many financial products and services, depending on the market and product. Campaigns can stall if the advertiser and landing pages are not ready.',
      },
      {
        t: 'Leads that do not match what the firm offers',
        d: 'Broad keywords bring in people with small balances or unrelated needs. Without clear qualifying copy and tracking, the sales team spends time on calls that never convert.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Pages for each service line, written for review',
        d: 'We plan pages for planning, investment management, retirement and business services, each with its own headings and disclosures. Drafts go through the approval workflow before publishing, and changes are logged.',
      },
      {
        service: 'geo',
        t: 'Accurate explanations AI assistants can use',
        d: 'Educational content explains how financial concepts work in general terms, with clear links to the firm’s own disclosures. The goal is accurate citations, not promotional claims that the firm would have to defend.',
      },
      {
        service: 'paid-ads',
        t: 'Search and social campaigns that match the services offered',
        d: 'Google Ads campaigns target specific service lines with qualifying landing pages. Meta campaigns are used where the firm’s compliance team has approved the audience and the copy. Platform verification steps are planned before launch.',
      },
      {
        service: 'social-media-content',
        t: 'Educational posts on a compliance-approved calendar',
        d: 'Posts are written in plain language, scheduled through an approval calendar and archived. The firm’s compliance team approves each post type in advance, so the content stays consistent with its disclosures.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Consultation requests tracked into the CRM',
        d: 'Forms and calls feed the firm’s CRM with source, service line and consent status recorded. We set up fields and stages so the advisory team can see where each prospect stands without guessing.',
      },
      {
        service: 'automation',
        t: 'Follow-up sequences that respect consent',
        d: 'Email and text follow-up only goes to people who opted in, and each message uses approved templates. Unsubscribe and opt-out handling is tested before any sequence launches.',
      },
      {
        service: 'web-design-and-build',
        t: 'A site with disclosures in the right places',
        d: 'Required disclosure links are placed where the compliance team specifies, and the consultation form explains what happens next. The layout is tested on mobile, where many prospects read the firm’s pages.',
      },
    ],
    technical: {
      heading: 'Compliance workflow, tracking and platform readiness',
      intro:
        'The technical work supports the compliance process rather than replacing it. Each item is something your compliance team can review and approve.',
      items: [
        {
          label: 'Approval workflow and records',
          detail:
            'Every page, ad and email has a version history, an approver and a publish date. Approved copy is stored with its disclosures, so the firm can show what was published and when, if a review asks.',
        },
        {
          label: 'FINRA Rule 2210 and SEC Marketing Rule review points',
          detail:
            'Copy is checked against FINRA Rule 2210 for broker-dealer communications and against the SEC Marketing Rule for investment advisers, including testimonial, endorsement and performance conditions. These checks are performed with your compliance team, not in place of them.',
        },
        {
          label: 'Google Ads readiness',
          detail:
            'Advertiser verification and financial services policy requirements are checked before launch. Landing pages include the disclosures expected for the ad, and the account is set up with the verification steps that apply in each market.',
        },
        {
          label: 'Consent-aware tracking',
          detail:
            'Google Consent Mode v2 is configured, and tracking pixels are loaded only after the visitor makes a choice. Form events record consent status, so the CRM does not send messages to people who have not opted in.',
        },
        {
          label: 'Schema for firm and advisors',
          detail:
            'FinancialService or ProfessionalService markup on the firm, and Person markup on advisor pages that match visible bios. Credentials are listed only where the firm can verify them.',
        },
        {
          label: 'Speed and disclosure text',
          detail:
            'The speed targets are Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile. Disclosure text is rendered in the page HTML, not loaded in a script, so crawlers and reviewers see the same content.',
        },
      ],
    },
    schemaTypes: ['FinancialService', 'ProfessionalService', 'Organization', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'financial advisor for retirement planning',
      'fee only financial planner near me',
      'business succession planning advisor',
      'wealth management for small business owners',
      'tax efficient investing advisor',
      'how to choose a financial advisor',
    ],
    journey: [
      {
        stage: 'Researches a need',
        t: 'Finds an educational page',
        d: 'The prospect reads a page that explains a planning topic in plain language. The page links to the firm’s disclosures and to a consultation request, without pressure to act.',
      },
      {
        stage: 'Compares firms',
        t: 'Reviews the advisor and services',
        d: 'Advisor pages describe credentials that can be verified, service lines and how the firm is compensated, as your compliance team approves.',
      },
      {
        stage: 'Requests a consultation',
        t: 'Shares contact and consent',
        d: 'The form collects contact details and consent status. Nothing sensitive is requested before the consultation, and the response time is logged.',
      },
      {
        stage: 'Consultation',
        t: 'Tracked from first click to meeting',
        d: 'The CRM records the source, service line and outcome, so the firm can see which channels produce consultations that fit its services.',
      },
    ],
    calculator: {
      leadLabel: 'Qualified consultations per month',
      valueLabel: 'Average first-year client value',
      defaultLeads: 25,
      defaultCloseRate: 20,
      defaultValue: 6000,
    },
    pullQuote:
      'In financial marketing, the review step is part of the product. A campaign that ships fast and gets pulled a week later costs more than one that waits for approval.',
    faqs: [
      {
        q: 'Can we show client testimonials or performance numbers on the site?',
        a: 'Only if your compliance team confirms that the testimonial or performance presentation meets the SEC Marketing Rule or FINRA Rule 2210 conditions that apply to your firm. Work with your compliance team before publishing either one.',
      },
      {
        q: 'Do you handle compliance approval?',
        a: 'No. We build the workflow, the version history and the copy structure so approval is easier to run. Your compliance team owns the decisions. We can prepare drafts and flag points for review, but we do not give compliance or investment advice.',
      },
      {
        q: 'Will paid ads be approved by Google?',
        a: 'Approval depends on the advertiser, the product, the market and the landing pages, and Google’s requirements change. We plan for verification steps before launch, but we cannot promise an approval timeline. Check Google’s current financial services policies for your market.',
      },
      {
        q: 'Can you run social media for the firm?',
        a: 'Yes, with a content calendar that compliance approves in advance. Posts that give specific financial guidance or reference performance need extra review, and some platforms have their own rules for financial content.',
      },
      {
        q: 'Is AI search visibility a priority for a financial firm?',
        a: 'It can be, but accuracy comes first. Educational pages that explain concepts clearly are easier for AI assistants to cite correctly. We would not publish content that makes claims the firm cannot back up, whatever the search results look like.',
      },
    ],
    related: ['professional-services', 'law-firms', 'software'],
  },
  {
    slug: 'professional-services',
    name: 'Professional Services',
    navLabel: 'Professional services',
    serviceName: 'Professional services marketing',
    group: 'b2b-services',
    layout: 'journey',
    accent: 'amber',
    metaTitle: 'Professional Services Marketing: Expertise and Referrals',
    metaDescription:
      'We build expertise pages and case studies, put ads behind pages drawing inquiries, and add CRM referral nurture. AI tools can describe your firm accurately.',
    eyebrow: 'Accounting, consulting and engineering firms',
    h1: 'Be the name partners refer: expertise pages and referral follow-up',
    lead: 'Referrals decide who gets hired, so your site must back up the people who send buyers. Ad budget goes behind the expertise pages and case studies already drawing inquiries, while we connect every lead to a CRM with referral nurture and firm details stay consistent in every listing, so an assistant asked about the firm has the same facts to weigh.',
    buyerContext:
      'B2B buyers at professional services firms often search for a specific problem, such as "outsourced bookkeeping for construction companies" or "fractional CFO for SaaS". They check the firm’s people, its work and its approach before they reach out, and many of them first hear about the firm from a referral. The site has to support both paths.',
    painPoints: [
      {
        t: 'Expertise that lives in people’s heads',
        d: 'Partners and senior staff know how they solve problems, but the website describes services in general terms. Buyers cannot see the depth, so they pick a firm that explains itself better.',
      },
      {
        t: 'Case studies that say little',
        d: 'Many firms publish case studies that describe a project without a problem, an approach or a clear result the client approved. Those pages do not help buyers decide and rarely rank.',
      },
      {
        t: 'Referral partners who forget the firm',
        d: 'Referrals depend on a steady flow of useful contact. Without a nurture process, referral partners see the firm only at renewal or year end.',
      },
      {
        t: 'Leads from many sources with no shared record',
        d: 'Inquiries arrive by email, LinkedIn messages and phone calls, and no one can see the whole picture. Follow-up depends on who checks the inbox first.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Service pages built around the buyer’s problem',
        d: 'We organize service pages around the problems buyers search for, with industry and size qualifiers where the firm has real work. Each page names the people who deliver it and links to relevant case studies.',
      },
      {
        service: 'aeo',
        t: 'Structured answers to the questions buyers ask',
        d: 'Questions such as what a fractional CFO does or how engineering inspections are scoped are answered in short, structured blocks. These suit featured snippets and voice search, and partners review each answer for accuracy.',
      },
      {
        service: 'geo',
        t: 'Expertise pages AI assistants can cite',
        d: 'Expertise pages state the firm’s approach, the industries it serves and the people behind the work in plain language. We check how the firm is described in AI answers and update sources that are wrong or out of date.',
      },
      {
        service: 'social-media-content',
        t: 'Partner-led posts that show the thinking',
        d: 'Partners share short, practical notes on problems they solve. The content is planned as a calendar, and each post links to a deeper page on the site for the reader who wants more.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'One record for every referral and inquiry',
        d: 'Inquiries, referrals and partner contacts go into one CRM with source, service line and owner recorded. The team can see what is open and who is responsible for each conversation.',
      },
      {
        service: 'automation',
        t: 'Referral nurture that runs on a schedule',
        d: 'Referral partners receive a scheduled cadence of useful updates, such as a short case note or an industry update, with a reminder for the account owner to call. Each step is logged in the CRM.',
      },
    ],
    technical: {
      heading: 'Expertise architecture, schema and referral tracking',
      intro:
        'The structure of a professional services site decides whether buyers and search engines understand the firm. These are the parts we build and can show you.',
      items: [
        {
          label: 'Case study architecture',
          detail:
            'Each case study follows the same structure: the client’s problem, the approach, the work delivered and the outcome the client has approved for publication. Case studies link to the service pages and the people involved. Projects without approved outcomes are described without invented numbers.',
        },
        {
          label: 'Person and ProfessionalService schema',
          detail:
            'ProfessionalService on the firm and Person on partner and expert pages, with fields that match the visible bios. Markup is validated before release, and it is kept in step with the page content.',
        },
        {
          label: 'Expertise and author bylines',
          detail:
            'Articles show the author, role and last-updated date. Author pages link to the articles they wrote, which helps readers and search engines see who stands behind the advice.',
        },
        {
          label: 'Referral source tracking',
          detail:
            'Referral links and contact forms carry the referrer name, partner code and page source into the CRM. Reports show which partners send inquiries that become engagements.',
        },
        {
          label: 'Team and service page speed',
          detail:
            'We hold team and service pages to Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile. Team photos are compressed and sized, and the service pages avoid heavy embeds.',
        },
        {
          label: 'Internal linking between services and cases',
          detail:
            'Each service page links to two or three relevant case studies and to the partner who leads that work. Case studies link back, so a reader can move from problem to proof to contact in a few clicks.',
        },
      ],
    },
    schemaTypes: ['ProfessionalService', 'Person', 'Organization', 'Article', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'outsourced bookkeeping for construction companies',
      'fractional cfo for saas startups',
      'management consulting for mid size manufacturers',
      'engineering inspection firm near me',
      'digital agency for b2b companies',
      'tax advisory for growing businesses',
    ],
    journey: [
      {
        stage: 'Finds the problem page',
        t: 'Reads about a specific need',
        d: 'The buyer finds a service page written around their problem, with a short explanation of how the firm approaches it and who leads the work.',
      },
      {
        stage: 'Checks the proof',
        t: 'Reviews a relevant case study',
        d: 'A case study shows the problem, the approach and the outcome the client approved. The buyer can see whether the firm has solved something similar.',
      },
      {
        stage: 'Gets in touch',
        t: 'Reaches the owner of the account',
        d: 'The inquiry is logged in the CRM with its source and routed to the owner. A referral arrives with the partner’s name attached, so the conversation starts with context.',
      },
      {
        stage: 'Stays in contact',
        t: 'Kept warm between engagements',
        d: 'Referral partners and past clients receive a scheduled cadence of useful notes. The team sees each touch in the CRM and can follow up at the right time.',
      },
    ],
    calculator: {
      leadLabel: 'Qualified consultations per month',
      valueLabel: 'Average first-year client value',
      defaultLeads: 15,
      defaultCloseRate: 30,
      defaultValue: 8000,
    },
    pullQuote:
      'Professional services are bought from people. The website’s job is to help a buyer meet the right person quickly, and to show that person’s work honestly.',
    faqs: [
      {
        q: 'Can you write our partners’ expertise pages?',
        a: 'We draft them from interviews and existing material, and each partner approves the final text. Bios and expertise pages should state only what the person can stand behind, such as their experience, credentials and the work they led.',
      },
      {
        q: 'How do we publish case studies if clients do not want to be named?',
        a: 'Many firms publish anonymized case studies that describe the industry and the problem without naming the client. Client approval is needed for any detail that could identify them, and confidentiality terms in your contracts come first.',
      },
      {
        q: 'Does schema markup help a professional services firm rank?',
        a: 'It helps search engines understand the firm, its people and its pages, but it is not a ranking guarantee. The markup has to match what is visible on the page, and it works best alongside clear content and a good user experience.',
      },
      {
        q: 'What is referral nurture, and is it worth setting up?',
        a: 'It is a scheduled set of useful touches for referral partners and past clients, such as a short note on a relevant change or a case summary. It is worth setting up when referrals are already a meaningful source of work, and it keeps the relationship active between projects.',
      },
      {
        q: 'Which channels do you manage for us?',
        a: 'We focus on the website, search, local listings, paid search where it fits, content, CRM setup and automation. Partner-led content can be planned and connected to the site, and your team decides how it is shared on each platform.',
      },
    ],
    related: ['financial-services', 'software', 'law-firms'],
  },
  {
    slug: 'software',
    name: 'Software',
    navLabel: 'Software & SaaS',
    serviceName: 'SaaS marketing',
    group: 'b2b-services',
    layout: 'dashboard',
    accent: 'blue',
    metaTitle: 'B2B Software Marketing: Integration Pages and Trials',
    metaDescription:
      'We build integration pages, put ads behind the ones driving trials, and send trial events to your CRM. AI tools can describe your product accurately.',
    eyebrow: 'Software and SaaS companies',
    h1: 'SaaS marketing for the buyer who compares for weeks before a trial',
    lead: 'Buyers compare integration and pricing pages for weeks before a trial. Ad budget goes behind the integration pages already driving trials, trial and demo events flow into your CRM and onboarding emails, and product facts stay consistent across pages, so a buyer asking an assistant to compare tools has accurate specifics to check.',
    buyerContext:
      'B2B software buyers search by job to be done, by integration and by alternative. They often start with comparison queries, then read documentation, then check pricing and security pages before requesting a demo or starting a trial. The path is long and mostly research-driven, so the site has to serve each step.',
    painPoints: [
      {
        t: 'Thin pages for integrations and alternatives',
        d: 'Many software sites have no pages for the integrations and competitors their buyers search for. Those searches go to review sites and directories, and the product gets described by someone else.',
      },
      {
        t: 'Signups that cannot be traced to a channel',
        d: 'Trial and demo events are often recorded as generic page views. Without product-led signup events in GA4 tied to source, the team cannot tell which campaigns produce activated users.',
      },
      {
        t: 'Paid search that targets the wrong accounts',
        d: 'Broad keywords bring in students, hobbyists and companies outside the ideal customer profile. Trial volume goes up while revenue stays flat.',
      },
      {
        t: 'Docs and marketing pages that live on separate sites',
        d: 'Documentation often sits on a subdomain with its own analytics and no link structure to the product pages. Search engines and buyers both lose the context of how the product works.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Integration, alternative and comparison pages',
        d: 'We plan pages for each integration the product supports, each alternative buyers compare against and the main use cases. Each page is built on real product detail, not a template with the name swapped out.',
      },
      {
        service: 'geo',
        t: 'Product facts AI assistants can cite correctly',
        d: 'Product, pricing and security pages are written with clear, factual statements that AI assistants can quote. We check how the product is described in AI answers and fix the sources that are wrong.',
      },
      {
        service: 'aeo',
        t: 'Structured answers for docs and comparison queries',
        d: 'Common questions, such as how a feature works or how it compares to a named tool, are answered in short structured blocks. These help with featured snippets and voice search and link to the full documentation.',
      },
      {
        service: 'paid-ads',
        t: 'ICP-based search campaigns with negative keyword lists',
        d: 'Google Ads campaigns are built around the ideal customer profile, with negative keyword lists that filter out students, hobbyists and unrelated queries. Meta is used for retargeting where it fits the product and the budget.',
      },
      {
        service: 'web-design-and-build',
        t: 'A signup path with a clear first step',
        d: 'The site has one primary action per page, a trial or demo request, and a short path from the pricing page to signup. Docs and marketing pages share navigation so the context carries across.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Trial and demo leads synced to the CRM',
        d: 'Signups and demo requests flow into HubSpot, GoHighLevel or the CRM your team already uses, with source, plan interest and activation status recorded. We configure the fields and stages, not the product logic.',
      },
      {
        service: 'automation',
        t: 'Onboarding and follow-up triggered by product events',
        d: 'Specific product events, such as completing setup or inviting a teammate, trigger onboarding emails or a sales task. The triggers are tested in staging before they go live.',
      },
    ],
    technical: {
      heading: 'Programmatic pages, schema and product analytics',
      intro:
        'Software sites reward structure and measurement. These are the technical pieces we set up and can show in the source, in Search Console and in GA4.',
      items: [
        {
          label: 'Programmatic integration and alternative pages',
          detail:
            'Templated pages for integrations and alternatives, but each one needs real unique content: setup steps, supported features and honest differences. Pages are generated only where the product genuinely supports the integration. Thin duplicates are not published.',
        },
        {
          label: 'Docs SEO structure',
          detail:
            'Documentation is kept on a path that links cleanly to the product and marketing pages, with breadcrumbs, a clear sitemap and canonical tags. Doc pages target specific how-to queries and link back to the relevant feature page.',
        },
        {
          label: 'SoftwareApplication and Organization schema',
          detail:
            'SoftwareApplication or WebApplication markup on product pages with the category, operating system and offer details that match the visible pricing. Organization markup on the homepage with consistent name, logo and profile links.',
        },
        {
          label: 'GA4 product-led signup events',
          detail:
            'Events for trial_start, demo_request and activation_step are sent to GA4 with source, campaign and plan parameters. Conversions are marked in GA4 and imported into Google Ads so bidding uses signups, not page views.',
        },
        {
          label: 'ICP-based paid search setup',
          detail:
            'Campaigns use account-level and job-title audiences where available, plus shared negative keyword lists. Landing pages match the ad’s use case, and conversion tracking is tested on both desktop and mobile before spend scales.',
        },
        {
          label: 'Signup page speed',
          detail:
            'On mobile and desktop, the signup page should meet Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, measured at the 75th percentile. Product screenshots are served in modern formats and sized, and the signup form loads without blocking the page.',
        },
        {
          label: 'Consent mode for analytics and ads',
          detail:
            'Google Consent Mode v2 is set for regions where it applies. Signup events record consent state, and the team can see how many conversions are modeled versus observed.',
        },
      ],
    },
    schemaTypes: ['SoftwareApplication', 'WebApplication', 'Organization', 'Article', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'project management software for agencies',
      'hubspot alternative for small teams',
      'slack integration for customer support',
      'crm for b2b sales teams',
      'best api monitoring tool',
      'software to track client approvals',
      'free trial b2b analytics tool',
    ],
    journey: [
      {
        stage: 'Compares options',
        t: 'Finds a comparison or integration page',
        d: 'The buyer searches a tool they already use or an alternative they know. The page explains the fit in specific terms, including where the product is not the best choice.',
      },
      {
        stage: 'Evaluates',
        t: 'Reads docs and pricing',
        d: 'Documentation and pricing pages answer setup and cost questions. Security and integration details are one click away, so the buyer does not need to ask sales for basics.',
      },
      {
        stage: 'Starts a trial or demo',
        t: 'Signs up with a tracked source',
        d: 'The signup event records source, campaign and plan interest. The CRM receives the lead with its context, and the onboarding flow starts.',
      },
      {
        stage: 'Activates',
        t: 'Measured by activation, not signups',
        d: 'Product events show whether the user completed setup. The team can compare channels on activated accounts, which is closer to revenue than raw signups.',
      },
    ],
    calculator: {
      leadLabel: 'Demo or trial signups per month',
      valueLabel: 'Average first-year contract value',
      defaultLeads: 60,
      defaultCloseRate: 10,
      defaultValue: 12000,
    },
    pullQuote:
      'A trial signup is not a win. The number we care about is how many of those accounts reach the first useful action, and which channel sent them.',
    faqs: [
      {
        q: 'Will programmatic pages hurt our rankings?',
        a: 'They can, if they are thin or duplicate. We build integration and alternative pages only where the product really supports the use case, and each page carries unique, accurate content. Pages that do not meet that bar are not published.',
      },
      {
        q: 'Do you write comparison pages about competitors?',
        a: 'Yes, but they should be accurate and fair. We check every claim against public sources and against your product team’s input. Comparisons that misstate a competitor create legal and trust problems, so we avoid them.',
      },
      {
        q: 'How do you track trial signups in GA4?',
        a: 'With events such as trial_start and demo_request, sent with source, campaign and plan parameters, and marked as conversions. We also set up the import into Google Ads so bidding can use signups. Your engineering team decides how the product sends the events.',
      },
      {
        q: 'Can you run paid search without wasting budget on the wrong accounts?',
        a: 'Yes. We build campaigns around your ideal customer profile, use negative keyword lists and test the landing pages against the ad’s use case. The budget moves toward the campaigns that produce activated accounts, not just clicks.',
      },
      {
        q: 'Should our docs live on the main domain?',
        a: 'Often it helps to keep docs on a path that links clearly to the product, but the right answer depends on your stack and how the docs are built. We can review the current setup and recommend a structure, then make the changes your engineers agree to.',
      },
    ],
    related: ['financial-services', 'professional-services', 'law-firms'],
  },
];
