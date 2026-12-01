import type { ReactNode } from 'react';

type SplitLayoutProps = {
  /** Left column content (usually a SectionHead or heading plus copy). */
  head: ReactNode;
  /** Right column content. */
  children: ReactNode;
  /** Keep the head column pinned while the body scrolls (desktop only). */
  sticky?: boolean;
  className?: string;
  /** 'narrow' gives the head ~38% of the row; 'even' splits 50/50 (desktop only). */
  ratio?: 'narrow' | 'even';
};

/** Two-column section: head on the left, body on the right. Stacks on mobile. */
export default function SplitLayout({
  head,
  children,
  sticky = false,
  className = '',
  ratio = 'narrow',
}: SplitLayoutProps) {
  const classes = [
    'lb-split',
    sticky ? 'lb-split--sticky' : '',
    ratio === 'even' ? 'lb-split--even' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <div className="lb-split__head">{head}</div>
      <div className="lb-split__body">{children}</div>
    </div>
  );
}
