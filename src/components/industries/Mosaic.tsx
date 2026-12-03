import type { ReactNode } from 'react';
import Button from '@/components/Button';
import { SITE } from '@/lib/site';
import type { IndustryPage } from '@/lib/industries/types';
import HeroMedia from './HeroMedia';
import JourneyStepper from './JourneyStepper';
import ValueCalculator from './ValueCalculator';
import { accentClass, detailMedia, heroMedia } from './lib';
import FaqSplit from '@/components/layout/FaqSplit';
import {
  Crumbs,
  IndustryCta,
  JourneyStrip,
  PullQuote,
  RelatedIndustries,
  SchemaChips,
  SearchQueries,
  ServiceLink,
} from './Parts';
import Headline from './Headline';

/**
 * Mosaic order: bento hero, one combined bento grid (pain, playbook, quote, searches and photo tiles
 * interleaved), technical accordion, calculator, journey, FAQ, related.
 */
export default function Mosaic({ page }: { page: IndustryPage }) {
  const hero = heroMedia(page.slug);
  const detail = detailMedia(page.slug);

  // Pain and playbook tiles alternate; the quote, searches and photo tiles are placed at fixed slots.
  const base: ReactNode[] = [];
  const count = Math.max(page.painPoints.length, page.playbook.length);
  for (let i = 0; i < count; i++) {
    const pain = page.painPoints[i];
    const play = page.playbook[i];
    if (pain) {
      base.push(
        <li key={`pain-${pain.t}`} className="ind-mos__bento-item ind-mos__bento-item--pain">
          <p className="ind-mos__label">Leak {String(i + 1).padStart(2, '0')}</p>
          <h3>{pain.t}</h3>
          <p>{pain.d}</p>
        </li>,
      );
    }
    if (play) {
      base.push(
        <li key={`play-${play.service}`} className="ind-mos__bento-item ind-mos__bento-item--play">
          <p className="ind-mos__label">Fix {String(i + 1).padStart(2, '0')}</p>
          <h3>{play.t}</h3>
          <p>{play.d}</p>
          <ServiceLink service={play.service} />
        </li>,
      );
    }
  }

  const quoteTile = (
    <li key="quote" className="ind-mos__bento-item ind-mos__bento-item--quote">
      <PullQuote quote={page.pullQuote} className="ind-mos__quote" />
    </li>
  );
  const searchTile = (
    <li key="search" className="ind-mos__bento-item ind-mos__bento-item--search">
      <p className="ind-mos__label">Who is searching</p>
      <p>{page.buyerContext}</p>
      <SearchQueries queries={page.searchQueries} />
    </li>
  );
  const photoTile = detail ? (
    <li key="photo" className="ind-mos__bento-item ind-mos__bento-item--photo">
      <figure className="ind-mos__photo">
        <HeroMedia media={detail} priority={false} className="ind-mos__frame" />
      </figure>
    </li>
  ) : null;

  const bento: ReactNode[] = [...base];
  const inserts: [number, ReactNode][] = [[1, quoteTile], [4, searchTile]];
  if (photoTile) inserts.push([7, photoTile]);
  inserts
    .slice()
    .reverse()
    .forEach(([pos, node]) => bento.splice(Math.min(pos, bento.length), 0, node));

  return (
    <div className={`ind ind--mosaic ${accentClass(page.accent)}`}>
      <section className="ind-mos__hero" aria-labelledby="mos-h1">
        <div className="ind-mos__tile ind-mos__tile--copy">
          <Crumbs name={page.navLabel} />
          <p className="ind-eyebrow">{page.eyebrow}</p>
          <h1 id="mos-h1"><Headline text={page.h1} /></h1>
          <p className="ind-lede">{page.lead}</p>
          <div className="ind-actions">
            <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
          </div>
        </div>
        <figure className="ind-mos__tile ind-mos__tile--hero">
          <HeroMedia media={hero} className="ind-mos__frame" />
        </figure>
        <div className="ind-mos__tile ind-mos__tile--schema">
          <p className="ind-mos__label">Markup we add to your site</p>
          <SchemaChips types={page.schemaTypes} />
        </div>
        <div className="ind-mos__tile ind-mos__tile--queries">
          <p className="ind-mos__label">Searched for</p>
          <SearchQueries queries={page.searchQueries} />
        </div>
      </section>

      <section className="ind-mos__sec" aria-labelledby="mos-bento">
        <div className="container">
          <h2 id="mos-bento">Leaks, fixes and proof</h2>
          <ul className="ind-mos__bento" aria-label="Leaks, fixes, quote, searches and photo" data-reveal-group="">
            {bento}
          </ul>
        </div>
      </section>

      <section className="ind-mos__sec" aria-labelledby="mos-tech">
        <div className="container">
          <h2 id="mos-tech">{page.technical.heading}</h2>
          <p>{page.technical.intro}</p>
          <ul className="ind-mos__tech" data-reveal-group="">
            {page.technical.items.map((item) => (
              <li key={item.label} className="ind-mos__item">
                <h3>{item.label}</h3>
                <p>{item.detail}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="ind-mos__sec" aria-labelledby="mos-value">
        <div className="container">
          <h2 id="mos-value">What a lead is worth</h2>
          <div className="ind-mos__tile ind-mos__tile--calc">
            <ValueCalculator {...page.calculator} />
          </div>
        </div>
      </section>

      <section className="ind-mos__sec" aria-labelledby="mos-journey">
        <div className="container">
          <h2 id="mos-journey">The buyer journey</h2>
          <div className="ind-mos__tile ind-mos__tile--stepper">
            <div className="ind-jdesk">
              <JourneyStrip stages={page.journey} label="Buyer journey stages" className="ind-mos__strip" />
            </div>
            <div className="ind-jmobile">
              <JourneyStepper stages={page.journey} label="Buyer journey stages" />
            </div>
          </div>
        </div>
      </section>

      <section className="ind-mos__sec" aria-labelledby="mos-faq">
        <div className="container">
          <FaqSplit title="Questions" titleId="mos-faq" items={page.faqs} />
        </div>
      </section>

      <RelatedIndustries slugs={page.related} reveal />
      <IndustryCta serviceName={page.serviceName} />
    </div>
  );
}
