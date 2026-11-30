import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import BookingWidget from '@/components/booking/BookingWidget';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/booking.css';

const title = 'Book a call';
const description =
  'Book a free 20-minute call to look at your current marketing and what to fix first. Pick a time that suits you. No pitch deck.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/book' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/book', images: [OG_IMAGE] },
};

export default function BookPage() {
  return (
    <PageShell>
      <Section narrow>
        <p className="eyebrow">Book a call</p>
        <h1>Book a free <span style={{ whiteSpace: "nowrap" }}>20-minute</span> call</h1>
        <p className="lead">
          Pick a time that suits you. I&rsquo;ll look at your current marketing and what to fix first. No pitch deck, no pressure.
        </p>

        <h2 className="booking-agenda__title">What we&rsquo;ll cover on the call</h2>
        <ol className="booking-agenda">
          <li><strong>Where your leads come from today.</strong> Your social, ads, website forms and how you follow up.</li>
          <li><strong>The first thing to fix.</strong> One or two changes that would make the biggest difference.</li>
          <li><strong>Whether a plan fits.</strong> If one does, you get a short written proposal. If not, I&rsquo;ll say so.</li>
        </ol>

        <BookingWidget />

        <p className="booking-fallback">
          Prefer email? <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
        </p>
      </Section>
    </PageShell>
  );
}
