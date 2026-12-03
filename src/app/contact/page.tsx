import type { Metadata } from 'next';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import ContactForm from '@/components/contact/ContactForm';
import { OG_IMAGE, SITE } from '@/lib/site';
import { jsonLdHtml, pageSchema } from '@/lib/structured-data';
import '@/styles/contact.css';

const title = 'Contact Us About Your Marketing';
const description =
  'Tell us about your business and where your marketing feels stuck. Content, ads, CRM and automation for US small businesses. We reply by email.';

const contactJsonLd = pageSchema({ type: 'ContactPage', path: '/contact/', title, description });

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/contact/' },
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
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(contactJsonLd)} />
      <Section className="contact-page">
        <div className="contact-split">
          <div className="contact-intro">
            <p className="eyebrow">Contact</p>
            <h1>Contact us</h1>
            <p className="lead">
              Tell us about your business and where your marketing feels stuck. We will reply by email.
            </p>

            <section className="contact-agenda" aria-labelledby="contact-agenda-title">
              <h2 className="contact-agenda__title" id="contact-agenda-title">What to expect</h2>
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
              <p className="contact-agenda__cta">
                <Link className="btn btn--secondary" href={SITE.bookHref}>
                  Or book a free 20-minute call
                </Link>
              </p>
            </section>

            <ul className="contact-links">
              <li>
                Prefer email? <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
              </li>
            </ul>
          </div>

          <div className="contact-panel card">
            <h2 className="contact-panel__title">Send us a message</h2>
            <ContactForm />
          </div>
        </div>
      </Section>
    </PageShell>
  );
}
