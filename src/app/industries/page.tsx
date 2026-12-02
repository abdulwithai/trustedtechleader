import type { Metadata } from 'next';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import GroupFilter from '@/components/industries/GroupFilter';
import { heroMedia } from '@/components/industries/lib';
import { GROUP_LABELS, INDUSTRY_INDEX, type IndustryGroup } from '@/lib/industries/types';
import { OG_IMAGE, SITE } from '@/lib/site';
import { jsonLdHtml, pageSchema } from '@/lib/structured-data';
import '@/styles/industries.css';

const title = 'Marketing by industry';
const description =
  'Done-for-you marketing for US roofers, dentists, law firms and manufacturers: content, ads on what performs, CRM, automation and accurate AI assistant answers.';

const industriesJsonLd = pageSchema({ type: 'CollectionPage', path: '/industries/', title, description });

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

const CARD_W = 640;
const CARD_H = 400;

/**
 * Card thumbnail for an industry: the same still its detail page hero uses (heroMedia), resized by
 * scripts/build-reel-media.mjs into public/media/industry-cards/<media-slug>.webp. Undefined when that file is missing.
 */
function cardImage(slug: string) {
  const media = heroMedia(slug);
  if (!media) return undefined;
  const path = media.type === 'video' ? media.poster : media.src;
  const mediaSlug = path.match(/^\/media\/industry\/([^/]+)\//)?.[1];
  if (!mediaSlug) return undefined;
  const src = `/media/industry-cards/${mediaSlug}.webp`;
  if (!existsSync(join(process.cwd(), 'public', src))) return undefined;
  return { src, width: CARD_W, height: CARD_H };
}

const GROUPS = (Object.keys(GROUP_LABELS) as IndustryGroup[])
  .map((id) => ({
    id,
    label: GROUP_LABELS[id],
    items: INDUSTRY_INDEX.filter((i) => i.group === id).map((i) => ({
      slug: i.slug,
      navLabel: i.navLabel,
      accent: i.accent,
      img: cardImage(i.slug),
    })),
  }))
  .filter((g) => g.items.length > 0);

export default function IndustriesIndexPage() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(industriesJsonLd)} />
      <Section className="ind-index__hero">
        <p className="ind-index__eyebrow">Industries</p>
        <h1>Marketing for the industry you run</h1>
        <p className="lead">
          We act as the marketing team for US businesses in these industries: content that earns attention, ads behind the pieces
          that perform, a CRM and automations so no lead slips through, and your facts structured so ChatGPT, Claude and Gemini
          can describe you accurately when buyers ask for a recommendation. Pick your industry to see how that works for you.
        </p>
      </Section>

      <Section className="ind-index__list">
        <GroupFilter groups={GROUPS} />
      </Section>

      <CTABand
        title="Not sure which industry fits?"
        body="Tell us what you sell and who buys it. We will tell you how we would market it."
      />
    </PageShell>
  );
}
