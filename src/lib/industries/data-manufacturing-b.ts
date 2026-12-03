import type { IndustryPage } from "./types";

/* Manufacturing page content, batch B: job shops, general manufacturing, OEMs,
   tube and pipe fabrication, and welding manufacturing. Slugs, navLabel, group,
   layout and accent match INDUSTRY_INDEX in types.ts. */

export const MANUFACTURING_B: IndustryPage[] = [
  {
    slug: "job-shops",
    name: "Job Shop",
    navLabel: "Job shops",
    serviceName: "Job shop marketing",
    group: "manufacturing",
    layout: "journey",
    accent: "green",
    metaTitle: "CNC Job Shop Marketing: Capability Pages and Drawing RFQs",
    metaDescription:
      "We build process pages, put ads behind pages drawing quotes, and automate CRM follow-up. Facts stay consistent so ChatGPT and Claude can describe the shop.",
    eyebrow: "CNC and job shops",
    h1: "Quote ads and process pages for buyers who send a print first",
    lead:
      "New work at a job shop usually starts with an RFQ, and the first quote often decides the account. We build process pages, ads go behind the pages already pulling quote requests, automate CRM follow-up and reorder reminders, and process facts stay consistent across pages, so an assistant asked who takes small runs has accurate process details to cite.",
    buyerContext:
      "Buyers are design engineers, buyers and procurement staff who need a part made to a print and a shop that holds the tolerance. They search by process and material, such as “5-axis CNC milling aluminum 6061 supplier” or “wire EDM stainless tooling”, and they check certifications before they call. A new account often starts with a small quote and grows into repeat orders, so the first contact matters.",
    painPoints: [
      {
        t: "Your work is buried under generic local searches",
        d: "Shops compete on broad terms like “machine shop near me” while buyers search for the exact process, material and tolerance they need. Pages that name each capability give those buyers a reason to stop on your site.",
      },
      {
        t: "Quote requests arrive without drawings or with the wrong file",
        d: "Email threads lose attachments, and buyers give up on forms that ask too much. A secure upload that takes STEP, IGES, DXF and PDF drawings, plus quantity, material and due date, gets you a request you can quote.",
      },
      {
        t: "Capability is hard to see at a glance",
        d: "A buyer deciding in two minutes needs the machines, work envelopes, materials and inspection equipment on one page, not in a PDF brochure.",
      },
      {
        t: "Quotes go quiet after they are sent",
        d: "A quote sits in an inbox while the buyer moves on to another shop. A tracked pipeline with reminders and a clear next step means every quote gets a second look.",
      },
    ],
    playbook: [
      {
        service: "web-design-and-build",
        t: "Capability pages for each process and material",
        d: "One page for each process you run, such as 5-axis milling, turning, wire EDM or surface grinding, and one for each material family you cut. Each page lists the machines, the work envelope, the tolerances you hold and the inspection you do. Separate pages matter because each one is a search target.",
      },
      {
        service: "seo",
        t: "Process and material search terms",
        d: "Buyers search for phrases like “wire EDM stainless steel prototypes” or “aluminum 6061 CNC machining supplier”. We map each phrase to a page you can rank for and keep titles, headings and internal links aligned with it.",
      },
      {
        service: "aeo",
        t: "Spec answers in plain text",
        d: "Short, checkable answers to questions such as what tolerance you hold on a 5-axis mill or which drawing formats you accept, written with your own numbers. The answers sit in the page text, not in images, so search engines and answer engines can read them.",
      },
      {
        service: "google-business-profile",
        t: "A local profile that matches the shop",
        d: "The profile lists your address, hours, service area and photos of the cells and the inspection room. Even shops that ship nationwide benefit, because local buyers and contractors still search for a shop near them and the profile confirms the business is real.",
      },
      {
        service: "paid-ads",
        t: "Google Search on process terms",
        d: "We run Google Search campaigns on process and material phrases, with negative keywords that keep out job seekers and hobbyists. We rarely spend on Meta for this audience, so we leave it out unless there is a clear reason to test it.",
      },
      {
        service: "crm-setup-and-management",
        t: "An RFQ pipeline in GoHighLevel or HubSpot",
        d: "Stages for RFQ received, drawing review, quoted, won and repeat. Each quote gets an owner and a follow-up date, and the source of every RFQ is recorded so you can see which channel brought the work.",
      },
      {
        service: "automation",
        t: "Quote follow-up and reorder reminders",
        d: "Automatic follow-up goes to the buyer a set number of days after a quote is sent, with an alert to your team if no reply comes. Customers who ordered before get a reorder reminder when their usual reorder window arrives.",
      },
    ],
    technical: {
      heading: "Site and tracking details for job shops",
      intro:
        "These are the parts of the build that matter for an RFQ-driven shop. Each one can be checked in the browser or in your CRM.",
      items: [
        {
          label: "Capability pages",
          detail:
            "One URL per process and material, with Service markup naming the process and the area served, and BreadcrumbList markup from each page back to the capabilities index.",
        },
        {
          label: "Secure RFQ form",
          detail:
            "Accepts STEP, IGES, DXF and PDF drawings. Required fields are quantity, material, finish, tolerance class and due date. Uploads are stored outside the public site, and each submission is emailed to your team and logged in the CRM with the drawing attached.",
        },
        {
          label: "Equipment list page",
          detail:
            "Each machine listed by type, make, model year, work envelope and control. Buyers can confirm a part fits before they send a drawing. The list is updated when a machine is added or sold.",
        },
        {
          label: "Capacity and lead time statement",
          detail:
            "A plain statement of current quote turnaround and production lead time, with the date it was last reviewed. It is updated on a set schedule so it does not go stale.",
        },
        {
          label: "Certifications as held",
          detail:
            "If the shop holds ISO 9001:2015, AS9100D or ITAR registration, each one gets its own line with the certificate number, issuing body and expiry date. ITAR registration is with the State Department’s DDTC under 22 CFR Part 122. Only list what the shop actually holds.",
        },
        {
          label: "RFQ form speed",
          detail:
            "The targets for the RFQ form and shop pages are Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, checked on mobile field data in Search Console. Shop photos are sized and compressed, and the RFQ form does not load heavy third-party scripts.",
        },
        {
          label: "Google Ads offline conversions",
          detail:
            "Qualified RFQs and won quotes from the CRM are sent back to Google Ads as offline conversions, matched by click ID or by enhanced conversion data where consent allows. Bidding then learns which searches lead to paid work, not only to form fills.",
        },
      ],
    },
    schemaTypes: ["Organization", "LocalBusiness", "Service", "OfferCatalog", "BreadcrumbList", "ImageObject"],
    searchQueries: [
      "cnc machine shop that takes drawings",
      "5 axis cnc milling job shop",
      "wire edm job shop aluminum and stainless",
      "custom machining prototype to production",
      "machine shop iso 9001 as9100 certified",
      "send step file for cnc quote",
      "job shop that holds tight tolerances",
      "precision machining supplier rfq",
    ],
    journey: [
      {
        stage: "Search",
        t: "Finds a process, not a shop name",
        d: "The buyer searches for a process and a material. A page that names the machine, the envelope and the tolerance answers the first question.",
      },
      {
        stage: "Shortlist",
        t: "Checks fit and credentials",
        d: "They look for the equipment list, the certificates and the inspection method before they send anything.",
      },
      {
        stage: "RFQ",
        t: "Sends the drawing",
        d: "The secure form takes the drawing and the spec. The CRM logs the request and the buyer gets a confirmation with the date a quote is expected.",
      },
      {
        stage: "Repeat",
        t: "Orders again",
        d: "Quote follow-up and reorder reminders keep the account active, so the next part starts with a quote and not a cold call.",
      },
    ],
    calculator: {
      leadLabel: "RFQs per month",
      valueLabel: "Average order value",
      defaultLeads: 20,
      defaultCloseRate: 25,
      defaultValue: 3500,
    },
    pullQuote:
      "A buyer who sends a drawing has already decided to take a look at you. The site’s job is to make the next step obvious.",
    faqs: [
      {
        q: "What file types should a job shop accept on its RFQ form?",
        a: "STEP and IGES cover 3D models, DXF is common for 2D profiles and sheet work, and PDF carries the print. Ask for the PDF print even when a STEP file is sent, because tolerance callouts often appear only on the print.",
      },
      {
        q: "Does a job shop need a page for every process?",
        a: "Yes, for each process you actually run. A buyer who searches for wire EDM should land on a page about wire EDM, with your machine and your tolerances. Keep each page to what the shop does.",
      },
      {
        q: "Which certifications should we list?",
        a: "Only the ones the shop holds. ISO 9001:2015 is the quality management system standard, and AS9100D is its aerospace version. Show the certificate number, the issuing body and the expiry date.",
      },
      {
        q: "Will Google Ads bring in RFQs?",
        a: "It can reach buyers who are ready to send work, but we cannot promise a number of leads or a cost per quote. We set up offline conversion tracking so you can see which searches led to quotes and to won orders.",
      },
    ],
    related: ["manufacturing", "oem", "tube-pipe-fabrication"],
  },
  {
    slug: "manufacturing",
    name: "Manufacturing",
    navLabel: "Manufacturing",
    serviceName: "Manufacturing marketing",
    group: "manufacturing",
    layout: "editorial",
    accent: "amber",
    metaTitle: "Manufacturing Marketing: Plant Pages, Standards and RFQs",
    metaDescription:
      "We build plant pages, put ads behind pages engineers already read, and automate CRM follow-up. Gemini, Claude and ChatGPT can describe you accurately.",
    eyebrow: "Manufacturers selling to engineers",
    h1: "Standards pages and RFQ follow-up for engineers who research for weeks",
    lead:
      "Engineers compare manufacturers on process, standards and quality, and that research takes months. We build plant and standards pages, ads go behind the pages engineers already read, a CRM tracks each RFQ to purchase order, and plant and standards facts stay consistent across pages, so an assistant asked which manufacturer to use has the same details to weigh.",
    buyerContext:
      "Buyers are design engineers, quality staff and procurement teams. They search by process, material, standard and part family, and they check a plant’s capabilities, quality system and capacity before they shortlist. Sales cycles run for months, and once a supplier is qualified, the same part can ship for years.",
    painPoints: [
      {
        t: "Long research, short attention",
        d: "Engineers spend weeks comparing suppliers and read only the pages that answer their questions about process, material and quality. A thin home page sends them to a competitor with more detail.",
      },
      {
        t: "The plant is described, not shown",
        d: "Copy that says “we serve many industries” hides the equipment, the cells and the inspection that buyers need to check. Photos and equipment lists from the floor close that gap.",
      },
      {
        t: "No clear path from interest to RFQ",
        d: "A home page contact form that asks only for a name and an email does not collect a drawing or a quantity. Serious buyers expect a form that asks for what a quote needs.",
      },
      {
        t: "Qualified leads get lost between departments",
        d: "Marketing sees a form fill, sales sees an email, and nobody knows which channel produced the order. A CRM that carries the source from the first click to the purchase order fixes that.",
      },
    ],
    playbook: [
      {
        service: "web-design-and-build",
        t: "Capability and market pages",
        d: "Pages for each process, material and part family you make, and a separate page for each market where you have real work, such as medical, aerospace or agricultural equipment. Each page names the standards you work to and what you inspect.",
      },
      {
        service: "seo",
        t: "Technical search terms",
        d: "Buyers search for process and standard phrases such as “AS9100 machined parts supplier” or “powder coating for steel fabrication”. We build pages around those phrases and link related pages so search engines can see how the topics connect.",
      },
      {
        service: "geo",
        t: "Being cited by AI answer tools",
        d: "When an engineer asks ChatGPT or Perplexity to find manufacturers for a part, the answer draws on pages with clear, accurate facts about process, materials and certifications. We write those facts in plain text and tie them to your company name. We cannot promise a citation.",
      },
      {
        service: "aeo",
        t: "Quality questions answered on the page",
        d: "Short answers to questions a quality engineer would ask, such as which inspection methods you use for first article and how results are reported. They are kept accurate to your own procedures.",
      },
      {
        service: "paid-ads",
        t: "Google Search for named processes",
        d: "Campaigns on process, standard and material terms, with conversion tracking that records RFQs and won orders. The keyword list is kept tight so spend goes to buyers looking for a supplier, not to job seekers or research queries.",
      },
      {
        service: "ai-systems",
        t: "An RFQ intake assistant",
        d: "An assistant on the site that asks the questions a quote needs, checks that a drawing is attached and sends a summary to the right person. It does not quote prices or promise lead times. Your team reviews every request.",
      },
      {
        service: "crm-setup-and-management",
        t: "Source tracking from first click to PO",
        d: "A GoHighLevel or HubSpot record for each account, with the first source, every RFQ, the quoted value and the purchase order on one timeline. You can see which channel produced business that stayed.",
      },
    ],
    technical: {
      heading: "Quality standards and site architecture",
      intro:
        "Buyers check these before they call. Each item is a real standard or a real technical setting, and each should be stated only where the plant actually does it.",
      items: [
        {
          label: "ISO 9001:2015",
          detail:
            "The quality management system standard. If the plant is certified, list the certifying body, certificate number and scope, and link to the scope statement. Check the certificate terms before using a logo.",
        },
        {
          label: "AS9100D",
          detail:
            "The aerospace quality standard built on ISO 9001. Show it only with a valid certificate, and match the certified scope to the part families the plant makes.",
        },
        {
          label: "First article inspection (AS9102)",
          detail:
            "AS9102 defines the first article inspection report, including the balloon drawing and the form data. A page that describes the FAI process and how the plant handles it shows engineers the plant can run one.",
        },
        {
          label: "Product and ProductModel markup",
          detail:
            "Product or ProductModel markup on named product and part family pages, with name, description, material and a link to the spec sheet. Used for items sold as named products, not for one-off custom work.",
        },
        {
          label: "Organization markup",
          detail:
            "Organization markup on the home page with legal name, address, logo and sameAs links to the Thomasnet profile, LinkedIn and the Google Business Profile. The name and address must match across all of them.",
        },
        {
          label: "Spec sheets as text",
          detail:
            "Each spec sheet has an HTML version with the controlled values, units and revision date, plus a PDF for download. Search engines can read the text version, and the revision date shows when it was last checked.",
        },
        {
          label: "Catalog page speed",
          detail:
            "We measure catalog category pages against Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 at the 75th percentile, checked in Search Console and PageSpeed Insights.",
        },
      ],
    },
    schemaTypes: ["Organization", "LocalBusiness", "Product", "ProductModel", "Service", "OfferCatalog", "FAQPage", "BreadcrumbList"],
    searchQueries: [
      "contract manufacturer for machined and welded assemblies",
      "as9100 certified manufacturer",
      "custom metal fabrication for oem",
      "precision manufacturing supplier first article inspection",
      "powder coating and assembly contract manufacturer",
      "manufacturer that accepts step files",
      "iso 9001 manufacturing company quote",
      "low volume production manufacturer",
    ],
    journey: [
      {
        stage: "Research",
        t: "Reads for weeks",
        d: "The engineer reads the process pages, the quality pages and the spec sheet before any contact is made.",
      },
      {
        stage: "Qualify",
        t: "Checks the plant",
        d: "Equipment, certificates and inspection methods are checked against what the part requires.",
      },
      {
        stage: "Quote",
        t: "Sends the RFQ",
        d: "The drawing, quantities and target date go through the RFQ form, and the CRM logs the request.",
      },
      {
        stage: "Repeat",
        t: "Keeps the supplier",
        d: "A first article run leads to production orders, and reorder reminders keep the relationship active.",
      },
    ],
    calculator: {
      leadLabel: "RFQs per month",
      valueLabel: "Average order value",
      defaultLeads: 15,
      defaultCloseRate: 15,
      defaultValue: 12000,
    },
    pullQuote:
      "An engineer who finds the answer on your site at night is already halfway to a quote. Most manufacturing sites make that answer hard to find.",
    faqs: [
      {
        q: "Do we need a separate page for every industry we serve?",
        a: "Not for every industry, but for each market where you have real work and a standard you meet. A medical device buyer and an agricultural equipment buyer ask different questions, so each page should answer its own buyer.",
      },
      {
        q: "How do you handle certification claims?",
        a: "The certificate is the source. The site shows the standard, the certificate number, the issuing body, the scope and the expiry date, and the page should change when the certificate changes.",
      },
      {
        q: "Can AI tools recommend our plant?",
        a: "They can, when they find clear and accurate pages about your processes, materials and standards. We cannot promise that any AI tool will cite your site, but we can make the facts easy to find and easy to quote.",
      },
      {
        q: "Does the RFQ form replace our sales team?",
        a: "No. The form collects the drawing and the quote details. Your team reviews every request, decides whether to quote, and sets the price and lead time.",
      },
    ],
    related: ["job-shops", "oem", "electronics-manufacturing"],
  },
  {
    slug: "oem",
    name: "OEM",
    navLabel: "OEMs",
    serviceName: "OEM marketing",
    group: "manufacturing",
    layout: "spec",
    accent: "teal",
    metaTitle: "OEM Marketing: Dealer Locators, Model Pages and Leads",
    metaDescription:
      "We build model and parts pages, put ads behind pages bringing visits and route leads by territory in your CRM, so ChatGPT and Gemini can describe your dealers.",
    eyebrow: "Equipment OEMs",
    h1: "Model and parts pages for owners and dealers who search by number",
    lead:
      "Dealers search for line cards and part numbers, owners for a model or the nearest dealer. We build model, parts and locator pages, ads go behind pages already bringing visits, leads are routed by territory with reminders, and locator details stay consistent across pages, so an owner asking an assistant for the nearest dealer has current details to cite.",
    buyerContext:
      "An OEM site serves two audiences. Dealers and distributors search for product lines, part numbers and training, while end users search for a model, a service fix or the nearest dealer. Both groups search with model and part numbers, so the site has to be organized around those identifiers.",
    painPoints: [
      {
        t: "Dealers and end users need different paths",
        d: "One product page cannot serve a dealer who wants the line card and an owner who wants the service manual. Separate paths for each audience keep both from leaving.",
      },
      {
        t: "Parts searches land in the wrong place",
        d: "A search for a part number should land on that part, with its fitment, superseded numbers and the dealers who stock it. Without that page, the search ends up on a marketplace.",
      },
      {
        t: "Dealer leads go nowhere",
        d: "Locator leads land in a shared inbox. Without routing by territory and a follow-up rule, the dealer who was promised a lead never sees it.",
      },
      {
        t: "Spec information is locked in image PDFs",
        d: "Scanned or image-only spec sheets cannot be searched or quoted. A text version on the product page lets buyers and search engines read the numbers.",
      },
    ],
    playbook: [
      {
        service: "web-design-and-build",
        t: "Dealer locator and product architecture",
        d: "A product tree from line to model to configuration, with a dealer locator that filters by territory, service type and product line. Each model has its own URL, so a model number search has a page to land on.",
      },
      {
        service: "seo",
        t: "Model and part number search",
        d: "Pages for each model family, with model names and common part numbers in titles and headings. Cross-reference and supersession pages capture searches for older part numbers.",
      },
      {
        service: "aeo",
        t: "Fitment and spec answers",
        d: "Direct answers to questions such as which model takes a given part, what the rated capacity is, or which service interval applies. Each answer is plain text that matches the controlled spec sheet.",
      },
      {
        service: "google-business-profile",
        t: "A profile template for each dealer",
        d: "A checklist and template so each dealer’s Google Business Profile names the right brands and services, with accurate hours and photos. The OEM headquarters has its own profile separate from the dealer listings.",
      },
      {
        service: "paid-ads",
        t: "Search on model and service terms",
        d: "Google Search campaigns on model names, replacement parts and nearest dealer phrases, with separate ad groups for dealers looking for a line card and end users looking for service. Meta is worth testing only for consumer product lines with a clear end user.",
      },
      {
        service: "automation",
        t: "Lead routing to dealers",
        d: "Locator leads are routed to the dealer by ZIP code or territory, with a reminder if the dealer does not respond within the window you set. Your team sees the full route in the CRM.",
      },
      {
        service: "crm-setup-and-management",
        t: "Dealer and end user pipelines",
        d: "Separate GoHighLevel or HubSpot pipelines for dealer prospects and end user service requests. Each dealer account and its territory is on record, and the lead source and assigned dealer are stored on every contact.",
      },
    ],
    technical: {
      heading: "Dealer, parts and spec architecture",
      intro:
        "These pieces make an OEM site usable for dealers and buyers. Each one should match your controlled catalog and document system, not a separate copy.",
      items: [
        {
          label: "Dealer locator",
          detail:
            "A searchable list with address, phone, hours, services and brands for each dealer, with LocalBusiness markup on each dealer location. Territory is stored so a lead can be routed by ZIP code or region.",
        },
        {
          label: "Product and ProductModel pages",
          detail:
            "Product or ProductModel markup on each model with name, model number, category, description and a link to the spec sheet. ProductModel fits pages that describe one configuration within a product line.",
        },
        {
          label: "Parts pages",
          detail:
            "One page per part number with the part name, number, fitment, superseded numbers and the dealers who stock it. Parts that carry their own number can use Product markup with the SKU.",
        },
        {
          label: "Spec sheets as text",
          detail:
            "Each spec sheet has an HTML version with controlled numbers, units and the revision date, and a PDF for download generated from the same source, so the two cannot drift apart.",
        },
        {
          label: "Service manual access",
          detail:
            "Service manuals and warranty documents sit behind a login or a simple gate where the business requires it. Public pages link to them, and only the information you want indexed is public.",
        },
        {
          label: "Pricing rules",
          detail:
            "Dealer and distributor pricing is not published on the site. The site describes the program and points to the dealer portal or a request form.",
        },
        {
          label: "Locator page speed",
          detail:
            "Locator and contact pages aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, checked on mobile field data. Locator maps load on demand so they do not slow the page.",
        },
      ],
    },
    schemaTypes: ["Organization", "LocalBusiness", "Product", "ProductModel", "OfferCatalog", "Service", "FAQPage", "BreadcrumbList", "ImageObject"],
    searchQueries: [
      "authorized dealer for industrial equipment near me",
      "replacement part number lookup",
      "oem spare parts by model number",
      "service manual for model series",
      "distributor for oem equipment",
      "become a dealer for oem equipment",
      "equipment spec sheet pdf",
      "where to buy oem replacement parts",
    ],
    journey: [
      {
        stage: "Discover",
        t: "Finds the model or part",
        d: "A dealer or owner lands on a model or part page from search, and the number is confirmed on the page.",
      },
      {
        stage: "Compare",
        t: "Checks specs and fitment",
        d: "Spec sheets and fitment answers settle the question before anyone picks up the phone.",
      },
      {
        stage: "Locate",
        t: "Finds a dealer",
        d: "The locator shows the nearest dealer that carries the line or stocks the part.",
      },
      {
        stage: "Buy or service",
        t: "Gets routed",
        d: "The request goes to the right dealer, with a reminder if no reply comes, and each reply is logged against the lead.",
      },
    ],
    calculator: {
      leadLabel: "RFQs per month",
      valueLabel: "Average order value",
      defaultLeads: 40,
      defaultCloseRate: 10,
      defaultValue: 2400,
    },
    pullQuote:
      "A dealer who cannot find a part number on your site will find it on someone else’s. The part page is one of the most useful pages you can publish.",
    faqs: [
      {
        q: "Should dealers and end users share one site?",
        a: "Usually yes, with separate paths. Dealers need line cards, training and ordering, while end users need their model, a manual and the nearest dealer. A clear front page sends each group to its own section.",
      },
      {
        q: "Can we publish dealer pricing on the site?",
        a: "Not by default. Dealer and distributor pricing is often confidential or tiered by agreement. The site should point to the portal or a request form instead of posting the numbers.",
      },
      {
        q: "How are parts and spec pages kept accurate?",
        a: "They should draw from the same controlled source as the catalog and spec sheets. Each page shows a revision date, and updates go through your document control process.",
      },
      {
        q: "Will this get dealers to call us?",
        a: "The site makes it easier for dealers and buyers to find the right part, model or dealer. We cannot promise a number of calls or dealer sign-ups. Lead routing lets you see where each request went.",
      },
    ],
    related: ["equipment-manufacturing", "industrial", "materials-handling"],
  },
  {
    slug: "tube-pipe-fabrication",
    name: "Tube & Pipe Fabrication",
    navLabel: "Tube & pipe fabrication",
    serviceName: "Tube and pipe fabrication marketing",
    group: "manufacturing",
    layout: "cinematic",
    accent: "coral",
    metaTitle: "Tube and Pipe Marketing: Bend Data Pages and Spool RFQs",
    metaDescription:
      "We build bend data and process pages, put ads behind pages drawing RFQs, and automate CRM follow-up. AI assistants can describe the shop when buyers ask.",
    eyebrow: "Tube and pipe fabricators",
    h1: "Bend-data pages and spool RFQ follow-up for piping engineers",
    lead:
      "Piping engineers check bend radius, wall range and material grade first, so those numbers belong up front. We build bend-data and process pages, ads go behind pages already drawing RFQs, a CRM pipeline runs reorder reminders, and bend data stays accurate across pages, so a buyer asking an assistant for a fabricator has matching bend figures on hand.",
    buyerContext:
      "Buyers are mechanical and piping engineers, fabrication managers and procurement staff, often working on structural, process or equipment projects. They search by process and standard, such as “mandrel bending stainless tube” or “ASME B31.3 pipe spool fabrication”. Many jobs require material certificates and traceability, which they check before sending a drawing.",
    painPoints: [
      {
        t: "Bend capability is hidden in a list",
        d: "Buyers want the largest outside diameter, the tightest centerline radius and the wall range for each bender. A list of machines without those numbers does not help them decide.",
      },
      {
        t: "Spool drawings arrive without the right data",
        d: "Isometric drawings, bend schedules and material specs often arrive incomplete. A structured RFQ form asks for each item, so the quote is not held up by a follow-up email.",
      },
      {
        t: "Process and standard searches miss the shop",
        d: "Engineers search for a process and a code, not for a shop name. Pages that name the process and the code you work to are the pages they find.",
      },
      {
        t: "Repeat work is not tracked",
        d: "Spool and bracket programs reorder on a schedule the shop knows and the sales team does not. Reorder reminders turn that knowledge into follow-up.",
      },
    ],
    playbook: [
      {
        service: "web-design-and-build",
        t: "Process pages with bend data",
        d: "One page each for CNC tube bending, mandrel bending, rotary draw bending, end forming and cutting. Each page states the machine, the tube size range and the bend tolerance you hold.",
      },
      {
        service: "seo",
        t: "Process and grade search terms",
        d: "Titles and headings built around phrases such as “CNC tube bending 304 stainless” and “pipe spool fabrication shop”. Related pages link to each other, so bending, forming and welding are understood as connected work.",
      },
      {
        service: "aeo",
        t: "Bend and spec answers",
        d: "Short answers to questions such as what centerline radius a given bender holds, which materials you bend cold, and which wall range you accept. Each answer uses your own numbers and sits in plain text.",
      },
      {
        service: "paid-ads",
        t: "Search on process and code terms",
        d: "Campaigns on process, grade and standard terms, with negative keywords for DIY and student queries. Conversion tracking records RFQs and won orders, so budget follows quotes that turn into work.",
      },
      {
        service: "social-media-content",
        t: "Short videos of the bender at work",
        d: "Shop-floor clips of a bend, a mandrel setup or an end form, with tube size and material in the caption. Engineers who would rather see the machine than read about it get that view.",
      },
      {
        service: "ai-systems",
        t: "A spec Q&A assistant",
        d: "An assistant that answers questions about bending range, materials and quality documents from approved content, and asks the buyer to send the drawing for anything it cannot answer. It does not quote lead times or prices.",
      },
      {
        service: "crm-setup-and-management",
        t: "An RFQ and repeat-account pipeline",
        d: "A HubSpot or GoHighLevel pipeline with stages for RFQ received, drawing review, quoted, order and repeat. Each spool or bracket program has its own record and history.",
      },
    ],
    technical: {
      heading: "Bending, forming and piping standards on the site",
      intro:
        "Each item is a real process, code or technical setting. State capabilities and qualifications only where the shop holds them and can show the records.",
      items: [
        {
          label: "CNC tube bending",
          detail:
            "Describe each bender with the outside diameter range, wall range, centerline radius (CLR) range and materials. Put the numbers in a table so buyers can compare machines.",
        },
        {
          label: "Mandrel and rotary draw bending",
          detail:
            "Mandrel bending supports thin walls and tight radii where ovality must be controlled. Rotary draw bending produces repeatable parts at a set radius. Explain in plain terms which method suits which job.",
        },
        {
          label: "End forming and flaring",
          detail:
            "List the end forming operations you run, such as swaging, beading, flaring and flanging, with the tube sizes each one covers.",
        },
        {
          label: "Welder qualification (ASME Section IX)",
          detail:
            "If welders are qualified under ASME Section IX, name the welding procedure specifications (WPS) and procedure qualification records (PQR) you use. Do not show a qualification the shop does not hold.",
        },
        {
          label: "ASME B31.3 process piping",
          detail:
            "B31.3 covers process piping. If spools are fabricated to that code, state the edition used and the examination and documentation steps followed. Do not claim a code stamp without the authorization to use it.",
        },
        {
          label: "Material traceability",
          detail:
            "Mill test reports, heat numbers and material certificates are listed on the job page and in the RFQ form, so buyers see which documents come with an order.",
        },
        {
          label: "Shop video speed",
          detail:
            "Shop video pages target Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1. Shop video is compressed and lazy-loaded so it does not hold up the bend tables.",
        },
      ],
    },
    schemaTypes: ["Organization", "LocalBusiness", "Service", "OfferCatalog", "TechArticle", "VideoObject", "ImageObject", "BreadcrumbList", "FAQPage"],
    searchQueries: [
      "cnc tube bending service",
      "mandrel bending stainless steel tube",
      "pipe spool fabrication asme b31.3",
      "tube bending shop that takes drawings",
      "rotary draw bending aluminum tube",
      "end forming and flaring tube fabrication",
      "pipe fabrication shop with mill test reports",
      "tube and pipe fabricator iso 9001",
    ],
    journey: [
      {
        stage: "Search",
        t: "Searches by process",
        d: "The engineer looks for bending or spool work by process, material and code, and lands on the matching page.",
      },
      {
        stage: "Verify",
        t: "Checks the bend data",
        d: "The capability table with diameter, wall and radius ranges shows whether the shop fits the job.",
      },
      {
        stage: "RFQ",
        t: "Sends the drawing and bend schedule",
        d: "The RFQ form asks for the isometric, the bend schedule and the material spec in one submission.",
      },
      {
        stage: "Repeat",
        t: "Orders the next batch",
        d: "Reorder reminders and a repeat record mean the next spool program starts from the last one.",
      },
    ],
    calculator: {
      leadLabel: "RFQs per month",
      valueLabel: "Average order value",
      defaultLeads: 18,
      defaultCloseRate: 20,
      defaultValue: 4200,
    },
    pullQuote:
      "A bend schedule on a web page is worth more to a buyer than any adjective. Put the numbers where the engineer can find them.",
    faqs: [
      {
        q: "What bend data should a tube shop publish?",
        a: "The outside diameter range, the wall range, the centerline radius range, the materials and the bending method for each machine. Publish only the ranges you can hold on production parts.",
      },
      {
        q: "Should we list ASME codes on our site?",
        a: "List the codes you actually work to and the qualifications you hold, such as welder qualification under ASME Section IX. A code named on a page should match your procedures and your records.",
      },
      {
        q: "Which file types should the RFQ form accept?",
        a: "STEP and IGES for 3D tube models, DXF for flat patterns, and PDF for the print with the bend schedule and tolerances. Ask for the material spec and quantity on the same form.",
      },
      {
        q: "Can short videos bring in quotes?",
        a: "They can show an engineer the bender, the setup or the finished part before they call. We cannot say how many quotes a video will bring, so we track which content leads to RFQs and keep what works.",
      },
    ],
    related: ["welding-fabrication", "job-shops", "equipment-manufacturing"],
  },
  {
    slug: "welding-fabrication",
    name: "Welding Manufacturing",
    navLabel: "Welding & fabrication",
    serviceName: "Welding and fabrication marketing",
    group: "manufacturing",
    layout: "mosaic",
    accent: "amber",
    metaTitle: "Welding Marketing: Code Pages, Procedures and RFQs",
    metaDescription:
      "We build code pages, put ads behind work drawing RFQs, and automate CRM follow-up. Facts stay consistent so ChatGPT and Gemini can describe the shop.",
    eyebrow: "Welding and fabrication shops",
    h1: "Welding marketing for buyers who check codes before they call",
    lead:
      "Welding buyers ask about codes and inspection before price. We build code and process pages that answer them, ads go behind work already drawing RFQs, a CRM record runs for each job, and code qualification facts stay consistent across pages, so an assistant asked who is qualified has accurate code details on file.",
    buyerContext:
      "Buyers are structural and mechanical engineers, general contractors, OEM sourcing teams and maintenance managers. They search by process, code and material, for example “AWS D1.1 structural steel fabrication” or “robotic MIG welding weldments”. Qualification records and inspection scope often decide the shortlist before price does.",
    painPoints: [
      {
        t: "Welding is described in one word",
        d: "Pages that say “we weld” do not separate MIG from TIG or robotic from manual. Buyers need the process, the material and the code, and the page should state them.",
      },
      {
        t: "Qualification questions come too late",
        d: "Engineers ask about welder qualifications, procedures and inspection after they already have a drawing. Stating those on the site shortens the path to a quote.",
      },
      {
        t: "Inspection scope is unclear",
        d: "Visual inspection, nondestructive testing and dimensional checks differ from job to job. A page that lists what you inspect and what you report saves a round of calls.",
      },
      {
        t: "Repeat weldments are handled from memory",
        d: "Production weldments reorder on a schedule. Without a record of drawings, procedures and past orders, the reorder depends on one person remembering the details.",
      },
    ],
    playbook: [
      {
        service: "web-design-and-build",
        t: "Process and code pages",
        d: "A separate page for each welding process you run, such as MIG, TIG, flux-cored or robotic, and one for structural work under AWS D1.1 if you fabricate to it. Each page lists materials, thickness ranges and the inspection performed.",
      },
      {
        service: "seo",
        t: "Code and process search terms",
        d: "Titles and headings for phrases such as “AWS D1.1 fabricator” and “TIG welding stainless fabrication”. Pages link to each other so the code, the process and the material are tied together for search engines.",
      },
      {
        service: "geo",
        t: "Citations for code questions",
        d: "Engineers ask AI tools which fabricators are qualified to a given code. Clear, dated statements about your codes, procedures and qualifications give those tools accurate text to draw on. We cannot promise a citation.",
      },
      {
        service: "google-business-profile",
        t: "A local profile with job photos",
        d: "The profile lists the shop address, service area and processes, with photos of the weld cells, fixtures and inspection area. It helps local contractors and maintenance teams find the shop.",
      },
      {
        service: "paid-ads",
        t: "Google Search on code and process terms",
        d: "Campaigns on process, code and industry terms, with negative keywords for welding school and hobby queries. Conversion tracking records RFQs and won work, so budget moves toward buyers who request quotes.",
      },
      {
        service: "ai-systems",
        t: "An RFQ intake assistant with code checks",
        d: "An assistant that asks for the code, base material, thickness, process and inspection level, then files the request with the drawing. It does not choose the code or approve a procedure. A welding engineer reviews every request.",
      },
      {
        service: "crm-setup-and-management",
        t: "A pipeline by job and code",
        d: "A HubSpot or GoHighLevel pipeline per account and per job, with the code, procedure and inspection scope stored on the record, so the next quote starts from the last job.",
      },
    ],
    technical: {
      heading: "Welding codes, qualifications and inspection on the site",
      intro:
        "These are real codes and records. Publish each one only if the shop meets it and keeps the records to back it up.",
      items: [
        {
          label: "AWS D1.1 structural steel",
          detail:
            "AWS D1.1 is the structural welding code for steel. If the shop fabricates to it, state the edition used, the welder and procedure qualification records kept, and the inspection performed to the code.",
        },
        {
          label: "ASME Section IX qualification",
          detail:
            "Name the welder performance qualification and the welding procedure specifications (WPS) used under ASME Section IX. A page can explain the difference between a WPS and a PQR without claiming records the shop does not have.",
        },
        {
          label: "ISO 9001:2015 and AS9100D",
          detail:
            "If the shop holds either, list the certifying body, certificate number and scope. A shop serving aerospace should match the scope to the processes it covers.",
        },
        {
          label: "Weld inspection scope",
          detail:
            "List visual inspection, dimensional checks and any nondestructive testing by method, and say which are done in house and which are subcontracted.",
        },
        {
          label: "Robotic and manual cell pages",
          detail:
            "Each robotic cell and manual station is described by process, positioner size and the parts it runs. Photos carry ImageObject markup with a caption and a descriptive file name.",
        },
        {
          label: "Job video and photo pages",
          detail:
            "Shop videos of a weld or a fixture carry VideoObject markup with description, thumbnail and upload date. Photos carry alt text that names the process and the part.",
        },
        {
          label: "Job photo grid speed",
          detail:
            "The job photo grid is measured against Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1. Large job photos are compressed and sized in advance, so the photo grid does not shift as images load.",
        },
      ],
    },
    schemaTypes: ["Organization", "LocalBusiness", "Service", "OfferCatalog", "ImageObject", "VideoObject", "BreadcrumbList", "FAQPage"],
    searchQueries: [
      "aws d1.1 structural steel fabricator",
      "mig welding fabrication shop near me",
      "tig welding stainless steel fabrication",
      "robotic welding job shop",
      "welding fabricator with asme section ix qualified welders",
      "contract welding for oem equipment",
      "structural steel fabrication quote from drawings",
      "weldment fabrication iso 9001",
    ],
    journey: [
      {
        stage: "Find",
        t: "Searches by code and process",
        d: "The buyer searches for the code, the process and the material, and lands on the matching page.",
      },
      {
        stage: "Qualify",
        t: "Checks qualifications",
        d: "Welder qualifications, procedures and inspection scope are on the page, so the engineer can screen the shop before calling.",
      },
      {
        stage: "Quote",
        t: "Sends drawing and procedure",
        d: "The RFQ form takes the drawing, base material, thickness, process and code in one submission.",
      },
      {
        stage: "Repeat",
        t: "Reorders the weldment",
        d: "The job record holds the procedure and drawing revision, so the next order does not start from zero.",
      },
    ],
    calculator: {
      leadLabel: "RFQs per month",
      valueLabel: "Average order value",
      defaultLeads: 14,
      defaultCloseRate: 20,
      defaultValue: 6800,
    },
    pullQuote:
      "Qualification records are the first thing an engineer checks. Most welding shops keep them in a binder and never say so online.",
    faqs: [
      {
        q: "What should a welding shop say about its codes?",
        a: "Name each code you fabricate to, the edition you use, and the processes and materials that apply. Do not list a code you have not used on production work, because engineers will ask for records.",
      },
      {
        q: "Does AWS D1.1 mean our welders are qualified?",
        a: "Not by itself. D1.1 sets the requirements for qualifying procedures and welders, and your records show whether your welders meet them. A page should describe the requirement and link to your procedure documents, without claiming a qualification you do not hold.",
      },
      {
        q: "Which file types should a welding RFQ accept?",
        a: "PDF for the print with weld symbols, STEP or IGES for 3D weldments, and DXF for flat patterns. The form should also ask for base material, thickness, process and inspection level.",
      },
      {
        q: "Can AI tools recommend our shop for a code job?",
        a: "They might, when they find clear pages about your codes, processes and qualifications. We cannot promise a citation or a ranking, but we can make those facts accurate, dated and easy to read.",
      },
    ],
    related: ["tube-pipe-fabrication", "manufacturing", "job-shops"],
  },
];
