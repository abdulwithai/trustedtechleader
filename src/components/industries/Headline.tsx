import { Fragment } from 'react';

/** A word with a hyphen between two letters or digits (e.g. no-cooling, follow-up, 20-min) must not break across lines. */
const HYPHENATED_WORD = /[\p{L}\p{N}]-[\p{L}\p{N}]/u;

/** Renders the H1 text, keeping hyphenated words together with the ind-nb class. */
export default function Headline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\s+)/).map((part, i) => (
        <Fragment key={i}>
          {HYPHENATED_WORD.test(part) ? <span className="ind-nb">{part}</span> : part}
        </Fragment>
      ))}
    </>
  );
}
