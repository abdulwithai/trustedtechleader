import type { ReactNode } from 'react';
import { SITE } from '@/lib/site';

/**
 * Standalone frame for the booking pages (no site header, nav or footer). Plain brand link top-left, then the page
 * content in <main>.
 */
export default function BookingShell({ children }: { children: ReactNode }) {
  return (
    <div className="book-standalone">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="book-topbar">
        <a className="book-brand" href={SITE.url}>
          {SITE.name}
        </a>
      </header>
      <main id="main" className="book-main">
        {children}
      </main>
    </div>
  );
}
