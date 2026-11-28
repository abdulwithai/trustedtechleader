import { Fragment } from 'react';

/** Labels for the merge fields used in sample message templates, written as [field] in the data. */
const FIELDS: Record<string, string> = {
  name: 'First name',
  service: 'Service type',
  link: 'Booking link',
  'review link': 'Review link',
  number: 'Phone number',
};

/** Renders template text with [field] tokens shown as labelled merge-field chips, the way a CRM shows them. */
export default function MergeText({ text }: { text: string }) {
  const parts = text.split(/\[([a-z ]+)\]/);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="merge-field">{FIELDS[part] ?? part}</span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
