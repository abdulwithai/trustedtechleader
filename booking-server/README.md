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
| `scripts/google-auth.mjs` | One-time helper that prints a Google refresh token (Google mode only) |
| `test/` | `node:test` suite. No network access |
| `.env.example` | All variables with comments |

## Quick start (no Google, no .env needed)

```bash
cd booking-server
npm install
npm start            # listens on 127.0.0.1:9300, bookings go to ./data/bookings.json
npm test             # 143 tests, no network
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
- `PUBLIC_SITE_URL`: builds manage links (`<PUBLIC_SITE_URL>/book/manage/#token=...`). For local frontend work, use `http://localhost:9100`.
- `DATA_DIR`: file storage directory. A relative path is resolved against the `booking-server/` folder (not the current directory), and the absolute path is logged at startup. Files are created owner-only (directory 0700, file 0600 on POSIX systems). In production use `/var/lib/ttl-booking`. It must survive deploys, and it must be backed up.
- `MEETING_LINK` (optional, file mode): a meeting URL for emails and Slack. Google mode uses its own Meet link.
- `WORKING_HOURS`: JSON keyed `mon`..`sun`, windows like `"09:00-17:00"` in `OWNER_TIMEZONE` (US Eastern by default). Keep it on one line.
- `RESEND_API_KEY`, `EMAIL_FROM`: email (see below). `SLACK_WEBHOOK_URL`: Slack (see below).
- `BOOKING_MAX_PER_HOUR` (default `10`, allowed 1 to 1000) and `BOOKING_MAX_PER_DAY` (default `30`, allowed 1 to 10000): a global cap on new bookings across all clients, over a rolling hour and a rolling 24 hours. Only `POST /book` is capped. Requests refused by validation, a taken slot or the honeypot do not count. When the cap is reached, `POST /book` returns `429` with code `booking_capacity` and a `Retry-After` header, and the server sends one Slack alert (no visitor data) until the cap clears. The count is in memory, so it resets when the server restarts. Under concurrent requests, a slot can be held briefly by a request that later fails, so a real visitor may see the cap a little early. Raise these values before a launch or an event.

`.env` is git-ignored. Restrict it on the server: `chmod 600 .env`.

### Time zones

Bookings work like Calendly. Visitors only ever see times in their own time zone, with its friendly name, for example "Monday, December 7, 2026 at 5:00 AM Eastern Time (EST)". The page asks for the visitor zone when they book, and it is stored with the booking. If the zone is missing or invalid, the server falls back to America/New_York.

The owner's zone (`OWNER_TIMEZONE`) only sets when `WORKING_HOURS` apply. It is never shown to visitors: not in emails, in invite files (`.ics` times are UTC, and the text has no zone), or in `GET /config` (which no longer returns `ownerTimezone`). In Google Calendar mode, event times sent to Google (and so Google's own invite, update and cancel emails) use the visitor's zone, never `OWNER_TIMEZONE`. Owner-side all-day busy blocks still use `OWNER_TIMEZONE`. Owner emails and Slack messages label each time on its own line: `Customer: ... (Central Time)`, then `<Zone> (your hours): ...` for `OWNER_TIMEZONE` only when its offset differs from the customer's, then `Your local time: ...` for `OWNER_LOCAL_TIMEZONE` only when its offset differs from both. Owner messages do not repeat the visitor zone id; the customer line names the zone. Reschedules show the previous times the same way (`Previously, ...`).

### Email (Resend)

1. In Resend, add the domain (for example `trustedtechleader.com`), create the DNS records it shows, and wait until it is verified.
2. Create an API key with sending access. Put it in `RESEND_API_KEY`.
3. Set `EMAIL_FROM` to an address on that domain, for example `TrustedTechLeader <booking@trustedtechleader.com>`.

Without these, bookings still work and emails are skipped with a warning. File-mode invites are sent as Resend `attachments` (`filename: invite.ics`, base64 `content`, `content_type: text/calendar; charset=utf-8; method=REQUEST|CANCEL`). Check the attachment fields against the current Resend API reference, because this was not verified against the live API.

### Slack (optional)

1. Create a Slack app (api.slack.com/apps), enable **Incoming Webhooks**, and add a webhook to the channel you want.
2. Put the URL in `SLACK_WEBHOOK_URL`. Treat it as a secret.

### Cloudflare Turnstile (optional, anti-bot)

Turnstile adds a CAPTCHA to the booking form. It turns on only when **both** variables are set:

1. In the Cloudflare dashboard, go to Turnstile, choose **Add widget**, and add the hostname `trustedtechleader.com` (the widget works on that domain only). Pick the **Managed** mode.
2. Put the **Site key** in `TURNSTILE_SITE_KEY` (public: the server sends it to the page through `GET /config`) and the **Secret key** in `TURNSTILE_SECRET_KEY` (private: never logged, never returned).
3. Restart the service.

- Unset (or both empty) means off. Behavior is exactly as before, and `/config` returns `turnstileSiteKey: null`.
- Setting only one of the two is a startup error, so a half-configured CAPTCHA cannot go live by accident.
- Fail closed: a missing or failed check on `POST /book` never creates a booking. A visitor who fails the check gets 400 `captcha_failed`. If Cloudflare cannot be reached (or the secret is wrong), they get 503 `captcha_unavailable` with the email fallback. A failed check does not use up the booking cap. Cancel, reschedule and manage are not affected.
- Local testing only: Cloudflare publishes dummy keys that always pass (site `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`). Never use them in production.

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

## HTTP API

Prefix `/api/booking`. All responses are JSON. Errors look like `{ "error": "<code>", "message": "<text>" }`.

| Method and path | Purpose | Notes |
| --- | --- | --- |
| `GET /health` | `{ ok, google, email, slack, storage, googleAuth }` | Never rate limited. `storage` is `file` or `google`. `googleAuth` is `ok`, `error` or `unknown` (Google mode only) |
| `GET /config` | Meeting length, owner name, max days ahead, `emailEnabled` (true when Resend is configured, so the page only promises an emailed invite when it is true), `turnstileSiteKey` (public key when Turnstile is on, else null) | |
| `GET /slots?from=YYYY-MM-DD&to=YYYY-MM-DD` | Free slot starts (UTC ISO strings) | Max 31 days. Google mode caches 60 s. Optional `X-Booking-Token` header (below) |
| `POST /book` | Create booking (201) | Body: `start`, `name`, `email`, `company?`, `website?`, `need`, `timezone`, `hp?`, `source?` (visitor attribution, see below), and `turnstileToken` when Turnstile is on |
| `POST /manage` | Booking details, body `{ token }` | 404 `not_found` if unknown. `status` is `confirmed` or `cancelled` |
| `POST /cancel` | Cancel (`{ token, reason? }`) | The booking is kept with status cancelled (not deleted). 410 `too_late` if already started, 409 `already_cancelled` |
| `POST /reschedule` | Move booking (`{ token, start }`) | 410 `too_late`, 409 `already_cancelled`, 409 `slot_taken` |

Errors from `/book`: 400 `captcha_failed` (Turnstile on, token missing or rejected), 503 `captcha_unavailable` (Turnstile on, Cloudflare check unavailable; fail closed), 409 `slot_taken` (the slot is gone, or the start is outside the bookable window), 409 `booking_limit` (the email already has 2 upcoming calls), 400 `invalid_input` (malformed input only).

Manage links look like `https://<PUBLIC_SITE_URL>/book/manage/#token=<token>`. The token is in the URL fragment, so it does not reach server or proxy logs or analytics. The frontend sends it to `POST /manage` in the body.

**`X-Booking-Token` on `GET /slots`.** The reschedule picker sends the token. If it is valid for an upcoming, confirmed booking, that booking is ignored when computing busy time. Its own time and buffer-adjacent times stay available. Results are not cached in that case. An invalid or unknown token is silently ignored.

Limits: body max 16 KB, `application/json` required for POST, 30 GET requests per minute per IP, 30 `/manage` requests per minute per IP, 10 writes per 10 minutes per IP (429 `rate_limited`). Honeypot: a non-empty `hp` returns a fake 200 (`start` as submitted, `manageUrl` = `<PUBLIC_SITE_URL>/book/`) and does nothing.

## Visitor attribution (owner only)

The booking form sends an optional `source` object: where the visitor came from and which pages they viewed in that browser session. It is only there to show the owner how visitors find the site.

Payload (every key optional; unknown keys are ignored):

```json
{
  "landing": "/services/seo/",
  "referrer": "https://www.google.com/search",
  "bookFrom": "/industries/hvac/",
  "utm": { "source": "newsletter", "medium": "email", "campaign": "spring", "term": "", "content": "" },
  "clickId": "gclid",
  "pages": ["/services/seo/", "/industries/hvac/", "/book/"]
}
```

- `landing`, `referrer`, `bookFrom` and each `pages` entry: strings, max 200 characters. `utm` values: max 100 characters each. Control characters and line breaks are removed.
- `clickId`: only `gclid`, `fbclid` or `msclkid` (the name of the ad click id, never its value). Any other value is dropped.
- `pages`: at most 10 entries, the most recent pages of the session, ending with the booking page.
- Anything malformed is dropped silently. Attribution never rejects a booking, and `source` is never required.

Storage: in the Google event's private extended property `ttlSource` (compact JSON, kept under 900 characters; the oldest pages are dropped first if needed) or, in file mode, in the booking record's `source` field. Reschedules and cancellations keep it.

Where it shows: the owner Slack message (an "Origin" section) and the owner email (an "Origin:" block) for booked, rescheduled and cancelled bookings. Not in reminders. Not in visitor emails, the visitor calendar invite (ICS), the Google event description, or any API response. When there is no source, owner messages are unchanged.

Privacy: the frontend (`src/lib/attribution.ts`) records and sends nothing when the visitor has opted out of analytics (`ttl_consent` is `denied`, Global Privacy Control is on, or the visitor is in an opt-in region with no saved choice). The record is kept in `sessionStorage` under `ttl_attr` for the browser session only. Values are escaped for Slack and HTML and cut to length before they are shown.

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

The service runs under systemd and listens only on `127.0.0.1:9300`. The reverse proxy forwards `/api/booking/*` to it, so the static site and the API share one origin (the CSP in `public/_headers` requires this).

Create the service user, the data directory and the code location:

```bash
sudo useradd --system --home /opt/trustedtechleader --shell /usr/sbin/nologin trustedtechleader
sudo install -d -o trustedtechleader -g trustedtechleader -m 750 /var/lib/ttl-booking
sudo install -o trustedtechleader -g trustedtechleader -m 600 /dev/null /opt/trustedtechleader/booking-server/.env
# edit the .env file with production values, including DATA_DIR=/var/lib/ttl-booking
```

`/etc/systemd/system/ttl-booking.service`:

```ini
[Unit]
Description=TrustedTechLeader booking API
After=network-online.target
Wants=network-online.target

[Service]
User=trustedtechleader
WorkingDirectory=/opt/trustedtechleader/booking-server
EnvironmentFile=/opt/trustedtechleader/booking-server/.env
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
    proxy_set_header X-Forwarded-For $remote_addr;   # replaces the header, so the first hop is the real client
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

### Deploy script

The GitHub Action SSHes into the VPS and runs `/opt/trustedtechleader/deploy.sh`. Add these lines to that script, after the static site is updated:

```bash
cd /opt/trustedtechleader/booking-server && npm ci --omit=dev
sudo systemctl restart ttl-booking
```

The deploy user needs passwordless `sudo` for `systemctl restart ttl-booking` (or a narrow sudoers rule). `DATA_DIR` lives outside the code directory, so the deploy does not touch bookings.

Important: `deploy.sh` and the reverse-proxy configuration on the VPS were not inspected while writing this README. The snippets above are examples to adapt, not verified against the live server.

## Operations notes

- Booking flow: each booking is checked with a fresh availability read (no cache) inside an in-process mutex, then stored. Reschedule excludes its own booking. Emails and Slack are sent after the booking is saved; failures are logged and never fail the booking.
- Restarting is safe. File mode keeps everything in `DATA_DIR`. Google mode keeps everything in Google Calendar.
- The mutex is per process. Run exactly one instance, because file mode keeps bookings in memory.
- Logs never include tokens, the refresh token, the Slack URL or the Resend key.

## Go-live checklist

1. `.env` on the server is filled in, including `OWNER_TIMEZONE` (default US Eastern; set it if `WORKING_HOURS` are in another zone), `OWNER_EMAIL`, `OWNER_NAME`, `WORKING_HOURS`, `PUBLIC_SITE_URL=https://trustedtechleader.com`, `DATA_DIR=/var/lib/ttl-booking`, and `MEETING_LINK` if you want one in emails.
2. Email is ready: the Resend domain is verified, `RESEND_API_KEY` and `EMAIL_FROM` use that domain, and `OWNER_EMAIL` is set (invites need it).
3. Slack (optional): `SLACK_WEBHOOK_URL` is set and a test message reaches the channel.
4. Google (optional): if you use it, `npm run auth` has been run, `GOOGLE_REFRESH_TOKEN` is set, and the OAuth consent screen is **In production**. Otherwise leave the `GOOGLE_*` values empty.
5. Systemd and the proxy: the unit is running and the reverse proxy forwards `/api/booking/*` (see Production). The data directory is backed up.
6. `curl https://trustedtechleader.com/api/booking/health` shows `"ok": true`, `"storage": "file"` or `"google"`, and `"email": true` and `"slack": true` if you configured them. In Google mode, `"googleAuth": "ok"` as well.
7. Test the full flow with a real booking: book a slot, check the invite arrives, reschedule it, cancel it, then reopen the manage link from the email. The page should show the booking as cancelled.
