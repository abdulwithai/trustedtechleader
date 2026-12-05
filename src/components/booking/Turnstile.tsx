'use client';

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { SITE } from '@/lib/site';

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** The parts of the Turnstile browser API this widget uses. Declared here, so no npm types are needed. */
type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

function turnstileGlobal(): TurnstileApi | undefined {
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile;
}

/** One script load per page. A failed load is cleared so a later mount can try again. */
let scriptLoad: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (scriptLoad) return scriptLoad;
  const load = new Promise<TurnstileApi>((resolve, reject) => {
    const ready = turnstileGlobal();
    if (ready) {
      resolve(ready);
      return;
    }
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      const api = turnstileGlobal();
      if (api) resolve(api);
      else reject(new Error('Turnstile did not load'));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Turnstile script failed to load'));
    };
    document.head.appendChild(script);
  });
  scriptLoad = load;
  load.catch(() => {
    if (scriptLoad === load) scriptLoad = null;
  });
  return load;
}

export type TurnstileHandle = {
  /** Clears the current widget so it issues a new token. Call after every failed submit. */
  reset: () => void;
};

type Props = {
  siteKey: string;
  /** Receives the token once verified, and null when it expires, errors or the widget is removed. */
  onToken: (token: string | null) => void;
  ref?: Ref<TurnstileHandle>;
  /** Wrapper class. Defaults to the booking form's class. */
  className?: string;
};

/**
 * Cloudflare Turnstile (managed mode), rendered explicitly.
 * Shared by the booking, contact and CRM forms. The booking-* status and error classes come from booking.css,
 * so pages outside /book need matching rules in their own stylesheet.
 */
export default function Turnstile({ siteKey, onToken, ref, className = 'booking-captcha' }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const apiRef = useRef<TurnstileApi | null>(null);
  const widgetId = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        if (apiRef.current && widgetId.current) apiRef.current.reset(widgetId.current);
      },
    }),
    [],
  );

  useEffect(() => {
    let active = true;
    const el = container.current;
    loadTurnstile()
      .then((api) => {
        if (!active || !el) return;
        apiRef.current = api;
        widgetId.current = api.render(el, {
          sitekey: siteKey,
          theme: 'light',
          appearance: 'managed',
          callback: (token: string) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(null),
          'timeout-callback': () => onTokenRef.current(null),
          'error-callback': () => onTokenRef.current(null),
        });
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
      onTokenRef.current(null);
      if (apiRef.current && widgetId.current) {
        try {
          apiRef.current.remove(widgetId.current);
        } catch {
          // The widget was already gone.
        }
      }
      widgetId.current = null;
    };
  }, [siteKey]);

  return (
    <div className={className}>
      <div ref={container} />
      {status === 'loading' ? (
        <p className="booking-status" role="status">
          Loading the security check&hellip;
        </p>
      ) : null}
      {status === 'error' ? (
        <p className="booking-field__error" role="alert">
          The security check could not load. Check your connection and try again, or{' '}
          <a href={`mailto:${SITE.email}`}>email us at {SITE.email}</a>.
        </p>
      ) : null}
    </div>
  );
}
