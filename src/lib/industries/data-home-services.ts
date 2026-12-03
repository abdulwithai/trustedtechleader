import type { IndustryPage } from './types';

/* Home services and construction industry pages. Team voice. No invented results,
   statistics, prices or guarantees. Calculator defaults are illustrative examples only. */
export const HOME_SERVICES: IndustryPage[] = [
  {
    slug: 'roofing',
    name: 'Roofing',
    navLabel: 'Roofing',
    serviceName: 'Roofing marketing',
    group: 'home-services',
    layout: 'cinematic',
    accent: 'coral',
    metaTitle: 'Roofing Marketing: Storm Calls, Ads and Job CRM',
    metaDescription:
      'We build leak and replacement pages, run call-tracked ads behind them and track each job in a CRM, so AI assistants can describe your crew when homeowners ask.',
    eyebrow: 'Roofing companies',
    h1: 'Be the roofer who answers first: content, ads and a CRM',
    lead: 'Roofing demand comes in storm bursts, so we build service and town pages useful in calm months. The pages already producing calls get the ad spend, each signed job is tracked in the CRM, review texts follow every close, and company details stay consistent everywhere, so a homeowner asking an assistant who to call after a storm has accurate facts in hand.',
    buyerContext:
      'Roofing buyers often search from a bad moment: water coming through the ceiling, a branch on the garage, or an insurance adjuster asking for a contractor. Those searches are local and urgent, and the companies that look credible on the first call tend to get the job. Replacement work starts with longer research, usually comparing a few roofers by city and material.',
    painPoints: [
      {
        t: 'Storm season floods the phone, then goes quiet',
        d: 'Hail and wind events bring a spike of calls, and the months between them look empty. Pages built only around storms leave you exposed when the weather is calm.',
      },
      {
        t: 'Your site covers the city you are in, not the towns you serve',
        d: 'Homeowners search with the name of their town. If each service area lacks a real page with local detail, those calls go to whoever has one.',
      },
      {
        t: 'Leads arrive with no record of where they came from',
        d: 'Calls and forms come in without a source. Without call tracking and conversion data, the marketing budget is a guess.',
      },
      {
        t: 'Competitors rank in the map pack with more reviews and better categories',
        d: 'Google Business Profile drives much of the local map results. A thin profile with the wrong primary category loses ground even when the crew is better.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Service and service-area pages',
        d: 'Each core service, such as roof repair, replacement and storm inspection, gets its own page. Service areas get a page only when there is real local content to put on it, like the permit office, typical housing age and the crews who work there.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile set up for the map pack',
        d: 'Primary category set to Roofing Contractor, relevant secondary categories, accurate service areas and photos from real jobs. A review link goes to each customer after a completed job.',
      },
      {
        service: 'paid-ads',
        t: 'Google Search and Local Services Ads',
        d: 'Search campaigns for leak and replacement terms, plus Local Services Ads where your category qualifies. Budgets are split by service area so you can see which towns return calls.',
      },
      {
        service: 'geo',
        t: 'Visibility in AI answers',
        d: 'When someone asks an AI assistant who to call for a roof leak in your city, the answer should draw on pages that state your service area, license and common jobs plainly. We write those pages with that question in mind.',
      },
      {
        service: 'automation',
        t: 'Review requests and missed-call follow-up',
        d: 'After a job closes, an automated text and email asks for a review. A missed call gets a text back within minutes. The flows run in n8n, Make or Zapier, whichever your office already uses.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Pipeline from call to signed job',
        d: 'Every lead lands in one GoHighLevel or HubSpot pipeline with its source and landing page attached, through inspection, estimate and insurance claim stages. That shows which channel produced the signed jobs.',
      },
    ],
    technical: {
      heading: 'Technical setup for roofing search',
      intro:
        'Roofing sites fail on duplicate city pages, thin profiles and call data that cannot be trusted. These are the parts we set up before any content goes live.',
      items: [
        {
          label: 'Service and city page architecture',
          detail:
            'One URL per core service and one per service area that has real local content, for example /roof-repair/ and /roofers/[city]/. Canonical tags keep near-duplicate city pages from competing, and internal links run from the service hub to each city and back.',
        },
        {
          label: 'RoofingContractor schema with areaServed and geo',
          detail:
            'RoofingContractor JSON-LD with name, address, telephone, openingHours, geo coordinates for the main office and areaServed for the towns you serve. Every value matches the Google Business Profile exactly. Schema supports the visible page content and does not replace it.',
        },
        {
          label: 'Google Business Profile categories and service areas',
          detail:
            'Primary category Roofing Contractor. Secondary categories are added only for work you actually perform, such as Gutter Cleaning Service or Siding Contractor. Service areas are set to the towns you serve.',
        },
        {
          label: 'Local Services Ads screening',
          detail:
            'Local Services Ads require Google screening for license, insurance and background checks where the category applies. The license number appears on the site footer and profile, and it matches the state license lookup. Screening is handled by Google, so timing depends on their process.',
        },
        {
          label: 'Storm and seasonal landing pages',
          detail:
            'Hail and wind pages are written for documented events in your market, then updated or retired after the season. Each one links to the inspection request form and to the service page it supports.',
        },
        {
          label: 'Call tracking with dynamic number insertion',
          detail:
            'Dynamic number insertion on the site and in ads, with separate numbers for paid and organic traffic. The name, address and phone on your profile, directories and footer stay identical. Calls longer than a minimum duration you set are sent to GA4 and Google Ads as conversions.',
        },
        {
          label: 'Roof page speed',
          detail:
            'The thresholds we aim for on mobile are Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, measured at the 75th percentile. Roof photos are compressed and sized, and the tap-to-call button does not shift the layout.',
        },
      ],
    },
    schemaTypes: ['RoofingContractor', 'LocalBusiness', 'Service', 'OfferCatalog', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'roof leak repair near me',
      'roof replacement cost',
      'hail damage roof inspection',
      'emergency roof tarp service',
      'storm damage roof repair',
      'roofing contractor reviews',
      'shingle roof replacement near me',
    ],
    journey: [
      {
        stage: 'Storm or leak',
        t: 'A roof problem starts the search',
        d: 'The homeowner sees a stain, a missing shingle or hail marks, and searches from the nearest phone.',
      },
      {
        stage: 'Map pack and service page',
        t: 'Local results show who serves the address',
        d: 'The Google Business Profile, the matching service page and the reviews show the crew, the city and the license.',
      },
      {
        stage: 'Inspection request',
        t: 'Tap to call or book an inspection',
        d: 'A call or a short form books the inspection, with the source and landing page recorded from the first click.',
      },
      {
        stage: 'Signed job and review',
        t: 'The job closes and the review follows',
        d: 'The estimate is tracked in the CRM, and an automated text asks for a review once the job is complete.',
      },
    ],
    calculator: {
      leadLabel: 'Calls and form leads per month',
      valueLabel: 'Average job value',
      defaultLeads: 30,
      defaultCloseRate: 20,
      defaultValue: 12000,
    },
    pullQuote:
      'On a storm weekend, the roofer whose phone gets answered and whose page is clear usually gets the call.',
    faqs: [
      {
        q: 'How long does roofing SEO take to show results?',
        a: 'We cannot promise a timeline or a ranking. Progress depends on how competitive your city is, how complete your Google Business Profile is when we start, and how much real service content the site already has. You get a monthly report with the terms tracked, the calls and form leads, so you see the trend rather than a promise.',
      },
      {
        q: 'What do you need from me to get started?',
        a: 'Your license and insurance details, the towns you actually work in, a list of recent jobs with photos you have permission to use, and access to your Google Business Profile, website and call tracking if you have it. Notes from crews on common jobs make the content sound like your company.',
      },
      {
        q: 'Who owns the Google Business Profile and the website?',
        a: 'You do. Accounts are created in your business name or moved into it, and we are added as a manager or admin. If we stop working together, you keep the profile, the reviews, the domain and the ad accounts.',
      },
      {
        q: 'How is GEO different from traditional SEO for a roofer?',
        a: 'SEO aims to rank your pages in the standard results. GEO means an AI assistant can cite your company accurately when someone asks who to call for a leak in your town. That depends on clear service pages, stated facts like license and service area, and consistent details across the web. The same pages serve both, and we do not promise any AI tool will cite your business.',
      },
      {
        q: 'Do you set up Local Services Ads?',
        a: 'Yes, where your category and state qualify. Google handles the license, insurance and background screening. We set up the service areas, budget and lead preferences, and we review the leads with you each month so you can dispute the ones that do not fit.',
      },
    ],
    related: ['hvac', 'plumbing', 'energy-renewables'],
  },
  {
    slug: 'hvac',
    name: 'HVAC',
    navLabel: 'HVAC',
    serviceName: 'HVAC marketing',
    group: 'home-services',
    layout: 'dashboard',
    accent: 'teal',
    metaTitle: 'HVAC Marketing: Emergency Calls, Ads and Tune-Up CRM',
    metaDescription:
      'We build repair and install pages, run seasonal ads behind them and track memberships in a CRM, so AI assistants can describe your company accurately.',
    eyebrow: 'HVAC companies',
    h1: 'HVAC marketing for the no-cooling call on a hot afternoon',
    lead: 'Emergency repairs and planned installs need different pages, so we build a separate path and tracking for each. Ad budget shifts with the weather toward pages already bringing calls, the CRM shows which channel brings each job, and service area and hours stay consistent across listings, so a customer asking an assistant for a recommendation has the right service area to cite.',
    buyerContext:
      'HVAC buyers search in two modes. Emergency searches happen when a system fails in extreme weather and the homeowner calls the first company that answers, while planned searches come weeks before a replacement or tune-up, when they compare brands, financing and reviews. Each mode needs different pages and different tracking.',
    painPoints: [
      {
        t: 'The phone is slammed in July and January, then empty in between',
        d: 'Demand follows the weather. Without maintenance agreements and off-season offers, the crew sits idle while the calendar fills only at the peaks.',
      },
      {
        t: 'Emergency searches go to whoever answers first',
        d: 'After hours, a missed call often becomes a booked job for a competitor. The site and phone routing need a clear path for urgent jobs at any hour.',
      },
      {
        t: 'Maintenance agreements do not sell themselves',
        d: 'Tune-up memberships give the steadiest work, but most sites explain them vaguely. A homeowner needs to see what is included and how to join.',
      },
      {
        t: 'Brand and model searches bring shoppers who are not ready to book',
        d: 'Searches for manufacturer names and model numbers draw traffic from people still comparing. Those pages need a clear path to a local quote or they do not pay off.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Service pages by system and symptom',
        d: 'Pages for AC repair, furnace repair, heat pump installation, duct work and maintenance, plus symptom pages such as AC running but not cooling. Each page answers the question first, then offers a booking.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile tuned for emergency and install calls',
        d: 'Primary category HVAC Contractor, with repair, installation and maintenance listed as services. Holiday and extended hours are updated for heat waves and cold snaps, and posts follow the season.',
      },
      {
        service: 'paid-ads',
        t: 'Seasonal Search and Local Services Ads',
        d: 'Budgets rise ahead of the heat or cold and drop when demand falls. Each ad points to the service page that matches its query, with tracked numbers on every call button.',
      },
      {
        service: 'aeo',
        t: 'Direct answers to common questions',
        d: 'Short, direct answers to questions like how long a furnace lasts or when to replace a condenser. FAQ markup is added only where the questions appear on the page. Answers in this form are what search engines and AI assistants tend to quote.',
      },
      {
        service: 'ai-systems',
        t: 'AI receptionist for after-hours and overflow',
        d: 'A voice agent answers when techs are on calls. It captures the address and symptoms, separates emergencies from routine tune-ups, and books the next open slot when your rules allow it.',
      },
      {
        service: 'automation',
        t: 'Maintenance reminders and review requests',
        d: 'Members get texts when a tune-up is due, and each completed visit triggers a review request. The flows run in your CRM or in n8n, Make or Zapier.',
      },
    ],
    technical: {
      heading: 'Technical setup for HVAC search',
      intro:
        'HVAC search splits into urgent and planned intent, and the site has to handle both without mixing them. These are the pieces we build for that split.',
      items: [
        {
          label: 'System and symptom page architecture',
          detail:
            'Service pages by system type, such as /ac-repair/, /furnace-repair/ and /heat-pump-installation/. Symptom pages explain the likely cause and link to the repair page, not the other way round. City pages exist only where you have a real local presence.',
        },
        {
          label: 'HVACBusiness schema with offer catalog',
          detail:
            'HVACBusiness JSON-LD (a schema.org type) with address, telephone, areaServed, geo coordinates and an OfferCatalog for repair, installation and maintenance. The name and phone match the Google Business Profile exactly.',
        },
        {
          label: 'EPA Section 608 and license display',
          detail:
            'EPA Section 608 certification is required for technicians who maintain, service, repair or dispose of most refrigerant-containing equipment (vehicle AC falls under Section 609). We show the certified technician roster and any state license numbers your state requires, because that is both a trust signal for homeowners and a compliance check.',
        },
        {
          label: 'Emergency page and after-hours routing',
          detail:
            'A dedicated emergency page with your hours, service area and any emergency fee stated in plain language. After-hours calls use a separate tracking number routed to on-call or to the AI receptionist, so the report separates urgent calls from daytime ones.',
        },
        {
          label: 'Membership page and CRM capture',
          detail:
            'The maintenance plan page lists what is included and how many visits a year, with pricing taken from your own published terms. The join form writes to the CRM as a membership lead with the plan selected.',
        },
        {
          label: 'Call tracking and conversion events',
          detail:
            'Dynamic number insertion on the site, separate numbers for paid and organic sources, and call conversions sent to Google Ads and GA4. Calls below the minimum duration you set are excluded, so reports count real booking intent.',
        },
        {
          label: 'Service page speed',
          detail:
            'The targets we hold the service pages to are Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile. Brochures and video embeds are lazy-loaded, since many calls start on a phone next to a unit.',
        },
      ],
    },
    schemaTypes: ['HVACBusiness', 'LocalBusiness', 'Service', 'OfferCatalog', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'emergency ac repair',
      'furnace not heating near me',
      'ac not cooling repair',
      'heat pump installation cost',
      'same day ac repair',
      'hvac maintenance plan',
      'air conditioner replacement near me',
      'hvac company reviews',
    ],
    journey: [
      {
        stage: 'Breakdown',
        t: 'The system stops cooling or heating',
        d: 'The homeowner searches from the nearest phone, often while the house is getting too hot or too cold.',
      },
      {
        stage: 'Find a local tech',
        t: 'Emergency page, map listing and reviews',
        d: 'The emergency page shows the hours and service area, and the profile shows who serves the address.',
      },
      {
        stage: 'Book the visit',
        t: 'Tap to call or request a booking',
        d: 'Calls reach the office or the after-hours line. Every lead carries its source and the symptom they described.',
      },
      {
        stage: 'Repair, replace or join',
        t: 'The visit ends in a repair, install or membership',
        d: 'The tech diagnoses on site, the quote or membership is tracked in the CRM, and a review request goes out afterward.',
      },
    ],
    calculator: {
      leadLabel: 'Calls and booking requests per month',
      valueLabel: 'Average ticket',
      defaultLeads: 45,
      defaultCloseRate: 25,
      defaultValue: 650,
    },
    pullQuote:
      'The emergency call is the moment a homeowner decides who to trust, so the page that handles it has to be the clearest one on the site.',
    faqs: [
      {
        q: 'Can you help us capture emergency calls after hours?',
        a: 'Yes, in three parts: a clear emergency page with your hours, a separate tracking number for after-hours calls, and optionally an AI receptionist that captures the address and symptoms. Your team decides which jobs get dispatched overnight and which wait until morning.',
      },
      {
        q: 'Do you set up Google Local Services Ads?',
        a: 'Yes, where your category and state qualify. Google runs the license, insurance and background screening. We set up service areas, budget and lead preferences, and review the leads with you monthly.',
      },
      {
        q: 'How is the work split between my team and you?',
        a: 'You own the Google Business Profile, domain, hosting, ad accounts and CRM data. We work in those accounts with the access the work needs, and that access can be removed at any time.',
      },
      {
        q: 'What do you need from me to get started?',
        a: 'Your license numbers, the list of EPA 608 certified technicians, the towns and zip codes you serve, monthly call volume if you track it, photos of installs you can publish, and your maintenance plan terms.',
      },
      {
        q: 'What is the difference between AEO and GEO for an HVAC company?',
        a: 'AEO means structuring answers so they can appear in featured snippets, voice results and FAQ-style searches, such as how often to change a filter. GEO means making your company easy for AI assistants to cite when someone asks who to call in your city. The same pages serve both. We do not promise a citation rate in any AI tool.',
      },
    ],
    related: ['roofing', 'plumbing', 'energy-renewables'],
  },
  {
    slug: 'plumbing',
    name: 'Plumbing',
    navLabel: 'Plumbing',
    serviceName: 'Plumbing marketing',
    group: 'home-services',
    layout: 'journey',
    accent: 'blue',
    metaTitle: 'Plumbing Marketing: Emergency Calls, Ads and CRM',
    metaDescription:
      'We build drain and water heater pages, run ads behind pages producing calls and track calls in a CRM, so AI assistants can describe your company correctly.',
    eyebrow: 'Plumbing companies',
    h1: 'Be the plumber who answers tonight: job pages, urgent ads and intake',
    lead: 'Urgent callers want a clear page and a number to call now, so we build one page per job type. Urgent search ads point at the job pages already producing calls, after-hours intake feeds a CRM, and contact facts stay consistent across pages, so an assistant asked who can come out tonight has your current number on file.',
    buyerContext:
      'Plumbing searches are mostly urgent and local. Someone with water on the floor wants the first licensed plumber who can come today, and they call from the search results or the map pack. Planned work, like a repipe, a bathroom rough-in or a water heater swap, involves more comparison, and those buyers read service pages and reviews before they call.',
    painPoints: [
      {
        t: 'Emergency calls go to voicemail after hours',
        d: 'A missed call late at night often becomes a booked job for the next company on the list. The after-hours path has to be as clear as the daytime one.',
      },
      {
        t: 'Drain and clog pages compete with each other',
        d: 'Several near-identical pages for drain cleaning and clogged drains split the same searches. One page per job type, each with a distinct purpose, avoids that.',
      },
      {
        t: 'Reviews come in unevenly',
        d: 'Most reviews come from the emergency calls people remember. A steady flow of requests after each job keeps the profile current instead of relying on memory.',
      },
      {
        t: 'Residential and commercial work share one homepage',
        d: 'A homeowner looking for a water heater and a property manager looking for a backflow test need different pages. A single homepage rarely serves both well.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Service pages for each job type',
        d: 'Separate pages for drain cleaning, water heater repair and replacement, leak detection, sewer line repair and repipes. Each names the process, the equipment and the towns you cover.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile with emergency hours and categories',
        d: 'Primary category Plumber, secondary categories for drain or water heater work if you offer them, and emergency hours entered accurately. Photos from real jobs go up each week.',
      },
      {
        service: 'paid-ads',
        t: 'Search ads for urgent terms',
        d: 'Campaigns for emergency plumber, sewer line repair and water heater repair terms. Call-focused ads run during hours your team can answer, and negative keywords filter out DIY and job-seeker searches.',
      },
      {
        service: 'ai-systems',
        t: 'AI intake for overflow and after-hours calls',
        d: 'When the lines are full or it is late, a voice agent answers, asks for the address and the problem, and routes urgent jobs to on-call. Non-urgent calls get a booking link or are scheduled for the morning.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Dispatch-friendly CRM pipeline',
        d: 'GoHighLevel or HubSpot tracks each job from first call to invoice, with the source attached. Pipeline stages match how your office dispatches, so the owner can see which channel brings paid work.',
      },
      {
        service: 'automation',
        t: 'Review requests and maintenance reminders',
        d: 'A text with a direct review link goes out after each completed job. Reminder flows bring back customers for annual water heater checks and drain maintenance.',
      },
    ],
    technical: {
      heading: 'Technical setup for plumbing search',
      intro:
        'Plumbing sites need to serve urgent visitors on a phone in seconds and keep the service pages from cannibalizing each other. These are the parts we set up for that.',
      items: [
        {
          label: 'Emergency and planned page architecture',
          detail:
            'Emergency pages such as /emergency-plumber/[city]/ exist only for towns your crews actually dispatch to. Planned service pages stay at the service level, so the site does not multiply thin city copies.',
        },
        {
          label: 'Plumber schema with opening hours',
          detail:
            'Plumber JSON-LD (a schema.org subtype of LocalBusiness) with openingHoursSpecification for regular hours and a separate emergency line where you run one. Address, phone and service area match the profile word for word.',
        },
        {
          label: 'License and backflow certification signals',
          detail:
            'State plumbing license number in the footer and on the about page. Where your state or city requires backflow testers to be certified, that certification appears on the backflow testing page.',
        },
        {
          label: 'Profile categories and hidden address',
          detail:
            'Primary category Plumber. Secondary categories only for services you perform. Service areas are listed by town. If you have no walk-in location, the address is hidden on the profile and only the service areas show.',
        },
        {
          label: 'Call tracking by source and keyword',
          detail:
            'Separate tracking numbers for Google Ads, Google Business Profile and organic traffic, with dynamic number insertion on the site. Call logs record the source and landing page, sent to GA4 as events and to Google Ads as conversions where the platform supports it.',
        },
        {
          label: 'Duplicate content control',
          detail:
            'Canonical tags on pages with overlapping copy, a sitemap that lists only indexable URLs, and noindex on thin tag or filter pages. Search Console coverage reports are checked monthly for excluded pages.',
        },
        {
          label: 'Emergency page on mobile',
          detail:
            'A tap-to-call visitor usually lands on the emergency page, so we aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 there. The tap-to-call button stays visible on mobile without covering the page content.',
        },
      ],
    },
    schemaTypes: ['Plumber', 'LocalBusiness', 'Service', 'OfferCatalog', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'emergency plumber near me',
      'clogged drain repair',
      'water heater replacement cost',
      'sewer line repair',
      'burst pipe repair today',
      'leak detection plumber',
      'backflow test near me',
      'tankless water heater install',
    ],
    journey: [
      {
        stage: 'Something bursts or backs up',
        t: 'Water or sewage is in the wrong place',
        d: 'The homeowner needs help now and searches from wherever they are standing.',
      },
      {
        stage: 'Finds a licensed plumber',
        t: 'Map pack, emergency page and reviews',
        d: 'The results show who serves their street, who is open, and what past customers said.',
      },
      {
        stage: 'Calls or books in one tap',
        t: 'Tap to call reaches the office or intake',
        d: 'The lead arrives with its source, the job type and the address.',
      },
      {
        stage: 'Repair done and reviewed',
        t: 'The job is invoiced and the review follows',
        d: 'The invoice is tracked in the CRM, and a review request with a direct link goes out the same day.',
      },
    ],
    calculator: {
      leadLabel: 'Calls and booking requests per month',
      valueLabel: 'Average job value',
      defaultLeads: 40,
      defaultCloseRate: 30,
      defaultValue: 450,
    },
    pullQuote:
      'The first plumber who answers on a Sunday night gets the job, so the phone and the page have to be ready before the emergency.',
    faqs: [
      {
        q: 'How quickly will calls come from search?',
        a: 'We cannot promise a date or a call count. Local search depends on the competition in your area, how complete the profile and site are, and how fast reviews and service content grow. Your monthly report shows calls, forms and rankings for the terms we track.',
      },
      {
        q: 'Can you set up after-hours intake for emergencies?',
        a: 'Yes. The usual setup is a separate after-hours number, an AI intake that asks for the address and the problem, and a rule that routes urgent jobs to whoever is on call. Your team sets the rules. The agent does not quote prices or promise arrival times unless you tell it to.',
      },
      {
        q: 'Who owns the accounts you set up?',
        a: 'You do. Google Business Profile, Google Ads, the domain, hosting and the CRM are created in or moved into your business name. We work as an added manager or admin, and you can remove that access at any time.',
      },
      {
        q: 'What do you need from me?',
        a: 'Your plumbing license number, the towns you serve, the job types you want to rank for, photos from recent jobs you can publish, your hours and on-call rules, and access to the accounts above.',
      },
      {
        q: 'How is GEO different from SEO for a plumber?',
        a: 'SEO aims to rank your pages in search results. GEO means an AI assistant can name your company accurately when someone asks who to call for a sewer backup in your town. That takes plain facts on your pages: the license, the service area, the services and the hours. The same pages support both, and we do not promise any AI tool will cite you.',
      },
    ],
    related: ['hvac', 'electricians', 'foundation-repair'],
  },
  {
    slug: 'electricians',
    name: 'Electrical',
    navLabel: 'Electricians',
    serviceName: 'Electrician marketing',
    group: 'home-services',
    layout: 'spec',
    accent: 'amber',
    metaTitle: 'Electrician Marketing: Project Pages, Ads and Quotes',
    metaDescription:
      'We build panel upgrade and EV charger pages, run ads behind them and track quotes in a CRM, so AI assistants can describe your licensed work accurately.',
    eyebrow: 'Electrical contractors',
    h1: 'Project pages and quote follow-up for homeowners asking about permits',
    lead: 'Buyers read permit steps before requesting a quote, so we write project pages that explain them. Ads go where the project pages already get quote requests, quote follow-up runs through its own CRM pipeline, and license facts stay consistent across listings, so a homeowner asking an assistant which contractor to hire has licensing details to cite.',
    buyerContext:
      'Electrical buyers fall into three groups: homeowners with a tripped breaker or dead outlet who want a fast service call, homeowners planning a panel upgrade, EV charger or generator hookup who research the process first, and builders and property managers who need a dependable electrician for a set of jobs. Each group searches differently and needs its own page to convert.',
    painPoints: [
      {
        t: 'Service calls and project work share one page',
        d: 'A short service call and a whole-house rewire need different pages, different proof and different forms. When everything sits on one page, neither converts well.',
      },
      {
        t: 'Price shoppers fill the inbox',
        d: 'Searches for the cheapest electrician bring the wrong leads. Clear copy about the jobs you take, and the steps involved, filters out most of the noise.',
      },
      {
        t: 'EV charger and panel pages are thin on most sites',
        d: 'Many electrician sites mention EV chargers in one line. Buyers searching for that job want to see the process, the permit step and what to prepare.',
      },
      {
        t: 'License details are hard to find',
        d: 'Homeowners and builders check the license before they call. If the number is missing or buried, they call someone else.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Project pages by job type',
        d: 'Pages for panel upgrades, EV charger installation, generator hookups, recessed lighting and troubleshooting. Each explains the typical steps, what the permit covers and what the homeowner should prepare.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile matched to licensed services',
        d: 'Primary category Electrician, with secondary categories for the work you perform, such as Electrical Installation Service. License details and service areas stay current, and posts show finished projects.',
      },
      {
        service: 'paid-ads',
        t: 'Search campaigns that match job intent',
        d: 'Service-call campaigns and project campaigns run separately. Project ads send to project pages with a short form that asks for panel size, charger location or the problem.',
      },
      {
        service: 'social-media-content',
        t: 'Short videos of finished work',
        d: 'Clips of a clean panel install, a labeled circuit directory or a finished garage charger, shared with permission and without customer addresses. Videos go to Google Business Profile, Facebook and Instagram.',
      },
      {
        service: 'automation',
        t: 'Quote follow-up and permit reminders',
        d: 'A quote with no reply gets a timed follow-up sequence. Job-stage messages tell the homeowner what the inspection needs before the visit.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Pipelines split by job type',
        d: 'Service calls, panel jobs and builder bids are tracked in separate HubSpot or GoHighLevel pipelines, so you can see what each type of work is worth to the business.',
      },
    ],
    technical: {
      heading: 'Technical setup for electrician search',
      intro:
        'Electrical search mixes urgent service with planned project work. The site needs a clean structure for each, plus honest licensing and code details.',
      items: [
        {
          label: 'Project and service page architecture',
          detail:
            'Job-type pages such as /ev-charger-installation/ and /panel-upgrade/. City pages exist only where you hold a local license or pull permits in that jurisdiction. Each project page links to the quote form and to a short explainer on the permit steps.',
        },
        {
          label: 'Electrician schema with service entries',
          detail:
            'Electrician JSON-LD (a schema.org type) with name, address, telephone, areaServed and a Service entry for each project type. The license number is shown in visible page content, not only in markup.',
        },
        {
          label: 'Permit and license disclosure',
          detail:
            'The state license number and class appear in the footer and about page. Project pages say when work is performed under a permit and who pulls it, because permit rules vary by city and state.',
        },
        {
          label: 'Code references by edition',
          detail:
            'Pages cite the National Electrical Code edition your state or city has adopted, since adoption varies. Every code reference is checked by your licensed electrician before publishing.',
        },
        {
          label: 'Google Business Profile service list',
          detail:
            'Each service listed on the profile uses the same name and wording as its page on the site. That keeps profile, page and ad copy consistent for both search engines and homeowners.',
        },
        {
          label: 'Form source capture and conversion tracking',
          detail:
            'Quote forms store the page and campaign as hidden fields. Submissions go to the CRM, and the quote request is sent as a conversion to Google Ads and GA4. Separate call numbers track service calls from project inquiries.',
        },
        {
          label: 'Project page speed',
          detail:
            'Targets for the project and spec pages are Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile, measured at the 75th percentile. Project photos use responsive sizes and lazy loading below the fold.',
        },
      ],
    },
    schemaTypes: ['Electrician', 'LocalBusiness', 'Service', 'OfferCatalog', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'electrician near me',
      'panel upgrade cost',
      'ev charger installation near me',
      'electrician for flickering lights',
      'licensed electrician for home rewiring',
      'generator hookup electrician',
      'outlet not working electrician',
      '200 amp service upgrade',
    ],
    journey: [
      {
        stage: 'Need identified',
        t: 'A breaker trips or a project starts',
        d: 'A breaker keeps tripping, a charger is planned, or a remodel needs power in a new place.',
      },
      {
        stage: 'Checks the license and project page',
        t: 'Looks for the license and permit steps',
        d: 'The homeowner reads the project page and checks the license number before filling in a form.',
      },
      {
        stage: 'Requests a quote',
        t: 'A short form captures the details',
        d: 'The form asks for panel size, charger location or the problem, tagged with the page it came from.',
      },
      {
        stage: 'Permit, install and follow-up',
        t: 'The job is permitted, installed and reviewed',
        d: 'The permit is pulled, the work is inspected, and follow-up asks for a review and offers the next job.',
      },
    ],
    calculator: {
      leadLabel: 'Quote requests per month',
      valueLabel: 'Average project value',
      defaultLeads: 25,
      defaultCloseRate: 30,
      defaultValue: 900,
    },
    pullQuote:
      'A homeowner searching for an EV charger wants to see the permit step before the price, and most electrician sites leave it out.',
    faqs: [
      {
        q: 'How long does electrician SEO take?',
        a: 'We cannot give a timeline we can promise. Results depend on how many electricians compete in your area, how complete the profile and site are when we start, and how often project pages and reviews are added. The monthly report shows the terms tracked and the calls and forms received.',
      },
      {
        q: 'Do you write permit guidance for the site?',
        a: 'We do not give permit advice. We write pages that explain the general steps and say the permit rule depends on your city and state. Your team confirms every statement before it goes live.',
      },
      {
        q: 'What do you need from me?',
        a: 'Your license number and class, the project types you want to be known for, the jurisdictions where you pull permits, photos of finished work you can publish, your quote process, and access to your profile, website and ad accounts.',
      },
      {
        q: 'Who owns the accounts?',
        a: 'You do. The domain, hosting, Google Business Profile, Google Ads and CRM stay in your business name. We are added with the access the work needs, and you can remove it at any time.',
      },
      {
        q: 'How is GEO different from SEO for an electrician?',
        a: 'SEO is about ranking your pages in search results. GEO is about being clear enough that an AI assistant can describe your company when someone asks who installs EV chargers in your town. That depends on plain facts on your pages, such as the license, project types and service area, which is why the same pages serve both.',
      },
    ],
    related: ['hvac', 'plumbing', 'remodeling'],
  },
  {
    slug: 'foundation-repair',
    name: 'Foundation Repair',
    navLabel: 'Foundation repair',
    serviceName: 'Foundation repair marketing',
    group: 'home-services',
    layout: 'mosaic',
    accent: 'green',
    metaTitle: 'Foundation Repair Marketing for Local Contractors',
    metaDescription:
      'We build symptom pages, run ads behind pages drawing inspections and track estimates in a CRM, so AI assistants can describe your methods accurately.',
    eyebrow: 'Foundation repair contractors',
    h1: 'Symptom pages and inspection follow-up for worried homeowners',
    lead: 'A crack or sloping floor sends homeowners looking for calm answers, so we write plain symptom pages. Ads go behind the symptom pages already drawing inspections, captioned project photos show the work, estimate follow-up runs in the CRM, and repair method facts stay consistent across pages, so an assistant has identical method details to cite.',
    buyerContext:
      'Foundation buyers are worried and research-heavy. They search for the symptom first, like a horizontal wall crack or a sloping floor, then for the repair method and cost range, and many want an inspection and an engineer assessment before they commit. Trust comes from clear explanation and visible, documented work more than from a short sales page.',
    painPoints: [
      {
        t: 'Symptom searches reach the article, not the inspection',
        d: 'A homeowner reads about cracks and leaves. The article needs a clear next step to an inspection, not a generic contact button.',
      },
      {
        t: 'Project photos look generic without context',
        d: 'Photos without the city, the method and the year look like stock images. Captions that say what was done and where make them credible.',
      },
      {
        t: 'Repair methods get blurred together',
        d: 'Piers, wall anchors, crack injection and drainage each solve a different problem. One vague services page does not help a buyer pick the right method.',
      },
      {
        t: 'Waterproofing and structural repair share searches',
        d: 'Water and structure often show up together. The pages need to separate them so a homeowner with a wet basement does not land on a structural page, and the reverse.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Symptom and method pages',
        d: 'Pages for foundation crack repair, helical piers, push piers, slab piering, wall anchors and crawl space repair. Symptom pages such as sloping floors link to the method pages that address them.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile with service areas and project photos',
        d: 'Primary category chosen from the options Google offers for your work, such as Foundation Contractor or Waterproofing Contractor. Service areas are listed by county, and each project photo is posted with a caption.',
      },
      {
        service: 'paid-ads',
        t: 'Search ads for inspection intent',
        d: 'Campaigns for foundation repair near me, cracked foundation repair and basement water repair. Ads send to pages that offer an inspection, and the headline names the symptom the person searched for.',
      },
      {
        service: 'geo',
        t: 'Clear explanations for AI answers',
        d: 'When a homeowner asks an AI assistant whether a foundation crack is serious, your pages should give a careful, accurate explanation and name the inspection step. We write those sections in plain language and avoid promising outcomes.',
      },
      {
        service: 'social-media-content',
        t: 'Short videos of the repair process',
        d: 'Clips of a pier installation or a crack injection, shared with the homeowner\'s permission and without the address. Each clip explains one step and links to the matching method page.',
      },
      {
        service: 'automation',
        t: 'Inspection reminders and estimate follow-up',
        d: 'A booked inspection gets a confirmation text and a reminder the day before. After the estimate, a follow-up sequence answers the questions homeowners usually ask. The flows run in your CRM or in n8n, Make or Zapier.',
      },
    ],
    technical: {
      heading: 'Technical setup for foundation repair search',
      intro:
        'Foundation pages have to explain a frightening problem calmly and send the reader to the right method. The structure and tracking follow from that.',
      items: [
        {
          label: 'Symptom-to-method page architecture',
          detail:
            'Symptom pages such as /sloping-floors/ and /basement-wall-cracks/ explain the likely cause and link to method pages such as /helical-piers/ and /wall-anchors/. Internal links follow that path, so topic clusters are clear to search engines and to readers.',
        },
        {
          label: 'HomeAndConstructionBusiness schema',
          detail:
            'HomeAndConstructionBusiness JSON-LD (a schema.org type) with areaServed, geo coordinates for the office, and a Service entry for each method. Values match the Google Business Profile and footer exactly.',
        },
        {
          label: 'Engineer report and warranty disclosure',
          detail:
            'Where a licensed engineer report is part of the job, the page says so and names who issues it. Warranty length and coverage appear in writing on the method page, copied from your own contract terms.',
        },
        {
          label: 'Project photo captions and alt text',
          detail:
            'Each photo has a caption with city, method and year, plus alt text that describes the work. File names are descriptive rather than camera defaults. Only photos you have permission to use appear, and street addresses are never shown.',
        },
        {
          label: 'Inspection request and call tracking',
          detail:
            'Dynamic number insertion on the site, with a separate number for paid search. Inspection form submissions go to the CRM with the page and symptom as hidden fields. Booked inspections are the conversion event in GA4 and Google Ads.',
        },
        {
          label: 'Service area pages only where crews work',
          detail:
            'Service area pages exist only for counties or cities where crews actually work. Each one covers local details you can verify, such as the age of housing stock or the issues your crews see most often.',
        },
        {
          label: 'Gallery page speed',
          detail:
            'On the gallery pages we measure against Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on phones. Large project galleries use responsive images with lazy loading, so pages stay fast on a phone.',
        },
      ],
    },
    schemaTypes: ['HomeAndConstructionBusiness', 'LocalBusiness', 'Service', 'OfferCatalog', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'foundation repair near me',
      'cracked foundation repair cost',
      'sloping floor foundation repair',
      'basement wall crack repair',
      'helical pier installation',
      'crawl space repair near me',
      'foundation inspection',
      'basement water leak repair',
    ],
    journey: [
      {
        stage: 'Symptom noticed',
        t: 'A crack, a sticking door or a damp basement',
        d: 'The homeowner notices a problem and starts searching from home or from work.',
      },
      {
        stage: 'Reads the explanation',
        t: 'The symptom page explains likely causes',
        d: 'The page covers the common causes and the repair methods that fit them, in plain language.',
      },
      {
        stage: 'Books an inspection',
        t: 'Call or form books the visit',
        d: 'The inspection request captures the symptom and the page it came from before the first call.',
      },
      {
        stage: 'Estimate and follow-up',
        t: 'The estimate arrives and questions get answered',
        d: 'The estimate is written up, the homeowner gets a clear summary, and follow-up answers the next questions.',
      },
    ],
    calculator: {
      leadLabel: 'Inspection requests per month',
      valueLabel: 'Average repair value',
      defaultLeads: 10,
      defaultCloseRate: 15,
      defaultValue: 9000,
    },
    pullQuote:
      'A homeowner with a cracked wall is not ready to buy yet. They want to understand it, and the page that explains it is the one that books the inspection.',
    faqs: [
      {
        q: 'Can you write the content that explains foundation problems?',
        a: 'Yes. We write the symptom and method pages in plain language, then have your engineer or lead technician check every technical statement before publishing. We do not add claims about causes or outcomes your team cannot back up.',
      },
      {
        q: 'How long until the phone rings from search?',
        a: 'We cannot promise a timeline. Foundation searches are competitive in many markets, and speed depends on your starting point, how many pages and reviews exist, and how consistent the profile is. The monthly report shows the terms tracked and the inspections booked from each one.',
      },
      {
        q: 'What should I provide for the project pages?',
        a: 'Permission to use photos of completed projects, the city and year of each job if you are willing to share it, your warranty terms in writing, whether an engineer report is included, and the method names your crews use. Captions are only as good as those details.',
      },
      {
        q: 'Who owns the accounts?',
        a: 'Your business owns the domain, Google Business Profile, Google Ads account, CRM and call tracking numbers. We are added with the access the work needs, and that access can be removed at any time.',
      },
      {
        q: 'How is GEO different from SEO for foundation repair?',
        a: 'SEO ranks your pages in search results. GEO means an AI assistant can explain your repair methods accurately and name your company when asked about a specific problem in your area. That depends on clear symptom descriptions, named methods and consistent facts. We do not promise any AI tool will cite your business.',
      },
    ],
    related: ['roofing', 'plumbing', 'construction'],
  },
  {
    slug: 'remodeling',
    name: 'Remodeling',
    navLabel: 'Remodeling',
    serviceName: 'Remodeling marketing',
    group: 'home-services',
    layout: 'split',
    accent: 'violet',
    metaTitle: 'Remodeling Marketing: Portfolio, Ads and Consult CRM',
    metaDescription:
      'We build kitchen, bath and addition pages, run ads behind pages drawing consults and track leads in a CRM, so AI assistants can describe your work accurately.',
    eyebrow: 'Remodeling contractors',
    h1: 'Remodeling marketing for buyers who research for months',
    lead: 'Finished projects only help if buyers find them, so we turn each into a searchable page with scope and permits. Ads go behind the project types already drawing consult requests, follow-up runs on a timer in the CRM, and project scope and permit details stay consistent across pages, so an assistant has accurate project facts to cite.',
    buyerContext:
      'Remodeling buyers research for weeks or months. They look at kitchen and bath remodels, basement finishing and additions, and save the projects they like, then compare contractors on portfolio, process, communication and whether the company is licensed and insured. Most of the decision happens before the first call.',
    painPoints: [
      {
        t: 'The portfolio exists but does not show up in search',
        d: 'Project photos sit in a gallery with no text, no location and no link to a service page. Search engines and buyers both need that context.',
      },
      {
        t: 'Inquiries arrive without budget or scope',
        d: 'A short form with no project details creates a pile of unqualified calls. A few questions about scope and timing help separate serious projects from browsing.',
      },
      {
        t: 'Long sales cycles lose leads',
        d: 'A homeowner who asks for a consultation may not hear back for days, and they move on. A follow-up sequence keeps the project in view while they compare.',
      },
      {
        t: 'Design-build and general contracting get confused',
        d: 'A homeowner who wants design help and one who wants a contractor look for different pages. The site should state which one you do.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Project pages for each remodel type',
        d: 'Pages for kitchen remodeling, bathroom remodeling, basement finishing, home additions and whole-home renovation. Each covers scope, the factors that affect timeline, permit needs and the process from design to final walkthrough.',
      },
      {
        service: 'web-design-and-build',
        t: 'Portfolio built for search and trust',
        d: 'Project pages with a clear before and after, the scope in plain language and one consultation request. Each project has its own URL, so it can be shared and found on its own.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile with project photos and categories',
        d: 'Primary category chosen to match your license and work, such as General Contractor or Remodeler. Project photos are captioned with the room and the work, not left as camera file names.',
      },
      {
        service: 'social-media-content',
        t: 'Project posts and short walkthroughs',
        d: 'Short walkthroughs of finished rooms and progress updates for Instagram, Facebook and LinkedIn, aimed at the local audience. Each post links to the matching project page.',
      },
      {
        service: 'paid-ads',
        t: 'Search and Meta campaigns aimed at planners',
        d: 'Google Search for remodel terms in your service area, and Meta ads that show finished projects to homeowners in the area. Ad groups follow the project type rather than a generic contractor theme.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Consultation pipeline in HubSpot or GoHighLevel',
        d: 'Every inquiry moves through consultation, site visit, proposal and contract stages. The source and project type stay attached, so you can see which pages lead to signed work.',
      },
    ],
    technical: {
      heading: 'Technical setup for remodeling search',
      intro:
        'A remodeling site sells on the portfolio and the process. The technical work makes both easy to find, read and act on from a phone.',
      items: [
        {
          label: 'Project and gallery architecture',
          detail:
            'One URL per project type, with a sub-page for each completed project that has real details. Galleries carry alt text and captions, and each project links back to its service page.',
        },
        {
          label: 'GeneralContractor schema with service entries',
          detail:
            'GeneralContractor JSON-LD (a schema.org type) with areaServed, address, telephone and a Service entry for each remodel type. The schema matches the visible footer and the profile.',
        },
        {
          label: 'License, insurance and warranty disclosure',
          detail:
            'License numbers for each state you work in appear in the footer and about page. Insurance and warranty terms are stated in writing on the process page, using wording from your contract.',
        },
        {
          label: 'Responsive portfolio images',
          detail:
            'Images in WebP or AVIF at responsive sizes, with explicit width and height to prevent layout shift. Galleries load lazily below the first screen.',
        },
        {
          label: 'Consultation form and source tracking',
          detail:
            'The form requires project type, rough timeline and location, and stores the page as a hidden field. Submissions go to the CRM, and the request is recorded as a conversion in GA4 and Google Ads.',
        },
        {
          label: 'Remodeling page speed',
          detail:
            'The goal for remodeling pages is Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile. Hero images are preloaded only on pages where they are the largest element.',
        },
        {
          label: 'Review markup only for shown reviews',
          detail:
            'Review or AggregateRating markup is added only when the reviews are visible on the page and come from real clients. The company does not write its own reviews or mark them up as customer reviews.',
        },
      ],
    },
    schemaTypes: ['GeneralContractor', 'HomeAndConstructionBusiness', 'LocalBusiness', 'Service', 'FAQPage', 'Review', 'BreadcrumbList'],
    searchQueries: [
      'kitchen remodel contractor near me',
      'bathroom remodel cost',
      'basement finishing contractor',
      'home addition contractor',
      'licensed remodeling contractor',
      'whole house renovation near me',
      'kitchen remodel before and after',
      'remodeling company reviews',
    ],
    journey: [
      {
        stage: 'Planning starts',
        t: 'The homeowner saves ideas',
        d: 'They save photos and search for remodel types in their area.',
      },
      {
        stage: 'Compares portfolios',
        t: 'Project pages and licenses get checked',
        d: 'They open project pages, read the scope and confirm the license before they fill in a form.',
      },
      {
        stage: 'Books a consultation',
        t: 'A short form starts the conversation',
        d: 'Project type and timeline start the conversation, and the source is recorded.',
      },
      {
        stage: 'Proposal and contract',
        t: 'The site visit leads to a proposal',
        d: 'A timed follow-up keeps the project moving, and a review request goes out when the project closes.',
      },
    ],
    calculator: {
      leadLabel: 'Consultation requests per month',
      valueLabel: 'Average project value',
      defaultLeads: 8,
      defaultCloseRate: 15,
      defaultValue: 35000,
    },
    pullQuote:
      'Most homeowners pick a remodeler based on the portfolio and the follow-up, so both need the same care as the job itself.',
    faqs: [
      {
        q: 'How long does remodeling SEO take to work?',
        a: 'We cannot promise a date. Remodeling searches are competitive, and progress depends on how many project pages you publish, how complete the profile is, and how often reviews and portfolio updates come in. The monthly report shows the search terms tracked and the consultations booked.',
      },
      {
        q: 'What do you need from me to build the project pages?',
        a: 'Photos of finished projects you can publish, the scope and timeline for each in plain language, the permits you pulled, your license numbers, your warranty terms, and the project types you want to be known for.',
      },
      {
        q: 'Do you run social media for remodelers?',
        a: 'Yes. We plan and write posts and short walkthroughs for the channels you use. You approve content before it goes live, and we use only photos and project details you have permission to share.',
      },
      {
        q: 'Who owns the website, profile and ad accounts?',
        a: 'You do. The domain, Google Business Profile, Meta and Google ad accounts, and CRM stay in your business name, and we work in them with the access the project needs. You can remove that access at any time.',
      },
      {
        q: 'What is the difference between GEO and SEO for a remodeler?',
        a: 'SEO ranks your pages in search results. GEO means AI assistants can describe your company accurately when a homeowner asks who does kitchen remodels in your city. That takes plain project descriptions, stated service areas and licenses. We do not promise an AI tool will name your business.',
      },
    ],
    related: ['electricians', 'construction', 'foundation-repair'],
  },
  {
    slug: 'construction',
    name: 'Construction',
    navLabel: 'Construction',
    serviceName: 'Construction marketing',
    group: 'home-services',
    layout: 'cinematic',
    accent: 'amber',
    metaTitle: 'Construction Marketing: Projects, LinkedIn and Bid CRM',
    metaDescription:
      'We build project pages and prequalification files, run LinkedIn ads and track a CRM pipeline per bid, so AI assistants can describe your firm accurately.',
    eyebrow: 'General contractors',
    h1: 'LinkedIn ads and project pages for developers who shortlist GCs',
    lead: 'Project pages and prequalification documents shape who gets invited to bid, so we make completed work easy to find. LinkedIn and search ads go behind the project types already drawing bid invitations, every bid gets its own CRM pipeline, and company facts stay consistent across listings, so an assistant asked about bid invitations has an accurate firm profile to work from.',
    buyerContext:
      'Construction buyers are developers, property owners, facility managers and other general contractors who look for a contractor by project type, past work, bonding capacity, safety record and references. Many of those searches happen on Google and LinkedIn, and many contacts come through referrals. Marketing for construction is about being findable, credible and easy to shortlist.',
    painPoints: [
      {
        t: 'Project work is hard to find in search',
        d: 'Completed projects sit in a PDF or a portfolio page with no text about the scope, the owner type or the location. A buyer searching for that type of work cannot find you.',
      },
      {
        t: 'The bid pipeline is invisible',
        d: 'Without a CRM, nobody can see which developers, architects and GCs are active, or which bid invitations are still open.',
      },
      {
        t: 'Prequalification packages take too long to assemble',
        d: 'Safety records, bonding letters, insurance certificates and references get rebuilt for every bid. A maintained document library saves hours each month.',
      },
      {
        t: 'Field hiring has no public face',
        d: 'Crews are always hiring, but most construction sites show no team, no training and no career path. Candidates cannot see what working there looks like.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Service and project-type pages',
        d: 'Pages for the work you take on, such as tenant improvements, multifamily builds, healthcare fit-outs or civil site work. Each lists scope, typical project size, delivery method and the regions you work in.',
      },
      {
        service: 'web-design-and-build',
        t: 'Project portfolio and prequalification library',
        d: 'Project pages with scope, owner type, schedule and team roles, plus a request form for prequalification packages. The site is built to read well on a laptop in an owner office and on a phone at the jobsite.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile for the office and the region',
        d: 'Primary category General Contractor, with service areas by county or metro. Photos from active jobsites are posted with captions that name the project type and city.',
      },
      {
        service: 'social-media-content',
        t: 'LinkedIn posts about completed work',
        d: 'Posts about completed projects, new hires and safety milestones, written for developers and facility managers. Video walkthroughs go to LinkedIn and to the matching project pages.',
      },
      {
        service: 'paid-ads',
        t: 'LinkedIn and Google Search for decision makers',
        d: 'LinkedIn ads aimed at job titles and company types that buy construction, plus Google Search for project-type terms in your region. Ads land on the project type page, not the homepage.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Opportunity pipeline in HubSpot',
        d: 'Every opportunity is tracked from first contact through invitation to bid, submitted bid, award or loss, and project close. Reports show which sectors and channels lead to the bids you submit and win.',
      },
      {
        service: 'automation',
        t: 'Bid follow-up and document requests',
        d: 'When a bid invitation comes in, a tracked sequence confirms receipt, sends the prequalification link and reminds the team of the bid date. Internal alerts flag missing or expired documents.',
      },
    ],
    technical: {
      heading: 'Technical setup for construction search and pipeline',
      intro:
        'Construction buyers check projects, credentials and responsiveness before they call. The site and the CRM are built around those three checks.',
      items: [
        {
          label: 'Project type and sector architecture',
          detail:
            'Pages organized by project type and sector, such as /commercial-tenant-improvement/ and /healthcare-construction/, all linked from the services hub. Region pages are published only for markets where the company has active projects or a permanent office.',
        },
        {
          label: 'GeneralContractor schema with service entries',
          detail:
            'GeneralContractor JSON-LD with areaServed, address, telephone and a Service entry for each project type. The name matches your business registration exactly.',
        },
        {
          label: 'Prequalification documents with access control',
          detail:
            'Safety records, bonding letters and insurance certificates sit behind a request form instead of as open PDFs, and each file shows an expiry date. A named owner reviews the library every quarter.',
        },
        {
          label: 'Project facts that can be documented',
          detail:
            'Each project page states owner type, project size range, delivery method and completion year. The same facts appear in proposal materials. Only facts the company can document go on the page.',
        },
        {
          label: 'B2B conversion tracking',
          detail:
            'Form submissions and prequalification requests are sent to HubSpot with source and campaign fields. The LinkedIn Insight Tag and Google Ads conversions track request events, and GA4 reports the path to the lead.',
        },
        {
          label: 'Careers pages with job posting markup',
          detail:
            'Trade and role pages with job title, location and an application link. A page carries JobPosting markup only while the posting is live, and it is removed when the role is filled.',
        },
        {
          label: 'Portfolio page speed',
          detail:
            'Google\'s good thresholds are the targets for the portfolio pages: Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile. Jobsite photos are compressed WebP or AVIF images with fixed dimensions.',
        },
      ],
    },
    schemaTypes: ['GeneralContractor', 'HomeAndConstructionBusiness', 'LocalBusiness', 'Service', 'JobPosting', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'commercial general contractor near me',
      'tenant improvement contractor',
      'design build contractor',
      'multifamily construction company',
      'healthcare construction contractor',
      'civil site work contractor',
      'general contractor prequalification',
    ],
    journey: [
      {
        stage: 'Project need',
        t: 'An owner or developer has a scope to bid',
        d: 'They start looking for a contractor with experience in that project type.',
      },
      {
        stage: 'Shortlist',
        t: 'They review project pages and documents',
        d: 'They check the project pages, the regions served and the prequalification documents before reaching out.',
      },
      {
        stage: 'Invitation to bid',
        t: 'The contact is logged and documents are sent',
        d: 'The contact is logged in the CRM, the documents go out, and the bid date is tracked for the team.',
      },
      {
        stage: 'Award and close',
        t: 'The result is recorded and the project is documented',
        d: 'The opportunity is marked won or lost with a reason. A completed project becomes a case page once the owner approves it.',
      },
    ],
    calculator: {
      leadLabel: 'Qualified project inquiries per month',
      valueLabel: 'Average contract value',
      defaultLeads: 6,
      defaultCloseRate: 10,
      defaultValue: 150000,
    },
    pullQuote:
      'A developer shortlisting contractors reads the project pages and the document library before making a call, so both need to be built as carefully as the work.',
    faqs: [
      {
        q: 'Do you market to developers and other general contractors?',
        a: 'Yes. The channels are LinkedIn, Google Search, your project pages and direct follow-up. The messages focus on project scope, delivery and credentials, rather than broad claims about being the best.',
      },
      {
        q: 'What do you need from me?',
        a: 'Project descriptions and scopes you can publish, owner types and approximate project sizes if you are allowed to share them, safety and bonding documents, insurance certificates, references you have permission to name, and any bid list or CRM data you already keep.',
      },
      {
        q: 'How long until bid invitations increase?',
        a: 'We cannot promise an increase or a timeline. Construction buying cycles are long and often run through relationships. The monthly report tracks visits, prequalification requests and bid invitations logged, so you can see whether the pipeline is moving.',
      },
      {
        q: 'Who owns the accounts and the document library?',
        a: 'Your company owns the domain, LinkedIn company page, Google Business Profile, ad accounts, HubSpot and the document library. We work with the access you grant, and you can remove it at any time.',
      },
      {
        q: 'How is GEO different from SEO for a construction company?',
        a: 'SEO ranks your project pages in search results. GEO means an AI assistant can describe your company accurately when someone asks who builds tenant improvements or medical fit-outs in your region. That depends on plain project descriptions, stated regions and consistent company facts across your profiles and pages.',
      },
    ],
    related: ['remodeling', 'foundation-repair', 'roofing'],
  },
];
