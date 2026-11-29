import { eventStartMs, eventToData, visitorOf } from './events.mjs';
import { renderSlack, renderVisitorEmail } from './templates.mjs';
import { errorText } from './logger.mjs';

const HOUR_MS = 3_600_000;
const LOOKAHEAD_MS = 25 * HOUR_MS;

/**
 * Interval job that sends the 24h and 1h reminders. Progress is stored as event flags
 * (ttlReminder24 / ttlReminder1), so a restart never double-sends.
 * @param {{
 *   config: ReturnType<typeof import('./config.mjs').parseConfig>,
 *   google: ReturnType<typeof import('./google.mjs').createGoogleClient>,
 *   email: ReturnType<typeof import('./notify-email.mjs').createEmailNotifier>,
 *   slack: ReturnType<typeof import('./notify-slack.mjs').createSlackNotifier>,
 *   log: ReturnType<typeof import('./logger.mjs').createLogger>,
 *   now?: () => number
 * }} deps
 */
export function createReminderJob({ config, google, email, slack, log, now = () => Date.now() }) {
  const calendarId = config.google.bookingCalendarId;
  const intervalMs = config.reminders.intervalMinutes * 60_000;
  let timer = null;
  let running = false;

  /**
   * @param {any} event
   * @param {Record<string, string>} props
   */
  async function patchFlags(event, props) {
    await google.patchEvent(calendarId, event.id, { extendedProperties: { private: props } }, { sendUpdates: 'none' });
  }

  /** One pass over bookings starting in the next 25 hours. Never throws. */
  async function runOnce() {
    if (running) return { skipped: true };
    running = true;
    let sent = 0;
    try {
      const nowMs = now();
      const events = await google.listEvents({
        calendarId,
        timeMin: new Date(nowMs).toISOString(),
        timeMax: new Date(nowMs + LOOKAHEAD_MS).toISOString(),
        singleEvents: true,
        privateExtendedProperty: ['ttlBooking=1'],
      });
      for (const event of events) {
        if (event.status === 'cancelled') continue;
        const startMs = eventStartMs(event);
        if (!Number.isFinite(startMs) || startMs <= nowMs) continue;
        const remaining = startMs - nowMs;
        const props = { ...(event.extendedProperties?.private ?? {}) };
        const visitor = visitorOf(event);
        try {
          if (remaining <= HOUR_MS && props.ttlReminder1 !== '1') {
            const data = eventToData(event, { ownerTimezone: config.owner.timezone, ownerName: config.owner.name });
            if (visitor?.email) {
              await email.send({
                to: visitor.email,
                ...renderVisitorEmail('reminder1', data),
                replyTo: config.owner.email || undefined,
              });
            }
            // Mark the 24h reminder as done too, so a late run never sends it after the 1h one.
            await patchFlags(event, { ...props, ttlReminder1: '1', ttlReminder24: '1' });
            sent += 1;
            if (slack.configured) {
              try {
                await slack.send(renderSlack('reminder1', data));
              } catch (err) {
                log.error('Owner Slack reminder failed', errorText(err));
              }
            }
          } else if (remaining <= 24 * HOUR_MS && props.ttlReminder24 !== '1') {
            const data = eventToData(event, { ownerTimezone: config.owner.timezone, ownerName: config.owner.name });
            if (visitor?.email) {
              await email.send({
                to: visitor.email,
                ...renderVisitorEmail('reminder24', data),
                replyTo: config.owner.email || undefined,
              });
            }
            await patchFlags(event, { ...props, ttlReminder24: '1' });
            sent += 1;
          }
        } catch (err) {
          // Flags are only written after a successful send, so the next run retries.
          log.error('Reminder failed; will retry on next run', errorText(err));
        }
      }
      if (sent) log.info(`Reminders sent: ${sent}`);
      return { sent };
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
