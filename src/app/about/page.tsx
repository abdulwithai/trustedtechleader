import type { Metadata } from 'next';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import SplitLayout from '@/components/layout/SplitLayout';
import CardGrid from '@/components/layout/CardGrid';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/about.css';

const title = 'About';
const description =
  'Abdul Rahman, founder of TrustedTechLeader. I create social posts and videos, run Meta and Google ads, and set up CRM and automations for US small businesses.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/about/' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/about/', images: [OG_IMAGE] },
};

const person = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  '@id': `${SITE.url}/about/#person`,
  name: 'Abdul Rahman',
  jobTitle: 'Founder',
  worksFor: { '@type': 'Organization', '@id': `${SITE.url}/#organization`, name: SITE.name, url: SITE.url },
  url: `${SITE.url}/about/`,
  image: `${SITE.url}/assets/img/abdul-rahman.jpg`,
  ...(SITE.linkedin ? { sameAs: [SITE.linkedin] } : {}),
};

const values = [
  ['Honest', 'No invented results, no long contracts.'],
  ['Simple', 'A few things done consistently beat a complicated plan nobody follows.'],
  ['Yours', 'Your accounts, your content, your data.'],
];

const builds = [
  {
    href: '/case-studies/membership-sales-crm-and-billing/',
    label: 'Membership sales CRM, contracts and billing platform',
  },
  {
    href: '/case-studies/multi-tenant-pharmacy-erp-pos/',
    label: 'Multi-tenant pharmacy ERP and POS',
  },
  {
    href: '/case-studies/legal-cali-multi-practice-law-firm-seo/',
    label: 'Legal Cali: WordPress and technical SEO for a multi-practice California law firm',
  },
  {
    href: '/case-studies/ai-social-carousel-content-pipeline/',
    label: 'AI social carousel pipeline with approval dashboard',
  },
];

export default function AboutPage() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(person).replace(/</g, '\\u003c') }} />
      <Section className="about-hero">
        <div className="about-hero__grid">
          <div>
            <p className="eyebrow">About</p>
            <h1>Hi, I&rsquo;m Abdul.</h1>
            <p className="lead">
              I started TrustedTechLeader to be the marketing partner small businesses actually need: someone who creates the content, runs
              the ads, and builds the CRM and automations that turn attention into customers.
            </p>
          </div>
          <img
            src="/assets/img/abdul-rahman.jpg"
            alt="Abdul Rahman, founder of TrustedTechLeader"
            width={640}
            height={800}
            className="founder-photo"
            loading="eager"
            decoding="async"
          />
        </div>
      </Section>

      <Section aria-labelledby="what-i-do">
        <SplitLayout head={<h2 id="what-i-do">What I do</h2>}>
          <p>
            TrustedTechLeader is done-for-you marketing for US small businesses. Each month I handle the parts that usually fall between
            different people: social posts and short videos for Instagram, Facebook and TikTok, Meta and Google Search ads, the CRM where your
            leads live, and the automations that reply to a new lead right away instead of hours later.
          </p>
          <p>
            That is also why I cover search and AI answers. Local and technical SEO, Google Business Profile, GEO and AEO help buyers find
            your business and read accurate facts about it. I cannot promise rankings or recommendations from any search engine or assistant.
          </p>
        </SplitLayout>
      </Section>

      <Section aria-labelledby="how-i-work">
        <SplitLayout head={<h2 id="how-i-work">How I work</h2>}>
          <p>
            TrustedTechLeader is founder-led, so I am your point of contact. Questions about the posts, the videos, the ad campaigns and the
            automations that follow up with your leads come straight to me.
          </p>
          <p>
            Every plan is quoted in writing after a free 20-minute call, and the first deliverables arrive within 7 days of kickoff. After that
            the rhythm stays the same: content goes out on a calendar you approve, ads are tuned and reported in plain English, and your CRM
            pipelines and lead routing are kept clean.
          </p>
          <p>
            I&rsquo;m based in Pakistan and work remotely with US clients, keeping US Eastern mornings and early afternoons open for calls.
            Your social, ad, CRM and email accounts stay in your name, and software fees are paid by you directly to each provider.
          </p>
        </SplitLayout>
      </Section>

      <Section aria-labelledby="built">
        <SplitLayout head={<h2 id="built">What I have built</h2>}>
          <p>
            Alongside marketing, I have built software for other businesses. None of these builds is a marketing result. They show how I work
            with CRMs, automation and data, which is the same toolkit I bring to your marketing. Each one is written up from the code or the
            public site.
          </p>
          <CardGrid cols={2} as="ul" className="about-builds">
            <li className="card about-build">
              <strong>Business systems:</strong> a multi-tenant pharmacy ERP with point of sale, a membership sales CRM with contracts and
              billing, and a water-plant monitoring system.
            </li>
            <li className="card about-build">
              <strong>AI and automation:</strong> a pipeline that turns a topic into researched carousel slides with an approval step before
              anything is published, and an MCP server that runs a video workflow from research to script.
            </li>
            <li className="card about-build">
              <strong>Law firms:</strong> WordPress and technical SEO reviews of California law firm sites, covering service pages, location
              pages and metadata.
            </li>
            <li className="card about-build">
              <strong>Mobile apps and developer tools:</strong> iOS and Android apps, including a cafe ordering app and a breathwork studio&rsquo;s
              member app, plus a multi-platform short-video publisher.
            </li>
          </CardGrid>
          <ul className="about-build-links" role="list">
            {builds.map((b) => (
              <li key={b.href}>
                <Link href={b.href}>{b.label}</Link>
              </li>
            ))}
          </ul>
          <p>
            More are on the <Link href="/case-studies/">past builds page</Link>.
          </p>
        </SplitLayout>
      </Section>

      <Section aria-labelledby="fit">
        <SplitLayout head={<h2 id="fit">Who it is for, and who it is not for</h2>}>
          <p>
            I work best with small US businesses that sell a service and want more booked calls, such as trades, clinics and law firms. The{' '}
            <Link href="/industries/">industry pages</Link> show how I approach each one.
          </p>
          <p>
            I am a poor fit if you want on-location filming or photo shoots, TikTok ads, PR or influencer campaigns, or custom software. Those
            are not part of the monthly plans. I would rather say so on the first call than sell you something you do not need.
          </p>
          <p>I do not promise specific numbers. I will tell you what I would do, how I would quote it and how we would measure it.</p>
        </SplitLayout>
      </Section>

      <Section tone="tint" aria-labelledby="values">
        <h2 id="values">What I stand for</h2>
        <CardGrid cols={3} as="ol" className="beliefs">
          {values.map(([t, d]) => (
            <li className="card belief" key={t}>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </CardGrid>
      </Section>

      <CTABand
        title="Let's find what to fix first."
        body="Pick a time that suits you. A rough idea of what you need is enough."
        primaryHref={SITE.bookHref}
        primaryLabel={SITE.bookLabel}
        secondaryHref={`mailto:${SITE.email}`}
        secondaryLabel="Email me instead"
      />
    </PageShell>
  );
}
