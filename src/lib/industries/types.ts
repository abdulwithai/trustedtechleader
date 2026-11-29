/* Contract for industry pages (/industries/[slug]/). Data files (data-*.ts) fill
   IndustryPage objects; layout components in src/components/industries/ render them.
   Do not change this file without updating every data file and layout. */

/** Every service page slug on the site (/services/<slug>/). */
export type ServiceSlug =
  | 'web-design-and-build'
  | 'seo'
  | 'geo'
  | 'aeo'
  | 'google-business-profile'
  | 'paid-ads'
  | 'social-media-content'
  | 'ai-systems'
  | 'crm-setup-and-management'
  | 'automation';

/** Seven visual layout families. Each renders the same data in a distinct design. */
export type LayoutFamily =
  | 'cinematic' // full-bleed video hero, dark overlay, horizontal scroll-snap cards
  | 'split' // split hero with photo, paper tone, sticky table of contents with scrollspy
  | 'editorial' // dark ink magazine style, numbered chapters, big pull quote, tabs
  | 'spec' // engineering spec sheet: mono labels, grid lines, spec table, RFQ flow diagram
  | 'journey' // interactive customer-journey stepper is the centrepiece, photo collage hero
  | 'dashboard' // console look, labelled tiles, the value calculator is prominent
  | 'mosaic'; // bento grid hero mixing photo + video tiles, accordion technical section

/** Accent colour per page (CSS defined in industry styles). */
export type Accent = 'blue' | 'coral' | 'teal' | 'amber' | 'violet' | 'green';

export type IndustryGroup = 'home-services' | 'health' | 'legal' | 'manufacturing' | 'industrial-logistics' | 'b2b-services';

export type IndustryPage = {
  slug: string; // must match INDUSTRY_INDEX below
  name: string; // short name, e.g. "Roofing"
  navLabel: string; // short industry label, e.g. "Roofing" or "Welding & fabrication"
  /** Name of the service for this industry, used in JSON-LD and the email subject, e.g. "Roofing marketing", "Law firm marketing". */
  serviceName: string;
  group: IndustryGroup;
  layout: LayoutFamily;
  accent: Accent;
  metaTitle: string; // <= 60 chars, no brand suffix (layout template adds it)
  metaDescription: string; // 140-160 chars
  eyebrow: string;
  h1: string;
  lead: string; // 1-2 sentences, founder voice ("I")
  /** Who the buyer is and how they search. 2-3 sentences. */
  buyerContext: string;
  painPoints: { t: string; d: string }[]; // exactly 4
  /** How each service applies to this industry. 5-7 entries, each a different service. */
  playbook: { service: ServiceSlug; t: string; d: string }[];
  /** Technical details section: real, checkable specifics (schema, site architecture, tracking, compliance). */
  technical: {
    heading: string;
    intro: string;
    items: { label: string; detail: string }[]; // 5-7
  };
  /** schema.org types that genuinely exist (verify at schema.org). */
  schemaTypes: string[];
  /** Example search queries real buyers type. 6-10. Plain lowercase. */
  searchQueries: string[];
  /** Customer journey stages for the interactive stepper. Exactly 4. */
  journey: { stage: string; t: string; d: string }[];
  /** Inputs for the "what a lead is worth" calculator. Defaults are illustrative examples, not claims. */
  calculator: {
    leadLabel: string; // e.g. "Calls and form leads per month" or "RFQs per month"
    valueLabel: string; // e.g. "Average job value" or "Average order value"
    defaultLeads: number;
    defaultCloseRate: number; // percent 1-100
    defaultValue: number; // USD
  };
  /** One short pull quote in founder voice (not a fake testimonial). */
  pullQuote: string;
  faqs: { q: string; a: string }[]; // 4-5
  related: string[]; // 3 other industry slugs from INDUSTRY_INDEX
};

/** Canonical slug list. Order = display order. layout/accent are fixed here so neighbours differ. */
export const INDUSTRY_INDEX: { slug: string; navLabel: string; group: IndustryGroup; layout: LayoutFamily; accent: Accent }[] = [
  // Home services
  { slug: 'roofing', navLabel: 'Roofing', group: 'home-services', layout: 'cinematic', accent: 'coral' },
  { slug: 'hvac', navLabel: 'HVAC', group: 'home-services', layout: 'dashboard', accent: 'teal' },
  { slug: 'plumbing', navLabel: 'Plumbing', group: 'home-services', layout: 'journey', accent: 'blue' },
  { slug: 'electricians', navLabel: 'Electricians', group: 'home-services', layout: 'spec', accent: 'amber' },
  { slug: 'foundation-repair', navLabel: 'Foundation repair', group: 'home-services', layout: 'mosaic', accent: 'green' },
  { slug: 'remodeling', navLabel: 'Remodeling', group: 'home-services', layout: 'split', accent: 'violet' },
  { slug: 'construction', navLabel: 'Construction', group: 'home-services', layout: 'cinematic', accent: 'amber' },
  // Health
  { slug: 'dental', navLabel: 'Dental', group: 'health', layout: 'split', accent: 'teal' },
  { slug: 'orthodontists', navLabel: 'Orthodontists', group: 'health', layout: 'journey', accent: 'violet' },
  { slug: 'medical-practices', navLabel: 'Medical practices', group: 'health', layout: 'editorial', accent: 'blue' },
  { slug: 'med-spas', navLabel: 'Med spas', group: 'health', layout: 'mosaic', accent: 'coral' },
  { slug: 'plastic-surgery', navLabel: 'Plastic surgery', group: 'health', layout: 'cinematic', accent: 'violet' },
  { slug: 'chiropractic', navLabel: 'Chiropractic', group: 'health', layout: 'dashboard', accent: 'green' },
  { slug: 'healthcare', navLabel: 'Healthcare', group: 'health', layout: 'spec', accent: 'teal' },
  // Legal and professional
  { slug: 'personal-injury-law', navLabel: 'Personal injury law', group: 'legal', layout: 'editorial', accent: 'coral' },
  { slug: 'family-law', navLabel: 'Family law', group: 'legal', layout: 'split', accent: 'green' },
  { slug: 'criminal-defense-law', navLabel: 'Criminal defense', group: 'legal', layout: 'cinematic', accent: 'blue' },
  { slug: 'law-firms', navLabel: 'Law firms', group: 'legal', layout: 'dashboard', accent: 'violet' },
  { slug: 'financial-services', navLabel: 'Financial services', group: 'b2b-services', layout: 'editorial', accent: 'green' },
  { slug: 'professional-services', navLabel: 'Professional services', group: 'b2b-services', layout: 'journey', accent: 'amber' },
  { slug: 'software', navLabel: 'Software & SaaS', group: 'b2b-services', layout: 'dashboard', accent: 'blue' },
  // Manufacturing
  { slug: '3d-additive-manufacturing', navLabel: '3D & additive manufacturing', group: 'manufacturing', layout: 'spec', accent: 'violet' },
  { slug: 'chemical-manufacturing', navLabel: 'Chemical manufacturing', group: 'manufacturing', layout: 'editorial', accent: 'teal' },
  { slug: 'electronics-manufacturing', navLabel: 'Electronics manufacturing', group: 'manufacturing', layout: 'mosaic', accent: 'blue' },
  { slug: 'equipment-manufacturing', navLabel: 'Equipment manufacturing', group: 'manufacturing', layout: 'cinematic', accent: 'amber' },
  { slug: 'finishing-plating', navLabel: 'Finishing & plating', group: 'manufacturing', layout: 'spec', accent: 'coral' },
  { slug: 'industrial', navLabel: 'Industrial suppliers', group: 'manufacturing', layout: 'split', accent: 'blue' },
  { slug: 'job-shops', navLabel: 'Job shops', group: 'manufacturing', layout: 'journey', accent: 'green' },
  { slug: 'manufacturing', navLabel: 'Manufacturing', group: 'manufacturing', layout: 'editorial', accent: 'amber' },
  { slug: 'oem', navLabel: 'OEMs', group: 'manufacturing', layout: 'spec', accent: 'teal' },
  { slug: 'tube-pipe-fabrication', navLabel: 'Tube & pipe fabrication', group: 'manufacturing', layout: 'cinematic', accent: 'coral' },
  { slug: 'welding-fabrication', navLabel: 'Welding & fabrication', group: 'manufacturing', layout: 'mosaic', accent: 'amber' },
  // Industrial, energy and logistics
  { slug: 'diesel-oil-gas', navLabel: 'Diesel, oil & gas', group: 'industrial-logistics', layout: 'mosaic', accent: 'coral' },
  { slug: 'distribution', navLabel: 'Distribution', group: 'industrial-logistics', layout: 'dashboard', accent: 'amber' },
  { slug: 'energy-renewables', navLabel: 'Energy & renewables', group: 'industrial-logistics', layout: 'journey', accent: 'green' },
  { slug: 'logistics', navLabel: 'Logistics', group: 'industrial-logistics', layout: 'split', accent: 'teal' },
  { slug: 'materials-handling', navLabel: 'Materials handling', group: 'industrial-logistics', layout: 'editorial', accent: 'violet' },
  { slug: 'packaging', navLabel: 'Packaging', group: 'industrial-logistics', layout: 'dashboard', accent: 'coral' },
];

export const GROUP_LABELS: Record<IndustryGroup, string> = {
  'home-services': 'Home services and construction',
  health: 'Health and medical',
  legal: 'Legal',
  'b2b-services': 'Professional, financial and software',
  manufacturing: 'Manufacturing',
  'industrial-logistics': 'Energy, logistics and industrial',
};
