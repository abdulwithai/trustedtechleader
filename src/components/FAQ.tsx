import type { CSSProperties, ReactNode } from 'react';

export type FAQItem = { q: string; a: ReactNode };

/** Question heading. Resets global h3 margin, size and weight so the look matches the former span. */
const questionStyle: CSSProperties = {
  margin: 0,
  font: 'inherit',
  letterSpacing: 'inherit',
  color: 'inherit',
  textWrap: 'wrap',
} as CSSProperties;

/** Accessible accordion built on native details/summary (keyboard + screen-reader friendly, works without JS). */
export default function FAQ({ items, className = '' }: { items: FAQItem[]; className?: string }) {
  return (
    <div className={`faq ${className}`.trim()}>
      {items.map((it) => (
        <details className="faq__item" key={it.q}>
          <summary className="faq__q">
            <h3 style={questionStyle}>{it.q}</h3>
            <svg className="faq__chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 7l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>
          <div className="faq__a">{typeof it.a === 'string' ? <p>{it.a}</p> : it.a}</div>
        </details>
      ))}
    </div>
  );
}
