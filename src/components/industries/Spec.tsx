import Link from 'next/link';
import Button from '@/components/Button';
import { SITE } from '@/lib/site';
import { GROUP_LABELS, type IndustryPage } from '@/lib/industries/types';
import HeroMedia from './HeroMedia';
import MediaCredit from './MediaCredit';
import JourneyStepper from './JourneyStepper';
import ValueCalculator from './ValueCalculator';
import { SERVICE_LABELS, accentClass, heroMedia, serviceHref } from './lib';
import { Crumbs, IndustryCta, IndustryFaq, PainList, PullQuote, RelatedIndustries, SchemaChips, SearchQueries } from './Parts';

/**
 * Spec order: sheet metadata and schema chips, technical spec table, RFQ flow diagram, playbook matrix,
 * findings, calculator worksheet, FAQ, related.
 */
export default function Spec({ page }: { page: IndustryPage }) {
  const hero = heroMedia(page.slug);
  const sheet: [string, string][] = [
    ['Industry', page.name],
    ['Group', GROUP_LABELS[page.group]],
    ['Services in play', page.playbook.map((p) => SERVICE_LABELS[p.service]).join(', ')],
    ['Lead input', page.calculator.leadLabel],
    ['Value input', page.calculator.valueLabel],
  ];

  return (
    <div className={`ind ind--spec ${accentClass(page.accent)}`}>
      <section className="ind-spec__hero" aria-labelledby="spec-h1">
        <div className="ind-spec__copy">
          <Crumbs name={page.navLabel} />
          <p className="ind-spec__doc">DOC {page.slug.toUpperCase()} / REV A</p>
          <h1 id="spec-h1">{page.h1}</h1>
          <p className="ind-lede">{page.lead}</p>
          <div className="ind-actions">
            <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
            <Button href="#spec-flow" variant="secondary">View the inquiry flow</Button>
          </div>
        </div>
        <div className="ind-spec__sheet">
          <figure className="ind-spec__plate">
            <HeroMedia media={hero} className="ind-spec__plate-frame" />
            <MediaCredit media={hero} />
          </figure>
          <dl className="ind-spec__meta">
            {sheet.map(([k, v]) => (
              <div key={k} className="ind-spec__meta-row">
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <div className="ind-spec__sheet-foot">
            <p className="ind-spec__code">SCHEMA</p>
            <SchemaChips types={page.schemaTypes} className="ind-spec__schema" />
          </div>
          <div className="ind-spec__sheet-foot">
            <h2 id="spec-who">Who is searching</h2>
            <p>{page.buyerContext}</p>
            <SearchQueries queries={page.searchQueries} className="ind-spec__queries" />
          </div>
        </div>
      </section>

      <section className="ind-spec__sec" aria-labelledby="spec-tech">
        <div className="ind-spec__sec-head">
          <p className="ind-spec__code">SEC-01</p>
          <h2 id="spec-tech">{page.technical.heading}</h2>
        </div>
        <p className="ind-lede">{page.technical.intro}</p>
        <table className="ind-spec__grid">
          <thead>
            <tr>
              <th scope="col">Spec</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            {page.technical.items.map((item, i) => (
              <tr key={item.label}>
                <th scope="row">
                  <span className="ind-spec__tag">SPEC-{String(i + 1).padStart(2, '0')}</span>
                  {item.label}
                </th>
                <td>{item.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section id="spec-flow" className="ind-spec__sec" aria-labelledby="spec-flow-h">
        <div className="ind-spec__sec-head">
          <p className="ind-spec__code">SEC-02</p>
          <h2 id="spec-flow-h">Inquiry flow</h2>
        </div>
        <ol className="ind-spec__flow" aria-label="RFQ flow stages">
          {page.journey.map((s, i) => (
            <li key={s.stage} className="ind-spec__node">
              <span className="ind-spec__node-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              <span className="ind-spec__node-name">{s.stage}</span>
            </li>
          ))}
        </ol>
        <JourneyStepper stages={page.journey} label="Inquiry flow details" className="ind-spec__stepper" />
      </section>

      <section className="ind-spec__sec" aria-labelledby="spec-play">
        <div className="ind-spec__sec-head">
          <p className="ind-spec__code">SEC-03</p>
          <h2 id="spec-play">Scope of work</h2>
        </div>
        <table className="ind-spec__grid ind-spec__matrix">
          <thead>
            <tr>
              <th scope="col">Service</th>
              <th scope="col">What I do</th>
            </tr>
          </thead>
          <tbody>
            {page.playbook.map((p) => (
              <tr key={p.service}>
                <th scope="row">
                  <Link className="ind-spec__svc" href={serviceHref(p.service)}>{SERVICE_LABELS[p.service]}</Link>
                </th>
                <td>
                  <strong className="ind-spec__what">{p.t}</strong>
                  <span>{p.d}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="ind-spec__sec" aria-labelledby="spec-findings">
        <div className="ind-spec__sec-head">
          <p className="ind-spec__code">SEC-04</p>
          <h2 id="spec-findings">Findings</h2>
        </div>
        <PainList items={page.painPoints} className="ind-spec__findings" />
        <PullQuote quote={page.pullQuote} />
      </section>

      <section id="spec-value" className="ind-spec__sec ind-spec__worksheet" aria-labelledby="spec-value-h">
        <div className="ind-spec__sec-head">
          <p className="ind-spec__code">SEC-05</p>
          <h2 id="spec-value-h">Worksheet: what a lead is worth</h2>
        </div>
        <ValueCalculator {...page.calculator} />
      </section>

      <section className="ind-spec__sec" aria-labelledby="spec-faq">
        <div className="ind-spec__sec-head">
          <p className="ind-spec__code">SEC-06</p>
          <h2 id="spec-faq">Questions</h2>
        </div>
        <IndustryFaq items={page.faqs} />
      </section>

      <RelatedIndustries slugs={page.related} />
      <IndustryCta serviceName={page.serviceName} />
    </div>
  );
}
