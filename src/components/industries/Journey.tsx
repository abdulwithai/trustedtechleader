import Button from '@/components/Button';
import { SITE } from '@/lib/site';
import type { IndustryPage } from '@/lib/industries/types';
import HeroMedia from './HeroMedia';
import JourneyStepper from './JourneyStepper';
import ValueCalculator from './ValueCalculator';
import { accentClass, detailMedia, heroMedia } from './lib';
import FaqSplit from '@/components/layout/FaqSplit';
import { Crumbs, IndustryCta, PainList, PlaybookList, PullQuote, RelatedIndustries, SchemaChips, SearchQueries } from './Parts';
import Headline from './Headline';

/** Photo collage hero, then the interactive journey stepper as the centrepiece. */
export default function Journey({ page }: { page: IndustryPage }) {
  const hero = heroMedia(page.slug);
  const detail = detailMedia(page.slug);

  return (
    <div className={`ind ind--journey ${accentClass(page.accent)}`}>
      <section className="ind-jrn__hero" aria-labelledby="jrn-h1">
        <div className="ind-jrn__copy">
          <Crumbs name={page.navLabel} />
          <p className="ind-eyebrow">{page.eyebrow}</p>
          <h1 id="jrn-h1"><Headline text={page.h1} /></h1>
          <p className="ind-lede">{page.lead}</p>
          <div className="ind-actions">
            <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
            <Button href="#jrn-path" variant="secondary">Walk the buyer path</Button>
          </div>
        </div>
        <div className="ind-jrn__collage">
          <figure className="ind-jrn__tile ind-jrn__tile--a">
            <HeroMedia media={hero} className="ind-jrn__frame" />
          </figure>
          <figure className="ind-jrn__tile ind-jrn__tile--b">
            <HeroMedia media={detail} priority={false} className="ind-jrn__frame" />
          </figure>
          <div className="ind-jrn__tile ind-jrn__tile--c">
            <p className="ind-jrn__count">{page.journey.length}</p>
            <p>stages from first search to a signed job</p>
          </div>
        </div>
      </section>

      <section id="jrn-path" className="ind-jrn__centre" aria-labelledby="jrn-path-h">
        <div className="container">
          <div className="ind-jrn__panel">
            <p className="ind-eyebrow">Customer journey</p>
            <h2 id="jrn-path-h">The buyer path, step by step</h2>
            <p className="ind-jrn__hint">Select each stage to see what we do there.</p>
            <JourneyStepper stages={page.journey} label="Buyer journey stages" className="ind-jrn__stepper" />
          </div>
        </div>
      </section>

      <section className="ind-jrn__sec" aria-labelledby="jrn-who">
        <div className="container ind-jrn__two">
          <div>
            <h2 id="jrn-who">Who is searching</h2>
            <p>{page.buyerContext}</p>
          </div>
          <SearchQueries queries={page.searchQueries} />
        </div>
      </section>

      <section className="ind-jrn__sec" aria-labelledby="jrn-pain">
        <div className="container">
          <h2 id="jrn-pain">Where the leads leak</h2>
          <PainList items={page.painPoints} reveal />
        </div>
      </section>

      <section className="ind-jrn__sec" aria-labelledby="jrn-play">
        <div className="container">
          <h2 id="jrn-play">How we apply it</h2>
          <PlaybookList items={page.playbook} className="ind-jrn__play" reveal />
        </div>
      </section>

      <PullQuote quote={page.pullQuote} className="ind-jrn__quote" />

      <section className="ind-jrn__sec" aria-labelledby="jrn-tech">
        <div className="container">
          <h2 id="jrn-tech">{page.technical.heading}</h2>
          <p className="ind-lede">{page.technical.intro}</p>
          <ul className="ind-jrn__checks" data-reveal-group="">
            {page.technical.items.map((item) => (
              <li key={item.label}>
                <h3>{item.label}</h3>
                <p>{item.detail}</p>
              </li>
            ))}
          </ul>
          <SchemaChips types={page.schemaTypes} />
        </div>
      </section>

      <section id="jrn-value" className="ind-jrn__sec" aria-labelledby="jrn-value-h">
        <div className="container">
          <h2 id="jrn-value-h">What a lead is worth</h2>
          <ValueCalculator {...page.calculator} />
        </div>
      </section>

      <section className="ind-jrn__sec" aria-labelledby="jrn-faq">
        <div className="container">
          <FaqSplit title="Questions" titleId="jrn-faq" items={page.faqs} />
        </div>
      </section>

      <RelatedIndustries slugs={page.related} reveal />
      <IndustryCta serviceName={page.serviceName} />
    </div>
  );
}
