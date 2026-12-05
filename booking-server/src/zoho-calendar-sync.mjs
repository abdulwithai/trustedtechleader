import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { renameWithRetry } from './store-file.mjs';
import { errorText } from './logger.mjs';

/**
 * Booking hook (see bookings.mjs, BookingHook typedef) that mirrors bookings into Zoho Calendar.
 * Keeps `${dataDir}/zoho-calendar.json` = { [bookingId]: { uid, etag, endMs? } } so later changes can update or delete
 * the same event. Never throws: every failure is logged without personal data.
 *
 * - Calls for one booking run one after another (a cancel that arrives while create is in flight waits for it).
 * - An update or delete that fails for another reason than a missing scope or event reads the event's current etag
 *   and tries once more.
 * - Entries whose event ended more than 30 days ago are pruned on each write. Entries from before endMs was stored
 *   have no endMs and are kept.
 * - ZOHO_MEETING_LINKS: bookings.mjs calls createNow(bookingId, data) before it sends the emails. That creates the
 *   event (with a Zoho Meeting) and returns its meetLink. While that create is in flight, the onBooked that follows
 *   skips the booking. If createNow fails definitively (HTTP error, auth, thrown error), nothing was created, so the
 *   normal create runs (in onBooked, or right away if onBooked already passed). A timeout in bookings.mjs is ambiguous:
 *   the create may still succeed, so it is never retried while in flight, and a late success is recorded in the mapping.
 *   enableMeetingLinks() makes later reschedule and cancel writes keep the same conference setting.
 */
export const SYNC_FILE_NAME = 'zoho-calendar.json';
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const DAY_MS = 86_400_000;
const PRUNE_AFTER_MS = 30 * DAY_MS;
// A meeting state older than this belongs to a booking flow that exited before its hooks ran. Swept, never recreated.
const MEETING_STATE_TTL_MS = 60 * 60_000;

/**
 * @param {{
 *   calendar: ReturnType<typeof import('./zoho-calendar.mjs').createZohoCalendar>,
 *   dataDir: string,
 *   log: { warn: Function, error: Function, info: Function },
 *   now?: () => number,
 *   meetingLinks?: boolean
 * }} options
 */
export function createZohoCalendarSync({ calendar, dataDir, log, now = Date.now, meetingLinks = false }) {
  const file = join(dataDir, SYNC_FILE_NAME);
  /** @type {Record<string, { uid: string, etag: string, endMs?: number }> | null} */
  let map = null;
  let queue = Promise.resolve();
  /** @type {Map<string, Promise<void>>} */
  const chains = new Map();
  let meetingMode = meetingLinks;
  /**
   * ZOHO_MEETING_LINKS state per booking: 'pending' while createNow's create is in flight, 'skipped' when onBooked
   * came while it was in flight (so onBooked did nothing), 'done' when the create succeeded before onBooked came.
   * `at` is when the state was set; createNow and onBooked drop states older than MEETING_STATE_TTL_MS.
   * @type {Map<string, { state: 'pending' | 'skipped' | 'done', at: number }>}
   */
  const meeting = new Map();
  /** @param {string} bookingId @param {'pending' | 'skipped' | 'done'} state */
  const setMeeting = (bookingId, state) => meeting.set(bookingId, { state, at: now() });
  /** Cheap sweep, run on createNow and onBooked: drops meeting states that were never followed up. */
  function sweepMeeting() {
    const cutoff = now() - MEETING_STATE_TTL_MS;
    for (const [bookingId, entry] of meeting) {
      if (entry.at < cutoff) meeting.delete(bookingId);
    }
  }

  /** Options for calendar writes: { meetingLinks: true } only in meeting mode, otherwise the options as given. */
  const zohoOpts = (/** @type {object | undefined} */ extra) => (meetingMode ? { ...extra, meetingLinks: true } : extra);

  /** Reads the mapping once. A corrupt file is moved aside (not overwritten) and the mapping starts empty. */
  async function load() {
    if (map) return map;
    try {
      const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
      map = sanitize(parsed);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        map = {};
      } else {
        const aside = `${file}.corrupt-${now()}`;
        await fs.rename(file, aside).catch(() => {});
        log.error('Zoho Calendar mapping file is unreadable; moved aside and starting empty', errorText(err));
        map = {};
      }
    }
    return map;
  }

  /** @param {any} parsed */
  function sanitize(parsed) {
    /** @type {Record<string, { uid: string, etag: string, endMs?: number }>} */
    const clean = {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return clean;
    for (const [id, entry] of Object.entries(parsed)) {
      if (typeof entry?.uid === 'string' && entry.uid && entry.etag !== undefined && entry.etag !== null) {
        clean[id] = { uid: entry.uid, etag: String(entry.etag), ...(Number.isFinite(entry.endMs) ? { endMs: entry.endMs } : {}) };
      }
    }
    return clean;
  }

  /** Drops entries whose event ended more than PRUNE_AFTER_MS ago. Entries without endMs are kept. */
  function prune(data) {
    const cutoff = now() - PRUNE_AFTER_MS;
    for (const [id, entry] of Object.entries(data)) {
      if (Number.isFinite(entry.endMs) && entry.endMs < cutoff) delete data[id];
    }
    return data;
  }

  /** Writes to a temp file (owner-only), fsyncs, then renames over the real file. */
  async function persist(data) {
    await fs.mkdir(dataDir, { recursive: true, mode: DIR_MODE });
    const body = `${JSON.stringify(data, null, 2)}\n`;
    const tmp = join(dataDir, `${SYNC_FILE_NAME}.${process.pid}.${now()}.${randomUUID()}.tmp`);
    try {
      const handle = await fs.open(tmp, 'w', FILE_MODE);
      try {
        await handle.writeFile(body, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await renameWithRetry(tmp, file);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  }

  /** Serializes mapping writes. Copy-on-write: memory changes only after the file is saved. */
  function mutate(change) {
    const run = queue.then(async () => {
      const current = await load();
      const draft = change({ ...current });
      await persist(draft);
      map = draft;
    });
    queue = run.catch(() => {});
    return run;
  }

  const getEntry = async (/** @type {string} */ id) => (await load())[id] ?? null;
  const setEntry = (/** @type {string} */ id, /** @type {{ uid: string, etag: string, endMs?: number }} */ entry) =>
    mutate((draft) => prune({ ...draft, [id]: entry }));
  const removeEntry = (/** @type {string} */ id) =>
    mutate((draft) => {
      delete draft[id];
      return prune(draft);
    });

  /** Mapping entry for a Zoho event ref and the booking data it was written from. */
  const entryFor = (/** @type {{ uid: string, etag: string }} */ ref, /** @type {any} */ data) => ({
    uid: ref.uid,
    etag: ref.etag,
    ...(Number.isFinite(data?.endMs) ? { endMs: data.endMs } : {}),
  });

  /**
   * Creates the event and records it. Returns what the calendar returned (meetLink only in meeting mode).
   * A failed mapping write does not throw: the event already exists, so a retry would duplicate it. The failure is
   * logged by code only, and the caller's meeting state stays as it is (so onBooked does not create again).
   * @param {string} id @param {any} data @param {object | undefined} [opts]
   */
  async function createFor(id, data, opts) {
    const created = await calendar.createEvent(data, opts);
    try {
      await setEntry(id, entryFor(created, data));
    } catch (err) {
      log.error(`Zoho Calendar: event created for booking ${id} but the mapping could not be saved (${err?.code ?? 'unknown'}); not re-creating it`);
    }
    return created;
  }

  /**
   * Runs one Zoho write with the stored etag. If it fails for another reason than a missing scope or a missing
   * event, reads the event's current etag and tries once more. If that read fails, the original error is kept
   * (a 404 from the read is passed on, so the caller can treat the event as gone).
   * @template T
   * @param {string} uid @param {string} etag @param {(etag: string) => Promise<T>} write
   * @returns {Promise<T>}
   */
  async function withFreshEtag(uid, etag, write) {
    try {
      return await write(etag);
    } catch (err) {
      if (err?.code === 'zoho_scope_missing' || err?.status === 404) throw err;
      let fresh;
      try {
        fresh = await calendar.getEvent(uid);
      } catch (readErr) {
        throw readErr?.status === 404 ? readErr : err;
      }
      return write(fresh.etag);
    }
  }

  /** Runs tasks for one booking strictly one after another. Tasks in this file never reject. */
  function perBooking(/** @type {string} */ bookingId, /** @type {() => Promise<void>} */ task) {
    const next = (chains.get(bookingId) ?? Promise.resolve()).then(task);
    const tail = next.catch(() => {});
    chains.set(bookingId, tail);
    tail.then(() => {
      if (chains.get(bookingId) === tail) chains.delete(bookingId);
    });
    return next;
  }

  return {
    /** Turns on meeting mode: later reschedule and cancel writes send conference "zmeeting" too. */
    enableMeetingLinks() {
      meetingMode = true;
    },

    /**
     * Creates the booking's event now, with a Zoho Meeting, for ZOHO_MEETING_LINKS. Rejects on failure (the caller
     * falls back to MEETING_LINK). A late success is still recorded in the mapping. A definite failure frees the
     * booking for the normal create: onBooked does it, or this does it at once if onBooked already passed.
     * @param {string} bookingId @param {any} data
     * @returns {Promise<{ meetLink: string | null }>}
     */
    createNow(bookingId, data) {
      sweepMeeting();
      setMeeting(bookingId, 'pending');
      return perBooking(bookingId, async () => {
        let created;
        try {
          // The Zoho link is not known yet, so the event must not carry the MEETING_LINK fallback as its url.
          created = await createFor(bookingId, { ...data, meetLink: null }, { meetingLinks: true });
        } catch (err) {
          const before = meeting.get(bookingId)?.state;
          meeting.delete(bookingId);
          if (before === 'skipped') {
            // onBooked already passed this booking by. The failed create made no event, so create it now.
            try {
              await createFor(bookingId, data, zohoOpts());
              log.info(`Zoho Calendar: meeting create failed for booking ${bookingId}; created the event without a meeting on retry`);
            } catch (retryErr) {
              log.warn(`Zoho Calendar: retry after a failed meeting create failed for booking ${bookingId} (${errorText(retryErr)})`);
            }
          }
          throw err;
        }
        if (meeting.get(bookingId)?.state === 'skipped') meeting.delete(bookingId);
        else setMeeting(bookingId, 'done');
        return { meetLink: created.meetLink ?? null };
      });
    },

    /** @param {string} bookingId @param {any} data */
    onBooked(bookingId, data) {
      sweepMeeting();
      const state = meeting.get(bookingId)?.state;
      if (state === 'done') {
        meeting.delete(bookingId);
        return undefined;
      }
      if (state === 'pending') {
        setMeeting(bookingId, 'skipped');
        return undefined;
      }
      return perBooking(bookingId, async () => {
        try {
          await createFor(bookingId, data, zohoOpts());
        } catch (err) {
          log.warn(`Zoho Calendar: could not create the event for booking ${bookingId} (${errorText(err)})`);
        }
      });
    },

    /** @param {string} bookingId @param {any} data */
    onRescheduled(bookingId, data) {
      return perBooking(bookingId, async () => {
        try {
          const existing = await getEntry(bookingId);
          if (!existing) {
            await createFor(bookingId, data, zohoOpts());
            return;
          }
          try {
            const updated = await withFreshEtag(existing.uid, existing.etag, (etag) =>
              calendar.updateEvent(existing.uid, etag, data, zohoOpts()),
            );
            await setEntry(bookingId, entryFor(updated, data));
          } catch (err) {
            if (err?.code === 'zoho_scope_missing') {
              log.warn(`Zoho token lacks ${err.scope}; created a new event for rescheduled booking ${bookingId}. The old Zoho event may remain.`);
              await createFor(bookingId, data, zohoOpts());
            } else if (err?.status === 404) {
              log.warn(`Zoho event for booking ${bookingId} no longer exists; created a new one`);
              await createFor(bookingId, data, zohoOpts());
            } else {
              log.warn(`Zoho Calendar: could not update the event for booking ${bookingId} (${errorText(err)})`);
            }
          }
        } catch (err) {
          log.warn(`Zoho Calendar: reschedule sync failed for booking ${bookingId} (${errorText(err)})`);
        }
      });
    },

    /** @param {string} bookingId @param {any} data */
    onCancelled(bookingId, data) {
      return perBooking(bookingId, async () => {
        try {
          const existing = await getEntry(bookingId);
          if (!existing) return;
          try {
            await withFreshEtag(existing.uid, existing.etag, (etag) => calendar.deleteEvent(existing.uid, etag));
            await removeEntry(bookingId);
            return;
          } catch (err) {
            if (err?.status === 404) {
              await removeEntry(bookingId);
              return;
            }
            if (err?.code !== 'zoho_scope_missing') {
              log.warn(`Zoho Calendar: could not delete the event for booking ${bookingId} (${errorText(err)})`);
              return;
            }
            log.warn(`Zoho token lacks ${err.scope}; marking the Zoho event for booking ${bookingId} CANCELLED instead of deleting it`);
          }
          try {
            const updated = await withFreshEtag(existing.uid, existing.etag, (etag) =>
              calendar.updateEvent(existing.uid, etag, data, zohoOpts({ cancelled: true })),
            );
            await setEntry(bookingId, entryFor(updated, data));
          } catch (err) {
            log.warn(`Zoho Calendar: could not mark the event for booking ${bookingId} CANCELLED (${errorText(err)}). It may still show as busy in Zoho.`);
          }
        } catch (err) {
          log.warn(`Zoho Calendar: cancel sync failed for booking ${bookingId} (${errorText(err)})`);
        }
      });
    },
  };
}
