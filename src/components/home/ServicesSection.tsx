import '@/styles/home-a.css';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SERVICE_PAGES, type ServicePage } from '@/lib/service-pages';

const ICON_PROPS = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
  focusable: false as const,
};

const ARROW_PATH = 'M5 12h14M13 6l6 6-6 6';

// Grouped the way the homepage presents them. Services are looked up by slug from SERVICE_PAGES,
// so summaries and names stay in one place. Every service in SERVICE_PAGES must appear in exactly one group.
const GROUPS: { title: string; icon: ReactNode; slugs: string[] }[] = [
  {
    title: 'Content & Ads',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
        <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
        <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
        <path d="M15.5 14.5v5l4-2.5z" />
      </svg>
    ),
    slugs: ['social-media-content', 'paid-ads'],
  },
  {
    title: 'Search & Web',
    icon: (
      <svg {...ICON_PROPS}>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9s1.3-6.4 3.8-9z" />
      </svg>
    ),
    slugs: ['web-design-and-build', 'seo', 'geo', 'aeo', 'google-business-profile'],
  },
  {
    title: 'CRM, Automation & AI',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="2.5" y="3" width="7" height="5" rx="1.2" />
        <rect x="14.5" y="9.5" width="7" height="5" rx="1.2" />
        <rect x="2.5" y="16" width="7" height="5" rx="1.2" />
        <path d="M9.5 5.5h3a2 2 0 0 1 2 2v2M14.5 12h-2.5a2 2 0 0 0-2 2v4.5" />
      </svg>
    ),
    slugs: ['crm-setup-and-management', 'automation', 'ai-systems'],
  },
];

function bySlug(slug: string): ServicePage {
  const page = SERVICE_PAGES.find((p) => p.slug === slug);
  if (!page) throw new Error(`ServicesSection: unknown service slug "${slug}"`);
  return page;
}

const GROUPED = GROUPS.map((g) => ({ ...g, services: g.slugs.map(bySlug) }));

export default function ServicesSection() {
  const total = SERVICE_PAGES.length;
  const groupedCount = GROUPED.reduce((n, g) => n + g.services.length, 0);
  if (groupedCount !== total) {
    throw new Error(`ServicesSection: ${groupedCount} grouped services but ${total} in SERVICE_PAGES`);
  }

  return (
    <section id="services" aria-labelledby="services-h" className="ha-root ha-services">
      <div className="ha-services-inner">
        <header className="ha-services-head">
          <h2 id="services-h" className="ha-services-h2">
            Everything you need to grow, from one partner
          </h2>
          <div className="ha-services-aside">
            <p className="ha-services-lead">Content, ads, search, your website, CRM and automation, in one place.</p>
            <span className="ha-services-pill">{total} services</span>
          </div>
        </header>

        <div className="ha-svc-groups">
          {GROUPED.map((g) => (
            <article key={g.title} className="ha-svc-row">
              <div className="ha-svc-head">
                <div className="ha-svc-headline">
                  <span className="ha-svc-ico">{g.icon}</span>
                  <h3 className="ha-svc-title">{g.title}</h3>
                </div>
                <Link className="ha-svc-more" href="/services">
                  Learn more
                  <span className="visually-hidden"> about {g.title}</span>
                  <svg className="ha-arr" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                    <path d={ARROW_PATH} />
                  </svg>
                </Link>
              </div>

              <ul className="ha-svc-list" data-reveal-group="">
                {g.services.map((s) => (
                  <li key={s.slug} className="ha-svc-item">
                    <Link className="ha-svc-chip" href={`/services/${s.slug}`}>
                      {s.footerLabel}
                    </Link>
                    <p className="ha-svc-sum">{s.summary}</p>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <p className="ha-services-note">
          Ad spend and software fees (ad platforms, CRM, automation tools) are paid directly by you, never part of our fee.
        </p>
      </div>
    </section>
  );
}
