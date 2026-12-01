import type { ReactNode } from 'react';

type Step = { title: ReactNode; body?: ReactNode };

type StepRowProps = {
  steps: Step[];
  className?: string;
  /** Heading level for each step title. Defaults to h3. */
  headingLevel?: 'h3' | 'h4';
};

/** Numbered process steps (01, 02, ...). One row on desktop, a 2-column grid on tablet, 1 column on mobile. */
export default function StepRow({ steps, className = '', headingLevel = 'h3' }: StepRowProps) {
  const Heading = headingLevel;
  return (
    <ol
      className={`lb-steps${className ? ` ${className}` : ''}`}
      role="list"
      data-reveal-group=""
    >
      {steps.map((step, i) => (
        <li className="lb-step" key={i}>
          <span className="lb-step__num" aria-hidden="true">
            {String(i + 1).padStart(2, '0')}
          </span>
          <Heading className="lb-step__title">{step.title}</Heading>
          {step.body ? <p className="lb-step__body">{step.body}</p> : null}
        </li>
      ))}
    </ol>
  );
}
