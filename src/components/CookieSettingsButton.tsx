'use client';

/* Footer control that reopens the consent banner so visitors can change or withdraw consent. */
export default function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event('ttl:cookie-settings'))}>
      Cookie settings
    </button>
  );
}
