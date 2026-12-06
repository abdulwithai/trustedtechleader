'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Section } from '@/components/Container';
import HostedForm from './HostedForm';

/**
 * The static export has no page for /f/<slug>, so the web server answers it with the 404 page. This shows the
 * hosted form there instead of "page not found". Any other missing path shows the normal 404 content.
 */
export default function FormFallback({ children }: { children: ReactNode }) {
  const [isForm, setIsForm] = useState<boolean | undefined>(undefined);
  useEffect(() => setIsForm(/^\/f\/[^/]+\/?$/.test(window.location.pathname)), []);
  if (isForm) {
    return (
      <Section narrow>
        <HostedForm />
      </Section>
    );
  }
  return <>{children}</>;
}
