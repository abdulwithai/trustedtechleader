import type { ReactNode } from 'react';

type SectionHeadProps = {
  eyebrow?: string;
  title: ReactNode;
  titleId?: string;
  intro?: ReactNode;
  /** Optional content on the right of the heading at desktop widths (e.g. a link or count). */
  aside?: ReactNode;
  as?: 'h2' | 'h3';
  className?: string;
};

/** Section heading block: optional eyebrow, heading, optional intro, optional aside. */
export default function SectionHead({
  eyebrow,
  title,
  titleId,
  intro,
  aside,
  as: Heading = 'h2',
  className = '',
}: SectionHeadProps) {
  return (
    <div className={`lb-head${className ? ` ${className}` : ''}`}>
      <div className="lb-head__main">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <Heading id={titleId}>{title}</Heading>
        {intro ? <p className="lb-head__intro">{intro}</p> : null}
      </div>
      {aside ? <div className="lb-head__aside">{aside}</div> : null}
    </div>
  );
}
