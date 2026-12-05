'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  BookingApiError,
  cancelBooking,
  errorMessage,
  fetchBooking,
  fetchConfig,
  googleCalendarUrl,
  isEmailEnabled,
  isStaleSlotError,
  rescheduleBooking,
  type BookingConfig,
  type ManagedBooking,
} from './api';
import SlotPicker, { formatDateTime } from './SlotPicker';
import { useVisitorPrefs } from './timezones';

type LoadState = 'loading' | 'ready' | 'missing' | 'not_found' | 'error';
type View = 'details' | 'cancel' | 'reschedule' | 'cancelled' | 'rescheduled';

const REASON_MAX = 500;

function validInstant(iso: string | null | undefined): iso is string {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && t > Date.UTC(2000, 0, 1);
}
const TOKEN_STORAGE_KEY = 'ttl_manage_token';
const MANAGE_PATH = '/book/manage/';

/**
 * Token comes from the URL fragment (#token=...) so it never reaches server logs. The legacy ?token= query is accepted too.
 * The URL is cleaned straight away and the token is kept in sessionStorage so a refresh still works.
 */
function takeTokenFromLocation(): string {
  let found = '';
  let fromUrl = false;
  try {
    const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token');
    const fromQuery = new URLSearchParams(window.location.search).get('token');
    found = (fromHash || fromQuery || '').trim();
    fromUrl = found.length > 0;
  } catch {
    found = '';
  }
  if (fromUrl) {
    try {
      // Keep the current path (/book/manage/ or a direct manage path), drop only the token.
      window.history.replaceState(null, '', window.location.pathname || MANAGE_PATH);
    } catch {
      // URL cleanup is best effort.
    }
    try {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, found);
    } catch {
      // Storage can be blocked. The token still lives in component state.
    }
    return found;
  }
  try {
    return (sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export default function ManageBooking() {
  const uid = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);

  const [token, setToken] = useState<string | null>(null);
  const { detectedZone, zone, changeZone, hour12, changeHour12 } = useVisitorPrefs();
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
  const [newBooking, setNewBooking] = useState<{ start: string; end: string | null; meetLink: string | null } | null>(null);

  // Runs after mount only, so the URL and storage are never read during prerender.
  useEffect(() => {
    const found = takeTokenFromLocation();
    if (found) setToken(found);
    else setLoadState('missing');
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoadState('loading');
    // A failed config load does not block the booking. Email is then treated as off, and rescheduling stays unavailable.
    Promise.all([fetchBooking(token), fetchConfig().catch(() => null)])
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

  // Tombstoned cancellations have no start. Only treat a real instant as a start, never 1970 or Invalid Date.
  const startIso = booking && validInstant(booking.start) ? booking.start : null;
  const isPast = startIso ? new Date(startIso).getTime() <= Date.now() : false;
  const isCancelled = booking?.status === 'cancelled';
  const canChange = Boolean(startIso) && !isCancelled && !isPast;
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
      if (err instanceof BookingApiError && err.code === 'already_cancelled') {
        setBooking((b) => (b ? { ...b, status: 'cancelled' } : b));
        setNotice(errorMessage(err));
        setView('cancelled');
      } else {
        handleActionError(err);
        if (err instanceof BookingApiError && err.code === 'too_late') setView('details');
      }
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
      const next = res.booking;
      if (next.start && next.end) {
        setBooking((b) =>
          b ? { ...b, start: next.start as string, end: next.end as string, meetLink: next.meetLink ?? b.meetLink, status: 'confirmed' } : b,
        );
        setNewBooking({ start: next.start, end: next.end, meetLink: next.meetLink });
      }
      setPendingStart(null);
      setView('rescheduled');
    } catch (err) {
      if (isStaleSlotError(err)) {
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

  if (loadState === 'loading' || !zone) {
    return (
      <p className="booking-status" role="status">
        Loading your booking&hellip;
      </p>
    );
  }

  if (loadState === 'missing') {
    return (
      <div className="booking-alert" role="alert">
        <p>This link is missing its booking token. Open the full "Manage your booking" link you saved when booking.</p>
        <p>
          <a href="/book/">Book a new call</a>
        </p>
      </div>
    );
  }

  if (loadState === 'not_found') {
    return (
      <div className="booking-alert" role="alert">
        <p>We could not find this booking. The link may be wrong, or the booking may have been removed.</p>
        <p>
          <a href="/book/">Book a new call</a>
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

  const emailOn = isEmailEnabled(config);
  const rescheduleCalendarUrl = newBooking
    ? googleCalendarUrl(newBooking.start, newBooking.end, config?.meetingMinutes ?? 20, newBooking.meetLink)
    : null;
  const showMeet = Boolean(booking.meetLink) && !isCancelled;
  const hasDetails = Boolean(startIso || booking.name || booking.email || showMeet);
  const details = hasDetails ? (
    <dl className="booking-manage__details">
      {startIso ? (
        <div>
          <dt>When</dt>
          <dd>{formatDateTime(startIso, zone, hour12)}</dd>
        </div>
      ) : null}
      {booking.name ? (
        <div>
          <dt>Name</dt>
          <dd>{booking.name}</dd>
        </div>
      ) : null}
      {booking.email ? (
        <div>
          <dt>Email</dt>
          <dd>{booking.email}</dd>
        </div>
      ) : null}
      {showMeet && booking.meetLink ? (
        <div>
          <dt>Video call</dt>
          <dd>
            <a href={booking.meetLink} target="_blank" rel="noopener noreferrer">
              Join the call
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </dd>
        </div>
      ) : null}
    </dl>
  ) : null;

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
            {isCancelled ? 'This call is canceled' : 'Your booked call'}
          </h2>
          {details}
          {isCancelled ? (
            <p>
              Want to talk anyway? <a href="/book/">Book a new time</a>.
            </p>
          ) : isPast ? (
            <p>This call has already started or passed, so it can no longer be changed. Email us if you need help.</p>
          ) : (
            <div className="booking-manage__actions">
              <button type="button" className="btn btn--primary" onClick={openReschedule} disabled={!canChange || busy || !config}>
                Reschedule
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setNotice('');
                  setView('cancel');
                }}
                disabled={!canChange || busy}
              >
                Cancel call
              </button>
              {!config ? <p className="booking-field__hint">Rescheduling is temporarily unavailable. Please reload the page.</p> : null}
            </div>
          )}
        </section>
      )}

      {view === 'cancel' && (
        <section aria-labelledby={`${uid}-h-cancel`} className="booking-step">
          <h2 className="booking-step__title" id={`${uid}-h-cancel`} {...headingProps}>
            Cancel this call?
          </h2>
          <p>
            {startIso
              ? `The call on ${formatDateTime(startIso, zone, hour12)} will be removed and ${emailOn ? 'both of us will be notified' : "we'll be notified"}.`
              : `The call will be removed and ${emailOn ? 'both of us will be notified' : "we'll be notified"}.`}
          </p>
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
          {startIso ? <p className="booking-step__lead">Currently: {formatDateTime(startIso, zone, hour12)}</p> : null}
          <SlotPicker
            key={pickerKey}
            maxDaysAhead={config.maxDaysAhead}
            selected={pendingStart}
            onSelect={(iso) => {
              setNotice('');
              setPendingStart(iso);
            }}
            timeZone={zone}
            onTimeZoneChange={changeZone}
            detectedTimeZone={detectedZone}
            meetingMinutes={config?.meetingMinutes}
            hour12={hour12}
            onHour12Change={changeHour12}
            token={token ?? undefined}
          />
          {pendingStart ? (
            <div className="booking-confirm-bar" aria-live="polite">
              <p>
                <strong>New time:</strong> {formatDateTime(pendingStart, zone, hour12)}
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
            Your call is canceled
          </h2>
          {emailOn ? (
            <>
              <p>We have let the other side know. You will get a cancellation email shortly.</p>
              <p>
                Want to talk later? <a href="/book/">Book a new time</a>.
              </p>
            </>
          ) : (
            <p>
              Your call is canceled. You can <a href="/book/">book a new time</a> any time.
            </p>
          )}
        </section>
      )}

      {view === 'rescheduled' && newBooking && (
        <section aria-labelledby={`${uid}-h-rescheduled`} className="booking-step">
          <h2 className="booking-step__title" id={`${uid}-h-rescheduled`} {...headingProps}>
            Your call has moved
          </h2>
          <p>
            New time: <strong>{formatDateTime(newBooking.start, zone, hour12)}</strong>
            {emailOn ? '. An updated invite is on its way to your email.' : '.'}
          </p>
          {newBooking.meetLink ? (
            <p>
              <a className="btn btn--primary" href={newBooking.meetLink} target="_blank" rel="noopener noreferrer">
                Join the call
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </p>
          ) : null}
          {!emailOn && rescheduleCalendarUrl ? (
            <p>
              <a className="btn btn--secondary" href={rescheduleCalendarUrl} target="_blank" rel="noopener noreferrer">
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
