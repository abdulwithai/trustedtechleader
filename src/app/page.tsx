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
import HomeFaq from '@/components/home/HomeFaq';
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

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${SITE.url}/#organization`,
  name: SITE.name,
  url: SITE.url,
  logo: `${SITE.url}/apple-touch-icon.png`,
  email: SITE.email,
  slogan: SITE.tagline,
  description: SITE.defaultDescription,
  areaServed: 'US',
  knowsAbout: ['Social media content', 'Meta and Google Search ads', 'CRM setup', 'Marketing automation'],
  founder: { '@id': `${SITE.url}/about/#person` },
  ...(sameAs.length > 0 ? { sameAs } : {}),
};

export default function Home() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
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
