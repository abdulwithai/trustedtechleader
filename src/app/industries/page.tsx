import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import GroupFilter from '@/components/industries/GroupFilter';
import { GROUP_LABELS, INDUSTRY_INDEX, type IndustryGroup } from '@/lib/industries/types';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/industries.css';

const title = 'Marketing by industry';
const description =
  'Done-for-you marketing for US roofers, dentists, law firms and manufacturers: content, ads on what performs, CRM, automation and accurate AI assistant answers.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/industries/' },
  openGraph: {
    type: 'website',
    siteName: SITE.name,
    title: `${title} | ${SITE.name}`,
    description,
    url: '/industries/',
    images: [OG_IMAGE],
  },
};

const GROUPS = (Object.keys(GROUP_LABELS) as IndustryGroup[])
  .map((id) => ({
    id,
    label: GROUP_LABELS[id],
    items: INDUSTRY_INDEX.filter((i) => i.group === id).map((i) => ({
      slug: i.slug,
      navLabel: i.navLabel,
      accent: i.accent,
    })),
  }))
  .filter((g) => g.items.length > 0);

export default function IndustriesIndexPage() {
  return (
    <PageShell>
      <Section className="ind-index__hero">
        <p className="ind-index__eyebrow">Industries</p>
        <h1>Marketing for the industry you run</h1>
        <p className="lead">
          I act as the marketing team for US businesses in these industries: content that earns attention, ads behind the pieces
          that perform, a CRM and automations so no lead slips through, and your facts structured so ChatGPT, Claude and Gemini
          can describe you accurately when buyers ask for a recommendation. Pick your industry to see how that works for you.
        </p>
      </Section>

      <Section className="ind-index__list">
        <GroupFilter groups={GROUPS} />
      </Section>

      <CTABand
        title="Not sure which industry fits?"
        body="Tell me what you sell and who buys it. I will tell you how I would market it, in twenty minutes."
      />
    </PageShell>
  );
}
