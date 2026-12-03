import Button from '@/components/Button';
import { Section } from '@/components/Container';
import FaqSplit from '@/components/layout/FaqSplit';
import { SITE } from '@/lib/site';
import type { IndustryPage } from '@/lib/industries/types';
import HeroMedia from './HeroMedia';
import JourneyStepper from './JourneyStepper';
import ValueCalculator from './ValueCalculator';
import { accentClass, detailMedia, heroMedia } from './lib';
import {
  Crumbs,
  IndustryCta,
  JourneyStrip,
  PainList,
  PlaybookList,
  PullQuote,
  RelatedIndustries,
  SchemaChips,
  SearchQueries,
} from './Parts';
import Headline from './Headline';

/**
 * Cinematic order: full-bleed hero, playbook rail, full-bleed pull quote, pain rail, journey,
 * technical grid, calculator, searches, FAQ, related.
 */
export default function Cinematic({ page }: { page: IndustryPage }) {
  const hero = heroMedia(page.slug);
  const detail = detailMedia(page.slug);
  const tech = page.technical;

  return (
    <div className={`ind ind--cinematic ${accentClass(page.accent)}`}>
      <section className="ind-cin__hero" aria-labelledby="cin-h1">
        <HeroMedia media={hero} className="ind-cin__media" />
        <div className="ind-cin__shade" aria-hidden="true" />
        <div className="ind-cin__inner">
          <Crumbs name={page.navLabel} tone="dark" />
          <p className="ind-eyebrow ind-eyebrow--dark">{page.eyebrow}</p>
          <h1 id="cin-h1" className="ind-cin__h1"><Headline text={page.h1} /></h1>
          <p className="ind-cin__lead">{page.lead}</p>
          <div className="ind-actions">
            <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
            <Button href="#cin-value" variant="secondary" className="ind-btn-dark">Try the lead calculator</Button>
          </div>
        </div>
      </section>

      <Section aria-labelledby="cin-play">
        <h2 id="cin-play">How we apply it</h2>
        <PlaybookList items={page.playbook} className="ind-cin__rail ind-cin__rail--play" reveal />
      </Section>

      <section className="ind-cin__quote-band" aria-label="Note from TrustedTechLeader">
        <div className="container">
          <PullQuote quote={page.pullQuote} />
        </div>
      </section>

      <Section aria-labelledby="cin-pain">
        <h2 id="cin-pain">Where the leads leak</h2>
        <PainList items={page.painPoints} className="ind-cin__rail" reveal />
      </Section>

      <section className="ind-cin__journey" aria-labelledby="cin-journey">
        <div className="container">
          <h2 id="cin-journey">The buyer path</h2>
          <div className="ind-jdesk">
            <JourneyStrip stages={page.journey} label="Buyer journey stages" className="ind-cin__strip" />
          </div>
          <div className="ind-jmobile">
            <JourneyStepper stages={page.journey} label="Buyer journey stages" />
          </div>
        </div>
      </section>

      <Section aria-labelledby="cin-tech">
        <h2 id="cin-tech">{tech.heading}</h2>
        <p className="ind-lede">{tech.intro}</p>
        <ul className="ind-cin__tech" data-reveal-group="">
          {tech.items.map((item) => (
            <li key={item.label}>
              <h3>{item.label}</h3>
              <p>{item.detail}</p>
            </li>
          ))}
        </ul>
      </Section>

      <section id="cin-value" className="ind-cin__value" aria-labelledby="cin-value-h">
        <div className="container">
          <h2 id="cin-value-h">What a lead is worth</h2>
          <p className="ind-cin__value-lede">Multiply the leads you get by how many become customers, then by what one customer is worth.</p>
          <ValueCalculator {...page.calculator} />
        </div>
      </section>

      <Section aria-labelledby="cin-who" className="ind-cin__who">
        <div className="ind-cin__who-grid">
          <div>
            <h2 id="cin-who">Who is searching</h2>
            <p className="ind-cin__buyer">{page.buyerContext}</p>
          </div>
          {detail ? (
            <figure className="ind-cin__photo">
              <HeroMedia media={detail} priority={false} className="ind-cin__photo-frame" />
            </figure>
          ) : null}
        </div>
        <SearchQueries queries={page.searchQueries} className="ind-cin__queries" />
        <SchemaChips types={page.schemaTypes} />
      </Section>

      <Section aria-labelledby="cin-faq">
        <FaqSplit title="Questions" titleId="cin-faq" items={page.faqs} />
      </Section>

      <RelatedIndustries slugs={page.related} reveal />
      <IndustryCta serviceName={page.serviceName} />
    </div>
  );
}
