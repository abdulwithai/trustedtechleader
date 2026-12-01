import Link from 'next/link';

type ChipItem = { label: string; href?: string };

type ChipListProps = {
  items: ChipItem[];
  className?: string;
  'aria-label'?: string;
};

/** Wrapping row of tags. Items with an href render as links, others as plain labels. */
export default function ChipList({ items, className = '', 'aria-label': ariaLabel }: ChipListProps) {
  return (
    <ul
      className={`lb-chips${className ? ` ${className}` : ''}`}
      role="list"
      aria-label={ariaLabel}
    >
      {items.map((item) => (
        <li key={`${item.label}-${item.href ?? ''}`}>
          {item.href ? (
            <Link className="lb-chip" href={item.href}>
              {item.label}
            </Link>
          ) : (
            <span className="lb-chip">{item.label}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
