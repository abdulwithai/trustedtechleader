'use client';

import type { IndustryPage } from '@/lib/industries/types';
import Tabs from './Tabs';

type Props = { stages: IndustryPage['journey']; label?: string; className?: string };

/** Customer journey as an interactive stepper (ARIA tabs). Stage titles are h3, so the parent section needs an h2. */
export default function JourneyStepper({ stages, label = 'Buyer journey stages', className = '' }: Props) {
  const items = stages.map((s, i) => ({
    key: `${i}-${s.stage}`,
    label: (
      <span className="ind-stepper__tab">
        <span className="ind-stepper__num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
        <span className="ind-stepper__name">{s.stage}</span>
      </span>
    ),
    panel: (
      <div className="ind-stepper__panel">
        <h3 className="ind-stepper__t">{s.t}</h3>
        <p>{s.d}</p>
      </div>
    ),
  }));

  return <Tabs items={items} label={label} variant="stepper" className={`ind-stepper ${className}`.trim()} />;
}
