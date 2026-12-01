'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Accent } from '@/lib/industries/types';

type Item = { slug: string; navLabel: string; accent: Accent; img?: { src: string; width: number; height: number } };
type Group = { id: string; label: string; items: Item[] };

/** Chip bar that filters the industry index by group. Hidden groups stay in the DOM for no-JS fallback. */
export default function GroupFilter({ groups }: { groups: Group[] }) {
  const [active, setActive] = useState<string>('all');
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const shown = active === 'all' ? total : (groups.find((g) => g.id === active)?.items.length ?? 0);

  return (
    <>
      <div className="ind-filter" role="group" aria-label="Filter industries by group">
        <button
          type="button"
          className="ind-filter__chip"
          aria-pressed={active === 'all'}
          onClick={() => setActive('all')}
        >
          All ({total})
        </button>
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            className="ind-filter__chip"
            aria-pressed={active === g.id}
            onClick={() => setActive(g.id)}
          >
            {g.label} ({g.items.length})
          </button>
        ))}
      </div>
      <p className="ind-filter__count" aria-live="polite">
        Showing {shown} {shown === 1 ? 'industry' : 'industries'}.
      </p>

      {groups.map((g) => (
        <section
          key={g.id}
          className="ind-grp"
          aria-labelledby={`grp-${g.id}`}
          hidden={active !== 'all' && active !== g.id}
        >
          <h2 id={`grp-${g.id}`} className="ind-grp__h">{g.label}</h2>
          <ul className="ind-grid" data-reveal-group="">
            {g.items.map((i) => (
              <li key={i.slug}>
                <Link
                  className={`ind-card ind-accent--${i.accent}${i.img ? ' ind-card--media' : ''}`}
                  href={`/industries/${i.slug}/`}
                >
                  {i.img ? (
                    <span className="ind-card__media">
                      <img
                        className="ind-card__img"
                        src={i.img.src}
                        width={i.img.width}
                        height={i.img.height}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    </span>
                  ) : null}
                  <span className="ind-card__bar" aria-hidden="true" />
                  <span className="ind-card__t">{i.navLabel}</span>
                  <span className="ind-card__go">View the page <span aria-hidden="true">&rarr;</span></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
