import type { ReactNode } from 'react';

type CardGridProps = {
  /** Maximum columns at desktop widths. Always 1 column on mobile, 2 from 640px. */
  cols?: 2 | 3 | 4;
  /** Use 'ul' or 'ol' when each child is a list item; 'div' otherwise. */
  as?: 'ul' | 'ol' | 'div';
  className?: string;
  children: ReactNode;
  'aria-label'?: string;
  'aria-labelledby'?: string;
};

/**
 * Responsive card grid. Marked with data-reveal-group so its children stagger on scroll reveal.
 * For ul/ol the list semantics are kept explicitly (role="list") because list-style is removed.
 */
export default function CardGrid({
  cols = 3,
  as: Tag = 'div',
  className = '',
  children,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: CardGridProps) {
  const classes = `lb-grid lb-grid--${cols}${className ? ` ${className}` : ''}`;
  const isList = Tag === 'ul' || Tag === 'ol';

  return (
    <Tag
      className={classes}
      data-reveal-group=""
      role={isList ? 'list' : undefined}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
    >
      {children}
    </Tag>
  );
}
