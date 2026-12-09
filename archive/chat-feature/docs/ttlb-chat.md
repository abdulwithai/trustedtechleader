# ttl-booking chat module (as built)

Status: built 2026-12-09 in `wordpress/wp-content/plugins/ttl-booking/includes/chat/`. Ported from `booking-server/src/features/chat/*.mjs` (read only, unchanged). Contract: `wordpress/docs/phase2-contract.md`. Core API: `wordpress/docs/ttlb-core.md`.

## 1. Files

| File | Role |
|---|---|
| `includes/chat/module.php` | Loader: schema filter, route registration, cron hooks, admin hook, importer require |
| `includes/chat/class-chat-model.php` | Limits, text and settings checks, hours, keyword rules, timestamps, transcripts |
| `includes/chat/class-chat-rules.php` | Yes detection, confirmation rule, code backstop, reply length limit, claim filter, summary text |
| `includes/chat/class-chat-prompt.php` | Scope prompt (text ported from `ai-prompt.mjs`) |
| `includes/chat/class-chat-ai.php` | Gemini client: request shape, retries, deadline, output checks. Injectable transport |
| `includes/chat/class-chat-ai-settings.php` | Key, model, switch, status (last 4 only), rate-limited connection test |
| `includes/chat/class-chat-store.php` | All SQL (prepared), locks, row <-> array mapping, message trim |
| `includes/chat/class-chat-core.php` | Turn logic: start, send, poll, identify, inbox, reply, status, settings, prune, lead retry |
| `includes/chat/class-chat-notify.php` | Owner email (escaped, one-line subject) |
| `includes/chat/class-chat-routes.php` | Public routes |
| `includes/chat/class-chat-cron.php` | Prune (6 h) and lead retry (10 min) |
| `includes/chat/class-chat-import.php` | Legacy `chat.json` importer (validation, idempotent) |
| `includes/admin/chat-admin.php`, `chat-bot.php`, `chat-ai.php` | Admin screens under TTL Booking > Chat |
| `cli/chat.php` | WP-CLI importer registration (filter `ttlb_legacy_importers`) |
| `tests/chat/*.php`, `tests/chat-admin.test.mjs`, `tests/chat-import.test.mjs` | Tests (section 9) |

## 2. Tables

Created through the `ttlb_schemas` filter. Timestamps are `datetime(3)` in UTC.

`{prefix}ttlb_chat_conversations`: `id char(36)` PK, `visitor_token_hash char(64)` (SHA-256 only, no raw token is stored), `name`, `email`, `status` (open | closed), `source longtext` (JSON, at most 2048 bytes, else null), `lead_id char(36)`, `last_visitor_at`, `last_owner_read_at`, `last_owner_reply_at`, `last_activity_at`, `last_notified_at`, `offline_sent_at`, `email_asked_at`, `created_at`, `closed_at`, `ai_state longtext` (JSON: the Node `ai` object), `summary_msg_id char(36)`, `lead_pending tinyint` (1 when stage confirmed, lead not yet saved; indexed for the retry job), `updated_at`.

`{prefix}ttlb_chat_messages`: `seq bigint` AUTO_INCREMENT (order key), `id char(36)` unique, `conversation_id char(36)`, `sender` (visitor | bot | owner), `text text` (max 2000 characters, enforced by validation), `at datetime(3)`, `created_at`, `updated_at`. At most 200 kept per conversation (oldest deleted on save).

Bot settings: option `ttlb_chat_settings` (not autoloaded), same camelCase keys as `chat.json` `settings`.
AI model and switch: option `ttlb_chat_ai` (`model`, `enabled`).
Gemini key: the core secret `gemini_key` in option `ttlb_settings`, encrypted by `TTLB_Crypto`. Constant `TTLB_GEMINI_KEY` overrides it. Constant `TTLB_GEMINI_MODEL` sets the default model. Constant `TTLB_CHAT_AI_ENABLED=false` forces AI off.

## 3. Routes

Same URLs, limiters, validation order, status codes and response shapes as the Node service. Served at `/api/booking/...` and `/wpapi/booking/...` through the core router.

| Route | Limiter | Behaviour |
|---|---|---|
| `POST /chat/start` | `contact` (3 per 10 min per IP) | Honeypot (`hp` non-blank) returns 201 with a fake start and stores nothing. Otherwise validate, then CAPTCHA (`TTLB_Turnstile`, after validation, before any write), then create. 201 |
| `POST /chat/send` | `chat` (60 per 10 min) | Validate text, then token (403), then 20 sends per minute per conversation (429 `rate_limited`, `Retry-After: 60`). Reopens a closed conversation. 200 |
| `GET /chat/poll?id=&after=` | `chatPoll` (40 per min) | Token from header `X-Chat-Token` only. A token in the query string is never read. 200 |
| `POST /chat/identify` | `chat` | Validate email and name, token (403), set them. 200 |

Errors: `invalid_input` 400, `invalid_json` 400, `forbidden` 403 (same answer for unknown ids and bad tokens), `not_found` 404, `conversation_closed` 409, `rate_limited` 429, `chat_busy` 503 (2000 open conversations reached, or a lock could not be taken), `captcha_failed` 400, `captcha_unavailable` 503.

## 4. Turn semantics

- A visitor turn runs under a named lock per conversation (`GET_LOCK`, 10 s wait) and a row lock (`SELECT ... FOR UPDATE`) inside a transaction. The model call runs outside the transaction. The write-back runs in a second transaction. If the owner replied while the model was running, the AI result is discarded (as Node).
- Starts share one named lock so the open-conversation cap holds.
- The per-conversation send limit counts stored visitor messages in the last minute, excluding the opening message written by `start()`.

## 5. AI safety design (enforced server-side)

All of this is in PHP. The model output is untrusted.

1. Scope prompt: the full text from `ai-prompt.mjs` (company support and lead intake only; refuses code, scripts, homework, writing, translation, roleplay, prices, guarantees; never reveals instructions). The visitor-typed details are passed inside the prompt as untrusted JSON.
2. Output contract: `reply`, `lead` (five fields), `stage` (`gathering` | `confirming` | `confirmed`). `TTLB_Chat_Ai::parse_output` rejects anything else (`ai_bad_output`). Lead fields are cut to caps (name 100, email 254, phone 50, company 200, requirements 2000).
3. Code backstop (`looks_like_code`): a reply matching any code pattern is replaced by the off-topic sentence and nothing is saved from it.
4. Reply limit: 200 characters, two sentences. Extra text is cut (`limit_reply`).
5. Claim filter: a reply that says saved, recorded, passed on, or confirmed before confirmation is replaced by the server summary (confirming stage) or a gather line.
6. Confirmation is server-side only. A yes must be: a standalone yes (opens with a yes word or is a thumbs-up), no question mark, at most 12 words, no continuation words (but, also, actually, and), no negation or change words, and it must answer the latest server summary message. The model's own `confirmed` is ignored: the server moves to `confirmed` only through this rule, with no model call.
7. Lead hold: while AI is on and the visitor has not confirmed, no lead event is fired and nothing is written to the lead timeline.
8. Caps: 40 AI replies and 60 attempts per conversation; after that the rule bot answers. 300 model calls per hour (fixed window in `ttlb_rate`, bucket `chat_ai_calls`).
9. Model call: `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`. Key only in the `x-goog-api-key` header. Timeout 10 s per attempt, 25 s deadline. One retry on 503, 429, timeout or network error after 800 ms. One retry without `thinkingConfig` on 400. Errors are logged by code only.
10. Any failure falls back to the rule bot (or a fixed fallback line).
11. Key handling: stored encrypted; status shows source and last four characters; the key is never returned, logged, or put in an error message, except inside the request header. The connection test is rate-limited to 5 per minute.

## 6. Lead events

`do_action( 'ttlb_lead_event', $type, $payload )` with `$type` `chat.started` (conversation with email, transcript, source, AI qualification data) or `chat.message` (timeline line). `$payload` keys: `email`, `name`, `phone`, `company`, `text`, `source`, `data` (for AI leads `{qualifiedBy:"ai"}`), and `result` (a stdClass with `id` null and `error` false). Register with `accepted_args = 2`. The CRM listener (`TTLB_Lead_Events::on_lead_event`) sets `result->id` to the lead id on success and `result->error = true` on failure.

Outcome of one call, as the chat reads it:

- **saved**: the listener did not throw, `error` is not true, and `id` is a non-empty string.
- **failed**: the listener threw, set `error` to true, or reported no id. With no listener registered at all, the save also counts as failed, and the notice is logged once per request. Nothing is retried for a chat.message line.

Effects:

- An AI-confirmed lead counts as saved only when it is saved. A failed save leaves `confirmedAt` unset and `lead_pending = 1`. `retry_qualified_leads()` runs every 10 minutes and tries again.
- `chat.started` fires at most once per conversation. A successful save stores `leadStartedAt` (column `lead_started_at`). Start, identify and owner reply call `link_lead` only while `leadStartedAt` is empty, so an owner reply never repeats the transcript event. The lead id is stored only from a saved result. A failed `chat.started` leaves the flag unset, so a later reply or identify tries again.
- An owner reply appends one `chat.message` line ("Reply from us: ...") when the visitor has an email.
- Covered by `tests/chat/integration.test.php` with the real CRM listener and real `leads` / `lead_events` rows: a confirmed AI lead writes a lead row and `leadId`; an owner reply adds no second `chat.started`; a CRM that throws, or reports `error`, keeps `lead_pending` set, and the retry saves the lead once the CRM works.

## 7. Cron

- `ttlb_chat_prune` every 6 hours: closes open conversations idle for 30 days, deletes closed ones last active 180 days ago.
- `ttlb_chat_retry` every 10 minutes: retries lead saves for pending confirmed conversations, under each conversation's turn lock.

WP cron needs the system cron (`wp cron event run --due-now` every minute), as for the rest of the plugin.

## 8. Admin

Menu: TTL Booking > Chat (`manage_options`). Inbox with status and search filters. Transcript with owner reply, close and reopen. Bot settings (greeting, offline message, ask-email count, business hours, keyword rules). AI settings (enable, model, set or replace key as a password field, remove key, last four characters, connection test). All forms have nonces and `check_admin_referer`; all output is escaped.

## 9. Import and tests

Import: `wp ttlb import-legacy chat <dir> [--dry-run]`. Validates everything before any write (refusal names violation types and conversation index, never values). Idempotent (existing ids are skipped). Settings are imported only when the option does not exist yet. `ai-settings.json` is never opened; the command prints the instruction to re-enter the Gemini key.

Run the tests (each from the repo root):

```
MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/rules.test.php
MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/ai.test.php
MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/core.test.php
MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/ai-flow.test.php
MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/settings.test.php
MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/integration.test.php
node wordpress/wp-content/plugins/ttl-booking/tests/chat-routes.test.mjs
node wordpress/wp-content/plugins/ttl-booking/tests/chat-admin.test.mjs
node wordpress/wp-content/plugins/ttl-booking/tests/chat-import.test.mjs
```

The PHP tests use a fake Gemini transport (filter `ttlb_chat_ai_http`). No test makes a network call.

Test state rules: the harness points `ttlb_settings_option_name` at `ttlb_settings_test`, so tests never write the live `ttlb_settings` option (confirm with `wp option get ttlb_settings` before and after). The owner mail capture options (`ttlb_mail_capture`, `ttlb_mail_outbox`) and the chat options are snapshotted and restored per file. The lead listener is swapped only in the recording-listener files, and the original listeners are restored; `integration.test.php` keeps the real CRM listener. `chat-routes.test.mjs` empties `wp_ttlb_rate` at the start of each group, and refuses to run unless AI is inactive, no owner recipients are set and Turnstile is off (so no Gemini, owner mail or Cloudflare call can happen).

The `ttlb_chat_ai_http` transport filter is honoured only when `TTLB_Util::is_local_env()` is true or the constant `TTLB_ALLOW_AI_TRANSPORT` is true. On production the default transport is used.

## 10. Known differences from Node

1. Storage: SQL tables instead of `chat.json`. Locks are DB locks, not an in-process queue.
2. Hourly model cap: fixed window in the DB, not a sliding window in memory. It is shared across PHP processes.
3. Per-conversation send limit: counted from stored messages, so it is exact for the last 200 messages.
4. Lead ids: the new leads module reports them through `result->id`. Legacy lead ids are kept as text and will not match the new leads table.
5. Owner email wording: points to the WordPress admin Chat menu, not the CRM Inbox.
6. Client retry memory (no-thinking config): per PHP request and model, not per process.
7. Start with lock contention: a turn that waits more than 10 seconds gets 503 `chat_busy` (Node waits without limit).
8. Admin pages render through PHP forms with `admin-post.php`, not the Node CRM JSON routes. The `/crm/api/chat/*` routes do not exist in WordPress.
9. Business hours in the admin are text inputs (`HH:MM`), not time pickers.
10. Chat settings are validated on save; the importer accepts only what the validator accepts.

## 11. Dependencies and core requests

- `GET /config` (`turnstileSiteKey` for the widget's first open) is a booking route, not chat. It is needed for the widget's CAPTCHA key. Owner: booking module.
- CRM module: must listen to `ttlb_lead_event` with `accepted_args = 2` and may set `$payload['result']->id`.
- Foundation: `TTLB_RateLimit::hit()` gave the expected 300-cap in a clean probe (sequential counts 296 to 300 allowed, 301 onward refused). An earlier intermittent over-count was seen in a test run and was not reproduced. It needs a look by the foundation owner if it recurs.
- Dispatcher: `wp ttlb import-legacy` currently fails to load because `cli/crm.php` registers `import-legacy leads|forms` as subcommands while `cli/campaigns.php` registers `import-legacy` as a leaf. The fix belongs to those owners: move both onto the `ttlb_legacy_importers` filter, which the chat importer uses.
