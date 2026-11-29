import Link from 'next/link';
import { Logo } from './SiteHeader';
import CookieSettingsButton from './CookieSettingsButton';
import { SITE } from '@/lib/site';
import { SERVICE_PAGES } from '@/lib/service-pages';
import { INDUSTRY_INDEX } from '@/lib/industries/types';

const SERVICES = SERVICE_PAGES.map((s) => ({ href: `/services/${s.slug}/`, label: s.footerLabel }));

/** Popular industries shown in the footer. Kept in INDUSTRY_INDEX order. */
const POPULAR_INDUSTRY_SLUGS = new Set([
  'roofing',
  'hvac',
  'plumbing',
  'dental',
  'personal-injury-law',
  'law-firms',
  'manufacturing',
  'logistics',
]);
const INDUSTRIES = INDUSTRY_INDEX.filter((i) => POPULAR_INDUSTRY_SLUGS.has(i.slug)).map((i) => ({
  href: `/industries/${i.slug}/`,
  label: i.navLabel,
}));

const COMPANY = [
  { href: '/about/', label: 'About' },
  { href: '/case-studies/', label: 'Past builds' },
  { href: '/work/', label: 'Samples' },
  { href: '/#book', label: 'Free consultation' },
  { href: '/#faq', label: 'FAQ' },
  { href: '/contact/', label: 'Contact' },
];

const ArrowIcon = () => (
  <svg className="ftr__arr" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export default function SiteFooter() {
  const social: { href: string; label: string }[] = [];
  if (SITE.instagram) social.push({ href: SITE.instagram, label: 'Instagram' });
  if (SITE.linkedin) social.push({ href: SITE.linkedin, label: 'LinkedIn' });
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="container ftr">
        <div className="ftr__grid">
          <div className="ftr__brand">
            <Logo />
            <p className="ftr__tag">Marketing done for US small businesses, by the founder.</p>
            <p className="ftr__founder">Founder: Abdul Rahman</p>
          </div>

          <nav className="ftr__col" aria-label="Footer services">
            <h2 className="ftr__heading"><Link className="ftr__heading-link" href="/services/">Services</Link></h2>
            <ul className="ftr__list">
              {SERVICES.map((s) => (
                <li key={s.href}>
                  <Link className="ftr__link" href={s.href}>{s.label}<ArrowIcon /></Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="ftr__col" aria-label="Footer industries">
            <h2 className="ftr__heading">Industries</h2>
            <ul className="ftr__list">
              <li>
                <Link className="ftr__link" href="/industries/">All industries<ArrowIcon /></Link>
              </li>
              {INDUSTRIES.map((s) => (
                <li key={s.href}>
                  <Link className="ftr__link" href={s.href}>{s.label}<ArrowIcon /></Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="ftr__col" aria-label="Footer company">
            <h2 className="ftr__heading">Company</h2>
            <ul className="ftr__list">
              {COMPANY.map((c) => (
                <li key={c.href}>
                  <Link className="ftr__link" href={c.href}>{c.label}<ArrowIcon /></Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="ftr__col">
            <h2 className="ftr__heading">Contact</h2>
            <ul className="ftr__list">
              <li><a className="ftr__email" href={`mailto:${SITE.email}`}>{SITE.email.split('@')[0]}@<wbr />{SITE.email.split('@')[1]}</a></li>
              {SITE.phone ? <li><a className="ftr__link ftr__link--plain" href={`tel:${SITE.phone}`}>{SITE.phoneDisplay}</a></li> : null}
              {social.map((s) => (
                <li key={s.label}>
                  <a className="ftr__link ftr__link--plain" href={s.href} target="_blank" rel="noopener noreferrer">{s.label}<span className="visually-hidden"> (opens in a new tab)</span></a>
                </li>
              ))}
              <li className="ftr__note">Calls: US Eastern mornings and early afternoons</li>
              <li className="ftr__note">Remote &middot; Serving US small businesses</li>
            </ul>
          </div>
        </div>

        <div className="ftr__ghost-wrap">
          <div className="ftr__ghost" aria-hidden="true">Trusted<span>Tech</span>Leader</div>
        </div>

        <div className="ftr__bar">
          <p className="ftr__copy">&copy; {year} {SITE.name}</p>
          <div className="ftr__bar-links">
            <Link className="ftr__link ftr__link--bar" href="/privacy">Privacy</Link>
            <Link className="ftr__link ftr__link--bar" href="/terms">Terms</Link>
            <CookieSettingsButton className="ftr__link ftr__link--bar" />
            <a className="ftr__link ftr__link--bar" href="#">
              Back to top
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
