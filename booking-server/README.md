# Booking server

Node service behind the `/book/` page of trustedtechleader.com. It checks availability in Google Calendar, creates discovery-call events with a Google Meet link, sends emails (Resend) and Slack messages, and runs the reminder job.

- No database. Google Calendar is the source of truth; each booking is an event with private extended properties (`ttlBooking`, `ttlTokenHash`, reminder flags, visitor timezone).
- Manage links use a random token. Only its SHA-256 hash is stored on the event.
- Only dependency: `luxon` (timezone math). Uses `node:http` and the global `fetch`. Node 22 or newer.

## Layout

| Path | Purpose |
| --- | --- |
| `src/server.mjs` | HTTP routes, CORS, body limit, rate limits, graceful shutdown (entry point) |
| `src/bookings.mjs` | Book, cancel, reschedule, manage; in-process mutex; freeBusy cache |
| `src/slots.mjs` | Pure slot generation (working hours, notice, buffers, DST-safe) |
| `src/google.mjs` | Google Calendar and OAuth token client (no SDK) |
| `src/reminders.mjs` | 24h and 1h reminder interval job |
| `src/notify-email.mjs`, `src/notify-slack.mjs`, `src/templates.mjs` | Notifications, all user input escaped |
| `src/config.mjs`, `src/validate.mjs` | Env parsing and request validation |
| `scripts/google-auth.mjs` | One-time OAuth helper that prints the refresh token |
| `test/` | `node:test` suite, no network access |
| `.env.example` | All variables with comments |

## Setup

### 1. Google Cloud project and OAuth client

1. In the Google Cloud Console, create a project (for example `trustedtechleader-booking`).
2. APIs & Services, Library: enable **Google Calendar API**.
3. APIs & Services, OAuth consent screen:
   - User type: External, app name, support email, developer email.
   - Scopes: add `https://www.googleapis.com/auth/calendar.events` and `https://www.googleapis.com/auth/calendar.freebusy`.
   - Test users: add the owner Google account.
   - **Click "Publish app" and set the status to "In production".** Unverified is fine for your own account. If the app stays in "Testing", Google expires refresh tokens after 7 days and bookings stop working.
4. APIs & Services, Credentials, Create credentials, OAuth client ID, type **Desktop app**. Copy the client ID and client secret.

### 2. Refresh token

Put the client ID and secret in `booking-server/.env` (see below), then run:

```bash
cd booking-server
npm install
npm run auth
```

Open the printed URL, sign in with the owner account, and approve. The terminal prints `GOOGLE_REFRESH_TOKEN=...`. Paste it into `.env`. Treat it as a password.

If Google returns no refresh token, remove the app at https://myaccount.google.com/permissions and run `npm run auth` again.

### 3. Resend (email)

1. In Resend, add the domain (for example `trustedtechleader.com`) and create the DNS records it shows (SPF, DKIM, and the optional DMARC record). Wait until the domain shows as verified.
2. Create an API key with sending access. Put it in `RESEND_API_KEY`.
3. Set `EMAIL_FROM` to an address on the verified domain, for example `TrustedTechLeader <booking@trustedtechleader.com>`.

Without these, bookings still work, emails are skipped, and a warning is logged.

### 4. Slack (optional)

1. Create a Slack app (api.slack.com/apps), enable **Incoming Webhooks**, and add a webhook to the channel you want.
2. Put the URL in `SLACK_WEBHOOK_URL`. Treat it as a secret.

### 5. `.env`

```bash
cp .env.example .env
```

Fill in at least `OWNER_TIMEZONE` (IANA name, e.g. `Europe/Berlin`), `OWNER_EMAIL`, the Google values, and `WORKING_HOURS`. `WORKING_HOURS` is JSON keyed `mon`..`sun`, with windows like `"09:00-17:00"` in `OWNER_TIMEZONE`. Keep it on one line.

`.env` is git-ignored. Restrict it on the server: `chmod 600 .env`.

## Local development

```bash
cd booking-server
npm install
npm start            # listens on 127.0.0.1:9300
npm test             # node --test, no network
```

Point the frontend at the local server. This is a build-time variable for the static export:

```bash
NEXT_PUBLIC_BOOKING_API=http://localhost:9300/api/booking npm run dev
```

Check the server:

```bash
curl http://127.0.0.1:9300/api/booking/health
```

Without Google variables, `health` works and reports `"google": false`. The booking endpoints return `503 {"error":"not_configured"}`.

Note: the default `ALLOWED_ORIGINS` contains only the production site. Add `http://localhost:9100` (or your dev origin) to `ALLOWED_ORIGINS` in `.env` for local frontend work. The `.env.example` already lists it.

## HTTP API

Prefix `/api/booking`. All responses are JSON. Errors look like `{ "error": "<code>", "message": "<text>" }`.

| Method and path | Purpose | Notes |
| --- | --- | --- |
| `GET /health` | `{ ok, google, email, slack }` | Never rate limited |
| `GET /config` | Meeting length, owner name and timezone, max days ahead | |
| `GET /slots?from=YYYY-MM-DD&to=YYYY-MM-DD` | Free slot starts (UTC ISO strings) | Max 31 days. Cached 60 s |
| `POST /book` | Create booking (201) | Body: `start`, `name`, `email`, `company?`, `website?`, `need`, `timezone`, `hp?` |
| `GET /manage?token=...` | Booking details | 404 `not_found` if unknown |
| `POST /cancel` | Cancel (`{ token, reason? }`) | 410 `too_late` if already started |
| `POST /reschedule` | Move booking (`{ token, start }`) | 410 `too_late`, 409 `slot_taken` |

Limits: body max 16 KB, `application/json` required for POST, 30 GET requests per minute per IP, 5 POST requests per 10 minutes per IP (429 `rate_limited`). Honeypot: a non-empty `hp` returns a fake 200 and does nothing.

## Production

The service runs on the VPS under systemd and listens only on `127.0.0.1:9300`. The reverse proxy forwards `/api/booking/*` to it, so the static site and the API share one origin (the CSP in `public/_headers` requires this).

Create the service user and directory, copy the code, and install production dependencies:

```bash
sudo useradd --system --home /opt/trustedtechleader --shell /usr/sbin/nologin trustedtechleader
sudo install -o trustedtechleader -g trustedtechleader -m 600 /dev/null /opt/trustedtechleader/booking-server/.env
# then edit the .env file with the production values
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

[Install]
WantedBy=multi-user.target
```

Then: `sudo systemctl daemon-reload && sudo systemctl enable --now ttl-booking`. Logs: `journalctl -u ttl-booking -f`.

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

The service trusts `X-Forwarded-For` only when the connection comes from loopback. That is why the proxy must overwrite the header, as shown above.

### Deploy script

The GitHub Action SSHes into the VPS and runs `/opt/trustedtechleader/deploy.sh`. Add these lines to that script, after the static site is updated:

```bash
cd /opt/trustedtechleader/booking-server && npm ci --omit=dev
sudo systemctl restart ttl-booking
```

The user running the script needs passwordless `sudo` for `systemctl restart ttl-booking` (or a narrow sudoers rule).

Important: `deploy.sh` and the reverse-proxy configuration on the VPS were not inspected while writing this README. The snippets above are examples to adapt, not verified against the live server.

## Operations notes

- Booking flow: each booking is checked with a fresh `freeBusy`/event listing inside an in-process mutex, then inserted. Reschedule excludes its own event. Emails and Slack are sent after the booking is saved; failures are logged and never fail the booking.
- Reminders: every `REMINDER_INTERVAL_MINUTES` (default 5), the job looks at bookings starting in the next 25 hours. Flags are written only after a successful send, so a failed send is retried on the next run. Bookings made less than 24 h (or 1 h) ahead have the matching reminder marked as done at booking time.
- Restarting the service is safe: state lives in Google Calendar.
- The mutex is per process. Run exactly one instance.
- Logs never include tokens, the refresh token, the Slack URL or the Resend key.
