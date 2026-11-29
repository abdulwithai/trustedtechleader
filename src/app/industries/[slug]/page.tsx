import type { Metadata } from 'next';
import type { ComponentType } from 'react';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { INDUSTRY_PAGES, getIndustryPage, type IndustryPage, type LayoutFamily } from '@/lib/industries';
import { OG_IMAGE, SITE } from '@/lib/site';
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

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = getIndustryPage(slug);
  if (!page) return {};
  const hero = heroMedia(page.slug);
  const image = hero ? (hero.type === 'video' ? hero.poster : hero.src) : OG_IMAGE;
  const { metaTitle, metaDescription: description } = page;
  // Keep the "| TrustedTechLeader" suffix when the title fits in 60 chars with it.
  const title = metaTitle.length + 20 > 60 ? { absolute: metaTitle } : metaTitle;
  return {
    title,
    description,
    alternates: { canonical: `/industries/${page.slug}/` },
    openGraph: {
      type: 'website',
      siteName: SITE.name,
      title: `${metaTitle} | ${SITE.name}`,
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
    provider: { '@type': 'Organization', '@id': `${SITE.url}/#organization`, name: SITE.name, url: SITE.url },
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
