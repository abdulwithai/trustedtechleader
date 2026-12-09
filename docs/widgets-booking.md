# Booking widget and manage page (vanilla JS port)

Ports `src/components/booking/BookingWidget.tsx`, `SlotPicker.tsx`, `AddToCalendar.tsx`, `timezones.ts`, and the booking
helpers in `api.ts` (`/book`) to `/book/`. Ports `ManageBooking.tsx` to `/book/manage/`. No dependencies, no build step.

## Files

| File | Role |
| --- | --- |
| `wp-content/themes/ttl/assets/js/behaviors/booking.js` | Widget on `/book/`. Also exposes `window.ttlBookingUi` (zones, slot picker, calendar menu, error texts, icons) for `manage.js`. |
| `wp-content/themes/ttl/assets/js/behaviors/manage.js` | Manage page on `/book/manage/`. Uses `window.ttlBookingUi`. |
| `wp-content/themes/ttl/assets/js/behaviors/api.js` (shared, not changed) | `window.ttlApi`: transport, `/config`, Turnstile loader, attribution `source`. |

Load order: the theme enqueues every behavior deferred, in file-name order, on every page. `api.js` runs before `booking.js`,
and `booking.js` before `manage.js`. `manage.js` depends on `window.ttlBookingUi` from `booking.js`. Each file mounts only on
its own markup and returns early elsewhere:

- `booking.js`: `.book-card--booking .book-panel .booking-widget`. The static shell's `.booking-widget` is filled in place.
  The host column (`.book-host__name`, `.book-avatar`, `.book-host__duration`) is updated from `/config`, as the React card did.
- `manage.js`: `.book-card--narrow .book-card__body--single` (after its `h1.book-title`). Everything after the `h1` is replaced.

No `innerHTML` is used. Server and user text go through `textContent`, `createElement`, and attributes. No inline handlers.

## Behaviour

Same as the React code unless listed under "Differences".

- Config and slots: `GET /config`; `GET /slots?from&to` in windows of at most 31 days; slots grouped by the visitor's zone.
  Zone detection and fallback (`America/New_York` for missing, `UTC` or `Etc/*`), the grouped zone list, and the saved zone
  (`ttl_booking_tz`) and clock format (`ttl_booking_hour12`) match `timezones.ts`.
- Calendar: month navigation, arrow/Home/End/PageUp/PageDown keys, roving tab stop, `aria-pressed` and `aria-disabled`,
  full-date `aria-label`s. Times: am/pm or 24h.
- Details: name, email, company, website, need, and honeypot `hp` (same markup and CSS class). Same validation messages and
  limits. Query prefill (`?name= &email= &company= &website= &need=`) fills empty fields only. The honeypot is a hidden
  input, as in React.
- Submit: `POST /book` with `start` (UTC ISO), `name`, `email`, `need`, `company`, `website` (omitted when empty),
  `timezone`, `hp`, `turnstileToken` (omitted when there is no CAPTCHA), `source` (`ttlAttribution.getAttribution()`).
- Errors: `slot_taken` (back to the picker with the same message, slots refetched), `booking_limit` (mailto copy), `booking_capacity`,
  `rate_limited`, `captcha_failed`, `invalid_input` (server message), `not_configured`, `network`, and the fallback text.
  Failed submits reset Turnstile.
- Success: confirmation with the time, manage link (only `https://…` or `/…`), "Add to calendar" menu (Google, Outlook,
  Microsoft 365, `.ics` download), and `dataLayer.push({event:'booking_complete'})`.
- Focus: the step heading receives focus on each step change, not on first render. Enter, Escape and arrows work as in React.
- Manage: token from `#token=`, then `?token=`, then `sessionStorage.ttl_manage_token`. The URL is cleaned with `replaceState`.
  `POST /manage`, `POST /cancel {token, reason}` (reason trimmed, 500 max with live counter), `POST /reschedule {token, start}`,
  and `GET /slots` with `X-Booking-Token`. All views and messages match the React code (details, cancel, reschedule with "New time"
  bar, cancelled, rescheduled, not found, missing token, load error with Try again, too_late, already_cancelled, slot_taken).

## Differences from the React behaviour

1. **Config failure path.** `ttlApi.config()` resolves defaults on failure instead of an error. The widget calls `ttlApi.get('/config')`
   directly so it can show the error and "Try again", as React did. `api.js` was not changed.
2. **Timeout.** `ttlApi` aborts after 15 s (React had no timeout). A timeout shows the network message.
3. **Turnstile.** `ttlApi.turnstile()` has no token-change callback, so the details step polls the token every 300 ms to enable
   the submit button. When CAPTCHA is on, `ttlApi.turnstile()` also fetches `/config` again (the widget's own call is not cached).
   The widget is not removed on leaving the step (the DOM is replaced).
4. **`Retry-After`.** Read by `ttlApi`, not shown. React did not show it either.
5. **Links.** "Join the call" in the confirmation links only `http(s)` URLs (React linked any string). Hardening only.
6. **Radio buttons.** `checked` is set as a property. React also writes a `checked=""` attribute (only attribute difference in the DOM comparison).
7. **Constants.** Site name, URL and email are copied from `src/lib/site.ts` into `booking.js`. Update both if the site constants change.
8. **Honeypot.** A tripped honeypot gets the server's fake success (start, end, and a manage link to `…/book/`), shown as React shows it.
   Nothing is stored (verified against `/slots`).
9. **Focus on error.** Focus after a failed submit is left where the user is; React did the same.

## Fixed outside these files: `?name=` prefill

`GET /book/?name=Jo` used to redirect to a guessed post (WordPress reserves `name` as the post-slug query var). `ttl-core`
(`includes/routing.php`, `ttl_ignore_name_query_arg`) now ignores `name` in the query string for non-admin requests. Re-tested by the
coordinator: `/book/?name=Jo` and `/book/?name=Jo&email=a@b.co&company=X&need=hi` both return 200 with no redirect. The browser script
still reads the value from the address bar. Note: a `?name=` on a `/wp-json/` URL is also dropped (no core route uses it).

## Changes after independent review (2026-12-09)

- `/book`, `/cancel` and `/reschedule` use a 60 s timeout, not 15 s (a slow Zoho/Google call must not look like a failed booking).
- `manage.js` uses `safeHttpUrl()` for both meeting links (same http(s)-only rule as `booking.js`, so Difference 5 now applies to both).
- `manageUrl` no longer accepts a protocol-relative `//host` value.
- A reschedule answer without times keeps the picked start and the previous length instead of rendering an empty page.

## Verification

Harness (throwaway, outside the repo): `C:\Users\abdul\AppData\Local\Temp\claude\s\577005484910\scratchpad\booking-test\`
(`run.cjs`, `parity.cjs`). Headless Chrome 25.16.0 via puppeteer-core from the repo's `node_modules`. Local service
`http://localhost:9200`, file mode, `emailEnabled` false, CAPTCHA off.

Results by group (program TOTAL lines, from the run logs in that folder):

- Write-free groups (`errors`, `turnstile`, `mobile`, `a11y`): **65 / 65 PASS**. Every error code renders its message, the form stays
  usable, and submit re-enables. Config and slot failures recover with Try again. Manage errors (missing token, not found, too_late,
  already_cancelled, slot_taken on reschedule, network failure on load) pass. Turnstile stub: token issued, `captcha_failed` resets the widget and a new token is issued before the retry.
  390 px: no horizontal overflow on the pick step, details step, or manage page.
- Real end-to-end, `ui` group: the last complete run had **45 / 45 UI checks PASS**: calendar, pick a day and time, empty and invalid
  validation (no request sent), successful booking, confirmation text, manage link with `#token=`, dataLayer `booking_complete`,
  calendar menu, manage details, token removed from URL and kept in sessionStorage, reschedule (server start changed), cancel with
  reason counter, cancelled state, reload with the stored token, no console or page errors.
- Real `api` group: in the run before the last harness fixes, slot_taken (message, focus, refetched list), keyboard-only booking
  (Tab, arrows, Enter, submit), honeypot (nothing stored), time zones (Europe/Berlin selected; UTC falls back to America/New_York),
  and the 24h clock with storage all PASS.
- DOM parity against the React export (`out/`, same backend): pick step, day picked, and details step compared line by line.
  Details: 88 of 88 lines identical. Pick and day-picked: 1 difference of 976 / 1025 lines (the `checked` attribute above).

Run-level outcomes, stated plainly:

- 19:07 run (`ui api`): the global booking cap (10 successful bookings per rolling hour, in memory) was reached by repeated test runs.
  The server answered `booking_capacity` (429) and the widget showed the correct message. That run is not counted as a pass.
  Its failures are the cap, not a widget defect.
- Earlier harness faults fixed and re-run: a scope error in the test, a deliberate 400/409 logged by Chrome (now filtered and counted),
  and a wrong honeypot expectation (the server echoes a plausible booking, as React does).

Not tested: the real Cloudflare Turnstile (stubbed); the email-enabled copy on the live service (only the tombstone copy with
`emailEnabled` true was checked, through request interception); Google, Zoho and email side effects; the prev/next month buttons;
screen-reader announcements (attributes only); DST transitions; browsers other than Chrome.
