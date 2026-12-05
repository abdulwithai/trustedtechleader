'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { API_BASE, fetchConfig } from '@/components/booking/api';
import Turnstile, { type TurnstileHandle } from '@/components/booking/Turnstile';
import { getAttribution } from '@/lib/attribution';
import { SITE } from '@/lib/site';
import styles from './CrmForm.module.css';

/**
 * A form built in the CRM (Forms view). Loads its definition from the booking API, renders accessible fields,
 * validates them (the server checks again), and posts the answers. Each submission becomes a CRM lead.
 * Usage: <CrmForm slug="contact-us" />. The hosted page /f/?id=<slug> uses the same component.
 */

const REQUEST_TIMEOUT_MS = 15_000;
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const PHONE_RE = /^\+?[0-9 ()\-.]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NETWORK_MESSAGE = `We could not send your form. Please try again, or email us at ${SITE.email}.`;

type FieldType = 'text' | 'email' | 'phone' | 'textarea' | 'select' | 'checkbox' | 'number' | 'date';

export type PublicField = {
  id: string;
  type: FieldType;
  label: string;
  required: boolean;
  placeholder: string;
  options: string[];
  maxLength: number | null;
};

export type PublicForm = {
  slug: string;
  title: string;
  description: string;
  submitLabel: string;
  successMessage: string;
  redirectUrl: string | null;
  fields: PublicField[];
};

type Value = string | boolean;
type Values = Record<string, Value>;
type Errors = Record<string, string>;
type Load = { kind: 'loading' } | { kind: 'ready'; form: PublicForm } | { kind: 'missing' } | { kind: 'error' };
type Status = 'idle' | 'submitting' | 'success' | 'error';

/** Same-site path, or https. The server checks the same rule before it accepts a redirect. */
function isSafeRedirect(url: string): boolean {
  if (url.startsWith('/')) return !url.startsWith('//') && !url.startsWith('/\\');
  return url.startsWith('https://');
}

function initialValues(form: PublicForm): Values {
  const values: Values = {};
  for (const field of form.fields) values[field.id] = field.type === 'checkbox' ? false : '';
  return values;
}

/** Client-side checks that mirror the server rules, so most mistakes are caught before a round trip. */
function validate(form: PublicForm, values: Values): Errors {
  const errors: Errors = {};
  for (const field of form.fields) {
    const raw = values[field.id];
    if (field.type === 'checkbox') {
      if (field.required && raw !== true) errors[field.id] = `Please tick "${field.label}" to continue.`;
      continue;
    }
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!text) {
      if (field.required) errors[field.id] = `${field.label} is required.`;
      continue;
    }
    if (field.maxLength && text.length > field.maxLength) {
      errors[field.id] = `${field.label} must be ${field.maxLength} characters or fewer.`;
    } else if (field.type === 'email' && (text.length > 254 || !EMAIL_RE.test(text))) {
      errors[field.id] = 'Enter an email address like name@example.com.';
    } else if (field.type === 'phone') {
      const digits = text.replace(/\D/g, '').length;
      if (!PHONE_RE.test(text) || digits < 7 || digits > 15) errors[field.id] = 'Enter a phone number.';
    } else if (field.type === 'date' && !DATE_RE.test(text)) {
      errors[field.id] = 'Enter a valid date.';
    } else if (field.type === 'number' && !Number.isFinite(Number(text))) {
      errors[field.id] = 'Enter a number.';
    } else if (field.type === 'select' && !field.options.includes(text)) {
      errors[field.id] = 'Choose one of the options.';
    }
  }
  return errors;
}

/** Values as the server expects them: checkboxes as booleans, everything else as trimmed text. */
function payloadValues(form: PublicForm, values: Values): Values {
  const out: Values = {};
  for (const field of form.fields) {
    const raw = values[field.id];
    out[field.id] = field.type === 'checkbox' ? raw === true : typeof raw === 'string' ? raw.trim() : '';
  }
  return out;
}

export default function CrmForm({ slug, titleAs = 'h2' }: { slug: string; titleAs?: 'h1' | 'h2' }) {
  const id = useId();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<Status>('idle');
  const [serverError, setServerError] = useState('');
  const [hp, setHp] = useState('');
  const inFlight = useRef(false);
  const successRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setLoad({ kind: 'loading' });
    fetch(`${API_BASE}/forms/definition?slug=${encodeURIComponent(slug)}`, { cache: 'no-store', signal: controller.signal })
      .then(async (res): Promise<Load> => {
        if (res.status === 404) return { kind: 'missing' };
        if (!res.ok) return { kind: 'error' };
        const data = (await res.json()) as { form?: PublicForm };
        return data.form ? { kind: 'ready', form: data.form } : { kind: 'error' };
      })
      .catch((): Load => ({ kind: 'error' }))
      .then((next) => {
        if (!current) return;
        setLoad(next);
        if (next.kind === 'ready') setValues(initialValues(next.form));
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [slug]);

  useEffect(() => {
    if (status === 'success') successRef.current?.focus();
  }, [status]);

  if (load.kind === 'loading') {
    return <p className={styles.status} role="status">Loading the form…</p>;
  }
  if (load.kind === 'missing') {
    return (
      <p className={styles.alert} role="alert">
        This form is not available. Please email us at <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.
      </p>
    );
  }
  if (load.kind === 'error') {
    return (
      <p className={styles.alert} role="alert">
        We could not load the form. Please try again later, or email us at <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.
      </p>
    );
  }

  const form = load.form;
  const TitleTag = titleAs;
  const fieldId = (fieldKey: string) => `${id}-${fieldKey}`;
  const errorId = (fieldKey: string) => `${id}-${fieldKey}-error`;

  function setValue(fieldKey: string, value: Value) {
    setValues((prev) => ({ ...prev, [fieldKey]: value }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const found = validate(form, values);
    setErrors(found);
    const first = form.fields.find((field) => found[field.id]);
    if (first) {
      document.getElementById(fieldId(first.id))?.focus();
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
      const res = await fetch(`${API_BASE}/forms/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          slug: form.slug,
          values: payloadValues(form, values),
          hp,
          source: getAttribution(),
          turnstileToken: captchaToken ?? undefined,
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { redirectUrl?: unknown };
        const redirect = typeof data.redirectUrl === 'string' ? data.redirectUrl : form.redirectUrl;
        if (redirect && isSafeRedirect(redirect)) {
          window.location.assign(redirect);
          return;
        }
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
      <div className={styles.success} role="status" tabIndex={-1} ref={successRef}>
        <p>{form.successMessage}</p>
      </div>
    );
  }

  const busy = status === 'submitting';

  function renderField(field: PublicField) {
    const inputId = fieldId(field.id);
    const invalid = Boolean(errors[field.id]);
    const describedBy = invalid ? errorId(field.id) : undefined;
    const common = {
      id: inputId,
      name: field.id,
      required: field.required,
      'aria-invalid': invalid ? true : undefined,
      'aria-describedby': describedBy,
    };
    const requiredMark = field.required ? <span aria-hidden="true"> *</span> : null;
    const error = invalid ? <p className={styles.error} id={errorId(field.id)}>{errors[field.id]}</p> : null;

    if (field.type === 'checkbox') {
      return (
        <div className={styles.field} key={field.id}>
          <div className={styles.checkbox}>
            <input
              {...common}
              type="checkbox"
              checked={values[field.id] === true}
              onChange={(e) => setValue(field.id, e.target.checked)}
            />
            <label htmlFor={inputId}>
              {field.label}
              {requiredMark}
            </label>
          </div>
          {error}
        </div>
      );
    }

    const text = typeof values[field.id] === 'string' ? (values[field.id] as string) : '';
    const onText = (value: string) => setValue(field.id, value);
    let control;
    if (field.type === 'textarea') {
      control = (
        <textarea
          {...common}
          className={`${styles.input} ${styles.textarea}`}
          rows={5}
          maxLength={field.maxLength ?? undefined}
          placeholder={field.placeholder || undefined}
          value={text}
          onChange={(e) => onText(e.target.value)}
        />
      );
    } else if (field.type === 'select') {
      control = (
        <select {...common} className={styles.input} value={text} onChange={(e) => onText(e.target.value)}>
          <option value="">Choose an option</option>
          {field.options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      );
    } else {
      const inputType = field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text';
      control = (
        <input
          {...common}
          className={styles.input}
          type={inputType}
          inputMode={field.type === 'email' ? 'email' : field.type === 'number' ? 'decimal' : undefined}
          autoComplete={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : undefined}
          maxLength={field.maxLength ?? undefined}
          placeholder={field.placeholder || undefined}
          value={text}
          onChange={(e) => onText(e.target.value)}
        />
      );
    }

    return (
      <div className={styles.field} key={field.id}>
        <label className={styles.label} htmlFor={inputId}>
          {field.label}
          {requiredMark}
        </label>
        {control}
        {error}
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <TitleTag className={styles.title} id={`${id}-title`}>{form.title}</TitleTag>
      {form.description && <p className={styles.description}>{form.description}</p>}
      <form className={styles.form} onSubmit={onSubmit} noValidate aria-labelledby={`${id}-title`}>
        {status === 'error' && (
          <div className={styles.alert} role="alert">
            <p>{serverError}</p>
          </div>
        )}

        {form.fields.map(renderField)}

        {/* Honeypot: hidden from people and screen readers. Bots that fill it get a fake success. */}
        <div className={styles.hp} aria-hidden="true">
          <label htmlFor={`${id}-hp`}>Leave this field empty</label>
          <input
            id={`${id}-hp`}
            name="hp"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={hp}
            onChange={(e) => setHp(e.target.value)}
          />
        </div>

        {captchaSiteKey ? (
          <Turnstile
            ref={captchaRef}
            siteKey={captchaSiteKey}
            onToken={setCaptchaToken}
            className={styles.captcha}
          />
        ) : null}

        <button className={`btn btn--primary ${styles.submit}`} type="submit" disabled={busy} aria-busy={busy || undefined}>
          {busy ? 'Sending…' : form.submitLabel}
        </button>
      </form>
    </div>
  );
}
