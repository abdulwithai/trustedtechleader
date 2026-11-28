import type { ReactNode } from 'react';
import Button from './Button';
import { Section } from './Container';
import { SITE } from '@/lib/site';

type CTABandProps = {
  title?: ReactNode;
  body?: ReactNode;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
};

/**
 * Full-width closing call-to-action (blue band, white type, ink button).
 * Defaults to the 20-min call.
 */
export default function CTABand({
  title = "Let's talk about your marketing.",
  body = 'Twenty minutes, no pressure. You will leave knowing what I would do and what it costs.',
  primaryHref = SITE.bookHref,
  primaryLabel = SITE.bookLabel,
  secondaryHref,
  secondaryLabel,
}: CTABandProps) {
  return (
    <Section className="cta-band">
      <div className={`cta-band__inner${body ? '' : ' cta-band__inner--no-body'}`}>
        <h2 className="cta-band__title">{title}</h2>
        {body ? <p className="cta-band__body">{body}</p> : null}
        <div className="cta-band__actions">
          <Button href={primaryHref} className="cta-band__btn">{primaryLabel}</Button>
          {secondaryHref && secondaryLabel ? <Button href={secondaryHref} variant="secondary" className="cta-band__btn cta-band__btn--outline">{secondaryLabel}</Button> : null}
        </div>
      </div>
    </Section>
  );
}
