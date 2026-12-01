import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import BookingWidget from '@/components/booking/BookingWidget';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/booking.css';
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
    body: 'If one does, you get a short written proposal. If not, we’ll say so.',
  },
];

export default function ContactPage() {
  return (
    <PageShell>
      <Section className="contact-page">
        <div className="contact-split">
          <div className="contact-intro">
            <p className="eyebrow">Contact</p>
            <h1>Book a <span className="contact-nowrap">20-minute</span> call</h1>
            <p className="lead">
              Pick a time that suits you. We&rsquo;ll look at your current marketing and what to fix first. No pitch deck, no pressure.
            </p>

            <section className="contact-agenda" aria-labelledby="contact-agenda-title">
              <h2 className="contact-agenda__title" id="contact-agenda-title">What we&rsquo;ll cover on the call</h2>
              <ol className="contact-agenda__list">
                {agenda.map((step, i) => (
                  <li className="contact-agenda__item" key={i}>
                    <span className="contact-agenda__num" aria-hidden="true">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="contact-agenda__text">
                      <strong>{step.title}</strong> {step.body}
                    </span>
                  </li>
                ))}
              </ol>
            </section>

            <ul className="contact-links">
              <li>
                Prefer email? <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
              </li>
            </ul>
          </div>

          <div className="contact-booking booking-card">
            <div className="booking-card__main">
              <BookingWidget />
            </div>
          </div>
        </div>
      </Section>
    </PageShell>
  );
}
