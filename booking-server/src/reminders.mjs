import { notificationData } from './bookings.mjs';
import { renderOwnerEmail, renderSlack, renderVisitorEmail } from './templates.mjs';
import { ownerRecipients } from './config.mjs';
import { errorText } from './logger.mjs';

const HOUR_MS = 3_600_000;
const LOOKAHEAD_MS = 25 * HOUR_MS;
/** Consecutive visitor-email failures before a reminder is abandoned. */
export const MAX_VISITOR_ATTEMPTS = 5;
/** Flag value meaning "gave up" (not sent). Treated as done. */
export const GAVE_UP = 'x';

/** A reminder flag is done when it is "1" (sent) or "x" (abandoned). @param {string | undefined} value */
const isDone = (value) => value === '1' || value === GAVE_UP;

/**
 * Interval job that sends reminders for upcoming bookings, in either storage mode.
 * Flags live on the booking (ttlReminder24, ttlReminder1, ttlSlack1, ttlOwnerEmail1, ttlFail24, ttlFail1).
 * A flag is written only after its send succeeded, so failures are retried on the next run.
 * Email and Slack are optional and independent of each other. Never throws.
 * @param {{
 *   config: ReturnType<typeof import('./config.mjs').parseConfig>,
 *   store: any,
 *   email: { configured: boolean, send: (msg: any) => Promise<unknown> },
 *   slack: { configured: boolean, send: (payload: any) => Promise<unknown> },
 *   log: ReturnType<typeof import('./logger.mjs').createLogger>,
 *   now?: () => number
 * }} deps
 */
export function createReminderJob({ config, store, email, slack, log, now = () => Date.now() }) {
  const intervalMs = config.reminders.intervalMinutes * 60_000;
  const ownerEmail = (() => { const r = ownerRecipients(config); return r.length > 1 ? r : (r[0] ?? ''); })();
  const ownerTimezone = config.owner.timezone;
  const ownerLocalTimezone = config.owner.localTimezone;
  const ownerName = config.owner.name;
  let timer = null;
  let running = false;

  /**
   * Processes one booking. Each reminder is attempted independently.
   * @param {any} booking normalized booking (see store-file.mjs)
   * @param {number} nowMs
   */
  async function processBooking(snapshot, nowMs) {
    // Re-read before any send: the booking may have been cancelled or moved since the listing.
    const booking = await store.findById(snapshot.id);
    if (!booking || booking.status === 'cancelled' || booking.startMs !== snapshot.startMs) return;
    const startMs = booking.startMs;
    if (!Number.isFinite(startMs) || startMs <= nowMs) return;
    const remaining = startMs - nowMs;
    const flags = booking.flags ?? {};
    const data = notificationData(booking, { ownerTimezone, ownerLocalTimezone, ownerName });
    /** @type {Record<string, string>} */
    const changes = {};

    /**
     * Sends one reminder and records the outcome in `changes`.
     * Visitor reminders (failKey set) give up after MAX_VISITOR_ATTEMPTS consecutive failures:
     * the flag becomes "x" and the error is logged once.
     * @param {string} label @param {() => Promise<unknown>} send @param {string} flag @param {string} [failKey]
     */
    const attempt = async (label, send, flag, failKey) => {
      try {
        await send();
        changes[flag] = '1';
      } catch (err) {
        if (!failKey) {
          log.error(`${label} failed; will retry on the next run`, errorText(err));
          return;
        }
        const failures = Number(flags[failKey] ?? 0) + 1;
        if (failures >= MAX_VISITOR_ATTEMPTS) {
          changes[flag] = GAVE_UP;
          changes[failKey] = String(failures);
          log.error(`${label} failed ${failures} times in a row; giving up on this reminder`, errorText(err));
        } else {
          changes[failKey] = String(failures);
          log.error(`${label} failed (attempt ${failures} of ${MAX_VISITOR_ATTEMPTS}); will retry on the next run`, errorText(err));
        }
      }
    };

    if (remaining <= 24 * HOUR_MS && !isDone(flags.ttlReminder24)) {
      if (remaining > HOUR_MS && email.configured && data.email) {
        await attempt('Visitor 24h reminder', () => email.send({
          to: data.email,
          ...renderVisitorEmail('reminder24', data),
          replyTo: config.owner.email || undefined,
        }), 'ttlReminder24', 'ttlFail24');
      } else {
        // Too late, or nothing to send: mark it so it is never sent later.
        changes.ttlReminder24 = '1';
      }
    }

    if (remaining <= HOUR_MS) {
      if (!isDone(flags.ttlReminder1)) {
        if (email.configured && data.email) {
          await attempt('Visitor 1h reminder', () => email.send({
            to: data.email,
            ...renderVisitorEmail('reminder1', data),
            replyTo: config.owner.email || undefined,
          }), 'ttlReminder1', 'ttlFail1');
        } else {
          changes.ttlReminder1 = '1';
        }
      }
      // Owner pings are independent of the visitor email, so a failing visitor address cannot block them.
      if (slack.configured && flags.ttlSlack1 !== '1') {
        await attempt('Owner Slack 1h ping', () => slack.send(renderSlack('reminder1', data)), 'ttlSlack1');
      }
      if (email.configured && ownerEmail && flags.ttlOwnerEmail1 !== '1') {
        await attempt('Owner 1h reminder email', () => email.send({
          to: ownerEmail,
          ...renderOwnerEmail('reminder1', data),
          replyTo: data.email || undefined,
        }), 'ttlOwnerEmail1');
      }
    }

    if (Object.keys(changes).length) {
      try {
        // Only the changed flags are written, under the store's lock, and only if the booking
        // is still confirmed at the same start. Returns null (nothing written) otherwise.
        const written = await store.updateFlags(booking.id, changes, { expectStartMs: booking.startMs });
        if (!written) log.info('Reminder progress not saved: booking changed meanwhile', { id: booking.id });
      } catch (err) {
        log.error('Could not save reminder progress; some reminders may repeat', errorText(err));
      }
    }
  }

  /** One pass over bookings starting in the next 25 hours. */
  async function runOnce() {
    if (running) return { skipped: true };
    running = true;
    try {
      const nowMs = now();
      const bookings = await store.listUpcoming(nowMs, nowMs + LOOKAHEAD_MS);
      for (const booking of bookings) {
        if (booking.status === 'cancelled') continue;
        try {
          await processBooking(booking, nowMs);
        } catch (err) {
          log.error('Reminder processing failed for one booking', errorText(err));
        }
      }
      return { processed: bookings.length };
    } catch (err) {
      log.error('Reminder run failed', errorText(err));
      return { error: true };
    } finally {
      running = false;
    }
  }

  return {
    runOnce,
    start() {
      if (timer) return;
      timer = setInterval(() => {
        runOnce();
      }, intervalMs);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
