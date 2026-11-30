/**
 * TrustedTechLeader discovery call reminders (Google Apps Script, V8).
 *
 * Runs in the owner's Google account on a 15-minute timer. Emails the customer a
 * reminder about 24 hours and about 1 hour before a discovery call that was
 * booked through the TrustedTechLeader booking page.
 *
 * Filters. An event is touched only if ALL of these pass:
 *   1. Calendar query: private extended property ttlBooking=1 (set by the
 *      booking server; the owner's other meetings never carry it).
 *   2. Local check: ttlBooking === '1' and summary starts with "Discovery call:".
 *   3. Not cancelled, has a start time, and has a customer attendee whose email
 *      equals ttlEmail (set by the booking server). That customer has not declined.
 *
 * Timing rule (kept simple on purpose). The "reference" time is when the current
 * start time became known:
 *   - Never rescheduled: the event's created time.
 *   - Start changed, or first seen after a move: the time this script saw the change.
 * The 24h reminder needs the reference to be more than 26h before the call.
 * The 1h reminder needs the reference to be more than 2h before the call.
 * The reference is stored as ttlGasSeen, and the start it applies to as ttlGasSeenStart.
 * Every booking event from now to TRACK_DAYS ahead is tracked on each run (every 15
 * minutes), so a move is noticed long before its reminder window opens.
 *
 * Each reminder is sent at most once per start time. The flag ttlGasRem24 or
 * ttlGasRem1 holds the call start in ms. A reschedule therefore allows a new reminder.
 * The flag is written before sending and cleared again if sending fails.
 *
 * Sending uses MailApp (Google's servers, no third-party service).
 */
const CALENDAR_ID = 'primary';        // Or the booking calendar ID (Calendar settings > Integrate calendar)
const DRY_RUN = false;                // true = log only, send nothing and write nothing
const SITE_NAME = 'TrustedTechLeader';
const REPLY_TO = 'hello@trustedtechleader.com';
const MANAGE_HOST = 'trustedtechleader.com';  // Manage links must be on this host or a subdomain
const FALLBACK_TZ = 'America/New_York';
const SUMMARY_PREFIX = 'Discovery call:';
const HOUR_MS = 60 * 60 * 1000;
const NAME_MAX = 40;
const TRACK_DAYS = 45;                // Booking events this many days ahead are tracked for moves

/** Trigger target. Sends real emails unless DRY_RUN is true. */
function sendTtlReminders() {
  runReminders_(DRY_RUN);
}

/** Logs the reminders that would be sent on this run. Sends nothing, writes nothing. */
function previewNextReminders() {
  runReminders_(true);
}

/** Creates a 15-minute trigger for sendTtlReminders, removing old copies first. */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendTtlReminders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendTtlReminders').timeBased().everyMinutes(15).create();
  console.log('Trigger installed: sendTtlReminders every 15 minutes.');
}

function runReminders_(dryRun) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    console.log('Another run is in progress. Skipping this run.');
    return;
  }
  try {
    const now = Date.now();
    const events = listBookingEvents_(now, now + TRACK_DAYS * 24 * HOUR_MS);
    console.log('Booking events in tracking window (next ' + TRACK_DAYS + ' days): ' +
      events.length + (dryRun ? ' (dry run)' : ''));
    events.forEach(function (ev) {
      try {
        handleEvent_(ev, now, dryRun);
      } catch (err) {
        console.log('Error on event ' + ev.id + ': ' + err);
      }
    });
  } finally {
    lock.releaseLock();
  }
}

function listBookingEvents_(fromMs, toMs) {
  const out = [];
  let pageToken = null;
  do {
    const opts = {
      timeMin: new Date(fromMs).toISOString(),
      timeMax: new Date(toMs).toISOString(),
      singleEvents: true,
      showDeleted: false,
      privateExtendedProperty: 'ttlBooking=1',
      orderBy: 'startTime',
      maxResults: 250
    };
    if (pageToken) opts.pageToken = pageToken;
    const res = Calendar.Events.list(CALENDAR_ID, opts);
    (res.items || []).forEach(function (ev) { out.push(ev); });
    pageToken = res.nextPageToken || null;
  } while (pageToken);
  return out;
}

function handleEvent_(ev, now, dryRun) {
  const priv = (ev.extendedProperties && ev.extendedProperties.private) || {};
  if (ev.status === 'cancelled') return;
  if (priv.ttlBooking !== '1') return;
  if (!String(ev.summary || '').startsWith(SUMMARY_PREFIX)) return;
  if (!ev.start || !ev.start.dateTime) return;

  const start = new Date(ev.start.dateTime).getTime();
  const startKey = String(start);
  const untilMs = start - now;

  const customer = findCustomer_(ev, priv);
  if (!customer) {
    console.log('Skip ' + ev.id + ': no attendee matches the booking email.');
    return;
  }
  if (customer.responseStatus === 'declined') {
    console.log('Skip ' + ev.id + ': customer declined.');
    return;
  }

  // Record the start of every tracked booking, so a move is seen within 15 minutes.
  const reference = trackStart_(ev, priv, start, now, dryRun);

  if (untilMs <= 0) return; // Never send after the start time

  const due = [];
  if (untilMs > 2 * HOUR_MS && untilMs <= 24 * HOUR_MS &&
      start - reference > 26 * HOUR_MS && priv.ttlGasRem24 !== startKey) {
    due.push({ key: 'ttlGasRem24', kind: '24h' });
  }
  if (untilMs > 5 * 60 * 1000 && untilMs <= HOUR_MS &&
      start - reference > 2 * HOUR_MS && priv.ttlGasRem1 !== startKey) {
    due.push({ key: 'ttlGasRem1', kind: '1h' });
  }

  due.forEach(function (r) {
    const msg = buildEmail_(ev, priv, start, r.kind, customer);
    if (dryRun) {
      console.log('[DRY RUN] Would send ' + r.kind + ' reminder to ' + customer.email +
        ' for ' + ev.id + ': "' + msg.subject + '"');
      return;
    }

    // Mark first. If the mark cannot be saved, do not send.
    const flags = {};
    flags[r.key] = startKey;
    try {
      patchFlags_(ev, flags);
    } catch (err) {
      console.log('Not sent ' + r.kind + ' for ' + ev.id + ': could not save the sent flag: ' + err);
      return;
    }

    try {
      MailApp.sendEmail({
        to: customer.email,
        subject: msg.subject,
        body: msg.body,
        htmlBody: msg.html,
        name: SITE_NAME,
        replyTo: REPLY_TO
      });
    } catch (err) {
      // Sending failed, so clear the flag so a later run can try again.
      const clear = {};
      clear[r.key] = '';
      try {
        patchFlags_(ev, clear);
      } catch (err2) {
        console.log('Could not clear the flag for ' + ev.id + ': ' + err2);
      }
      console.log('Send failed for ' + r.kind + ' reminder on ' + ev.id + ': ' + err);
      return;
    }
    console.log('Sent ' + r.kind + ' reminder to ' + customer.email + ' for ' + ev.id);
  });
}

/**
 * Returns the reference time (ms) for the current start, and records it when the
 * start is new to the script. In DRY_RUN nothing is written.
 */
function trackStart_(ev, priv, start, now, dryRun) {
  const startKey = String(start);
  if (priv.ttlGasSeenStart === startKey && priv.ttlGasSeen) {
    return Number(priv.ttlGasSeen);
  }
  // Start changed after the script first saw it: measure from now.
  // Otherwise (first sight, never moved): measure from when the booking was created.
  const moved = Boolean(priv.ttlGasSeenStart) && priv.ttlGasSeenStart !== startKey;
  const reference = moved ? now : new Date(ev.created).getTime();
  if (!dryRun) {
    patchFlags_(ev, { ttlGasSeen: String(reference), ttlGasSeenStart: startKey });
  }
  return reference;
}

/** Finds the customer: the attendee whose email equals ttlEmail, excluding the owner and resources. */
function findCustomer_(ev, priv) {
  const want = String(priv.ttlEmail || '').toLowerCase();
  if (!want) return null;
  return (ev.attendees || []).find(function (a) {
    return a.email && a.email.toLowerCase() === want && !a.self && !a.organizer && !a.resource;
  }) || null;
}

/** Writes only the given private keys. Other private properties are left as they are. */
function patchFlags_(ev, values) {
  Calendar.Events.patch(
    { extendedProperties: { private: values } },
    CALENDAR_ID,
    ev.id,
    { sendUpdates: 'none' }
  );
}

/** Returns the last "Manage or reschedule:" link if it is on the site's host, otherwise ''. */
function manageLink_(ev) {
  const text = String(ev.description || '');
  const re = /Manage or reschedule:\s*(https?:\/\/\S+)/gi;
  let last = '';
  let m;
  while ((m = re.exec(text)) !== null) last = m[1];
  if (!last) return '';
  // Apps Script has no URL class, so read the host with a regex. The host must be
  // followed by a path, query, fragment or the end, which rules out user@host tricks.
  const hm = /^https?:\/\/([a-z0-9.-]+)(?::\d+)?(?:[\/?#]|$)/i.exec(last);
  if (!hm) return '';
  const host = hm[1].toLowerCase();
  if (host === MANAGE_HOST || host.endsWith('.' + MANAGE_HOST)) return last;
  return '';
}

function buildEmail_(ev, priv, start, kind, customer) {
  const tz = validTz_(priv.ttlTimezone);
  const when = Utilities.formatDate(new Date(start), tz, "EEEE, MMMM d 'at' h:mm a z");
  const name = customerFirstName_(ev, customer);
  const meet = ev.hangoutLink || '';
  const manage = manageLink_(ev);

  const subject = 'Reminder: your discovery call with ' + SITE_NAME;
  const lead = kind === '24h'
    ? 'This is a reminder that your discovery call is coming up in the next day.'
    : 'This is a reminder that your discovery call starts within the hour.';

  const lines = ['Hi ' + name + ',', '', lead, '', 'When: ' + when];
  if (meet) lines.push('Join on Google Meet: ' + meet);
  if (manage) lines.push('Need to reschedule? ' + manage);
  lines.push('', 'Reply to this email if anything comes up.', '', 'See you soon,', SITE_NAME);

  const html = '<p>Hi ' + esc_(name) + ',</p>' +
    '<p>' + esc_(lead) + '</p>' +
    '<p><strong>When:</strong> ' + esc_(when) + '</p>' +
    (meet ? '<p><a href="' + esc_(meet) + '">Join on Google Meet</a></p>' : '') +
    (manage ? '<p>Need to reschedule? <a href="' + esc_(manage) + '">Manage your booking</a></p>' : '') +
    '<p>Reply to this email if anything comes up.</p>' +
    '<p>See you soon,<br>' + esc_(SITE_NAME) + '</p>';

  return { subject: subject, body: lines.join('\n'), html: html };
}

/**
 * First name from the summary (or the customer's display name). Keeps letters, combining
 * marks, apostrophes and hyphens. Needs at least one letter. Max NAME_MAX code points.
 */
function customerFirstName_(ev, customer) {
  const m = String(ev.summary || '').match(/^Discovery call:\s*([^()]+?)\s*(?:\(|$)/);
  const raw = (m && m[1]) ? m[1] : String(customer.displayName || '');
  const first = raw.trim().split(/\s+/)[0] || '';
  const clean = first.replace(/[^\p{L}\p{M}'’-]/gu, '');
  if (!/\p{L}/u.test(clean)) return 'there';
  return Array.from(clean).slice(0, NAME_MAX).join('');
}

/** Returns tz if Apps Script accepts it, otherwise the fallback zone. */
function validTz_(tz) {
  if (!tz) return FALLBACK_TZ;
  try {
    Utilities.formatDate(new Date(), tz, 'z');
    return tz;
  } catch (e) {
    return FALLBACK_TZ;
  }
}

function esc_(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
