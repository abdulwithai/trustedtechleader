import type { IndustryPage } from './types';

export const INDUSTRIAL_LOGISTICS: IndustryPage[] = [
  {
    slug: 'diesel-oil-gas',
    name: 'Diesel, Oil & Gas',
    navLabel: 'Diesel, oil & gas',
    serviceName: 'Fuel and oilfield marketing',
    group: 'industrial-logistics',
    layout: 'mosaic',
    accent: 'coral',
    metaTitle: 'Fuel and Oilfield Marketing: Local Pages, Calls and CRM',
    metaDescription:
      'We build town pages, put ads behind pages already bringing calls, and track calls and quotes in your CRM. AI tools can describe your yard hours accurately.',
    eyebrow: 'Fuel, diesel and oilfield suppliers',
    h1: 'Emergency service pages and call ads for fleets that need a fast call',
    lead:
      'Breakdowns happen late, and the shop that answers first usually gets the job. Call-focused ads run behind the emergency pages already bringing calls, every call and fleet quote lands in your CRM with reminders, and yard hours stay consistent across listings, so a fleet asking an assistant for emergency help has current hours on record.',
    buyerContext:
      'Buyers here are fleet managers, farm and construction operators, plant maintenance leads and oilfield purchasing agents. Many search for a named service and a town, such as diesel injector repair near me, and they often need someone now. Fleet buyers also compare vendors on insurance, safety records and paperwork before they call.',
    painPoints: [
      {
        t: 'Emergency calls go to voicemail',
        d: 'A fleet with a breakdown searches late at night. If the site does not show its hours and availability and a click-to-call button, the job goes to the next result.',
      },
      {
        t: 'One homepage for many services',
        d: 'Fuel delivery, tank service, diesel repair and site support get mixed together. Buyers cannot find the right page, and Google cannot tell what each service area covers.',
      },
      {
        t: 'Fleet accounts are won on paperwork',
        d: 'Fleet managers look for credit application forms, USDOT and FMCSA details, insurance certificates and safety contacts. Those are often buried in a PDF or missing.',
      },
      {
        t: 'Oilfield buyers check standards',
        d: 'Oilfield suppliers get asked about API standards, quality systems and vendor onboarding. If those answers are not on the site, the buyer moves on to a supplier who has them ready.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Service-area and emergency pages',
        d: 'One page per service and per primary town, with your emergency line and hours above the fold, a click-to-call button and a fleet account request form. Each page has its own title and H1, so it is not the homepage with a different city name.',
      },
      {
        service: 'seo',
        t: 'Local search for fuel and diesel terms',
        d: 'Keyword work on terms such as diesel fuel delivery and diesel injector repair, matched to pages that describe the real service. We check which towns each page can honestly serve before we write it.',
      },
      {
        service: 'google-business-profile',
        t: 'Profiles for every yard and shop',
        d: 'Each yard, shop or terminal gets its own profile with real hours, service categories and photos. Emergency hours are listed only when they are true, and the team replies to reviews.',
      },
      {
        service: 'paid-ads',
        t: 'Call-focused Google Search ads',
        d: 'Search campaigns for emergency service terms, with call extensions and call tracking. A tight negative keyword list keeps budget away from people looking for a diesel mechanic job.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Fleet account pipeline',
        d: 'Inbound calls and forms land in one pipeline in GoHighLevel or HubSpot, tagged with account type, fleet size and service area. Sales can see which fleet leads are waiting on a credit application.',
      },
      {
        service: 'automation',
        t: 'Quote follow-up and reorder reminders',
        d: 'Fleet quotes that go unanswered past a set time get a text or email reminder. Recurring fuel and service customers get a reminder before their usual interval.',
      },
      {
        service: 'ai-systems',
        t: 'Chat for hours, areas and FAQs',
        d: 'A chat assistant answers questions about service areas, after-hours policy and fleet account setup, then hands any emergency to a person. It does not quote prices or make safety calls.',
      },
    ],
    technical: {
      heading: 'Technical details for fuel and oilfield sites',
      intro:
        'Fuel and service companies have many similar pages. The site needs clear service areas, fast mobile pages and tracking that separates calls from clicks.',
      items: [
        {
          label: 'Service and location page structure',
          detail:
            'One URL per service and per primary town, for example /diesel-repair/ and /diesel-repair/town-name/. Each page has a unique title and H1, AutoRepair or LocalBusiness markup with the address and areaServed, and a link back to the parent service.',
        },
        {
          label: 'Emergency page speed',
          detail:
            'On the emergency page over a mobile connection, we aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds on the call and form buttons, and Cumulative Layout Shift at or under 0.1. On your emergency and contact pages, leave the hero video out so the call button loads first.',
        },
        {
          label: 'Call tracking with source data',
          detail:
            'Each page shows a tracked phone number that changes by traffic source. Calls are logged in GA4 as a phone_call_click event with the page path, and the call is tied to the lead record in the CRM.',
        },
        {
          label: 'Offline conversion import from CRM to Google Ads',
          detail:
            'When a fleet lead becomes a paying account, the CRM sends that conversion back to Google Ads with the gclid, so bidding learns which keywords produce accounts and not only calls.',
        },
        {
          label: 'Fleet document pages',
          detail:
            'The credit application, W-9, certificate of insurance and safety contact are on crawlable HTML pages with linked PDFs. The PDF file name matches the page topic, and nothing a buyer needs sits only behind a form.',
        },
        {
          label: 'Product markup for fuels and parts',
          detail:
            'Lubricants, filters and fuel grades are marked up as Product inside an OfferCatalog. A variant with its own specs and SKU is a ProductModel, and availability is only marked up when it is current.',
        },
        {
          label: 'GA4 events for quote and account forms',
          detail:
            'Form starts, form submits and fleet account requests are separate GA4 events. A drop at one step shows up in the funnel report instead of being hidden inside a single conversion count.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'AutoRepair', 'Service', 'OfferCatalog', 'Product', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'diesel fuel delivery near me',
      'diesel truck repair 24 hour',
      'fleet fuel delivery account',
      'oilfield supplier api spec q1',
      'diesel injector repair near me',
      'bulk fuel delivery for farms',
      'mobile diesel mechanic fleet service',
      'tank cleaning for diesel storage',
    ],
    journey: [
      {
        stage: 'Need arises',
        t: 'Searches at the moment of need',
        d: 'A fleet manager or site lead searches for a named service and a town, often after hours.',
      },
      {
        stage: 'Finds a page',
        t: 'Lands on the right service page',
        d: 'The page names the service, the area served and the emergency line and hours, so the visitor does not have to read the whole site.',
      },
      {
        stage: 'Calls or requests',
        t: 'Calls, or sends a quote or fleet form',
        d: 'The call is tracked, and the form goes straight into the CRM pipeline with the service and location attached.',
      },
      {
        stage: 'Becomes a repeat account',
        t: 'Gets the first job, then reorders',
        d: 'Automated reminders and a clean account record make the second order easier to win than the first.',
      },
    ],
    calculator: {
      leadLabel: 'Calls and fleet form leads per month',
      valueLabel: 'Average account value (first year)',
      defaultLeads: 30,
      defaultCloseRate: 35,
      defaultValue: 2400,
    },
    pullQuote:
      'A fuel company with good trucks and no findable page still loses jobs to the competitor who answers the phone at midnight. The website should be the first person on that line.',
    faqs: [
      {
        q: 'Do you work with fuel distributors that already have a website?',
        a: 'Yes. Most of the work is cleaning up what is there: splitting one busy homepage into service and town pages, fixing phone and form tracking, and adding the fleet paperwork buyers look for. We only rebuild a site when the current one is holding back search.',
      },
      {
        q: 'Can you put a 24/7 emergency number on the site?',
        a: 'If the business answers 24/7, the number and hours go on the site and in the Google Business Profile. If it does not, we will not claim it. A clear after-hours message is better than a promise the team cannot keep.',
      },
      {
        q: 'How do you handle USDOT and FMCSA details on a fleet site?',
        a: 'We can publish your USDOT and MC numbers, insurance details and a safety contact so a fleet manager can verify them quickly. We do not give legal or compliance advice, so your compliance team should review the wording on any regulatory page.',
      },
      {
        q: 'Is oilfield supplier marketing different from fuel marketing?',
        a: 'The search behavior is different. Oilfield buyers check quality systems, standards such as API Spec Q1 and vendor onboarding forms before they call. We build pages for those answers and keep every claim tied to what your company has documented.',
      },
    ],
    related: ['logistics', 'materials-handling', 'energy-renewables'],
  },
  {
    slug: 'distribution',
    name: 'Distribution',
    navLabel: 'Distribution',
    serviceName: 'Industrial distribution marketing',
    group: 'industrial-logistics',
    layout: 'dashboard',
    accent: 'amber',
    metaTitle: 'Distributor Marketing: Catalog Pages and Quote Requests',
    metaDescription:
      'We build category pages, put ads behind pages drawing quote requests, and track each request in your CRM. AI assistants can describe your catalog accurately.',
    eyebrow: 'Industrial and wholesale distributors',
    h1: 'Category pages and quote carts for buyers who search by part number',
    lead:
      'Most buyers arrive with a part number, so the catalog and quote path need to be clear. Budget goes behind the category pages already drawing quote requests, every request is sent into your CRM with reminders, and we keep spec data consistent so AI assistants can find accurate specs when buyers ask for a supplier.',
    buyerContext:
      'Buyers are maintenance, repair and operations leads, purchasing agents and contractors. They search by part number, spec or brand, such as stainless ball valve 316 distributor or bearing cross reference. They want pricing by quantity and lead time, and they compare two or three distributors before they request a quote.',
    painPoints: [
      {
        t: 'Catalog pages are thin or duplicated',
        d: 'Thousands of SKUs share one description template, which gives Google little to rank. Filter combinations create URLs that copy each other and waste crawl budget.',
      },
      {
        t: 'Buyers search by part number and spec',
        d: 'A buyer types a part number or a spec like 1 inch 316 stainless ball valve. If the page only shows a PDF or a grid image, search has nothing to read.',
      },
      {
        t: 'Quote requests stall',
        d: 'Buyers want pricing by quantity and lead time. A quote form with no context means the sales team spends the first call asking for basic details.',
      },
      {
        t: 'Brand and line card pages are missing',
        d: 'Brand pages are a search asset, but many distributors have no page for each line they carry. Brand searches go to the manufacturer or to a competitor.',
      },
    ],
    playbook: [
      {
        service: 'seo',
        t: 'Category and facet SEO',
        d: 'Category pages carry the main keyword work. Faceted navigation is set so only useful filter combinations are indexable, and the rest point a canonical tag back to the category.',
      },
      {
        service: 'web-design-and-build',
        t: 'B2B quote cart and account pages',
        d: 'A quote cart that keeps line items, quantities and ship-to addresses. Logged-in buyers see contract pricing and order history where the business uses accounts.',
      },
      {
        service: 'geo',
        t: 'Product facts AI tools can cite',
        d: 'Clear spec tables, compatibility notes and approved-manufacturer lists written as plain text, so ChatGPT, Perplexity and Google AI Overviews quote the correct spec when a buyer asks.',
      },
      {
        service: 'aeo',
        t: 'Spec and compatibility Q&A',
        d: 'Questions buyers actually ask, such as which gasket material suits a given temperature, answered in short blocks with a clear source and review date.',
      },
      {
        service: 'paid-ads',
        t: 'Google Search for part numbers and brands',
        d: 'Search campaigns for part numbers and brand names, with ads sent to the matching product or line card page. Negative keywords keep spend away from job seekers and DIY searches.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Quote and account pipeline',
        d: 'Quote requests become deals in HubSpot or GoHighLevel with the account, line card and expected volume attached. Reps can see which quotes have been open the longest.',
      },
      {
        service: 'automation',
        t: 'Reorder reminders and quote follow-up',
        d: 'Accounts that buy on a cycle get a reorder reminder before their usual date. Open quotes get a follow-up sequence sent from a named rep.',
      },
    ],
    technical: {
      heading: 'Catalog architecture and tracking',
      intro:
        'A distributor site is mostly catalog. The technical work is deciding which pages Google should index, how product data is structured and how quote activity gets measured.',
      items: [
        {
          label: 'Faceted navigation rules',
          detail:
            'Filters such as size, material and rating are crawlable only for combinations with search demand. Other combinations carry a canonical tag to the parent category, and the sitemap lists only the indexable URLs.',
        },
        {
          label: 'Canonical and variant handling',
          detail:
            'SKU variants that share a description point to one canonical product URL. Category pagination uses clean URLs with a unique title on each page, and canonical tags are checked on every template.',
        },
        {
          label: 'Product and ProductModel markup',
          detail:
            'Each product is a Product with brand, sku, mpn and gtin where they exist. Variants that differ by size or material are ProductModel entries, and each line card is an ItemList of product URLs.',
        },
        {
          label: 'Structured catalog feed',
          detail:
            'A product feed is exported from the ERP or PIM as CSV or XML, validated for required fields, with a change log so price and availability updates reach the feed every day.',
        },
        {
          label: 'Category page speed',
          detail:
            'Category pages with large image grids should aim for Largest Contentful Paint at or under 2.5 seconds, using lazy-loaded thumbnails with set width and height. The filter controls should respond within Interaction to Next Paint at or under 200 milliseconds, and Cumulative Layout Shift should stay at or under 0.1 on the spec tables.',
        },
        {
          label: 'Quote form events in GA4',
          detail:
            'Add to quote, quote submit and account request are separate events. The SKU count and an order value range go in as parameters, so the report shows where buyers drop out.',
        },
        {
          label: 'Offline conversion import from CRM to Google Ads',
          detail:
            'Quotes that become orders are sent back to Google Ads with the click ID, so search bidding is judged on won accounts and not on form fills.',
        },
      ],
    },
    schemaTypes: ['Organization', 'Product', 'ProductModel', 'OfferCatalog', 'ItemList', 'BreadcrumbList', 'FAQPage', 'Service'],
    searchQueries: [
      'industrial distributor near me',
      'wholesale fasteners by part number',
      'stainless ball valve 316 distributor',
      'bearing cross reference lookup',
      'b2b quote request industrial supplies',
      'authorized distributor of hydraulic hose',
      'mro supplies wholesale account',
      'line card for industrial distributor',
    ],
    journey: [
      {
        stage: 'Needs a part',
        t: 'Searches by part number or spec',
        d: 'A buyer types a part number, a size or a spec and expects a page that answers it.',
      },
      {
        stage: 'Compares options',
        t: 'Opens a category and filters',
        d: 'The category page shows the right filters and a spec table, so the buyer can narrow the choice in a few clicks.',
      },
      {
        stage: 'Requests pricing',
        t: 'Adds items to a quote cart',
        d: 'The cart keeps quantities and ship-to details, so the request is complete when it reaches sales.',
      },
      {
        stage: 'Opens an account',
        t: 'Becomes a standing account',
        d: 'The first order sets up contract pricing and a reorder reminder, which keeps the account active.',
      },
    ],
    calculator: {
      leadLabel: 'Quote requests per month',
      valueLabel: 'Average account value (first year)',
      defaultLeads: 40,
      defaultCloseRate: 20,
      defaultValue: 6500,
    },
    pullQuote:
      'A distributor catalog is only as good as the pages Google can read. If the part numbers live in a PDF, the sales team answers the same question on the phone every day.',
    faqs: [
      {
        q: 'Should every SKU have its own page?',
        a: 'Not always. SKUs with real search demand and distinct specs earn their own page. Others sit in a clean variant table on the parent product page, so the site does not fill up with near-duplicate pages.',
      },
      {
        q: 'Will faceted navigation hurt our rankings?',
        a: 'It can, if every filter combination is crawlable. We limit indexing to the useful combinations, set canonical tags on the rest, and check server logs to see where crawlers spend their time.',
      },
      {
        q: 'Can you connect the quote cart to our ERP?',
        a: 'Often, but it depends on the system. We will look at what your ERP or PIM can export or accept before we promise a sync. Until then, a structured CSV export and a clear quote form are a workable start.',
      },
      {
        q: 'Do you write the product descriptions?',
        a: 'We build the templates and spec fields, and we help write the top-selling descriptions. Your product team should check every technical claim against the manufacturer data sheet.',
      },
    ],
    related: ['materials-handling', 'packaging', 'logistics'],
  },
  {
    slug: 'energy-renewables',
    name: 'Energy & Renewables',
    navLabel: 'Energy & renewables',
    serviceName: 'Renewable energy marketing',
    group: 'industrial-logistics',
    layout: 'journey',
    accent: 'green',
    metaTitle: 'Solar and Battery Installer Marketing: Quotes and Follow-Up',
    metaDescription:
      'We build city pages for solar and battery installers, put ads behind pages drawing quotes and track contracts in a CRM, so AI tools can describe your installs.',
    eyebrow: 'Solar, storage and EV charging',
    h1: 'Installer marketing for the buyer who compares proposals for weeks',
    lead:
      'Solar and EV buyers compare several proposals over weeks, and a quote left unanswered tends to lose out. Ads go behind the pages already drawing quote requests, CRM follow-up runs after every proposal, and incentive dates are kept current on every page, so an assistant comparing quotes has the same dates to weigh.',
    buyerContext:
      'Homeowners, property managers, facilities leads and commercial energy buyers search by service and city, such as solar installer near me or commercial EV charger installation. They compare quotes side by side, read reviews and ask whether the installer handles utility interconnection paperwork. Commercial buyers want a site assessment before they discuss pricing.',
    painPoints: [
      {
        t: 'Long sales cycles lose leads',
        d: 'A solar or storage quote can take weeks. Without a follow-up sequence the lead goes cold while the buyer talks to a competitor who called back first.',
      },
      {
        t: 'Incentive pages go stale',
        d: 'Incentive rules change often. Pages that quote old figures hurt trust, so we write them in general terms and keep the sources and review dates in one place.',
      },
      {
        t: 'Interconnection and permits are open questions',
        d: 'Buyers want to know how long utility approval and permits take. A page that explains the steps honestly reads better than a vague promise.',
      },
      {
        t: 'Financing questions block the quote',
        d: 'Many buyers want a rough monthly estimate before they call. A simple calculator with clear inputs reduces back and forth and gives sales a better first call.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Service pages for each technology',
        d: 'Separate pages for residential solar, battery storage, EV charger installation and commercial energy, each with the process, permit steps and service area.',
      },
      {
        service: 'seo',
        t: 'Local search for installer terms',
        d: 'Service and city pages built around terms such as solar installer and battery backup installation. Each page has its own content, not a copied list of city names.',
      },
      {
        service: 'google-business-profile',
        t: 'Profiles for each office and crew base',
        d: 'Each office or crew base has a profile with its service categories, photos of finished jobs and review replies the team writes personally.',
      },
      {
        service: 'paid-ads',
        t: 'Google Search and Meta campaigns',
        d: 'Search for high-intent installer terms, and Meta for homeowner audiences inside defined service areas. Spend is judged on quote requests, not on clicks.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Quote and site-visit pipeline',
        d: 'Leads move from call to site visit, proposal and signed contract in GoHighLevel or HubSpot, with utility and financing status recorded on each deal.',
      },
      {
        service: 'automation',
        t: 'Follow-up for long quotes',
        d: 'Scheduled emails and texts after a proposal goes out, a reminder before the proposal expires, and a check-in after the site visit.',
      },
      {
        service: 'ai-systems',
        t: 'AI intake for quote questions',
        d: 'A chat assistant collects the roof or site details, the service type and the timeline, then books the site visit. It does not give a final price or promise an incentive amount.',
      },
    ],
    technical: {
      heading: 'Technical details for energy sites',
      intro:
        'Energy sites carry financing and eligibility language, so the technical work covers page structure, calculator behavior and tracking that connects ad spend to signed contracts.',
      items: [
        {
          label: 'Service and city page structure',
          detail:
            'One URL per technology and per primary city, for example /solar-installation/ and /solar-installation/city-name/. Service or LocalBusiness markup names the area served, and each page links back to its parent technology page.',
        },
        {
          label: 'Calculator performance and accessibility',
          detail:
            'The financing calculator is a client-side component that loads after first paint, so it does not block LCP. Inputs have visible labels, and the result is announced with aria-live and repeated as plain text.',
        },
        {
          label: 'Service page speed',
          detail:
            'We aim for Largest Contentful Paint at or under 2.5 seconds on service pages with a hero photo, Interaction to Next Paint at or under 200 milliseconds on the quote form and calculator, and Cumulative Layout Shift at or under 0.1, so banners that load late do not move the page. On your own site, heavy hero video is best kept off mobile so pages load quickly on a phone.',
        },
        {
          label: 'Offline conversion import from CRM to Google Ads',
          detail:
            'Signed contracts are imported back to Google Ads with the click ID and contract value, so bidding optimizes for signed jobs and not only for calls or forms.',
        },
        {
          label: 'GA4 events for the quote funnel',
          detail:
            'Calculator use, quote start, site visit booked and proposal sent are separate GA4 events. The funnel report shows where long sales cycles lose buyers.',
        },
        {
          label: 'FAQ and process content',
          detail:
            'FAQPage markup is used only for questions that appear on the page and are visible to users. Process steps sit in ordered HTML lists, which keeps them readable by people and by AI tools.',
        },
        {
          label: 'Review dates and change log',
          detail:
            'Pages that mention incentives, rebates or interconnection timelines carry a last-reviewed date and a source note. The CMS keeps an edit history, so outdated text is found and replaced.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Service', 'FAQPage', 'BreadcrumbList', 'WebPage'],
    searchQueries: [
      'solar installer near me',
      'home battery backup installer',
      'commercial solar installer quote',
      'ev charger installation for commercial parking',
      'level 2 ev charger installer near me',
      'solar permit timeline by city',
      'utility interconnection application help',
      'battery storage installation cost',
    ],
    journey: [
      {
        stage: 'Researches options',
        t: 'Looks up the technology and city',
        d: 'A homeowner or facilities lead searches for solar, storage or EV charging in their city and reads the process page.',
      },
      {
        stage: 'Checks the numbers',
        t: 'Uses the calculator',
        d: 'The calculator gives a rough monthly figure from inputs the visitor controls, which makes the first call more specific.',
      },
      {
        stage: 'Books a visit',
        t: 'Requests a site visit or quote',
        d: 'The form sends the address, service and timeline to the CRM, and a follow-up sequence starts the same day.',
      },
      {
        stage: 'Signs the proposal',
        t: 'Signs and moves to install',
        d: 'The signed contract is recorded in the CRM and sent to Google Ads, so campaigns learn which searches end in signed work.',
      },
    ],
    calculator: {
      leadLabel: 'Site visits and quote requests per month',
      valueLabel: 'Average contract value',
      defaultLeads: 25,
      defaultCloseRate: 30,
      defaultValue: 18000,
    },
    pullQuote:
      'Installers rarely lose because their work is worse. They lose because the quote sits unanswered in an inbox. Follow-up is part of the product.',
    faqs: [
      {
        q: 'Can you write about incentives on our pages?',
        a: 'Yes, in general terms. Incentive rules change, so we keep pages current and link to the official program source rather than repeating amounts. Your team confirms eligibility with each customer.',
      },
      {
        q: 'Do you handle utility interconnection or permits?',
        a: 'No. We can explain the typical steps on your pages and build a checklist for customers, but the filings are done by your team. We keep timeline language honest, since approval times vary by utility and city.',
      },
      {
        q: 'Is the financing calculator accurate?',
        a: 'It is an estimate built from the inputs you set, such as system size, loan term and rate. It is labeled as an estimate and does not replace a written quote from your finance partner.',
      },
      {
        q: 'How do you connect ad spend to signed jobs?',
        a: 'The CRM sends signed contracts back to Google Ads as offline conversions with the click ID. That lets bidding focus on contracts, not form fills. The gap between a quote and a signature means results take time to read.',
      },
    ],
    related: ['electricians', 'industrial', 'diesel-oil-gas'],
  },
  {
    slug: 'logistics',
    name: 'Logistics',
    navLabel: 'Logistics',
    serviceName: 'Logistics marketing',
    group: 'industrial-logistics',
    layout: 'split',
    accent: 'teal',
    metaTitle: 'Logistics Marketing: Lane Pages, Quotes and Carrier Leads',
    metaDescription:
      'We build lane pages, put ads behind pages drawing quotes, and split shipper and carrier leads in your CRM. AI tools can describe your lanes accurately.',
    eyebrow: '3PLs, brokers and carriers',
    h1: 'Be the broker shippers call first: lane pages, ads and CRM follow-up',
    lead:
      'Freight buyers judge brokers on speed and trust, so the lane pages must show both. Ads go behind the lane pages already drawing quotes, each form routes to its own CRM pipeline with automated follow-up, and MC and USDOT numbers stay consistent across listings, so a shipper asking an assistant for a broker has the same authority numbers to check.',
    buyerContext:
      'Shippers are logistics managers and procurement leads who search by mode and lane, such as LTL shipping from Dallas to Atlanta. Carriers and owner-operators search for freight brokers that load consistently or trucking companies with dedicated lanes. Both check MC and USDOT numbers before they trust a company, so those numbers need to appear early on the page.',
    painPoints: [
      {
        t: 'Generic service pages',
        d: 'A page that says we offer freight solutions does not tell a shipper which lanes, equipment or freight types you cover. Search engines and buyers both skip it.',
      },
      {
        t: 'Shippers and carriers land on the same page',
        d: 'A carrier looking for loads sees a shipper quote form, and a shipper sees driver recruiting. Both leave, and the form data gets mixed up in the CRM.',
      },
      {
        t: 'Trust details are hidden',
        d: 'Shippers want to verify MC and USDOT numbers, insurance and safety information. When those are missing or sit inside a PDF, the buyer moves on to a company that shows them.',
      },
      {
        t: 'Quote requests missing details',
        d: 'Without origin, destination, weight and freight class, sales spends the first call collecting basics. A structured quote form cuts that down.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Lane, service and quote pages',
        d: 'Lane pages for your main origin and destination pairs, service pages for LTL, FTL, drayage, warehousing and fulfillment, and a quote form that asks for what the team needs.',
      },
      {
        service: 'seo',
        t: 'Lane and service keyword work',
        d: 'Keyword research on terms such as LTL freight quote and dry van carrier in a region. Each lane page covers only the lanes the company actually runs.',
      },
      {
        service: 'google-business-profile',
        t: 'Office and terminal profiles',
        d: 'Each office, terminal or warehouse has a profile with service categories, hours and photos of the facility. Reviews get replies from the team.',
      },
      {
        service: 'paid-ads',
        t: 'Search campaigns for shipper terms',
        d: 'Google Search campaigns for shipper intent on the lanes you serve. Carrier recruiting runs in a separate campaign with its own landing page and budget.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Separate shipper and carrier pipelines',
        d: 'Shipper quotes and carrier onboarding are two pipelines in HubSpot or GoHighLevel, so sales and recruiting each work their own queue.',
      },
      {
        service: 'automation',
        t: 'Quote follow-up and onboarding reminders',
        d: 'Quotes that go unanswered within a set time get a follow-up. Carrier applications that stall get a reminder for missing documents, such as an insurance certificate.',
      },
      {
        service: 'ai-systems',
        t: 'AI chat for order status and FAQs',
        d: 'A chat assistant answers common questions about services, lanes and document requirements, and sends order status requests to the customer\'s tracking link or to a person.',
      },
    ],
    technical: {
      heading: 'Lane pages and structured data',
      intro:
        'Logistics sites are mostly lanes, services and documents. The technical work makes each lane a unique, crawlable page and keeps shipper and carrier data separate in tracking.',
      items: [
        {
          label: 'Lane page URL and template rules',
          detail:
            'Lane pages follow a pattern such as /lanes/origin-to-destination/, with a unique title, the mode and equipment in the H1, and links from the origin and destination hubs. Pages exist only for lanes you run.',
        },
        {
          label: 'Trust numbers in header and footer',
          detail:
            'MC and USDOT numbers appear as text, not an image, in the same place on every page, and they match the FMCSA record. The same numbers are included in the Organization markup.',
        },
        {
          label: 'Service and lane schema',
          detail:
            'Services use Service markup with areaServed for the lanes or regions covered. The lane index is an ItemList of lane URLs, and BreadcrumbList follows the origin-to-destination path.',
        },
        {
          label: 'Lane page speed',
          detail:
            'Lane pages with maps or photos target Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds on the quote form, and Cumulative Layout Shift at or under 0.1 where the rate table loads after first paint.',
        },
        {
          label: 'Quote form events and lead routing',
          detail:
            'Each quote form sends a GA4 quote_submit event with lane and mode as parameters. The CRM routes shipper and carrier submissions to separate pipelines by form ID.',
        },
        {
          label: 'Offline conversion import from CRM to Google Ads',
          detail:
            'Quotes that become booked shipments are sent back to Google Ads with the click ID, so search spend is judged on booked freight and not on form fills.',
        },
        {
          label: 'Call tracking on lane and service pages',
          detail:
            'Tracked phone numbers appear on lane and service pages. Each call is logged as a GA4 phone_call_click event and linked to the page that generated it.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Service', 'ItemList', 'BreadcrumbList', 'FAQPage', 'WebPage'],
    searchQueries: [
      'ltl freight quote',
      'freight broker for small business',
      'dedicated lane trucking company',
      'drayage service near port',
      'third party logistics warehouse and fulfillment',
      'truckload carrier hiring owner operators',
      'freight broker mc number lookup',
      'cross dock warehouse near me',
    ],
    journey: [
      {
        stage: 'Has a freight need',
        t: 'Searches by mode and lane',
        d: 'A shipper searches for LTL or truckload on a lane. A carrier searches for loads or for a broker that pays on time.',
      },
      {
        stage: 'Checks the company',
        t: 'Verifies MC and USDOT numbers',
        d: 'The header and footer show the numbers, and the about page links to the FMCSA record, so the visitor can check before calling.',
      },
      {
        stage: 'Sends a quote or application',
        t: 'Submits the right form',
        d: 'Shippers send lane details and freight class. Carriers send authority and insurance documents. Each goes to its own pipeline.',
      },
      {
        stage: 'Books and repeats',
        t: 'Books the first load',
        d: 'The first booking starts account setup, and reorder reminders keep recurring lanes on the calendar.',
      },
    ],
    calculator: {
      leadLabel: 'Quote requests per month',
      valueLabel: 'Average account value (first year)',
      defaultLeads: 35,
      defaultCloseRate: 18,
      defaultValue: 9000,
    },
    pullQuote:
      'Shippers and carriers both want to feel like they are the only person on the page. If the site treats them the same, it will lose both.',
    faqs: [
      {
        q: 'Should carriers and shippers be on the same website?',
        a: 'They can share a domain, but we would separate the paths and forms. Mixing them confuses search engines and buyers, and muddies the CRM data. A shared header and footer is fine.',
      },
      {
        q: 'Do you create a page for every lane?',
        a: 'Only for lanes you run regularly. Thin pages for lanes you do not serve hurt the site and set the wrong expectations. We start with your top lanes and add more as the data supports them.',
      },
      {
        q: 'How do you show our FMCSA and DOT details?',
        a: 'We publish the MC and USDOT numbers as text and link to the FMCSA record. We do not describe your authority or insurance status beyond what your documents confirm. Your compliance team should review any safety or regulatory wording.',
      },
      {
        q: 'Can you help with carrier recruiting?',
        a: 'Yes, through a separate funnel with its own pages, campaigns and pipeline. Carrier recruiting is a different buyer with different questions, so it does not share the shipper landing pages.',
      },
    ],
    related: ['distribution', 'diesel-oil-gas', 'packaging'],
  },
  {
    slug: 'materials-handling',
    name: 'Materials Handling',
    navLabel: 'Materials handling',
    serviceName: 'Materials handling marketing',
    group: 'industrial-logistics',
    layout: 'editorial',
    accent: 'violet',
    metaTitle: 'Forklift and Racking Dealer Marketing: Rental and Parts',
    metaDescription:
      'We build rental and parts pages for dealers, put ads behind pages drawing quote requests, and add CRM pipelines. AI tools can describe your rentals accurately.',
    eyebrow: 'Forklift, conveyor and racking dealers',
    h1: 'Rental and parts pages, ads and CRM follow-up for warehouse buyers',
    lead:
      'Warehouse buyers rent, buy or repair, and each asks a different question. The rental and parts pages already drawing quote requests get the ad budget, leads flow into separate CRM pipelines with reminders, and we keep rental, parts and training facts consistent so AI assistants can describe you accurately when buyers ask who to contact.',
    buyerContext:
      'Warehouse managers, plant engineers and operations leads search for forklift rental near me, used reach trucks, racking inspection or conveyor repair. Many are deciding between renting and buying and want a clear comparison. Safety managers search for operator training requirements, so training content often brings in the first visit.',
    painPoints: [
      {
        t: 'Rental and purchase are mixed together',
        d: 'A buyer comparing rental against purchase needs a page for each path. One combined page answers neither well, and the sales team ends up explaining the difference on every call.',
      },
      {
        t: 'Parts lookups go unfound',
        d: 'Parts and service buyers search by model number or part name. If parts are not listed with model and manufacturer compatibility, the search goes to a parts marketplace.',
      },
      {
        t: 'Dealer territories are unclear',
        d: 'Manufacturers and dealers both assign territories. Without territory pages, a buyer in the next county may not know which dealer covers them.',
      },
      {
        t: 'Safety content is not used',
        d: 'Operator training and inspection topics are a real search need. Few dealers publish plain, accurate guidance on them, so the content can earn trust before the sale.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Rental, purchase and parts sections',
        d: 'Separate sections for rental terms, new and used equipment, and parts and service, with a model-based parts finder and a quote request on each one.',
      },
      {
        service: 'seo',
        t: 'Equipment and territory keyword work',
        d: 'Keyword work on terms such as used reach truck and racking repair, with territory pages for each metro area the dealership actually serves.',
      },
      {
        service: 'aeo',
        t: 'Plain answers to buyer questions',
        d: 'Short, structured answers to questions such as rent or buy a forklift and how often racking should be inspected, each with a clear source and review date.',
      },
      {
        service: 'google-business-profile',
        t: 'Profiles for each branch',
        d: 'Each branch and service location has its own profile with service categories and hours. The service area settings match the territory pages on the site.',
      },
      {
        service: 'paid-ads',
        t: 'Search campaigns for rental and parts',
        d: 'Google Search campaigns for rental and parts terms in each territory, with separate budgets. Campaigns for models the dealer does not stock are paused.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Rental and sales pipelines',
        d: 'Rental inquiries, equipment purchases and parts quotes are separate pipelines in HubSpot or GoHighLevel, each with the territory and equipment type recorded.',
      },
      {
        service: 'automation',
        t: 'Rental return and service reminders',
        d: 'Rental customers get a reminder before the return date. Service customers get a reminder when a maintenance interval comes due, based on the dealer\'s service records.',
      },
    ],
    technical: {
      heading: 'Parts pages, territories and structured data',
      intro:
        'Dealer sites have deep catalogs and many local pages. The technical work focuses on parts pages search can index, clear territory URLs and tracking that separates rental leads from parts leads.',
      items: [
        {
          label: 'Parts and model page structure',
          detail:
            'Parts are listed in crawlable HTML tables by manufacturer and model, with part number, description and compatibility. A model-number page links to each model. Nothing lives only in an image or a PDF.',
        },
        {
          label: 'Territory page URLs',
          detail:
            'Territory pages follow a pattern such as /forklift-rental/county-or-metro/. Each has unique content about the actual service area, the branch that covers it and the response times the dealer can support.',
        },
        {
          label: 'Product and ProductModel markup',
          detail:
            'New and used units are Product entries, with the manufacturer and model expressed as ProductModel. Rental-only offers are described as Service or OfferCatalog entries, so they do not read as units for sale.',
        },
        {
          label: 'Equipment page speed',
          detail:
            'Equipment pages with large photos should use compressed images with set dimensions. The targets are Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds on the parts finder, and Cumulative Layout Shift at or under 0.1 on parts tables as filters load.',
        },
        {
          label: 'GA4 events for rental and parts intent',
          detail:
            'Rental quote, parts search and service request are separate events. The parts finder logs the search term and whether a result was clicked, without storing customer details.',
        },
        {
          label: 'Offline conversion import from CRM to Google Ads',
          detail:
            'Closed rental contracts and equipment sales are sent back to Google Ads with the click ID, so search budget follows revenue and not only form fills.',
        },
        {
          label: 'Training content with review dates',
          detail:
            'OSHA 1910.178 content is written as general education on powered industrial truck requirements, with a visible review date and a link to the official text. Training for a specific site is the employer\'s responsibility.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Product', 'ProductModel', 'OfferCatalog', 'Service', 'TechArticle', 'FAQPage', 'BreadcrumbList', 'ItemList'],
    searchQueries: [
      'forklift rental near me',
      'used reach truck for sale',
      'racking inspection company',
      'conveyor belt replacement parts',
      'osha powered industrial truck training',
      'forklift parts by model number',
      'rent or buy forklift',
      'pallet racking repair near me',
    ],
    journey: [
      {
        stage: 'Faces a handling problem',
        t: 'Searches by need and equipment',
        d: 'A warehouse manager searches for rental, a used unit or a repair, often with a model number in hand.',
      },
      {
        stage: 'Weighs rent or buy',
        t: 'Reads the rental and purchase pages',
        d: 'Separate pages explain the terms, the typical rental period and what is included, so the comparison is fair.',
      },
      {
        stage: 'Asks for a quote or part',
        t: 'Submits a quote or parts request',
        d: 'The form asks for model, serial number and site location, so the dealer can check stock and response time on the first call.',
      },
      {
        stage: 'Comes back for service',
        t: 'Books service and reorders',
        d: 'Maintenance and parts reminders bring the customer back for inspections and consumables.',
      },
    ],
    calculator: {
      leadLabel: 'Quote requests per month',
      valueLabel: 'Average equipment or rental value (first year)',
      defaultLeads: 18,
      defaultCloseRate: 30,
      defaultValue: 12000,
    },
    pullQuote:
      'Most forklift buyers do not want a sales pitch. They want to know which unit fits their aisle, what training they need and who answers when a truck is down.',
    faqs: [
      {
        q: 'Should rental and purchase be on one page?',
        a: 'We would split them. Renters and buyers ask different questions, and each page can give a direct answer. A short comparison section can link to both.',
      },
      {
        q: 'Can you put our parts catalog on the site?',
        a: 'Yes, if the parts list is accurate and kept up to date. We build it as crawlable HTML with model and part number, and the data should come from your parts system or a regular export.',
      },
      {
        q: 'Do you write OSHA training content?',
        a: 'We can write general educational content on the powered industrial truck standard, 29 CFR 1910.178, and link to the official text. Training requirements for a specific site are the employer\'s responsibility, so your safety team should review the page.',
      },
      {
        q: 'Will this help with manufacturer-branded pages?',
        a: 'Sometimes. Dealer pages can rank for brand terms, but we keep the wording to what your dealership is authorized to say, and we use manufacturer names as text only where the relationship allows it.',
      },
    ],
    related: ['oem', 'distribution', 'logistics'],
  },
  {
    slug: 'packaging',
    name: 'Packaging',
    navLabel: 'Packaging',
    serviceName: 'Packaging marketing',
    group: 'industrial-logistics',
    layout: 'dashboard',
    accent: 'coral',
    metaTitle: 'Packaging Marketing: Spec Pages, Samples and CRM',
    metaDescription:
      'We build spec pages for makers, put ads behind pages drawing samples, and track samples to quotes in your CRM. AI tools can describe your specs accurately.',
    eyebrow: 'Packaging manufacturers',
    h1: 'Spec pages and sample follow-up for buyers who check board grade',
    lead:
      'Before a run, packaging buyers want the board grade, the minimum order and a sample. Spec pages already drawing samples get the ad spend, each sample request connects to your CRM pipeline with follow-up, and we keep spec data consistent so AI assistants can find accurate numbers when buyers ask for a supplier.',
    buyerContext:
      'Brand managers, operations leads and procurement teams search for terms such as custom corrugated boxes, flexible pouch manufacturer or contract packaging services. They check board grade, burst strength, minimum order quantity and lead time before they request a quote. Food and consumer product buyers also ask about food-contact compliance.',
    painPoints: [
      {
        t: 'Specs are buried or missing',
        d: 'Buyers look for ECT, burst strength, board grade and dimensions. If those numbers only sit in a catalog PDF, search cannot read them and buyers ask the same questions again.',
      },
      {
        t: 'Minimum order quantities surprise buyers',
        d: 'Startups and small brands expect a clear minimum before they start a quote. When MOQ is hidden, the first call ends with a no and the lead is lost.',
      },
      {
        t: 'Sample requests take too long',
        d: 'A sample request with no form, no shipping details and no spec selection becomes a week of email. A short, structured flow gets samples out sooner.',
      },
      {
        t: 'Food-contact questions get vague answers',
        d: 'Food and consumer goods buyers ask about compliance. A vague answer loses the deal, and an overclaim creates a bigger problem. The page has to say exactly what the documentation covers.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Spec pages and sample request flow',
        d: 'Pages for corrugated, flexible and contract packaging, each with a spec table, MOQ and lead time, and a sample request form that collects size, material and use case.',
      },
      {
        service: 'seo',
        t: 'Packaging keyword work',
        d: 'Keyword research on terms such as custom mailer boxes and stand up pouch manufacturer, mapped to pages that show real specs rather than generic copy.',
      },
      {
        service: 'aeo',
        t: 'Spec questions answered directly',
        d: 'Short answers to questions such as what ECT means for a shipping box and why MOQ changes with print method, with a note on what drives each number.',
      },
      {
        service: 'geo',
        t: 'Spec facts AI tools can quote',
        d: 'Plain-text spec tables and material descriptions, so ChatGPT, Perplexity and Google AI Overviews can quote the right board grade and burst strength.',
      },
      {
        service: 'paid-ads',
        t: 'Google Search for buyers with a spec in mind',
        d: 'Search campaigns for custom packaging terms and material names, with ads that point to the matching spec page and a sample request button. Meta is used only for awareness, if at all.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Sample and quote pipeline',
        d: 'Sample and quote requests are separate pipelines in HubSpot or GoHighLevel, with material, quantity and ship date recorded. Samples that do not convert get a follow-up task.',
      },
      {
        service: 'automation',
        t: 'Sample follow-up and reorder reminders',
        d: 'Samples get a follow-up after they ship and a check-in when the trial period should be ending. Repeat customers get a reorder reminder ahead of their usual run date.',
      },
    ],
    technical: {
      heading: 'Spec data, catalog markup and tracking',
      intro:
        'Packaging sites carry a lot of technical data. The work is making spec data crawlable, keeping MOQ and lead time consistent, and tracking sample requests through to orders.',
      items: [
        {
          label: 'Spec table structure',
          detail:
            'Specs such as board grade, ECT, burst strength, caliper and dimensions are HTML tables with units in the header row. The same values feed the product data file, so the page and the feed never disagree.',
        },
        {
          label: 'Product and ProductModel markup',
          detail:
            'Each packaging line is a Product. Each size or material combination with its own spec is a ProductModel with a unique SKU. Offers are only marked up when pricing is actually published.',
        },
        {
          label: 'Spec sheets as HTML first',
          detail:
            'Spec sheets are published as HTML pages with a linked PDF for download. The PDF is a copy of the page, not the only place the numbers exist.',
        },
        {
          label: 'Product page speed',
          detail:
            'On product pages with large photos, we measure Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds on the sample form, and Cumulative Layout Shift at or under 0.1 on spec tables. Images use modern formats with set dimensions.',
        },
        {
          label: 'GA4 events for the sample funnel',
          detail:
            'Spec view, sample start, sample submit and quote request are separate GA4 events with the product line as a parameter, so the report shows which lines move from spec page to sample.',
        },
        {
          label: 'Food-contact documentation pages',
          detail:
            'Compliance statements are limited to what the manufacturer documentation supports. Each claim links to its supporting document, and the page carries a review date. The site does not state FDA compliance for a material unless that documentation exists.',
        },
        {
          label: 'Offline conversion import from CRM to Google Ads',
          detail:
            'Quotes that turn into paid production orders are sent back to Google Ads with the click ID, so search bidding is judged on orders and not on sample requests.',
        },
      ],
    },
    schemaTypes: ['Organization', 'Product', 'ProductModel', 'OfferCatalog', 'ItemList', 'FAQPage', 'TechArticle', 'BreadcrumbList'],
    searchQueries: [
      'custom corrugated boxes minimum order',
      'flexible packaging manufacturer',
      'contract packaging services',
      'what does ect mean for boxes',
      'custom mailer boxes low minimum',
      'stand up pouch manufacturer',
      'food safe packaging supplier',
      'sample box request',
    ],
    journey: [
      {
        stage: 'Needs a package',
        t: 'Searches for a material or format',
        d: 'A brand manager searches for corrugated, pouch or contract packing, often with a size already in mind.',
      },
      {
        stage: 'Checks the spec',
        t: 'Reads the spec and MOQ',
        d: 'The spec table, board grade and minimum quantity sit on the first screen, so the buyer can rule a supplier in or out fast.',
      },
      {
        stage: 'Requests a sample',
        t: 'Submits the sample request',
        d: 'The form asks for size, material and use case, and the sample ships with a tracking number.',
      },
      {
        stage: 'Places a run',
        t: 'Gets a quote and orders',
        d: 'The quote uses the sample details, so the first order is a production run, and reorder reminders keep the account active.',
      },
    ],
    calculator: {
      leadLabel: 'Sample and quote requests per month',
      valueLabel: 'Average order value (first year)',
      defaultLeads: 22,
      defaultCloseRate: 15,
      defaultValue: 14000,
    },
    pullQuote:
      'A packaging company that puts burst strength on the first screen gets fewer casual browsers and more real buyers. Specs are a sales tool, not a technical appendix.',
    faqs: [
      {
        q: 'Should we publish every spec?',
        a: 'Publish the specs buyers compare, such as board grade, dimensions, ECT or burst strength, and MOQ. Internal tolerances and proprietary process details can stay out of public pages. We can help you decide where that line sits.',
      },
      {
        q: 'Do you write the compliance claims for food-contact packaging?',
        a: 'No. We build the page structure and link to what your documentation supports, but the claims must come from your compliance team and supplier declarations. We will not write a claim the documents do not back up.',
      },
      {
        q: 'Can you publish MOQ on the site?',
        a: 'Yes, when it is accurate for each product line. A clear MOQ up front filters out buyers who cannot meet it, which saves your sales team time.',
      },
      {
        q: 'Will search bring in sample requests?',
        a: 'It can, when the spec pages match the terms buyers search for and the sample form is short. We cannot promise a volume of requests, but we can show you the sample funnel in GA4 so you can see where people drop out.',
      },
    ],
    related: ['distribution', 'materials-handling', 'chemical-manufacturing'],
  },
];
