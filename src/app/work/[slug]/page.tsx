import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import SampleBanner from '@/components/work/SampleBanner';
import MergeText from '@/components/work/MergeText';
import SplitLayout from '@/components/layout/SplitLayout';
import { SAMPLES, getSample } from '@/lib/work/data';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/work.css';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return SAMPLES.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const s = getSample(slug);
  if (!s) return {};
  const title = `Sample: ${s.title}`;
  const description = s.kind === 'content'
    ? 'A fictional fitness studio sample I made to show a 30-day content plan: four pillars, a weekly rhythm, short video scripts and approval. No client results.'
    : 'A fictional home cleaning sample I made to show lead follow-up: missed-call text-back, form replies, quote follow-ups and review requests. No client results.';
  return {
    title,
    description,
    alternates: { canonical: `/work/${s.slug}/` },
    openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: `/work/${s.slug}/`, images: [OG_IMAGE] },
  };
}

export default async function SamplePage({ params }: Props) {
  const { slug } = await params;
  const s = getSample(slug);
  if (!s) notFound();

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE.url}/` },
      { '@type': 'ListItem', position: 2, name: 'Samples', item: `${SITE.url}/work/` },
      { '@type': 'ListItem', position: 3, name: s.title, item: `${SITE.url}/work/${s.slug}/` },
    ],
  };

  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
      <SampleBanner />

      <Section className="case-hero">
        <p className="eyebrow"><Link href="/work/">Sample projects</Link></p>
        <h1>{s.title}</h1>
        <p className="lead">{s.summary}</p>
      </Section>

      <Section>
        <dl className="case-meta">
          <div><dt>Industry</dt><dd>{s.industry}</dd></div>
          <div><dt>Company</dt><dd>{s.business}</dd></div>
          <div><dt>Status</dt><dd>Demonstration</dd></div>
        </dl>
      </Section>

      {s.kind === 'automation' ? (
        <>
          <Section>
            <SplitLayout className="work-row" head={<h2>The situation (fictional)</h2>}>
              <ul>{s.situation.map((item) => <li key={item}>{item}</li>)}</ul>
            </SplitLayout>
            <SplitLayout className="work-row" head={<h2>What gets built (sample messages)</h2>}>
              <p className="small muted">Highlighted fields, like <span className="merge-field">First name</span>, fill in automatically for each customer.</p>
              {s.builds.map((b, i) => (
                <div key={b.title} className="sample-block">
                  <h3>{i + 1}. {b.title}</h3>
                  <p>{b.summary}</p>
                  {b.messages.map((m) => (
                    <blockquote key={m.text}>
                      <p className="small muted">{m.when}</p>
                      <p><MergeText text={m.text} /></p>
                    </blockquote>
                  ))}
                </div>
              ))}
            </SplitLayout>
            <SplitLayout className="work-row" head={<h2>Pipeline stages</h2>}>
              <ol>{s.pipeline.map((p) => <li key={p}>{p}</li>)}</ol>
            </SplitLayout>
            <SplitLayout className="work-row" head={<h2>What the owner sees</h2>}>
              <p>{s.ownerView}</p>
            </SplitLayout>
          </Section>
        </>
      ) : (
        <>
          <Section>
            <SplitLayout className="work-row" head={<h2>The situation (fictional)</h2>}>
              <ul>{s.situation.map((item) => <li key={item}>{item}</li>)}</ul>
            </SplitLayout>
            <SplitLayout className="work-row" head={<h2>Content pillars</h2>}>
              <ul>
                {s.pillars.map((p) => (
                  <li key={p.title}><strong>{p.title}.</strong> {p.text}</li>
                ))}
              </ul>
            </SplitLayout>
            <SplitLayout className="work-row" head={<h2>Weekly rhythm</h2>}>
              <ul>{s.weeklyRhythm.map((item) => <li key={item}>{item}</li>)}</ul>
            </SplitLayout>
            <SplitLayout className="work-row" head={<h2>Short video scripts (samples)</h2>}>
              {s.videoScripts.map((v, i) => (
                <div key={v.hook} className="sample-block">
                  <h3>Video {i + 1}</h3>
                  <blockquote>
                    <p><strong>Hook:</strong> {v.hook}</p>
                  </blockquote>
                  <p><strong>Shots:</strong> {v.shots}</p>
                  {v.onScreen ? <p><strong>On-screen text:</strong> {v.onScreen}</p> : null}
                  <p><strong>Caption:</strong> <MergeText text={v.caption} /></p>
                </div>
              ))}
            </SplitLayout>
            <SplitLayout className="work-row" head={<h2>Post ideas</h2>}>
              <ul>{s.postIdeas.map((item) => <li key={item}>{item}</li>)}</ul>
            </SplitLayout>
            <SplitLayout className="work-row" head={<h2>Approval</h2>}>
              <p>{s.approval}</p>
            </SplitLayout>
          </Section>
        </>
      )}

      <SampleBanner />
      <CTABand
        title="Want a plan like this for your business?"
        body="Tell me what you need and I will walk through what a first deliverable would look like for your company."
      />
    </PageShell>
  );
}
