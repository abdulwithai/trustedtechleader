import { SITE } from '@/lib/site';

/** Footer row inside the booking card: brand, privacy policy (main site) and contact email. */
export default function BookingFooter() {
  return (
    <div className="book-footer">
      <span>{SITE.name}</span>
      <span className="book-footer__sep" aria-hidden="true">
        &middot;
      </span>
      <a href="/privacy/">Privacy policy</a>
      <span className="book-footer__sep" aria-hidden="true">
        &middot;
      </span>
      <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
    </div>
  );
}
