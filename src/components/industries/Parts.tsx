import Link from 'next/link';
import CTABand from '@/components/CTABand';
import { SITE } from '@/lib/site';
import type { IndustryPage, ServiceSlug } from '@/lib/industries/types';
import { SERVICE_LABELS, industryHref, relatedIndustries, serviceHref } from './lib';

/** Breadcrumb trail: Home / Industries / page name. */
export function Crumbs({ name, tone = 'light' }: { name: string; tone?: 'light' | 'dark' }) {
  return (
    <nav aria-label="Breadcrumb" className={`ind-crumbs ind-crumbs--${tone}`}>
      <ol>
        <li><Link href="/">Home</Link></li>
        <li><Link href="/industries/">Industries</Link></li>
        <li aria-current="page">{name}</li>
      </ol>
    </nav>
  );
}

/**
 * Four pain points as cards. Layouts restyle the list through the className.
 * `reveal` marks the list as a scroll-reveal group so the cards stagger in (global ScrollReveal).
 */
export function PainList({ items, className = '', reveal = false }: { items: IndustryPage['painPoints']; className?: string; reveal?: boolean }) {
  return (
    <ul className={`ind-pain ${className}`.trim()} data-reveal-group={reveal ? '' : undefined}>
      {items.map((p) => (
        <li className="ind-pain__item" key={p.t}>
          <h3 className="ind-pain__t">{p.t}</h3>
          <p className="ind-pain__d">{p.d}</p>
        </li>
      ))}
    </ul>
  );
}

export function ServiceLink({ service }: { service: ServiceSlug }) {
  return (
    <p className="ind-svc">
      <span className="ind-svc__label">Service: </span>
      <Link className="ind-svc__link" href={serviceHref(service)}>{SERVICE_LABELS[service]}</Link>
    </p>
  );
}

/** Playbook: how each service applies to this industry, each card linking to its service page. */
export function PlaybookList({ items, className = '', reveal = false }: { items: IndustryPage['playbook']; className?: string; reveal?: boolean }) {
  return (
    <ul className={`ind-play ${className}`.trim()} data-reveal-group={reveal ? '' : undefined}>
      {items.map((p, i) => (
        <li className="ind-play__item" key={p.service}>
          <span className="ind-play__num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
          <h3 className="ind-play__t">{p.t}</h3>
          <p className="ind-play__d">{p.d}</p>
          <ServiceLink service={p.service} />
        </li>
      ))}
    </ul>
  );
}

/** "MedicalClinic" -> "Medical Clinic", "FAQPage" -> "FAQ Page": readable labels for schema.org type names. */
function schemaLabel(type: string): string {
  return type.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/ (And|Of|For|The)(?= |$)/g, (m) => m.toLowerCase());
}

/**
 * schema.org types as plain-language chips, e.g. "Roofing Contractor".
 * These are the markup types we set up on the client's own site. This page emits only
 * BreadcrumbList, Service and FAQPage JSON-LD.
 */
export function SchemaChips({ types, className = '' }: { types: string[]; className?: string }) {
  return (
    <ul className={`ind-schema ${className}`.trim()} aria-label="Markup we add to your site">
      {types.map((t) => (
        <li key={t}><span>{schemaLabel(t)}</span></li>
      ))}
    </ul>
  );
}

/** Example searches buyers type, as chips. */
export function SearchQueries({ queries, className = '' }: { queries: string[]; className?: string }) {
  return (
    <ul className={`ind-queries ${className}`.trim()} aria-label="Example searches buyers type">
      {queries.map((q) => (
        <li className="ind-queries__item" key={q}>{q}</li>
      ))}
    </ul>
  );
}

/** Pull quote (not a testimonial). */
export function PullQuote({ quote, className = '' }: { quote: string; className?: string }) {
  return (
    <figure className={`ind-quote ${className}`.trim()}>
      <blockquote className="ind-quote__text">
        <p>{quote}</p>
      </blockquote>
      <figcaption className="ind-quote__by">TrustedTechLeader</figcaption>
    </figure>
  );
}

/**
 * Journey stages as an open strip: stage name, then the stage title as h3 and its text.
 * Same content as JourneyStepper; layouts show one of the two per breakpoint (CSS display only).
 */
export function JourneyStrip({ stages, label, className = '' }: { stages: IndustryPage['journey']; label: string; className?: string }) {
  return (
    <ol className={`ind-strip ${className}`.trim()} aria-label={label}>
      {stages.map((s, i) => (
        <li className="ind-strip__item" key={`${i}-${s.stage}`}>
          <span className="ind-strip__num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
          <span className="ind-strip__stage">{s.stage}</span>
          <h3 className="ind-strip__t">{s.t}</h3>
          <p className="ind-strip__d">{s.d}</p>
        </li>
      ))}
    </ol>
  );
}

/** Related industries from the index (links exist even before each page's data lands). */
export function RelatedIndustries({ slugs, className = '', reveal = false }: { slugs: string[]; className?: string; reveal?: boolean }) {
  const items = relatedIndustries(slugs);
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="ind-related-h" className={`ind-related ${className}`.trim()}>
      <div className="container">
        <h2 id="ind-related-h" className="ind-related__h">Related industries</h2>
        <ul className="ind-related__list" data-reveal-group={reveal ? '' : undefined}>
          {items.map((i) => (
            <li key={i.slug}>
              <Link className={`ind-related__card ind-accent--${i.accent}`} href={industryHref(i.slug)}>
                <span className="ind-related__t">{i.navLabel}</span>
                <span className="ind-related__go" aria-hidden="true">&rarr;</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Closing call to action. Fixed headline; the email subject is the page serviceName, e.g. "Roofing marketing". */
export function IndustryCta({ serviceName }: { serviceName: string }) {
  return (
    <CTABand
      title="Let's talk about your marketing."
      body="Tell us about your business and where your marketing feels stuck. We will take it from there."
      secondaryHref={`mailto:${SITE.email}?subject=${encodeURIComponent(serviceName)}`}
      secondaryLabel="Email us instead"
      textHref="/services/"
      textLabel="See all services"
    />
  );
}
