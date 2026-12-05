'use client';

import { useEffect, useRef, useState } from 'react';
import { SITE } from '@/lib/site';

// Same API base as the other site forms (see components/contact/ContactForm.tsx).
const API_BASE = process.env.NEXT_PUBLIC_BOOKING_API ?? '/api/booking';
const REQUEST_TIMEOUT_MS = 15_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/;

type Status = 'reading' | 'working' | 'done' | 'invalid' | 'error';

const COPY: Record<Status, string> = {
  reading: 'Checking your link…',
  working: 'Removing you from our campaign emails…',
  done: 'You have been unsubscribed from our campaign emails. You will not receive further campaign emails from us.',
  invalid: 'This unsubscribe link is not valid. Reply to any campaign email and we will remove you.',
  error: `We could not process your request right now. Please email ${SITE.email} and we will remove you.`,
};

/**
 * Reads the token from the URL (window.location.search, after mount, so the page can be statically exported),
 * posts it once, and shows the result. The address is never shown or sent back from the server.
 */
export default function UnsubscribeClient() {
  const [status, setStatus] = useState<Status>('reading');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.search).get('t') ?? '';
    if (!TOKEN_RE.test(token)) {
      setStatus('invalid');
      return;
    }
    setStatus('working');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    fetch(`${API_BASE}/campaigns/unsubscribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ t: token }),
      signal: controller.signal,
    })
      .then((res) => {
        if (res.ok) setStatus('done');
        else if (res.status === 400) setStatus('invalid');
        else setStatus('error');
      })
      .catch(() => setStatus('error'))
      .finally(() => clearTimeout(timer));
  }, []);

  return (
    <div role="status" aria-live="polite">
      <p>{COPY[status]}</p>
    </div>
  );
}
