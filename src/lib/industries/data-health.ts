import type { IndustryPage } from './types';

/* Health and medical industry pages. Team voice, first person plural.
   Compliance points are general guidance, not legal advice. */
export const HEALTH: IndustryPage[] = [
  {
    slug: 'dental',
    name: 'Dental',
    navLabel: 'Dental',
    serviceName: 'Dental marketing',
    group: 'health',
    layout: 'split',
    accent: 'teal',
    metaTitle: 'Dental Marketing: Treatment Content, Ads and Patient CRM',
    metaDescription:
      'We build treatment pages, run ads behind pages already getting calls and track inquiries in a CRM, so AI assistants can describe your practice accurately.',
    eyebrow: 'Dental offices',
    h1: 'Be the dentist patients book first: treatment pages, ads and a CRM',
    lead: 'Patients compare offices on reviews and booking ease, so we build treatment pages that answer their questions. Ad budget goes behind the pages already bringing calls, every request lands in a CRM with consent-based recall texts, and listings stay accurate so ChatGPT, Claude and Gemini can describe your practice when patients ask who to see.',
    buyerContext:
      'Most dental patients choose from a short list of nearby results and the map pack, then check reviews and whether booking is easy. Searches are usually for a specific need, like an emergency dentist, Invisalign provider or dental implants in a named town. Insurance network status is a common deciding factor, so it has to be stated clearly on the site.',
    painPoints: [
      {
        t: 'Competitors fill the map pack',
        d: 'Practices with more complete profiles, more reviews and closer treatment pages tend to be shown first for local dental searches. A practice that is not in the top local results often never gets the call.',
      },
      {
        t: 'Treatment pages are thin',
        d: 'One services page with a list of treatments does not match the searches people actually type. Each main treatment needs its own page with a plain explanation, the visit process and who it is for.',
      },
      {
        t: 'Booking takes too many steps',
        d: 'Patients on a phone leave when a form is long or the calendar does not load. A short booking path and a clear phone number usually matter more than another design refresh.',
      },
      {
        t: 'Reviews are inconsistent',
        d: 'Some offices ask for reviews once and then stop. A simple, compliant request process keeps reviews steady, and thoughtful replies show that a real team is paying attention.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Treatment-led site structure',
        d: 'We build the site around treatments and locations: general care, emergency visits, cosmetic work, implants, orthodontic referrals and any specialty you offer. Each page names the dentist, describes the visit and has a booking path that works on a phone.',
      },
      {
        service: 'seo',
        t: 'Local search for each town you serve',
        d: 'Titles, headings, internal links and location pages target dentist searches by town and by treatment. We avoid city doorway pages with copied text, because each page needs real local detail to be useful.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile set up and kept current',
        d: 'Accurate categories, listed services, hours, real office photos and a consistent name, address and phone across directories. We also set a monthly routine for posts and photo updates.',
      },
      {
        service: 'paid-ads',
        t: 'Search ads for high-intent terms',
        d: 'Google search campaigns for terms like emergency dentist or teeth cleaning near me, with each ad sent to the matching treatment page. We keep ad copy away from outcome promises and do not use health-based audience targeting on Meta.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Lead tracking from first contact to chair',
        d: 'Calls, form fills and booking requests land in one pipeline so the front desk can see which channel each patient came from. Any system that holds patient details needs a signed BAA before it goes live.',
      },
      {
        service: 'automation',
        t: 'Recall reminders and review requests',
        d: 'Recall reminders, appointment confirmations and review requests run on a schedule. Texts and emails go only to people who gave consent, and messages stay free of treatment details.',
      },
    ],
    technical: {
      heading: 'Technical details for dental sites',
      intro: 'These are the checks we run on dental websites before and after launch. Each one can be tested, which is the point.',
      items: [
        {
          label: 'Treatment page architecture',
          detail:
            'One URL per treatment, a unique H1, breadcrumbs, and links from the treatments hub. Office location pages carry a Dentist or MedicalClinic entity whose address, phone and hours match the Google profile.',
        },
        {
          label: 'Provider bio pages with credentials',
          detail:
            'Each dentist has a page with education, license and any board or specialty credentials shown on the page. Person markup uses only those visible details, so the structured data never claims more than the page does.',
        },
        {
          label: 'Insurance-accepted pages',
          detail:
            'The in-network plan list is checked against each payer directory on a set schedule, with a note that coverage depends on the individual plan. Out-of-date plan lists cause complaints and erode trust quickly.',
        },
        {
          label: 'Online booking integration',
          detail:
            'The scheduler loads from the practice management vendor, works with the keyboard, and sends no patient name or reason for visit to analytics. Appointment type is picked from a short list, not typed as free text.',
        },
        {
          label: 'Speed on the booking path',
          detail:
            'We aim for the thresholds Google calls good: Largest Contentful Paint at or under 2.5 seconds on the home and treatment pages, Interaction to Next Paint at or under 200 milliseconds on the booking steps, and Cumulative Layout Shift at or under 0.1, all at the 75th percentile. Office photos are compressed with set dimensions, and the booking widget loads after first paint.',
        },
        {
          label: 'Consent-aware analytics and call tracking',
          detail:
            'Analytics loads only after consent where required. Call tracking records the call source, not the conversation, and no UTM value includes a patient name, symptom or treatment history.',
        },
        {
          label: 'Accessibility',
          detail:
            'WCAG 2.2 AA checks on forms, color contrast, alt text on office photos and focus order on the booking path, tested with a keyboard and a screen reader.',
        },
      ],
    },
    schemaTypes: ['Dentist', 'MedicalClinic', 'Person', 'MedicalWebPage', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'dentist near me',
      'emergency dentist open now',
      'family dentist accepting new patients',
      'dentist that accepts my insurance',
      'dental implants cost',
      'invisalign provider near me',
      'dentist with online booking',
      'teeth whitening dentist reviews',
    ],
    journey: [
      {
        stage: 'Search',
        t: 'Finds the practice on the map or in search',
        d: 'They search for a treatment or an emergency and see a profile with reviews, photos and hours.',
      },
      {
        stage: 'Compare',
        t: 'Reads the treatment page and checks insurance',
        d: 'They read the treatment page, check whether their plan is accepted and look at the dentist bio.',
      },
      {
        stage: 'Book',
        t: 'Books a first visit online or by phone',
        d: 'A short booking path or a clear phone number gets them on the calendar without a long form.',
      },
      {
        stage: 'Return',
        t: 'Comes back for care and refers friends',
        d: 'Recall reminders and a simple review request keep the relationship active and bring in the next patient.',
      },
    ],
    calculator: {
      leadLabel: 'New patient inquiries per month',
      valueLabel: 'Average patient value',
      defaultLeads: 30,
      defaultCloseRate: 40,
      defaultValue: 1200,
    },
    pullQuote:
      'A dental website should make booking easy before it tries to look impressive, and the difference shows up in the phone calls.',
    faqs: [
      {
        q: 'How long does dental SEO take to show results?',
        a: 'Local dental search often moves within a few months after profile cleanup and treatment page work, but timing depends on competition in your town, the current state of the site and how many reviews you have. We do not promise a ranking or a date.',
      },
      {
        q: 'Can I list my insurance plans on my website?',
        a: 'Yes, and list only plans you are currently in network with. Check each payer directory on a schedule, add a note that coverage depends on the patient plan, and remove any plan you no longer accept.',
      },
      {
        q: 'Can I use patient reviews in my marketing?',
        a: 'Reviews patients post on their own are fine to show. Do not offer discounts or perks for reviews, do not write or buy reviews, and keep replies general so they do not confirm that someone was a patient or discuss their treatment. Check your state dental board rules with your compliance advisor.',
      },
      {
        q: 'Do I need a BAA with my marketing vendors?',
        a: 'If a vendor creates, receives, maintains or transmits patient information for you, HIPAA generally requires a signed business associate agreement with that vendor. Website forms, scheduling, CRM and texting tools are the usual examples. Ask for the BAA before you send any patient data, and confirm the details with your compliance advisor.',
      },
      {
        q: 'Will you run ads that target patients by condition?',
        a: 'No. Meta restricts health-related targeting and sensitive personal attributes, and Google Ads healthcare policies restrict some targeting and claims. We build ads around services and locations and check current platform policy before a campaign goes live.',
      },
    ],
    related: ['orthodontists', 'med-spas', 'healthcare'],
  },
  {
    slug: 'orthodontists',
    name: 'Orthodontist',
    navLabel: 'Orthodontists',
    serviceName: 'Orthodontist marketing',
    group: 'health',
    layout: 'journey',
    accent: 'violet',
    metaTitle: 'Orthodontist Marketing: Braces, Aligners and Consults',
    metaDescription:
      'We build braces and aligner pages, run ads behind consult pages drawing requests and track them in a CRM, so AI assistants can describe your office accurately.',
    eyebrow: 'Orthodontic offices',
    h1: 'Consult pages and follow-up for parents who compare costs first',
    lead: 'Families weighing braces or aligners want clear costs and an easy consult request. We point search ads at the consult pages already drawing requests, a short form feeds one CRM with a named owner, and office details stay consistent so ChatGPT, Claude and Gemini can describe your office when parents ask for a recommendation.',
    buyerContext:
      'Parents often research on a phone in the evening, comparing a few offices on reviews, price clarity and how easy it is to book a free consult. Adults looking at clear aligners tend to read treatment pages and before and after photos more closely. Financing and insurance questions come up early in most searches.',
    painPoints: [
      {
        t: 'Consult requests stall on long forms',
        d: 'A form that asks for medical history before a consult is booked loses many parents. A short request with a phone option works better for a first contact.',
      },
      {
        t: 'Before and after photos need a process',
        d: 'Photos of minors need written consent from a parent or guardian, and adult photos need signed releases. Without a process, the most persuasive content on the site is also the riskiest.',
      },
      {
        t: 'Treatment pages are generic',
        d: 'Braces, clear aligners, early treatment and adult orthodontics are different searches with different buyers. One page for all of them rarely ranks for any of them.',
      },
      {
        t: 'Financing is hard to find',
        d: 'Parents want the monthly cost range and payment options early. When that answer is buried, they move on to the next office.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Separate paths for each treatment',
        d: 'Braces, clear aligners, early treatment and adult care each get a page with a plain explanation of who it suits, the typical appointment flow and a consult button. Financing has its own page.',
      },
      {
        service: 'seo',
        t: 'Local pages for the towns you draw from',
        d: 'Pages for the communities your patients actually come from, with real local details such as the office location, the school districts you serve and parking. No copied city templates.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile with the right services',
        d: 'Accurate categories, listed services, hours, real office photos, and posts about open house events or technology you actually offer.',
      },
      {
        service: 'paid-ads',
        t: 'Search ads for consult intent',
        d: 'Google search campaigns for terms like braces consultation near me or clear aligners cost. Each ad goes to the matching treatment page, and claims about speed or results stay within what your clinical team can support.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Consult pipeline with a clear owner',
        d: 'Consult requests, calls and texts land in one pipeline with a named owner and a follow-up timer. Any tool that holds parent or patient details needs a BAA before it goes live.',
      },
      {
        service: 'automation',
        t: 'Consult and records reminders',
        d: 'Consult confirmations, reminder texts and referral thank-you messages run on a schedule. Texts go only to people who gave consent, and messages leave out treatment details.',
      },
    ],
    technical: {
      heading: 'Technical details for orthodontic sites',
      intro: 'These are the checks we run on orthodontic websites. The consent and booking details matter as much as the speed.',
      items: [
        {
          label: 'Treatment and age-group architecture',
          detail:
            'Separate URLs for braces, clear aligners, early treatment and adult care, each with a unique H1 and an FAQ section that matches real questions. Treatment pages link to the consult page and the financing page.',
        },
        {
          label: 'Consent workflow for before and after photos',
          detail:
            'Each photo is stored with a signed consent form, a parent or guardian signature for anyone under 18, a date and a removal process. Alt text describes the treatment view without naming the patient.',
        },
        {
          label: 'Consult booking integration',
          detail:
            'The consult form or scheduler collects appointment type and contact details, not medical history. If it collects any patient health information, it runs on a HIPAA-eligible tool with a signed BAA, and confirmation emails leave out clinical detail.',
        },
        {
          label: 'Financing and pricing content',
          detail:
            'Price ranges and financing pages are reviewed each quarter and show the review date. Monthly payment examples state the terms and the lender, and link to the lender terms.',
        },
        {
          label: 'Treatment page photos',
          detail:
            'Treatment pages with large smile photos are where we focus first. The goal is Largest Contentful Paint at or under 2.5 seconds, which means compressed images with set dimensions. For the consult form we aim for Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 across the page.',
        },
        {
          label: 'Consent-aware tracking and call tracking',
          detail:
            'Tags load only after consent where required. Call tracking logs the call source and outcome, not the conversation, and any call recording follows state two-party consent rules.',
        },
        {
          label: 'Accessibility on forms and galleries',
          detail:
            'WCAG 2.2 AA for the consult form, keyboard use for before and after sliders, and captions or text alternatives for any video. Schema for orthodontic offices is usually MedicalClinic or Dentist depending on how the practice is set up, and we choose the closest fit rather than inventing a type.',
        },
      ],
    },
    schemaTypes: ['MedicalClinic', 'MedicalBusiness', 'Person', 'MedicalWebPage', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'orthodontist near me',
      'braces cost for adults',
      'clear aligners consultation',
      'invisalign provider near me',
      'orthodontist that offers payment plans',
      'kids braces consultation',
      'orthodontist reviews',
      'early orthodontic treatment for children',
    ],
    journey: [
      {
        stage: 'Search',
        t: 'Looks for an orthodontist for a child or for themselves',
        d: 'A parent or adult searches for braces or aligners and sees a profile with reviews and office photos.',
      },
      {
        stage: 'Compare',
        t: 'Reads treatment and financing pages',
        d: 'They check the treatment page for their age group, the financing options and whether a free consult is offered.',
      },
      {
        stage: 'Consult',
        t: 'Requests a consult by form or phone',
        d: 'A short request with a phone option gets a consult on the calendar, and the team confirms by text or email.',
      },
      {
        stage: 'Start',
        t: 'Starts treatment and keeps appointments',
        d: 'Reminders and clear appointment details keep the case moving, and happy patients can leave reviews through a compliant request.',
      },
    ],
    calculator: {
      leadLabel: 'Consult requests per month',
      valueLabel: 'Average case value',
      defaultLeads: 12,
      defaultCloseRate: 35,
      defaultValue: 5500,
    },
    pullQuote:
      'An orthodontic website should answer the parent question about cost and time before it asks for a phone number.',
    faqs: [
      {
        q: 'Can I show before and after photos of my patients?',
        a: 'Only with written consent from each patient, and from a parent or guardian for anyone under 18. Keep the signed forms on file, honor removal requests, and avoid photos that reveal identity when the patient has not agreed to that. Your state dental board rules and your compliance advisor set the details.',
      },
      {
        q: 'Do I need a BAA with my consult form provider?',
        a: 'If the form collects anything about a patient health condition or treatment history, use a HIPAA-eligible tool and get a signed BAA from the vendor. A name and phone number on a consult request still deserve a secure setup. Confirm the requirements with your compliance advisor.',
      },
      {
        q: 'Can I run ads aimed at parents of teenagers?',
        a: 'Ads can target by location and search terms. We do not use targeting based on health conditions or sensitive personal traits, and Meta restricts that kind of targeting anyway. Ads should describe the service and the consult, not promise a result.',
      },
      {
        q: 'How should I reply to a review that mentions treatment details?',
        a: 'Reply with a short, general message that thanks the reviewer and invites them to call, without confirming they were a patient or discussing their treatment. Keeping replies general is a safe default, and your compliance advisor can confirm the approach for your practice.',
      },
      {
        q: 'Will you write the financing terms for me?',
        a: 'No. We can help present your financing options clearly, but the rates, terms and eligibility come from your lender or payment provider and your own compliance review. We do not invent prices or offers.',
      },
    ],
    related: ['dental', 'plastic-surgery', 'medical-practices'],
  },
  {
    slug: 'medical-practices',
    name: 'Medical Practice',
    navLabel: 'Medical practices',
    serviceName: 'Medical practice marketing',
    group: 'health',
    layout: 'editorial',
    accent: 'blue',
    metaTitle: 'Medical Practice Marketing: Patient Content and CRM',
    metaDescription:
      'We add named reviewers to condition pages, run ads that stick to facts and track inquiries in a CRM, so AI assistants can describe the practice correctly.',
    eyebrow: 'Clinics and physician groups',
    h1: 'Reviewed condition pages and ads for patients who search by symptom',
    lead: 'Readers want to know who wrote a health page and when, so we add named reviewers. Ads that stick to facts run toward pages already drawing inquiries, leads flow into a CRM with recall texts free of clinical detail, and details stay consistent so ChatGPT, Claude and Gemini can describe the practice when patients ask for a recommendation.',
    buyerContext:
      'Patients search for a doctor who takes their insurance, is taking new patients and is close to home. Many search for a symptom or condition first and then look for a practice. Google treats health content as YMYL, so author credentials, review dates and clear sourcing matter as much as keywords.',
    painPoints: [
      {
        t: 'Provider pages are thin',
        d: 'A list of doctors with a photo and a name does not show training, board certification, languages spoken or the conditions they treat. Patients and search engines both need more than that.',
      },
      {
        t: 'Health content has no named reviewer',
        d: 'Symptom and condition pages without a named clinical reviewer and a visible review date lose trust quickly. Those details are easy to add and easy to forget.',
      },
      {
        t: 'New patient intake is slow',
        d: 'Practices that take new patients need a clear path for scheduling, insurance questions and forms. A portal link buried in the footer is a common cause of lost new patients.',
      },
      {
        t: 'Multi-location data drifts',
        d: 'Different phone numbers, hours and provider lists across locations and directories confuse patients and make it harder for search engines to match each office correctly.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Provider and specialty architecture',
        d: 'Provider pages with training, board certification, hospital affiliations, languages and accepted insurance. Specialty hubs link to conditions and services, with one clear path to a new patient visit.',
      },
      {
        service: 'seo',
        t: 'Condition and service pages written for patients',
        d: 'Pages for common conditions and services in plain language, with clear next steps and a named clinical reviewer. Location pages include real details for each office.',
      },
      {
        service: 'aeo',
        t: 'Direct answers to patient questions',
        d: 'Short answers near the top of each page for questions like whether a referral is needed or whether a plan is accepted. Clear headings and FAQ sections help search engines and voice assistants pick accurate text.',
      },
      {
        service: 'google-business-profile',
        t: 'Accurate profiles for each location',
        d: 'Every location has a profile with correct hours, services, provider names and photos. Profile changes go through the same checklist as the website so the information matches everywhere.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'New patient and referral tracking',
        d: 'Inquiries, referral requests and portal sign-ups flow into one CRM with a named owner. Any system that holds patient information needs a HIPAA-eligible setup and a signed BAA.',
      },
      {
        service: 'automation',
        t: 'Recall and appointment reminders',
        d: 'Recall reminders, appointment confirmations and pre-visit forms go out on a schedule. Messages reach only patients who consented to text or email, and previews show no clinical details.',
      },
    ],
    technical: {
      heading: 'Technical details for medical practice sites',
      intro: 'These are the checks we run on medical practice websites. Accuracy and the review process matter as much as speed.',
      items: [
        {
          label: 'Provider and physician markup',
          detail:
            'Person and Physician markup for each clinician uses only the name, credentials, specialty and affiliations shown on the page. Location pages use MedicalClinic markup with address, phone and hours that match the Google profile.',
        },
        {
          label: 'Medical review metadata',
          detail:
            'Condition and service pages show a named reviewer with credentials, a medically reviewed date and a last updated date. MedicalWebPage markup carries reviewedBy and lastReviewed values that match the visible text.',
        },
        {
          label: 'Insurance and new patient pages',
          detail:
            'Accepted plans are listed per location and checked on a set schedule, with a note that coverage depends on the patient plan. The new patient page lists the steps, the forms and what to bring.',
        },
        {
          label: 'Patient portal and booking links',
          detail:
            'Portal and scheduling links are clearly labeled and go to secure pages. Forms that collect health information run on HIPAA-eligible tools with a signed BAA in place.',
        },
        {
          label: 'Consent-aware analytics',
          detail:
            'Analytics and ad pixels stay off pages where patients enter health details, such as portal login, symptom forms and appointment requests. Tag rules are reviewed whenever the site changes. HHS OCR guidance on tracking technologies applies here, and we recommend caution rather than offering a legal conclusion.',
        },
        {
          label: 'Multi-location structure',
          detail:
            'Each location has a unique URL, its own hours and provider list, and a name, address and phone set that matches its profile and directory listings. Location markup is checked against the same office in Google.',
        },
        {
          label: 'Performance targets and accessibility',
          detail:
            'The targets we set for the main page templates are Google\'s "good" thresholds: Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, measured at the 75th percentile. WCAG 2.2 AA for forms, provider directories and language options, with keyboard testing on the booking path.',
        },
      ],
    },
    schemaTypes: ['Physician', 'MedicalClinic', 'MedicalOrganization', 'MedicalWebPage', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'family doctor accepting new patients',
      'doctor that takes my insurance near me',
      'internal medicine clinic near me',
      'primary care clinic with online booking',
      'same day appointment doctor',
      'doctor who takes medicare near me',
      'medical clinic reviews',
      'new patient visit what to expect',
    ],
    journey: [
      {
        stage: 'Search',
        t: 'Searches for a condition or a type of doctor',
        d: 'A patient looks up a symptom, a specialty or a doctor accepting new patients and sees a clinic profile.',
      },
      {
        stage: 'Verify',
        t: 'Checks the provider and insurance',
        d: 'They open the provider page, confirm training and accepted plans, then check the location and hours.',
      },
      {
        stage: 'Schedule',
        t: 'Books or calls for a new patient visit',
        d: 'A clear booking path or phone number gets the first appointment, with forms and steps explained ahead of time.',
      },
      {
        stage: 'Stay',
        t: 'Returns for follow-up and recalls',
        d: 'Reminders, portal access and clear follow-up instructions keep patients engaged without putting clinical detail in messages.',
      },
    ],
    calculator: {
      leadLabel: 'New patient inquiries per month',
      valueLabel: 'Average patient value',
      defaultLeads: 60,
      defaultCloseRate: 45,
      defaultValue: 450,
    },
    pullQuote:
      'A medical site earns trust when a patient can see who reviewed the information and when, before they read a single line of it.',
    faqs: [
      {
        q: 'Does my medical content need a physician reviewer?',
        a: 'Search engines hold health content to a higher standard, so we recommend a named clinician review condition and service pages, with credentials and a date shown on the page. Your medical staff and compliance advisor set the review process. We help make that review visible to readers.',
      },
      {
        q: 'Can I use Google Ads for a medical practice?',
        a: 'Yes, but Google Ads healthcare and medicines policies restrict some claims and targeting, and some categories require certification. We check current policy before a campaign goes live and keep ad text factual.',
      },
      {
        q: 'Which tools need a BAA?',
        a: 'A vendor that creates, receives, maintains or transmits protected health information on your behalf usually needs a signed business associate agreement under HIPAA. That often includes website form platforms, scheduling and portal tools, CRMs and texting services. Confirm your list with your compliance advisor.',
      },
      {
        q: 'Do I need a separate page for each provider?',
        a: 'For most practices, yes. Each provider page gives patients the training, languages and insurance details they look for, and it gives search engines a clear entity to connect to. Keep bios accurate and update them when credentials change.',
      },
      {
        q: 'How soon will I see changes in search?',
        a: 'It depends on the current site, the competition in your area and how many pages need work. Technical and profile fixes often move sooner than new content, but we do not promise a ranking or a date.',
      },
    ],
    related: ['healthcare', 'chiropractic', 'orthodontists'],
  },
  {
    slug: 'med-spas',
    name: 'Med Spa',
    navLabel: 'Med spas',
    serviceName: 'Med spa marketing',
    group: 'health',
    layout: 'mosaic',
    accent: 'coral',
    metaTitle: 'Med Spa Marketing: Treatments, Ads and Consult CRM',
    metaDescription:
      'We build treatment pages that explain each visit, run ads behind them and track consults in a CRM, so AI assistants can describe your clinic accurately.',
    eyebrow: 'Medical aesthetics',
    h1: 'Consult follow-up for clients who ask who performs each treatment',
    lead: 'Before booking, clients look for who is treating them and what aftercare involves. Ads reach the treatment pages already drawing consults, rebooking reminders go to consented clients, we track every consult in a CRM, and clinic facts stay consistent so ChatGPT, Claude and Gemini can describe the clinic when clients ask for a recommendation.',
    buyerContext:
      'Med spa clients search by treatment, like Botox near me or laser hair removal in a named area, and they compare several spas on price, reviews and before and after photos. Because these treatments are medical, the site has to explain who performs them and under what supervision.',
    painPoints: [
      {
        t: 'Treatment pages all look the same',
        d: 'A single services menu does not match searches for specific treatments. Each treatment needs its own page covering the visit, aftercare and who is a good candidate.',
      },
      {
        t: 'Pricing is unclear',
        d: 'Clients want a sense of cost before they call. A clear pricing approach, with the date it was last checked and a note that prices vary, does more than hidden pricing.',
      },
      {
        t: 'Who performs the treatment is hidden',
        d: 'Clients want to know whether a physician, nurse practitioner or other licensed clinician performs the treatment and how that work is supervised. That detail belongs on the page, not in a footnote.',
      },
      {
        t: 'Ads drift into claims',
        d: 'Aesthetic ads often promise outcomes or use images that cannot be supported. These create platform policy problems and trust problems, and they can get ad accounts restricted.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'A treatment menu that reads like care',
        d: 'Treatment pages show the visit, aftercare, provider credentials and a consult button. Photos are sized and tagged, and the booking path works on a phone.',
      },
      {
        service: 'seo',
        t: 'Local pages for the treatments you offer',
        d: 'Pages for injectables, laser treatments, facials and body contouring, each targeting local search with real details such as parking, hours and the areas you serve.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile with services and provider names',
        d: 'Services are listed with accurate categories. Provider names appear where they are relevant, and posts cover real offers that are current and disclosed clearly.',
      },
      {
        service: 'paid-ads',
        t: 'Search and Meta campaigns with claim checks',
        d: 'Google search for treatment and location terms, and Meta for awareness where the platform allows it. Ad copy avoids outcome promises and health-based targeting, and each ad goes to the matching treatment page.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Consult and membership tracking',
        d: 'Consult requests, membership sign-ups and client notes live in one CRM. If the system holds health information, it needs a HIPAA-eligible setup, and we ask each vendor to confirm in writing whether it will sign a BAA.',
      },
      {
        service: 'automation',
        t: 'Rebooking reminders and review requests',
        d: 'Rebooking reminders and aftercare messages go out on a schedule to clients who opted in. Review requests never offer a discount in exchange for a review.',
      },
    ],
    technical: {
      heading: 'Technical details for med spa sites',
      intro: 'These are the checks we run on med spa websites. Clear provider information and careful galleries matter as much as page speed.',
      items: [
        {
          label: 'Treatment page architecture',
          detail:
            'One URL per treatment, a unique H1 and meta description, breadcrumbs back to the treatments hub and links from related treatments. Each page covers one treatment, so a treatment name never appears in the title of a page about a different treatment.',
        },
        {
          label: 'Provider credential pages',
          detail:
            'Each provider page lists license type, certifications, training and any supervising physician where that applies. Person markup uses only the credentials visible on the page.',
        },
        {
          label: 'Treatment schema and pricing',
          detail:
            'MedicalProcedure markup on treatment pages carries the name and description only. Price ranges are shown only when they are accurate and dated, and each one is labeled as a starting point rather than a guarantee.',
        },
        {
          label: 'Before and after gallery governance',
          detail:
            'Galleries use written photo consent, dated images and no edits that suggest a result the treatment does not deliver. Each image has a removal process, and alt text describes the treatment, not the person.',
        },
        {
          label: 'Booking and consent-aware tracking',
          detail:
            'Booking widgets work with the keyboard and do not pass treatment names alongside personal details to analytics. Ad pixels stay off consult and client-login pages where health details are entered, following HHS OCR tracking guidance, and that setup needs regular review.',
        },
        {
          label: 'Gallery pages on phones',
          detail:
            'Photos and video on your gallery pages are compressed and sized in advance, with lazy loading below the fold and compressed video posters, so pages stay fast on a phone. The thresholds to hold them to are Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1 on mobile.',
        },
        {
          label: 'Accessibility',
          detail:
            'WCAG 2.2 AA for galleries, video controls, forms and the treatment menu. Every video has captions or a text alternative, and no key text is baked into images.',
        },
      ],
    },
    schemaTypes: ['HealthAndBeautyBusiness', 'DaySpa', 'MedicalBusiness', 'MedicalProcedure', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'botox near me',
      'med spa near me',
      'laser hair removal cost',
      'med spa with nurse injectors',
      'lip filler consultation',
      'microneedling near me',
      'med spa reviews',
      'facial treatments near me',
    ],
    journey: [
      {
        stage: 'Discover',
        t: 'Searches for a treatment or a med spa',
        d: 'A client finds a treatment page or a local profile that matches what they are considering.',
      },
      {
        stage: 'Evaluate',
        t: 'Reviews provider credentials and reviews',
        d: 'They check who performs the treatment, read the aftercare notes and the reviews, and see whether pricing is shown.',
      },
      {
        stage: 'Consult',
        t: 'Books a consult before treatment',
        d: 'A consult step comes before most treatments so the client and the provider can agree on suitability. The booking works well on a phone.',
      },
      {
        stage: 'Return',
        t: 'Rebooks and refers friends',
        d: 'Aftercare messages and rebooking reminders go out with consent, and happy clients can leave reviews through a compliant request.',
      },
    ],
    calculator: {
      leadLabel: 'Consult requests per month',
      valueLabel: 'Average client value',
      defaultLeads: 40,
      defaultCloseRate: 45,
      defaultValue: 600,
    },
    pullQuote:
      'A med spa site should explain who performs the treatment and what the client can expect, long before it shows a promotion.',
    faqs: [
      {
        q: 'Can I show before and after photos?',
        a: 'Only with written consent from each client, and the images should be dated and not edited to suggest a result the treatment does not deliver. Remove a photo when consent is withdrawn. Your compliance advisor and state medical board rules set the full details.',
      },
      {
        q: 'Can I advertise prescription treatments on Meta or Google?',
        a: 'Some prescription products have specific advertising rules, and both platforms restrict some health claims and targeting. We check current platform policy and your state rules before a campaign goes live, and we recommend your compliance advisor review any product-specific copy.',
      },
      {
        q: 'Can I offer a discount in exchange for reviews?',
        a: 'No. The FTC rule on fake reviews adopted in 2024 and its endorsement guidance make paid or undisclosed review incentives risky. Ask for honest reviews and do not attach rewards to them.',
      },
      {
        q: 'Do I need a BAA with my CRM?',
        a: 'If the CRM stores health details, such as treatment history or medical intake answers, you need a HIPAA-eligible setup and a signed BAA with the vendor. Ask the vendor in writing before you send any health information.',
      },
      {
        q: 'How do I track ads without sending health data to platforms?',
        a: 'Keep pixels off pages where clients enter health details, use standard conversion events on general pages, and review tag rules whenever the site changes. HHS OCR issued guidance on tracking technologies, and parts of it were vacated by a federal court in 2024, so we treat it as a reason for caution rather than a legal ruling.',
      },
    ],
    related: ['plastic-surgery', 'dental', 'chiropractic'],
  },
  {
    slug: 'plastic-surgery',
    name: 'Plastic Surgery',
    navLabel: 'Plastic surgery',
    serviceName: 'Plastic surgery marketing',
    group: 'health',
    layout: 'cinematic',
    accent: 'violet',
    metaTitle: 'Plastic Surgery Marketing for Surgeon Practices',
    metaDescription:
      'We build procedure pages with recovery detail, put ads behind them and track consults in a CRM, so AI assistants can describe your surgeons correctly.',
    eyebrow: 'Surgeon practices',
    h1: 'Plastic surgery marketing for patients who compare surgeons first',
    lead: 'Patients read credentials and recovery details closely, so we build procedure pages that cover them first. Search ads go behind the procedure pages already drawing consults, each consult is logged in a CRM, and facts stay consistent so ChatGPT, Claude or Gemini can describe your practice accurately when patients ask for a recommendation.',
    buyerContext:
      'Patients researching a procedure often spend weeks comparing surgeons. They search by procedure and city, read reviews closely, check board certification and study galleries carefully. Financing, recovery time and the consult process are common questions before anyone calls.',
    painPoints: [
      {
        t: 'Surgeon credentials are hard to verify',
        d: 'Board certification, training and hospital privileges are scattered across the site or missing. Patients comparing surgeons check these first.',
      },
      {
        t: 'Galleries carry the most risk',
        d: 'Before and after galleries need consent, editing rules and clear context. Without a process, the strongest sales content can become a compliance problem.',
      },
      {
        t: 'Procedure pages are thin',
        d: 'Pages that repeat promises about results without explaining candidacy, recovery and risks rarely earn much trust, and they are hard to defend if questioned.',
      },
      {
        t: 'Consult requests are not qualified',
        d: 'Generic forms bring in price shoppers and people outside the practice area. Clear candidacy notes and a short consult form filter the list before the front desk spends time on it.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Surgeon and procedure architecture',
        d: 'Each surgeon has a bio page with training and certification. Each procedure has a page covering candidacy, the consult, the recovery timeline and risks, with the consult button placed after those sections.',
      },
      {
        service: 'seo',
        t: 'Procedure and city pages with real substance',
        d: 'Pages for each procedure and each area the practice serves, each with a unique explanation of what the practice does differently. Pages are not copied from one city to the next.',
      },
      {
        service: 'aeo',
        t: 'Answers to the questions patients ask first',
        d: 'Short, accurate answers to questions like how long recovery takes, what the consult covers and who is a candidate. Each answer links to the full procedure page.',
      },
      {
        service: 'paid-ads',
        t: 'Search campaigns for procedure intent',
        d: 'Google search for procedure and city terms, with ads that match the procedure page. Meta is used for awareness with no health-based targeting, and no before and after images appear in ads unless the consent and platform rules are met.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Consult pipeline with access controls',
        d: 'Consult requests, call logs and follow-up notes go into one CRM with access limited by role. A BAA is in place with any vendor that holds health information.',
      },
      {
        service: 'automation',
        t: 'Consult follow-up and review requests',
        d: 'Consult confirmations, pre-consult forms and follow-up messages run automatically for patients who consented. Review requests follow your compliance rules and never offer incentives.',
      },
    ],
    technical: {
      heading: 'Technical details for surgeon practice sites',
      intro: 'These are the checks we run on plastic surgery websites. Credential accuracy and gallery governance come first, then speed.',
      items: [
        {
          label: 'Surgeon entity pages',
          detail:
            'Person markup for each surgeon uses the name, credentials, board certification and hospital affiliations shown on the page. Each procedure page links back to the surgeon who performs it.',
        },
        {
          label: 'Procedure page structure',
          detail:
            'MedicalProcedure markup on procedure pages carries the name and description. Pages use the same H2 sections for candidacy, the consult, the procedure, recovery and risks, so the structure is consistent across the site.',
        },
        {
          label: 'Gallery consent and metadata',
          detail:
            'Each gallery image has a consent reference in the CMS, a date and a removal process. Alt text describes the view of the procedure, not the patient, and images are not edited beyond what the consent covers.',
        },
        {
          label: 'Consult form and booking',
          detail:
            'Forms collect contact details and a general procedure interest, not medical history. Any form that does collect health information runs on a HIPAA-eligible tool with a signed BAA.',
        },
        {
          label: 'Consent-aware analytics',
          detail:
            'Pixels do not fire on consult pages or on any page where patients enter health details. Tag changes are reviewed with each release. HHS OCR guidance on tracking technologies is a reason for caution, and parts of it were vacated by a federal court in 2024.',
        },
        {
          label: 'Speed on video-heavy pages',
          detail:
            'A hero video on your site should be compressed, use a poster image for the largest element and load after first paint, so visitors see content quickly. We aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, with fixed media dimensions.',
        },
        {
          label: 'Accessibility for galleries and video',
          detail:
            'WCAG 2.2 AA for sliders, video controls, captions and contrast on dark photo overlays. Every gallery works with the keyboard and has text alternatives.',
        },
      ],
    },
    schemaTypes: ['MedicalClinic', 'Physician', 'MedicalProcedure', 'MedicalWebPage', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'plastic surgeon near me',
      'board certified plastic surgeon',
      'rhinoplasty consultation',
      'tummy tuck recovery time',
      'breast augmentation surgeon reviews',
      'facelift cost',
      'mommy makeover surgeon',
      'blepharoplasty near me',
    ],
    journey: [
      {
        stage: 'Research',
        t: 'Learns about a procedure',
        d: 'A patient reads about a procedure, who it suits and how recovery works, often over several visits before searching for a surgeon.',
      },
      {
        stage: 'Vet',
        t: 'Checks credentials, reviews and galleries',
        d: 'They check board certification, training, reviews and galleries with consent details before shortlisting a surgeon.',
      },
      {
        stage: 'Consult',
        t: 'Requests a private consultation',
        d: 'A short form or a call starts the consult, and the team explains what happens and what to bring.',
      },
      {
        stage: 'Recover',
        t: 'Follows the care plan and refers others',
        d: 'Clear recovery instructions and follow-up messages sent with consent support a good recovery and make an honest review request easy to send.',
      },
    ],
    calculator: {
      leadLabel: 'Consult requests per month',
      valueLabel: 'Average procedure value',
      defaultLeads: 8,
      defaultCloseRate: 25,
      defaultValue: 8000,
    },
    pullQuote:
      'A surgeon site should show credentials and risks in plain view, because the patients who matter most read both.',
    faqs: [
      {
        q: 'Can I use before and after photos on my site?',
        a: 'Only with written consent from each patient, and with dated images that are not edited to suggest a result the procedure would not give. Each image needs a removal process if consent is withdrawn. Your state medical board rules and your compliance advisor set the full details.',
      },
      {
        q: 'Can I advertise procedures on Meta?',
        a: 'Meta restricts health-based targeting and sensitive personal attributes, and its ad policies limit some health and before and after content. We build campaigns around procedure and location, check current policy before a campaign goes live and keep copy factual.',
      },
      {
        q: 'Should my surgeon pages list board certification?',
        a: 'Yes, if it is accurate and current. Show the certifying board only when you can verify it, and link to the board directory where one is available. Misstated credentials create legal and trust problems.',
      },
      {
        q: 'Can I offer a discount for reviews?',
        a: 'No. Paying for reviews or offering perks in exchange for them conflicts with the FTC rule on fake reviews adopted in 2024 and with FTC endorsement guidance. Ask for honest reviews with no reward attached.',
      },
      {
        q: 'Do you guarantee rankings or consult numbers?',
        a: 'No. We do not promise rankings, traffic or booked consults. We can show the work, the checks we run and the measurements we track, along with what we would expect to change first.',
      },
    ],
    related: ['med-spas', 'orthodontists', 'medical-practices'],
  },
  {
    slug: 'chiropractic',
    name: 'Chiropractic',
    navLabel: 'Chiropractic',
    serviceName: 'Chiropractic marketing',
    group: 'health',
    layout: 'dashboard',
    accent: 'green',
    metaTitle: 'Chiropractic Marketing: Local Pages, Ads and Booking',
    metaDescription:
      'We build condition pages without cure claims, run local ads behind them and track bookings in a CRM, so AI assistants can describe what your clinic offers.',
    eyebrow: 'Chiropractic clinics',
    h1: 'Condition pages and local ads for patients planning a first visit',
    lead: 'Insurance and first-visit questions come up early, so we write condition pages that explain both without cure language. Local ads go to condition pages already drawing calls, booking and intake feed a CRM with steady review requests, and clinic details stay consistent so ChatGPT, Claude and Gemini can describe the clinic accurately when patients ask for a recommendation.',
    buyerContext:
      'Patients search by problem and location, like neck pain chiropractor in a named town, sciatica or care after a car accident. They look at reviews, whether the clinic takes their insurance or accepts self-pay, and how soon they can be seen. Many are comparing a chiropractor with physical therapy, so the site should explain the difference honestly.',
    painPoints: [
      {
        t: 'Condition pages overpromise',
        d: 'Pages that claim to cure a condition or promise a set number of visits create compliance risk and disappoint patients. Careful language about what care may help performs better over time.',
      },
      {
        t: 'Insurance and self-pay are confusing',
        d: 'Patients need to know whether the clinic is in network, whether it accepts self-pay and what a first visit includes. Vague answers lose the call.',
      },
      {
        t: 'Reviews are uneven',
        d: 'Some clinics collect many reviews in one period and none after that. A steady, compliant request process keeps the profile current.',
      },
      {
        t: 'Locations share one template',
        d: 'Multi-location clinics often reuse the same page for every town. Search engines and patients both notice when the local detail is missing.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Condition and service architecture',
        d: 'Pages for common complaints such as low back pain, neck pain, headaches and sports injuries, plus pages for the services you actually offer. Each page explains what a first visit involves and how to book it.',
      },
      {
        service: 'seo',
        t: 'Local pages for each clinic location',
        d: 'Each location has a page with its address, hours, parking, providers and the nearby areas it serves. Content is specific to that location, not a copy with the town name swapped.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile with services and hours',
        d: 'Accurate categories, services, hours, provider photos and posts. Holiday hours and new locations are updated the same day they change.',
      },
      {
        service: 'paid-ads',
        t: 'Search campaigns for local intent',
        d: 'Google search for chiropractor and condition terms in each service area. Ads avoid cure language and send people to the matching condition page.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'New patient intake and follow-up',
        d: 'Calls, form fills and online bookings go into one system with a named front desk owner. If intake forms collect health history, that system needs a HIPAA-eligible setup and a signed BAA.',
      },
      {
        service: 'automation',
        t: 'Appointment reminders and review requests',
        d: 'Reminders, rebooking prompts and review requests go out on a schedule to patients who consented. Review requests never offer a discount or free visit in exchange.',
      },
    ],
    technical: {
      heading: 'Technical details for chiropractic sites',
      intro: 'These are the checks we run on chiropractic websites. Clear insurance information and careful condition pages matter as much as speed.',
      items: [
        {
          label: 'Condition and service page structure',
          detail:
            'One URL per condition or service, with a unique H1, an explanation of the visit and internal links from the condition hub. Pages avoid cure and guarantee language and name the clinician who reviewed the content.',
        },
        {
          label: 'Location and provider markup',
          detail:
            'Each location uses a MedicalClinic or MedicalBusiness entity with the address, phone and hours that match its Google profile. Provider pages use Person markup with the credentials shown on the page. Chiropractic is a MedicalSpecialty value, and schema.org has no separate chiropractor type, so we do not invent one.',
        },
        {
          label: 'Insurance and self-pay pages',
          detail:
            'Accepted plans are listed per location and checked on a set schedule, with a note that coverage depends on the individual plan. Self-pay pricing appears only when it is accurate and dated.',
        },
        {
          label: 'Online booking and intake forms',
          detail:
            'Booking runs on a scheduling tool that sends no health details to analytics. Intake forms that collect health history use a HIPAA-eligible platform with a signed BAA.',
        },
        {
          label: 'Consent-aware analytics and call tracking',
          detail:
            'Tags load only where consent rules allow. Call tracking records the call source, not the conversation, and call recording follows state consent laws. HHS OCR tracking guidance applies to pages where patients enter health information.',
        },
        {
          label: 'Speed on mobile',
          detail:
            'Key pages on your site should use compressed images with fixed dimensions and a lean script budget, so the key numbers and service details are the first content to load. The bar we work toward on mobile is Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1.',
        },
        {
          label: 'Accessibility',
          detail:
            'WCAG 2.2 AA for forms, insurance tables and any exercise or video demos, with captions and text alternatives on every video.',
        },
      ],
    },
    schemaTypes: ['MedicalClinic', 'MedicalBusiness', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'chiropractor near me',
      'chiropractor for lower back pain',
      'neck pain chiropractor',
      'chiropractor that takes my insurance',
      'car accident chiropractor',
      'chiropractor with same day appointments',
      'sciatica treatment near me',
      'chiropractic reviews',
    ],
    journey: [
      {
        stage: 'Problem',
        t: 'Has pain and starts searching',
        d: 'A patient looks up the problem and a nearby option, often on a phone during a work break.',
      },
      {
        stage: 'Check',
        t: 'Reviews insurance, reviews and the first visit',
        d: 'They check whether the clinic takes their plan or the self-pay rate, read reviews and look at what happens at the first visit.',
      },
      {
        stage: 'Book',
        t: 'Books a first visit online or by phone',
        d: 'A short booking path that shows open times gets the first visit on the calendar.',
      },
      {
        stage: 'Return',
        t: 'Follows the care plan and returns',
        d: 'Clear reminders and a simple plan explanation keep patients on schedule and make the next review request easy to send.',
      },
    ],
    calculator: {
      leadLabel: 'New patient inquiries per month',
      valueLabel: 'Average new patient value',
      defaultLeads: 40,
      defaultCloseRate: 55,
      defaultValue: 450,
    },
    pullQuote:
      'A chiropractic site should say what a first visit involves and what it cannot promise, because that honesty is what earns the call.',
    faqs: [
      {
        q: 'Can I say my care cures back pain?',
        a: 'No. Claims of a cure or guaranteed results create legal and trust risk, and they do not hold up well with patients. Describe what the visit involves and what care may help, and check your state board advertising rules with your compliance advisor.',
      },
      {
        q: 'Do I need a BAA with my booking tool?',
        a: 'If the booking tool collects health information, such as symptoms as a reason for visit or intake history, use a HIPAA-eligible tool and a signed BAA. Confirm the vendor will sign one before you send any health information.',
      },
      {
        q: 'Can I run Facebook ads for back pain?',
        a: 'Meta restricts health-based targeting and sensitive personal attributes. We run ads by location and service, avoid implying health conditions in the copy and check current platform policy before a campaign goes live.',
      },
      {
        q: 'Can I ask patients to leave reviews?',
        a: 'Yes, with an honest request that offers no discount, free visit or other reward. Never write reviews for patients, and keep replies general so they do not share health details.',
      },
      {
        q: 'Can you help with a multi-location clinic?',
        a: 'Yes. Each location needs its own page, its own profile and accurate local details. We can set up the structure and the checks, and your team keeps the information current.',
      },
    ],
    related: ['dental', 'medical-practices', 'healthcare'],
  },
  {
    slug: 'healthcare',
    name: 'Healthcare',
    navLabel: 'Healthcare',
    serviceName: 'Healthcare marketing',
    group: 'health',
    layout: 'spec',
    accent: 'teal',
    metaTitle: 'Healthcare Marketing for Multi-Site Provider Groups',
    metaDescription:
      'We build location pages, run ads checked against compliance review and track referrals in one CRM, so AI assistants can describe each location accurately.',
    eyebrow: 'Provider groups',
    h1: 'Location pages and checked ads for groups that run many offices',
    lead: 'Each office runs from the same templates, so we build shared location pages with local detail. Ads cleared by compliance go to location pages already drawing inquiries, referrals flow into one CRM, and provider data stays consistent so ChatGPT, Claude and Gemini can describe each location when patients ask for a recommendation.',
    buyerContext:
      'Healthcare marketing buyers are usually practice managers, marketing directors or group owners. They need results across several locations, referral sources and service lines, and they carry more risk than most marketers do, from HIPAA and tracking to platform health ad rules. Their decision makers want evidence of process, not promises.',
    painPoints: [
      {
        t: 'Marketing and compliance work in silos',
        d: 'The marketing team builds campaigns and the compliance team reviews them late. Shared checklists for claims, tracking and consent prevent expensive rework.',
      },
      {
        t: 'Tracking gets installed without review',
        d: 'Pixels and tags are often added by a vendor or a plugin without checking which pages hold health information. This is where most avoidable risk sits.',
      },
      {
        t: 'Patient data sits in too many tools',
        d: 'Forms, CRMs, call tools and texting platforms each hold a piece of patient information, and not every one of them has a signed BAA.',
      },
      {
        t: 'Service lines compete for attention',
        d: 'Groups with many specialties often promote every service equally. That dilutes search and ad performance and makes it harder to see which service earns the best return.',
      },
    ],
    playbook: [
      {
        service: 'web-design-and-build',
        t: 'Multi-site structure with shared templates',
        d: 'Templates for provider, location and service pages, with rules for what each site can edit. Accessibility and schema are built into the templates, not added page by page.',
      },
      {
        service: 'seo',
        t: 'Service line and location search',
        d: 'Service pages and location pages for each specialty and office, linked clearly to each other. Duplicate content across locations is avoided by requiring local detail on every page.',
      },
      {
        service: 'aeo',
        t: 'Clear answers for patients and assistants',
        d: 'Short, accurate answers to common patient questions, with reviewer names and dates, so search and voice assistants quote the right information.',
      },
      {
        service: 'google-business-profile',
        t: 'Profile governance across locations',
        d: 'One owner for profile data, a shared change log and a monthly audit to catch wrong hours, duplicate listings and mismatched phone numbers.',
      },
      {
        service: 'paid-ads',
        t: 'Paid campaigns with a claims review',
        d: 'Google and Meta campaigns organized by service line and location. Ad copy and landing pages go through a claims review, and targeting follows each platform health rule.',
      },
      {
        service: 'crm-setup-and-management',
        t: 'Shared CRM with BAAs on file',
        d: 'One CRM across locations with role-based access and a logged BAA for each vendor that holds patient information. Referral and inquiry tracking shows which channels bring patients in.',
      },
      {
        service: 'automation',
        t: 'Recalls and review requests across sites',
        d: 'Recall reminders, appointment messages and review requests run from one set of templates. Texts and emails go only to consented patients, and messages carry no clinical detail.',
      },
    ],
    technical: {
      heading: 'Technical details for healthcare organization sites',
      intro: 'These are the checks we run across healthcare organization sites. Most of them apply to every location, so they are built once and tested everywhere.',
      items: [
        {
          label: 'Multi-site information architecture',
          detail:
            'Provider, location and service URLs follow one pattern across the group, with shared components and location-specific content. MedicalOrganization describes the group, and MedicalClinic or Physician entities describe locations and providers where they fit.',
        },
        {
          label: 'Tag governance and consent',
          detail:
            'A tag inventory lists every pixel and script, the pages each one runs on and who approved it. No marketing tags load on portal, login, symptom or appointment pages. Changes are reviewed before release, following HHS OCR tracking guidance, parts of which were vacated by a federal court in 2024, so we recommend caution rather than a legal conclusion.',
        },
        {
          label: 'Vendor BAA register',
          detail:
            'A list of every vendor that touches patient information, with BAA status and the date signed. Forms, CRM, call tracking, texting and scheduling tools are rechecked whenever one of them changes.',
        },
        {
          label: 'Referral and call tracking without PHI',
          detail:
            'Call tracking and form attribution record the source and the outcome, not the patient name, symptoms or reason for visit. UTM values use service and location codes only.',
        },
        {
          label: 'Schema and entity consistency',
          detail:
            'Organization, location and provider details match across the site, the Google profile and directories. MedicalWebPage carries reviewedBy and lastReviewed for clinical content, and BreadcrumbList is used where page depth warrants it.',
        },
        {
          label: 'Speed across templates',
          detail:
            'For the templates that get the most traffic, we aim for Largest Contentful Paint at or under 2.5 seconds, Interaction to Next Paint at or under 200 milliseconds and Cumulative Layout Shift at or under 0.1, measured on mobile. Third-party scripts are reviewed for their cost in each template.',
        },
        {
          label: 'Accessibility and language access',
          detail:
            'WCAG 2.2 AA across templates, with keyboard-tested forms, clear focus styles and translated pages where the patient population needs them, reviewed by a qualified translator.',
        },
      ],
    },
    schemaTypes: ['MedicalOrganization', 'MedicalClinic', 'Physician', 'MedicalWebPage', 'Person', 'FAQPage', 'BreadcrumbList'],
    searchQueries: [
      'healthcare marketing agency',
      'medical marketing agency',
      'hipaa compliant marketing agency',
      'marketing for multi location medical group',
      'healthcare seo agency',
      'patient acquisition for clinics',
      'medical practice marketing services',
      'healthcare digital marketing company',
    ],
    journey: [
      {
        stage: 'Evaluate',
        t: 'Looks for a partner who understands compliance',
        d: 'A practice manager or marketing lead compares agencies on process, references and how they handle health data.',
      },
      {
        stage: 'Scope',
        t: 'Reviews the site, tags and vendors',
        d: 'Before any campaign, the current site, tags, forms and vendors are reviewed and the gaps are listed in plain language.',
      },
      {
        stage: 'Launch',
        t: 'Builds the plan and runs the first phase',
        d: 'Templates, profiles and campaigns are built in phases, with a claims and tracking review before anything goes live.',
      },
      {
        stage: 'Grow',
        t: 'Reviews the work every month',
        d: 'Monthly reviews cover search, profiles, calls and forms, and decisions about what to change next are based on what was measured.',
      },
    ],
    calculator: {
      leadLabel: 'New patient inquiries per month',
      valueLabel: 'Average patient value',
      defaultLeads: 50,
      defaultCloseRate: 40,
      defaultValue: 800,
    },
    pullQuote:
      'Healthcare marketing that skips the compliance review is not cheaper, it is just slower to fix when something goes wrong.',
    faqs: [
      {
        q: 'Do you sign a BAA with clients?',
        a: 'If any work would involve protected health information, HIPAA requires a business associate agreement before access starts. Most marketing work does not need PHI, and we keep it that way. Your compliance advisor should confirm the setup for your organization.',
      },
      {
        q: 'Can you run tracking pixels on our patient portal?',
        a: 'Best practice is to keep marketing tags and pixels off portal, login, symptom or appointment pages where patients enter health details. HHS OCR issued guidance on tracking technologies in 2022 and updated it in 2024, and parts of it were vacated by a federal court in 2024, so the safe default is caution and a documented review with your compliance advisor.',
      },
      {
        q: 'How do you handle compliance on ads?',
        a: 'Google Ads healthcare and medicines policies and Meta health targeting rules limit some claims and audiences. Each campaign gets a claims review against current platform policy, and your compliance advisor reviews the final copy before a campaign goes live.',
      },
      {
        q: 'Can you help with multiple locations and providers?',
        a: 'Yes. The work starts with a site and profile audit, then a template structure for locations and providers, and a single owner for listing data. Each location keeps its own specific content so pages do not compete with each other.',
      },
      {
        q: 'Will you guarantee new patient numbers?',
        a: 'No. We do not guarantee rankings, patient volume or revenue. We can explain the plan, the checks and the measures we would track, and what we would change first based on the audit.',
      },
    ],
    related: ['medical-practices', 'dental', 'plastic-surgery'],
  },
];
