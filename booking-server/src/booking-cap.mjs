const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Global cap on NEW bookings across all clients: a rolling hour and a rolling 24 hours.
 * In memory, so it resets on restart. reserve() checks and records in one synchronous step, so
 * concurrent requests cannot overshoot. A caller that fails to create the booking calls release().
 * @param {{ maxPerHour: number, maxPerDay: number, now?: () => number }} options
 */
export function createBookingCap({ maxPerHour, maxPerDay, now = () => Date.now() }) {
  /** @type {{ at: number }[]} */
  let entries = [];
  let tripped = false;

  /**
   * Milliseconds until one entry leaves a window that holds `max` entries (the oldest one that must go).
   * @param {{ at: number }[]} live entries inside the window
   * @param {number} windowMs
   * @param {number} max
   * @param {number} t
   */
  function waitMs(live, windowMs, max, t) {
    const sorted = live.map((e) => e.at).sort((a, b) => a - b);
    return sorted[sorted.length - max] + windowMs - t;
  }

  return {
    /**
     * Reserves one slot. When allowed, the caller must call release() if the booking was not created.
     * When refused, `firstTrip` is true only for the first refusal since the cap last had room,
     * so the caller can alert once.
     * @returns {{ allowed: true, release: () => void } | { allowed: false, retryAfterSeconds: number, firstTrip: boolean, window: 'hour' | 'day', max: number }}
     */
    reserve() {
      const t = now();
      entries = entries.filter((e) => t - e.at < DAY_MS);
      const hourly = entries.filter((e) => t - e.at < HOUR_MS);

      /** @type {{ waitMs: number, window: 'hour' | 'day', max: number }[]} */
      const blocked = [];
      if (hourly.length >= maxPerHour) blocked.push({ waitMs: waitMs(hourly, HOUR_MS, maxPerHour, t), window: 'hour', max: maxPerHour });
      if (entries.length >= maxPerDay) blocked.push({ waitMs: waitMs(entries, DAY_MS, maxPerDay, t), window: 'day', max: maxPerDay });

      if (blocked.length) {
        // Retry when both windows have room, so the longest wait wins.
        const worst = blocked.reduce((a, b) => (b.waitMs > a.waitMs ? b : a));
        const firstTrip = !tripped;
        tripped = true;
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(worst.waitMs / 1000)),
          firstTrip,
          window: worst.window,
          max: worst.max,
        };
      }

      tripped = false;
      const entry = { at: t };
      entries.push(entry);
      return {
        allowed: true,
        release() {
          entries = entries.filter((e) => e !== entry);
        },
      };
    },
  };
}
