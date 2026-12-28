# Booking server

Node service behind the `/book/` page of trustedtechleader.com. It finds free times, creates discovery calls, sends confirmation and reminder emails (with calendar invites) and Slack messages, and runs the reminder job.

**It works fully without Google.** Local file storage is the default. Google Calendar is optional and turns on only when all three `GOOGLE_*` values are set.

- Node 22 or newer. Only dependency: `luxon` (timezone math). Uses `node:http` and the global `fetch`.
- Manage links use a random token. Only its SHA-256 hash is stored.

## Storage modes

| Mode | When | Source of truth | Availability | Invites |
| --- | --- | --- | --- | --- |
| **file** (default) | `GOOGLE_*` not set | `${DATA_DIR}/bookings.json` | `WORKING_HOURS` minus confirmed bookings (with `BUFFER_MINUTES`) | `.ics` attached to visitor and owner emails |
| **google** (optional) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REFRESH_TOKEN` all set | Google Calendar events | Google freeBusy plus the owner's calendar | Google sends its own invites, so no `.ics` is attached |

Both modes have the same reminder job, the same HTTP API, and the same email and Slack messages. `/health` shows the mode as `storage`. The startup log states it too.

## Layout

| Path | Purpose |
| --- | --- |
| `src/server.mjs` | HTTP routes, CORS, body limit, rate limits, startup, graceful shutdown (entry point) |
| `src/bookings.mjs` | Book, cancel, reschedule, manage. In-process mutex. Invite attachments |
| `src/store-file.mjs` | File storage: JSON in memory, atomic writes, refuses to start on a corrupt file |
| `src/store-google.mjs` | Google storage: events and freeBusy, Meet links, extendedProperties |
| `src/slots.mjs` | Pure slot generation (working hours, notice, buffers, DST-safe) |
| `src/reminders.mjs` | 24h and 1h reminder job, works with either store |
| `src/ics.mjs` | RFC 5545 calendar invites (escaping, folding, CRLF, UTC) |
| `src/notify-email.mjs`, `src/notify-slack.mjs`, `src/templates.mjs` | Notifications. All user input is escaped |
| `src/google.mjs`, `src/calendars.mjs`, `src/auth-monitor.mjs` | Google client, calendar id resolution, token health check (Google mode only) |
| `src/config.mjs`, `src/validate.mjs` | Env parsing and request validation |
| `src/crm/` | CRM login (scrypt passwords, session tokens, login throttle), CRM request handler and lead store |
| `src/features/` | CRM add-ons: forms, website chat and campaigns, each in its own folder. Loaded only when the CRM is on |
| `src/zoho-auth.mjs` | Zoho access tokens, made from the refresh token |
| `src/zoho-calendar.mjs`, `src/zoho-calendar-sync.mjs` | Zoho Calendar API client, and the sync that writes each booking to the owner's calendar |
| `src/turnstile.mjs` | Cloudflare Turnstile check for booking, contact and form submissions (only when both keys are set) |
| `scripts/google-auth.mjs` | One-time helper that prints a Google refresh token (Google mode only) |
| `test/` | `node:test` suite. No network access |
| `.env.example` | All variables with comments |

## Quick start (no Google, no .env needed)

```bash
cd booking-server
npm install
npm start            # listens on 127.0.0.1:9300, bookings go to ./data/bookings.json
npm test             # no network
```

Check it:

```bash
curl http://127.0.0.1:9300/api/booking/health        # {"ok":true,"google":false,...,"storage":"file",...}
curl "http://127.0.0.1:9300/api/booking/slots?from=2026-12-01&to=2026-12-04"   # 200 with slots
```

Without `.env`, the defaults are: `OWNER_TIMEZONE` is America/New_York (US Eastern), `WORKING_HOURS` is Mon to Fri 09:00 to 17:00, `DATA_DIR` is `booking-server/data`, and email and Slack are skipped (with warnings). Set `OWNER_TIMEZONE`, `OWNER_EMAIL` and `RESEND_API_KEY`/`EMAIL_FROM` for real use.

## Configuration

Copy `.env.example` to `.env`. The variables that matter most:

- `OWNER_TIMEZONE`: IANA name of the zone your `WORKING_HOURS` are written in. Default `America/New_York` (US Eastern). Set it to your own zone if you work elsewhere, for example `Asia/Karachi`. Visitors never see this zone (see Time zones below).
- `OWNER_LOCAL_TIMEZONE`: optional IANA name of a second zone for you, for example `Asia/Karachi`. Owner emails and Slack only: it adds a "Your local time" line when its UTC offset differs from both the customer's and `OWNER_TIMEZONE`'s. Visitors never see it (not in emails, invites, `/config` or any API response). An invalid value is ignored with a startup warning.
- `OWNER_EMAIL`, `OWNER_NAME`: owner notifications and the invite ORGANIZER.
- `PUBLIC_SITE_URL`: the main site URL. Used for manage links, unsubscribe, forms and chat links. For local frontend work, use `http://localhost:9100`.
- `DATA_DIR`: file storage directory. A relative path is resolved against the `booking-server/` folder (not the current directory), and the absolute path is logged at startup. Files are created owner-only (directory 0700, file 0600 on POSIX systems). In production use `/var/lib/ttl-booking`. It must survive deploys, and it must be backed up.
- `MEETING_LINK` (optional, file mode): a meeting URL for emails and Slack. Google mode uses its own Meet link.
- `WORKING_HOURS`: JSON keyed `mon`..`sun`, windows like `"09:00-17:00"` in `OWNER_TIMEZONE` (US Eastern by default). Keep it on one line.
- `RESEND_API_KEY`, `EMAIL_FROM`: email (see below). `SLACK_WEBHOOK_URL`: Slack (see below).
- `BOOKING_MAX_PER_HOUR` (default `10`, allowed 1 to 1000) and `BOOKING_MAX_PER_DAY` (default `30`, allowed 1 to 10000): a global cap on new bookings across all clients, over a rolling hour and a rolling 24 hours. Only `POST /book` is capped. Requests refused by validation, a taken slot or the honeypot do not count. When the cap is reached, `POST /book` returns `429` with code `booking_capacity` and a `Retry-After` header, and the server sends one Slack alert (no visitor data) until the cap clears. The count is in memory, so it resets when the server restarts. Under concurrent requests, a slot can be held briefly by a request that later fails, so a real visitor may see the cap a little early. Raise these values before a launch or an event.

`.env` is git-ignored. Restrict it on the server: `chmod 600 .env`.

### Call types

Two kinds of call can be booked. Both use the same calendar, so they can never overlap. A reschedule keeps the type and its length.

| Type | Page | Length |
| --- | --- | --- |
| `intro` (default) | `/book/` | `MEETING_MINUTES` (20) |
| `audit` | `/book/security-audit/` | `AUDIT_MINUTES` (60) |

The names live in `src/call-types.mjs`. When you change a length, also change the wording in `site/templates/book.mjs`, `site/build.mjs` and the AI security page.

### Time zones

Bookings work like Calendly. Visitors only ever see times in their own time zone, with its friendly name, for example "Monday, December 7, 2026 at 5:00 AM Eastern Time (EST)". The page asks for the visitor zone when they book, and it is stored with the booking. If the zone is missing or invalid, the server falls back to America/New_York.

The owner's zone (`OWNER_TIMEZONE`) only sets when `WORKING_HOURS` apply. It is never shown to visitors: not in emails, in invite files (`.ics` times are UTC, and the text has no zone), or in `GET /config` (which no longer returns `ownerTimezone`). In Google Calendar mode, event times sent to Google (and so Google's own invite, update and cancel emails) use the visitor's zone, never `OWNER_TIMEZONE`. Owner-side all-day busy blocks still use `OWNER_TIMEZONE`. Owner emails and Slack messages label each time on its own line: `Customer: ... (Central Time)`, then `<Zone> (your hours): ...` for `OWNER_TIMEZONE` only when its offset differs from the customer's, then `Your local time: ...` for `OWNER_LOCAL_TIMEZONE` only when its offset differs from both. Owner messages do not repeat the visitor zone id; the customer line names the zone. Reschedules show the previous times the same way (`Previously, ...`).

### Email (Resend)

1. In Resend, add the domain (for example `trustedtechleader.com`), create the DNS records it shows, and wait until it is verified.
2. Create an API key with sending access. Put it in `RESEND_API_KEY`.
3. Set `EMAIL_FROM` to an address on that domain, for example `TrustedTechLeader <booking@trustedtechleader.com>`.

Without these, bookings still work and emails are skipped with a warning. File-mode invites are sent as Resend `attachments` (`filename: invite.ics`, base64 `content`, `content_type: text/calendar; charset=utf-8; method=REQUEST|CANCEL`). Check the attachment fields against the current Resend API reference, because this was not verified against the live API.

### Email (Zoho Mail API)

Use this instead of Resend when the mailbox is on Zoho. Set `EMAIL_TRANSPORT=zoho`.

1. In api-console.zoho.com, create a **Self Client** (Zoho's server-based OAuth client). Copy its client ID and client secret into `ZOHO_CLIENT_ID` and `ZOHO_CLIENT_SECRET`.
2. In the Self Client's **Generate Code** tab, enter the scopes `ZohoMail.messages.CREATE,ZohoMail.accounts.READ` and a short time duration. Generate the code.
3. Exchange the code once for a refresh token with `POST https://accounts.zoho.com/oauth/v2/token` (`grant_type=authorization_code`, `client_id`, `client_secret`, `code`). Put the `refresh_token` in `ZOHO_REFRESH_TOKEN`. The code expires quickly, so do this right after step 2.
4. Set `EMAIL_FROM` to a mailbox on that Zoho account, for example `TrustedTechLeader <booking@trustedtechleader.com>`. The server looks up the Zoho account whose addresses include this mailbox at startup. Set `ZOHO_MAIL_ACCOUNT_ID` to skip the lookup.
5. For a non-US Zoho datacenter, set `ZOHO_ACCOUNTS_URL` and `ZOHO_MAIL_API_URL` to that datacenter's https hosts.

The server refreshes the access token itself and retries once after a rejected token.

Limits to know:
- The Mail API has no reply-to field, so the visitor's address is not sent as reply-to over Zoho. Owner emails and contact form emails show the visitor's address as an "Email them at ..." mailto link instead, and do not ask you to reply. The same wording is used on every transport.
- The `.ics` invite is uploaded as `application/octet-stream`, the only raw upload type Zoho accepts (`text/calendar` returns HTTP 415). Some mail apps therefore show the invite as a plain attachment instead of an RSVP card.
- Every Zoho Mail HTTP call times out after 8 seconds. A send counts as failed unless Zoho's response also carries `status.code` 200.
- Only the HTML body is sent (no plain-text part).
- Zoho Mail's limit on external sends depends on account reputation. Expect roughly 50 to 500 emails per hour.

### Slack (optional)

1. Create a Slack app (api.slack.com/apps), enable **Incoming Webhooks**, and add a webhook to the channel you want.
2. Put the URL in `SLACK_WEBHOOK_URL`. Treat it as a secret.

### Cloudflare Turnstile (optional, anti-bot)

Turnstile adds a CAPTCHA to the booking form, the contact form and the public CRM form submissions (`POST /contact`, `POST /forms/submit`). It turns on only when **both** variables are set:

1. In the Cloudflare dashboard, go to Turnstile, choose **Add widget**, and add the hostname `trustedtechleader.com`. Pick the **Managed** mode.
2. Put the **Site key** in `TURNSTILE_SITE_KEY` (public: the server sends it to the page through `GET /config`) and the **Secret key** in `TURNSTILE_SECRET_KEY` (private: never logged, never returned).
3. Restart the service.

- Unset (or both empty) means off. Behavior is exactly as before, and `/config` returns `turnstileSiteKey: null`.
- Setting only one of the two is a startup error, so a half-configured CAPTCHA cannot go live by accident.
- Fail closed: a missing or failed check on `POST /book`, `POST /contact` or `POST /forms/submit` never creates a booking or sends or stores a message. A visitor who fails the check gets 400 `captcha_failed`. If Cloudflare cannot be reached (or the secret is wrong), they get 503 `captcha_unavailable` with the email fallback. A failed check does not use up the booking cap. Cancel, reschedule and manage are not affected.
- Local testing only: Cloudflare publishes dummy keys that always pass (site `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`). Never use them in production.

### Zoho Calendar sync (optional, file mode)

Writes each booking to the owner's Zoho Calendar, so Zoho shows the call as busy. It does not add the visitor as an attendee: the visitor gets our own `.ics` invite, and Zoho sends nothing extra.

Set `ZOHO_CALENDAR_SYNC=true`. It needs the `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET` and `ZOHO_REFRESH_TOKEN` values from the Zoho Mail section above. It is ignored (with a startup warning) in Google mode, because Google Calendar is then the calendar.

Scopes on the refresh token, and what each feature needs:

| Feature | Scopes |
|---|---|
| Create events on book | `ZohoCalendar.event.CREATE` |
| Update on reschedule | `ZohoCalendar.event.UPDATE` (or `ZohoCalendar.event.ALL`) |
| Delete on cancel | `ZohoCalendar.event.DELETE` (or `ZohoCalendar.event.ALL`) |
| Fresh etag after a failed update or delete (one retry) | `ZohoCalendar.event.READ` (or `ZohoCalendar.event.ALL`) |
| Default calendar lookup (when `ZOHO_CALENDAR_UID` is empty) | `ZohoCalendar.calendar.READ` |
| Busy blocking (`ZOHO_CALENDAR_BLOCK_BUSY=true`) | `ZohoCalendar.freebusy.READ` (or `ZohoCalendar.freebusy.ALL`) |

The current token has `ZohoCalendar.event.CREATE` and `ZohoCalendar.calendar.READ`. Without the update or delete scope, the server does what it can and logs a warning naming the missing scope:
- Reschedule: a new event is created and the old one may remain. Delete it by hand in Zoho.
- Cancel: the event is renamed `CANCELLED: ...` if `UPDATE` is granted. If neither is granted, it stays busy and the log says so.

To add scopes, use the Self Client's **Generate Code** tab in api-console.zoho.com. Enter the full list, including the Zoho Mail scopes: `ZohoMail.messages.CREATE,ZohoMail.accounts.READ,ZohoCalendar.event.ALL,ZohoCalendar.calendar.READ,ZohoCalendar.freebusy.READ`. Generate a code, and exchange it for a new refresh token (step 3 of the Zoho Mail section). Put the new `refresh_token` in `ZOHO_REFRESH_TOKEN`, then restart the server. A token without the Zoho Mail scopes would break email.

Other settings:
- `ZOHO_CALENDAR_UID`: optional. Empty uses the default calendar.
- `ZOHO_CALENDAR_API_URL`: `https://calendar.zoho.com` by default. Use your datacenter's https host.
- `ZOHO_CALENDAR_BLOCK_BUSY=true`: merges Zoho busy times into availability (cached 60 s). If Zoho is down, bookings still work from file data only, and a warning is logged at most every 10 minutes. When a booking is rescheduled or shown in the picker, its own Zoho event is not counted as busy: Zoho busy intervals that lie inside its stored time are dropped. Bookings, reschedules and cancels clear the 60 s cache at once. A different Zoho event that lies entirely inside a booking's old slot is dropped as well, so a reschedule can land on that slot.

Mapping: `DATA_DIR/zoho-calendar.json` maps each booking id to its Zoho `uid`, `etag` and `endMs`. Keep it with `bookings.json`. Entries whose event ended more than 30 days ago are removed on the next write (entries from before `endMs` was stored are kept). Calls for one booking run in order. If an update or delete fails for another reason than a missing scope or event, the server reads the event's current etag and retries once. Zoho failures never fail a booking request. They are logged without visitor data.

#### Zoho Meeting links (`ZOHO_MEETING_LINKS`, optional)

Set `ZOHO_MEETING_LINKS=true` together with `ZOHO_CALENDAR_SYNC=true` (startup error otherwise). Each new booking then gets a Zoho Meeting, created as part of its Zoho Calendar event. Zoho Meeting is included with the owner's Zoho Workplace plan; this was verified working on the owner's account on 2026-12-05. It uses the same calendar scopes as above, and the meeting is created with `conference: "zmeeting"`.

- The guest join link (`https://meet.zoho.com/...` or `https://meeting.zoho.com/...`) is the link visitors get. It goes in the confirmation, reschedule and reminder emails, the owner email, Slack, and the `.ics` invite (`LOCATION`). The host-only start link is never sent to anyone.
- The host starts the meeting from the Zoho Calendar event for that booking.
- The event is created before the emails go out. If Zoho does not answer within 8 seconds, or fails, the booking goes out with `MEETING_LINK` instead, and a warning without personal data is logged. A booking is never refused because of Zoho. If the create is still running after the timeout, it finishes in the background and is recorded in the mapping, but no second event is created. Visitors keep `MEETING_LINK` for that booking.
- Reschedule keeps the same meeting: the event is updated with the same conference setting, and the stored link is kept. Cancel deletes the event as before.
- In Google mode the setting is ignored with a startup warning, because Google Calendar creates the Meet links.
- Not yet verified live: that an update (reschedule) keeps the existing Zoho Meeting unchanged. Check one reschedule in Zoho Calendar after turning this on.

### Calendar invites (file mode)

- Visitor copy: `METHOD:REQUEST` when booked or rescheduled, with `ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE`. Cancelled: `METHOD:CANCEL` with `STATUS:CANCELLED`.
- Owner copy: `METHOD:PUBLISH` with no `ATTENDEE`. Calendar clients add it as an event on the owner's calendar. Owner cancellations are `PUBLISH` with `STATUS:CANCELLED` and a higher `SEQUENCE`. `METHOD:CANCEL` is only defined for attendees, so the organizer copy uses `PUBLISH`.
- Content type matches each method (`text/calendar; charset=utf-8; method=REQUEST|CANCEL|PUBLISH`).
- One UID per booking (`<booking id>@<PUBLIC_SITE_URL host>`). `SEQUENCE` goes up on each reschedule and each cancel, so calendar apps update the same event.
- Times are UTC. Text is escaped per RFC 5545. Lines are folded at 75 octets. Line endings are CRLF.
- The visitor copy includes the manage link in the description. The owner copy includes only the intake answers.
- ORGANIZER is `OWNER_NAME <OWNER_EMAIL>`, so `OWNER_EMAIL` must be set for invites to be attached.

### Google Calendar (optional)

Use Google when the owner wants bookings in their own calendar and Google Meet links. Skip this whole section otherwise.

**Google Cloud setup**

1. Create a project in the Google Cloud Console (for example `trustedtechleader-booking`).
2. APIs & Services, Library: enable **Google Calendar API**.
3. APIs & Services, OAuth consent screen: External. Add the scopes `https://www.googleapis.com/auth/calendar.events` and `https://www.googleapis.com/auth/calendar.freebusy`. Add the owner account as a test user. **Click "Publish app" and set it to "In production".** Without that, refresh tokens expire after 7 days.
4. APIs & Services, Credentials: create an OAuth client ID of type **Desktop app**. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

**Refresh token**

```bash
npm run auth
```

Open the printed URL, sign in with the owner account, and approve. Paste the printed `GOOGLE_REFRESH_TOKEN=...` line into `.env`. If Google returns no refresh token, remove the app at https://myaccount.google.com/permissions and run `npm run auth` again.

**Calendar ids.** `BOOKING_CALENDAR_ID` receives booking events. `BUSY_CALENDAR_IDS` lists calendars whose busy time blocks slots. The booking calendar is always checked too. At startup the service looks up each id, so `primary` and the owner's email count as the same calendar. If that lookup fails, it compares ids as plain strings and logs a warning. In that case, use the same id in both variables (the full email address works).

### Campaigns (optional, CRM feature)

Set in `.env` (all optional; defaults in `src/features/campaigns/settings.mjs`):

- `CAMPAIGN_MAX_PER_HOUR`: emails sent per rolling hour, 1 to 300 (default 30).
- `CAMPAIGN_SENDER_ADDRESS_LINE`: postal address in every email footer (CAN-SPAM). Empty means campaign and review emails are held, not sent.
- `REVIEW_REQUEST_URL`: https link to your review page. Empty turns review requests off.
- `REVIEW_REQUEST_DELAY_HOURS`: hours after a call ends before its review request goes out (default 2, 0 to 720).

## HTTP API

Prefix `/api/booking`. All responses are JSON. Errors look like `{ "error": "<code>", "message": "<text>" }`.

| Method and path | Purpose | Notes |
| --- | --- | --- |
| `GET /health` | `{ ok, google, email, slack, storage, googleAuth }` | Never rate limited. `storage` is `file` or `google`. `googleAuth` is `ok`, `error` or `unknown` (Google mode only) |
| `GET /config` | Meeting length, audit length (`auditMinutes`), owner name, max days ahead, `emailEnabled` (true when Resend is configured, so the page only promises an emailed invite when it is true), `turnstileSiteKey` (public key when Turnstile is on, else null) | |
| `GET /slots?from=YYYY-MM-DD&to=YYYY-MM-DD&type=audit`| Free slot starts (UTC ISO strings). `type` is optional: `intro` (default) or `audit` | Max 31 days. Google mode caches 60 s. Optional `X-Booking-Token` header (below) |
| `POST /book` | Create booking (201) | Body: `start`, `name`, `email`, `company?`, `website?`, `need`, `timezone`, `type?` (`intro` or `audit`), `hp?`, and `turnstileToken` when Turnstile is on |
| `POST /manage` | Booking details, body `{ token }` | 404 `not_found` if unknown. `status` is `confirmed` or `cancelled` |
| `POST /cancel` | Cancel (`{ token, reason? }`) | The booking is kept with status cancelled (not deleted). 410 `too_late` if already started, 409 `already_cancelled` |
| `POST /reschedule` | Move booking (`{ token, start }`) | 410 `too_late`, 409 `already_cancelled`, 409 `slot_taken` |

Errors from `/book`: 400 `captcha_failed` (Turnstile on, token missing or rejected), 503 `captcha_unavailable` (Turnstile on, Cloudflare check unavailable; fail closed), 409 `slot_taken` (the slot is gone, or the start is outside the bookable window), 409 `booking_limit` (the email already has 2 upcoming calls), 400 `invalid_input` (malformed input only).

Manage links look like `<PUBLIC_SITE_URL>/book/manage/#token=<token>`. The token is in the URL fragment, so it does not reach server or proxy logs or analytics. The frontend sends it to `POST /manage` in the body.

**`X-Booking-Token` on `GET /slots`.** The reschedule picker sends the token. If it is valid for an upcoming, confirmed booking, that booking is ignored when computing busy time. Its own time and buffer-adjacent times stay available. Results are not cached in that case. An invalid or unknown token is silently ignored.

Limits: body max 16 KB, `application/json` required for POST, 30 GET requests per minute per IP, 30 `/manage` requests per minute per IP, 10 writes per 10 minutes per IP (429 `rate_limited`). Honeypot: a non-empty `hp` returns a fake 200 (`start` as submitted, `manageUrl` = `<PUBLIC_SITE_URL>/book/`) and does nothing.

### POST /api/booking/contact

Contact form. Each valid submission is posted to the Slack channel. Nothing is stored. Body (JSON): `name` (2 to 100 chars, required), `email` (required, max 254), `phone?` (max 40), `company?` (max 120), `message` (10 to 2000 chars, required), `consent` (must be `true`), `hp?` (honeypot). Returns `200 { "ok": true }`. Errors: 400 `invalid_input`, 503 `contact_unavailable` (Slack not configured), 502 `contact_failed` (Slack send failed), 429 `rate_limited` (shares the write limit above). A non-empty `hp` returns `200 { "ok": true }` and sends nothing.

## Reminders

- Runs every `REMINDER_INTERVAL_MINUTES` (default 5) in both modes. It looks at bookings starting in the next 25 hours. Google is not required.
- Visitor: email 24 h before (flag `ttlReminder24`), email 1 h before (flag `ttlReminder1`).
- Owner: Slack ping 1 h before (flag `ttlSlack1`) and an email 1 h before (flag `ttlOwnerEmail1`). These are independent of the visitor email, so a bad visitor address never blocks the owner.
- A flag is written only after its send succeeds, so failed sends retry on the next run. Each run writes only the flags it changed.
- Visitor reminder emails are capped at 5 consecutive failures (counters `ttlFail24` and `ttlFail1`). After that the flag is set to `x` (given up), the error is logged once, and no more attempts are made.
- A booking made less than 24 h (or 1 h) ahead has the matching reminders marked done at booking time.
- Reminder emails do not include the manage link, because only the token hash is stored.

## Google connection health (Google mode)

On startup, and every 6 hours, the service refreshes the Google token. On failure it logs an error and posts a Slack alert (if Slack is configured): "Booking calendar disconnected. Re-run `npm run auth`...". The result is shown as `googleAuth` on `/health`.

## Production

The service runs under systemd and listens only on `127.0.0.1:9300`. The reverse proxy forwards `/api/booking/*` to it, so the static site and the API share one origin (the CSP in `deploy/nginx/ttl-headers.conf` requires this).

Create the service user, the data directory and the code location:

```bash
sudo useradd --system --home /opt/trustedtechleader --shell /usr/sbin/nologin trustedtechleader
sudo install -d -o trustedtechleader -g trustedtechleader -m 750 /var/lib/ttl-booking
# The production env file is /etc/ttl-booking/booking.env (outside the code directory, so deploys do not overwrite it).
# Edit it with production values, including DATA_DIR=/var/lib/ttl-booking.
```

`/etc/systemd/system/ttl-booking.service`:

```ini
[Unit]
Description=TrustedTechLeader booking API
After=network-online.target
Wants=network-online.target

[Service]
User=trustedtechleader
WorkingDirectory=/opt/trustedtechleader/site-repo/booking-server
EnvironmentFile=/etc/ttl-booking/booking.env
# Use the output of `which node`; Node 22 or newer is required.
ExecStart=/usr/bin/node src/server.mjs
Restart=always
RestartSec=5
NoNewPrivileges=true
ReadWritePaths=/var/lib/ttl-booking

[Install]
WantedBy=multi-user.target
```

Then: `sudo systemctl daemon-reload && sudo systemctl enable --now ttl-booking`. Logs: `journalctl -u ttl-booking -f`.

**Data directory.** `DATA_DIR` must survive deploys, because deploys replace the code. Back up `bookings.json` on a schedule (for example, a daily copy of the directory). The service refuses to start on a corrupt file rather than overwrite it, so restore from backup and check the logs if startup fails with "Booking data file ... is corrupt".

### Reverse proxy

nginx, inside the existing `server` block for trustedtechleader.com:

```nginx
location /api/booking/ {
    proxy_pass http://127.0.0.1:9300;          # no URI part, so the /api/booking prefix is kept
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;   # replaces the header, so the last hop is the real client
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 16k;
}
```

Caddy, inside the site block:

```caddy
handle /api/booking/* {
    reverse_proxy 127.0.0.1:9300 {
        header_up X-Forwarded-For {remote_host}   # overwrite, do not append to a client-supplied header
    }
}
```

The service trusts `X-Forwarded-For` only when the connection comes from loopback. The proxy must overwrite the header, as shown above.

### Deploying (production)

Merging to the `production` branch runs `.github/workflows/deploy-production.yml`. It SSHes into the VPS and runs `/opt/trustedtechleader/deploy.sh`, which pulls `origin/production` into `/opt/trustedtechleader/site-repo`, builds the site into `/var/www/trustedtechleader.com`, runs `npm ci --omit=dev` in `booking-server`, runs `sudo systemctl restart ttl-booking`, and checks `127.0.0.1:9300/api/booking/health`.

The CRM is the same Node process, served at `crm.trustedtechleader.com` through an nginx proxy to `127.0.0.1:9300/crm/`. One merge deploys both.

**Before merging**, add any new keys to `/etc/ttl-booking/booking.env`, because the restart does not add them. The keys this branch reads (values are not listed here):

- `EMAIL_TRANSPORT=zoho`, `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_MAIL_ACCOUNT_ID`, `ZOHO_MAIL_API_URL`, `ZOHO_ACCOUNTS_URL` (email)
- `ZOHO_CALENDAR_SYNC`, `ZOHO_CALENDAR_UID`, `ZOHO_CALENDAR_API_URL`, `ZOHO_CALENDAR_BLOCK_BUSY`, `ZOHO_MEETING_LINKS` (calendar and meeting links)
- `CRM_PASSWORD_HASH`, `CRM_SESSION_SECRET`, `CRM_COOKIE_SECURE` (CRM login)
- `CAMPAIGN_MAX_PER_HOUR`, `CAMPAIGN_SENDER_ADDRESS_LINE` (campaigns)
- `REVIEW_REQUEST_URL`, `REVIEW_REQUEST_DELAY_HOURS` (review requests)

`DATA_DIR` (`/var/lib/ttl-booking`) lives outside the code directory, so the deploy does not touch bookings or leads. The deploy user needs passwordless `sudo` for `systemctl restart ttl-booking`.

## CRM

A small lead CRM for the owner, served by this same process under `/crm` (the UI is in `crm-ui/`). It is off unless `CRM_PASSWORD_HASH` and `CRM_SESSION_SECRET` are both set.

What it does:

- **Leads come from three places.** A booking (created, rescheduled or cancelled, through the booking hook in `src/server.mjs`), the contact form (`POST /api/booking/contact`), and manual entry in the UI.
- **Matching is by email.** Each event finds the lead with the same email (case-insensitive). Existing fields are filled only when empty, and an existing lead's status is never changed by an event.
- **Only a booking, a contact message or a manual entry creates a lead.** A cancelled or rescheduled booking for an email with no lead is ignored, so a lead you deleted does not come back.
- **Statuses:** new, contacted, qualified, proposal, won, lost. Tags, value and next follow-up date are optional.
- **Timeline and notes.** Each lead has a timeline: `created`, `booking.booked`, `booking.rescheduled`, `booking.cancelled`, `contact.message`, `note`, `status`, `edit`. Up to 500 entries are kept per lead.
- **Attribution.** The booking's source (landing page, referrer, UTM, click id) is stored as `firstSource` and `lastSource`, owner-only.
- **CSV export:** `GET /crm/api/leads.csv` (signed in). Cells that start with `=`, `+`, `-`, `@` or a tab are prefixed with a single quote so a spreadsheet does not run them as formulas. Plain phone-style numbers such as `+1 555 0100` are left as they are.
- Storage is `leads.json` in `DATA_DIR`. Writes are atomic and the service refuses to start on a corrupt file.

### Features

The CRM features are plug-ins in `src/features/`. They load only when the CRM is on, and they share the lead store.

- **Forms** (`src/features/forms/`): build forms in the CRM. The static site has no page that shows them yet: `/f/` addresses forward to `/contact/`, and the `CrmForm` code the CRM offers was for the old Next.js site. Each submission becomes a lead. Public submissions use the `forms` limiter.
- **Website chat** (`src/features/chat/`): the service behind a chat widget (the static site does not show the widget now), with an automatic bot and live replies in the CRM Inbox. Each visitor email becomes a lead. The widget sends its poll token in the `X-Chat-Token` header.
  - **AI mode** (optional, `GEMINI_API_KEY` in `.env`): a Gemini assistant replaces the keyword rules and the email prompt. It collects name, email, phone, business and requirements, asks the visitor to confirm a summary, and then records one lead (`qualifiedBy: ai`). Visitor messages are sent to Google Gemini. `CHAT_AI_ENABLED=false` turns it off.
  - **AI settings page** (Chat > AI assistant in the CRM, owner only): add, replace or remove the Gemini API key, set the model, switch AI replies on or off, and run **Test connection**. The test makes one small real Gemini call with the key in use and shows OK or the error code (for example `ai_http_403`). It is limited to 5 runs per minute. Changes apply to the next visitor message, with no restart.
  - **Key precedence**: a key saved in the CRM overrides `GEMINI_API_KEY`, which is the fallback when no key is saved. `CHAT_AI_ENABLED=false` turns AI off either way. The settings page shows Active or Inactive.
  - **Key storage**: the key is kept encrypted (AES-256-GCM, 16-byte auth tag) in `DATA_DIR/ai-settings.json`. The encryption key is derived with HKDF from `CRM_SESSION_SECRET`. The file is created owner-only on POSIX systems. On Windows that mode does not apply, so the protection comes from the data folder's permissions. Rotating `CRM_SESSION_SECRET` does two things: it signs the owner out, and it makes the saved key unreadable. The settings page then asks you to enter the key again, and `GEMINI_API_KEY` is used until then. The API returns only the last 4 characters of the key, and visitors never receive it.
  - **Lead writes wait for confirmation**: while the AI runs, no lead is created or updated for the conversation, even when the visitor gave an email. The server shows the visitor a summary of the details, and a yes to it confirms without a model call. The lead is created once, from that summary. Until then the Inbox shows the conversation only.
  - **Takeover**: the first owner reply in the Inbox stops the AI for that conversation, and lead writes return to the normal behaviour (the lead is linked from the email then).
  - **Fallback**: if Gemini times out or errors, the rule bot answers as before (the log shows only the error code). After 40 AI replies in one conversation, the rule bot takes over.
- **Campaigns** (`src/features/campaigns/`): email broadcasts, drip sequences and review requests. Every email has an unsubscribe link (the site's `/unsubscribe/` page) and the postal address (`CAMPAIGN_SENDER_ADDRESS_LINE`).
- **Meeting links**: booked and rescheduled timeline entries get a `Meeting:` line with the booking's https meeting link (Google Meet, Zoho Meeting or `MEETING_LINK`). See `ZOHO_MEETING_LINKS` above.

Setup:

1. Generate the password hash and session secret. The password is typed (hidden) or piped in and is never stored:

   ```bash
   cd booking-server && npm run crm:password
   ```

2. Paste the two printed lines into the env file the service loads (production: `/etc/ttl-booking/booking.env`; local: `booking-server/.env`) as `CRM_PASSWORD_HASH=` and `CRM_SESSION_SECRET=`. Restart the service.

   The hash contains `$` characters. The booking server reads `.env` with `process.loadEnvFile`, which uses the value literally, so an unquoted value or one in single quotes is correct. Shells and systemd unit files may expand `$`: do not put the hash in a shell command or in a systemd `EnvironmentFile` inside double quotes, and use single quotes or no quotes there.
3. Check the startup log for `CRM: on at /crm`, and `GET /api/booking/health` should show `"crm": true`.
4. For local testing over plain http, set `CRM_COOKIE_SECURE=false`. The session cookie is Secure by default, and a browser may refuse to store it over http. Use that setting for local testing only.

Passwords are hashed with scrypt (N=2^17, r=8, p=1). Hashes made earlier with N=16384 still work. To upgrade one, run `npm run crm:password` again and restart.

Sign-in is rate limited: 5 failed attempts per client IP and 100 overall in 15 minutes. Each attempt is counted before the password is checked, so parallel requests cannot get around the limit. A successful sign-in clears that IP's failures. The global cap is high so that someone hammering the form cannot lock the owner out for long.

Sessions last 12 hours. Logout revokes the presented token on the server, so a copied cookie stops working straight away. Revocations are kept in memory only: a restart clears them, so a token copied before a restart is valid again until it expires (at most 12 hours). Changing `CRM_SESSION_SECRET` signs everyone out.

Client IP: the rate limit uses the TCP peer address. When the peer is the local reverse proxy (loopback), it uses the last `X-Forwarded-For` entry. The proxy must overwrite the header with `proxy_set_header X-Forwarded-For $remote_addr;` (as in the snippet below), not append to a client-supplied value, or clients can pick their own bucket.

Recommended extra layer: also restrict `crm.trustedtechleader.com` in nginx, with an IP allowlist (`allow` / `deny`) or HTTP basic auth. The password and rate limits do not keep strangers off the login form, and a global cap can still be used to hold the login closed for 15 minutes.

### Production checklist

- [ ] DNS: an A record `crm` pointing to the server IP (`crm.trustedtechleader.com`).
- [ ] A separate nginx server block for `crm.trustedtechleader.com` that proxies to the same process. Example to adapt (the live nginx configuration was not inspected):

  ```nginx
  server {
      listen 80;
      server_name crm.trustedtechleader.com;
      location / {
          proxy_pass http://127.0.0.1:9300/crm/;   # trailing slash: /api/leads becomes /crm/api/leads
          proxy_set_header Host $host;
          proxy_set_header X-Forwarded-For $remote_addr;   # overwrite (do not use $proxy_add_x_forwarded_for): the last hop is the real client
          proxy_set_header X-Forwarded-Proto $scheme;
          client_max_body_size 64k;
      }
  }
  ```

- [ ] TLS: `sudo certbot --nginx -d crm.trustedtechleader.com`, then confirm the redirect to https.
- [ ] `/crm` must NOT be exposed on the main `trustedtechleader.com` server block. The public site only proxies `/api/booking/`, so keep it that way. The CRM is reachable only through its own host.
- [ ] `/etc/ttl-booking/booking.env` on the server: `CRM_PASSWORD_HASH`, `CRM_SESSION_SECRET`, and leave `CRM_COOKIE_SECURE` at its default (`true`) behind https.
- [ ] Back up `leads.json` together with `bookings.json`. Both live in `DATA_DIR` (`/var/lib/ttl-booking` in the example above), so the same daily copy covers them. Leads hold personal data, so keep the backups private.
- [ ] Smoke test: `https://crm.trustedtechleader.com/` shows the sign-in page, a wrong password is refused, and `https://trustedtechleader.com/crm/` is not served by the public site.

## Operations notes

- Booking flow: each booking is checked with a fresh availability read (no cache) inside an in-process mutex, then stored. Reschedule excludes its own booking. Emails and Slack are sent after the booking is saved; failures are logged and never fail the booking.
- Restarting is safe. File mode keeps everything in `DATA_DIR`. Google mode keeps everything in Google Calendar.
- The mutex is per process. Run exactly one instance, because file mode keeps bookings in memory.
- Logs never include tokens, the refresh token, the Slack URL or the Resend key.

## Go-live checklist

1. The production env file (`/etc/ttl-booking/booking.env`) is filled in, including `OWNER_TIMEZONE` (default US Eastern; set it if `WORKING_HOURS` are in another zone), `OWNER_EMAIL`, `OWNER_NAME`, `WORKING_HOURS`, `PUBLIC_SITE_URL=https://trustedtechleader.com`, `DATA_DIR=/var/lib/ttl-booking`, and `MEETING_LINK` if you want one in emails.
2. Email is ready: the Resend domain is verified, `RESEND_API_KEY` and `EMAIL_FROM` use that domain, and `OWNER_EMAIL` is set (invites need it).
3. Slack (optional): `SLACK_WEBHOOK_URL` is set and a test message reaches the channel.
4. Google (optional): if you use it, `npm run auth` has been run, `GOOGLE_REFRESH_TOKEN` is set, and the OAuth consent screen is **In production**. Otherwise leave the `GOOGLE_*` values empty.
5. Systemd and the proxy: the unit is running and the reverse proxy forwards `/api/booking/*` (see Production). The data directory is backed up.
6. `curl https://trustedtechleader.com/api/booking/health` shows `"ok": true`, `"storage": "file"` or `"google"`, and `"email": true` and `"slack": true` if you configured them. In Google mode, `"googleAuth": "ok"` as well.
7. Test the full flow with a real booking: book a slot, check the invite arrives, reschedule it, cancel it, then reopen the manage link from the email. The page should show the booking as cancelled.
