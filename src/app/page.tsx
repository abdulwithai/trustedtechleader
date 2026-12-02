import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import CTABand from '@/components/CTABand';
import Hero from '@/components/home/Hero';
import Reels from '@/components/home/Reels';
import Tools from '@/components/home/Tools';
import ContentEngine from '@/components/home/ContentEngine';
import ServicesSection from '@/components/home/ServicesSection';
import Why from '@/components/home/Why';
import How from '@/components/home/How';
import Founding from '@/components/home/Founding';
import HomeFaq, { FAQS } from '@/components/home/HomeFaq';
import { OG_IMAGE, SITE } from '@/lib/site';

export const metadata: Metadata = {
  title: { absolute: SITE.defaultTitle },
  description: SITE.defaultDescription,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website', siteName: SITE.name,
    title: SITE.defaultTitle,
    description: SITE.defaultDescription,
    url: '/',
    images: [OG_IMAGE],
  },
};

const sameAs: string[] = [SITE.linkedin, SITE.instagram].filter((u) => u.length > 0);

const organization = {
  '@type': ['Organization', 'ProfessionalService'],
  '@id': `${SITE.url}/#organization`,
  name: SITE.name,
  alternateName: ['TTL', 'Trusted Tech Leader'],
  url: SITE.url,
  logo: { '@type': 'ImageObject', url: `${SITE.url}/apple-touch-icon.png`, width: 180, height: 180 },
  image: `${SITE.url}${OG_IMAGE}`,
  email: SITE.email,
  contactPoint: {
    '@type': 'ContactPoint',
    contactType: 'customer service',
    email: SITE.email,
    areaServed: 'US',
    availableLanguage: 'English',
  },
  slogan: SITE.tagline,
  description: SITE.defaultDescription,
  areaServed: { '@type': 'Country', name: 'United States' },
  knowsAbout: ['Social media content', 'Meta and Google Search ads', 'CRM setup', 'Marketing automation'],
  ...(sameAs.length > 0 ? { sameAs } : {}),
};

const website = {
  '@type': 'WebSite',
  '@id': `${SITE.url}/#website`,
  url: SITE.url,
  name: SITE.name,
  description: SITE.defaultDescription,
  inLanguage: 'en-US',
  publisher: { '@id': `${SITE.url}/#organization` },
};

// Mirrors the visible FAQ section (answers are plain strings), as Google requires for FAQ markup.
const faqPage = {
  '@type': 'FAQPage',
  '@id': `${SITE.url}/#faq`,
  mainEntity: FAQS.filter((f) => typeof f.a === 'string').map((f) => ({
    '@type': 'Question',
    name: f.q,
    acceptedAnswer: { '@type': 'Answer', text: f.a as string },
  })),
};

const jsonLd = { '@context': 'https://schema.org', '@graph': [organization, website, faqPage] };

export default function Home() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <Hero />
      <Reels />
      <Tools />
      <ContentEngine />
      <ServicesSection />
      <Why />
      <How />
      <Founding />
      <HomeFaq />
      <CTABand
        id="book"
        primaryHref={SITE.bookHref}
        primaryLabel={SITE.bookLabel}
        body={<>Prefer email? <a href={`mailto:${SITE.email}`}>{SITE.email}</a></>}
      />
    </PageShell>
  );
}
