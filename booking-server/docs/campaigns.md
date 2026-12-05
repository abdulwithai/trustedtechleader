# Campaigns (CRM feature)

Email broadcasts to segments of CRM leads, drip sequences that start from a booking, form, chat, contact message or tag, and automatic review requests after calls.

Code: `src/features/campaigns/`. CRM screen: `crm-ui/campaigns.js` and `crm-ui/campaigns.css`. Site unsubscribe page: `src/app/unsubscribe/page.tsx` with `src/components/unsubscribe/UnsubscribeClient.tsx`. Data: `DATA_DIR/campaigns.json`.

## Deliverability limits (read first)

Sending goes through the Zoho Mail API from a normal mailbox. Zoho Mail is not a bulk mail service:

- Zoho rate-limits outside sending to roughly 50 to 500 emails an hour, depending on reputation, and forbids bulk mail. This feature stays well inside that: the default cap is 30 an hour.
- Broadcasts are limited to 500 recipients each. Larger lists must go through a bulk provider, which this feature does not support.
- The sender cannot set a reply-to field or custom headers (such as `List-Unsubscribe`), so the unsubscribe link is in the body only.
- Only email people who asked to hear from you. Suppress anyone who asks to stop, at once.

If the list or volume grows beyond this, move broadcasts to a bulk email provider. Keep the drips and review requests here, since they are one-to-one follow-ups.

## Settings (environment)

Read from `process.env` by the feature. Bad values fall back to the default and log a warning. Numbers outside the range are clamped.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CAMPAIGN_MAX_PER_HOUR` | `30` | Emails sent per rolling hour (1 to 300). |
| `CAMPAIGN_SENDER_ADDRESS_LINE` | empty | Postal address in every email footer (CAN-SPAM). **Empty means nothing is sent**, and broadcasts cannot be scheduled. A warning is logged at startup. |
| `REVIEW_REQUEST_URL` | empty | `https` link to your review page. Empty turns review requests off. |
| `REVIEW_REQUEST_DELAY_HOURS` | `2` | Hours after a call ends before the request goes out (0 to 720). |

Campaign features load only when the CRM is on (`CRM_PASSWORD_HASH` and `CRM_SESSION_SECRET` set).

## How it runs

A job runs every minute (`intervalMs` 60000). In order:

1. **Triggers.** For each active sequence, leads are enrolled once. A booking, form, chat or contact trigger uses the lead's first such event (the timeline's first non-"created" origin event); the event must be on or after the sequence's activation time. A tag trigger enrols any lead carrying the tag (case-insensitive). Manual sequences enrol by email from the CRM only.
2. **Broadcasts.** A scheduled broadcast whose time has come resolves its segment against the leads at that moment. Suppressed addresses and duplicate addresses are skipped, and each remaining recipient gets one queued email.
3. **Drips.** Each enrolment whose step is due queues that step's email, then moves to the next step with its wait applied. The last step completes the enrolment.
4. **Review requests.** Due requests are queued (only while `REVIEW_REQUEST_URL` is set).
5. **Send.** Queued emails are sent oldest first, up to the cap in any rolling hour, and at most a 60th of the cap in one minute (so a burst spreads across the hour). Each email is saved as `sending` before the transport is called, and `sent` (with the completion time) only after it returns. Items in flight count toward the cap.
   - A definite refusal (an HTTP 4xx other than 429, such as an auth failure) counts as an attempt. It is retried after 5 minutes, then 10, then marked failed after 3 attempts.
   - HTTP 429 or 5xx pauses all sending for 15 minutes. The email stays queued and no attempt is used.
   - A failure before the mail is submitted (token, account lookup, attachment upload, or sendmail start) also pauses all sending for 15 minutes. The email stays queued and no attempt is used.
   - A send with no HTTP status (timeout, dropped connection) is marked failed with `lastError: uncertain`, and is never retried, because it may have been delivered. That one email fails and sending pauses for 5 minutes.
   - Pauses are visible only in the server logs (a "Campaign sending paused" warning); the CRM UI does not show them.
   - An email still `sending` after 10 minutes (the process stopped mid-send) is marked failed with `lastError: interrupted`, and is never resent.
   - The HTTP status code is logged; addresses are never logged. A sent email is recorded on the lead's timeline as `campaign.email`.

Nothing is sent while `CAMPAIGN_SENDER_ADDRESS_LINE` is empty, and nothing is sent while the email transport is unconfigured (the queue waits).

Every queued email is checked against the suppression list when it is queued and again just before it is sent.

## Emails

- Templates are plain text. Merge fields: `{{name}}`, `{{firstName}}` (first word, or "there"), `{{company}}`. Unknown fields are refused on save.
- Every merge value and the template text are HTML-escaped. The plain-text part uses the same template.
- Each email has an unsubscribe link `${PUBLIC_SITE_URL}/unsubscribe/?t=<token>` and the postal address in the footer.
- The token is `<random id>.<HMAC>`. It carries no email address. The id maps to the address in `campaigns.json`. The HMAC key is a random secret stored in that file (0600), so unsubscribe links keep working across restarts and across CRM session-secret rotation.

## Unsubscribe and suppression

`POST /api/booking/campaigns/unsubscribe` with `{ "t": "<token>" }` (limiter: `contact`).

- A valid token adds the address to the suppression list, cancels its queued emails, ends its drips, cancels its review requests, and records `campaign.unsubscribed` on the lead. The response is the same for a first or repeat unsubscribe and never includes the address.
- An invalid or forged token gets `400` with `invalid_token`.

The site page `/unsubscribe/` reads `t` from the URL after load and posts it once. It is `noindex`.

Addresses can also be added or removed by hand in the CRM Suppression tab. Removing one lets campaign mail reach it again, so only do that when the person asked to hear from you.

## Review requests

The booking hook schedules a request at `endMs + REVIEW_REQUEST_DELAY_HOURS` after a booking is made. A reschedule moves it (while it is still waiting). A cancellation cancels it. A request is sent once; a reschedule after it is queued does not repeat it.

## CRM routes (`/crm/api/campaigns/...`, signed in, CSRF header required)

- `GET overview`: settings, counts, startup warnings.
- Templates: `GET templates`, `POST templates`, `PATCH templates/:id`, `DELETE templates/:id` (refused while a sequence or open broadcast uses it), `POST templates/preview` (sample values, nothing sent).
- Broadcasts: `GET broadcasts`, `POST broadcasts`, `PATCH broadcasts/:id` (drafts only), `DELETE broadcasts/:id` (drafts only), `POST broadcasts/:id/schedule` (`{ sendNow: true }` or `{ scheduledAt }`; refused without a postal address, for empty segments, and over 500 recipients), `POST broadcasts/:id/unschedule`, `POST broadcasts/:id/cancel`.
- `POST segment-count`: live recipient count after suppression, with an estimate in hours.
- Sequences: `GET sequences`, `POST sequences`, `PATCH sequences/:id` (activating sets the enrolment start time; pausing keeps enrolments waiting), `POST sequences/:id/enroll` (`{ email }`).
- `GET reviews`: upcoming and recent review requests.
- Suppression: `GET suppression`, `POST suppression` (`{ email }`), `POST suppression/remove` (`{ email }`). Addresses are sent in bodies, never in URLs.

## Known limits

- Leads are read from the lead store in full each minute. That is fine for the small lists this is for, but it is not built for tens of thousands of leads.
- A tag trigger enrols leads who already carry the tag when the sequence is first activated. Leads whose origin event happened before activation are never enrolled by a booking, form, chat or contact trigger.
- Pausing a sequence holds its waiting enrolments. They resume when it is reactivated, and leads whose trigger happens during the pause are not enrolled later.
- The sent-email history is kept for seven days, then pruned. Broadcast stats are kept on the broadcast.
- No bounce handling. Zoho's API does not report bounces to this feature.

## Tests

`test/campaigns-render.test.mjs` (escaping, merge fields, settings, tokens), `test/campaigns-engine.test.mjs` (segments, suppression, dedupe, cap, retry, transport hold, unsubscribe, drips, triggers, reviews, limits) and `test/campaigns-routes.test.mjs` (wiring, CRM auth and CSRF, validation, public unsubscribe).
