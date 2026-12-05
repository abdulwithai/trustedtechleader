'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { SITE } from '@/lib/site';
import { fetchConfig } from '@/components/booking/api';
import Turnstile, { type TurnstileHandle } from '@/components/booking/Turnstile';

// Same API base as the booking widget, defined locally so this form does not depend on the booking components.
const API_BASE = process.env.NEXT_PUBLIC_BOOKING_API ?? '/api/booking';
const REQUEST_TIMEOUT_MS = 15_000;
// Mirrors the server rules in booking-server/src/contact.mjs.
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const NETWORK_MESSAGE = 'We could not send your message. Please email us instead.';

type Values = {
  name: string;
  email: string;
  phone: string;
  company: string;
  message: string;
  consent: boolean;
  hp: string;
};

type FieldKey = 'name' | 'email' | 'message' | 'consent';
type Errors = Partial<Record<FieldKey, string>>;
type Status = 'idle' | 'submitting' | 'success' | 'error';

const EMPTY: Values = { name: '', email: '', phone: '', company: '', message: '', consent: false, hp: '' };
const FIELD_ORDER: FieldKey[] = ['name', 'email', 'message', 'consent'];

function validate(v: Values): Errors {
  const errors: Errors = {};
  const name = v.name.trim();
  if (!name) errors.name = 'Enter your name.';
  else if (name.length < 2) errors.name = 'Name must be at least 2 characters.';

  const email = v.email.trim();
  if (!email) errors.email = 'Enter your email address.';
  else if (email.length > 254 || !EMAIL_RE.test(email)) errors.email = 'Enter an email address like name@example.com.';

  const message = v.message.trim();
  if (!message) errors.message = 'Tell us how we can help.';
  else if (message.length < 10) errors.message = 'Message must be at least 10 characters.';

  if (!v.consent) errors.consent = 'Please agree before sending.';
  return errors;
}

export default function ContactForm() {
  const id = useId();
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<Status>('idle');
  const successRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status === 'success') successRef.current?.focus();
  }, [status]);
  const [serverError, setServerError] = useState('');
  const inFlight = useRef(false);
  // Turnstile: only shown when the server has the CAPTCHA on. Tokens are single-use.
  const [captchaSiteKey, setCaptchaSiteKey] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<TurnstileHandle>(null);
  useEffect(() => {
    let active = true;
    fetchConfig()
      .then((config) => {
        if (active) setCaptchaSiteKey(config.turnstileSiteKey ?? null);
      })
      .catch(() => {
        if (active) setCaptchaSiteKey(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const fieldId = (key: string) => `${id}-${key}`;
  const errorId = (key: FieldKey) => `${id}-${key}-error`;

  function setField<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    const found = validate(values);
    setErrors(found);
    const firstInvalid = FIELD_ORDER.find((key) => found[key]);
    if (firstInvalid) {
      document.getElementById(fieldId(firstInvalid))?.focus();
      return;
    }
    if (captchaSiteKey && !captchaToken) {
      setServerError('Please complete the security check.');
      setStatus('error');
      return;
    }

    inFlight.current = true;
    setStatus('submitting');
    setServerError('');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${API_BASE}/contact`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: values.name.trim(),
          email: values.email.trim(),
          phone: values.phone.trim(),
          company: values.company.trim(),
          message: values.message.trim(),
          consent: true,
          hp: values.hp,
          turnstileToken: captchaToken ?? undefined,
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        setStatus('success');
        return;
      }
      let message = NETWORK_MESSAGE;
      try {
        const data = (await res.json()) as { message?: unknown };
        if (typeof data.message === 'string' && data.message) message = data.message;
      } catch {
        // Keep the generic message when the body is not JSON.
      }
      // Tokens are single-use: a failed submit needs a fresh check before the next try.
      setCaptchaToken(null);
      captchaRef.current?.reset();
      setServerError(message);
      setStatus('error');
    } catch {
      setCaptchaToken(null);
      captchaRef.current?.reset();
      setServerError(NETWORK_MESSAGE);
      setStatus('error');
    } finally {
      clearTimeout(timer);
      inFlight.current = false;
    }
  }

  if (status === 'success') {
    return (
      <div className="contact-form__success" role="status" tabIndex={-1} ref={successRef}>
        <h2 className="contact-form__success-title">Message sent</h2>
        <p>Thanks, we got your message and will reply by email.</p>
      </div>
    );
  }

  const busy = status === 'submitting';

  return (
    <form className="contact-form" onSubmit={onSubmit} noValidate>
      {status === 'error' && (
        <div className="contact-form__alert" id={`${id}-alert`} role="alert">
          <p>{serverError}</p>
          <p>
            You can also write to us at <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.
          </p>
        </div>
      )}

      <div className="contact-form__grid">
        <div className="contact-form__field">
          <label className="contact-form__label" htmlFor={fieldId('name')}>Name</label>
          <input
            className="contact-form__input"
            id={fieldId('name')}
            name="name"
            type="text"
            autoComplete="name"
            maxLength={100}
            value={values.name}
            onChange={(e) => setField('name', e.target.value)}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? errorId('name') : undefined}
            required
          />
          {errors.name && <p className="contact-form__error" id={errorId('name')}>{errors.name}</p>}
        </div>

        <div className="contact-form__field">
          <label className="contact-form__label" htmlFor={fieldId('email')}>Email</label>
          <input
            className="contact-form__input"
            id={fieldId('email')}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            value={values.email}
            onChange={(e) => setField('email', e.target.value)}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? errorId('email') : undefined}
            required
          />
          {errors.email && <p className="contact-form__error" id={errorId('email')}>{errors.email}</p>}
        </div>

        <div className="contact-form__field">
          <label className="contact-form__label" htmlFor={fieldId('phone')}>
            Phone <span className="contact-form__optional">(optional)</span>
          </label>
          <input
            className="contact-form__input"
            id={fieldId('phone')}
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={40}
            value={values.phone}
            onChange={(e) => setField('phone', e.target.value)}
          />
        </div>

        <div className="contact-form__field">
          <label className="contact-form__label" htmlFor={fieldId('company')}>
            Company <span className="contact-form__optional">(optional)</span>
          </label>
          <input
            className="contact-form__input"
            id={fieldId('company')}
            name="company"
            type="text"
            autoComplete="organization"
            maxLength={120}
            value={values.company}
            onChange={(e) => setField('company', e.target.value)}
          />
        </div>
      </div>

      <div className="contact-form__field">
        <label className="contact-form__label" htmlFor={fieldId('message')}>How can we help?</label>
        <textarea
          className="contact-form__input contact-form__textarea"
          id={fieldId('message')}
          name="message"
          rows={6}
          maxLength={2000}
          value={values.message}
          onChange={(e) => setField('message', e.target.value)}
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={errors.message ? errorId('message') : undefined}
          required
        />
        {errors.message && <p className="contact-form__error" id={errorId('message')}>{errors.message}</p>}
      </div>

      <div className="contact-form__field">
        <div className="contact-form__checkbox">
          <input
            id={fieldId('consent')}
            name="consent"
            type="checkbox"
            checked={values.consent}
            onChange={(e) => setField('consent', e.target.checked)}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={errors.consent ? errorId('consent') : undefined}
            required
          />
          <label htmlFor={fieldId('consent')}>
            I agree that TrustedTechLeader may use these details to reply to my message, as described in the{' '}
            <Link href="/privacy/">Privacy Policy</Link>.
          </label>
        </div>
        {errors.consent && <p className="contact-form__error" id={errorId('consent')}>{errors.consent}</p>}
      </div>

      {/* Honeypot: hidden from people and screen readers. Bots that fill it are answered with a fake success. */}
      <div className="contact-form__hp" aria-hidden="true">
        <label htmlFor={fieldId('hp')}>Leave this field empty</label>
        <input
          id={fieldId('hp')}
          name="hp"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={values.hp}
          onChange={(e) => setField('hp', e.target.value)}
        />
      </div>

      {captchaSiteKey ? (
        <Turnstile
          ref={captchaRef}
          siteKey={captchaSiteKey}
          onToken={setCaptchaToken}
          className="contact-form__captcha"
        />
      ) : null}

      <button className="btn btn--primary contact-form__submit" type="submit" disabled={busy} aria-busy={busy || undefined}>
        {busy ? 'Sending…' : 'Send message'}
      </button>
    </form>
  );
}
