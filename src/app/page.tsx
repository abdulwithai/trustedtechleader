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
import Pricing from '@/components/home/Pricing';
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

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: SITE.name,
  url: SITE.url,
  email: SITE.email,
  slogan: SITE.tagline,
  description: SITE.defaultDescription,
  areaServed: 'US',
  knowsAbout: ['Social media content', 'Meta and Google Search ads', 'CRM setup', 'Marketing automation'],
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
      <Pricing />
      <Founding />
      <HomeFaq />
      <CTABand
        primaryHref={SITE.bookHref}
        primaryLabel={SITE.bookLabel}
        body={<>Prefer email? <a href={`mailto:${SITE.email}`}>{SITE.email}</a></>}
      />
    </PageShell>
  );
}
