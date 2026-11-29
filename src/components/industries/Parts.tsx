import Link from 'next/link';
import CTABand from '@/components/CTABand';
import FAQ from '@/components/FAQ';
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

/** Four pain points as cards. Layouts restyle the list through the className. */
export function PainList({ items, className = '' }: { items: IndustryPage['painPoints']; className?: string }) {
  return (
    <ul className={`ind-pain ${className}`.trim()}>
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
export function PlaybookList({ items, className = '' }: { items: IndustryPage['playbook']; className?: string }) {
  return (
    <ul className={`ind-play ${className}`.trim()}>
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

/** schema.org types as code chips, e.g. "@type": "RoofingContractor". */
export function SchemaChips({ types, className = '' }: { types: string[]; className?: string }) {
  return (
    <ul className={`ind-schema ${className}`.trim()} aria-label="schema.org types for this page">
      {types.map((t) => (
        <li key={t}><code>{`"@type": "${t}"`}</code></li>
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

/** Founder pull quote (not a testimonial). */
export function PullQuote({ quote, className = '' }: { quote: string; className?: string }) {
  return (
    <figure className={`ind-quote ${className}`.trim()}>
      <blockquote className="ind-quote__text">
        <p>{quote}</p>
      </blockquote>
      <figcaption className="ind-quote__by">Abdul Rahman, founder</figcaption>
    </figure>
  );
}

export function IndustryFaq({ items }: { items: IndustryPage['faqs'] }) {
  return <FAQ items={items} className="ind-faq" />;
}

/** Related industries from the index (links exist even before each page's data lands). */
export function RelatedIndustries({ slugs, className = '' }: { slugs: string[]; className?: string }) {
  const items = relatedIndustries(slugs);
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="ind-related-h" className={`ind-related ${className}`.trim()}>
      <div className="container">
        <h2 id="ind-related-h" className="ind-related__h">Related industries</h2>
        <ul className="ind-related__list">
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
      body="Tell me about your business and where your marketing feels stuck. I will take it from there."
      secondaryHref={`mailto:${SITE.email}?subject=${encodeURIComponent(serviceName)}`}
      secondaryLabel="Email me instead"
      textHref="/services/"
      textLabel="See all services"
    />
  );
}
