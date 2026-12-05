'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { SITE } from '@/lib/site';
import {
  bookSlot,
  BookingApiError,
  errorMessage,
  fetchConfig,
  googleCalendarUrl,
  isEmailEnabled,
  isStaleSlotError,
  isValidEmail,
  type BookedSlot,
  type BookingConfig,
} from './api';
import SlotPicker, { formatRange } from './SlotPicker';
import Turnstile, { type TurnstileHandle } from './Turnstile';
import BookingFooter from './BookingFooter';
import { useVisitorPrefs } from './timezones';
import { getAttribution } from '@/lib/attribution';

type Step = 'pick' | 'details' | 'done';

type FormValues = {
  name: string;
  email: string;
  company: string;
  website: string;
  need: string;
};

type FormErrors = Partial<Record<keyof FormValues, string>>;

export function validateBooking(values: FormValues): FormErrors {
  const errors: FormErrors = {};
  const name = values.name.trim();
  const email = values.email.trim();
  const need = values.need.trim();
  if (!name) errors.name = 'Enter your name.';
  else if (name.length > 100) errors.name = 'Keep your name under 100 characters.';
  if (!email) errors.email = 'Enter your email address.';
  else if (!isValidEmail(email)) errors.email = 'Enter a valid email address, like name@company.com.';
  if (values.company.trim().length > 150) errors.company = 'Keep the company name under 150 characters.';
  if (values.website.trim().length > 200) errors.website = 'Keep the website under 200 characters.';
  if (!need) errors.need = 'Tell us briefly what you need help with.';
  else if (need.length > 1000) errors.need = 'Keep this under 1000 characters.';
  return errors;
}

const FIELD_ORDER: (keyof FormValues)[] = ['name', 'email', 'company', 'website', 'need'];

/** Same limits as validateBooking, so a prefilled value is never over the form's own limits. */
const PREFILL_MAX: Record<keyof FormValues, number> = { name: 100, email: 200, company: 150, website: 200, need: 1000 };

/**
 * The visitor's own details from a booking link (?name=&email=&company=&website=&need=). Control characters
 * are removed, text is trimmed and capped (UTF-16 length, as the form and server count it). Empty values are
 * left out. The visitor can still edit every field, and nothing is submitted from here.
 */
export function prefillFrom(search: string): Partial<FormValues> {
  const params = new URLSearchParams(search);
  const out: Partial<FormValues> = {};
  for (const key of FIELD_ORDER) {
    const raw = params.get(key);
    if (!raw) continue;
    const text = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, PREFILL_MAX[key]);
    // Do not keep a lone high surrogate left by the cut.
    const value = text.replace(/[\uD800-\uDBFF]$/, '');
    if (value) out[key] = value;
  }
  return out;
}

/** Confirmation values are only trusted when they parse as a real instant (the honeypot reply has nulls). */
function validInstant(iso: string | null | undefined): iso is string {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && t > Date.UTC(2000, 0, 1);
}

type FieldProps = {
  id: string;
  label: string;
  required?: boolean;
  optional?: boolean;
  error?: string;
  hint?: string;
  children: (describedBy: string | undefined) => ReactNode;
};

function Field({ id, label, required, optional, error, hint, children }: FieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`booking-field${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
        {required ? <span className="visually-hidden"> (required)</span> : null}
        {optional ? <span className="booking-field__hint-inline"> (optional)</span> : null}
      </label>
      {hint ? (
        <p className="booking-field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {children(describedBy)}
      {error ? (
        <p className="booking-field__error" id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

const STEP_LABELS = ['Time', 'Details', 'Confirmed'];

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="booking-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function CheckIcon() {
  return (
    <Icon>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  );
}

function CalendarIcon() {
  return (
    <Icon>
      <rect x="3" y="4.5" width="18" height="16" rx="2" />
      <path d="M3 9.5h18M8 3v3M16 3v3" />
    </Icon>
  );
}

function LockIcon() {
  return (
    <Icon>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </Icon>
  );
}

export default function BookingWidget() {
  const uid = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fieldRefs = useRef<Partial<Record<keyof FormValues, HTMLInputElement | HTMLTextAreaElement | null>>>({});
  const mounted = useRef(false);

  const [config, setConfig] = useState<BookingConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [configTick, setConfigTick] = useState(0);
  // Display zone (always the visitor's own) and clock format, chosen in the slot picker. Shared by every step.
  const { detectedZone, zone, changeZone, hour12, changeHour12 } = useVisitorPrefs();
  const [step, setStep] = useState<Step>('pick');
  const [picked, setPicked] = useState<string | null>(null);
  const [pickerRefresh, setPickerRefresh] = useState(0);
  const [notice, setNotice] = useState('');
  const [values, setValues] = useState<FormValues>({ name: '', email: '', company: '', website: '', need: '' });
  const [honeypot, setHoneypot] = useState('');
  // Turnstile: only present when the server has the CAPTCHA on. Tokens are single-use.
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<TurnstileHandle>(null);
  const captchaSiteKey = config?.turnstileSiteKey ?? null;
  const captchaPending = Boolean(captchaSiteKey) && !captchaToken;
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState('');
  const [formErrorCode, setFormErrorCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState<BookedSlot | null>(null);

  useEffect(() => {
    let active = true;
    setConfigError('');
    fetchConfig()
      .then((c) => {
        if (active) setConfig(c);
      })
      .catch((err: unknown) => {
        if (active) setConfigError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [configTick]);

  // Prefill the details from the booking link, into empty fields only. Runs once after mount, so the
  // server-rendered page and the first client render match.
  useEffect(() => {
    const prefill = prefillFrom(window.location.search);
    if (Object.keys(prefill).length === 0) return;
    setValues((prev) => {
      const next = { ...prev };
      for (const key of FIELD_ORDER) {
        if (!next[key] && prefill[key]) next[key] = prefill[key] as string;
      }
      return next;
    });
  }, []);

  // Move focus to the step heading on step change, but not on first render.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const update = (field: keyof FormValues) => (event: { target: { value: string } }) => {
    const value = event.target.value;
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const onPick = (iso: string) => {
    setPicked(iso);
    setNotice('');
    setFormError('');
    setFormErrorCode('');
    setStep('details');
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!picked || submitting || !zone || captchaPending) return;

    const found = validateBooking(values);
    setErrors(found);
    setFormError('');
    setFormErrorCode('');
    const firstBad = FIELD_ORDER.find((f) => found[f]);
    if (firstBad) {
      fieldRefs.current[firstBad]?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await bookSlot({
        start: picked,
        name: values.name.trim(),
        email: values.email.trim(),
        company: values.company.trim() || undefined,
        website: values.website.trim() || undefined,
        need: values.need.trim(),
        timezone: zone,
        hp: honeypot,
        turnstileToken: captchaToken ?? undefined,
        source: getAttribution(),
      });
      setBooking(res.booking);
      setStep('done');
      const w = window as unknown as { dataLayer?: { push?: (item: unknown) => unknown } };
      if (w.dataLayer && typeof w.dataLayer.push === 'function') w.dataLayer.push({ event: 'booking_complete' });
    } catch (err) {
      // Tokens are single-use: any failed submit needs a fresh check before the next try.
      setCaptchaToken(null);
      captchaRef.current?.reset();
      if (isStaleSlotError(err)) {
        setNotice(errorMessage(err));
        setPicked(null);
        setPickerRefresh((n) => n + 1);
        setStep('pick');
      } else {
        setFormError(errorMessage(err));
        setFormErrorCode(err instanceof BookingApiError ? err.code : '');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const headingProps = { ref: headingRef, tabIndex: -1 } as const;

  // Left column of the card: host, service and what to expect. Stays visible on every step.
  const hostName = config?.ownerName?.trim() || SITE.name;
  const hostMinutes = config?.meetingMinutes ?? 20;
  const hostInitials = (() => {
    const words = hostName.split(/\s+/).filter(Boolean);
    if (words.length === 0) return 'TT';
    if (words.length === 1) return Array.from(words[0]).slice(0, 2).join('').toUpperCase();
    return `${Array.from(words[0])[0]}${Array.from(words[1])[0]}`.toUpperCase();
  })();
  const host = (
    <aside className="book-host" aria-label="About this call">
      <a className="book-host__back" href={SITE.url}>
        <span aria-hidden="true">&larr;</span> Back
      </a>
      <div className="book-host__who">
        <span className="book-avatar" aria-hidden="true">
          {hostInitials}
        </span>
        <h2 className="book-host__name">{hostName}</h2>
      </div>
      <p className="book-host__service">
        <span className="book-badge" aria-hidden="true">
          FI
        </span>
        <span>Free intro call</span>
      </p>
      <p className="book-host__duration">
        <Icon>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </Icon>
        {hostMinutes} mins
      </p>
      <h3 className="book-host__subhead">What we&rsquo;ll cover</h3>
      <ol className="booking-agenda">
        <li>Where your leads come from today</li>
        <li>The one or two fixes that matter most</li>
        <li>Whether a plan fits. If not, we&rsquo;ll say so</li>
      </ol>
      <ul className="booking-host__trust">
        <li>
          <CheckIcon />
          No payment or card needed
        </li>
        <li>
          <CheckIcon />
          Reschedule or cancel before the call
        </li>
      </ul>
    </aside>
  );

  /** The whole booking card: host column, then the step content (columns 2 and 3), then the footer row. */
  const card = (main: ReactNode) => (
    <div className="book-card book-card--booking">
      <div className="book-card__body">
        {host}
        <div className="book-panel">{main}</div>
      </div>
      <BookingFooter />
    </div>
  );

  const pickHeading = (
    <h2 className="booking-step__title booking-picker__heading" id={`${uid}-h-pick`} {...headingProps}>
      Select date and time
    </h2>
  );

  if (configError) {
    return card(
      <div className="booking-widget">
        <div className="booking-alert" role="alert">
          <p>{configError}</p>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setConfigTick((t) => t + 1)}>
            Try again
          </button>
        </div>
      </div>,
    );
  }

  const stepIndex = step === 'pick' ? 0 : step === 'details' ? 1 : 2;
  const meetingMinutes = config?.meetingMinutes ?? 20;
  const confirmedStart = validInstant(booking?.start) ? booking.start : null;
  const manageUrl = booking?.manageUrl && /^(https?:\/\/|\/)/.test(booking.manageUrl) ? booking.manageUrl : null;
  const emailOn = isEmailEnabled(config);
  const calendarUrl =
    booking && confirmedStart ? googleCalendarUrl(confirmedStart, booking.end, config?.meetingMinutes ?? 20, booking.meetLink) : null;

  return card(
    <div className="booking-widget" id={`${uid}-widget`}>
      {/* Visible step bar removed on the booking card; kept for screen readers. */}
      <ol className="booking-steps visually-hidden" aria-label="Booking progress">
        {STEP_LABELS.map((label, i) => {
          const done = i < stepIndex;
          const current = i === stepIndex;
          const classes = ['booking-steps__item', done && 'is-done', current && 'is-current'].filter(Boolean).join(' ');
          return (
            <li key={label} className={classes} aria-current={current ? 'step' : undefined}>
              <span className="booking-steps__dot" aria-hidden="true">
                {done ? <CheckIcon /> : i + 1}
              </span>
              <span className="booking-steps__label">
                {label}
                {done ? <span className="visually-hidden"> (completed)</span> : null}
              </span>
            </li>
          );
        })}
      </ol>

      {step === 'pick' && (
        <section aria-labelledby={`${uid}-h-pick`} className="booking-step">
          {notice ? (
            <div className="booking-alert" role="alert">
              <p>{notice}</p>
            </div>
          ) : null}
          {config && zone ? (
            <SlotPicker
              heading={pickHeading}
              maxDaysAhead={config.maxDaysAhead}
              selected={picked}
              onSelect={onPick}
              refreshKey={pickerRefresh}
              timeZone={zone}
              onTimeZoneChange={changeZone}
              detectedTimeZone={detectedZone}
              meetingMinutes={meetingMinutes}
              hour12={hour12}
              onHour12Change={changeHour12}
            />
          ) : (
            <>
              {pickHeading}
              <p className="booking-status" role="status">
                Loading calendar&hellip;
              </p>
            </>
          )}
        </section>
      )}

      {step === 'details' && picked && (
        <section aria-labelledby={`${uid}-h-details`} className="booking-step">
          <h2 className="booking-step__title" id={`${uid}-h-details`} {...headingProps}>
            Enter your details
          </h2>
          <div className="booking-summary">
            <p className="booking-summary__time">
              <CalendarIcon />
              <span>
                <strong>Selected time:</strong> {formatRange(picked, meetingMinutes, zone, hour12)}
              </span>
            </p>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => setStep('pick')}>
              Change time
            </button>
          </div>

          <form className="booking-form" onSubmit={onSubmit} noValidate>
            <div className="booking-form__row">
              <Field id={`${uid}-name`} label="Name" required error={errors.name}>
                {(describedBy) => (
                  <input
                    id={`${uid}-name`}
                    name="name"
                    type="text"
                    autoComplete="name"
                    maxLength={100}
                    required
                    aria-required="true"
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={describedBy}
                    value={values.name}
                    onChange={update('name')}
                    ref={(el) => {
                      fieldRefs.current.name = el;
                    }}
                  />
                )}
              </Field>

              <Field id={`${uid}-email`} label="Email" required error={errors.email}>
                {(describedBy) => (
                  <input
                    id={`${uid}-email`}
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    maxLength={200}
                    required
                    aria-required="true"
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={describedBy}
                    value={values.email}
                    onChange={update('email')}
                    ref={(el) => {
                      fieldRefs.current.email = el;
                    }}
                  />
                )}
              </Field>
            </div>

            <div className="booking-form__row">
              <Field id={`${uid}-company`} label="Company" optional error={errors.company}>
                {(describedBy) => (
                  <input
                    id={`${uid}-company`}
                    name="company"
                    type="text"
                    autoComplete="organization"
                    maxLength={150}
                    aria-invalid={Boolean(errors.company)}
                    aria-describedby={describedBy}
                    value={values.company}
                    onChange={update('company')}
                    ref={(el) => {
                      fieldRefs.current.company = el;
                    }}
                  />
                )}
              </Field>

              <Field id={`${uid}-website`} label="Website" optional error={errors.website}>
                {(describedBy) => (
                  <input
                    id={`${uid}-website`}
                    name="website"
                    type="text"
                    inputMode="url"
                    autoComplete="url"
                    maxLength={200}
                    placeholder="yourcompany.com"
                    aria-invalid={Boolean(errors.website)}
                    aria-describedby={describedBy}
                    value={values.website}
                    onChange={update('website')}
                    ref={(el) => {
                      fieldRefs.current.website = el;
                    }}
                  />
                )}
              </Field>
            </div>

            <Field id={`${uid}-need`} label="What do you need help with?" required error={errors.need}>
              {(describedBy) => (
                <textarea
                  id={`${uid}-need`}
                  name="need"
                  rows={3}
                  placeholder="e.g. We get leads from Facebook ads but struggle to follow up quickly."
                  maxLength={1000}
                  required
                  aria-required="true"
                  aria-invalid={Boolean(errors.need)}
                  aria-describedby={describedBy}
                  value={values.need}
                  onChange={update('need')}
                  ref={(el) => {
                    fieldRefs.current.need = el;
                  }}
                />
              )}
            </Field>

            {/* Honeypot: hidden from people and screen readers, bots tend to fill it in. */}
            <div className="booking-honeypot" aria-hidden="true">
              <label htmlFor={`${uid}-hp`}>Leave this field empty</label>
              <input
                id={`${uid}-hp`}
                name="hp"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            {formError ? (
              <div className="booking-alert" role="alert">
                {formErrorCode === 'booking_limit' ? (
                  <p>
                    You already have upcoming calls booked with this email. Use your &lsquo;Manage your booking&rsquo; link to
                    reschedule, or <a href={`mailto:${SITE.email}`}>email us at {SITE.email}</a>.
                  </p>
                ) : (
                  <p>{formError}</p>
                )}
              </div>
            ) : null}

            {captchaSiteKey ? (
              <Turnstile ref={captchaRef} siteKey={captchaSiteKey} onToken={setCaptchaToken} />
            ) : null}

            <div className="booking-form__actions">
              <button type="submit" className="btn btn--primary" disabled={submitting || captchaPending} aria-busy={submitting}>
                {submitting ? 'Booking your call…' : 'Confirm booking'}
              </button>
              {captchaPending ? <p className="booking-form__note">Complete the security check above to book.</p> : null}
              <p className="booking-form__note">
                <LockIcon />
                {emailOn
                  ? 'You will get a calendar invite by email. Your details go only to us, to prepare for the call.'
                  : 'Your details go only to us, to prepare for the call.'}{' '}
                <a href="/privacy/">Privacy policy</a>
              </p>
            </div>
          </form>
        </section>
      )}

      {step === 'done' && booking && (
        <section aria-labelledby={`${uid}-h-done`} className="booking-step booking-confirm">
          <h2 className="booking-step__title" id={`${uid}-h-done`} {...headingProps}>
            <span className="booking-success-icon" aria-hidden="true">
              <CheckIcon />
            </span>
            You&rsquo;re booked
          </h2>
          <div className="booking-confirm__card">
            {confirmedStart ? (
              <p className="booking-confirm__when">
                <CalendarIcon />
                <span>
                  Your call is set for <strong>{formatRange(confirmedStart, meetingMinutes, zone, hour12)}</strong>.
                </span>
              </p>
            ) : null}
            <p className="booking-confirm__what">{meetingMinutes}-minute online call with TrustedTechLeader</p>
          </div>
          {emailOn ? (
            <p>
              Check your email for the calendar invite
              {values.email.trim() ? ` at ${values.email.trim()}` : ''}. If it is not there in a few minutes, look in your spam folder.
            </p>
          ) : null}
          {booking.meetLink ? (
            <p>
              <a className="btn btn--primary" href={booking.meetLink} target="_blank" rel="noopener noreferrer">
                Join the call
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </p>
          ) : null}
          {!emailOn && manageUrl ? <p>Save this page or the link below to reschedule or cancel.</p> : null}
          {manageUrl ? (
            <p className="booking-confirm__manage">
              {emailOn ? 'Need to move or cancel? ' : null}
              <a href={manageUrl}>Manage your booking</a>
              {emailOn ? '.' : null}
            </p>
          ) : null}
          {!emailOn && calendarUrl ? (
            <p>
              <a className="btn btn--secondary" href={calendarUrl} target="_blank" rel="noopener noreferrer">
                Add to calendar
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </p>
          ) : null}
        </section>
      )}
    </div>
  );
}
