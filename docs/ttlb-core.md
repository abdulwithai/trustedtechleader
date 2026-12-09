# ttl-booking core (foundation)

Status: built and tested locally (2026-12-09), then revised after the independent review (revision 2: fail-closed Turnstile, atomic limiter, schema lock and backoff, module isolation, settings extension points, test gates, extended tests). Plugin: `wordpress/wp-content/plugins/ttl-booking/` (version 0.1.0). Contract: `wordpress/docs/phase2-contract.md`.
Reference: `booking-server/src` (Node, never modified). This document covers the foundation only. Booking and CRM are separate modules. Forms, chat and campaigns were dropped on 2026-12-09 and are archived under `wordpress/archive/`.

## 1. What is in place

| Area | File | Purpose |
|---|---|---|
| Bootstrap | `ttl-booking.php` | Constants, loads core and admin, loads `includes/*/module.php`, activation and deactivation, router hook |
| Uninstall | `uninstall.php` | Removes `ttlb_*` cron events only. Data and settings are kept |
| Tables | `includes/core/class-db.php` | `TTLB_Db`: table names, `ttlb_schemas` filter, dbDelta install, schema fingerprint |
| Settings | `includes/core/class-settings.php` | `TTLB_Settings`: defaults (mirror config.mjs), secrets encrypted, masked reads, form validation |
| Crypto | `includes/core/class-crypto.php` | `TTLB_Crypto`: libsodium secretbox, key from `wp_salt('auth')` and optional `TTLB_KEY` |
| Router | `includes/core/class-router.php` | `TTLB_Router`: prefix match, CORS, 404/405, limiter, 415/413/400, handler dispatch, 500 |
| Request | `includes/core/class-request.php` | `TTLB_Request`: path normalisation, query parsing, headers, client IP |
| HTTP | `includes/core/class-http.php` | `TTLB_Response`, `TTLB_Api_Error`, `TTLB_Http` (JSON and error shapes) |
| Limiter | `includes/core/class-ratelimit.php` | `TTLB_RateLimit`: fixed window in `ttlb_rate`, limits table from inventory 5c |
| Mail | `includes/core/class-mail.php` | `TTLB_Mail`: wp_mail, Reply-To, text part, in-memory ICS, never throws |
| Slack | `includes/core/class-notify.php` | `TTLB_Notify`: incoming webhook, https only, 10 s timeout |
| Turnstile | `includes/core/class-turnstile.php` | `TTLB_Turnstile`: siteverify, fail closed, `require_captcha()` |
| Cron | `includes/core/class-cron.php` | `TTLB_Cron`: intervals and events, unschedule for uninstall |
| Core routes | `includes/core/class-core-routes.php` | `GET /health`; test routes (only when enabled) |
| Util | `includes/core/class-util.php` | Tokens, hashes, UUIDs, UTC time, clipping, email and URL rules |
| Admin | `includes/admin/class-menu.php`, `class-settings-page.php` | Top-level "TTL Booking" menu, Settings page, admin-post save |

Tests: `tests/support/diff.mjs`, `tests/router.test.mjs`, `tests/core.test.php`.

## 2. Request flow

1. Loading: `ttl-booking.php` requires the core and admin files, then each `includes/*/module.php` in its own try/catch (a module that fails to load is logged by folder name and class, and the others still load). `plugins_loaded` priority 1 runs `TTLB_Router::maybe_dispatch()`. It returns at once unless the normalised path equals `/api/booking` or `/wpapi/booking`, or starts with either followed by `/`. It also returns for WP-CLI, cron and CLI SAPI. Priority 20 runs `TTLB_Db::maybe_upgrade()` for admin, WP-CLI and cron requests.
2. Order inside `dispatch()` for a matching request: (a) `display_errors` is set to 0 and `$wpdb->hide_errors()` is called, so no notice reaches the output before the headers; (b) the CORS headers are computed (a settings failure only drops `Access-Control-Allow-Origin`); (c) `OPTIONS` answers 204 at once, before any database or module work, as Node does; (d) `TTLB_Db::maybe_upgrade()` (dbDelta runs only when the fingerprint changed; see section 5 for the lock and backoff); (e) `ttlb_register_routes` runs once, and each callback runs in its own try/catch, so a broken module is logged by class or closure file and skipped while the others still register.
3. The router follows `server.mjs` in this order: CORS and `Vary: Origin`; `OPTIONS` gives 204 for any path under the prefix; unknown route gives 404 (405 when the path exists with another method); limiter gives 429 with `Retry-After` (window seconds, as Node sends it); admin auth (401); body for body routes (415 content type, 413 size, 400 `invalid_json`, 400 when the JSON is not an object); the handler.
4. The handler returns `TTLB_Response` or an array (sent as 200 JSON), or throws `TTLB_Api_Error`. Any other throwable becomes 500 `internal_error`. Only the class name is logged, never the message or the body.
5. The response is sent and the process exits. Nothing after that runs.

Route path: the prefix is stripped, trailing slashes are removed (`/health/` equals `/health`), `.` and `..` segments are resolved, and percent-encoding is kept as sent. Node does the same with `new URL()`.

## 3. Core API (signatures)

```php
TTLB_Db::table( string $name ): string                       // {prefix}ttlb_<name>
TTLB_Db::schemas(): array<string,string>                      // filter: ttlb_schemas
TTLB_Db::install(): bool                                      // dbDelta, idempotent
TTLB_Db::maybe_upgrade(): void

TTLB_Settings::get( string $key, mixed $default = null ): mixed
TTLB_Settings::set( string $key, mixed $value ): bool         // false when a secret cannot be encrypted
TTLB_Settings::all(): array                                   // secrets masked
TTLB_Settings::defaults(): array
TTLB_Settings::secret_value( string $key ): ?string           // constant, else decrypted value
TTLB_Settings::secret_source( string $key ): string           // constant | stored | none
TTLB_Settings::allowed_origins(): string[]
TTLB_Settings::save_from_form( array $input, array $clear = [] ): string[]   // errors; writes only when there are none

TTLB_Crypto::encrypt( string $plain ): ?string                // "v1:" . base64(nonce . box)
TTLB_Crypto::decrypt( string $blob ): ?string                 // null when tampered, truncated or foreign

TTLB_Router::add( string $method, string $path, callable $handler, array $opts = [] ): void
TTLB_Router::routes(): array

TTLB_Request::json(): array                                   // parsed object body
TTLB_Request::query_value( string $key ): ?string             // first value, as URLSearchParams.get
TTLB_Request::header( string $lowercase ): ?string
TTLB_Request::ip(): string
TTLB_Request::require_captcha(): void                         // throws 400 captcha_failed / 503 captcha_unavailable

TTLB_Http::json( mixed $data, int $status = 200, array $headers = [] ): TTLB_Response
TTLB_Http::error( int $status, string $code, array $extra = [] ): TTLB_Response
   // $extra: 'message' (default from TTLB_Http::MESSAGES), 'headers' (e.g. Retry-After), other keys join the body
new TTLB_Api_Error( int $status, string $code, string $message = '', array $headers = [] )   // throw from a handler

TTLB_RateLimit::hit( string $bucket, string $key, int $max, int $window ): array{allowed,retry_after,count}
TTLB_RateLimit::limit( string $name ): ?array                 // [max, window] or null
TTLB_RateLimit::prune( int $older_than = 86400 ): int
TTLB_RateLimit::set_clock( ?callable $clock ): void           // tests only

TTLB_Mail::send( string|string[] $to, string $subject, string $html, string $text = '', array $opts = [] ): bool
   // $opts: reply_to (email), ics => [ filename, content, method ]
TTLB_Mail::configured(): bool
TTLB_Notify::slack( string $text, ?array $blocks = null ): bool
TTLB_Notify::configured(): bool
TTLB_Turnstile::enabled(): bool
TTLB_Turnstile::site_key(): ?string
TTLB_Turnstile::verify( string $token, string $ip = '' ): array{ok,reason}
TTLB_Turnstile::require_captcha( array $body, string $ip ): void

TTLB_Util::token(): string                 // 43 chars, base64url
TTLB_Util::hash_token( string $t ): string // sha256 hex
TTLB_Util::id(): string                    // UUID v4
TTLB_Util::now_utc(): string               // Y-m-d H:i:s UTC
TTLB_Util::clip( string $s, int $n ): string
TTLB_Util::clean_text( string $s ): string
TTLB_Util::is_valid_email( mixed $v ): bool
TTLB_Util::is_http_url( mixed $v, bool $https_only = false ): bool
TTLB_Util::origin( string $url ): ?string
TTLB_Util::ensure_runtime(): void          // loads pluggable.php and http.php early (see section 8)

TTLB_Cron::schedule( string $hook, int $seconds ): void   // call on every request (see section 6)
TTLB_Cron::unschedule_all(): int
```

### Module extension API (added in revision 2, all additive)

Nothing listed earlier in this section changed signature. These are new:

```
TTLB_Cron::lock( string $name, int $ttl ): bool     // name [a-z0-9_]{1,40}, ttl 1 to 3600 s. Expired locks are taken over.
TTLB_Cron::unlock( string $name ): void             // always call in finally
TTLB_Db::maybe_upgrade(): bool                      // true when the schema is current (see section 5)
TTLB_Db::install(): bool                            // true when every table exists
TTLB_Db::fingerprint(): string
TTLB_Util::ics_escape( string $v ): string          // RFC 5545 TEXT escaping: backslash first, then ; , and newlines
TTLB_Util::ics_fold( string $line ): string         // folds at 75 octets with CRLF + space, never splits UTF-8
TTLB_Util::html( string $v ): string                // esc_html with ENT_QUOTES
TTLB_Util::is_local_env(): bool                     // WP_ENVIRONMENT_TYPE is local or development
TTLB_Http::obj( array $data = [] ): stdClass        // forces {} for an empty list in a JSON body
TTLB_Http::message_for( string $code ): string      // default visitor message; never empty
TTLB_Http::codes(): string[]                        // every code that has a default message
TTLB_RateLimit::hit(...)['error']                   // bool: true when the database failed during this hit
TTLB_Mail::capturing(): bool                        // true only with the capture option AND a local environment (section 8)
```

Hooks and filters for modules (all optional):

| Name | Kind | Purpose |
|---|---|---|
| `ttlb_register_routes` | action | Register routes. Each callback is isolated (section 2) |
| `ttlb_schemas` | filter | Add tables (section 5) |
| `ttlb_limits` | filter | Add or change named limits (section 6) |
| `ttlb_setting_defaults` | filter | Add settings with defaults. Array key => default |
| `ttlb_setting_secrets` | filter | Add encrypted secret keys. Array key => wp-config constant name |
| `ttlb_setting_validators` | filter | Validate a module key on save. Callable receives the raw value, returns the clean value, or throws `InvalidArgumentException` with an admin message |
| `ttlb_settings_option_name` | filter | Option name for settings (default `ttlb_settings`). Tests use a separate name |
| `ttlb_settings_sections` | action | Prints extra fields inside the settings form (name `ttlb[<key>]`) |
| `ttlb_settings_save` | action | Runs in the save handler after the capability and nonce checks, with the POST data |
| `ttlb_rate_table` | filter | Table name for the limiter counters. Tests use it to simulate a database failure. Production does not change it |

## 4. Settings

Stored in the option `ttlb_settings` (not autoloaded; the name can be changed with the `ttlb_settings_option_name` filter). `TTLB_Settings::all()` returns every key below, with secrets masked.

Read rules for module authors: `TTLB_Settings::get()` never returns a secret in clear text. For a secret it returns `TTLB_Settings::SECRET_MASK` (`********`) when a value is set, and `''` when not. Only `TTLB_Settings::secret_value()` returns the plain secret, and only for server use (never in a response, log, email or Slack message). `secret_source()` returns `constant`, `stored`, `unreadable` or `none`. `unreadable` means a stored blob exists but cannot be decrypted, usually because `wp_salt('auth')` or `TTLB_KEY` changed. The settings page shows a warning and the value must be entered again.

Modules extend the settings with the filters listed in section 3 (defaults, secrets, validators). A module key is saved only when the form contains it, so a module section that is not on the page never clears its values.

| Key | Default | Rule |
|---|---|---|
| `owner_name` | `Trusted Tech Leader` | 1 to 100 characters |
| `owner_email` | `''` | valid email or empty |
| `notify_emails` | `[]` | up to 20 valid emails |
| `owner_timezone` | `America/New_York` | IANA zone |
| `owner_local_timezone` | `''` | IANA zone or empty |
| `working_hours` | Mon to Fri `09:00-17:00`, Sat and Sun `[]` | `HH:MM-HH:MM`, end after start |
| `meeting_minutes` | 20 | 5 to 480 |
| `buffer_minutes` | 10 | 0 to 240 |
| `slot_step_minutes` | 30 | 5 to 480 |
| `min_notice_hours` | 12 | 0 to 8760 |
| `max_days_ahead` | 30 | 1 to 365 |
| `meeting_link` | `''` | http(s) URL or empty |
| `booking_max_per_hour` | 10 | 1 to 1000 |
| `booking_max_per_day` | 30 | 1 to 10000 |
| `public_site_url` | home URL (no trailing slash) | http(s) URL. Node default is `https://trustedtechleader.com` |
| `allowed_origins` | `''` (public site origin) | comma list of http(s) origins |
| `turnstile_site_key` | `''` | public, any text up to 200. Saving a site key without a secret is refused |
| `turnstile_secret` (secret) | `''` | constant `TTLB_TURNSTILE_SECRET` overrides |
| `slack_webhook_url` (secret) | `''` | https only; constant `TTLB_SLACK_WEBHOOK_URL` overrides |

Secrets are encrypted with `TTLB_Crypto`. Each stored value starts with `v1:`. A blank secret field on the form keeps the value. A ticked "remove" box clears it.

CAPTCHA rule (revision 2): the check is enforced whenever `turnstile_site_key` is set. A missing, unreadable or wrong secret does not switch it off. `TTLB_Turnstile::verify()` then returns unavailable and the request gets 503 `captcha_unavailable`. The settings page shows an error notice in that state.

## 5. Database

| Table | Owner | Columns |
|---|---|---|
| `{prefix}ttlb_rate` | core | `bucket varchar(32)`, `rkey char(64)` (HMAC of the IP, keyed with `wp_salt('auth')`), `window_start int unsigned`, `hits int unsigned`. PK (bucket, rkey). Pruned hourly by `ttlb_prune_rate` |

Schema rules (dbDelta is strict; these are the rules the core follows, and modules must too):

- Two spaces after `PRIMARY KEY`: `PRIMARY KEY  (bucket, rkey)`.
- One column per line. Write `KEY name (col)`, never `INDEX`.
- No foreign keys. Use `get_charset_collate()` on every table.
- Table names come from `TTLB_Db::table()` (prefixed, validated). Never write a table name by hand.
- Install is idempotent. `install()` hides wpdb errors while dbDelta runs, logs the error kind and each missing table name (never SQL values), and checks with `SHOW TABLES LIKE` using `$wpdb->esc_like()`.

Concurrency and failure: `maybe_upgrade()` takes the lock `db_install` (120 s, `TTLB_Cron::lock`) so two requests never run dbDelta at once, and it re-checks the fingerprint after the lock is taken. A failed install sets the transient `ttlb_db_backoff` for 300 s, during which no request retries. The version option is written only when every table exists.

Modules add tables through `add_filter( 'ttlb_schemas', ... )`. Each value is a full `CREATE TABLE` statement for dbDelta, keyed by the short name. The fingerprint of all statements is stored in `ttlb_db_version`. A change to any statement runs dbDelta on the next request. The version is written only when every table exists, so a failed install is retried.

The tables (bookings, blocks, leads) are listed in `phase2-contract.md` and are created by their modules. The forms, chat and campaigns tables were dropped with those features. No raw token is ever stored: store `TTLB_Util::hash_token()` only.

## 6. How to add a route, a table, a module

Route (inside a module file loaded from `includes/<module>/module.php`):

```php
add_action( 'ttlb_register_routes', static function () {
    TTLB_Router::add( 'POST', '/book', array( 'MyModule', 'book' ), array(
        'limiter' => 'writes',       // limiter name, or 'none'
        'captcha' => true,           // documentation; the handler must call $request->require_captcha()
        'auth'    => 'public',       // or 'admin' (cookie login + manage_options)
        // 'body' defaults to true for every method except GET
        // 'max_body' defaults to 16384
    ) );
} );
```

Handler: `static function ( TTLB_Request $request ) { ...; return array( 'ok' => true ); }`. Validate first, then `$request->require_captcha()`, then act (this is the order in `server.mjs`).

Table: `add_filter( 'ttlb_schemas', static function ( $s ) { $s['things'] = 'CREATE TABLE ' . TTLB_Db::table( 'things' ) . ' ( ... ) ' . $GLOBALS['wpdb']->get_charset_collate() . ';'; return $s; } );` Then deactivate and activate, or wait for the next request (fingerprint check).

Cron: `TTLB_Cron::schedule( 'ttlb_reminders', 300 );` on every request, plus `add_action( 'ttlb_reminders', $callback );`. If the interval of an existing event changes, the event is rescheduled. A job that must not run twice at once takes `TTLB_Cron::lock( 'name', $ttl )` and releases it with `TTLB_Cron::unlock( 'name' )` in a `finally`. A lock expires after its TTL, so a crashed job cannot block forever.

Production: set `define( 'DISABLE_WP_CRON', true );` in wp-config.php and run `wp cron event run --due-now` from the system cron every minute. Without the system cron, no scheduled job runs (the page-load cron is unreliable on low-traffic sites).

Limiter names: `test` and `test_burst` exist only while the test routes are enabled (section 8).

Limiter name: add it to `TTLB_RateLimit::DEFAULT_LIMITS` or filter `ttlb_limits`.

## 7. The A/B prefix

- `/api/booking/...`: production prefix. Locally nginx sends it to Node at 127.0.0.1:9300.
- `/wpapi/booking/...`: A/B prefix. nginx (`location ^~ /wpapi/booking/`) sends it to PHP with REQUEST_URI untouched. The plugin strips either prefix.
- Both prefixes share the same routes, rate buckets and tables. Cutover = point `/api/booking/` at WordPress in nginx and keep Node stopped.

## 8. Security decisions

- Prepared statements only. Table names come from `TTLB_Db::table()`, which validates them. No user input is ever interpolated.
- Output escaped in the admin page (`esc_html`, `esc_attr`, `esc_url`). Nonce and `manage_options` on save. The stored secret is never printed.
- Secrets encrypted with libsodium secretbox. Tampered or foreign blobs read as null.
- Rate-limit keys are HMAC-SHA256 with `wp_salt('auth')`, so the table holds no IP address in clear text.
- Client IP is `REMOTE_ADDR`. The last `X-Forwarded-For` entry is used only when `TTLB_TRUSTED_PROXY_HEADERS` is true and `REMOTE_ADDR` is loopback, as `client-ip.mjs`.
- Turnstile fails closed (503) on any verifier error, as `turnstile.mjs`. Requests have a 5 s timeout. The check is on whenever a site key is set; a missing or unreadable secret gives 503 too (revision 2). A site key cannot be saved without a secret.
- Rate limiter failure policy: a database error on the `reads` bucket allows the request (logged); on any other bucket it denies with `Retry-After` = window. Failing open on writes would let a database outage remove all limits.
- Every outbound call has a timeout: Turnstile 5 s, Slack 10 s, SMTP 10 s (PHPMailer `Timeout`, set in `phpmailer_init`).
- Mail headers: subject line breaks are removed, Reply-To must pass the email rule, so header injection is refused. ICS is attached from memory and never written to disk.
- Logs: codes and class names only (`error_log` with no addresses, tokens, URLs, bodies or stack traces). The Slack webhook and the Turnstile secret never appear in logs.
- Responses: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Powered-By` removed, no stack traces.
- `/health` returns booleans and the storage name only. No secrets, addresses or versions.
- Test-only gates (revision 2). Both features need the option AND a second condition, so setting an option on production does nothing:
  - Test routes (`/__test/*`, the `test` and `test_burst` limits): option `ttlb_test_routes` is `1` AND (constant `TTLB_TEST_ROUTES` is true OR `WP_ENVIRONMENT_TYPE` is `local` or `development`). The local Docker stack sets `WP_ENVIRONMENT_TYPE=local` on the `php` and `wpcli` services. The router test removes the option when it finishes.
  - Mail capture (messages go to the option `ttlb_mail_outbox` instead of wp_mail): option `ttlb_mail_capture` is truthy AND (constant `TTLB_ALLOW_CAPTURE` is true OR the environment type is local or development). Run `bash wordpress/bin/wp.sh option update ttlb_mail_capture 1` for local tests. Delete it afterwards.
- `uninstall.php` keeps data. It removes only `ttlb_*` cron events.
- Encryption key (review item m9, documented, not changed): the secretbox key is derived from `wp_salt('auth')` and `TTLB_KEY`. A salt rotation makes every stored secret unreadable (see `unreadable` in section 4). Recommendation for production: define `TTLB_KEY` (a random 64-character string) in wp-config.php, so the key does not depend on the salts. Changing `TTLB_KEY` has the same effect as a salt change.
- Fixed-window limits (review item m14, documented, not changed): the limiter counts whole windows, as the contract requires. A client can send up to twice the limit in a short burst that straddles a window boundary (for example 10 at the end of one window and 10 at the start of the next, with a limit of 10 per 60 s). Node's sliding log does not allow this. Accepted for the foundation. Use a stricter limit on the most sensitive routes if needed.

## 9. Tests and how to run them

```
MSYS_NO_PATHCONV=1 docker compose -f wordpress/docker-compose.yml exec -T php php -l /var/www/html/wp-content/plugins/ttl-booking/<file>   # lint
node wordpress/wp-content/plugins/ttl-booking/tests/router.test.mjs                                    # router contract (41 checks, incl. concurrency and admin login)
MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/core.test.php   # unit (117 checks)
MSYS_NO_PATHCONV=1 node wordpress/wp-content/plugins/ttl-booking/tests/support/diff.mjs GET /nope        # Node vs WP
```

What the router test covers beyond the first version (revision 2):

- 429 is decided before the body is read: a limited route returns 429 before 415 and before 400.
- The limiter test runs in a fresh 2 s window (it waits for the boundary), so earlier hits cannot disturb it.
- Concurrency: 20 parallel `GET /__test/burst` requests against 10 per 60 s give exactly 10 allowed and 10 denied. The test clears the `test_burst` counters first and waits for a fresh 60 s window, so the burst does not straddle a boundary. This shows the upsert with LAST_INSERT_ID is exact under concurrent PHP-FPM workers.
- CORS and `Vary: Origin` on 404 and 429. HEAD on a GET-only route gives 405 with no body. Method-override headers are ignored.
- Admin: a real administrator login through `wp-login.php` gets 200 on `/__test/admin`; a subscriber gets 401. The two temporary users are created for the run and deleted afterwards.

Node versus WordPress comparisons possible now (only routes the router itself answers):

- unknown path (404), `PUT /health` (405), preflight `OPTIONS` allowed and disallowed origin, preflight on an unknown path (204). These PASS.
- `GET /health` differs on purpose (new shape). The 415, 413 and `invalid_json` cases need a body route that both services define; none exists yet (`POST /book` is the first). They are covered by `router.test.mjs` against the same messages.

## 10. Deviations from the contract

1. `docker-compose.yml`: the brief says the plugins folder is bind-mounted. It was not: only `ttl-core` was. A mount for `ttl-booking` was added to the `php` and `wpcli` services. This file is outside the FOUNDATION list.
2. `WP_DEBUG` reads false in this stack (`wp config get WP_DEBUG`). `WORDPRESS_CONFIG_EXTRA` is not in the generated `wp-config.php`, so the test route uses the option `ttlb_test_routes` as the brief allows.
3. WordPress is 7.2 here (the brief says 6.x). The plugin header says "Requires at least 6.4".
4. `/health` has the new shape on purpose: `{ok, storage:"wordpress", email, slack, captcha}`. `email` checks configuration (valid admin address and wp_mail present). It does not test delivery.
5. Rate limiter is a fixed window stored in the DB (the contract). Node uses a sliding log in memory. Admission can differ near window edges. `Retry-After` is the full window, as Node sends it. `hit()` also returns the real remaining time as `retry_after`.
6. If the DB fails during a limiter hit, the request is allowed and the failure is logged by class name (fail open). Node has no DB, so this has no equivalent.
7. Turnstile unavailable text uses the `owner_email` setting, or "us" when it is empty. Node hard-codes the owner address.
8. `TTLB_Settings::get( $key, $default )`: an explicit `$default` (even `''`) overrides the built-in default. Call sites must not pass `''` for a key whose built-in default is not empty.
9. `public_site_url` defaults to the WordPress home URL, not to `https://trustedtechleader.com`.
10. Admin routes (`auth => 'admin'`) use the login cookie only. There are no POST admin routes yet, so no CSRF handling is needed yet. This must be added with the first POST admin route.
11. Turnstile (revision 2): the check is enforced whenever the site key is set. The first version also required the secret to be readable before enforcing, which skipped the check when the secret was missing. That was a fail-open path, so it was removed.
12. Test gates (revision 2): the test routes and mail capture also need `WP_ENVIRONMENT_TYPE` local or development (or the explicit constant). This is a second condition on top of the option, not a replacement for it.
13. `TTLB_Settings::get()` on a secret key returns the mask or an empty string, never the plain value (revision 2). Code that needed the plain value already used `secret_value()`.

## 11. Known limitations and open problems

- Live external services were not exercised: Turnstile (no key set), Slack (no webhook set on WP side), SMTP (no MTA in the local container; `wp_mail` returns false). The code paths are present and fail closed or return false.
- Node has `SLACK_WEBHOOK_URL`, but its value is not in WordPress. Cutover needs the Slack and Turnstile secrets entered on the settings page (or in `wp-config.php`). The health route shows `slack:false` until then. `.env` was not read, by rule.
- JSON parsing differs from Node in two edge cases: nesting deeper than 8192 levels (Node accepts, PHP refuses with `invalid_json`), and invalid UTF-8 (Node replaces bytes, PHP refuses).
- Infrastructure: nginx `merge_slashes` is on by default, so `//` in a path is merged before PHP sees it. Node behind the same nginx sees the same path. Nginx also sends its own `Server` header. Node does not. These are nginx-level and not changed.
- Client IP: in the local Docker stack every visitor shows the gateway address, so limits are shared. Node behaves the same locally.
- Production needs the system cron to run `wp cron event run --due-now` every minute (the runbook). Without it no scheduled job runs.
- `TTLB_KEY` and `wp_salt('auth')` changes make stored secrets unreadable. They must be re-entered. Do not rotate salts without a plan.
- Only PHP-level and HTTP-level checks exist. There is no browser test of the settings page.
- Local mail: WordPress sets the sender to `wordpress@localhost`, which PHPMailer rejects (no dot in the domain). `wp_mail` therefore fails on a local site without a real domain, and the core test sets `wp_mail_from` for the ICS check. Production needs a valid sender domain.
- The differential tool (`diff.mjs`) covers only the routes both services answer (spot checks, all PASS). It cannot compare booking routes until they exist.
