import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import Button from '@/components/Button';
import FaqSplit from '@/components/layout/FaqSplit';
import SplitLayout from '@/components/layout/SplitLayout';
import CardGrid from '@/components/layout/CardGrid';
import CTABand from '@/components/CTABand';
import TierCard from '@/components/services/TierCard';
import ServiceHeroMedia from '@/components/service-detail/ServiceHeroMedia';
import { TIERS, STARTERS } from '@/components/services/data';
import { SERVICE_PAGES, getServicePage } from '@/lib/service-pages';
import { CASE_STUDIES, type CaseStudy } from '@/lib/case-studies';
import { getImage, getVideo } from '@/lib/media';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/services.css';
import '@/styles/service-detail.css';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return SERVICE_PAGES.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = getServicePage(slug);
  if (!page) return {};
  const { metaTitle, metaDescription: description } = page;
  // Keep the "| TrustedTechLeader" suffix when the title fits in 60 chars with it.
  const title = metaTitle.length + 20 > 60 ? { absolute: metaTitle } : metaTitle;
  return {
    title,
    description,
    alternates: { canonical: `/services/${page.slug}/` },
    openGraph: {
      type: 'website',
      siteName: SITE.name,
      title: `${metaTitle} | ${SITE.name}`,
      description,
      url: `/services/${page.slug}/`,
      images: [OG_IMAGE],
    },
  };
}

export default async function ServiceDetailPage({ params }: Props) {
  const { slug } = await params;
  const page = getServicePage(slug);
  if (!page) notFound();

  const url = `${SITE.url}/services/${page.slug}/`;

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE.url}/` },
      { '@type': 'ListItem', position: 2, name: 'Services', item: `${SITE.url}/services/` },
      { '@type': 'ListItem', position: 3, name: page.navLabel, item: url },
    ],
  };

  const service = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: page.navLabel,
    serviceType: page.navLabel,
    url,
    description: page.metaDescription,
    provider: { '@type': 'Organization', '@id': `${SITE.url}/#organization`, name: SITE.name, url: SITE.url },
    areaServed: { '@type': 'Country', name: 'United States' },
  };

  const faqItems = page.faqs;
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqItems.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  const plans = TIERS.filter((t) => page.planIds.includes(t.id));
  const starter = page.starterId ? STARTERS.find((s) => s.id === page.starterId) : undefined;
  const hasPlans = plans.length > 0 || Boolean(starter);

  const relatedBuilds = (page.relatedBuilds ?? [])
    .map((slug) => CASE_STUDIES.find((c) => c.slug === slug))
    .filter((c): c is CaseStudy => Boolean(c));

  const mediaKey = `service/${page.slug}/hero`;
  const video = getVideo(mediaKey);
  const image = video ? undefined : getImage(mediaKey);

  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(service).replace(/</g, '\\u003c') }} />

      <Section className="services-hero svc-hero">
        <div className="svc-hero__grid">
          <div className="svc-hero__copy">
            <p className="eyebrow">
              <Link href="/services/">Services</Link> / {page.eyebrow}
            </p>
            <h1>{page.h1}</h1>
            <p className="lead">{page.lead}</p>
            <p className="svc-pillar-note">
              This is one of {SERVICE_PAGES.length} services we run together, from the website and search to ads, content, AI and CRM.{' '}
              <a href="#one-partner">See how they fit</a>.
            </p>
            <div className="svc-actions">
              <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
              <Button href={hasPlans ? '#plans' : '#scoped-quote'} variant="secondary">See what&rsquo;s included</Button>
            </div>
            <p className="svc-hero-link">
              <Link href="/industries/">See industries we work with</Link>
            </p>
          </div>
          <ServiceHeroMedia video={video} image={image} label={page.navLabel} />
        </div>
      </Section>

      <Section tone="tint" aria-labelledby="problem-heading" className="svc-problem-section">
        <SplitLayout head={<h2 id="problem-heading">{page.problem.heading}</h2>}>
          <ul className="tier__list tier__list--check svc-problem">
            {page.problem.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </SplitLayout>
      </Section>

      <Section aria-labelledby="deliverables-heading">
        <div className="services-head">
          <h2 id="deliverables-heading">{page.deliverables.heading}</h2>
        </div>
        <CardGrid cols={4} as="ul" className="svc-deliverables">
          {page.deliverables.items.map((g) => (
            <li key={g.t}>
              <div className="card guarantee">
                <h3>{g.t}</h3>
                <p>{g.d}</p>
              </div>
            </li>
          ))}
        </CardGrid>
        {page.industryNote ? (
          <p className="svc-industry-note">
            <strong>Industry note.</strong> {page.industryNote}
          </p>
        ) : null}
      </Section>

      <Section tone="tint" id="one-partner" aria-labelledby="partner-heading">
        <div className="services-head">
          <h2 id="partner-heading">One partner for the whole funnel</h2>
          <p className="lead">
            Your website, search, AI answers, ads, content, CRM, automation and AI systems work best together. Start with the one that
            hurts most and add the rest as you need them.
          </p>
        </div>
        <nav aria-label="All services">
          <CardGrid cols={4} as="ul" className="svc-related">
            {SERVICE_PAGES.map((s) => {
              const isCurrent = s.slug === page.slug;
              return (
                <li key={s.slug}>
                  <article className={`card svc-related__card${isCurrent ? ' svc-related__card--current' : ''}`}>
                    <h3 className="svc-related__title">{s.navLabel}</h3>
                    <p>{s.summary}</p>
                    {isCurrent ? (
                      <span className="svc-related__here">You are here</span>
                    ) : (
                      <Link className="svc-related__link" href={`/services/${s.slug}/`}>
                        Learn more<span className="visually-hidden"> about {s.navLabel}</span>
                      </Link>
                    )}
                  </article>
                </li>
              );
            })}
          </CardGrid>
        </nav>
        <p className="svc-compare">
          <Link href="/services/">Compare all services</Link>
        </p>
      </Section>

      <Section aria-labelledby="how-heading">
        <div className="services-head">
          <h2 id="how-heading">How it works</h2>
        </div>
        <ol className="svc-steps" data-reveal-group="">
          {page.process.map((s) => (
            <li key={s.t}>
              <h3>{s.t}</h3>
              <p>{s.d}</p>
            </li>
          ))}
        </ol>
        <h3 className="svc-tools-heading">Channels and tools we work in</h3>
        <ul className="svc-tools" data-reveal-group="">
          {page.tools.map((t) => <li key={t}>{t}</li>)}
        </ul>
      </Section>

      {page.technical ? (
        <Section aria-labelledby="tech-heading">
          <div className="svc-tech">
            <p className="svc-tech__kicker">Under the hood</p>
            <h2 id="tech-heading" className="svc-tech__title">{page.technical.heading}</h2>
            <p className="svc-tech__intro">{page.technical.intro}</p>
            <dl className="svc-tech__list">
              {page.technical.items.map((item) => (
                <div key={item.label} className="svc-tech__item">
                  <dt>{item.label}</dt>
                  <dd>{item.detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Section>
      ) : null}

      {relatedBuilds.length > 0 ? (
        <Section aria-labelledby="builds-heading" className="svc-builds">
          <div className="services-head">
            <h2 id="builds-heading">Related past builds</h2>
            <p className="svc-builds__intro">
              Past builds that show this kind of work. Each is described from the code or the public site, with no invented numbers.
            </p>
          </div>
          <CardGrid cols={3} as="ul" className="svc-builds__grid">
            {relatedBuilds.map((b) => (
              <li key={b.slug}>
                <article className="card svc-builds__card">
                  <h3 className="svc-builds__title">
                    <Link href={`/case-studies/${b.slug}/`}>{b.title}</Link>
                  </h3>
                  <p>{b.summary}</p>
                </article>
              </li>
            ))}
          </CardGrid>
          <p className="svc-builds__all">
            <Link href="/case-studies/">See all past builds</Link>
          </p>
        </Section>
      ) : null}

      <Section tone="tint" id="plans" aria-labelledby="plans-heading" className="services-tiers">
        <div className="services-head">
          <h2 id="plans-heading">{hasPlans ? 'Plans that include this' : 'How pricing works'}</h2>
        </div>
        {hasPlans ? (
          <>
            <div className="svc-plan-group">
              <h3 className="svc-plan-group__h">Monthly plans</h3>
              <p className="svc-plan-group__p">Month to month. Quoted after a free call. Cancel with 30 days&rsquo; notice.</p>
              <div className="tiers">
                {plans.map((t) => <TierCard key={t.id} tier={t} />)}
              </div>
            </div>
            {starter ? (
              <div className="svc-plan-group svc-plan-group--second">
                <h3 className="svc-plan-group__h">Or start with a one-off project</h3>
                <p className="svc-plan-group__p">One-off project, quoted after a free call.</p>
                <div className="tiers">
                  <TierCard key={starter.id} tier={starter} />
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <div className="svc-quote" id="scoped-quote">
            <p className="svc-quote__text">
              Scoped and quoted after a free 20-minute call, because it depends on your site and market.
            </p>
            <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
          </div>
        )}
      </Section>

      <Section aria-labelledby="faq-heading">
        <FaqSplit
          titleId="faq-heading"
          title="Questions about this service"
          items={faqItems}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd).replace(/</g, '\\u003c') }}
        />
      </Section>

      <CTABand
        title="Ready when you are."
        primaryHref={SITE.bookHref}
        primaryLabel={SITE.bookLabel}
        secondaryHref={`mailto:${SITE.email}`}
        secondaryLabel="Email us instead"
      />
    </PageShell>
  );
}
