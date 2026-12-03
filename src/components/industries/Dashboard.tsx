import Button from '@/components/Button';
import { SITE } from '@/lib/site';
import type { IndustryPage } from '@/lib/industries/types';
import HeroMedia from './HeroMedia';
import JourneyStepper from './JourneyStepper';
import ValueCalculator from './ValueCalculator';
import { accentClass, detailMedia, heroMedia } from './lib';
import FaqSplit from '@/components/layout/FaqSplit';
import { Crumbs, IndustryCta, JourneyStrip, PainList, PlaybookList, PullQuote, RelatedIndustries, SchemaChips, SearchQueries } from './Parts';
import Headline from './Headline';

/** Console look on dark ink: a status bar, labelled tiles, and the value calculator prominent near the top. */
export default function Dashboard({ page }: { page: IndustryPage }) {
  const hero = heroMedia(page.slug);
  const detail = detailMedia(page.slug);
  const kpis: [string, number][] = [
    ['Pain points', page.painPoints.length],
    ['Services in play', page.playbook.length],
    ['Markup types we add', page.schemaTypes.length],
    ['Example searches', page.searchQueries.length],
  ];

  return (
    <div className={`ind ind--dashboard ${accentClass(page.accent)}`}>
      <section className="ind-dash__hero" aria-labelledby="dash-h1">
        <div className="ind-dash__bar" aria-hidden="true">
          <span className="ind-dash__dot" />
          <span className="ind-dash__dot" />
          <span className="ind-dash__dot" />
          <span className="ind-dash__path">trustedtechleader / industries / {page.slug}</span>
        </div>
        <div className="ind-dash__hero-grid">
          <div className="ind-dash__copy">
            <Crumbs name={page.navLabel} tone="dark" />
            <p className="ind-eyebrow ind-eyebrow--dark">{page.eyebrow}</p>
            <h1 id="dash-h1"><Headline text={page.h1} /></h1>
            <p className="ind-dash__lead">{page.lead}</p>
            <div className="ind-actions">
              <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
            </div>
          </div>
          <div className="ind-dash__media">
            <figure className="ind-dash__figure">
              <HeroMedia media={hero} className="ind-dash__frame" />
            </figure>
          </div>
          <ul className="ind-dash__kpis" aria-label="Page summary" data-reveal-group="">
            {kpis.map(([label, value]) => (
              <li key={label} className="ind-dash__tile">
                <p className="ind-dash__label">{label}</p>
                <p className="ind-dash__big">{value}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="dash-value" className="ind-dash__calc" aria-labelledby="dash-value-h">
        <div className="container">
          <p className="ind-dash__label">Module 01</p>
          <h2 id="dash-value-h">Lead value calculator</h2>
          <p className="ind-dash__hint">Change the three inputs to see what a lead is worth to you.</p>
          <ValueCalculator {...page.calculator} />
        </div>
      </section>

      <section className="ind-dash__sec" aria-labelledby="dash-buyer">
        <div className="container ind-dash__two">
          <div className="ind-dash__tile ind-dash__tile--wide">
            <p className="ind-dash__label">Module 02 / buyer</p>
            <h2 id="dash-buyer">Who is searching</h2>
            <p>{page.buyerContext}</p>
          </div>
          {detail ? (
            <figure className="ind-dash__tile ind-dash__tile--photo">
              <HeroMedia media={detail} priority={false} className="ind-dash__frame" />
            </figure>
          ) : null}
        </div>
      </section>

      <section className="ind-dash__sec" aria-labelledby="dash-pain">
        <div className="container">
          <p className="ind-dash__label">Module 03 / signals</p>
          <h2 id="dash-pain">Where the leads leak</h2>
          <PainList items={page.painPoints} className="ind-dash__grid" reveal />
        </div>
      </section>

      <section className="ind-dash__sec" aria-labelledby="dash-play">
        <div className="container">
          <p className="ind-dash__label">Module 04 / playbook</p>
          <h2 id="dash-play">How we apply it</h2>
          <PlaybookList items={page.playbook} className="ind-dash__grid" reveal />
        </div>
      </section>

      <section className="ind-dash__sec" aria-labelledby="dash-journey">
        <div className="container">
          <p className="ind-dash__label">Module 05 / pipeline</p>
          <h2 id="dash-journey">The buyer journey</h2>
          <div className="ind-jdesk">
            <JourneyStrip stages={page.journey} label="Buyer journey stages" className="ind-dash__strip" />
          </div>
          <div className="ind-jmobile">
            <JourneyStepper stages={page.journey} label="Buyer journey stages" className="ind-dash__stepper" />
          </div>
        </div>
      </section>

      <section className="ind-dash__sec" aria-labelledby="dash-tech">
        <div className="container">
          <p className="ind-dash__label">Module 06 / config</p>
          <h2 id="dash-tech">{page.technical.heading}</h2>
          <p>{page.technical.intro}</p>
          <ul className="ind-dash__log" data-reveal-group="">
            {page.technical.items.map((item) => (
              <li key={item.label}>
                <span className="ind-dash__log-k">{item.label}</span>
                <span className="ind-dash__log-v">{item.detail}</span>
              </li>
            ))}
          </ul>
          <SchemaChips types={page.schemaTypes} />
          <p className="ind-dash__label">Search log</p>
          <SearchQueries queries={page.searchQueries} className="ind-dash__queries" />
        </div>
      </section>

      <PullQuote quote={page.pullQuote} className="ind-dash__quote" />

      <section className="ind-dash__sec" aria-labelledby="dash-faq">
        <div className="container">
          <FaqSplit eyebrow="Module 07 / help" title="Questions" titleId="dash-faq" items={page.faqs} className="ind-dash__faq" />
        </div>
      </section>

      <RelatedIndustries slugs={page.related} reveal />
      <IndustryCta serviceName={page.serviceName} />
    </div>
  );
}
