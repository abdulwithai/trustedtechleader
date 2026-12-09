# Phase 2 contract: booking-server becomes the WordPress plugin `ttl-booking`

> **Scope change (2026-12-09):** the AI chat, the campaigns (email broadcasts) and the hosted forms were dropped. They are
> archived (moved, not deleted) under `wordpress/archive/chat-feature` and `wordpress/archive/campaigns-forms-features`.
> The plugin now provides booking, the availability calendar, contact and the CRM. Sections below about the dropped
> features are kept only as history.

Decision (user, 2026-12-09): "move that inside WordPress, simplify, move the calendar inside WP too". The Node booking service is replaced by one
plugin. No Google Calendar, no Zoho Calendar/Meeting, no Apps Script, no separate Node process, no JSON data files.
Spec sources: `docs/phase2-inventory.md` (routes, rules, constants) and the Node source in `booking-server/src` (reference only, never modified).

## Principles
1. **The wire contract does not change.** The widgets in `themes/ttl/assets/js/behaviors/*.js` stay as they are. The plugin answers the SAME
   URLs (`/api/booking/...`), methods, JSON bodies, status codes, error codes and headers as the Node service (inventory sections 1a to 1c).
2. **Differential testing.** The Node service is running locally on 127.0.0.1:9300 (file mode). The plugin is reached through nginx at
   `http://localhost:9200/api/booking/`. Contract tests send the same request to both and compare status + JSON (ignoring ids, tokens, times of creation).
   Local nginx proxies /api/booking/ to Node today; the plugin must be reachable at a second prefix for A/B testing: nginx `location ^~ /wpapi/booking/`
   -> WordPress with REQUEST_URI rewritten to `/api/booking/...` handling (see "Router"). Cutover = point /api/booking/ at WordPress.
3. **One plugin, modules, no hard dependencies** on other plugins. PHP 8.3, WordPress 6.x. No composer, no vendor libraries. Plain PHP classes, prefix `TTLB_`.
4. **Security first**: prepared statements only (`$wpdb->prepare`), output escaping in admin, nonces + capability checks on every admin action, no secrets in
   the database in clear text (encrypt API keys with libsodium `sodium_crypto_secretbox` keyed from `wp_salt('auth')` + `TTLB_KEY` constant if set), all visitor
   text treated as untrusted, constant-time token compares (`hash_equals`), tokens stored as SHA-256 only, no PII in logs.
5. **Honest scope.** Anything not ported is listed in `docs/phase2-status.md` (owned by the coordinator).

## Layout (`wordpress/wp-content/plugins/ttl-booking/`)
```
ttl-booking.php            bootstrap: constants, require_once of includes, activation (schema), plugin_loaded wiring
uninstall.php              does NOT drop data (data is business records); only removes cron events
includes/core/             Db, Settings, Router, RateLimit, Http (JSON helpers), Util, Mail, Notify (Slack), Turnstile, Crypto, Cron
includes/booking/          Slots, Availability (internal calendar), Store, Service, Ics, Templates, Reminders, Routes, Contact
includes/crm/              Leads, Events, CsvExport, Routes(admin ajax)  -- owner: CRM agent
includes/admin/            Menu, per-module admin pages (each module owns its own file(s) here)
cli/                       WP-CLI: `wp ttlb import-legacy <dir>` (module owners add subcommands in their own file)
tests/                     PHP CLI contract + unit tests (no PHPUnit needed; plain scripts run with `php` or `wp eval-file`), fixtures are synthetic
```

## Core API (owned by the FOUNDATION agent; others only call it)
- `TTLB_Db::table('bookings')` -> prefixed name `{$wpdb->prefix}ttlb_bookings`. `TTLB_Db::install()` creates/updates ALL module tables through `dbDelta`
  using `TTLB_Db::schemas()` (each module registers its CREATE TABLE sql through the filter `ttlb_schemas`). Schema version option `ttlb_db_version`.
- `TTLB_Settings::get($key, $default)`, `::set`, `::all()`. Defaults mirror `booking-server/src/config.mjs` (MEETING_MINUTES 20, BUFFER 10, STEP 30,
  MIN_NOTICE 12 h, MAX_DAYS 30, WORKING_HOURS Mon-Fri 09:00-17:00, OWNER_TIMEZONE America/New_York, BOOKING_MAX_PER_HOUR 10, BOOKING_MAX_PER_DAY 30, ...).
  Secrets (Turnstile secret, Slack URL) are stored encrypted via `TTLB_Crypto`. A constant in wp-config (e.g. `TTLB_TURNSTILE_SECRET`) overrides.
- `TTLB_Router::add(string $method, string $path, callable $handler, array $opts)`; `$opts`: `limiter` (name from the limits table), `captcha` (bool), `auth`
  (`public` | `admin`), `max_body` (default 16384). Handler receives `TTLB_Request` (`->json()`, `->query($k)`, `->header($k)`, `->ip()`) and returns
  `TTLB_Response` or array (200) via `TTLB_Http::json($data, $status, $headers)`; errors via `TTLB_Http::error($status, $code, $extra=[])` producing exactly the
  Node error shape (`{"error":"<code>"}` plus fields as in the inventory). The router handles: path match (with/without trailing slash as Node), method check (405),
  content-type check (415) and body size (413) for non-GET, JSON parse (400 `invalid_json`), per-IP limiter (429 `rate_limited` + Retry-After), CORS (same as Node: allowed
  origin = site origin unless `ALLOWED_ORIGINS`; methods GET, POST, OPTIONS; headers Content-Type, X-Booking-Token), security headers (`Cache-Control: no-store`,
  `X-Content-Type-Options: nosniff`), no stack traces, 500 `internal_error` on throwable (log code only).
  The router is entered on `plugins_loaded` priority 1 when the request path starts with `/api/booking/` or `/wpapi/booking/` (A/B prefix; both map to the same table), BEFORE
  WordPress parses the request, and always exits.
- `TTLB_RateLimit::hit($bucket, $key, $max, $windowSeconds): array{allowed:bool, retry_after:int}` - fixed window, stored in table `ttlb_rate` (atomic `INSERT ... ON DUPLICATE KEY
  UPDATE`), pruned by cron. Limits table = inventory 5c.
- `TTLB_Mail::send($to, $subject, $html, $text, $opts)` (wp_mail; Reply-To; optional ICS attachment `$opts['ics']`), headers injection safe, returns bool, never throws.
- `TTLB_Notify::slack($text, $blocks=null)` (https only, 10 s timeout, never logs the URL).
- `TTLB_Turnstile::enabled()`, `::verify($token, $ip)` fail-closed exactly as `turnstile.mjs` (503 `captcha_unavailable`, 400 `captcha_failed`).
- `TTLB_Util::token()` (32 random bytes base64url, 43 chars), `::hash_token($t)` (sha256 hex), `::id()` (uuid v4), `::now_utc()`, `::clip($s,$n)`.
- Events: modules talk through WordPress actions, not direct calls: `do_action('ttlb_booking_booked', $booking)`, `ttlb_booking_rescheduled`, `ttlb_booking_cancelled`,
  `ttlb_lead_event` (`$type`, `$data`: contact/booking lead creation, mirrors `recordEvent` in `src/crm/*`).
  Result contract of `ttlb_lead_event`: the payload carries a `stdClass $data['result']`. The CRM listener sets `result->id` (string) on success and `result->error = true` on failure.
  Producers (booking contact route) must treat `error === true`, or a missing id when a listener is registered, as a failed save and keep the work pending for retry.
- Cron: `TTLB_Cron::schedule($hook, $interval_seconds)`; production runs `wp cron event run --due-now` from system cron every minute (runbook).

## Internal calendar (replaces Google/Zoho)
- Source of truth for availability: working hours (settings, per weekday, in OWNER_TIMEZONE), **time off / blocked slots** (table `ttlb_blocks`: start, end, reason, optional
  weekly recurrence), and **bookings** (table `ttlb_bookings`). No external busy lookup.
- Meeting link: a single `meeting_link` setting (https URL) put in emails and returned as `meetLink` (null when empty).
- Owner calendar view: WP admin page with a month/week/day agenda of bookings + blocks (server rendered, no JS library), add/remove blocks, cancel/reschedule a booking
  as admin. Plus a private **ICS feed** URL (`/api/booking/calendar.ics?k=<secret>`; secret rotates from settings) so the owner can subscribe in any calendar app.
- Reminders: ONE path (WP cron job, replaces Node reminders and the Apps Script). Rules = inventory 5d.

## Data model (tables, prefix `ttlb_`)
bookings, blocks, rate, leads, lead_events, settings via options (`ttlb_settings`). Every table has `id` (char(36) uuid or bigint as the module chooses),
`created_at`/`updated_at` UTC datetime. Each module defines its own columns (documented in its module doc `docs/ttlb-<module>.md`). No table may store a raw token.

## Admin UI
Native WP admin (menu "TTL Booking" with submenus: Calendar, Bookings, Leads, Settings). Capability `manage_options`. Server-rendered pages, `wp_nonce_field`
on every form, `check_admin_referer`, `esc_html/esc_attr/esc_url` everywhere, CSV export via admin-post with nonce. No inline JS handlers; small admin JS only if needed (file in
`assets/admin/`). Legacy CRM login/scrypt/session code is NOT ported: WordPress users + capabilities replace it.

## File ownership (agents must not edit files they do not own)
- FOUNDATION: `ttl-booking.php`, `uninstall.php`, `includes/core/*`, `includes/admin/class-menu.php`, `tests/support/*`.
- BOOKING: `includes/booking/*`, `includes/admin/booking-*.php`, `cli/booking.php`.
- CRM: `includes/crm/*`, `includes/admin/crm-*.php`, `cli/crm.php`.
- Docs: each owner writes `docs/ttlb-<module>.md`. The coordinator owns `docs/phase2-status.md`, this contract, nginx, theme JS.

## Legacy data migration
Each module ships a WP-CLI importer that reads the legacy JSON files from a directory the operator passes (`wp ttlb import-legacy <dir> [--dry-run]`), idempotent (skips existing ids),
validated, never logs values. The real data is PII: agents must test ONLY with synthetic fixtures they generate under `tests/fixtures/` and must never open `booking-server/data/` or `customer-data/`.

## Out of scope / dropped (explicit)
Hosted forms, campaigns (email broadcasts) and the AI chat, dropped on 2026-12-09 (archived, see the note at the top).
Google Calendar + Meet link generation, Zoho Calendar/Meeting/Mail, Resend, local sendmail transport, Apps Script reminders, CRM scrypt login (WordPress login replaces it),
the standalone `/crm/` single-page UI (replaced by WP admin screens), `booking-server/` Node process. Email goes through `wp_mail` (production: install and configure an SMTP plugin or
server mail; runbook item).
