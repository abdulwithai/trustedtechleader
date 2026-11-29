'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export type TabItem = { key: string; label: ReactNode; panel: ReactNode };

type Props = { items: TabItem[]; label: string; variant?: 'tabs' | 'stepper'; className?: string };

/** Accessible tabs: roving tabindex, arrow/Home/End keys, ARIA tablist/tab/tabpanel wiring. */
export default function Tabs({ items, label, variant = 'tabs', className = '' }: Props) {
  const uid = useId();
  const [active, setActive] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const count = items.length;

  if (count === 0) return null;

  const select = (index: number) => {
    setActive(index);
    buttons.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % count;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + count) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    if (next !== null) {
      event.preventDefault();
      select(next);
    }
  };

  return (
    <div className={`ind-tabs ind-tabs--${variant} ${className}`.trim()}>
      <div role="tablist" aria-label={label} className="ind-tabs__list">
        {items.map((item, i) => (
          <button
            key={item.key}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            id={`${uid}-tab-${i}`}
            type="button"
            role="tab"
            className="ind-tabs__tab"
            aria-selected={i === active}
            aria-controls={`${uid}-panel-${i}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {items.map((item, i) => (
        <div
          key={item.key}
          id={`${uid}-panel-${i}`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-${i}`}
          className="ind-tabs__panel"
          hidden={i !== active}
          tabIndex={0}
        >
          {item.panel}
        </div>
      ))}
    </div>
  );
}
