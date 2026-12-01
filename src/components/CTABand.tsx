import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import Button from './Button';
import { Section } from './Container';
import { SITE } from '@/lib/site';

type CTABandProps = {
  id?: string;
  title?: ReactNode;
  body?: ReactNode;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  /** Optional text link after the buttons, e.g. "See the services". */
  textHref?: string;
  textLabel?: string;
};

const CALL_POINTS = [
  'We look at your social, ads, website and follow-up.',
  'You leave with a clear first step.',
  'You get a quote. No pressure to sign up.',
];

/**
 * Full-width closing call-to-action (blue band). Copy sits on the left,
 * a white "On the call" card with the buttons sits on the right on desktop.
 * Defaults to the 20-min call.
 */
export default function CTABand({
  id,
  title = "Let's talk about your marketing.",
  body = 'Tell us about your business and where your marketing feels stuck. We will take it from there.',
  primaryHref = SITE.bookHref,
  primaryLabel = SITE.bookLabel,
  secondaryHref,
  secondaryLabel,
  textHref,
  textLabel,
}: CTABandProps) {
  const titleId = useId();
  return (
    <Section id={id} className="cta-band" aria-labelledby={titleId}>
      <div className={`cta-band__inner${body ? '' : ' cta-band__inner--no-body'}`}>
        <div className="cta-band__copy">
          <p className="cta-band__eyebrow">Free 20-minute call</p>
          <h2 id={titleId} className="cta-band__title">{title}</h2>
          {body ? <p className="cta-band__body">{body}</p> : null}
        </div>
        <div className="cta-band__card">
          <h3 className="cta-band__card-title">On the call</h3>
          <ul className="cta-band__checks">
            {CALL_POINTS.map((point) => (
              <li key={point} className="cta-band__check">
                <svg className="cta-band__check-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <div className="cta-band__actions">
            <Button href={primaryHref} className="cta-band__btn">{primaryLabel}</Button>
            {secondaryHref && secondaryLabel ? <Button href={secondaryHref} variant="secondary" className="cta-band__btn cta-band__btn--outline">{secondaryLabel}</Button> : null}
            {textHref && textLabel ? <Link href={textHref} className="cta-band__text-link">{textLabel}</Link> : null}
          </div>
        </div>
      </div>
    </Section>
  );
}
