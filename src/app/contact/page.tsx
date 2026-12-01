import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import StepRow from '@/components/layout/StepRow';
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

const agenda = [
  {
    title: 'Where your leads come from today.',
    body: 'Your social, ads, website forms and how you follow up.',
  },
  {
    title: 'The first thing to fix.',
    body: 'One or two changes that would make the biggest difference.',
  },
  {
    title: 'Whether a plan fits.',
    body: 'If one does, you get a short written proposal. If not, I’ll say so.',
  },
];

export default function ContactPage() {
  return (
    <PageShell>
      <Section narrow>
        <p className="eyebrow">Contact</p>
        <h1>Book a <span className="contact-nowrap">20-minute</span> call</h1>
        <p className="lead">
          Pick a time that suits you. I&rsquo;ll look at your current marketing and what to fix first. No pitch deck, no pressure.
        </p>
        <div className="contact-actions">
          <a className="btn btn--primary" href={SITE.bookHref}>
            Pick a time
          </a>
        </div>
        <ul className="contact-links">
          <li>
            Prefer email? <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
          </li>
        </ul>
      </Section>

      <Section aria-labelledby="contact-agenda-title">
        <h2 id="contact-agenda-title">What we&rsquo;ll cover on the call</h2>
        <StepRow steps={agenda} className="contact-agenda" />
      </Section>
    </PageShell>
  );
}
