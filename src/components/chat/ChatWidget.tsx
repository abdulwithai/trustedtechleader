'use client';

/* Website chat: a visitor widget that talks to the booking server (src/features/chat). The owner answers in the CRM
   Inbox; the visitor sees replies by polling. The conversation id and token live in localStorage so a reload resumes. */

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { getAttribution } from '@/lib/attribution';
import { fetchConfig } from '@/components/booking/api';
import Turnstile, { type TurnstileHandle } from '@/components/booking/Turnstile';
import styles from './ChatWidget.module.css';

// Same API base as the other site forms (see components/contact/ContactForm.tsx).
const API_BASE = process.env.NEXT_PUBLIC_BOOKING_API ?? '/api/booking';
const STORE_KEY = 'ttl_chat';
const SEEN_KEY = 'ttl_chat_seen'; // id of the last message the visitor saw with the panel open
const POLL_OPEN_MS = 4000; // while the panel is open
const POLL_OPEN_HIDDEN_MS = 20000; // while the panel is open and the tab is hidden
const POLL_CLOSED_MS = 45000; // panel closed, conversation stored: slow watch for replies (unread dot)
const POLL_CLOSED_HIDDEN_MS = 120000; // panel closed and the tab is hidden
const POLL_BACKOFF_MAX_MS = 60000; // after errors or rate limits
const REQUEST_TIMEOUT_MS = 30000; // a send waits for the AI reply, which can take several seconds
const MESSAGE_MAX = 2000; // mirrors the server limit
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/; // mirrors the server rule
const NETWORK_MESSAGE = 'We could not reach the chat just now. Please try again in a moment.';
const ENDED_MESSAGE = 'This chat has ended. Send your message again to start a new one.';

type From = 'visitor' | 'bot' | 'owner';
type Msg = { id: string; at: string; from: From; text: string };
type Stored = { id: string; token: string };
type Payload = {
  id?: string;
  token?: string;
  messages?: Msg[];
  emailKnown?: boolean;
  askEmail?: boolean;
  ai?: boolean;
};

const FROM_LABEL: Record<From, string> = { visitor: 'You', bot: 'Automatic reply', owner: 'Trusted Tech Leader' };

class ChatError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** One JSON call to the booking API. Errors carry the HTTP status and the server's visitor-safe message. */
async function call<T>(path: string, method: 'GET' | 'POST', body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      // Not JSON: keep the generic message below.
    }
    if (!res.ok) {
      const message = data && typeof data === 'object' && 'message' in data && typeof (data as { message: unknown }).message === 'string'
        ? (data as { message: string }).message
        : NETWORK_MESSAGE;
      throw new ChatError(res.status, message);
    }
    return data as T;
  } catch (err) {
    if (err instanceof ChatError) throw err;
    throw new ChatError(0, NETWORK_MESSAGE);
  } finally {
    window.clearTimeout(timer);
  }
}

function readStored(): Stored | null {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Stored>;
    return typeof value.id === 'string' && typeof value.token === 'string' ? { id: value.id, token: value.token } : null;
  } catch {
    return null;
  }
}

function writeStored(value: Stored) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(value));
  } catch {
    // Storage blocked: the chat still works for this page view, it just does not resume after a reload.
  }
}

function clearStored() {
  try {
    window.localStorage.removeItem(STORE_KEY);
    window.localStorage.removeItem(SEEN_KEY);
  } catch {
    // Nothing to clear.
  }
}

function readSeen(): string {
  try {
    return window.localStorage.getItem(SEEN_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeSeen(id: string) {
  if (!id) return;
  try {
    window.localStorage.setItem(SEEN_KEY, id);
  } catch {
    // Storage blocked: the badge may repeat after a reload, nothing else breaks.
  }
}

function lastMessageId(list: Msg[]): string {
  return list.length ? list[list.length - 1].id : '';
}

/** True when an owner or automatic reply comes after the last message the visitor saw. */
function hasUnseenReply(list: Msg[], seen: string): boolean {
  const idx = seen ? list.findIndex((m) => m.id === seen) : -1;
  const tail = idx >= 0 ? list.slice(idx + 1) : list;
  return tail.some((m) => m.from !== 'visitor');
}

/** The poll path. The visitor token is not in the URL: it goes in the X-Chat-Token header (see pollHeaders). */
function pollPath(stored: Stored, after: string): string {
  const params = new URLSearchParams({ id: stored.id });
  if (after) params.set('after', after);
  return `/chat/poll?${params.toString()}`;
}

function pollHeaders(stored: Stored): Record<string, string> {
  return { 'X-Chat-Token': stored.token };
}

function timeLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export default function ChatWidget() {
  // Read after mount so the static HTML and the first client render match.
  const [onBookPage, setOnBookPage] = useState(false);
  useEffect(() => {
    const { pathname } = window.location;
    setOnBookPage(pathname === '/book' || pathname.startsWith('/book/'));
  }, []);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [aiChat, setAiChat] = useState(false);
  const [error, setError] = useState('');
  const [askEmail, setAskEmail] = useState(false);
  const [emailDone, setEmailDone] = useState(false);
  const [emailName, setEmailName] = useState('');
  const [emailValue, setEmailValue] = useState('');
  const [emailError, setEmailError] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [honeypot, setHoneypot] = useState('');

  const panelRef = useRef<HTMLElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef('');
  const messagesRef = useRef<Msg[]>([]); // mirror of messages, so merges and unread checks see the latest list
  const openRef = useRef(false);
  // Turnstile: the site key is fetched lazily (first open with no conversation), never on mount. Tokens are single-use.
  const [conversation, setConversation] = useState(false);
  const [captchaSiteKey, setCaptchaSiteKey] = useState<string | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<TurnstileHandle>(null);
  const configRequested = useRef(false);
  const mounted = useRef(false);
  const panelId = useId();
  const inputId = useId();
  const nameId = useId();
  const emailId = useId();

  /** Merges the server's answer: new messages, the email prompt state. */
  const applyPayload = useCallback((data: Payload) => {
    if (data.messages && data.messages.length > 0) {
      const incoming = data.messages;
      lastIdRef.current = incoming[incoming.length - 1].id;
      const known = new Set(messagesRef.current.map((m) => m.id));
      const fresh = incoming.filter((m) => !known.has(m.id));
      if (fresh.length) {
        messagesRef.current = [...messagesRef.current, ...fresh];
        setMessages(messagesRef.current);
        if (openRef.current) {
          writeSeen(lastMessageId(messagesRef.current)); // the visitor can see it now
        } else {
          setUnread(hasUnseenReply(messagesRef.current, readSeen()));
        }
      }
    }
    if (typeof data.askEmail === 'boolean') setAskEmail(data.askEmail && !data.emailKnown);
    if (typeof data.ai === 'boolean') setAiChat(data.ai);
  }, []);

  /** Forgets the stored conversation (ended, or unknown to the server). */
  const resetConversation = useCallback(() => {
    clearStored();
    lastIdRef.current = '';
    messagesRef.current = [];
    setMessages([]);
    setUnread(false);
    setAskEmail(false);
    setAiChat(false);
    setEmailDone(false);
    setConversation(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Opening the panel clears the unread dot and marks everything shown as seen.
  useEffect(() => {
    openRef.current = open;
    if (open) {
      setUnread(false);
      writeSeen(lastMessageId(messagesRef.current));
      setConversation(readStored() !== null);
    }
  }, [open]);

  /** Fetches the CAPTCHA site key. One request at a time; a failed fetch clears the guard so the next open or send retries. */
  const loadCaptchaConfig = useCallback(() => {
    if (configRequested.current) return;
    configRequested.current = true;
    fetchConfig()
      .then((config) => {
        if (!mounted.current) return;
        setCaptchaSiteKey(config.turnstileSiteKey ?? null);
        setConfigLoaded(true);
      })
      .catch(() => {
        // Not loaded: the next open or send retries. Sends stay blocked until the config is known.
        configRequested.current = false;
      });
  }, []);

  // Lazy CAPTCHA config: only when the panel is open and there is no conversation yet. Never on page load.
  useEffect(() => {
    if (!open || conversation || readStored()) return;
    loadCaptchaConfig();
  }, [open, conversation, loadCaptchaConfig]);

  // Poll for the stored conversation: quickly while the panel is open, slowly while closed (for the unread dot).
  // Backs off after errors; stops on 403/404 (the conversation is gone).
  useEffect(() => {
    if (!open && !readStored()) return undefined;
    let cancelled = false;
    let timer: number | undefined;
    const base = open ? POLL_OPEN_MS : POLL_CLOSED_MS;
    const hiddenFloor = open ? POLL_OPEN_HIDDEN_MS : POLL_CLOSED_HIDDEN_MS;
    let delay = base;
    let busy = false; // one request at a time: a visibility poll never overlaps a scheduled one

    const tick = async () => {
      const stored = readStored();
      if (stored) {
        try {
          const data = await call<Payload>(pollPath(stored, lastIdRef.current), 'GET', undefined, pollHeaders(stored));
          if (cancelled) return;
          applyPayload(data);
          delay = base;
        } catch (err) {
          if (cancelled) return;
          const status = err instanceof ChatError ? err.status : 0;
          if (status === 403 || status === 404) {
            resetConversation();
            return; // nothing left to poll
          }
          delay = Math.min(delay * 2, POLL_BACKOFF_MAX_MS);
        }
      }
      if (!cancelled) timer = window.setTimeout(poll, document.hidden ? Math.max(delay, hiddenFloor) : delay);
    };

    const poll = async () => {
      if (busy || cancelled) return;
      busy = true;
      try {
        await tick();
      } finally {
        busy = false;
      }
    };

    // Back in the foreground: poll now instead of waiting out the hidden-tab interval.
    const onVisibilityChange = () => {
      if (document.hidden || cancelled || busy || !readStored()) return;
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
      void poll();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    void poll();
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [open, applyPayload, resetConversation]);

  // Focus the input when the panel opens; return focus to the launcher when it closes (not on first render).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      inputRef.current?.focus();
    } else if (wasOpen.current) {
      launcherRef.current?.focus();
    }
  }, [open]);

  // New messages are announced by the log's aria-live region; keep the newest in view.
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, askEmail, sending]);

  // Esc closes; Tab stays inside the panel (focus trap).
  function onPanelKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) return;
    const focusable = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([tabindex="-1"])'),
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !panelRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !panelRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  async function onSend(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    if (text.length > MESSAGE_MAX) {
      setError(`Please keep messages to ${MESSAGE_MAX} characters or fewer.`);
      return;
    }
    // A new conversation needs the security check first. The draft stays in the composer.
    if (!readStored()) {
      if (!configLoaded) {
        setError('Loading the security check. Please try again in a moment.');
        loadCaptchaConfig();
        return;
      }
      if (captchaSiteKey && !captchaToken) {
        setError('Please complete the security check.');
        return;
      }
    }
    setSending(true);
    setError('');
    setDraft('');
    try {
      const stored = readStored();
      if (!stored) {
        // Attribution is sent only when analytics is not opted out (getAttribution returns undefined then).
        const source = getAttribution();
        const data = await call<Payload & { id: string; token: string }>('/chat/start', 'POST', {
          text,
          hp: honeypot,
          ...(source ? { source } : {}),
          turnstileToken: captchaToken ?? undefined,
        });
        writeStored({ id: data.id, token: data.token });
        setConversation(true);
        applyPayload(data);
      } else {
        const data = await call<Payload>('/chat/send', 'POST', { id: stored.id, token: stored.token, text });
        applyPayload(data);
      }
    } catch (err) {
      const status = err instanceof ChatError ? err.status : 0;
      if (status === 403 || status === 404) {
        resetConversation();
        setError(ENDED_MESSAGE);
      } else {
        setError(err instanceof Error ? err.message : NETWORK_MESSAGE);
      }
      setDraft(text);
      if (!readStored()) {
        // Tokens are single-use: after a failed start, the next try needs a fresh check.
        setCaptchaToken(null);
        captchaRef.current?.reset();
      }
    } finally {
      setSending(false);
    }
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void onSend();
    }
  }

  async function onIdentify(event: FormEvent) {
    event.preventDefault();
    const stored = readStored();
    const email = emailValue.trim();
    if (!stored) return;
    if (!EMAIL_RE.test(email) || email.length > 254) {
      setEmailError('Enter an email address like name@example.com.');
      return;
    }
    setEmailSending(true);
    setEmailError('');
    try {
      await call<Payload>('/chat/identify', 'POST', {
        id: stored.id,
        token: stored.token,
        name: emailName.trim() || undefined,
        email,
      });
      setEmailDone(true);
      setAskEmail(false);
      setEmailValue('');
      setEmailName('');
    } catch (err) {
      const status = err instanceof ChatError ? err.status : 0;
      if (status === 403 || status === 404) resetConversation();
      setEmailError(err instanceof Error ? err.message : NETWORK_MESSAGE);
    } finally {
      setEmailSending(false);
    }
  }

  const closePanel = () => setOpen(false);

  // The booking pages (/book/ paths) are standalone: no chat launcher there.
  if (onBookPage) return null;

  return (
    <div className={styles.root}>
      {open && (
        <section
          id={panelId}
          ref={panelRef}
          className={styles.panel}
          role="dialog"
          aria-label="Chat with Trusted Tech Leader"
          onKeyDown={onPanelKeyDown}
        >
          <header className={styles.header}>
            <div>
              <p className={styles.title}>Chat with us</p>
              <p className={styles.subtitle}>Ask a question. We reply here, and by email if you leave an address.</p>
            </div>
            <button type="button" className={styles.close} onClick={closePanel} aria-label="Close chat">
              <span aria-hidden="true">×</span>
            </button>
          </header>

          <div ref={logRef} className={styles.log} role="log" aria-live="polite" aria-relevant="additions" aria-label="Messages">
            {messages.length === 0 && (
              <p className={styles.intro}>Type your question below. An automatic reply comes straight away, and we answer as soon as we can.</p>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                className={`${styles.msg} ${m.from === 'visitor' ? styles.msgVisitor : m.from === 'owner' ? styles.msgOwner : styles.msgBot}`}
              >
                <span className={styles.msgMeta}>
                  {FROM_LABEL[m.from]}
                  {timeLabel(m.at) ? ` · ${timeLabel(m.at)}` : ''}
                </span>
                <p className={styles.msgText}>{m.text}</p>
              </div>
            ))}
            {sending && (
              <div className={`${styles.msg} ${styles.msgBot}`} aria-hidden="true">
                <span className={styles.typing}>
                  <span />
                  <span />
                  <span />
                </span>
              </div>
            )}
          </div>
          {/* Always present so screen readers announce the typing state reliably. */}
          <div role="status" aria-live="polite" className="visually-hidden">
            {sending ? 'Assistant is typing…' : ''}
          </div>

          {askEmail && !emailDone && (
            <form className={styles.emailBox} onSubmit={onIdentify} noValidate>
              <p className={styles.emailTitle}>Leave your email so we can follow up</p>
              <label className={styles.label} htmlFor={nameId}>Name (optional)</label>
              <input
                id={nameId}
                className={styles.input}
                type="text"
                autoComplete="name"
                maxLength={100}
                value={emailName}
                onChange={(e) => setEmailName(e.target.value)}
              />
              <label className={styles.label} htmlFor={emailId}>Email</label>
              <input
                id={emailId}
                className={styles.input}
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                value={emailValue}
                onChange={(e) => setEmailValue(e.target.value)}
                aria-invalid={emailError ? true : undefined}
              />
              {emailError && <p className={styles.error} role="alert">{emailError}</p>}
              <button type="submit" className={styles.button} disabled={emailSending}>
                {emailSending ? 'Sending...' : 'Send email'}
              </button>
            </form>
          )}
          {emailDone && <p className={styles.thanks} role="status">Thanks. We have your email and will follow up there too.</p>}

          {error && <p className={styles.error} role="alert">{error}</p>}

          {!conversation && captchaSiteKey && (
            <Turnstile
              ref={captchaRef}
              siteKey={captchaSiteKey}
              onToken={setCaptchaToken}
              className={styles.captcha}
            />
          )}

          <form className={styles.composer} onSubmit={onSend}>
            <input
              className={styles.hp}
              type="text"
              name="hp"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
            <label className={styles.visuallyHidden} htmlFor={inputId}>Your message</label>
            <textarea
              id={inputId}
              ref={inputRef}
              className={styles.textarea}
              rows={2}
              maxLength={MESSAGE_MAX}
              placeholder="Type your message"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onComposerKeyDown}
            />
            <button type="submit" className={styles.button} disabled={sending || draft.trim() === ''}>
              {sending ? 'Sending' : 'Send'}
            </button>
          </form>
          {aiChat && (
            <p className={styles.disclosure}>
              You’re chatting with an AI assistant. Messages are processed by Google Gemini, and we keep your chat so we can follow up.
            </p>
          )}
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        className={styles.launcher}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={open ? 'Close chat' : unread ? 'Open chat, new reply' : 'Chat with us'}
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" />
        </svg>
        <span className={styles.launcherLabel} aria-hidden="true">{open ? 'Close' : 'Chat'}</span>
        {unread && !open && <span className={styles.badge} aria-hidden="true" />}
      </button>
    </div>
  );
}
