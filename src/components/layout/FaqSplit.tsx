import type { ReactNode } from 'react';
import FAQ, { type FAQItem } from '@/components/FAQ';
import SplitLayout from './SplitLayout';

type FaqSplitProps = {
  eyebrow?: string;
  title: ReactNode;
  titleId: string;
  intro?: ReactNode;
  items: FAQItem[];
  /** Optional content under the intro in the head column (e.g. a contact link). */
  footer?: ReactNode;
  className?: string;
};

/** FAQ section: heading and intro on the left (sticky on desktop), accordion on the right. */
export default function FaqSplit({
  eyebrow,
  title,
  titleId,
  intro,
  items,
  footer,
  className = '',
}: FaqSplitProps) {
  return (
    <SplitLayout
      sticky
      className={`lb-faq${className ? ` ${className}` : ''}`}
      head={
        <>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h2 id={titleId}>{title}</h2>
          {intro ? <p className="lb-head__intro">{intro}</p> : null}
          {footer}
        </>
      }
    >
      <FAQ items={items} />
    </SplitLayout>
  );
}
