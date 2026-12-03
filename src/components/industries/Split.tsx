import Button from '@/components/Button';
import FaqSplit from '@/components/layout/FaqSplit';
import { SITE } from '@/lib/site';
import type { IndustryPage } from '@/lib/industries/types';
import HeroMedia from './HeroMedia';
import JourneyStepper from './JourneyStepper';
import ScrollSpyToc from './ScrollSpyToc';
import ValueCalculator from './ValueCalculator';
import { accentClass, detailMedia, heroMedia } from './lib';
import {
  Crumbs,
  IndustryCta,
  PainList,
  PlaybookList,
  PullQuote,
  RelatedIndustries,
  SchemaChips,
  SearchQueries,
} from './Parts';
import Headline from './Headline';

/**
 * Split order: buyer context with detail photo, technical definition list, pain, playbook,
 * calculator, journey, searches and schema, FAQ, related. The sticky contents follows the same order.
 */
const TOC = [
  { id: 'split-who', label: 'Who is searching' },
  { id: 'split-technical', label: 'Technical setup' },
  { id: 'split-leaks', label: 'Where leads leak' },
  { id: 'split-playbook', label: 'How we apply it' },
  { id: 'split-value', label: 'What a lead is worth' },
  { id: 'split-journey', label: 'Buyer journey' },
  { id: 'split-searches', label: 'What buyers type' },
  { id: 'split-questions', label: 'Questions' },
];

/** Paper-tone split hero (copy left, photo right) with a sticky scrollspy contents column. */
export default function Split({ page }: { page: IndustryPage }) {
  const hero = heroMedia(page.slug);
  const detail = detailMedia(page.slug);

  return (
    <div className={`ind ind--split ${accentClass(page.accent)}`}>
      <section className="ind-split__hero" aria-labelledby="split-h1">
        <div className="ind-split__copy">
          <Crumbs name={page.navLabel} />
          <p className="ind-eyebrow">{page.eyebrow}</p>
          <h1 id="split-h1"><Headline text={page.h1} /></h1>
          <p className="ind-lede">{page.lead}</p>
          <div className="ind-actions">
            <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
            <Button href="#split-playbook" variant="secondary">See how we apply it</Button>
          </div>
        </div>
        <figure className="ind-split__photo">
          <HeroMedia media={hero} className="ind-split__frame" />
        </figure>
      </section>

      <div className="ind-split__wrap">
        <aside className="ind-split__aside">
          <ScrollSpyToc items={TOC} />
        </aside>

        <div className="ind-split__main">
          <section id="split-who" className="ind-split__sec" aria-labelledby="split-who-h">
            <h2 id="split-who-h">Who is searching</h2>
            <p>{page.buyerContext}</p>
            {detail ? (
              <figure className="ind-split__detail">
                <HeroMedia media={detail} priority={false} className="ind-split__detail-frame" />
              </figure>
            ) : null}
            <PullQuote quote={page.pullQuote} className="ind-split__quote" />
          </section>

          <section id="split-technical" className="ind-split__sec" aria-labelledby="split-tech-h">
            <h2 id="split-tech-h">{page.technical.heading}</h2>
            <p>{page.technical.intro}</p>
            <dl className="ind-split__dl">
              {page.technical.items.map((item) => (
                <div key={item.label} className="ind-split__dl-row">
                  <dt>{item.label}</dt>
                  <dd>{item.detail}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section id="split-leaks" className="ind-split__sec" aria-labelledby="split-leaks-h">
            <h2 id="split-leaks-h">Where leads leak</h2>
            <PainList items={page.painPoints} reveal />
          </section>

          <section id="split-playbook" className="ind-split__sec" aria-labelledby="split-playbook-h">
            <h2 id="split-playbook-h">How we apply it</h2>
            <PlaybookList items={page.playbook} reveal />
          </section>

          <section id="split-value" className="ind-split__sec" aria-labelledby="split-value-h">
            <h2 id="split-value-h">What a lead is worth</h2>
            <ValueCalculator {...page.calculator} />
          </section>

          <section id="split-journey" className="ind-split__sec" aria-labelledby="split-journey-h">
            <h2 id="split-journey-h">Buyer journey</h2>
            <JourneyStepper stages={page.journey} />
          </section>

          <section id="split-searches" className="ind-split__sec" aria-labelledby="split-searches-h">
            <h2 id="split-searches-h">What buyers type</h2>
            <SearchQueries queries={page.searchQueries} />
            <SchemaChips types={page.schemaTypes} />
          </section>

          <section id="split-questions" className="ind-split__sec" aria-labelledby="split-q-h">
            <FaqSplit title="Questions" titleId="split-q-h" items={page.faqs} className="ind-split__faq" />
          </section>
        </div>
      </div>

      <RelatedIndustries slugs={page.related} reveal />
      <IndustryCta serviceName={page.serviceName} />
    </div>
  );
}
