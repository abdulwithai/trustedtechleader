# Phase 2 inventory: booking-server, front-end, and integrations

Status: read-only inventory for the WordPress migration (theme `ttl`, plugin `ttl-core`).

**Dropped 2026-12-09:** the AI chat, the campaigns (email broadcasts) and the hosted forms are no longer part of the
build. Their code is archived (moved, not deleted) under `wordpress/archive/chat-feature` and
`wordpress/archive/campaigns-forms-features`. The sections, routes and files about them below are kept as a record of the
Node service only. The WordPress plugin provides booking, the availability calendar, contact and the CRM.
Scope: `booking-server/` (Node, 127.0.0.1:9300, nginx prefix `/api/booking/`), the Next.js app under `src/`, and the CRM UI under `booking-server/crm-ui/`.

Method and limits:
- Read by the author: `src/server.mjs`, `src/validate.mjs`, `src/bookings.mjs`, `src/slots.mjs`, `src/booking-cap.mjs`, `src/config.mjs`, `src/contact.mjs`, `src/turnstile.mjs`, `src/client-ip.mjs`, `src/crm/handler.mjs` (static whitelist and CSRF only).
- Read by delegated readers (file:line cited in their reports): chat feature, forms, campaigns, CRM store and auth, store-file, store-google, reminders, templates, notify-email, zoho-*, google.mjs, ics, timezones, logger, errors, events, scripts/crm-password.mjs, google-apps-script, the Next.js front-end (`src/`), and test titles.
- NOT opened by anyone: `booking-server/data/`, `customer-data/`, any `.env*`, and all secrets. Env var NAMES only.
- `booking-server/crm-ui/` screens: only the function list and the `api()` calls in `app.js`, `campaigns.js`, `chat.js` were grepped. `forms.js` and the CSS files were NOT read (UNVERIFIED).
- Which storage mode is live on the VPS (Google or file) is UNVERIFIED (would require reading `.env`, which is off limits).

---

## 1. HTTP routes of booking-server

All API routes live under `/api/booking` (`server.mjs` `API_PREFIX`). Route table is `createHandler` in `src/server.mjs` (`const routes`, about lines 229-395). Feature routes are merged in at about lines 392-397. Every response is JSON. Non-GET bodies must be `application/json` (else 415) and at most 16 KiB (else 413). CORS: allowed origin is `PUBLIC_SITE_URL` origin unless `ALLOWED_ORIGINS` is set; methods `GET, POST, OPTIONS`; headers `Content-Type, X-Booking-Token, X-Chat-Token`.

Classification: PUBLIC = called by the website visitor's browser. ADMIN = CRM session required. INTERNAL = monitoring or cron.

### 1a. Core booking routes (src/server.mjs)

| # | Method + path | Class | Limiter (per IP) | Request fields and validation | Success response | Side effects |
|---|---|---|---|---|---|---|
| 1 | GET /health | INTERNAL | none | none | `{ok, google, email, slack, storage, zohoCalendar, crm, googleAuth}` | none |
| 2 | GET /config | PUBLIC | reads 30 / 1 min | none | `{meetingMinutes, ownerName, maxDaysAhead, emailEnabled, turnstileSiteKey}` (`turnstileSiteKey` null when CAPTCHA off) | none |
| 3 | GET /slots?from=&to= | PUBLIC | reads 30 / 1 min | `from`, `to` = YYYY-MM-DD, real dates. `to` inclusive. Max 31 days (else 400 `range_too_large`). Optional header `X-Booking-Token` (reschedule picker: that booking is ignored in busy time) | `{slots: [ISO UTC start]}` | none (Google busy data cached 60 s) |
| 4 | POST /manage | PUBLIC | manage 30 / 1 min | `token` (1-200 chars). Format checked in service: 43 base64url chars, else 404 | `{booking: {start, end, name, email, meetLink, status}}` | none |
| 5 | POST /book | PUBLIC | writes 10 / 10 min, plus global booking cap (section 5) | `start` ISO with timezone designator (max 40 chars); `name` 1-100; `email` 1-200 and valid; `company` opt max 150; `website` opt max 200; `need` 1-1000; `timezone` IANA, max 64; `hp` honeypot; `turnstileToken` (when CAPTCHA on); `source` opt object (see attribution) | 201 `{ok, booking: {start, end, meetLink, manageUrl}}` | Creates booking. Visitor email (with .ics in file mode). Owner email to OWNER_EMAIL + NOTIFY_EMAILS. Slack. Zoho event and Zoho Meeting if on. CRM lead event `booking.booked` if CRM on. Hooks. Honeypot: fake 200, nothing stored or sent |
| 6 | POST /cancel | PUBLIC | writes 10 / 10 min | `token` (1-200), `reason` opt max 500 | `{ok:true}` | Status set to cancelled, record kept. CANCEL .ics to visitor, owner notice, Slack, CRM event, Zoho delete |
| 7 | POST /reschedule | PUBLIC | writes 10 / 10 min | `token`, `start` ISO with timezone | `{ok, booking: {start, end, meetLink, manageUrl}}` | Start/end updated, SEQUENCE+1, emails with REQUEST, Slack, CRM, Zoho update, reminder flags re-initialised |
| 8 | POST /contact | PUBLIC | contact 3 / 10 min | `name` 2-100 required; `email` required, max 254, valid; `phone` opt max 40; `company` opt max 120; `message` 10-2000 required; `consent` must be literal `true`; `hp`; `turnstileToken` | `{ok:true}` | Nothing stored by booking-server except CRM lead event. Slack message. Owner email (replyTo visitor). Honeypot returns `{ok:true}` with nothing sent. 503 `contact_unavailable` if no channel; 502 `contact_failed` if all channels fail |

Error codes seen across core routes: `invalid_input` (400), `invalid_json` (400), `captcha_failed` (400), `captcha_unavailable` (503), `slot_taken` (409), `booking_limit` (409), `already_cancelled` (409), `too_late` (410), `not_found` (404), `booking_capacity` (429, with Retry-After), `rate_limited` (429), `range_too_large` (400), `contact_unavailable` (503), `contact_failed` (502), `google_error` (502), `unsupported_media_type` (415), `payload_too_large` (413), `method_not_allowed` (405), `internal_error` (500).

### 1b. Feature routes (src/features, merged into the same router; forms, chat and campaigns dropped 2026-12-09)

Public feature routes:

| # | Method + path | Class | Limiter | Request | Success | Side effects |
|---|---|---|---|---|---|---|
| 9 | GET /forms/definition?slug= | PUBLIC | reads | `slug` | `{form}` (active only; no notify or autoReply settings exposed) | none. 404 if missing or inactive |
| 10 | POST /forms/submit | PUBLIC | forms 10 / 10 min | `slug`, `values` (keyed by field id), `hp`, `source` opt, `turnstileToken` | 201 `{ok, message, redirectUrl}` | Submission stored in forms.json. CRM lead event `form.submitted`. Owner email if `notifyOwner`. Auto-reply email if enabled and an email was given |
| 11 | POST /campaigns/unsubscribe | PUBLIC | contact 3 / 10 min | `t` (token) | 200 `{ok, message}`; invalid token 400 `invalid_token` | Suppression added, queued emails cancelled, drips ended, scheduled reviews cancelled, CRM timeline `campaign.unsubscribed` |
| 12 | POST /chat/start | PUBLIC | contact 3 / 10 min (per tests and chat report) | `name` opt max 100; `email` opt; `text` 1-2000 (required); `source` opt (max 2048 JSON); `hp`; `turnstileToken` | 201 `{id, token, messages, status, emailKnown, askEmail, ai}` (honeypot reply has no `ai`) | Conversation in chat.json. Lead event unless held (section 5). Owner email kind `new`. Gemini call if AI on |
| 13 | POST /chat/send | PUBLIC | chat 60 / 10 min per IP; 20 / 1 min per conversation | `id`, `token` (IN BODY), `text` 1-2000 | 200 `{messages, status, emailKnown, askEmail, ai}` | Visitor message appended. Closed conversation reopened. Owner "returned" email (10 min silence). Gemini call if AI on. 403 on bad token, 429 `rate_limited` |
| 14 | GET /chat/poll?id=&after= | PUBLIC | chatPoll 40 / 1 min | `id`, `after` (message id, max 64). Token in header `X-Chat-Token` ONLY | 200 `{messages, status, emailKnown, askEmail, ai}` | none (read-only) |
| 15 | POST /chat/identify | PUBLIC | chat 60 / 10 min | `id`, `token` (body), `name` opt max 100, `email` required max 254 | 200 `{status, emailKnown:true, askEmail:false, ai}` | Sets name and email. Lead event if email changed and not held |

### 1c. CRM routes (ADMIN)

Static UI (public, no login): `GET /crm` (301 to `/crm/`), `/crm/`, `/crm/index.html`, `/crm/assets/app.js`, `/crm/assets/app.css`, `/crm/favicon.ico`, `/crm/favicon.svg`, `/crm/apple-touch-icon.png`, `/crm/assets/ttl-mark.svg`, plus one `/crm/assets/<feature>.js` (and optional .css) per feature (`src/crm/handler.mjs` `STATIC_FILES`, about lines 32-43, and 281-296).

Auth and session routes (no session needed): `POST /crm/api/login` (body `password`, max 1024 chars; 401 `invalid_credentials`; 429 `rate_limited`), `POST /crm/api/logout`, `GET /crm/api/session`.

Authenticated routes (session cookie required; all non-GET also need the CSRF header):
- `GET /crm/api/features`
- Leads: `GET /crm/api/leads` (query `q`, `status`, `tag`, `sort`), `GET /crm/api/leads/counts`, `GET /crm/api/leads.csv`, `POST /crm/api/leads`, `GET /crm/api/leads/:id`, `PATCH /crm/api/leads/:id` (whitelist: name, email, phone, company, website, status, tags, value, nextFollowUp), `DELETE /crm/api/leads/:id`, `POST /crm/api/leads/:id/notes` (body `text`, max 5000)
- Forms (dropped 2026-12-09): `GET /crm/api/forms`, `POST /crm/api/forms`, `GET|PUT|DELETE /crm/api/forms/:id`, `POST /crm/api/forms/:id/duplicate`, `GET /crm/api/forms/:id/submissions?offset&limit`, `GET /crm/api/forms/:id/submissions.csv`
- Campaigns (dropped 2026-12-09): `GET /crm/api/campaigns/overview`, templates (`GET|POST /campaigns/templates`, `POST /campaigns/templates/preview`, `PATCH|DELETE /campaigns/templates/:id`), `POST /campaigns/segment-count`, broadcasts (`GET|POST /campaigns/broadcasts`, `PATCH|DELETE /campaigns/broadcasts/:id`, `POST .../:id/schedule|unschedule|cancel`), sequences (`GET|POST /campaigns/sequences`, `PATCH /campaigns/sequences/:id`, `POST .../:id/enroll`), `GET /campaigns/reviews`, suppression (`GET|POST /campaigns/suppression`, `POST /campaigns/suppression/remove`)
- Chat (dropped 2026-12-09): `GET /crm/api/chat/conversations?status=&q=`, `GET|PATCH /chat/conversations/:id`, `POST /chat/conversations/:id/reply`, `GET|PUT /chat/settings`, `GET|PUT /chat/ai-settings`, `DELETE /chat/ai-settings/key`, `POST /chat/ai-settings/test` (one real Gemini call, 5 per minute)

Errors: 401 `unauthorized`, 403 `csrf_rejected`, 415, 413 (body above 64 KiB), 400 `invalid_json`, 404, 405.

### 1d. Internal and scheduled jobs (INTERNAL)

| Job | Schedule | Source | Action |
|---|---|---|---|
| Booking reminders | every `REMINDER_INTERVAL_MINUTES` (default 5, range 1-60) | `src/reminders.mjs` | 24 h and 1 h visitor emails, owner 1 h email and Slack ping (section 5) |
| Google auth monitor | every 6 h (`SIX_HOURS_MS`) and once at start | `src/auth-monitor.mjs` | Google token check. On failure logs and posts to Slack |
| Campaign engine tick (dropped 2026-12-09) | every 60 s | `src/features/campaigns/index.mjs:41` | Sends queued email under rate rules (section 5) |
| Chat prune (dropped 2026-12-09) | every 6 h | `src/features/chat/index.mjs:192` | Closes idle conversations, deletes old closed ones |
| Chat AI-lead retry (dropped 2026-12-09) | every 10 min | `src/features/chat/index.mjs:193` | Retries failed lead saves for confirmed chats |
| Zoho calendar sync | event-driven (booking hooks), not cron | `src/zoho-calendar-sync.mjs` | Create, update, delete Zoho event |
| Rate-limiter pruning | every 60 s | `src/server.mjs` | Memory cleanup only |

### 1e. Apps Script (outside the server)

`google-apps-script/ttl-reminders.gs`: runs in the owner's Google account on a 15-minute trigger. It sends its own 24 h and 1 h visitor reminders (subject identical for both). This duplicates the Node reminders if both are on. See section 4.

---

## 2. Public front-end surfaces (Next.js, `src/`)

Every functional surface is a `'use client'` React component. API base is `NEXT_PUBLIC_BOOKING_API`, default `/api/booking` (`src/components/booking/api.ts:5`). Only that one env var is read by these surfaces.

| Surface (route) | File and component | Endpoints (method + path) | Payload and notes |
|---|---|---|---|
| Booking widget `/book/` | `src/app/book/page.tsx:22-29`; `src/components/booking/BookingWidget.tsx` (`BookingWidget`, line 166); `SlotPicker.tsx` | GET /config; GET /slots (no token); POST /book | Book body: `start` (UTC ISO), `name`, `email`, `need`, `company`, `website`, `timezone`, `hp`, `turnstileToken`, `source`. Query prefill `?name= &email= &company= &website= &need=` fills empty fields only (`BookingWidget.tsx:56-74`). Shows `booking_limit` mailto copy. Pushes `booking_complete` to `dataLayer` |
| Manage page `/book/manage/` | `src/app/book/manage/page.tsx:16-27` (robots noindex, follow); `src/components/booking/ManageBooking.tsx` (`ManageBooking`, line 70) | POST /manage; POST /cancel; POST /reschedule; GET /slots with header `X-Booking-Token` | Token read from `#token=` fragment first, then `?token=`, then stored in sessionStorage key `ttl_manage_token`. Cancel body `{token, reason}`; reschedule body `{token, start}` |
| Contact form `/contact/` | `src/app/contact/page.tsx`; `src/components/contact/ContactForm.tsx` (`ContactForm`, line 51) | POST /contact; GET /config | Body: `name, email, phone, company, message, consent: true, hp, turnstileToken`. NO `source` field. Client checks: name >= 2, message >= 10, email regex |
| Hosted forms `/f/<slug>` and `/f/?id=` (dropped 2026-12-09) | `src/app/f/page.tsx`; `src/components/forms/HostedForm.tsx`; `CrmForm.tsx:104`; `src/components/forms/FormFallback.tsx` (serves `/f/<slug>` through `src/app/not-found.tsx`) | GET /forms/definition?slug=; POST /forms/submit; GET /config | Submit body: `slug, values (keyed by field id), hp, source, turnstileToken`. Redirect only to same-site path or https. 15 s timeout. Clean `/f/<slug>` works only because the static host serves the 404 page for `/f/*` |
| Chat launcher and panel (dropped 2026-12-09) | `src/components/chat/ChatWidget.tsx` (`ChatWidget`, line 156) mounted in `src/app/layout.tsx:47`; hidden on `/book*` | POST /chat/start; POST /chat/send (token in body); GET /chat/poll (token in header `X-Chat-Token`); POST /chat/identify; GET /config (key loaded on first open only) | Poll: 4 s open, 20 s open and hidden, 45 s closed, 120 s closed and hidden, backoff to 60 s on error, 30 s request timeout (`ChatWidget.tsx:16-21`). Stores `{id, token}` in localStorage `ttl_chat`; unread marker in `ttl_chat_seen`. AI disclosure text shown when `ai` is true |
| Attribution and UTM capture | `src/components/AttributionTracker.tsx` (calls `recordPageView` on each route change, mounted in `layout.tsx:46`); `src/lib/attribution.ts` | none (data attached to POST bodies as `source`) | Stored in sessionStorage `ttl_attr`. Record: `landing`, `referrer` (origin and path only, own hosts dropped), `utm` (utm_source, utm_medium, utm_campaign, utm_term, utm_content; each max 100), `clickId` (name only of gclid, fbclid or msclkid; value never read), `from` and `ref` (from `?from=` and `?ref=`, max 100), `pages` (last 10 paths, each max 200). `bookFrom` derived. Attached as `source` to POST /book, POST /forms/submit and POST /chat/start. NOT sent with /contact |
| Unsubscribe `/unsubscribe/` (dropped 2026-12-09) | `src/app/unsubscribe/page.tsx`; `src/components/unsubscribe/UnsubscribeClient.tsx` | POST /campaigns/unsubscribe `{t}` | Token from `?t=`, checked client-side against `^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$` before any request |
| Cookie/consent and analytics | `src/components/Tracking.tsx` (GTM loaded client-side); `src/components/CookieSettingsButton.tsx` | none on booking-server | localStorage `ttl_consent`. Consent Mode v2 defaults. EU/UK/CH need explicit Accept. Honors Global Privacy Control |
| Turnstile loader | `src/components/booking/Turnstile.tsx` | loads Cloudflare `api.js` (explicit render, managed, light) | Site key from GET /config `turnstileSiteKey`. Token field name `turnstileToken` on /book, /forms/submit, /contact, /chat/start |

Static pages in `src/app` (pure content, port as WordPress pages):
- `/about/`, `/services/`, `/services/[slug]/` (data in `src/lib/service-pages.ts`), `/industries/`, `/industries/[slug]/` (data in `src/lib/industries/*`), `/case-studies/` and 26 `/case-studies/<slug>/` pages, `/blog/` and `/blog/<slug>/` (data in `src/lib/blog.ts`), `/privacy/`, `/terms/`.
- `/blog/feed.xml/route.ts` is a route handler (RSS), not a page.
- `/` is NOT pure: `src/app/page.tsx:7` imports `ContentEngine` (`'use client'`).
- Some sections use client components (`GroupFilter`, `CaseStudyFilter`, `ServiceHeroMedia`, `Cinematic`, `Mosaic`, and others). Their internals were not read (UNVERIFIED).

React-only, WordPress theme cannot run as-is (all of these): BookingWidget, SlotPicker, ManageBooking, ContactForm, HostedForm/CrmForm, ChatWidget, AttributionTracker, Tracking, UnsubscribeClient, Turnstile loader, ContentEngine, SiteHeader, ScrollReveal, CookieSettingsButton. Each needs state, effects, `fetch` with AbortController, `window` and `document`, localStorage and sessionStorage, focus handling, and the Turnstile script. Options are a vanilla-JS rewrite that calls the same endpoints, or embedding the built bundle.

Token storage is inconsistent across surfaces: sessionStorage for manage token and attribution; localStorage for chat token, consent and timezone (`src/components/booking/timezones.ts:5-6`). Token placement is also inconsistent: body for manage, cancel, reschedule, chat send and identify; header for `/slots` (`X-Booking-Token`) and chat poll (`X-Chat-Token`).

---

## 3. Data stores (booking-server)

Location: `DATA_DIR` (default `booking-server/data`; env var NAME `DATA_DIR`). Files are written atomically: temp file, mode 0600, fsync, rename; directories 0700. Corrupt files refuse to load (the server does not start, or the feature does not load), rather than being overwritten. Field names and types only below. No values.

| File | Owner module | Record shape (fields, types) | Written by | Read by |
|---|---|---|---|---|
| `bookings.json` (file mode only) | `src/store-file.mjs` | `{version:number, bookings:[{id:string, tokenHash:string(sha256 hex), start:string(ISO), end:string(ISO), status:'confirmed'|'cancelled', name:string, email:string, emailLower:string, company:string, website:string, need:string, timezone:string, meetLink:string|null, sequence:number, cancelReason:string, createdAt:string, updatedAt:string, source?:object, reminder flags:string}]}` | bookings service (book, cancel, reschedule), reminders (flags) | availability, manage, reminders |
| Google Calendar events (Google mode) | `src/store-google.mjs` | Event `summary`, `description` (lines), `start`/`end` (dateTime, timeZone = visitor), `attendees` (visitor only), `conferenceData`, `extendedProperties.private`: `ttlBooking`='1', `ttlTokenHash`, `ttlEmail`, `ttlTimezone`, `ttlSource` (JSON, owner-only), reminder flags (`ttlReminder24`, `ttlReminder1`, `ttlSlack1`, `ttlOwnerEmail1`, `ttlFail24`, `ttlFail1`) | store-google | store-google, reminders |
| `zoho-calendar.json` | `src/zoho-calendar-sync.mjs` | map bookingId to `{uid:string, etag:string, endMs?:number}`. Pruned after 30 days | sync hook | sync hook |
| `chat.json` (dropped 2026-12-09) | `src/features/chat/model.mjs`, `store.mjs` | `{version:1, settings:{enabled:boolean, greeting:string, offlineMessage:string, askEmailAfter:number, rules:[{id, keywords:string[], answer:string, active:boolean}], businessHours:null|{days:number[], start:string, end:string}}, conversations:[{id, visitorTokenHash:string, name, email, status:'open'|'closed', messages:[{id, at, from:'visitor'|'bot'|'owner', text}], leadId:string|null, source:object|null, lastVisitorAt, lastOwnerReadAt, lastOwnerReplyAt, lastActivityAt, lastNotifiedAt, offlineSentAt, emailAskedAt, createdAt, closedAt, ai:null|{name, email, phone, company, requirements:string, stage:string, replies:number, aiAttempts:number, confirmedAt:string|null, summaryMsgId:string|null, summary:null|object}}]}` | chat core, admin | chat core, admin |
| `ai-settings.json` (dropped 2026-12-09) | `src/features/chat/ai-settings.mjs` | `{version:1, model:string|null, enabled:boolean, keyCipher:string|null}`. `keyCipher` format `v1.<iv>.<tag>.<body>`, AES-256-GCM, key from HKDF over `CRM_SESSION_SECRET` | CRM AI settings | chat AI provider |
| `forms.json` (dropped 2026-12-09) | `src/features/forms/index.mjs` (FILE_NAME) | `{version:1, forms:[{id, slug, title, description, submitLabel, successMessage, redirectUrl, fields:[{id, type, label, required, placeholder, options, maxLength}], notifyOwner, autoReply:{enabled, subject, body}, active, createdAt, updatedAt}], submissions:[{id, formId, at, values:{}, email, source, leadId}]}` | forms service, CRM | forms, CRM CSV |
| `campaigns.json` (dropped 2026-12-09) | `src/features/campaigns/store.mjs` | `{version:1, secret:string(base64 32 bytes, generated on first run), templates, broadcasts, sequences, enrollments, suppression, outbox:[{to, subject, html, text (cleared after send), status, attempts, lastError}], reviews, unsubscribeIds:{email: id}, sendPausedUntil}` | campaign engine, admin | engine, unsubscribe |
| `leads.json` | `src/crm/store.mjs` | `{version:1, leads:[{id:string(uuid), name, email, emailLower, phone, company, website, status:'new'|'contacted'|'qualified'|'proposal'|'won'|'lost', tags:string[], value:number|null, nextFollowUp:string|null, firstSource:object|null, lastSource:object|null, createdAt, updatedAt, timeline:[{id, at, type, text, data?}]}]}`. Max 500 timeline entries per lead | CRM store (all feature and booking hooks write through `recordEvent`) | CRM UI, feature jobs |
| `json-file` helper (dropped 2026-12-09) | `src/features/json-file.mjs` | generic store used by forms and campaigns (validated load and write, serialised updates) | | |

Not opened: `booking-server/data/` contents.

---

## 4. External integrations

Env var NAMES only. "On when" is the config condition.

| # | Integration | Code and endpoints | What it does (feature) | Env var names | On when | Failure behaviour |
|---|---|---|---|---|---|---|
| 1 | Google Calendar v3 and OAuth | `src/google.mjs`: token `https://oauth2.googleapis.com/token`, API `https://www.googleapis.com/calendar/v3`. freeBusy, events list, get, insert (conferenceDataVersion=1), patch, delete. `src/store-google.mjs`; `scripts/google-auth.mjs` (one-time consent helper, prints refresh token) | Google Calendar is the booking store and source of truth. Busy times. Google Meet link. Google sends invite and update emails (sendUpdates all on insert and delete) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, optional `BOOKING_CALENDAR_ID` (default primary), `BUSY_CALENDAR_IDS` | all three set (`config.mjs` storage mode google) | 502 `google_error` to visitor. Token refresh failure same. Auth monitor alerts Slack every 6 h |
| 2 | Resend | `POST https://api.resend.com/emails`, bearer auth, 10 s timeout. Attachments base64 | Visitor and owner transactional email | `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_TRANSPORT` (default `resend`) | key and from set | Logged, status only. Visitor never sees it |
| 3 | Local sendmail (Postfix) | `src/notify-email.mjs` spawns `SENDMAIL_PATH` with `-t -i -f`. MIME in `src/mime.mjs` | Same emails | `EMAIL_TRANSPORT=sendmail`, `EMAIL_FROM`, `SENDMAIL_PATH` (default `/usr/sbin/sendmail`) | transport sendmail | Exit code logged. Kill after max(timeout, 15 s) |
| 4 | Zoho Mail API | `src/notify-email.mjs` (`createZohoMail`); `src/zoho-auth.mjs`. `GET {base}/api/accounts`, `POST .../attachments`, `POST .../messages`. Base `https://mail.zoho.com`, 8 s timeout. No reply-to, no plain-text part | Same emails | `EMAIL_TRANSPORT=zoho`, `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `EMAIL_FROM`, optional `ZOHO_ACCOUNTS_URL`, `ZOHO_MAIL_API_URL`, `ZOHO_MAIL_ACCOUNT_ID` | transport zoho | Token retried once on 401. Failures flagged beforeSend (campaign engine pauses) |
| 5 | Zoho Calendar and Zoho Meeting | `src/zoho-calendar.mjs`: `https://calendar.zoho.com`, `/api/v1/calendars/{cal}/events` (create, update, get, delete), freeBusy `/api/v1/calendars/freebusy`, 20-day chunks. `src/zoho-calendar-sync.mjs` (booking hook) | Mirror bookings to a Zoho calendar. Busy blocking. Zoho Meeting links per booking | `ZOHO_CALENDAR_SYNC`, `ZOHO_CALENDAR_BLOCK_BUSY`, `ZOHO_MEETING_LINKS`, `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, optional `ZOHO_CALENDAR_UID`, `ZOHO_CALENDAR_API_URL`, `OWNER_EMAIL` (required for busy blocking) | file mode only (ignored with a warning in Google mode) | Sync never throws into booking. Meeting link wait 8 s, else falls back to `MEETING_LINK` |
| 6 | Slack incoming webhook | `src/notify-slack.mjs`: POST JSON `{text, blocks}`, 10 s timeout | Owner alerts for bookings, reschedules, cancellations, 1 h reminder, contact form, booking cap, Google disconnect | `SLACK_WEBHOOK_URL` (https only) | URL set | Logged, URL never logged |
| 7 | SMTP and email provider summary | covered by rows 2 to 4 | | | | |
| 8 | Cloudflare Turnstile | `src/turnstile.mjs`: POST `https://challenges.cloudflare.com/turnstile/v0/siteverify`, 5 s timeout, form body with secret, response, remoteip | Bot check on /book, /contact, /forms/submit, /chat/start | `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` (both or neither) | both set | Fails closed: 503 `captcha_unavailable`. Failed check does not use booking cap |
| 9 | Gemini (chat AI) (dropped 2026-12-09) | `src/features/chat/ai.mjs`: `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, header `x-goog-api-key` | Website chat replies, lead extraction | `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash`), `CHAT_AI_ENABLED` (default true). CRM-saved key overrides `GEMINI_API_KEY` | key set and switch on | Rule-bot fallback. Logs code only |
| 10 | Google Apps Script | `google-apps-script/ttl-reminders.gs`; runs in owner's Google account via MailApp and Calendar advanced service | Visitor 24 h and 1 h reminder emails | none (constants in the script; a hard-coded reply-to owner address, value not reproduced here) | trigger installed manually | Per-event try and catch; flag cleared on send failure, so retried next run |
| 11 | Google Analytics or GTM (front-end only) | `src/components/Tracking.tsx` loads `googletagmanager.com/gtm.js` client-side after consent | Analytics, conversion events | none on server (container ID hard-coded in the component) | consent granted | none on server |
| 12 | CRM login (self-hosted) | `src/crm/auth.mjs`, `scripts/crm-password.mjs` | Admin sign-in | `CRM_PASSWORD_HASH`, `CRM_SESSION_SECRET`, `CRM_COOKIE_SECURE` (default true) | hash and secret both set | Throttle: 5 failures per IP per 15 min, 100 global |

Other env var NAMES seen (not integrations): `PUBLIC_SITE_URL`, `ALLOWED_ORIGINS`, `OWNER_NAME`, `OWNER_EMAIL`, `NOTIFY_EMAILS`, `OWNER_TIMEZONE`, `OWNER_LOCAL_TIMEZONE`, `WORKING_HOURS`, `MEETING_MINUTES`, `BUFFER_MINUTES`, `SLOT_STEP_MINUTES`, `MIN_NOTICE_HOURS`, `MAX_DAYS_AHEAD`, `MEETING_LINK`, `BOOKING_MAX_PER_HOUR`, `BOOKING_MAX_PER_DAY`, `REMINDER_INTERVAL_MINUTES`, `CAMPAIGN_MAX_PER_HOUR`, `CAMPAIGN_SENDER_ADDRESS_LINE`, `REVIEW_REQUEST_URL`, `REVIEW_REQUEST_DELAY_HOURS`, `LOG_LEVEL`, `DATA_DIR`, `PORT` (default 9300), `HOST` (default 127.0.0.1).

---

## 5. Business rules to preserve (constant values from source)

### 5a. Booking and slots (`src/slots.mjs`, `src/config.mjs`, `src/bookings.mjs`, `src/validate.mjs`)
- Defaults (config.mjs): `MEETING_MINUTES` 20 (range 5-480); `BUFFER_MINUTES` 10 (0-240); `SLOT_STEP_MINUTES` 30 (5-480); `MIN_NOTICE_HOURS` 12 (0-8760); `MAX_DAYS_AHEAD` 30 (1-365).
- Working hours: `WORKING_HOURS` JSON keyed mon..sun, windows `HH:MM-HH:MM` in `OWNER_TIMEZONE`. Default Mon to Fri `09:00-17:00`.
- Owner zone default `America/New_York` (`OWNER_TIMEZONE`).
- Candidate starts: on the step grid, inside a working window, where the meeting ends before the window closes. Wall-clock times via luxon, so DST is handled.
- Bookable window: `lo = max(from, now + minNotice)`, `hi = min(to, now + maxDays)`.
- Overlap: half-open, buffer on both sides: `from < busy.end && busy.start < to` with `from = start - buffer` and `to = start + meeting + buffer`.
- `/slots` range: `from` to `to` inclusive, at most 31 days (`MAX_RANGE_DAYS = 31`).
- Busy lookup pads one day each side. Google busy cached 60 s, max 100 entries. File store is never cached.
- Booking time check runs inside an in-process mutex, with a fresh busy read. Failure is `slot_taken` 409.
- Max upcoming bookings per visitor email: `MAX_UPCOMING_PER_EMAIL = 2` (compared case-insensitively). Else 409 `booking_limit`.
- Cancel and reschedule: after start is 410 `too_late`. Cancelled again is 409 `already_cancelled`.
- Manage token: `randomBytes(32)`, base64url (43 chars). Only SHA-256 hex stored. Manage URL `${PUBLIC_SITE_URL}/book/manage/#token=<token>`.
- Reschedule: `SEQUENCE` +1, ICS UID stays the booking id.
- Visitor timezone: fallback `America/New_York` (`VISITOR_FALLBACK_TIMEZONE`) when missing or invalid. Owner zone is never shown to the visitor.
- Honeypot: any non-blank `hp` gives a fake success with no side effects.
- Attribution `source`: JSON at most 900 chars when stored (`SOURCE_JSON_MAX`); per-field caps: path 200, UTM 100, pages 10, tags 100 (`from`, `ref`). Owner-only; never in visitor mail, ICS or Google event text.

### 5b. Global booking cap (`src/booking-cap.mjs`)
- `BOOKING_MAX_PER_HOUR` default 10 (1-1000); `BOOKING_MAX_PER_DAY` default 30 (1-10000).
- Rolling windows, in memory (resets on restart). Refusal: 429 `booking_capacity` with Retry-After. Slack alert once per trip, with no visitor data.
- Reserved after validation and CAPTCHA, released if the booking fails.

### 5c. Rate limits (per IP, fixed window, in memory; `src/server.mjs`)
- reads 30 per 1 min; writes (`/book`, `/cancel`, `/reschedule`) 10 per 10 min; manage 30 per 1 min; contact 3 per 10 min; chat messages 60 per 10 min; chat poll 40 per 1 min; forms submit 10 per 10 min.
- Client IP: last `X-Forwarded-For` entry, only when the TCP peer is loopback (`src/client-ip.mjs`).
- Body cap 16 KiB (`MAX_BODY_BYTES`).

### 5d. Reminders (`src/reminders.mjs`)
- `LOOKAHEAD_MS = 25h`; `MAX_VISITOR_ATTEMPTS = 5` (then flag set to `x`, logged once).
- 24 h visitor email when remaining is at most 24 h and more than 1 h. If remaining is at most 1 h at first sight, the 24 h flag is set silently with no email.
- 1 h block when remaining is at most 1 h: visitor 1 h email, owner Slack ping, owner 1 h email (each once, flagged after success).
- Reminders are never sent for cancelled bookings, and the job skips a booking whose start moved.
- Subjects: `Reminder: your call with <owner> is tomorrow` (24 h); `Reminder: your call with <owner> starts in 1 hour` (1 h). Owner 1 h subject `Call in 1 hour: <who>`.
- Duplication risk: Apps Script sends its own reminders with a different subject. Both on means double emails. Decide one before cutover.

### 5e. Email and invites (`src/templates.mjs`, `src/ics.mjs`, `src/bookings.mjs`)
- Visitor subjects (exact): `Your call with <owner> is confirmed`; `Your call with <owner> has been rescheduled`; `Your call with <owner> has been cancelled`.
- Owner subjects: `New discovery call booked: <who>` (plus ` (<company>)`); `Discovery call rescheduled: <who>`; `Discovery call cancelled: <who>`.
- Visitor mail shows visitor zone only. Owner mail shows customer time first, then owner zone and optional local zone only when the UTC offset differs.
- ICS: `PRODID:-//Trusted Tech Leader//Booking//EN`; CRLF; 75-octet folding (never split UTF-8); visitor copy `METHOD:REQUEST` (or `CANCEL`), owner copy `METHOD:PUBLISH`; attachment name `invite.ics`. Attached only in file mode, and only if the owner copy is not handled by Zoho sync.
- Escaping: HTML escaping for all visitor values; Slack escapes `& < >` only; Slack clip limits 2900 (sections), 1900 (fields).
- Notifications are best effort: failure is logged and never changes the booking result.

### 5f. Unsubscribe and campaigns (`src/features/campaigns/*`) (dropped 2026-12-09)
- Unsubscribe token: `<id>.<sig>`. `id` = 16 base64url chars (12 random bytes). `sig` = base64url HMAC-SHA256 (43 chars), key = campaign secret, message = `campaigns-unsubscribe-v1:` + id. Compared with `timingSafeEqual`. No expiry. Max length 100.
- Unsubscribe link: `${PUBLIC_SITE_URL}/unsubscribe/?t=<token>`. Same answer every time; never shows the address.
- Footer guard: rendering throws `A postal address is required to render campaign email` when `CAMPAIGN_SENDER_ADDRESS_LINE` is empty. Scheduling refused with 409 `postal_address_missing`. Engine skips send steps.
- Footer HTML text: `You are receiving this because you contacted TrustedTechLeader.` then `To stop receiving these emails, <a>unsubscribe</a>.` then the postal address line. Text footer: `--` then the same three lines.
- Caps: `CAMPAIGN_MAX_PER_HOUR` default 30 (1-300), rolling hour; per-tick cap `max(1, ceil(maxPerHour / 60))`. `MAX_RECIPIENTS = 500` per broadcast. `MAX_ATTEMPTS = 3`. Retry backoff base 5 min, doubling. `PAUSE_MS = 15 min` on 429, 5xx, or beforeSend error. `UNCERTAIN_PAUSE_MS = 5 min`. Stuck sends recovered after 10 min. Done items pruned after 7 days.
- Merge fields: `name`, `firstName`, `company` only. Unknown fields are a problem. Body max 10000, subject max 200.
- Review request (booking hook): due at booking end plus `REVIEW_REQUEST_DELAY_HOURS` (default 2, range 0-720). Off when `REVIEW_REQUEST_URL` is empty; must be https. Subject `Thank you for speaking with us, {{firstName}}`. Cancelled booking cancels the review.
- Suppression is re-checked before each send. Unsubscribe suppresses and cancels queued mail.

### 5g. Forms (`src/features/forms/model.mjs`) (dropped 2026-12-09)
- `MAX_FORMS = 200`; `MAX_FIELDS = 20`; `MAX_OPTIONS = 50`; `SUBMISSIONS_PER_FORM = 5000` (oldest dropped).
- Field types: text, email, phone, textarea, select, checkbox, number, date. Caps: text 500, textarea 2000, email 254, phone 40. Defaults: text 200, textarea 2000, email 254, phone 40.
- Exactly one email field when a form is active. Slug `^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$`. Slug cannot change after create.
- Redirect: same-site path (not `//` or `/\`) or https only.
- Submission order: honeypot first (fake success), validation, CAPTCHA, store, CRM event, emails (failures logged only).
- CSV: RFC 4180; cells starting with `= + - @` or tab or CR get a leading apostrophe (phone-like numbers exempt).

### 5h. Chat (`src/features/chat/*`) (dropped 2026-12-09)
- `MAX_AI_REPLIES = 40` and `MAX_AI_ATTEMPTS = 60` per conversation. `GEMINI_CALLS_PER_HOUR = 300` per process.
- `MAX_GATHER_REPLIES = 8`. Summary shown when stage is not gathering or replies reach 8.
- Lead writes held while AI is on and the visitor has not confirmed (no `chat.started`, no `Visitor:` lines).
- Confirm is server-side only: the visitor must reply with a short "yes" (no question mark, at most 12 words, no negation or change words, no continuation words), replying to the latest summary. The model's own "confirmed" is ignored.
- `REPLY_MAX_CHARS = 200`; `REPLY_MAX_SENTENCES = 2`. Message max 2000 chars; 200 messages kept per conversation.
- Per conversation: 20 visitor messages per minute (429 `rate_limited`, Retry-After 60).
- Open conversations idle 30 days are closed; closed ones deleted 180 days after last activity. At most 2000 open conversations.
- Owner "returned visitor" email: silence threshold 10 min; at most one per conversation per 10 min.
- Gemini: model default `gemini-3.5-flash`; timeout 10 s per attempt, 25 s total; one retry on 503, 429, timeout or network error (800 ms); one retry without `thinkingConfig` on 400. Output: reply 1-1500 chars; lead field caps name 100, email 254, phone 50, company 200, requirements 2000. SAFETY block gives `ai_blocked`.
- Backstop regexes on replies (`looksLikeCode`): code fences; line-start keywords `def`, `class`, `import`, `function`, `const`, `let`, `var`, `public`, `#include`, `SELECT ... FROM`; `def name(` or `function name(` or `=> {`/`=> (`; braces or semicolons across lines with `=` or `(`. Matching reply replaced with: `I can only help with TrustedTechLeader's services. What would you like help with for your business?`.
- Claim filter replaces "saved, recorded, confirmed, passed on" claims with the server summary (confirming stage) or `Thanks for that. Could you tell me a bit more about what you need?`.
- Scope prompt (full text in the chat report, `src/features/chat/ai-prompt.mjs:35-71`): company support and lead-intake only. Refuses code, scripts, homework, writing, translation, roleplay, prices, guarantees. Never reveals instructions. Ignores role-change requests. Off-topic gets one friendly line, then steer back. Requires JSON output with `reply`, `lead`, `stage` (`gathering` or `confirming`).
- Phone is asked for in the prompt but NOT required by code.

### 5i. CRM and admin auth (`src/crm/*`)
- Session cookie `ttl_crm`: HttpOnly, SameSite=Strict, Path=/, Max-Age 43200 (12 h), Secure unless `CRM_COOKIE_SECURE=false`.
- Token `v1.<expiryMs>.<nonce 18 bytes>.<HMAC-SHA256>`; key `CRM_SESSION_SECRET` (min 32 chars). Logout revokes in memory only (lost on restart).
- CSRF: non-GET needs header `X-CRM-Request: 1`; if `Origin` sent, its host must match `Host`. Else 403 `csrf_rejected`.
- Body: JSON only, 64 KiB max.
- Password hash `scrypt$N$r$p$saltB64$hashB64`. New: `N=131072` (2^17), `r=8`, `p=1`, keyLen 64, salt 16 bytes, maxmem 256 MiB. Verify accepts older `N=16384`.
- Login throttle: 5 failures per IP per 15 min; 100 global per 15 min.
- Lead statuses: new, contacted, qualified, proposal, won, lost. Name max 200; note max 5000; tags max 20 of 40 chars; timeline max 500 entries.

---

## 6. Admin UI (`booking-server/crm-ui/`)

Served from `/crm/` (single-page app, no build step, `index.html` loads `assets/app.js` and `assets/app.css`).

| File | Lines | What it is |
|---|---|---|
| `index.html` | 22 | Shell. Notice region, `#app`, scripts |
| `app.js` | 1408 | Core app: login screen, session, router (`registerView`), nav, lead list (search, status and tag filters, sort, counts, CSV link), lead create and edit dialog, lead detail (fields, notes, timeline, attribution cards, quick links), feature loader (`/crm/api/features`) |
| `app.css` | ~19 KB | Styles for the app |
| `forms.js` (dropped 2026-12-09) | 528 | Forms feature screens: list, create and edit, fields editor, submissions with CSV (API calls NOT grepped; UNVERIFIED) |
| `forms.css` (dropped 2026-12-09) | 3.4 KB | Forms styles |
| `campaigns.js` (dropped 2026-12-09) | 616 | Campaigns screens: overview, templates (with preview), broadcasts (draft, schedule, send now, unschedule, cancel), segment count, sequences (activate, enroll), reviews, suppression |
| `campaigns.css` (dropped 2026-12-09) | 4.7 KB | Campaigns styles |
| `chat.js` (dropped 2026-12-09) | 718 | Chat screens: conversation list with filters, transcript, reply, close and reopen, bot settings (rules, hours), AI settings (save key, test, remove key) |
| `chat.css` (dropped 2026-12-09) | 5.6 KB | Chat styles |
| `favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, `ttl-mark.svg` | | Brand assets |

Admin auth mechanism (described, no secrets): login POST with a password checked against a scrypt hash; success sets an HttpOnly session cookie; every admin call from the UI sends `X-CRM-Request: 1`; a 401 sends the user back to sign-in. Public CRM assets (JS, CSS, icons) load without login. Mirror of the server rules in section 5i.

---

## 7. Size estimate and porting order

Line counts are `wc -l` of the source files (booking-server/src unless noted). Port estimate assumes PHP at about 0.8 to 1.0 of Node line count for the same logic; treat as rough.

| Module | Source lines | Notes for port |
|---|---|---|
| server.mjs (routes, limits, CAPTCHA, CORS) | 688 | Becomes REST routes plus transient-based rate limits |
| bookings.mjs + slots.mjs + booking-cap.mjs + validate.mjs | 549 + 128 + 69 + 283 = 1029 | Core booking logic. Port first |
| templates.mjs + ics.mjs + timezones.mjs + mime.mjs | 361 + 109 + 150 + 110 = 730 | Emails (use wp_mail), ICS, timezone labels |
| contact.mjs + turnstile.mjs + client-ip.mjs | 124 + 48 + 19 = 191 | Contact form and CAPTCHA |
| config.mjs | 424 | Replace with WP options or constants |
| reminders.mjs | 171 | Cron (WP-Cron or Action Scheduler) |
| store-file.mjs + json-file.mjs | 314 + 139 = 453 | Use custom tables or CPT (decide in phase 2) |
| store-google.mjs + google.mjs + auth-monitor.mjs + calendars.mjs + scripts/google-auth.mjs | 233 + 248 + 59 + 30 + ~130 = ~700 | Only if Google stays the store (UNVERIFIED which mode is live) |
| zoho-auth.mjs + zoho-calendar.mjs + zoho-calendar-sync.mjs + notify-email.mjs (Zoho and Resend paths) | 105 + 461 + 336 + 240 = 1142 | Only if Zoho stays; notify-email covers three transports |
| notify-slack.mjs | 22 | Trivial |
| features/chat (all) | 197 + 929 + 285 + 316 + 72 + 251 + 56 + 11 = 2117 | Large. Lead gating, Gemini, AI settings encryption |
| features/forms (all) | 387 + 359 + 59 + 36 = 841 | Medium |
| features/campaigns (all) | 45 + 64 + 469 + 709 + 130 + 77 + 55 + 43 + 125 = 1717 | Large. Send engine and CAN-SPAM footer |
| features/index.mjs | 258 | Loader, not needed as-is in WP |
| crm/handler.mjs + auth.mjs + store.mjs | 516 + 166 + 587 = 1269 | Replace with WP admin (wp-admin pages) |
| crm-ui (JS and CSS) | app 1408 + forms 528 + campaigns 616 + chat 718 + CSS ~35 KB | Replace with WP admin screens, or keep UI as is |
| Next.js front-end functional components | not counted | Rewrite as WP blocks or vanilla JS |

Recommended porting order (most critical for a visitor first):
1. `/config`, `/slots`, `/book`, manage, cancel and reschedule (booking widget, manage page). Includes slot engine, validation, store, visitor and owner email, ICS, Slack, honeypot. Port the slot and validation tests first.
2. Contact form `/contact` with Turnstile and Slack or email delivery.
3. Attribution capture (`source`) on the booking POST, with the same caps.
4. Reminders (cron) and the decision on Apps Script (retire it, or keep one reminder path).
5. Global booking cap and per-IP rate limits (transients).
6. Hosted forms `/f/` (dropped 2026-12-09; was: definition and submit, owner email, auto-reply, CSV export).
7. Chat widget and its AI lead gating (dropped 2026-12-09; was the largest and riskiest item).
8. Campaigns (dropped 2026-12-09; was: send engine, unsubscribe, footer guard).
9. Admin: CRM and feature admin screens (WP admin replaces custom CRM login and session).
10. Storage migration: decide whether bookings and leads move to custom tables or stay in the existing store; migrate `leads.json`, `bookings.json` and `chat.json` only with owner approval.
11. Integrations (Google, Zoho) last, only if still in use after cutover.

---

## 8. Test files (booking-server/test) and behaviours to reuse as acceptance specs

Source: static count by the test-inventory reader (`test(` and `it(` occurrences). Runner from `booking-server/package.json`: `node --test "test/*.test.mjs"`. 46 test files plus `test/support/fake-google.mjs` (helper, not a test). Total about 914 static cases; loops expand the real count. Kind is inferred from titles only (UNVERIFIED until bodies are read).

| File | Cases | Pins |
|---|---|---|
| attribution.test.mjs | 22 | Booking `source` validated, capped, escaped, stored; owner-only |
| booking-cap.test.mjs | 18 | Hourly 10 and daily 30 caps; 429 with Retry-After; release on failure; no overshoot; one Slack alert per trip |
| bookings-hooks.test.mjs | 9 | Hook ids without manage token; throwing hooks never break booking; busy cache invalidated |
| bookings.test.mjs | 7 | Manage token 43 base64url chars, stored as SHA-256; mutex; invalid visitor zone falls back |
| calendars-auth.test.mjs | 7 | `primary` resolves to owner email; auth monitor alerts without leaking token |
| campaigns-engine.test.mjs | 27 | Segments, suppression, dedupe; no resend after ambiguous failure; 429 pause; hourly cap |
| campaigns-render.test.mjs | 18 | Merge values escaped; postal address required; footer; signed unsubscribe with no address |
| campaigns-routes.test.mjs | 13 | Campaign CRM routes need session and CSRF; unsubscribe answer stable; unknown merge fields refused |
| chat-ai-settings.test.mjs | 23 | Key encrypted at rest; GET shows last 4 chars only; test route 5 per minute; key never returned or logged |
| chat-ai.test.mjs | 76 | Key only in header; retries; reply cap; server-owned confirmation; support-only scope; no code replies |
| chat-core.test.mjs | 36 | Keyword rules; lead capture; token hashed; owner email debounce; 2000-char and 200-message caps; pruning; CAPTCHA gate |
| chat-routes.test.mjs | 24 | Token only in `X-Chat-Token` for poll; honeypot fake success; CORS allowlist; CRM chat routes need session and CSRF |
| chat-ui.test.mjs | 9 | Static checks on admin scripts: no innerHTML, eval or inline style; no remote CSS imports |
| config.test.mjs | 25 | Env defaults; paired-variable rules; strict booleans; WORKING_HOURS parsing; no secrets in describeConfig |
| contact.test.mjs | 11 | Consent required; email validated; honeypot fake 200; Slack payload escaped; 503 and 502 cases |
| crm-auth.test.mjs | 19 | Scrypt parameters and old N still verify; 12 h revocable sessions; 5 per IP and global login throttle |
| crm-features.test.mjs | 12 | Feature routes need session and CSRF; UI script whitelist blocks traversal; 404 and 405 |
| crm-handler.test.mjs | 36 | Static files and traversal 404; cookie flags; CSRF; 64 KB body cap; security headers; no stack traces |
| crm-store.test.mjs | 26 | Lead CRUD; duplicate email 409; clamps; timeline cap 500; CSV RFC 4180 with formula neutralising; file mode 0600 |
| crm-wiring.test.mjs | 9 | `/crm` delegated without booking CORS; contact becomes lead when other channels off; booking creates lead |
| features.test.mjs | 13 | Feature validation; duplicate route keys throw; jobs never overlap |
| file-mode.test.mjs | 21 | End-to-end file mode: double book 409; 10-min buffer; 2 per email; reschedule SEQUENCE 1; cancel keeps record; 410 too_late; reminders once |
| file-store.test.mjs | 10 | Create and find by token hash; overlap in busy; atomic writes; corrupt JSON refused |
| forms-model.test.mjs | 30 | Slug rules; one email field; redirect rules; all errors reported together; 5000 cap; CSV neutralising; escaped mail |
| forms-routes.test.mjs | 39 | Form CRUD and 409 slug; duplicate copies no submissions; public submit: honeypot, missing field 400, lead created, mail failure does not fail submit, CAPTCHA gate |
| google.test.mjs | 7 | Token cached and single-flight refresh; freeBusy parsing; pagination; insert with conference data |
| hardening.test.mjs | 21 | 0700 and 0600 modes; concurrent book gives one success; two cancels send one CANCEL; PUBLISH vs REQUEST ICS |
| ics.test.mjs | 16 | RFC 5545 escaping, folding, UTC, stable UID, CANCEL and PUBLISH variants |
| json-file.test.mjs | 14 | Serialised updates; deep copies; corrupt file refused; temp cleanup; permissions |
| meeting-links.test.mjs | 31 | Zoho Meeting link only from https Zoho meeting host; no duplicate event on timeout; reschedule keeps meeting; MEETING_LINK fallback |
| owner-notifications.test.mjs | 7 | Owner zone only in owner mail and Slack; cancellation says who and why |
| reminders.test.mjs | 13 | 24 h and 1 h reminders once; flags written only after success; visitor gives up after 5 failures; cancelled not reminded |
| sendmail-notify.test.mjs | 11 | MIME with no header injection; sendmail args; status-only errors; Add-to-Calendar link on confirmation only |
| server-features.test.mjs | 11 | Feature routes under the API: CORS, JSON-only, limits, CRM session and CSRF, key collisions throw |
| server.test.mjs | 21 | Core API without Google: health, slots, book, manage, cancel; 413; 400 invalid_json; 404 and 405; 10 writes per 10 min |
| service.test.mjs | 19 | Busy classification; 409 slot_taken; booking_limit 2 per email; reschedule excludes own event; 410; no NaN on tombstones |
| slack-limits.test.mjs | 6 | Escape then clip never splits an entity; need and reason fit Slack limits |
| slots.test.mjs | 16 | 16 candidates for 09:00-17:00 at 20-min meetings on 30-min grid; New York DST; min-notice boundary; half-open buffer |
| templates.test.mjs | 32 | HTML and Slack escaping; http(s) URLs only; one-line subjects; visitor mail never shows owner zone |
| timezones.test.mjs | 10 | Friendly US names and aliases; visitor fallback `America/New_York`; owner line only when offset differs |
| turnstile.test.mjs | 30 | CAPTCHA fails closed (503); 400 for missing or invalid; no secret or token in responses or logs; failed check does not use cap |
| validate.test.mjs | 19 | Required and overlong fields; honeypot; instant needs timezone; 31-day max; from and ref capped; 900-char source cap |
| zoho-calendar-config.test.mjs | 16 | Zoho flags off by default; strict booleans; sync needs credentials; Google mode ignores with warning |
| zoho-calendar-sync.test.mjs | 21 | Create stores uid and etag; stale etag retried once; 404 creates new event; hooks never throw |
| zoho-calendar.test.mjs | 29 | REST client: date format; description cap 1200; 401 retry; errors carry no bodies or tokens; busy cached 60 s |
| zoho-mail.test.mjs | 24 | Token cached 60 s before expiry; send payload shape; attachment then reference; one retry on rejected token |

Top acceptance specs for the WordPress port (use these tests' behaviour as the checklist):
1. Concurrent or double booking of one slot gives one success and one `slot_taken` 409 (`hardening`, `service`, `file-mode`).
2. Slot generation: 30-minute grid, minimum notice boundary, maximum days ahead, half-open buffer, New York DST (`slots`).
3. Booking caps 10 per hour and 30 per day, 429 with Retry-After, release on failure (`booking-cap`).
4. At most 2 upcoming bookings per visitor email, case-insensitive (`service`, `file-mode`).
5. Manage token: 43 base64url chars, only SHA-256 stored (`bookings`, `chat-core`).
6. Cancel or reschedule after start is 410; second cancel 409 (`service`).
7. ICS: CRLF, UTC, folding without splitting UTF-8, stable UID, SEQUENCE on move, CANCEL variant (`ics`).
8. Visitor mail never shows owner zone; owner mail shows customer time first (`templates`, `timezones`, `owner-notifications`).
9. Attribution is capped, escaped, owner-only (`attribution`, `validate`).
10. Admin session: CSRF, Origin check, 5-per-IP login throttle, revocable 12 h tokens (`crm-handler`, `crm-auth`).
11. Escaping and formula neutralising in CSV and mail (`crm-store`, `forms-model`, `templates`).
12. Campaign send safety: no resend after ambiguous failure, suppression at send time, signed unsubscribe (`campaigns-engine`, `campaigns-render`, `campaigns-routes`).
13. Reminders once, flags after success, visitor gives up after 5 failures (`reminders`).
14. CAPTCHA fails closed and does not use the booking cap (`turnstile`, `forms-routes`, `chat-core`).
15. Calendar sync idempotent: stale etag retry once, no duplicate event on timeout (`zoho-calendar-sync`, `meeting-links`, `bookings-hooks`).

---

## 9. Open questions and risks (for phase 2 decisions)

1. Live storage mode (Google or file) and which integrations are on: UNVERIFIED without reading `.env` (not permitted).
2. Reminder duplication: Node reminders and Apps Script send the same kind of email with different subjects. Pick one.
3. CRM password hash is scrypt in the Node format. PHP `password_hash` does not support it. Existing hashes need Node-side verification or a one-time re-hash on next login.
4. Revocations and throttle counters are in memory. They reset on restart and are not shared across processes. WordPress transients or database rows would change this behaviour.
5. Chat token is in localStorage on the front-end (other tokens are sessionStorage). Decide consistently in the WP rewrite.
6. Clean `/f/<slug>` URLs depend on the static host's 404 fallback. WordPress needs a rewrite rule instead.
7. Phone is requested by the chat prompt but not required by the code. Keep behaviour or align.
8. `crm-ui/index.html` links `assets/app.css`, served through the static whitelist (`src/crm/handler.mjs:32-43`). Any WP port must keep the same asset names if the UI is reused.
9. Contact form does not send attribution (`ContactForm.tsx` payload). Booking, forms and chat do.
10. Test files: 46 files pin the behaviour above. Their bodies were not read; Kind column is UNVERIFIED.
