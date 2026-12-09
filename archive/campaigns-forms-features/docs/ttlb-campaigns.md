# TTL Booking: email campaigns

Port of `booking-server/src/features/campaigns/*` into the `ttl-booking` plugin. Covers templates, one-off broadcasts,
drip sequences, the send engine, unsubscribe, and review requests after bookings.

## Files

| File | Role |
|---|---|
| `includes/campaigns/module.php` | Wiring: schema filter, public route, cron tick, booking hooks, admin menu, WP-CLI, importer registration |
| `includes/campaigns/class-camp-store.php` | Tables (`camp_*`), encrypted secret, settings option, time helpers |
| `includes/campaigns/class-camp-tokens.php` | Unsubscribe token: `<id>.<sig>` |
| `includes/campaigns/class-camp-render.php` | Merge fields, escaping, footer, postal-address guard |
| `includes/campaigns/class-camp-validate.php` | Input validation for templates, segments, sequences |
| `includes/campaigns/class-camp-audience.php` | Read-only adapter over the CRM tables `ttlb_leads` and `ttlb_lead_events` |
| `includes/campaigns/class-camp-engine.php` | Tick: broadcasts, drips, review requests, send loop, suppression, pruning |
| `includes/campaigns/class-camp-service.php` | Admin operations (templates, broadcasts, sequences, suppression, reviews) |
| `includes/campaigns/class-camp-routes.php` | `POST /campaigns/unsubscribe` and the booking listeners |
| `includes/campaigns/class-camp-import.php` | `wp ttlb import-legacy campaigns` (idempotent) |
| `includes/admin/campaigns-pages.php` | Admin screens (one `admin-post` action, capability then nonce) |
| `cli/campaigns.php` | `wp ttlb campaigns tick`, `wp ttlb import-legacy` dispatcher |
| `tests/campaigns.test.php` | PHP checks (run with `wp eval-file`) |
| `tests/campaigns-http.test.mjs` | HTTP checks for the public unsubscribe route |
| `tests/campaigns-concurrency.mjs` | Parallel `wp` processes: duplicate schedule, cancel during a paused tick |
| `tests/campaigns-admin.sh` | Admin POST nonce and capability checks |
| `tests/support/campaigns-concurrency-fixture.php` | Fixture for the concurrency suite (seams `ttlb_camp_pause`, hold flag) |
| `tests/fixtures/legacy-campaigns/campaigns.json` | Synthetic legacy file (`@example.invalid` addresses, generated secret) |

## Tables

All created through the `ttlb_schemas` filter (`TTLB_Db::install()`):

- `camp_templates`: id, name, subject, body, timestamps.
- `camp_broadcasts`: id, name, template_id, segment (JSON), status (`draft`, `scheduled`, `sending`, `done`, `cancelled`), scheduled_at, stats_*.
- `camp_sequences`: id, name, trigger_type (`booking`, `form`, `chat`, `contact`, `tag`, `manual`), trigger_tag, steps (JSON), active, activated_at.
- `camp_enrollments`: one row per (sequence, lead), step, next_at, done, done_reason.
- `camp_outbox`: every email to send. `email_lower` is indexed for suppression and cancellation. Body columns are cleared after sending.
- `camp_suppression`: addresses that never receive campaign mail again (reason, time).
- `camp_reviews`: review requests after bookings (booking id, due_at, status).
- `camp_ids`: per-address unsubscribe ids (imported from legacy; new addresses get one on first send).

Secret: option `ttlb_camp_secret`, a `TTLB_Crypto` blob of 32 random bytes (base64). Created once and never regenerated. Changing it would break every unsubscribe link already sent.

**Backup (required).** The secret is encrypted with a key derived from `TTLB_KEY` and the WordPress salts. If either changes or is lost (for example a migration to a host with other `wp-config.php` salts), the secret cannot be decrypted. The result is fail-closed: every unsubscribe link answers 400 `invalid_token`, and sending stops because the secret is needed to sign links. Back up `TTLB_KEY` and the salts together with the database, and store them somewhere other than the site. Restoring the salts restores the campaign.

Settings: option `ttlb_camp_settings` (`max_per_hour` 1 to 300, `sender_address` postal address, `review_url` https only, `review_delay_hours`). Stored in their own option because `TTLB_Settings::set` rejects unknown keys (see CORE REQUESTS in the report).

## Send rules

- **Token**: `<id>.<sig>`. `id` is 12 random bytes, base64url (16 chars). `sig` is base64url HMAC-SHA256, keyed with the raw 32-byte secret, over `campaigns-unsubscribe-v1:<id>`. Compared with `hash_equals`. Max 100 characters. The token carries no address.
- **Footer and address**: every email has the unsubscribe link and the postal address in both parts. Without a postal address nothing renders (`RuntimeException`), and scheduling is refused with `postal_address_missing`.
- **Merge fields**: only `name`, `firstName`, `company`. Unknown fields are refused when a template is saved. Values are HTML-escaped in the HTML part; subjects are one line.
- **Segments**: statuses, tags (case-insensitive), `created_after`. Empty segment means everyone. One email per address. Suppressed addresses are skipped and counted. Broadcasts over 500 recipients are refused.
- **Budget**: per tick `min(max_per_hour − used, max(1, ceil(max_per_hour / 60)))`. `used` = items `sending`, sent within the rolling hour, and uncertain failures within the hour.
- **Claim**: `UPDATE ... SET status='sending' WHERE status='queued'` before the send. A send that never returns is failed as `interrupted` after 10 minutes, never resent.
- **Errors**:
  - HTTP 429, 5xx, or a failure before the message was submitted: pause 15 minutes; the item goes back to `queued` with no attempt used.
  - Other 4xx: definite; retry after 300 × 2^(n−1) s; failed after 3 attempts.
  - No status and the failure may follow acceptance: uncertain; failed as `uncertain`; never resent; pause 5 minutes.
- **Plain `wp_mail` failures** (the default transport). `wp_mail` returns only a boolean, so the transport listens to `wp_mail_failed` for the message text and classifies it:
  - Before submission (held, 15-minute pause, `not_submitted`): `could not instantiate mail function`, `could not execute`, `SMTP connect() failed`, `connect() failed`, `could not connect`, `connection refused`, `connection timed out`, `could not resolve` / `getaddrinfo` (DNS), `could not authenticate` / `authentication failed`.
  - Anything else, including `SMTP Error: data not accepted` and other failures after the DATA stage: uncertain (failed, never resent).
  - A `false` with no recognised message is also uncertain, because the message may have been accepted.
- **Retry failed** (admin, per broadcast, nonce and `manage_options`): puts back failed items of a sending or finished broadcast, except `uncertain` and `interrupted` ones. Those are never resent by design, because a resend could duplicate an email that was accepted. The result reports how many were requeued and how many were left alone.
- **Suppression**: checked again immediately before every send. Unsubscribe cancels queued mail for that address.
- **Drips**: enrolment on trigger, only for leads whose trigger event is after the sequence was activated. Steps wait `delayDays`. Unsubscribe ends the enrolment (`unsubscribed`).
- **Reviews**: scheduled on `ttlb_booking_booked` / `rescheduled` at booking end + `review_delay_hours`. Cancelled on `ttlb_booking_cancelled`. Not sent when the review link is empty.
- **Concurrency**: one tick at a time. The lock is `GET_LOCK('ttlb_campaigns_tick:<table prefix>', 0)`, so two WordPress sites on one database do not share it. Drips and reviews use transactions with `SELECT ... FOR UPDATE`.
- **Scheduling is draft-only**: schedule, edit, delete, unschedule and cancel each run in a transaction that locks the broadcast row (`SELECT ... FOR UPDATE`) and check its status under that lock. Two concurrent schedules of the same draft therefore give exactly one success; the other is refused with `not_schedulable`, and each recipient is queued once. To change the time of a scheduled broadcast, unschedule it first.
- **Cancel**: in one transaction under the broadcast lock, the queued items are cancelled (with `failed_at`) and the broadcast is cancelled. The tick takes the same lock when it queues, so a cancel cannot interleave with queueing. Before each broadcast item is sent, the send loop reads the broadcast status; an item of a broadcast that is no longer `sending` is cancelled, never sent.
- **Writes are checked**: every write in the queueing, drip, review and cancel paths checks its result. A failure throws and rolls back the transaction, so no partial queue is left. The next tick then queues it again, once.
- **Email addresses**: folded with `mb_strtolower` (multibyte-safe) everywhere (CRM `email_lower`, suppression, queue). An address that fails `TTLB_Util::is_valid_email` is counted as `no_email` and never queued.
- **Due broadcasts are isolated**: each due broadcast starts in its own try block. A failure (for example a template that cannot be rendered) rolls that broadcast back, leaves it `scheduled`, logs the exception class (never the message or addresses) and lets the next broadcast start in the same tick. The next tick tries the failed one again.
- **Campaign secret timing**: the secret is created at the start of each tick, before any transaction. A secret created inside a transaction that rolls back would disappear from the database while the object cache still held it.
- **Pruning**: finished outbox items (sent, failed or cancelled) are deleted 7 days after they finished (`COALESCE(sent_at, failed_at, created_at)`). An old row that failed a minute ago is kept.
- **Timeline**: each send writes `ttlb_lead_event('campaign.email')`. Unsubscribe fires `ttlb_unsubscribed`; the CRM writes `campaign.unsubscribed`.

## Public endpoint

`POST /api/booking/campaigns/unsubscribe` (production prefix, served by the Node service today) and `POST /wpapi/booking/campaigns/unsubscribe` (WordPress).

- 200 `{ok, message}` for a valid token.
- 400 `invalid_token` for anything else; 400 `invalid_json`; 415 `unsupported_media_type`; 405 `method_not_allowed`.
- Limiter `contact`: 3 requests per 600 s per client IP.

## Admin

Menu: TTL Booking → Campaigns. Tabs: overview, templates, broadcasts, sequences, reviews, suppression, settings. Every form posts to `admin-post.php?action=ttlb_campaigns` with hidden fields `op` and `tab`. The handler checks `manage_options` first (403), then `check_admin_referer('ttlb_campaigns')` (403 without a valid nonce). The broadcasts tab has `Retry failed` for broadcasts that have failed emails. Previews are shown in `iframe sandbox=""` with `srcdoc`. The screens have no JavaScript.

## CLI

```
wp ttlb campaigns tick [--now=2026-12-10T09:05:00Z]
wp ttlb import-legacy campaigns <dir> [--dry-run]
```

`--now` is for tests only. Outside a local or development environment (`TTLB_Util::is_local_env()`) it is refused unless `--force` is also given. The importer reads only `campaigns.json` in `<dir>`. It stores the legacy secret encrypted (refusing if a different secret already exists), and inserts everything with `INSERT IGNORE`, so a second run changes nothing. Queued or sending outbox items are not imported; the report gives their count. Non-draft broadcasts are counted, not imported. The report prints counts and codes only.

The import is all or nothing. The secret, templates, suppression, unsubscribe ids, sequences, enrolments, reviews and draft broadcasts are written in one transaction. Each write reports `written` (new row), `existing` (the key was already there, so `INSERT IGNORE` wrote 0 rows) or `failed` (a database error). Each section of the report counts `imported`, `existing`, `invalid` and `failed`. If any write fails, the whole import is rolled back, the secret option is removed again, and the run stops with `write_failed`. A dry run performs the same writes and then rolls back, so its counts are what a real run would report. A second run imports nothing: every row is counted as `existing`.

## Extension points and test seams

Supported extension points (for integrations; they stay on in production):

- `ttlb_campaign_transport` (filter): return an object with `configured(): bool` and `send(array $message)` to replace plain `wp_mail` with a real mail provider. This is the production recommendation (see Deviations).
- `ttlb_campaign_audience_leads` (filter): receives the list of lead rows and returns the list to use for broadcasts and drips. Each row needs the same keys as the CRM leads table (`id`, `email`, `email_lower`, `name`, `company`, `status`, `tags`, `created_at`, `last_activity_at`, ...).

Test seams (honoured only when `TTLB_Util::is_local_env()` is true, or when the constant `TTLB_ALLOW_TEST_SEAMS` is defined as `true`; on any other site they are ignored):

- `ttlb_camp_outbox_insert` (filter): return `false` to make a queued-email insert fail.
- `ttlb_camp_pause` (action; points `schedule` and `before_send`): lets the concurrency suite hold a schedule or a tick at a known point.
- `ttlb_camp_import_write` (filter; kinds `secret`, `template`, `suppression`, `unsubscribe_id`, `sequence`, `enrollment`, `review`, `broadcast`): return `false` to make that import write fail.

The gate is `TTLB_Camp_Store::seams_enabled()`. Every seam call goes through `seam_filter()` or `seam_action()`, so none is reached without the gate.

Note: the core filter `ttlb_settings_option_name` (used by the PHP suite to keep test settings out of the live `ttlb_settings` option) is part of `TTLB_Settings`, not this module, and is not gated here.

## Deviations from the Node service

- No JSON CRM routes under `/crm/api/campaigns/*`. The same operations are on the admin screens.
- Times entered in the admin are read in the owner's timezone (Node used server local time).
- `wp_mail` returns no HTTP status, so provider 429 and 5xx responses cannot be seen through it. Failures are classified from the `wp_mail_failed` message (see Send rules). An unrecognised failure is uncertain.
- **Production transport.** Plain `wp_mail` depends on the server's mail setup and cannot report acceptance. Production should use a real SMTP or API transport, provided through the `ttlb_campaign_transport` filter (an object with `configured()` and `send(array)`), that returns HTTP status codes and raises a before-send error when nothing was submitted. With such a transport the 429 and 5xx rules apply exactly as written in Node.
- **Custom transport caveat (Node parity).** If a custom transport returns 5xx after the provider has accepted the message, the item is treated as a 5xx pause and retried, so the recipient can get the email twice. Node behaves the same way. Only raise a before-send error when nothing was submitted, and report acceptance failures as uncertain.
- **Headers.** No RFC 8058 one-click header (`List-Unsubscribe-Post`) and no `List-Unsubscribe` header. `TTLB_Mail` sets only `Content-Type` and `Reply-To`. The footer link is the only unsubscribe path until `TTLB_Mail` supports custom headers.
- **Rate limit order.** The router applies the `contact` limiter before the route handler, so an exhausted budget answers 429 before the 415 content-type check. Node answers 415 first. Both are safe; only the status for a client that is both rate-limited and sending the wrong content type differs.

## Tests

```
# PHP (from wordpress/)
MSYS_NO_PATHCONV=1 bash bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/campaigns.test.php

# HTTP unsubscribe (from the repository root)
node wordpress/wp-content/plugins/ttl-booking/tests/campaigns-http.test.mjs

# Concurrency: parallel wp processes (two schedules of one draft; cancel during a paused tick)
node wordpress/wp-content/plugins/ttl-booking/tests/campaigns-concurrency.mjs

# Admin nonce and capability (temporary administrator and subscriber, deleted at the end)
bash wordpress/wp-content/plugins/ttl-booking/tests/campaigns-admin.sh
```

Shared-state rules for every suite:

- Local stack only. Each suite refuses to run outside a local environment, and the PHP suite refuses when a campaign table already has rows.
- The PHP suite replaces the transport with a recording fake and mail failures with `pre_wp_mail`, which returns before any transport (no mail leaves the machine). It uses synthetic `@example.invalid` leads, and the CRM rows it creates are deleted at the end.
- Campaign settings are redirected to a test option through the `ttlb_settings_option_name` filter, so the live `ttlb_settings` is never written. The PHP suite saves and restores the campaign options, `ttlb_settings`, `ttlb_mail_capture` and `ttlb_mail_outbox` on exit.
- The HTTP and concurrency suites snapshot their options and restore them in a `finally` block. The HTTP suite clears only the `contact` rows of `wp_ttlb_rate` and restores them afterwards. Nothing truncates the rate table.
- The concurrency fixture refuses to start when a campaign table has rows, and removes its snapshot file when it restores.
- The admin suite creates its users with random passwords (never printed) and deletes both users in an exit trap. Its accepted POSTs use a broadcast id that does not exist. Its suppression add uses a random `@example.invalid` address, removed again at the end.
