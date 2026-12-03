import type { Metadata } from 'next';
import type { ComponentType } from 'react';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { INDUSTRY_PAGES, getIndustryPage, type IndustryPage, type LayoutFamily } from '@/lib/industries';
import { OG_IMAGE, SITE } from '@/lib/site';
import { ORGANIZATION_REF } from '@/lib/structured-data';
import Cinematic from '@/components/industries/Cinematic';
import Split from '@/components/industries/Split';
import Editorial from '@/components/industries/Editorial';
import Spec from '@/components/industries/Spec';
import Journey from '@/components/industries/Journey';
import Dashboard from '@/components/industries/Dashboard';
import Mosaic from '@/components/industries/Mosaic';
import { heroMedia } from '@/components/industries/lib';
import '@/styles/industries.css';
import '@/styles/industry-layouts.css';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return INDUSTRY_PAGES.map((p) => ({ slug: p.slug }));
}

const LAYOUTS: Record<LayoutFamily, ComponentType<{ page: IndustryPage }>> = {
  cinematic: Cinematic,
  split: Split,
  editorial: Editorial,
  spec: Spec,
  journey: Journey,
  dashboard: Dashboard,
  mosaic: Mosaic,
};

/** JSON-LD is escaped so "<" in copy cannot close the script tag. */
const ld = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, '\\u003c') });

const BRAND_SUFFIX = ` | ${SITE.name}`;
const MAX_TITLE_LENGTH = 60;

const TITLE_STOPWORDS = new Set([
  'for', 'and', 'to', 'of', 'the', 'a', 'an', 'in', 'with', 'local', 'multi-site', 'by', 'on', 'at', 'your',
]);

/** Drops trailing stopwords/modifiers and trailing punctuation so a title never dangles. */
function trimDanglingWords(text: string): string {
  const words = text.trim().split(/\s+/);
  while (words.length > 1) {
    const last = words[words.length - 1].replace(/[\s:,;.\-–—]+$/, '').toLowerCase();
    if (!TITLE_STOPWORDS.has(last)) break;
    words.pop();
  }
  return words.join(' ').replace(/[\s:,;\-–—]+$/, '');
}

/**
 * Page title without the brand. The layout template appends " | TrustedTechLeader", so the rendered title is at most
 * 60 chars and keeps the brand, which means the base title is at most 40 chars. Rules, in order:
 * 1. metaTitle already fits: use it.
 * 2. Prefix up to and including the word "Marketing", if it fits.
 * 3. Text before the first colon or spaced dash, if it fits.
 * 4. Cut at the last whole word that fits, then drop trailing stopwords and modifiers.
 */
function industryTitle(metaTitle: string): string {
  const room = MAX_TITLE_LENGTH - BRAND_SUFFIX.length;
  if (metaTitle.length <= room) return metaTitle;
  const marketing = metaTitle.match(/^.*?\bMarketing\b/);
  if (marketing && marketing[0].length <= room) return trimDanglingWords(marketing[0]);
  const beforeSeparator = metaTitle.split(/:|\s[-–—]\s/)[0].trim();
  if (beforeSeparator.length <= room) return trimDanglingWords(beforeSeparator);
  const words = metaTitle.split(/\s+/);
  let cut = '';
  for (const word of words) {
    const next = cut ? `${cut} ${word}` : word;
    if (next.length > room) break;
    cut = next;
  }
  return trimDanglingWords(cut);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = getIndustryPage(slug);
  if (!page) return {};
  const hero = heroMedia(page.slug);
  const image = hero ? (hero.type === 'video' ? hero.poster : hero.src) : OG_IMAGE;
  const { metaTitle, metaDescription: description } = page;
  const title = industryTitle(metaTitle);
  return {
    title,
    description,
    alternates: { canonical: `/industries/${page.slug}/` },
    openGraph: {
      type: 'website',
      siteName: SITE.name,
      title: `${title} | ${SITE.name}`,
      description,
      url: `/industries/${page.slug}/`,
      images: [image],
    },
  };
}

export default async function IndustryDetailPage({ params }: Props) {
  const { slug } = await params;
  const page = getIndustryPage(slug);
  if (!page) notFound();

  const Layout = LAYOUTS[page.layout];
  const url = `${SITE.url}/industries/${page.slug}/`;

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE.url}/` },
      { '@type': 'ListItem', position: 2, name: 'Industries', item: `${SITE.url}/industries/` },
      { '@type': 'ListItem', position: 3, name: page.navLabel, item: url },
    ],
  };

  const service = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: page.serviceName,
    serviceType: 'Marketing',
    url,
    description: page.metaDescription,
    provider: ORGANIZATION_REF,
    areaServed: { '@type': 'Country', name: 'United States' },
  };

  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: page.faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(breadcrumb)} />
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(service)} />
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(faqLd)} />
      <Layout page={page} />
    </PageShell>
  );
}
