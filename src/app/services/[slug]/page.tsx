import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import Button from '@/components/Button';
import FaqSplit from '@/components/layout/FaqSplit';
import CTABand from '@/components/CTABand';
import TierCard from '@/components/services/TierCard';
import ServiceHeroMedia from '@/components/service-detail/ServiceHeroMedia';
import { TIERS, STARTERS } from '@/components/services/data';
import { SERVICE_PAGES, getServicePage, type ServicePage } from '@/lib/service-pages';
import { CASE_STUDIES, type CaseStudy } from '@/lib/case-studies';
import { getImage, getVideo } from '@/lib/media';
import { OG_IMAGE, SITE } from '@/lib/site';
import { ORGANIZATION_REF } from '@/lib/structured-data';
import '@/styles/services.css';
import '@/styles/service-detail.css';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

/* Funnel stages for the "Where this fits" map. Services not listed here fall into the last stage. */
const FUNNEL_STAGES = [
  { key: 'found', label: 'Stage 1', title: 'Get found', slugs: ['web-design-and-build', 'seo', 'geo', 'aeo', 'google-business-profile'] },
  { key: 'attention', label: 'Stage 2', title: 'Win attention', slugs: ['paid-ads', 'social-media-content'] },
  { key: 'convert', label: 'Stage 3', title: 'Turn leads into customers', slugs: ['ai-systems', 'crm-setup-and-management', 'automation'] },
] as const;

function buildFunnel(): { key: string; label: string; title: string; pages: ServicePage[] }[] {
  const listed = new Set<string>(FUNNEL_STAGES.flatMap((st) => st.slugs));
  const orphans = SERVICE_PAGES.filter((s) => !listed.has(s.slug));
  return FUNNEL_STAGES.map((st, i, all) => ({
    key: st.key,
    label: st.label,
    title: st.title,
    pages: [
      ...SERVICE_PAGES.filter((s) => (st.slugs as readonly string[]).includes(s.slug)),
      ...(i === all.length - 1 ? orphans : []),
    ],
  }));
}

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
    provider: ORGANIZATION_REF,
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
  const funnel = buildFunnel();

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
            <div className="svc-hero-tools">
              <span className="svc-hero-tools__label">Works with</span>
              <ul className="svc-hero-tools__list">
                {page.tools.map((t) => <li key={t} className="svc-chip">{t}</li>)}
              </ul>
            </div>
          </div>
          <ServiceHeroMedia video={video} image={image} label={page.navLabel} />
        </div>
      </Section>

      <Section tone="tint" aria-labelledby="problem-heading deliverables-heading">
        <div className="svc-ba">
          <div className="svc-pain">
            <div className="svc-pain__head">
              <p className="svc-pain__kicker">Before</p>
              <h2 id="problem-heading">{page.problem.heading}</h2>
            </div>
            <ul className="svc-pain__list">
              {page.problem.points.map((p) => (
                <li key={p}>
                  <span className="svc-pain__mark" aria-hidden="true">✕</span>
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          </div>
          <span className="svc-ba__arrow" aria-hidden="true">→</span>
          <div className="svc-after">
            <p className="svc-kicker">After</p>
            <h2 id="deliverables-heading">{page.deliverables.heading}</h2>
            <ol className="svc-after__list">
              {page.deliverables.items.map((g, i) => (
                <li key={g.t} className="svc-after__item">
                  <span className="svc-after__num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                  <div className="svc-after__body">
                    <h3>{g.t}</h3>
                    <p>{g.d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
        {page.industryNote ? (
          <p className="svc-industry-note">
            <strong>Industry note.</strong> {page.industryNote}
          </p>
        ) : null}
      </Section>

      <Section aria-labelledby="how-heading">
        <div className="services-head">
          <h2 id="how-heading">How it works</h2>
        </div>
        <ol className="svc-timeline" data-reveal-group="">
          {page.process.map((s, i) => (
            <li key={s.t} className="svc-timeline__step">
              <span className="svc-timeline__dot" aria-hidden="true">{i + 1}</span>
              <div className="svc-timeline__body">
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </div>
            </li>
          ))}
        </ol>
        {relatedBuilds.length > 0 ? (
          <div className="svc-proof">
            <h3 id="builds-heading" className="svc-proof__heading">We have built this before</h3>
            <ul className="svc-proof__list">
              {relatedBuilds.map((b) => (
                <li key={b.slug}>
                  <Link className="svc-proof__item" href={`/case-studies/${b.slug}/`}>
                    <strong className="svc-proof__title">{b.title}</strong>
                    <span className="svc-proof__summary">{b.summary}</span>
                    <span className="svc-proof__arrow" aria-hidden="true">→</span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="svc-proof__all">
              <Link href="/case-studies/">See all past builds</Link>
            </p>
          </div>
        ) : null}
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

      <Section tone="tint" id="plans" aria-labelledby="plans-heading" className="services-tiers svc-plans">
        <div className="services-head">
          <h2 id="plans-heading">{hasPlans ? 'Plans that include this' : 'How pricing works'}</h2>
        </div>
        {hasPlans ? (
          <>
            <div className="svc-plan-group">
              <h3 className="svc-plan-group__h">Monthly plans</h3>
              <p className="svc-plan-group__p">Month to month. Cancel with 30 days&rsquo; notice.</p>
              <div className="tiers">
                {plans.map((t) => <TierCard key={t.id} tier={t} />)}
              </div>
            </div>
            {starter ? (
              <div className="svc-plan-group svc-plan-group--second">
                <h3 className="svc-plan-group__h">Or start with a one-off project</h3>
                <article id={starter.id} className="svc-starter" aria-labelledby={`${starter.id}-heading`}>
                  <div className="svc-starter__intro">
                    <h4 id={`${starter.id}-heading`} className="svc-starter__name">{starter.name}</h4>
                    <p className="svc-starter__summary">{starter.summary}</p>
                  </div>
                  <div className="svc-starter__includes">
                    <p className="tier__sub svc-starter__sub">{starter.includesHeading}</p>
                    <ul className="tier__list tier__list--check svc-starter__list">
                      {starter.includes.map((x) => <li key={x}>{x}</li>)}
                    </ul>
                  </div>
                  <div className="svc-starter__cta">
                    <Button href={starter.href} variant="secondary">{starter.cta}</Button>
                  </div>
                </article>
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

      <Section tone="tint" id="one-partner" aria-labelledby="partner-heading">
        <div className="services-head">
          <h2 id="partner-heading">Where this fits</h2>
          <p className="lead">Most clients start with one service and add the next when it pays off. Here is where this one sits.</p>
        </div>
        <nav aria-label="All services">
          <ol className="svc-funnel">
            {funnel.map((st) => (
              <li key={st.key} className={`svc-funnel__stage svc-funnel__stage--${st.key}`}>
                <p className="svc-funnel__label">{st.label}</p>
                <h3 className="svc-funnel__title">{st.title}</h3>
                <ul className="svc-funnel__list">
                  {st.pages.map((s) => {
                    const isCurrent = s.slug === page.slug;
                    return (
                      <li key={s.slug}>
                        {isCurrent ? (
                          <span className="svc-funnel__item svc-funnel__item--current" aria-current="page">
                            <span className="svc-funnel__name">{s.navLabel}</span>
                            <span className="svc-funnel__here">You are here</span>
                          </span>
                        ) : (
                          <Link className="svc-funnel__item" href={`/services/${s.slug}/`}>
                            <span className="svc-funnel__name">{s.navLabel}</span>
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </nav>
        <p className="svc-compare">
          <Link href="/services/">Compare all services</Link>
        </p>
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
