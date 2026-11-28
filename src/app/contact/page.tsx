import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/contact.css';

const title = 'Contact';
const description =
  'Book a 20-minute call to look at your current marketing and what to fix first. Content, ads, CRM and automation for US small businesses. No pitch deck.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/contact' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/contact', images: [OG_IMAGE] },
};

export default function ContactPage() {
  return (
    <PageShell>
      <Section narrow>
        <p className="eyebrow">Contact</p>
        <h1>Book a 20-minute call</h1>
        <p className="lead">
          Pick a time that suits you. I&rsquo;ll look at your current marketing and what to fix first. No pitch deck, no pressure.
        </p>
        <div className="contact-actions">
          <a className="btn btn--primary" href={SITE.bookHref} target="_blank" rel="noopener noreferrer">
            Book on Calendly
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        </div>
        <ul className="contact-links">
          <li>
            Prefer email? <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
          </li>
        </ul>

        <h2 className="contact-agenda__title">What we&rsquo;ll cover on the call</h2>
        <ol className="contact-agenda">
          <li><strong>Where your leads come from today.</strong> Your social, ads, website forms and how you follow up.</li>
          <li><strong>The first thing to fix.</strong> One or two changes that would make the biggest difference.</li>
          <li><strong>Whether a plan fits.</strong> If one does, you get a short written proposal. If not, I&rsquo;ll say so.</li>
        </ol>
      </Section>
    </PageShell>
  );
}
