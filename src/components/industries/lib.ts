import { getImage, getMedia, getVideo, type StockMedia } from '@/lib/media';
import { INDUSTRY_INDEX, type Accent, type IndustryPage, type ServiceSlug } from '@/lib/industries/types';

/** Readable labels for playbook service links. Keys match ServiceSlug in types.ts. */
export const SERVICE_LABELS: Record<ServiceSlug, string> = {
  'web-design-and-build': 'Web design and build',
  seo: 'SEO',
  geo: 'GEO',
  aeo: 'AEO',
  'google-business-profile': 'Google Business Profile',
  'paid-ads': 'Paid ads',
  'social-media-content': 'Social media content',
  'ai-systems': 'AI systems',
  'crm-setup-and-management': 'CRM',
  automation: 'Automation',
};

export const serviceHref = (slug: ServiceSlug) => `/services/${slug}/`;
export const industryHref = (slug: string) => `/industries/${slug}/`;
export const accentClass = (accent: Accent) => `ind-accent--${accent}`;

/**
 * Hero media: looping video (optional, `industry/<slug>/video`) first, then the hero photo.
 * Undefined while the manifest has no entry, so callers render the accent fallback.
 */
export function heroMedia(slug: string): StockMedia | undefined {
  return getVideo(`industry/${slug}/video`) ?? getImage(`industry/${slug}/hero`);
}

/** Secondary photo used in a supporting spot (never a video). */
export function detailMedia(slug: string): StockMedia | undefined {
  return getMedia(`industry/${slug}/detail`);
}

/** Index entries for the given slugs, in the order given. Missing slugs are dropped. */
export function relatedIndustries(slugs: string[]) {
  return slugs
    .map((s) => INDUSTRY_INDEX.find((i) => i.slug === s))
    .filter((i): i is (typeof INDUSTRY_INDEX)[number] => Boolean(i));
}

export type Page = IndustryPage;
