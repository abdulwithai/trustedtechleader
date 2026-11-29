import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import Button from '@/components/Button';
import FAQ from '@/components/FAQ';
import CTABand from '@/components/CTABand';
import TierCard from '@/components/services/TierCard';
import ServiceHeroMedia from '@/components/service-detail/ServiceHeroMedia';
import { TIERS, STARTERS } from '@/components/services/data';
import { SERVICE_PAGES, getServicePage } from '@/lib/service-pages';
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
  const { metaTitle: title, metaDescription: description } = page;
  return {
    title,
    description,
    alternates: { canonical: `/services/${page.slug}/` },
    openGraph: {
      type: 'website',
      siteName: SITE.name,
      title: `${title} | ${SITE.name}`,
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
    provider: { '@type': 'Organization', name: SITE.name, url: SITE.url },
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
  const hasPricing = plans.length > 0 || Boolean(starter);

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
              This is one of {SERVICE_PAGES.length} services I run together, from the website and search to ads, content, AI and CRM.{' '}
              <a href="#one-partner">See how they fit</a>.
            </p>
            <div className="svc-actions">
              <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
              <Button href="#plans" variant="secondary">{hasPricing ? 'See plans and prices' : 'How pricing works'}</Button>
            </div>
            <p className="svc-hero-link">
              <Link href="/industries/">See industries I work with</Link>
            </p>
          </div>
          <ServiceHeroMedia video={video} image={image} label={page.navLabel} />
        </div>
      </Section>

      <Section tone="tint" aria-labelledby="problem-heading" className="svc-problem-section">
        <div className="services-head">
          <h2 id="problem-heading">{page.problem.heading}</h2>
        </div>
        <ul className="tier__list tier__list--check svc-problem">
          {page.problem.points.map((p) => <li key={p}>{p}</li>)}
        </ul>
      </Section>

      <Section aria-labelledby="deliverables-heading">
        <div className="services-head">
          <h2 id="deliverables-heading">{page.deliverables.heading}</h2>
        </div>
        <ul className="guarantees svc-deliverables">
          {page.deliverables.items.map((g) => (
            <li key={g.t}>
              <div className="card guarantee">
                <h3>{g.t}</h3>
                <p>{g.d}</p>
              </div>
            </li>
          ))}
        </ul>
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
          <ul className="svc-related">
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
          </ul>
        </nav>
        <p className="svc-compare">
          <Link href="/services/">Compare all services and prices</Link>
        </p>
      </Section>

      <Section aria-labelledby="how-heading">
        <div className="services-head">
          <h2 id="how-heading">How it works</h2>
        </div>
        <ol className="svc-steps">
          {page.process.map((s) => (
            <li key={s.t}>
              <h3>{s.t}</h3>
              <p>{s.d}</p>
            </li>
          ))}
        </ol>
        <h3 className="svc-tools-heading">Channels and tools I work in</h3>
        <ul className="svc-tools">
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

      <Section tone="tint" id="plans" aria-labelledby="plans-heading" className="services-tiers">
        <div className="services-head">
          <h2 id="plans-heading">{hasPricing ? 'Plans that include this' : 'Pricing'}</h2>
          {hasPricing ? (
            <p className="pricing-founding">Founding prices for my first 2 clients. After that, the regular price applies.</p>
          ) : null}
        </div>
        {hasPricing ? (
          <>
            <div className="svc-plan-group">
              <h3 className="svc-plan-group__h">Monthly plans</h3>
              <p className="svc-plan-group__p">Month to month. Billed monthly in advance. Cancel with 30 days&rsquo; notice.</p>
              <div className="tiers">
                {plans.map((t) => <TierCard key={t.id} tier={t} />)}
              </div>
            </div>
            {starter ? (
              <div className="svc-plan-group svc-plan-group--second">
                <h3 className="svc-plan-group__h">Or start with a one-off project</h3>
                <p className="svc-plan-group__p">One-off. 50% to start, 50% on delivery.</p>
                <div className="tiers">
                  <TierCard key={starter.id} tier={starter} />
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <div className="svc-quote">
            <p className="svc-quote__text">
              Scoped and priced after a 20-minute call, because it depends on your site and market. You get a fixed quote before any work
              starts.
            </p>
            <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
          </div>
        )}
      </Section>

      <Section aria-labelledby="faq-heading">
        <div className="services-head">
          <h2 id="faq-heading">Questions about this service</h2>
        </div>
        {page.sample ? (
          <p className="svc-sample">
            See a fictional sample: <Link href={page.sample.href}>{page.sample.label}</Link>
          </p>
        ) : null}
        <FAQ items={faqItems} />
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
        secondaryLabel="Email me instead"
      />
    </PageShell>
  );
}
