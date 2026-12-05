# Google-first booking setup (hand-off)

Goal: bookings on trustedtechleader.com create a Google Calendar event with a Google Meet link and a Google invite email, and customers get 24h and 1h reminder emails, only for TrustedTechLeader bookings (not other meetings).

Decisions already made (do not re-ask):
- Google account to use: **devlobb@gmail.com** (owner confirmed both emails are theirs; the Gmail is used because it avoids the owner's own mail server, which is Postfix on Contabo). Confirm the exact spelling with the owner before signing in (an earlier message said develop@gmail.com).
- abdul@trustedtechleader.com stays the human contact and reply-to. It is a mailbox on the Contabo server, not a Google account. Do not change DNS, Postfix or DMARC.
- Reminders come from a free Google Apps Script, not the booking server. Do not set RESEND_API_KEY / EMAIL_FROM on production (that would duplicate reminders).

Rules for the agent:
- Never print, log, paste into chat or commit secrets: GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, `.env`.
- The owner signs in to Google and approves access themselves. The agent never handles the Google password.
- Production server: `ssh contabo` (root). Booking service: systemd unit `ttl-booking`, env file `/opt/trustedtechleader/booking-server/.env` (chmod 600), listens on 127.0.0.1:9300 behind the reverse proxy at `/api/booking/`.
- Back up `.env` before editing. Do not restart anything without telling the owner. Do not commit or push unless asked.

## Part 1. Google Cloud (owner does the clicks, agent guides)

Signed in as devlobb@gmail.com at console.cloud.google.com:
1. Create a project, e.g. "TTL Booking".
2. APIs & Services > Library: enable **Google Calendar API**.
3. OAuth consent screen: User type External. App name "TrustedTechLeader Booking". Add scopes `.../auth/calendar.events` and `.../auth/calendar.freebusy`. Add devlobb@gmail.com as test user.
4. **Publish the app: set Publishing status to "In production"** (otherwise the refresh token expires after 7 days and bookings silently fall back or fail). The "unverified app" warning on sign-in is expected for personal use.
5. Credentials > Create OAuth client ID > type **Desktop app**. Keep the client ID and secret private.

## Part 2. Dedicated booking calendar

In Google Calendar (devlobb@gmail.com): create a new calendar named "TTL Bookings". Copy its **Calendar ID** (Settings > Integrate calendar). Purpose: the reminder script and the booking events stay separate from the owner's other meetings, while the owner's main calendar still blocks booking slots.

## Part 3. Get the refresh token (on the owner's PC, not the server)

`npm run auth` uses a loopback server on 127.0.0.1 and needs a browser, so run it locally:
1. In `booking-server/.env` (local, git-ignored) set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
2. `cd booking-server && npm run auth`, open the printed URL, sign in as devlobb@gmail.com, approve.
3. Copy the printed `GOOGLE_REFRESH_TOKEN=...` line. If none is printed, remove the app at https://myaccount.google.com/permissions and run again.

## Part 4. Production server settings

Edit `/opt/trustedtechleader/booking-server/.env` on the server, adding:

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REFRESH_TOKEN=...
BOOKING_CALENDAR_ID=<TTL Bookings calendar id>
BUSY_CALENDAR_IDS=primary
OWNER_EMAIL=devlobb@gmail.com
```

Keep the existing OWNER_TIMEZONE, WORKING_HOURS, SLACK_WEBHOOK_URL. Do NOT set RESEND_API_KEY / EMAIL_FROM. Then `systemctl restart ttl-booking` (tell the owner first) and check `curl -s http://127.0.0.1:9300/health`: it should report storage mode `google` and a healthy `googleAuth`. If `BOOKING_CALENDAR_ID` and `BUSY_CALENDAR_IDS` ids do not match as expected, see booking-server/README.md "Calendar ids".

Note: existing file-mode bookings (including the QA test booking from 2026-11-30, Dec 2 7:30 PM PKT) are NOT migrated. Cancel or ignore the test booking.

## Part 5. Reminder script (Apps Script)

Files in `booking-server/google-apps-script/` (reviewed, never run on Google yet): `ttl-reminders.gs` and `README.md`.
1. Sign in as devlobb@gmail.com at script.google.com, new project, paste `ttl-reminders.gs`.
2. Services (+) > add **Google Calendar API** (v3, identifier `Calendar`).
3. Set `CALENDAR_ID` at the top to the TTL Bookings calendar id.
4. Run `previewNextReminders` first (sends nothing, writes nothing), read the log.
5. Run `installTrigger` (every 15 minutes), approve the permissions.
6. Free Gmail limit is about 100 emails/day, plenty for this.

## Part 6. End-to-end test (needs the owner's OK before submitting on production)

1. Book one slot on https://trustedtechleader.com/book/ with a Gmail test address, then a second with an Outlook test address, both owned by the owner.
2. Check: event appears on the TTL Bookings calendar with a Meet link; the invite email arrives in the inbox (not spam); Slack alert arrives; the confirmation screen works.
3. Check the manage link: reschedule, then cancel (confirm the Google update/cancel email and the Slack message).
4. Confirm the booking event has the private tag `ttlBooking=1` (Calendar API events.get) so the script's filter matches, and that other meetings on the main calendar are untouched.
5. Wait for / simulate the reminder window (book a slot about 24h and 1h ahead if needed) and confirm exactly one email per reminder.
6. Verify the first Apps Script write kept `ttlBooking=1` (patch merges private keys, believed but unverified).

## Known limits and open items
- Reminder script tracks moves only 45 days ahead (`TRACK_DAYS`); server allows up to 365 (`MAX_DAYS_AHEAD`, default 30).
- Invites show devlobb@gmail.com as organizer. A brand Gmail would look more professional (optional, later: rerun Part 3 with the new account and swap the three GOOGLE_* values and calendar ids).
- Customers on non-Google/Outlook providers may need to accept the invite or use "Add to calendar".
- Console 404 on /book/ and /book/manage/ (unidentified resource) is a separate minor issue.
- The `fix/booking-notifications` branch is the current working branch; the script folder is untracked.
