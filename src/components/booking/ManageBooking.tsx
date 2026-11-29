'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import {
  BookingApiError,
  cancelBooking,
  errorMessage,
  fetchBooking,
  fetchConfig,
  rescheduleBooking,
  type BookingConfig,
  type ManagedBooking,
} from './api';
import SlotPicker, { detectTimeZone, formatDateTime } from './SlotPicker';

type LoadState = 'loading' | 'ready' | 'missing' | 'not_found' | 'error';
type View = 'details' | 'cancel' | 'reschedule' | 'cancelled' | 'rescheduled';

const REASON_MAX = 500;

export default function ManageBooking() {
  const uid = useId();
  const searchParams = useSearchParams();
  const token = (searchParams.get('token') ?? '').trim();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState('');
  const [booking, setBooking] = useState<ManagedBooking | null>(null);
  const [config, setConfig] = useState<BookingConfig | null>(null);
  const [view, setView] = useState<View>('details');
  const [reason, setReason] = useState('');
  const [pendingStart, setPendingStart] = useState<string | null>(null);
  const [pickerKey, setPickerKey] = useState(0);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [newBooking, setNewBooking] = useState<{ start: string; meetLink: string | null } | null>(null);

  useEffect(() => {
    if (!token) {
      setLoadState('missing');
      return;
    }
    let active = true;
    setLoadState('loading');
    Promise.all([fetchBooking(token), fetchConfig()])
      .then(([res, cfg]) => {
        if (!active) return;
        setBooking(res.booking);
        setConfig(cfg);
        setLoadState('ready');
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof BookingApiError && err.code === 'not_found') {
          setLoadState('not_found');
        } else {
          setLoadError(errorMessage(err));
          setLoadState('error');
        }
      });
    return () => {
      active = false;
    };
  }, [token, retryTick]);

  // Focus the heading when the visible view changes, not on first render.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [view]);

  const timeZone = detectTimeZone();
  const isPast = booking ? new Date(booking.start).getTime() <= Date.now() : false;
  const isCancelled = booking?.status === 'cancelled';
  const canChange = Boolean(booking) && !isCancelled && !isPast;
  const headingProps = { ref: headingRef, tabIndex: -1 } as const;

  const handleActionError = (err: unknown) => {
    if (err instanceof BookingApiError && err.code === 'not_found') {
      setLoadState('not_found');
      return;
    }
    setNotice(errorMessage(err));
  };

  const onCancel = async () => {
    if (!token || busy) return;
    setBusy(true);
    setNotice('');
    try {
      await cancelBooking(token, reason.trim() || undefined);
      setBooking((b) => (b ? { ...b, status: 'cancelled' } : b));
      setView('cancelled');
    } catch (err) {
      handleActionError(err);
      if (err instanceof BookingApiError && err.code === 'too_late') setView('details');
    } finally {
      setBusy(false);
    }
  };

  const onConfirmReschedule = async () => {
    if (!token || !pendingStart || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const res = await rescheduleBooking(token, pendingStart);
      setBooking((b) =>
        b ? { ...b, start: res.booking.start, end: res.booking.end, meetLink: res.booking.meetLink ?? b.meetLink, status: 'confirmed' } : b,
      );
      setNewBooking({ start: res.booking.start, meetLink: res.booking.meetLink });
      setPendingStart(null);
      setView('rescheduled');
    } catch (err) {
      if (err instanceof BookingApiError && err.code === 'slot_taken') {
        setNotice(errorMessage(err));
        setPendingStart(null);
        setPickerKey((k) => k + 1);
        setView('reschedule');
      } else if (err instanceof BookingApiError && err.code === 'too_late') {
        setNotice(errorMessage(err));
        setPendingStart(null);
        setView('details');
      } else {
        handleActionError(err);
      }
    } finally {
      setBusy(false);
    }
  };

  const openReschedule = () => {
    setNotice('');
    setPendingStart(null);
    setPickerKey((k) => k + 1);
    setView('reschedule');
  };

  if (loadState === 'loading') {
    return (
      <p className="booking-status" role="status">
        Loading your booking&hellip;
      </p>
    );
  }

  if (loadState === 'missing') {
    return (
      <div className="booking-alert" role="alert">
        <p>This link is missing its booking token. Use the link from your confirmation email.</p>
        <p>
          <Link href="/book/">Book a new call</Link>
        </p>
      </div>
    );
  }

  if (loadState === 'not_found') {
    return (
      <div className="booking-alert" role="alert">
        <p>We could not find this booking. The link may be wrong, or the booking may have been removed.</p>
        <p>
          <Link href="/book/">Book a new call</Link>
        </p>
      </div>
    );
  }

  if (loadState === 'error' || !booking) {
    return (
      <div className="booking-alert" role="alert">
        <p>{loadError || 'Something went wrong. Please try again.'}</p>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setRetryTick((t) => t + 1)}>
          Try again
        </button>
      </div>
    );
  }

  const details = (
    <dl className="booking-manage__details">
      <div>
        <dt>When</dt>
        <dd>{formatDateTime(booking.start, timeZone)}</dd>
      </div>
      <div>
        <dt>Name</dt>
        <dd>{booking.name}</dd>
      </div>
      <div>
        <dt>Email</dt>
        <dd>{booking.email}</dd>
      </div>
      {booking.meetLink && !isCancelled ? (
        <div>
          <dt>Video call</dt>
          <dd>
            <a href={booking.meetLink} target="_blank" rel="noopener noreferrer">
              Join Google Meet
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </dd>
        </div>
      ) : null}
    </dl>
  );

  return (
    <div className="booking-manage" id={`${uid}-manage`}>
      {notice ? (
        <div className="booking-alert" role="alert">
          <p>{notice}</p>
        </div>
      ) : null}

      {view === 'details' && (
        <section aria-labelledby={`${uid}-h-details`} className="booking-step">
          <h2 className="booking-step__title" id={`${uid}-h-details`} {...headingProps}>
            {isCancelled ? 'This call is cancelled' : 'Your booked call'}
          </h2>
          {details}
          {isCancelled ? (
            <p>
              Want to talk anyway? <Link href="/book/">Book a new time</Link>.
            </p>
          ) : isPast ? (
            <p>This call has already started or passed, so it can no longer be changed. Email us if you need help.</p>
          ) : (
            <div className="booking-manage__actions">
              <button type="button" className="btn btn--primary" onClick={openReschedule} disabled={!canChange || busy}>
                Reschedule
              </button>
              <button type="button" className="btn btn--secondary" onClick={() => { setNotice(''); setView('cancel'); }} disabled={!canChange || busy}>
                Cancel call
              </button>
            </div>
          )}
        </section>
      )}

      {view === 'cancel' && (
        <section aria-labelledby={`${uid}-h-cancel`} className="booking-step">
          <h2 className="booking-step__title" id={`${uid}-h-cancel`} {...headingProps}>
            Cancel this call?
          </h2>
          <p>The call on {formatDateTime(booking.start, timeZone)} will be removed and both of us will be notified.</p>
          <div className="booking-field">
            <label htmlFor={`${uid}-reason`}>
              Reason <span className="booking-field__hint-inline">(optional)</span>
            </label>
            <textarea
              id={`${uid}-reason`}
              rows={3}
              maxLength={REASON_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="booking-field__hint">{REASON_MAX - reason.length} characters left</p>
          </div>
          <div className="booking-manage__actions">
            <button type="button" className="btn btn--primary" onClick={onCancel} disabled={busy} aria-busy={busy}>
              {busy ? 'Cancelling…' : 'Yes, cancel the call'}
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => setView('details')} disabled={busy}>
              Keep my call
            </button>
          </div>
        </section>
      )}

      {view === 'reschedule' && config && (
        <section aria-labelledby={`${uid}-h-reschedule`} className="booking-step">
          <h2 className="booking-step__title" id={`${uid}-h-reschedule`} {...headingProps}>
            Choose a new time
          </h2>
          <p className="booking-step__lead">
            Currently: {formatDateTime(booking.start, timeZone)}
          </p>
          <SlotPicker
            key={pickerKey}
            maxDaysAhead={config.maxDaysAhead}
            selected={pendingStart}
            onSelect={(iso) => {
              setNotice('');
              setPendingStart(iso);
            }}
          />
          {pendingStart ? (
            <div className="booking-confirm-bar" aria-live="polite">
              <p>
                <strong>New time:</strong> {formatDateTime(pendingStart, timeZone)}
              </p>
              <div className="booking-manage__actions">
                <button type="button" className="btn btn--primary" onClick={onConfirmReschedule} disabled={busy} aria-busy={busy}>
                  {busy ? 'Moving your call…' : 'Confirm new time'}
                </button>
              </div>
            </div>
          ) : null}
          <div className="booking-manage__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setView('details')} disabled={busy}>
              Back to my call
            </button>
          </div>
        </section>
      )}

      {view === 'cancelled' && (
        <section aria-labelledby={`${uid}-h-cancelled`} className="booking-step">
          <h2 className="booking-step__title" id={`${uid}-h-cancelled`} {...headingProps}>
            Your call is cancelled
          </h2>
          <p>We have let the other side know. You will get a cancellation email shortly.</p>
          <p>
            Want to talk later? <Link href="/book/">Book a new time</Link>.
          </p>
        </section>
      )}

      {view === 'rescheduled' && newBooking && (
        <section aria-labelledby={`${uid}-h-rescheduled`} className="booking-step">
          <h2 className="booking-step__title" id={`${uid}-h-rescheduled`} {...headingProps}>
            Your call has moved
          </h2>
          <p>
            New time: <strong>{formatDateTime(newBooking.start, timeZone)}</strong>. An updated invite is on its way to your email.
          </p>
          {newBooking.meetLink ? (
            <p>
              <a className="btn btn--primary" href={newBooking.meetLink} target="_blank" rel="noopener noreferrer">
                Join Google Meet
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </p>
          ) : null}
        </section>
      )}
    </div>
  );
}
