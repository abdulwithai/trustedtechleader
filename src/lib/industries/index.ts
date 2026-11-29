import type { IndustryPage } from './types';
import { INDUSTRY_INDEX } from './types';
import { HOME_SERVICES } from './data-home-services';
import { HEALTH } from './data-health';
import { LEGAL_B2B } from './data-legal-b2b';
import { MANUFACTURING_A } from './data-manufacturing-a';
import { MANUFACTURING_B } from './data-manufacturing-b';
import { INDUSTRIAL_LOGISTICS } from './data-industrial-logistics';

export * from './types';

const ALL: IndustryPage[] = [
  ...HOME_SERVICES,
  ...HEALTH,
  ...LEGAL_B2B,
  ...MANUFACTURING_A,
  ...MANUFACTURING_B,
  ...INDUSTRIAL_LOGISTICS,
];

/** Industry pages in INDUSTRY_INDEX order. Only slugs with data are returned. */
export const INDUSTRY_PAGES: IndustryPage[] = INDUSTRY_INDEX.map((i) => ALL.find((p) => p.slug === i.slug)).filter(
  (p): p is IndustryPage => Boolean(p),
);

export const getIndustryPage = (slug: string): IndustryPage | undefined => INDUSTRY_PAGES.find((p) => p.slug === slug);
