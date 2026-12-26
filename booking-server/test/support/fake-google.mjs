/**
 * In-memory stand-in for the google client used by bookings and reminders. Tests only.
 * It mirrors the subset of semantics the service relies on:
 * - listEvents filters by private extended properties, time overlap, and hides cancelled events unless showDeleted.
 * - patchEvent merges private extended properties (as Google does) and replaces other top-level keys.
 */
export function createFakeGoogle({ calendarId = 'owner@example.com', busy = [] } = {}) {
  /** @type {Map<string, any>} */
  const events = new Map();
  let seq = 0;
  const calls = [];
  const clone = (x) => JSON.parse(JSON.stringify(x));

  const startOf = (e) => Date.parse(e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T00:00:00Z` : ''));
  const endOf = (e) => Date.parse(e.end?.dateTime ?? (e.end?.date ? `${e.end.date}T00:00:00Z` : ''));
  const matchesProps = (e, filters = []) =>
    filters.every((f) => {
      const i = f.indexOf('=');
      return e.extendedProperties?.private?.[f.slice(0, i)] === f.slice(i + 1);
    });

  return {
    calls,
    events,
    busy,
    async freeBusy(ids, timeMin, timeMax) {
      calls.push({ op: 'freeBusy', ids });
      return busy.filter((b) => b.end > timeMin && b.start < timeMax).map((b) => ({ ...b }));
    },
    async listEvents({ timeMin, timeMax, privateExtendedProperty, showDeleted } = {}) {
      calls.push({ op: 'listEvents', timeMin, timeMax, privateExtendedProperty, showDeleted });
      return [...events.values()]
        .filter((e) => showDeleted || e.status !== 'cancelled')
        .filter((e) => !timeMin || endOf(e) > Date.parse(timeMin))
        .filter((e) => !timeMax || startOf(e) < Date.parse(timeMax))
        .filter((e) => matchesProps(e, privateExtendedProperty))
        .map(clone);
    },
    async getEvent(_cal, id) {
      const e = events.get(id);
      if (!e) throw Object.assign(new Error('Google GET failed: HTTP 404 notFound'), { upstreamStatus: 404 });
      return clone(e);
    },
    async insertEvent(_cal, body, opts = {}) {
      seq += 1;
      const id = `evt${seq}`;
      const event = {
        ...clone(body),
        id,
        status: 'confirmed',
        hangoutLink: `https://meet.google.com/fake-${seq}`,
      };
      events.set(id, event);
      calls.push({ op: 'insertEvent', body: clone(body), opts });
      return clone(event);
    },
    async patchEvent(_cal, id, patch, opts = {}) {
      const e = events.get(id);
      if (!e) throw new Error('not found');
      const { extendedProperties, ...rest } = patch;
      const merged = {
        ...e,
        ...rest,
        extendedProperties: {
          private: { ...(e.extendedProperties?.private ?? {}), ...(extendedProperties?.private ?? {}) },
        },
      };
      events.set(id, merged);
      calls.push({ op: 'patchEvent', id, patch: clone(patch), opts });
      return clone(merged);
    },
    async deleteEvent(_cal, id) {
      events.delete(id);
      calls.push({ op: 'deleteEvent', id });
    },
    async getCalendar(id) {
      return { id: id === 'primary' ? calendarId : id };
    },
    async verifyAuth() {
      return true;
    },
  };
}

/** Recording email/slack doubles. */
export function createFakeEmail({ configured = true, failAll = false } = {}) {
  const sent = [];
  return {
    configured,
    sent,
    failAll,
    async send(msg) {
      if (this.failAll) throw new Error('Resend responded with HTTP 500');
      sent.push(msg);
      return { ok: true };
    },
  };
}

export function createFakeSlack({ configured = true, failAll = false } = {}) {
  const sent = [];
  return {
    configured,
    sent,
    failAll,
    async send(payload) {
      if (this.failAll) throw new Error('Slack responded with HTTP 500');
      sent.push(payload);
      return { ok: true };
    },
  };
}

/** Logger that records lines instead of printing. */
export function createCapturingLog() {
  const lines = [];
  const make = () => {
    const out = (level) => (msg, meta) => lines.push({ level, msg, meta });
    return { debug: out('debug'), info: out('info'), warn: out('warn'), error: out('error') };
  };
  return { ...make(), lines };
}
