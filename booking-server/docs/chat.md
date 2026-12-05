# Website chat

A chat widget on the site, an automatic bot for the first answers, live replies from the owner in the CRM
Inbox, and one CRM lead per visitor email. It needs the CRM to be on (`CRM_PASSWORD_HASH` and `CRM_SESSION_SECRET`),
because it is a CRM feature (`src/features/chat`). It adds no environment variables and no dependencies.

## How it fits together

| Piece | File |
| --- | --- |
| Feature wiring (routes, CRM routes, prune job, UI script) | `src/features/chat/index.mjs` |
| Chat logic (start, send, poll, identify, bot, CRM operations) | `src/features/chat/core.mjs` |
| Pure rules (limits, settings checks, token hashing, keyword matching, business hours, pruning) | `src/features/chat/model.mjs` |
| Data file (`DATA_DIR/chat.json`, atomic, owner-only) | `src/features/chat/store.mjs` |
| Owner email rendering (escaped, mailto link) | `src/features/chat/notify.mjs` |
| CRM Inbox and Bot settings (served as `assets/chat.js`, styled by `assets/chat.css`) | `crm-ui/chat.js`, `crm-ui/chat.css` |
| Visitor widget (Next.js client component, rendered once from the root layout) | `src/components/chat/ChatWidget.tsx`, `ChatWidget.module.css` |

## Public routes (under `/api/booking`, CORS as for the other booking routes)

| Route | Limiter | Body or query | Result |
| --- | --- | --- | --- |
| `POST /chat/start` | `contact` | `{ text, name?, email?, source?, hp? }` | `201` with `id`, `token` (shown once), `messages`, `status`, `emailKnown`, `askEmail` |
| `POST /chat/send` | `chat` | `{ id, token, text }` | `200` with the messages this call added (visitor and bot), `status`, `emailKnown`, `askEmail` |
| `GET /chat/poll` | `chatPoll` | `?id=&after=<messageId>` and header `X-Chat-Token: <token>` | `200` with messages after `after`, `status`, `emailKnown`, `askEmail` |
| `POST /chat/identify` | `chat` | `{ id, token, email, name? }` | `200`. Creates or updates the lead (see below) |

- The poll token goes in the `X-Chat-Token` request header, never in the URL. A `token` query parameter is ignored
  (it gets `403`). The server allows this header in CORS preflight for the allowed origins.
- A missing, wrong or unknown token, or an unknown id, is `403 forbidden`. The cases look the same on purpose.
- `hp` is a honeypot. A filled `hp` on start gets a normal-looking `201`, and nothing is stored.
- Errors use the public shape `{ "error": "<code>", "message": "..." }`.
- `source` is the attribution object from `src/lib/attribution.ts`. It is sent only when the visitor has not opted out of analytics.

## CRM routes (under `/crm/api`, signed in, CSRF header on writes)

| Route | Purpose |
| --- | --- |
| `GET /chat/conversations?status=open\|closed\|all&q=` | Inbox list, newest activity first. Each row has `unread`, `preview`, `leadId` |
| `GET /chat/conversations/:id` | Full transcript. Opening it marks the visitor messages read |
| `PATCH /chat/conversations/:id` | `{ status: 'open' \| 'closed' }` |
| `POST /chat/conversations/:id/reply` | `{ text }`. Needs an open conversation (409 when closed) |
| `GET /chat/settings`, `PUT /chat/settings` | Bot settings (validated; a bad value is a 400 and nothing is saved) |

## Data (`DATA_DIR/chat.json`)

- Conversations hold `id`, `visitorTokenHash` (SHA-256 of the token), `name`, `email`, `status`, up to 200
  `messages` (`id`, `at`, `from` = visitor | bot | owner, `text` up to 2000 characters), `leadId`, `source`,
  and activity timestamps. The raw token is never written to disk.
- Settings: `enabled`, `greeting`, `offlineMessage`, `askEmailAfter` (0 = never), `rules` (keywords, answer,
  active; at most 50 rules of 10 keywords), `businessHours` (days, start, end, or null).
- Open conversations idle for 30 days are closed automatically; closed conversations are pruned 180 days after their last activity (the prune job runs every 6 hours).
- At most 2000 conversations can be open at once. A new chat past that cap gets `503 chat_busy` ("use the contact form") and no owner email.

## The bot

On each visitor message, in this order:

1. If an active rule has a keyword in the text (whole word, any case), its answer is sent. The first matching rule wins.
2. Otherwise, if the owner has not replied in this conversation, the offline message is sent once per
   conversation, unless the owner is inside business hours. With no business hours set, the offline message applies.
3. If no email is known and the visitor has written `askEmailAfter` messages, the bot asks for an email once,
   and the widget shows an email form.

Turn the bot off with `enabled: false`. Then nothing is sent automatically (the email form still appears when `askEmailAfter` is reached).

## Leads

- A start with an email, or `identify`, records a `chat.started` event for the email with the transcript so far.
  The lead is created if it does not exist, or the event is added to the existing lead.
- Later visitor messages and owner replies are added to the lead timeline as `chat.message`
  ("Visitor: ..." and "Reply from us: ..."). They never create a lead on their own.
- A conversation without an email stays in the Inbox but has no lead.

## Owner email

- A new conversation emails the owner (`OWNER_EMAIL`, plus `NOTIFY_EMAILS` when set).
- A visitor who writes after 10 minutes of silence triggers one more email. Never more than one email per
  conversation per 10 minutes. Owner emails escape everything the visitor sent, and the visitor's address is a `mailto:` link.

## Limits and abuse controls

- Visitor text: 2000 characters maximum. Too long is refused, not cut. Control characters are removed.
- Per conversation: 20 visitor messages per minute (429 with `retry-after`).
- Per IP, in `src/server.mjs`: start uses `contact` (3 per 10 minutes, shared with the contact form). Send and
  identify use `chat` (60 per 10 minutes). Poll uses `chatPoll` (40 per minute, enough for one open widget polling
  every 4 seconds). Each limiter has its own bucket, so chat never uses up the booking or contact allowance.
  A limit is overridable through the `limits` option in tests.
- Honeypot on start. Email addresses use the same rule as the server's other forms.

## Known trade-offs

- The poll token is sent in the `X-Chat-Token` header, so URLs in proxy and access logs carry no token. The browser
  still keeps the token in localStorage (`ttl_chat`), and the token only reads one visitor's conversation.
- Chat has its own limiters (`chat`, `chatPoll`), so a visitor sending messages is not limited by the booking writes.
  A visitor who sends more than 60 requests in 10 minutes gets a 429 with `retry-after`.
- `chat.json` is read and written as a whole (see `json-file.mjs`). That is fine for a small business's inbox, not for
  thousands of concurrent chats.

## Widget

- A round button bottom-right opens the panel. It lifts above the cookie banner (`.consent-banner`) and above the
  mobile "book" button.
- The conversation id and token are kept in `localStorage` under `ttl_chat`, so a reload resumes the chat.
- Polling every 4 seconds while open, every 20 seconds while the tab is hidden, and backs off after errors.
- Accessible: a labelled dialog, a focus trap, Esc closes, messages are in a polite live region. Hidden when printing.
- Keys: Enter sends, Shift+Enter adds a line.

## Tests

`test/chat-core.test.mjs` (bot, leads, replies, tokens, notifications, limits, pruning, settings),
`test/chat-routes.test.mjs` (HTTP: public routes, CRM auth and CSRF, the inbox flow), and
`test/chat-ui.test.mjs` (static checks on the CRM script: no innerHTML, no inline styles).
