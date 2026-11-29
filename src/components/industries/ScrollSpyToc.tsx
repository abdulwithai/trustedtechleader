'use client';

import { useEffect, useState } from 'react';

type Item = { id: string; label: string };

/** Sticky table of contents that highlights the section in view (IntersectionObserver). Plain anchor links otherwise. */
export default function ScrollSpyToc({ items, label = 'On this page' }: { items: Item[]; label?: string }) {
  const [active, setActive] = useState(items[0]?.id ?? '');

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const els = items
      .map((i) => document.getElementById(i.id))
      .filter((el): el is HTMLElement => el !== null);
    if (els.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-30% 0px -60% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);

  return (
    <nav aria-label={label} className="ind-toc">
      <p className="ind-toc__title">{label}</p>
      <ul className="ind-toc__list">
        {items.map((i) => (
          <li key={i.id}>
            <a href={`#${i.id}`} className="ind-toc__link" aria-current={active === i.id ? 'true' : undefined}>
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
