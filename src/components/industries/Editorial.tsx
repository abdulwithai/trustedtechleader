import Button from '@/components/Button';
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
  PlaybookList,
  PullQuote,
  RelatedIndustries,
  SchemaChips,
  SearchQueries,
} from './Parts';
import Headline from './Headline';

/**
 * Editorial order: big pull quote opens chapter 01, pain as numbered essay chapters, journey,
 * playbook, technical as an open grid, searches, calculator, FAQ.
 */
export default function Editorial({ page }: { page: IndustryPage }) {
  const hero = heroMedia(page.slug);
  const detail = detailMedia(page.slug);

  return (
    <div className={`ind ind--editorial ${accentClass(page.accent)}`}>
      <header className="ind-ed__hero">
        <Crumbs name={page.navLabel} tone="dark" />
        <p className="ind-eyebrow ind-eyebrow--dark">{page.eyebrow}</p>
        <h1 className="ind-ed__h1"><Headline text={page.h1} /></h1>
        <div className="ind-ed__deck">
          <p className="ind-ed__lead">{page.lead}</p>
          <div className="ind-actions">
            <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
          </div>
        </div>
        <figure className="ind-ed__plate">
          <HeroMedia media={hero} className="ind-ed__plate-frame" />
        </figure>
      </header>

      <div className="ind-ed__body">
        <section className="ind-ed__ch ind-ed__ch--open" aria-label="Opening note">
          <p className="ind-ed__num" aria-hidden="true">01</p>
          <div className="ind-ed__content">
            <PullQuote quote={page.pullQuote} className="ind-ed__quote" />
          </div>
        </section>

        <section className="ind-ed__ch" aria-labelledby="ed-ch2">
          <p className="ind-ed__num" aria-hidden="true">02</p>
          <div className="ind-ed__content">
            <h2 id="ed-ch2">Where it hurts</h2>
            <ol className="ind-ed__essay">
              {page.painPoints.map((p, i) => (
                <li key={p.t} className="ind-ed__essay-item">
                  <span className="ind-ed__essay-num" aria-hidden="true">{`2.${i + 1}`}</span>
                  <h3 className="ind-ed__essay-t">{p.t}</h3>
                  <p className="ind-ed__essay-d">{p.d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="ind-ed__ch" aria-labelledby="ed-ch3">
          <p className="ind-ed__num" aria-hidden="true">03</p>
          <div className="ind-ed__content">
            <h2 id="ed-ch3">The buyer journey</h2>
            <JourneyStepper stages={page.journey} label="Buyer journey stages" />
          </div>
        </section>

        <section className="ind-ed__ch" aria-labelledby="ed-ch4">
          <p className="ind-ed__num" aria-hidden="true">04</p>
          <div className="ind-ed__content">
            <h2 id="ed-ch4">How we apply it</h2>
            <PlaybookList items={page.playbook} reveal />
          </div>
        </section>

        <section className="ind-ed__ch" aria-labelledby="ed-ch5">
          <p className="ind-ed__num" aria-hidden="true">05</p>
          <div className="ind-ed__content">
            <h2 id="ed-ch5">{page.technical.heading}</h2>
            <p className="ind-ed__text">{page.technical.intro}</p>
            <ul className="ind-ed__tech" data-reveal-group="">
              {page.technical.items.map((item) => (
                <li className="ind-ed__tech-item" key={item.label}>
                  <h3 className="ind-ed__tech-t">{item.label}</h3>
                  <p className="ind-ed__tech-d">{item.detail}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="ind-ed__ch" aria-labelledby="ed-ch6">
          <p className="ind-ed__num" aria-hidden="true">06</p>
          <div className="ind-ed__content">
            <h2 id="ed-ch6">Who is searching</h2>
            <p className="ind-ed__text">{page.buyerContext}</p>
            <SearchQueries queries={page.searchQueries} />
            <SchemaChips types={page.schemaTypes} />
            {detail ? (
              <figure className="ind-ed__inset">
                <HeroMedia media={detail} priority={false} className="ind-ed__inset-frame" />
              </figure>
            ) : null}
          </div>
        </section>

        <section className="ind-ed__ch" aria-labelledby="ed-ch7">
          <p className="ind-ed__num" aria-hidden="true">07</p>
          <div className="ind-ed__content">
            <h2 id="ed-ch7">What a lead is worth</h2>
            <ValueCalculator {...page.calculator} />
          </div>
        </section>

        <section className="ind-ed__ch" aria-labelledby="ed-ch8">
          <p className="ind-ed__num" aria-hidden="true">08</p>
          <div className="ind-ed__content">
            <FaqSplit title="Questions" titleId="ed-ch8" items={page.faqs} className="ind-ed__faq" />
          </div>
        </section>
      </div>

      <RelatedIndustries slugs={page.related} reveal />
      <IndustryCta serviceName={page.serviceName} />
    </div>
  );
}
