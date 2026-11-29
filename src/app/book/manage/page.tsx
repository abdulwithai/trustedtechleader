import type { Metadata } from 'next';
import { Suspense } from 'react';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import ManageBooking from '@/components/booking/ManageBooking';
import { SITE } from '@/lib/site';
import '@/styles/booking.css';

export const metadata: Metadata = {
  title: 'Manage your call',
  description: 'Reschedule or cancel your booked call.',
  robots: { index: false, follow: true },
  openGraph: { type: 'website', siteName: SITE.name, title: `Manage your call | ${SITE.name}`, url: '/book/manage' },
};

export default function ManageBookingPage() {
  return (
    <PageShell>
      <Section narrow>
        <p className="eyebrow">Your booking</p>
        <h1>Manage your call</h1>
        <Suspense
          fallback={
            <p className="booking-status" role="status">
              Loading your booking&hellip;
            </p>
          }
        >
          <ManageBooking />
        </Suspense>
      </Section>
    </PageShell>
  );
}
