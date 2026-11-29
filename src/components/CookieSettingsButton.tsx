'use client';

/* Footer control that reopens the consent banner so visitors can change or opt out of analytics. */
export default function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event('ttl:cookie-settings'))}>
      Your privacy choices
    </button>
  );
}
