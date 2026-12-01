'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CaseStudy } from '@/lib/case-studies';

type Props = {
  studies: CaseStudy[];
  categories: { id: string; label: string }[];
};

/** Full list is always rendered; filtering only hides cards, so the static HTML has every case study. */
export default function CaseStudyFilter({ studies, categories }: Props) {
  const [active, setActive] = useState('all');
  const count = active === 'all' ? studies.length : studies.filter((s) => s.category === active).length;

  return (
    <>
      <div className="csi-filter" role="group" aria-label="Filter past builds by category">
        {[{ id: 'all', label: 'All' }, ...categories].map((c) => (
          <button
            key={c.id}
            type="button"
            className="csi-chip"
            aria-pressed={active === c.id}
            onClick={() => setActive(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>
      <p className="csi-count" role="status" aria-live="polite">
        Showing {count} past {count === 1 ? 'build' : 'builds'}
      </p>
      <ul className="work-grid csi-grid" data-reveal-group="">
        {studies.map((s) => (
          <li key={s.slug} hidden={active !== 'all' && s.category !== active}>
            <article className="card card--lift work-card">
              <div className="work-card__body">
                <div className="work-card__tags">
                  <span className="pill">{s.categoryLabel}</span>
                </div>
                <p className="csi-sector">{s.sector}</p>
                <h3><Link href={`/case-studies/${s.slug}/`}>{s.title}</Link></h3>
                <p>{s.summary}</p>
                <ul className="csi-tech" aria-label="Key technologies">
                  {s.tech.map((t) => <li key={t}>{t}</li>)}
                </ul>
                <p className="csi-maturity">{s.maturity}</p>
                <span className="work-card__more" aria-hidden="true">Read about this build →</span>
              </div>
            </article>
          </li>
        ))}
      </ul>
    </>
  );
}
