import type { Metadata } from 'next';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import CardGrid from '@/components/layout/CardGrid';
import FaqSplit from '@/components/layout/FaqSplit';
import Link from 'next/link';
import { SERVICE_PAGES, type ServicePage } from '@/lib/service-pages';
import { getImage } from '@/lib/media';
import { OG_IMAGE, SITE } from '@/lib/site';
import { absoluteUrl, jsonLdHtml, pageSchema } from '@/lib/structured-data';
import '@/styles/services.css';

const title = 'Marketing Services for Small Business';
const description =
  'Websites, search, ads, content, CRM, automation and AI systems for US small businesses. Monthly plans or quoted projects after a free 20-minute call.';

/* Index groups. Every slug must exist in SERVICE_PAGES (single source of truth). */
const SERVICE_GROUPS: { id: string; title: string; slugs: string[] }[] = [
  { id: 'get-found', title: 'Get found', slugs: ['web-design-and-build', 'seo', 'geo', 'aeo', 'google-business-profile'] },
  { id: 'win-lead', title: 'Win the lead', slugs: ['paid-ads', 'social-media-content'] },
  { id: 'follow-up', title: 'Follow up and convert', slugs: ['crm-setup-and-management', 'automation', 'ai-systems'] },
];

/* Card image: 640x360 variant from scripts/build-reel-media.mjs, else the original hero from the media manifest. */
function cardImage(slug: string): { src: string; width: number; height: number } | undefined {
  const variant = `/media/service-cards/${slug}.webp`;
  if (existsSync(join(process.cwd(), 'public', variant))) return { src: variant, width: 640, height: 360 };
  const hero = getImage(`service/${slug}/hero`);
  return hero ? { src: hero.src, width: hero.width, height: hero.height } : undefined;
}

function serviceFor(slug: string): ServicePage {
  const page = SERVICE_PAGES.find((s) => s.slug === slug);
  if (!page) throw new Error(`Unknown service slug in services index: ${slug}`);
  return page;
}

/* Ten services in the order the index shows them. */
const serviceSlugs = SERVICE_GROUPS.flatMap((group) => group.slugs);
const servicesJsonLd = pageSchema({
  type: 'CollectionPage',
  path: '/services/',
  title,
  description,
  extra: {
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: serviceSlugs.length,
      itemListElement: serviceSlugs.map((slug, i) => {
        const s = serviceFor(slug);
        return { '@type': 'ListItem', position: i + 1, name: s.navLabel, url: absoluteUrl(`/services/${s.slug}/`) };
      }),
    },
  },
});

/* Visible FAQ and its FAQPage JSON-LD come from this one array, so the two always match. */
const faqs: { q: string; a: string }[] = [
  {
    q: 'How does pricing work?',
    a: 'Every plan is quoted in writing after a free 20-minute call. Monthly plans run month to month. Websites, SEO, GEO, AEO, Google Business Profile and AI systems are scoped and quoted per project.',
  },
  {
    q: 'How fast do we start?',
    a: 'For monthly plans and starter projects, the first deliverables arrive within 7 days of kickoff. Websites, SEO, GEO, AEO and AI systems are scoped separately, with their own timeline in the quote.',
  },
  {
    q: 'Who is it for?',
    a: 'Small businesses across the United States that want a done-for-you marketing partner. We work remotely.',
  },
  {
    q: 'What is not included?',
    a: 'On-location filming, TikTok ads, and PR or influencer campaigns are not part of the monthly plans. We tell you on the first call if one of these is what you need.',
  },
];

const faqJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faqs.map((f) => ({
    '@type': 'Question',
    name: f.q,
    acceptedAnswer: { '@type': 'Answer', text: f.a },
  })),
};

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/services/' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/services', images: [OG_IMAGE] },
};

export default function ServicesPage() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(servicesJsonLd)} />
      <Section className="services-hero services-hero--index">
        <p className="eyebrow">Services</p>
        <h1>Websites, search, ads, content, CRM and AI. One partner.</h1>
        <p className="lead">
          Monthly plans cover social content, paid ads, CRM and automation. Websites, SEO, GEO, AEO, Google Business Profile and AI
          systems are scoped and quoted per project, after a free 20-minute call.
        </p>
      </Section>

      <Section id="services" aria-labelledby="services-heading">
        <div className="services-head">
          <h2 id="services-heading">All services</h2>
          <p className="lead">
            Ten services, one partner. Each has its own page with what is included and how the work runs. You approve the plan and the
            work before it goes live.
          </p>
        </div>
        {SERVICE_GROUPS.map((group) => (
          <div className="svc-group" key={group.id}>
            <div className="svc-group__head">
              <h3 className="svc-group__title" id={`${group.id}-heading`}>{group.title}</h3>
            </div>
            <CardGrid cols={3} as="ul" aria-labelledby={`${group.id}-heading`}>
              {group.slugs.map((slug) => {
                const s = serviceFor(slug);
                const img = cardImage(s.slug);
                return (
                  <li className="svc-group__item" key={s.slug}>
                    <article className="card card--lift svc-card">
                      {img ? (
                        <div className="svc-card__media">
                          <img src={img.src} alt="" width={img.width} height={img.height} loading="lazy" decoding="async" />
                        </div>
                      ) : null}
                      <div className="svc-card__body">
                        <h4 className="svc-card__title">{s.navLabel}</h4>
                        <p className="svc-card__summary">{s.summary}</p>
                        <p className="svc-card__tag">{s.planIds.length > 0 ? 'In monthly plans' : 'Scoped and quoted'}</p>
                        <p className="svc-card__cta">
                          <Link className="svc-card__link" href={`/services/${s.slug}/`}>
                            See the service<span className="visually-hidden"> about {s.navLabel}</span>
                          </Link>
                        </p>
                      </div>
                    </article>
                  </li>
                );
              })}
            </CardGrid>
          </div>
        ))}
      </Section>

      <Section aria-labelledby="faq-heading">
        <FaqSplit titleId="faq-heading" title="Questions about our services" items={faqs} />
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(faqJsonLd)} />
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
