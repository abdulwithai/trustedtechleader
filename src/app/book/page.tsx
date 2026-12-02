import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import BookingWidget from '@/components/booking/BookingWidget';
import { OG_IMAGE, SITE } from '@/lib/site';
import { jsonLdHtml, pageSchema } from '@/lib/structured-data';
import '@/styles/booking.css';

const title = 'Book a call';
const description =
  'Book a free 20-minute call to look at your current marketing and what to fix first. Pick a time that suits you. No pitch deck.';

const bookJsonLd = pageSchema({ type: 'WebPage', path: '/book/', title, description });

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/book/' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/book', images: [OG_IMAGE] },
};

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="booking-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

export default function BookPage() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(bookJsonLd)} />
      <Section className="booking-page">
        <p className="eyebrow">Book a call</p>
        <h1>Book a free <span style={{ whiteSpace: "nowrap" }}>20-minute</span> call</h1>
        <p className="lead">
          Pick a time that suits you. We&rsquo;ll look at your marketing and what to fix first. No pitch, no pressure.
        </p>

        <div className="booking-card">
          <aside className="booking-host" aria-labelledby="booking-host-title">
            <h2 className="booking-host__title" id="booking-host-title">Free intro call</h2>
            <p className="booking-host__with">with the TrustedTechLeader team</p>

            <ul className="booking-host__meta">
              <li>
                <Icon>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </Icon>
                20 minutes
              </li>
              <li>
                <Icon>
                  <rect x="3" y="6" width="13" height="12" rx="2" />
                  <path d="M16 10l5-3v10l-5-3" />
                </Icon>
                Online video call
              </li>
              <li>
                <Icon>
                  <path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" />
                  <circle cx="7.5" cy="7.5" r="1.5" />
                </Icon>
                Free, no obligation
              </li>
            </ul>
          </aside>

          <div className="booking-card__main">
            <BookingWidget />
          </div>

          <aside className="booking-host__more" aria-label="About the call">
            <h3 className="booking-host__subhead">What we&rsquo;ll cover</h3>
            <ol className="booking-agenda">
              <li>Where your leads come from today</li>
              <li>The one or two fixes that matter most</li>
              <li>Whether a plan fits. If not, we&rsquo;ll say so</li>
            </ol>

            <ul className="booking-host__trust">
              <li>
                <Icon>
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </Icon>
                No payment or card needed
              </li>
              <li>
                <Icon>
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </Icon>
                Reschedule or cancel before the call
              </li>
            </ul>

            <p className="booking-host__email">
              Prefer email? <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
            </p>
          </aside>
        </div>
      </Section>
    </PageShell>
  );
}
