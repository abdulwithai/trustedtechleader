'use client';

import { useEffect, useState } from 'react';
import CrmForm from './CrmForm';

// Slugs are lowercase letters, digits and hyphens (see booking-server/src/features/forms/model.mjs).
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

/**
 * The hosted form page (/f/?id=<slug>). The static export has no query at build time, so the id is read in an
 * effect after the page loads.
 */
export default function HostedForm() {
  const [slug, setSlug] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    // Clean link /f/<slug> (served through the 404 fallback) or the older /f/?id=<slug>.
    const fromPath = window.location.pathname.match(/^\/f\/([^/]+)\/?$/)?.[1];
    const id = (fromPath ?? new URLSearchParams(window.location.search).get('id') ?? '').trim().toLowerCase();
    setSlug(SLUG_RE.test(id) ? id : null);
  }, []);

  if (slug === undefined) return <p role="status">Loading the form…</p>;
  if (slug === null) {
    return (
      <p role="alert">
        This form link is incomplete. Check the link you were sent, or contact us from the contact page.
      </p>
    );
  }
  return <CrmForm slug={slug} titleAs="h1" />;
}
