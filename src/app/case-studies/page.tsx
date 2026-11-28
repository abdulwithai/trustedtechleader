import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import CaseStudyFilter from '@/components/case-studies/CaseStudyFilter';
import { CASE_STUDIES, CASE_STUDY_CATEGORIES } from '@/lib/case-studies';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/work.css';
import '@/styles/case-studies-index.css';

const title = 'Case studies';
const description =
  'Custom CRM, billing and operations systems, plus law-firm sites, WordPress builds and mobile apps, described from the code or the public site. No invented metrics.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/case-studies/' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/case-studies/', images: [OG_IMAGE] },
};

const breadcrumb = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE.url}/` },
    { '@type': 'ListItem', position: 2, name: 'Case studies', item: `${SITE.url}/case-studies/` },
  ],
};

const collection = {
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  '@id': `${SITE.url}/case-studies/#webpage`,
  url: `${SITE.url}/case-studies/`,
  name: `${title} | ${SITE.name}`,
  description,
  isPartOf: { '@type': 'WebSite', '@id': `${SITE.url}/#website`, name: SITE.name, url: `${SITE.url}/` },
  inLanguage: 'en-US',
};

export default function CaseStudiesPage() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(collection) }} />
      <Section>
        <p className="eyebrow">Case studies</p>
        <h1>Case studies</h1>
        <p className="lead">
          Custom CRM, billing and operations systems, plus law-firm sites, WordPress builds and mobile apps. Every one is written up from
          the code or the public site, with no invented numbers.
        </p>
      </Section>
      <Section tone="tint" aria-labelledby="all-case-studies">
        <h2 id="all-case-studies" className="visually-hidden">All case studies</h2>
        <CaseStudyFilter studies={CASE_STUDIES} categories={CASE_STUDY_CATEGORIES} />
        <p className="csi-note">
          Case studies are described from the codebase or the public site. No client is named for private software builds and no metrics are
          claimed.
        </p>
      </Section>
      <CTABand
        title="Have a system like one of these to build?"
        body="Book a 20-minute call and tell me what it needs to do. I will scope it with you."
      />
    </PageShell>
  );
}
