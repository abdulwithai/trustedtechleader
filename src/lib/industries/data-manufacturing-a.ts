import type { IndustryPage } from './types';

export const MANUFACTURING_A: IndustryPage[] = [
  {
    slug: '3d-additive-manufacturing',
    name: '3D and Additive Manufacturing',
    navLabel: '3D & additive manufacturing',
    serviceName: 'Additive manufacturing marketing',
    group: 'manufacturing',
    layout: 'spec',
    accent: 'violet',
    metaTitle: 'Additive Manufacturing Marketing for Service Bureaus',
    metaDescription:
      'We build material pages, put ads behind ones drawing RFQs, and automate CRM follow-up. Facts stay consistent so AI assistants can describe you accurately.',
    eyebrow: '3D printing and additive manufacturing',
    h1: 'Spec pages, RFQ ads and follow-up for engineers who check first',
    lead: 'Engineers pick a printing partner by checking material and tolerance pages before they upload a file. We build those pages, ads go behind the ones already drawing RFQs, CRM reminders follow each quote, and tolerance facts stay consistent across pages, so an assistant asked for a printing partner has the right limits to cite.',
    buyerContext:
      'The buyers are product engineers, design engineers and purchasing managers qualifying a service bureau for a prototype run or a short production batch. They search by process and material, such as SLS nylon PA12 or DMLS 316L stainless, and they often start with a part already modeled in CAD. Most of them compare three or four shops before they send a file.',
    painPoints: [
      {
        t: "Your process pages look like everyone else's",
        d: 'Many shops list SLA, SLS and FDM under one generic page. An engineer searching for a specific material and tolerance finds nothing that tells them whether you can make their part.',
      },
      {
        t: 'The quote process adds days',
        d: 'When the file upload, material choice and finish selection happen across three emails, the buyer moves on to the shop that answered in one form.',
      },
      {
        t: 'Your strongest work is hard to find',
        d: 'Build photos, dimensional reports and surface finish data often sit in a shared drive. Buyers and AI search tools cannot cite what they cannot crawl.',
      },
      {
        t: 'Repeat orders depend on memory',
        d: 'A design engineer who used you once will only come back if your CRM follows up on that project and your site is easy to find again.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Capability pages for each process and material',
        d: 'One page per process, such as SLS nylon PA12, MJF, DMLS 316L and SLA resin, each with build volume, layer thickness, typical tolerances, post-processing options and a sample part photo. Specs are real HTML text, not images.',
      },
      {
        service: 'seo',
        t: 'Search for specific material and process queries',
        d: 'Pages target queries like sls nylon pa12 service and dmls 316l stainless printing only for processes you run. Links from a process hub connect each page to the others.',
      },
      {
        service: 'aeo',
        t: 'Answers to spec questions',
        d: 'Short, accurate answers to questions like minimum wall thickness for SLS or whether a threaded hole can be printed in metal, written as FAQ blocks that search engines can quote.',
      },
      {
        service: 'geo',
        t: 'Getting cited by AI search tools',
        d: 'Engineers ask ChatGPT, Perplexity and Google AI Overviews for printing partners. Clear entity details, material pages and consistent third-party listings give those tools accurate facts to cite.',
      },
      {
        service: 'ai-systems',
        t: 'Spec-aware RFQ intake',
        d: 'An upload form that accepts STEP, IGES and STL files, asks for material, quantity, tolerance and finish, and flags missing fields before a person reviews the quote.',
      },
      {
        service: 'automation',
        t: 'Quote follow-up',
        d: 'Automated reminders after a quote goes out, and a check-in after the first order to ask whether the part met the spec sheet.',
      },
      {
        service: 'social-media-content',
        t: 'Process clips from the shop floor',
        d: 'Short videos of a build finishing, a part being depowdered or a post-processing step, filmed with the team and captioned with the process and material used.',
      },
    ],
    technical: {
      heading: 'Technical details built into the site',
      intro: 'These are the specifics a design engineer checks before trusting a shop. Each one is part of the page structure, not decoration.',
      items: [
        {
          label: 'Process and material pages',
          detail: 'One URL per process and material, for example /processes/sls-nylon-pa12/, with a spec table covering build volume, layer height, typical tolerance, surface finish options and material properties taken from your own datasheets.',
        },
        {
          label: 'Material datasheets as indexable HTML',
          detail: 'Datasheets are published as HTML with a PDF download, so tensile, elongation and heat deflection values can be read by crawlers. Every value should trace to the material supplier or to your own test reports.',
        },
        {
          label: 'Service and organization structured data',
          detail: 'Service and OfferCatalog markup for each process, and Organization markup with the legal name, address and only the certifications the company holds, such as ISO 9001:2015 or AS9100D.',
        },
        {
          label: 'Standard process terminology',
          detail: 'Pages use the ISO/ASTM 52900 process categories, such as powder bed fusion and vat photopolymerization, so search and AI tools place the content in the right category.',
        },
        {
          label: 'Secure CAD upload for RFQs',
          detail: 'The upload form accepts STEP, IGES and STL files, stores them in private storage limited to the quoting team, and sends a confirmation with an RFQ number.',
        },
        {
          label: 'Process page speed',
          detail: 'We aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on the process pages engineers open from a phone.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Service', 'OfferCatalog', 'Product', 'TechArticle', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'sls nylon pa12 service bureau',
      'dmls 316l stainless printing',
      'additive manufacturing prototype near me',
      'mjf nylon 12 parts low volume',
      'metal 3d printing for aerospace brackets',
      'additive manufacturing service with as9100d',
      'sla resin prototype printing quote',
    ],
    journey: [
      { stage: 'Search', t: 'Finds a process and material', d: 'Searches for a process, a material or a standard that matches the part.' },
      { stage: 'Verify', t: 'Checks the capability table', d: 'Reviews build volume, tolerances, finish options and the certifications listed.' },
      { stage: 'Submit', t: 'Uploads a CAD file', d: 'Sends a STEP file with material, quantity and finish in one form.' },
      { stage: 'Return', t: 'Orders again', d: 'Receives the parts, then gets a follow-up when the next revision is ready.' },
    ],
    calculator: {
      leadLabel: 'RFQs per month',
      valueLabel: 'Average order value',
      defaultLeads: 20,
      defaultCloseRate: 25,
      defaultValue: 1800,
    },
    pullQuote:
      'In our experience, engineers read a printing shop process page for facts before they read anything else. The hero photo matters less than the tolerance table.',
    faqs: [
      {
        q: 'Do I need a page for every material you print?',
        a: 'Every material you actually sell should have its own page with a spec table. A page that says you print plastics gives an engineer nothing to check. A page for SLS nylon PA12 with build volume, tolerances and finish options gives them enough to decide.',
      },
      {
        q: 'Can an AI tool recommend my shop?',
        a: 'It can if your site and third-party listings state what you make, in which materials, with which certifications, in plain text that crawlers can read. We cannot promise a specific answer from any AI tool. We can make sure the accurate facts are published where those tools look.',
      },
      {
        q: 'Should we list certifications we are still working toward?',
        a: 'Only list certifications you hold, with the certificate number and the registrar. If you are working toward AS9100D or ISO 13485, say so on the page and state the status honestly, without showing a certification mark you do not yet have.',
      },
      {
        q: 'Do you run the printers or only the marketing?',
        a: 'Only the marketing side: the website, search, the RFQ form and the follow-up. Your engineering team owns quoting, process decisions and the tolerances published on every page.',
      },
      {
        q: 'How long before a new process page shows in search?',
        a: 'Search engines index pages on their own schedule, so we cannot give a date. After launch we request indexing for new pages and check Search Console for errors that would keep them out of results.',
      },
    ],
    related: ['finishing-plating', 'electronics-manufacturing', 'industrial'],
  },
  {
    slug: 'chemical-manufacturing',
    name: 'Chemical Manufacturing',
    navLabel: 'Chemical manufacturing',
    serviceName: 'Chemical manufacturing marketing',
    group: 'manufacturing',
    layout: 'editorial',
    accent: 'teal',
    metaTitle: 'Chemical Marketing: Grades, SDS Files and Sample Requests',
    metaDescription:
      'We build grade pages, put ads behind grades drawing samples, and automate CRM follow-up. Accurate facts help ChatGPT and Claude describe you when asked.',
    eyebrow: 'Chemical manufacturers and formulators',
    h1: 'Grade pages and sample follow-up for buyers who ask for the SDS first',
    lead: 'Buyers qualify a chemical supplier on grade, certificate and SDS over months of trials. We build grade pages that answer those checks, ads go behind the grades already drawing samples, CRM follow-up runs through each trial, and grade facts stay consistent across pages, so an AI tool asked for a supplier has them to cite.',
    buyerContext:
      'The buyer is a purchasing manager, process engineer or quality lead qualifying a supplier for a specific grade. Searches use product names, CAS numbers, grades and compliance terms, such as sds for a product or reach registered supplier. The cycle is long because a new supplier must pass qualification, and the documents buyers need are often buried in a PDF library.',
    painPoints: [
      {
        t: 'Product pages are thin',
        d: 'A product name and a download link is not enough for a buyer who needs purity, packaging and grade information before requesting a sample.',
      },
      {
        t: 'SDS and TDS files are hard to find',
        d: 'Safety data sheets and technical data sheets exist, but they sit behind a login or in a file named final_v3. Search engines and buyers both miss them.',
      },
      {
        t: 'Compliance statements are scattered',
        d: 'REACH, TSCA, RoHS and GHS status should be stated once, clearly, on each product, with the date it was last reviewed.',
      },
      {
        t: 'Sales cycles run for quarters',
        d: 'A qualified buyer may request samples, run trials and review documents over several months. Without a follow-up sequence, the lead goes quiet.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Product and grade pages',
        d: 'One page per product grade with a property table, packaging options, storage conditions and a sample request form. The content is HTML, so buyers and crawlers can read it.',
      },
      {
        service: 'seo',
        t: 'Search for grades and compliance terms',
        d: 'Pages target queries such as food grade glycerin supplier, but only where the product really matches the query. We do not build pages for chemistry you do not make.',
      },
      {
        service: 'aeo',
        t: 'Answers to handling and compliance questions',
        d: 'Short answers to questions like whether a product is TSCA listed or what the shelf life is in sealed drums, written only from facts you have verified.',
      },
      {
        service: 'geo',
        t: 'Citable supplier facts',
        d: 'A clear statement of what you make, where it ships and which regulatory listings apply, so AI tools answering a supplier search can cite you accurately.',
      },
      {
        service: 'google-business-profile',
        t: 'Plant and directory presence',
        d: 'A verified profile with the plant address, plus consistent listings on industry directories such as Thomasnet, so supplier searches resolve to the right facility.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Sample-to-order pipeline',
        d: 'A GoHighLevel or HubSpot pipeline with stages for sample request, trial and qualification documents, so sales can see where every account sits.',
      },
      {
        service: 'automation',
        t: 'Document follow-up',
        d: 'After a sample request, an automated sequence sends the SDS, TDS and certificate of analysis, then checks back on the trial result.',
      },
    ],
    technical: {
      heading: 'Technical details built into the site',
      intro: 'Chemical buyers check documents before they check copy. These structures make the documents easy to find, read and cite.',
      items: [
        {
          label: 'SDS in GHS format',
          detail: 'Safety data sheets are published as HTML summaries with a PDF copy. The 16-section structure required under OSHA Hazard Communication (29 CFR 1910.1200) is reflected in the page so the summary can be checked against the source document.',
        },
        {
          label: 'Chemical identifiers',
          detail: 'Product pages show the product name as buyers search it, the CAS number, and the EC number where it applies, so each grade can be matched precisely.',
        },
        {
          label: 'Regulatory status table',
          detail: 'REACH registration status, TSCA inventory status and RoHS relevance are shown in a dated table, with the registration reference only where the company holds one.',
        },
        {
          label: 'Product pages per material',
          detail: 'Each material or grade gets its own product page with the linked SDS and technical data sheet, marked up with Product schema, so a buyer searching for one grade lands on the document for that grade.',
        },
        {
          label: 'Document versioning',
          detail: 'Each data sheet shows its revision date and version. Superseded versions stay at their own URL with a notice that a newer revision exists, so buyers and AI tools do not cite an outdated file as current.',
        },
        {
          label: 'Indexable technical data sheets',
          detail: 'Technical data sheets are published as HTML with a PDF download, so property values can be read by crawlers and not only by people who open the file.',
        },
        {
          label: 'Speed on document pages',
          detail: 'The targets we work to on product and data sheet pages are the ones Google calls good: Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, measured at the 75th percentile. Buyers often open these pages from a plant floor phone, so we check the PDF link and the spec table on mobile first.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Product', 'TechArticle', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'sds for industrial solvent',
      'reach registered chemical supplier',
      'technical data sheet glycol grade',
      'custom formulation manufacturer near me',
      'tsca listed chemical supplier',
      'food grade chemical bulk supplier',
      'ghs labeled chemical distributor',
    ],
    journey: [
      { stage: 'Research', t: 'Searches by grade or CAS number', d: 'Looks for a product grade, identifier or compliance term that matches the need.' },
      { stage: 'Qualify', t: 'Reads the SDS and TDS', d: 'Checks hazard information, property values and REACH and TSCA status.' },
      { stage: 'Sample', t: 'Requests a sample and CoA', d: 'Asks for a sample and a certificate of analysis through one short form.' },
      { stage: 'Approve', t: 'Runs a trial', d: 'Tests the sample, then decides whether to add the supplier to the approved list.' },
    ],
    calculator: {
      leadLabel: 'Sample requests per month',
      valueLabel: 'Average first-year account value',
      defaultLeads: 12,
      defaultCloseRate: 15,
      defaultValue: 24000,
    },
    pullQuote:
      'Chemical buyers do not trust a supplier they cannot verify. If the safety data sheet is hard to find, we assume the buyer gives up before they ever ask for it.',
    faqs: [
      {
        q: 'Can you write our SDS or regulatory statements?',
        a: 'No. Your EHS or regulatory team owns the safety data sheet and every compliance statement. We make sure what is already published is accurate, current and easy to find, and we flag any page whose wording no longer matches the source document.',
      },
      {
        q: 'Is it safe to publish SDS files on a public site?',
        a: 'Often yes, since SDS documents are meant for distribution to customers. Check with your EHS lead first, because some documents carry confidential business information or are intended only for registered customers.',
      },
      {
        q: 'Should we show REACH or TSCA status on product pages?',
        a: 'Only where your company holds the registration or listing the statement refers to. A statement with no reference or date is hard for a buyer to verify, so include both when you have them.',
      },
      {
        q: 'Do you target chemical search terms for us?',
        a: 'We research the terms buyers use for the products you sell, check them against your product list, and build pages only for products you make. We do not target terms that describe products outside your range.',
      },
      {
        q: 'Does this work for a small formulator?',
        a: 'It works best when you already have current documentation. A smaller company can start with its top products and their data sheets, then add pages as the documents are updated.',
      },
    ],
    related: ['industrial', 'finishing-plating', 'electronics-manufacturing'],
  },
  {
    slug: 'electronics-manufacturing',
    name: 'Electronics Manufacturing',
    navLabel: 'Electronics manufacturing',
    serviceName: 'Electronics manufacturing marketing',
    group: 'manufacturing',
    layout: 'mosaic',
    accent: 'blue',
    metaTitle: 'Electronics Manufacturing Marketing: IPC Pages and RFQs',
    metaDescription:
      'We build IPC capability pages, put ads behind processes drawing RFQs, and automate CRM follow-up. Gemini and ChatGPT can get accurate material when buyers ask.',
    eyebrow: 'Electronics manufacturing services',
    h1: 'Electronics marketing for the engineer who checks IPC class first',
    lead: 'EMS buyers check IPC class, board limits and certifications before sending a bill of materials. Ads go behind processes already drawing RFQs, we set up CRM follow-up through each pilot build, and IPC class facts stay consistent across pages, so a buyer asking which EMS shop to call can see the IPC class listed.',
    buyerContext:
      'The buyer is a hardware engineer, supply chain manager or procurement lead sourcing PCB assembly, box build or cable harness work for a new product or a transfer from another manufacturer. They search by standard and process, such as pcb assembly ipc class 3 or enig pcb assembly, and they expect to share Gerber files, a BOM and a pick-and-place file. The evaluation runs for weeks, and quality systems are reviewed before any purchase order.',
    painPoints: [
      {
        t: 'Capability pages do not answer the question',
        d: 'A list that says SMT and through-hole does not tell an engineer whether you handle 01005 parts, BGA rework or conformal coating.',
      },
      {
        t: 'RFQ intake is manual',
        d: 'Gerbers, BOMs and pick-and-place files arrive in ten emails with different names, and the quoting team spends time sorting them before work can start.',
      },
      {
        t: 'Certifications are buried',
        d: 'ISO 9001:2015, IPC-A-610 training and ITAR registration status often sit in a PDF linked from the footer. Buyers need them on the page where they evaluate you.',
      },
      {
        t: 'Qualification cycles are long',
        d: 'A new customer may audit the facility, review the quality manual and run a pilot build. Without structured follow-up, the account goes cold between steps.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Capability pages by process',
        d: 'Separate pages for SMT assembly, through-hole, box build, cable and harness, conformal coating and functional test, each listing equipment, board size limits and the IPC standards you work to.',
      },
      {
        service: 'seo',
        t: 'Search for standards and processes',
        d: 'Pages target queries such as pcb assembly ipc class 3 and smt assembly prototype to production, with content that matches what your line actually runs.',
      },
      {
        service: 'aeo',
        t: 'Answers to qualification questions',
        d: 'Clear answers to questions such as which IPC class you build to and whether you buy components or only assemble, written for quality managers and procurement teams.',
      },
      {
        service: 'ai-systems',
        t: 'RFQ intake assistant',
        d: 'An intake assistant that asks for the Gerber package, BOM, pick-and-place file, quantities and target lead time, then flags missing files before a quote review.',
      },
      {
        service: 'paid-ads',
        t: 'Search campaigns on standards',
        d: 'Google Search campaigns built on the standards and processes you run, with negative keywords for hobbyist and consumer terms, and account-based retargeting to engineering visitors.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Program pipeline',
        d: 'A GoHighLevel or HubSpot pipeline with stages for NDA, quality review, pilot build and production release, so each program is visible to the account team.',
      },
      {
        service: 'automation',
        t: 'RFQ follow-up',
        d: 'Reminders when a quote has been open too long, and a scheduled check-in after a pilot build to ask how the first article inspection went.',
      },
    ],
    technical: {
      heading: 'Technical details built into the site',
      intro: 'EMS buyers verify before they inquire. These structures put the verifiable details where the buyer will look for them.',
      items: [
        {
          label: 'Capability and limits tables',
          detail: 'Each process page lists board size range, placement range, minimum pitch, reflow profile types and test coverage in a table, so the numbers match what the line will actually run.',
        },
        {
          label: 'Certification pages with scope',
          detail: 'Each certificate shows its scope, registrar and expiry date. ISO 9001:2015, ISO 13485 and AS9100D are listed separately and only where held. ITAR registration is stated only if the company is registered.',
        },
        {
          label: 'Secure RFQ file upload',
          detail: 'The upload form accepts Gerber (RS-274X) and ODB++ packages, BOMs and pick-and-place files, stored in private storage with access limited to the quoting team.',
        },
        {
          label: 'IPC standards named precisely',
          detail: 'Pages name the standard and class you build to, such as IPC-A-610 Class 2 or Class 3 for acceptability and IPC J-STD-001 for soldering, and state the revision you use.',
        },
        {
          label: 'Surface finish specifics',
          detail: 'Finishes such as ENIG for PCBs are described with the nickel and gold thickness ranges your process uses, not generic claims about quality.',
        },
        {
          label: 'RoHS and REACH statements',
          detail: 'Compliance is stated per process and tied to supplier declarations and records the company holds, not as a blanket claim across the site.',
        },
        {
          label: 'Capability page speed',
          detail: 'Capability pages should meet Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, measured at the 75th percentile.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Service', 'OfferCatalog', 'TechArticle', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'pcb assembly ipc class 3',
      'smt contract manufacturer near me',
      'enig pcb assembly service',
      'box build contract manufacturer iso 13485',
      'cable harness assembly per whma-a-620',
      'turnkey pcb assembly low volume',
      'conformal coating pcb service',
    ],
    journey: [
      { stage: 'Find', t: 'Searches by process and class', d: 'Looks for an assembly process, an IPC class or a standard the product needs.' },
      { stage: 'Verify', t: 'Checks the capability table', d: 'Reviews board limits, certificates and the quality manual before reaching out.' },
      { stage: 'Submit', t: 'Uploads the build package', d: 'Sends Gerbers, BOM and pick-and-place files together in one form.' },
      { stage: 'Pilot', t: 'Runs a pilot build', d: 'Completes a pilot, reviews the inspection results, then moves toward production release.' },
    ],
    calculator: {
      leadLabel: 'RFQs per month',
      valueLabel: 'Average order value',
      defaultLeads: 15,
      defaultCloseRate: 20,
      defaultValue: 12000,
    },
    pullQuote:
      'An engineer who finds your IPC class on the page before they call has already decided you are worth a conversation. That is the page we want to build for every EMS shop we work with.',
    faqs: [
      {
        q: 'Can you tell whether our process is good enough for IPC Class 3?',
        a: 'No. Your quality and process engineers decide which class you build to and what you can support. We publish what you give us and flag any claim that does not match your inspection records or training.',
      },
      {
        q: 'Should we list our IPC-A-610 training?',
        a: 'List it only if the certified trainers or operators hold current certification. Name the standard revision and the certification level, and do not name individuals without their permission.',
      },
      {
        q: 'Do you connect the RFQ form to our ERP or MES?',
        a: 'We set up the RFQ form and the CRM pipeline. Your team decides how files move into your ERP or MES. We can document that handoff so nothing is lost between intake and quoting.',
      },
      {
        q: 'Will search ads bring in qualified engineers?',
        a: 'They can, when the keywords match real processes and negative keywords filter out hobbyist and consumer searches. Without that work, paid search tends to attract the wrong traffic, so campaigns are built around your actual capability list.',
      },
      {
        q: 'How do you handle ITAR-controlled technical data?',
        a: 'The marketing work does not need controlled technical data, and we do not ask for it. Your compliance team decides what can be uploaded to the site, and the RFQ form stays out of any controlled-data workflow unless you confirm it is approved for one.',
      },
    ],
    related: ['3d-additive-manufacturing', 'equipment-manufacturing', 'welding-fabrication'],
  },
  {
    slug: 'equipment-manufacturing',
    name: 'Equipment Manufacturing',
    navLabel: 'Equipment manufacturing',
    serviceName: 'Equipment manufacturing marketing',
    group: 'manufacturing',
    layout: 'cinematic',
    accent: 'amber',
    metaTitle: 'Equipment Marketing: Model Pages, Datasheets and Quotes',
    metaDescription:
      'We build model pages, put ads behind models drawing quotes, and automate CRM follow-up. Specs stay accurate so AI assistants can describe each model.',
    eyebrow: 'Industrial equipment manufacturers',
    h1: 'Be the machine maker with model pages engineers can check',
    lead: 'Plant engineers start with the spec sheet, not the brochure. We build model pages and datasheets that let buyers compare your machines, put ads behind models already drawing quote requests, run CRM follow-up on each quote, and model specs stay consistent with each datasheet, so an assistant asked for options has the same specs to weigh.',
    buyerContext:
      'The buyers are plant engineers, maintenance managers, procurement leads and OEM sourcing teams. They search by machine type, capacity, voltage or standard, such as palletizer 1200 kg capacity or three phase 480v conveyor. Many arrive through a distributor or integrator, and they often ask for a quote, a demo and a reference call before a purchase.',
    painPoints: [
      {
        t: 'Product pages read like brochures',
        d: 'A page with photos and the phrase robust and reliable does not give a plant engineer the throughput, footprint, power or utility needs required to shortlist you.',
      },
      {
        t: 'Spec sheets are not searchable',
        d: 'Datasheets live as PDFs that buyers can open but cannot compare side by side, so your strongest specs never show up in search results.',
      },
      {
        t: 'Dealer and integrator leads get lost',
        d: 'Leads from a distributor or integrator arrive without a clear owner, and the end customer is never tracked against the original lead.',
      },
      {
        t: 'Quote requests lack detail',
        d: 'Requests often omit the model, throughput, voltage and site conditions, so sales spends time asking questions before they can respond.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Model and product family pages',
        d: 'One page per machine family and model, with a spec table, option list, certifications where held, a downloadable datasheet and a quote form that asks for the fields engineering needs.',
      },
      {
        service: 'seo',
        t: 'Search for machine type and capacity',
        d: 'Pages target queries such as conveyor for 50 lb cartons, but only for machines you build. Category hubs link down to each model page.',
      },
      {
        service: 'geo',
        t: 'Citable product facts',
        d: 'Model names, capacities, voltages and standards stated in plain text, so AI tools answering which machine handles a given job can cite your products accurately.',
      },
      {
        service: 'aeo',
        t: 'Application and fit answers',
        d: 'Short answers to questions like the minimum floor space for a model or whether it needs compressed air, written from your engineering documentation.',
      },
      {
        service: 'ai-systems',
        t: 'Spec-sheet Q&A assistant',
        d: 'A question-and-answer assistant grounded only in the datasheets and manuals you approve. When the answer is not in those documents, it says so and routes the visitor to sales.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Dealer and end-customer tracking',
        d: 'A HubSpot or GoHighLevel setup that records the dealer, the end customer and the installation site as separate records, so every lead has an owner from first contact.',
      },
      {
        service: 'automation',
        t: 'Quote and demo follow-up',
        d: 'Reminders to sales when a quote has no response, and a scheduled check-in after a demo or site visit.',
      },
    ],
    technical: {
      heading: 'Technical details built into the site',
      intro: 'Equipment buyers compare models side by side. These structures make that comparison possible for search engines and for the people using them.',
      items: [
        {
          label: 'Product and ProductModel markup',
          detail: 'Each machine family uses Product markup and each model uses ProductModel, with the model number, name and description matched to the datasheet, so the page and the PDF describe the same machine.',
        },
        {
          label: 'Spec tables as HTML',
          detail: 'Capacity, power, footprint, weight and utility requirements are HTML tables with units shown, not images, so they can be read, copied and compared.',
        },
        {
          label: 'Datasheets as HTML and PDF',
          detail: 'Each datasheet has an HTML summary and a PDF download with a revision date. Superseded revisions stay at their own URL with a notice that a newer revision exists.',
        },
        {
          label: 'Certifications shown with scope',
          detail: 'Marks such as CE or UL are listed only where the specific product holds them, with the certificate body, scope and date. Where a product holds no mark, the page says nothing about one.',
        },
        {
          label: 'Quote form field logic',
          detail: 'The RFQ form asks for model, throughput, voltage and phase, site conditions and the buyer role, and hides questions that do not apply to the model selected.',
        },
        {
          label: 'Dealer locator with LocalBusiness markup',
          detail: 'A locator lists dealers and integrators using LocalBusiness markup for each authorized location, with the same facts as their listing on the directories.',
        },
        {
          label: 'Gallery loading',
          detail: 'On image galleries the goal is Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, so galleries are lazy-loaded below the fold.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Product', 'ProductModel', 'Service', 'OfferCatalog', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'palletizer 1200 kg capacity',
      'three phase 480v conveyor system',
      'industrial packaging machine for cartons',
      'ce marked industrial mixer manufacturer',
      'stainless steel mixer for food plant',
      'cnc machine tool manufacturer iso 9001',
      'industrial equipment oem dealer near me',
    ],
    journey: [
      { stage: 'Research', t: 'Searches by machine type', d: 'Looks for a machine type, capacity or voltage that fits the line.' },
      { stage: 'Shortlist', t: 'Compares model pages', d: 'Places two or three datasheets side by side and checks the utility needs.' },
      { stage: 'Engage', t: 'Requests a quote or demo', d: 'Sends a quote request with the fields engineering needs, or books a demo.' },
      { stage: 'Install', t: 'Gets service and parts', d: 'Receives the machine, then gets follow-up on service, parts and training.' },
    ],
    calculator: {
      leadLabel: 'Quote requests per month',
      valueLabel: 'Average order value',
      defaultLeads: 10,
      defaultCloseRate: 18,
      defaultValue: 65000,
    },
    pullQuote:
      'A plant engineer who can compare your model against the one they already run is halfway to a quote. Make the comparison easy and the sales call gets shorter.',
    faqs: [
      {
        q: 'Should every model have its own page?',
        a: 'Yes, for models you actually sell and support. Each page should carry that model spec table and datasheet. A single page listing ten models makes the buyer guess which one fits.',
      },
      {
        q: 'Can you write our datasheets?',
        a: 'No. Your engineering team owns the datasheets and their numbers. We publish what is approved, check that the web version matches the PDF, and flag any mismatch we find.',
      },
      {
        q: 'How do dealers and integrators fit into the site?',
        a: 'They get locator entries and, where they are authorized to quote, a contact path that routes to them. End customers are still tracked in the CRM and linked to the dealer account.',
      },
      {
        q: 'Do you help with trade show leads?',
        a: 'Not as event staff. We can set up the lead capture form, the CRM tagging and the follow-up sequence, so leads from a show are routed and answered without a backlog.',
      },
      {
        q: 'Will AI tools recommend our machines?',
        a: 'They may, if your product facts are published in plain text and stay consistent across your site and third-party listings. We cannot promise a specific recommendation, but we can make sure the accurate facts are where those tools look.',
      },
    ],
    related: ['industrial', 'tube-pipe-fabrication', 'chemical-manufacturing'],
  },
  {
    slug: 'finishing-plating',
    name: 'Finishing and Plating',
    navLabel: 'Finishing & plating',
    serviceName: 'Finishing and plating marketing',
    group: 'manufacturing',
    layout: 'spec',
    accent: 'coral',
    metaTitle: 'Finishing Marketing: Spec Pages, Drawing RFQs and Leads',
    metaDescription:
      'We build process pages, put ads behind processes drawing RFQs, and automate CRM reminders, so AI assistants can describe your shop when buyers ask.',
    eyebrow: 'Metal finishing and plating',
    h1: 'Process pages matched to the callout for buyers who check first',
    lead: 'Finishing buyers choose by coating, thickness, standard and salt spray requirement. Ads go behind the pages that already show those specs, we run CRM and approval reminders for each job, and facts stay consistent so AI assistants can describe your capabilities accurately when buyers ask for a finisher.',
    buyerContext:
      'The buyer is a quality engineer, purchasing agent or OEM supplier quality team with parts to coat to a drawing. They search by process and standard, such as type iii hard anodizing near me, electroless nickel per AMS 2404 or passivation per ASTM A967. Many arrive with a drawing callout and a deadline, so the decision often turns on whether you can meet the spec and the turn time.',
    painPoints: [
      {
        t: 'Process names do not match buyer searches',
        d: 'Shops list anodizing and plating, but buyers search by type and spec, such as type ii anodize mil-a-8625 or zinc nickel plating. The page never appears.',
      },
      {
        t: 'Drawing callouts are not answered',
        d: 'A buyer with a drawing needs the coating, thickness, masking and certification on the first screen. A general services page forces them to write in and ask.',
      },
      {
        t: 'Certifications are hard to verify',
        d: 'Nadcap, ISO 9001:2015 and AS9100D status is often missing from the site, so OEM supplier quality teams cannot confirm it before they send parts.',
      },
      {
        t: 'Quotes wait on rack and masking details',
        d: 'Buyers send part numbers and quantities, but the shop cannot price a batch without part size, rack needs and masking. That delay turns into lost jobs.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Process pages by specification',
        d: 'One page per finish, such as anodize Type II and Type III, electroless nickel, passivation and zinc plating, each listing the standard, thickness range, masking options and the information needed to quote lead time.',
      },
      {
        service: 'seo',
        t: 'Search for specs and standards',
        d: 'Pages target queries such as electroless nickel per ams 2404, but only for processes you run, linked from a finishing hub that matches how buyers search.',
      },
      {
        service: 'aeo',
        t: 'Spec answers',
        d: 'Short answers to questions such as the difference between Type II and Type III anodizing or whether anodizing changes part dimensions, written from your own process documentation.',
      },
      {
        service: 'google-business-profile',
        t: 'Local search for drop-off and pickup',
        d: 'A verified profile with the plant address, service area and photos of the line, so local manufacturers searching for a nearby finisher can find you.',
      },
      {
        service: 'paid-ads',
        t: 'Search campaigns on spec terms',
        d: 'Google Search campaigns on specific standards and processes, with negative keywords for hobby and DIY searches, and Meta retargeting limited to visitors who viewed a process page.',
      },
      {
        service: 'ai-systems',
        t: 'RFQ intake for drawings',
        d: 'An intake form that asks for drawing callout, part number, material, quantity and rack or masking notes, accepts PDF drawings and STEP files, and flags missing fields before quoting.',
      },
      {
        service: 'automation',
        t: 'Quote and approval reminders',
        d: 'Automated reminders after a quote is sent, and a follow-up when parts have been received but the first-article approval has not come back.',
      },
    ],
    technical: {
      heading: 'Technical details built into the site',
      intro: 'Finishing buyers check the spec before they call. These structures put the standards and the proof where the buyer will look for them.',
      items: [
        {
          label: 'Process specs as tables',
          detail: 'Each process page has a table with the governing standard, such as MIL-A-8625 for anodizing, the class or type, the thickness range and the materials you run, so the page reads the same as the drawing callout.',
        },
        {
          label: 'Exact standard names',
          detail: 'Pages use the standard identifiers buyers search, such as AMS 2404 for electroless nickel, ASTM B117 for salt spray testing and ASTM B568 for X-ray thickness measurement, so search engines and buyers match the page to the callout.',
        },
        {
          label: 'Certification pages with scope',
          detail: 'Nadcap accreditation, ISO 9001:2015 and AS9100D are each listed with scope, certificate number and expiry, and only if the shop holds them. A page in progress says so.',
        },
        {
          label: 'Environmental and permit statements',
          detail: 'Pages that describe regulated chemistry name the permits and controls the shop actually holds, rather than general claims about environmental compliance.',
        },
        {
          label: 'Drawing and RFQ upload',
          detail: 'The form accepts PDF drawings and STEP files, stores them in private storage limited to the quoting team, and requires a material and quantity before submission.',
        },
        {
          label: 'Service and organization markup',
          detail: 'Service markup for each process and Organization markup with the legal name and address, kept consistent with the Google Business Profile.',
        },
        {
          label: 'Floor phone speed',
          detail: 'Process pages opened from a phone on the floor are measured against Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Service', 'OfferCatalog', 'TechArticle', 'HowTo', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'type iii hard anodizing near me',
      'electroless nickel per ams 2404',
      'passivation per astm a967 service',
      'zinc nickel plating for fasteners',
      'anodize type ii mil-a-8625 shop',
      'nadcap plating shop',
      'powder coating job shop near me',
    ],
    journey: [
      { stage: 'Specify', t: 'Reads the drawing callout', d: 'Finds the process and standard that match the drawing callout.' },
      { stage: 'Verify', t: 'Checks the spec table', d: 'Reviews standards, thickness ranges and certifications before reaching out.' },
      { stage: 'Submit', t: 'Sends the drawing and quantity', d: 'Uploads the drawing, part number and quantity through the RFQ form.' },
      { stage: 'Approve', t: 'Approves the first article', d: 'Reviews the first article or process sample, then releases the batch.' },
    ],
    calculator: {
      leadLabel: 'RFQs per month',
      valueLabel: 'Average order value',
      defaultLeads: 25,
      defaultCloseRate: 30,
      defaultValue: 2400,
    },
    pullQuote:
      'Finishing is a spec-driven purchase. If a buyer cannot see the standard and the thickness before they call, they assume you do not run that process.',
    faqs: [
      {
        q: 'Can you tell us which finish a drawing needs?',
        a: 'No. Your process engineers decide what you can run and how to meet a callout. We publish those capabilities accurately and flag any page where the wording goes beyond what the shop has documented.',
      },
      {
        q: 'Should we list every process we have ever run?',
        a: 'List the processes you run today, with the standards you work to. Occasional processes can be mentioned in a sentence if buyers still ask about them, but they do not need full pages.',
      },
      {
        q: 'How do we show Nadcap or AS9100D status?',
        a: 'Show the accreditation with its scope, certificate number and expiry date, and link to the registrar or the public directory listing where one exists. If you are still in process, say that and do not show the logo.',
      },
      {
        q: 'Does search marketing bring in local shops or only OEMs?',
        a: 'Both, in different ways. Local searches for drop-off service depend on your Google Business Profile. OEM and supplier searches depend on the spec pages. We set up both so each buyer type has the right page.',
      },
      {
        q: 'Can you help with environmental permits?',
        a: 'No. Your environmental, health and safety team owns permits and compliance statements. We make sure your published statements match the permits you hold and stay current.',
      },
    ],
    related: ['chemical-manufacturing', '3d-additive-manufacturing', 'welding-fabrication'],
  },
  {
    slug: 'industrial',
    name: 'Industrial',
    navLabel: 'Industrial suppliers',
    serviceName: 'Industrial supplier marketing',
    group: 'manufacturing',
    layout: 'split',
    accent: 'blue',
    metaTitle: 'Industrial Supplier Marketing: Catalogs and Drawing RFQs',
    metaDescription:
      'We build catalog pages, sync listings, put ads behind pages drawing RFQs and automate CRM follow-up, so AI assistants can describe your capabilities.',
    eyebrow: 'Industrial suppliers and manufacturers',
    h1: 'Industrial marketing for buyers who check tolerance before a drawing',
    lead: 'Many industrial buyers find a supplier in a directory before they ever reach your site. We make your pages, listings and RFQ form state the same facts, ads go behind the catalog pages already drawing RFQs, automate CRM follow-up, and keep specs consistent so AI tools can describe your capabilities when buyers ask for a supplier.',
    buyerContext:
      'Buyers include plant engineers, maintenance supervisors, procurement managers and OEM sourcing teams who need a supplier for a part, component or service on a recurring basis. They search by part type, material, standard and location, and often start on a distributor site or an industry directory. The first contact usually comes through a form, and the decision follows a sample, a qualification or a trial order.',
    painPoints: [
      {
        t: 'Your site describes you, not the product',
        d: 'Phrases such as quality you can count on say nothing to a buyer who needs a tolerance, a material grade and a lead time before reaching out.',
      },
      {
        t: 'Directories outrank your own site',
        d: 'Industry directories such as Thomasnet often show up for supplier searches, but their listing can carry different facts from your website, which confuses buyers and AI tools.',
      },
      {
        t: 'Documents are hard to reach',
        d: 'Catalogs, certificates and spec sheets live in a shared drive or a PDF library that is not linked from the product pages where buyers look.',
      },
      {
        t: 'RFQs arrive without the details',
        d: 'Requests come in with a vague description and a drawing in a separate email, so sales starts every quote with a round of questions.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Product and capability pages',
        d: 'A page per product family or service, with specs, materials, tolerance ranges, standards and a catalog section. Everything is structured as HTML so details can be read and compared.',
      },
      {
        service: 'seo',
        t: 'Search for parts, materials and standards',
        d: 'Pages target queries such as precision cnc machined parts supplier, but only where they match real capabilities, linked from a capabilities hub.',
      },
      {
        service: 'aeo',
        t: 'Answers to buyer questions',
        d: 'Short, accurate answers to questions like which tolerances you hold on turned parts or whether you supply certificates of conformance, written from your quality documentation.',
      },
      {
        service: 'google-business-profile',
        t: 'Directory and local presence',
        d: 'A verified Google Business Profile and a consistent listing on Thomasnet and similar directories, so the same facts appear on every platform a buyer uses.',
      },
      {
        service: 'ai-systems',
        t: 'Spec-aware RFQ form and Q&A',
        d: 'An RFQ form that accepts STEP, IGES and PDF drawings, plus a Q&A assistant that answers only from your approved catalog and certificates and hands off to sales when the answer is not there.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Account and contact tracking',
        d: 'A HubSpot or GoHighLevel setup that separates the buyer, the buying company and each project, so repeat orders and qualification status stay visible to sales.',
      },
      {
        service: 'automation',
        t: 'RFQ follow-up',
        d: 'Reminders to sales for open RFQs, and a scheduled check-in after a sample or trial order to ask whether the parts met the drawing.',
      },
    ],
    technical: {
      heading: 'Technical details built into the site',
      intro: 'These are the checkable details industrial buyers and their AI tools look for. Each one is part of the page, not an add-on.',
      items: [
        {
          label: 'Organization and LocalBusiness markup',
          detail: 'Your legal name, addresses and phone number, matching the details in your Google Business Profile and directory listings, so the facts agree across every source.',
        },
        {
          label: 'Product and Service markup',
          detail: 'Each product family uses Product markup and each capability uses Service, with OfferCatalog grouping the services you offer so the catalog is machine-readable.',
        },
        {
          label: 'Catalog PDFs made indexable',
          detail: 'Each catalog or spec sheet has an HTML summary page and a PDF download, so specs can be read by search engines and not only by people who open the file.',
        },
        {
          label: 'Certificates with scope and dates',
          detail: 'Certificates such as ISO 9001:2015, AS9100D or IATF 16949 are listed with scope, certificate number and expiry, only where held, with the registrar named.',
        },
        {
          label: 'Compliance statements',
          detail: 'RoHS, REACH and similar statements are made per product and tied to the supplier declarations or test reports the company holds.',
        },
        {
          label: 'RFQ form with CAD upload',
          detail: 'STEP, IGES and PDF uploads go to private storage, and the form requires material, quantity and tolerance before it can be submitted.',
        },
        {
          label: 'Catalog and RFQ speed',
          detail: 'The catalog and RFQ pages aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, measured from phones.',
        },
      ],
    },
    schemaTypes: ['Organization', 'LocalBusiness', 'Product', 'Service', 'OfferCatalog', 'TechArticle', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'precision cnc machined parts supplier',
      'ss 316 sheet cutting service',
      'custom metal fabrication with iso 9001',
      'as9100d machined components supplier',
      'industrial rubber gasket manufacturer',
      'custom plastic injection molding quote',
      'thomasnet industrial parts supplier',
    ],
    journey: [
      { stage: 'Discover', t: 'Finds you by search or directory', d: 'Arrives from a search result or a directory listing that matches the part.' },
      { stage: 'Qualify', t: 'Checks catalog and certificates', d: 'Reviews capabilities, certificates and compliance statements.' },
      { stage: 'Request', t: 'Uploads a drawing and sends an RFQ', d: 'Submits the part details and CAD file through one form.' },
      { stage: 'Trial', t: 'Orders a sample or trial batch', d: 'Receives the sample, reviews it against the drawing, then decides on production.' },
    ],
    calculator: {
      leadLabel: 'RFQs per month',
      valueLabel: 'Average order value',
      defaultLeads: 30,
      defaultCloseRate: 20,
      defaultValue: 5000,
    },
    pullQuote:
      'Industrial buyers forgive a plain website. What they do not forgive is a spec they cannot find, or a directory listing that says something different from your homepage.',
    faqs: [
      {
        q: 'Will a better website get us more RFQs?',
        a: 'It can make it easier for buyers to find and qualify you, but it cannot make a buyer send an RFQ. The most reliable levers are accurate capability pages, consistent directory listings and an RFQ form that asks the right questions.',
      },
      {
        q: 'Do you write our catalog content?',
        a: 'We can help structure and edit the content, but your engineers and quality team decide what the catalog says. We flag any capability claim we cannot tie to your documentation.',
      },
      {
        q: 'What should go in the RFQ form?',
        a: 'The fields that let your team quote without a follow-up: part description, material, quantity, tolerance, finish, drawing or CAD file and required delivery date. Keep optional fields to a minimum so people still submit the form.',
      },
      {
        q: 'Should we be listed on Thomasnet?',
        a: 'For most industrial suppliers a complete, accurate listing is worth keeping, and it has to match your website. We can set it up and keep it consistent, but your team should approve each claim before it goes live.',
      },
      {
        q: 'How do you keep the sales pipeline clean?',
        a: 'By setting pipeline stages that match how you actually quote, then tagging each RFQ by product family and source. That makes it clear which pages produce quote requests and which do not.',
      },
    ],
    related: ['equipment-manufacturing', 'finishing-plating', 'chemical-manufacturing'],
  },
];
