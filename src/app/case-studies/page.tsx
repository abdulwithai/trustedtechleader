import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import CaseStudyFilter from '@/components/case-studies/CaseStudyFilter';
import { CASE_STUDIES, CASE_STUDY_CATEGORIES } from '@/lib/case-studies';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/work.css';
import '@/styles/case-studies-index.css';

const title = 'Past builds';
const description =
  'Real builds by the founder of TrustedTechLeader in CRM, automation, data and web, described from the code or live site. No marketing claims or invented numbers.';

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
    { '@type': 'ListItem', position: 2, name: 'Past builds', item: `${SITE.url}/case-studies/` },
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
        <p className="eyebrow">Past builds</p>
        <h1>Things I have built</h1>
        <p className="lead">
          Custom CRM, billing and operations systems, AI tools, mobile apps, law-firm sites and WordPress builds. These are not marketing
          results. They show how I work with CRMs, automation and data, the same skills I use on your marketing. Each one is written up from
          the code or the public site, with no invented numbers.
        </p>
      </Section>
      <Section tone="tint" aria-labelledby="all-case-studies">
        <h2 id="all-case-studies" className="visually-hidden">All past builds</h2>
        <CaseStudyFilter studies={CASE_STUDIES} categories={CASE_STUDY_CATEGORIES} />
        <p className="csi-note">
          Past builds are described from the codebase or the public site. No client is named for private software builds and no metrics are
          claimed.
        </p>
      </Section>
      <CTABand
        title="Want the same care on your marketing?"
        body="I put the same attention into your content, ads, CRM and automation. Book a 20-minute call and tell me what you need."
      />
    </PageShell>
  );
}
