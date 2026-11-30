import { errorText } from './logger.mjs';

const SIX_HOURS_MS = 6 * 3_600_000;

/**
 * Periodically verifies that the Google refresh token still works. A failure is logged and,
 * when Slack is configured, posted to the owner. The last result is exposed on /health.
 * @param {{
 *   google: { verifyAuth: () => Promise<boolean> } | null,
 *   slack: { configured: boolean, send: (payload: unknown) => Promise<unknown> },
 *   log: ReturnType<typeof import('./logger.mjs').createLogger>,
 *   intervalMs?: number
 * }} deps
 */
export function createAuthMonitor({ google, slack, log, intervalMs = SIX_HOURS_MS }) {
  /** @type {'ok' | 'error' | 'unknown'} */
  let status = 'unknown';
  let timer = null;

  async function check() {
    if (!google) return status;
    try {
      await google.verifyAuth();
      status = 'ok';
      log.info('Google token check: ok');
    } catch (err) {
      status = 'error';
      log.error('Google token check failed; the booking calendar may be disconnected', errorText(err));
      if (slack.configured) {
        const text = 'Booking calendar disconnected. Re-run `npm run auth` in booking-server and update GOOGLE_REFRESH_TOKEN.';
        try {
          await slack.send({
            text,
            blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `:warning: *${text}*` } }],
          });
        } catch (slackErr) {
          log.error('Could not send the calendar disconnection alert to Slack', errorText(slackErr));
        }
      }
    }
    return status;
  }

  return {
    check,
    status: () => (google ? status : 'unknown'),
    start() {
      if (timer || !google) return;
      timer = setInterval(() => {
        check();
      }, intervalMs);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
