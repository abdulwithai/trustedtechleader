import type { Metadata } from 'next';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingShell from '@/components/booking/BookingShell';
import ManageBooking from '@/components/booking/ManageBooking';
import { SITE } from '@/lib/site';
import '@/styles/booking.css';
import '@/styles/book-standalone.css';

export const metadata: Metadata = {
  title: 'Manage your call',
  description: 'Reschedule or cancel your booked call.',
  robots: { index: false, follow: true },
  openGraph: { type: 'website', siteName: SITE.name, title: `Manage your call | ${SITE.name}`, url: '/book/manage' },
};

export default function ManageBookingPage() {
  return (
    <BookingShell>
      <div className="book-card book-card--narrow">
        <div className="book-card__body book-card__body--single">
          <h1 className="book-title">Manage your call</h1>
          <ManageBooking />
        </div>
        <BookingFooter />
      </div>
    </BookingShell>
  );
}
