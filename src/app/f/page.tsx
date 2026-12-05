import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import HostedForm from '@/components/forms/HostedForm';
import { SITE } from '@/lib/site';

// Hosted forms are linked from emails and ads, not searched for. They are kept out of search results.
export const metadata: Metadata = {
  title: 'Form',
  robots: { index: false, follow: false },
};

export default function HostedFormPage() {
  return (
    <PageShell>
      <Section narrow>
        <HostedForm />
        <p>
          Questions? Email <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.
        </p>
      </Section>
    </PageShell>
  );
}
