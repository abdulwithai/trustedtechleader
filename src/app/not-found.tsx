import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import Button from '@/components/Button';
import FormFallback from '@/components/forms/FormFallback';
import '@/styles/misc.css';

export const metadata = { title: 'Page not found', robots: { index: false, follow: true } };

const quickLinks = [
  { href: '/services', label: 'Services' },
  { href: '/contact', label: 'Contact us' },
];

export default function NotFound() {
  return (
    <PageShell>
      <FormFallback>
      <Section>
        <p className="eyebrow">Error 404</p>
        <h1>This page isn&rsquo;t here.</h1>
        <p className="lead">
          The link may be old, or the page may have moved. Here are a few places you can go instead.
        </p>

        <nav aria-label="Helpful links" className="nf-nav">
          <ul className="nf-links" data-reveal-group="">
            {quickLinks.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="card card--lift nf-link">
                  {l.label} <span aria-hidden="true">&rarr;</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="nf-actions">
          <Button href="/">Back to home</Button>
        </div>
      </Section>
      </FormFallback>
    </PageShell>
  );
}
