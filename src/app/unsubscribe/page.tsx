import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import UnsubscribeClient from '@/components/unsubscribe/UnsubscribeClient';
import { SITE } from '@/lib/site';

const title = 'Unsubscribe';
const description = 'Stop receiving campaign emails from TrustedTechLeader.';

// Personal, single-use style page: never indexed.
export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  alternates: { canonical: '/unsubscribe/' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/unsubscribe' },
};

export default function UnsubscribePage() {
  return (
    <PageShell>
      <Section>
        <h1>Unsubscribe</h1>
        <UnsubscribeClient />
      </Section>
    </PageShell>
  );
}
