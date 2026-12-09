# TTL Booking module (ttlb-booking)

The booking module replaces the Node service `booking-server` with code in the `ttl-booking` WordPress plugin. The public
wire contract is unchanged: same paths under `/api/booking` (and the `/wpapi/booking` prefix), same methods, status codes,
error codes, messages and headers. Read `booking-server/src` as the reference; it is not modified.

Code: `wp-content/plugins/ttl-booking/includes/booking/` (loader `module.php`), admin screens in
`includes/admin/booking-calendar.php` and `includes/admin/booking-bookings.php`, WP-CLI in `cli/booking.php`, tests in
`tests/`.

## Tables

Created through the `ttlb_schemas` filter (dbDelta, fingerprinted in `ttlb_db_version`).

- `ttlb_bookings`: id (UUID), token_hash (SHA-256 of the manage token, unique), start_at and end_at (DATETIME(3), UTC),
  status (`confirmed` or `cancelled`), name, email, email_lower, company, website, need, timezone, meet_link, sequence,
  cancel_reason, source (JSON, owner only), four reminder columns (`reminder_24`, `reminder_1`, `slack_1`,
  `owner_email_1`: `0`, `1` or `x` for given up), `fail_24` and `fail_1` (consecutive visitor send failures),
  created_at, updated_at. The manage token itself is never stored.
- `ttlb_blocks`: id, start_at, end_at, reason (200 characters), recurrence (`none` or `weekly`), created_at. A weekly block
  repeats at the same wall-clock time in the owner zone, so it stays correct across DST changes.

The booking cap has no table of its own. It counts `ttlb_bookings.created_at` (see below).

## Routes

Registered on `ttlb_register_routes` in the same order and with the same limiters as `server.mjs`.

| Method | Path | Limiter | Notes |
|---|---|---|---|
| GET | /config | reads (30/min) | Public settings: meetingMinutes, ownerName, maxDaysAhead, emailEnabled, turnstileSiteKey. |
| GET | /slots?from=YYYY-MM-DD&to=YYYY-MM-DD | reads | Date-only range, at most 31 days. Optional `X-Booking-Token` ignores that booking's own time (reschedule picker). |
| POST | /manage | manage (30/min) | Returns the booking for a token. |
| POST | /book | writes (10/10 min) | Honeypot (`hp`) first, then validation, then CAPTCHA, then the booking. Returns 201. |
| POST | /cancel | writes | Token and optional reason. |
| POST | /reschedule | writes | Token and new `start`. |
| POST | /contact | contact (3/10 min) | Honeypot returns ok without sending. Otherwise Slack, owner email and lead event are tried; delivered when any one works. |
| GET | /calendar.ics?k= | reads | Private owner feed (see Calendar). Not in Node. |

Validation order and messages follow `validate.mjs`. Instants use the same rules as `Date.parse` in Node: lowercase `t`
and `z` are accepted, `Feb 30` rolls over, `24:00` is valid only as `24:00:00.000`, and offsets must be within 23 h 59 min.

## Error codes

Node codes, unchanged: `invalid_input` (400), `not_found` (404), `slot_taken` (409), `already_cancelled` (409),
`too_late` (410), `booking_limit` (409), `booking_capacity` (429, with Retry-After), `captcha_failed` (400),
`captcha_unavailable` (503), `contact_unavailable` (503), `contact_failed` (502), plus the router codes (405, 415, 429).

New in the plugin:

- `booking_busy` (503): the booking lock could not be taken within 5 seconds. No booking was made, so the visitor can
  retry. Node serialised writes in-process, so it has no equivalent of this error.

## Concurrency and the booking cap

Every write runs inside one MySQL named lock, `GET_LOCK('ttlb_book', 5)`, which replaces the in-process mutex. Inside the
lock, the order is: global booking cap, then the slot check, then the per-email limit, then the insert. Two requests for
the same slot cannot both succeed.

The cap (`booking_max_per_hour` and `booking_max_per_day`, settings) counts `ttlb_bookings` rows created in the window.
On the first refusal of a trip, the owner gets one Slack warning (the option `ttlb_cap_tripped` holds the trip state).

## Slots

`TTLB_Slots` runs on integer milliseconds in the owner zone's wall clock. It matches `slots.mjs`: step grid, minimum
notice, maximum days ahead, half-open overlap with the meeting length and buffers on both sides. Settings: `meeting_minutes`,
`buffer_minutes`, `slot_step_minutes`, `min_notice_hours`, `max_days_ahead`, `working_hours`, `owner_timezone`.

## Reminders

One WP-cron job, `ttlb_reminders`, every 5 minutes (`TTLB_Cron`, interval at least 60 s). Production can call
`wp cron event run --due-now` from the system cron. Rules as in `reminders.mjs`:

- Visitor 24 h reminder: sent when 1 h to 24 h remain.
- Visitor 1 h reminder, owner 1 h email and owner 1 h Slack ping: sent when less than 1 h remains.
- A flag is written only after its send succeeded. A visitor reminder that fails five times in a row is marked `x`
  (given up). Owner and Slack reminders are retried on the next run.
- A MySQL lock (`ttlb_reminders`) stops two runs from overlapping.

`wp ttlb reminders run [--now=<ISO 8601 with timezone>]` runs one pass (for tests and time travel).

## Emails, ICS and Slack

Visitor emails: confirmed, rescheduled, cancelled, 24 h and 1 h reminders. Owner emails: booked, rescheduled, cancelled,
1 h reminder. Slack: booked, rescheduled, cancelled, 1 h reminder, and the contact message. Templates are in
`class-templates.php`. The "Add to Google Calendar" link is not included, on purpose.

Invitations: the visitor copy is an ICS with METHOD REQUEST (or CANCEL), with the attendee and manage link. The owner copy
is METHOD PUBLISH with no attendee. UID is `<booking id>@<site host>`, SEQUENCE goes up on every move or cancel.
Output uses CRLF, folds at 75 octets without splitting a UTF-8 character, and escapes text.

Hooks, after the change is saved: `ttlb_booking_booked`, `ttlb_booking_rescheduled`, `ttlb_booking_cancelled` (payload
with `id` and the notification data), and `ttlb_lead_event` (type, text, data, and the lead fields). A failing listener is logged by class name and never
changes the result.

Failed sends are logged with a label and the kind only, never an address or a name.

## Calendar

Admin: TTL Booking > Calendar (month and 60-day agenda, owner time zone, add and delete blocks, feed key). Every admin
form uses admin-post with nonces and `manage_options`.

Feed: `GET /api/booking/calendar.ics?k=<key>` (also `/wpapi/booking/...`). The key is random, stored encrypted in the option
`ttlb_feed_key`, and compared in constant time. A wrong or missing key gets 404 `not_found`. Rotating the key stops the old
URL working. The feed covers 30 days back and 365 days ahead, and contains only time: booked calls are titled "Booked call",
blocks show their own reason, and no name, email, company, need or attribution is included.

## Bookings admin

TTL Booking > Bookings: search by name, email or company, filter by status, 25 per page, newest first. Cancel and move
an upcoming booking; both use the same service code as the visitor routes (same lock, checks and notifications).

## Legacy import

`wp ttlb import-legacy bookings <dir> [--dry-run]` reads `<dir>/bookings.json` (file mode of `booking-server`). The command
is the shared dispatcher in `cli/legacy.php`. The booking module registers its importer through the `ttlb_legacy_importers`
filter (the CRM module registers `leads`).

- Every record is validated; rejections are reported by record position and a reason code only.
- The token hash and the reminder flags are kept, and `canceled` becomes `cancelled`.
- Existing ids are skipped, so a second run changes nothing. A token hash already in use is reported as `token_conflict`.
- The output holds counts and reason codes, never a value from the file.
- The file is limited to 50 MB.

## Settings the module reads

`owner_name`, `owner_email`, `notify_emails` (falls back to `owner_email`), `owner_timezone`, `owner_local_timezone`,
`public_site_url`, `meeting_minutes`, `buffer_minutes`, `slot_step_minutes`, `min_notice_hours`, `max_days_ahead`,
`working_hours`, `meeting_link`, `booking_max_per_hour`, `booking_max_per_day`. Built-in defaults come from core; the
module passes no defaults of its own.

## Tests

Run through the local stack (`wordpress/bin/up.sh`):

- PHP checks: `bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/booking.test.php`. Covers the date and
  zone rules, ICS folding and escaping, slot times, weekly blocks across DST, booking, duplicate slot, per-email limit,
  reschedule, cancel, manage, feed key and body, reminders with time travel and idempotency, and the legacy import.
  Clock fixed through `TTLB_Booking_Service::set_clock`. Mail goes to the capture outbox. Settings go to a separate option,
  removed at the end.
- HTTP checks: `node --test wordpress/wp-content/plugins/ttl-booking/tests/booking.test.mjs`. Covers the routes, honeypot,
  404, 405, 415, and a concurrency test (5 simultaneous bookings for one slot: one 201, four 409 `slot_taken`).
- Differential against the Node service: `bash wordpress/wp-content/plugins/ttl-booking/tests/support/run-diff.sh`. Uses
  `tests/support/diff.mjs` for each case. Only requests that write nothing are sent (reads, validation errors, unknown
  tokens, method and media errors, honeypots). The `/config` all-keys case compares every public key with nothing
  ignored: the only keys that differ are the two environment keys (see below). The `/slots 2026-12-14..20` case is a DIFF
  that is NOT explained yet (see below); it is reported as a DIFF, not hidden.
- Admin access: `node wordpress/wp-content/plugins/ttl-booking/tests/booking-admin.test.mjs`. Creates a temporary
  administrator and subscriber (random passwords, deleted at the end), logs in through `wp-login.php`, and checks the four
  admin-post handlers (block add, block delete, feed key rotate, booking cancel and move): no nonce gets 403, a subscriber
  gets 403 even with the administrator's nonce, and the administrator with a nonce gets the effect. Both admin pages must
  answer 200 with no PHP notice, warning, deprecation or fatal text. Ends with a `RESULT:` line; exits 1 on failure.
- ICS feed over HTTP: `node wordpress/wp-content/plugins/ttl-booking/tests/booking-feed.test.mjs`. Valid key gets 200,
  `text/calendar`, `Cache-Control: no-store`, a VCALENDAR with the real SEQUENCE of a rescheduled booking, and a block's
  own reason. Visitor name and email are absent. A wrong, empty or missing key gets 404, and the old key gets 404 after
  rotation.
- Double actions in parallel (`booking.test.mjs`): two cancels with one token give one 200 and one 409
  `already_cancelled`, and one cancellation mail. Two reschedules to one slot: every answer is 200 or 409, the booking ends
  at the target, and each accepted change sends one mail.
- Reminder re-read: `contact-reminders.test.php` moves a booking inside the reminder window after the candidate query (through
  the `ttlb_reminders_candidates` filter, a test seam that passes the list through unchanged in production). The reminder
  must not be sent, and the booking must be re-read with its new start.
- Mail and ICS content: the ICS CANCEL part is attached only when `owner_email` is a valid address (the organizer). The
  live stack has `owner_email` empty, so the admin and double-cancel tests identify the cancellation mail by subject and
  report the ICS method rather than asserting it.
- Owner timezone and lead reporting: `wp eval-file .../tests/booking-owner-tz-lead.test.php`. Stored owner zones are
  read in canonical form (`PST` reads as `America/Los_Angeles`, `+05:00` stays an offset, an unusable value such as `GMT+5`
  falls back to America/New_York), and slots for an abbreviation match slots for the IANA zone. A booking lead event that
  the CRM reports as failed is logged as "CRM reported an error ... not retried"; the booking still stands.
- Test seams: the reminder candidate filter `ttlb_reminders_candidates` is applied only when
  `TTLB_Reminders::test_seams_allowed()` is true: a local environment, or `TTLB_ALLOW_TEST_SEAMS` defined as true (the
  PHP harness defines it, since its runs are local). Production requests never apply it.
- Shared-state rule for the HTTP suites: `tests/support/booking-http-fixture.php` snapshots `ttlb_mail_capture`,
  `ttlb_mail_outbox`, `ttlb_feed_key` and `ttlb_cap_tripped` before the run and restores them exactly afterwards (an unset
  option stays unset; the restore runs in `finally`). The suites never change `ttlb_settings`, so the fixture does not
  read or write it. Rate-limit cleanup deletes only the booking buckets (`reads`, `writes`, `manage`, `contact`), never the
  whole table.
- Slot engine parity: `node wordpress/wp-content/plugins/ttl-booking/tests/slots-parity.mjs [count]`. It imports
  `booking-server/src/slots.mjs` read-only, generates seeded cases (four zones, 2027 DST windows, split and weekend hours,
  busy edges on the 15-minute grid), runs `TTLB_Slots::compute_free_slots` through `wp eval-file`, and prints every
  mismatch with its input. The default run is 400 cases.
- Contact and reminders: `wp eval-file .../tests/contact-reminders.test.php` (CRM listener detached for the run and
  reattached on exit). Mail and content: `wp eval-file .../tests/mail-content.test.php`. Timezones:
  `booking-timezones.test.php`. Cap: `booking-cap.test.php`.
- Every suite restores shared state through `tests/support/harness.php`: the settings seam option, the mail capture
  option and outbox (only entries to example.invalid are removed), and the saved options. `wp option get ttlb_settings`
  is unchanged before and after.

## Known differences from the Node service

- Environment keys: `ownerName` and `emailEnabled` on `/config`, and `manageUrl` on the honeypot reply, depend on each
  service's own settings (owner name, mail configuration, public site URL). They are ignored in the differential run.
- `booking_busy` (503) is new (see above).
- The `calendar.ics` feed and the admin screens exist only in the plugin.
- `/slots` for 2026-12-14T00:00Z to 2026-12-20: Node omits 2026-12-14T14:30Z and the plugin includes it. This is NOT
  explained yet. The slot engines agree on identical inputs (`slots-parity.mjs`: 400 cases, 39,387 slot values, 0 mismatches), so the difference is in the busy
  input, not the engine. The Node busy record for that instant could not be inspected from this repository (the Node data
  directory is off limits to the test tooling). Until that record is checked, treat the difference as open.
- Same-slot reschedule: a reschedule to the booking's current start is accepted. The conflict check excludes the booking
  itself, so the SEQUENCE goes up and a RESCHEDULED mail is sent again. Two parallel reschedules to one slot can both
  return 200. This is the current behaviour, not a verified product decision; it is open for the owner to decide.
- Calendar invitations (ICS) are built only when `owner_email` is a valid address, because the organizer is that address.
  With it empty, booking mails go out without an ICS part.
- Timezones are stored canonically. Offsets are stored as `+HH:MM` (for example `+05:00`), and `-03:30` stays `-03:30`.
  IANA names are stored in the case `listIdentifiers` gives (`america/new_york` becomes `America/New_York`). The
  abbreviations `EST` and `PST` map to their IANA zones (`America/Panama`, `America/Los_Angeles`), as Node's Intl does.
  Strings Node rejects are rejected too: `GMT+5`, `+24:00`, `+5:00`, `+23:60`. Templates are built inside the same guard as
  the send, so a template error never reaches the booking response.
- Feed key in the URL (m2): the key travels in the query string (`?k=`), so it can appear in web server access logs,
  proxy logs and referrers. If those logs leave the server, rotate the feed key (admin Calendar screen).
- Legacy import (m7): records the importer rejects are dropped, not copied. The cutover must not proceed while the
  rejected count is above zero. Each rejection is listed by position and reason code.
- Booking cap (m9): the hourly and daily counts come from the stored bookings and the tripped flag is an option, so the
  cap survives restarts. The review noted that Node's cap does not persist; this was not re-checked against `booking-server`.
- Not verified by the runs above: Karachi's generic zone name may differ between ICU (`Pakistan Standard Time`) and Node
  (`Pakistan Time`). Owner labels use the short name. This needs a check against `/config` or the emails before release.
