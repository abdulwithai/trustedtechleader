import type { Metadata } from 'next';
import BookingShell from '@/components/booking/BookingShell';
import BookingWidget from '@/components/booking/BookingWidget';
import { OG_IMAGE, SITE } from '@/lib/site';
import { jsonLdHtml, pageSchema } from '@/lib/structured-data';
import '@/styles/booking.css';
import '@/styles/book-standalone.css';

const title = 'Book a call';
const description =
  'Book a free 20-minute call to look at your current marketing and what to fix first. Pick a time that suits you. No pitch deck.';

const bookJsonLd = pageSchema({ type: 'WebPage', path: '/book/', title, description });

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/book/' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/book/', images: [OG_IMAGE] },
};

export default function BookPage() {
  return (
    <BookingShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(bookJsonLd)} />
      <h1 className="visually-hidden">Book a free 20-minute call</h1>
      <BookingWidget />
    </BookingShell>
  );
}
