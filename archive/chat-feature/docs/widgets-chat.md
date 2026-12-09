# Website chat widget (WordPress port)

Port of `src/components/chat/ChatWidget.tsx` to vanilla JS: `wordpress/wp-content/themes/ttl/assets/js/behaviors/chat.js`.
Loaded like the other behaviors (deferred, file-name order, after `api.js`). No build step, no libraries, no innerHTML.

## What it does

- Launcher button bottom-right on every page except paths that start with `/book` (`/book` or `/book/...`, same rule as the source).
  Hidden on the booking pages, so `/book/` and `/book/manage/` have no `.root`.
- Panel open and close (Escape closes; focus returns to the launcher; Tab stays inside the panel; focus goes to the textarea on open).
- Greeting: the server's greeting is the first bot message. The intro text is shown while the list is empty.
- Message list with visitor, bot and owner styling. Message text is set with `textContent` only.
- Send box (2000 characters, Enter sends, Shift+Enter is a newline). Draft kept on error.
- Email step: `POST /chat/identify` when the server says `askEmail` (and the email is not known).
- AI disclosure paragraph when a response has `ai: true`.
- Unread dot on the launcher (`localStorage ttl_chat_seen`).
- Conversation `{id, token}` in `localStorage ttl_chat`. A reload resumes the conversation and polls for it.
- Security check (Turnstile) on a new conversation only, when `GET /config` returns a `turnstileSiteKey`. Config is requested on the first open with no conversation.

## Wire protocol (same as the source)

| Call | Body or query | Token |
| --- | --- | --- |
| `POST /chat/start` | `text`, `hp`, `source` (only when it is at most 2048 JSON chars), `turnstileToken` (only when the check is on) | none in the body |
| `POST /chat/send` | `id`, `token`, `text` | in the body |
| `GET /chat/poll?id=&after=` | `id` and `after` (message id) in the query | header `X-Chat-Token` only |
| `POST /chat/identify` | `id`, `token`, `name` (optional), `email` | in the body |
| `GET /config` | none | none |

All calls go through `window.ttlApi` (`api.js`): `get`, `post`, `source`, `turnstile`. The 30 s request timeout is passed as `timeoutMs`.

Polling (as `ChatWidget.tsx` lines 16-21): open 4 s, open and hidden tab 20 s, closed 45 s, closed and hidden 120 s. Errors double
the delay up to 60 s. One request at a time. Poll on return to the foreground. A visibility change does not overlap a scheduled poll.

Errors: 403 and 404 on poll, send or identify forget the conversation (poll stops, `ttl_chat` removed). A 403 on send also shows the
"This chat has ended" message and restores the draft. 429 on send shows the server's message. 429 on poll backs off. Network
errors and timeouts show the same network message as the source.

## Markup and class names

The React component renders CSS module classes. Next hashes them per build. The chat rules are in the theme chunk
`assets/css/chunk-22yu1j0ifor2j.css`, where the prefix is `_52vinG_` (for example `._52vinG_launcher`, `._52vinG_msgVisitor`).
`chat.js` uses the same names and the same DOM as the component: `.root > (section.panel > header, div.log, form.composer, ...) + button.launcher`.
It is appended to `document.body` at runtime, so the theme templates are unchanged.

**If the chunk is rebuilt, the prefix changes and the widget loses its styles.** Check with:

    grep -o "_[A-Za-z0-9]\{5,6\}_launcher" wordpress/wp-content/themes/ttl/assets/css/*.css

Then update `var CSS` at the top of `chat.js`.

## Differences from the React component

1. **Polling restarts after a new conversation.** In the source, a poll that got 403 stopped for the page, and starting a new
   conversation did not restart it, so owner replies did not arrive until the panel was toggled. Here a successful start restarts
   polling.
2. **Retry-After on poll 429.** A poll 429 with `Retry-After` waits that many seconds (capped at 60 s). The source only doubled the delay.
3. **Config failure.** The source blocked sends while `/config` was unknown and retried. The port does the same. It uses a direct
   `GET /config` for the status, and `ttlApi.turnstile()` does its own cached `GET /config` when the key is set.
4. **Ids.** Panel and field ids are fixed (`ttl-chat-panel`, `ttl-chat-input`, `ttl-chat-name`, `ttl-chat-email`). React used `useId`.
   Only one panel exists at a time, so this does not matter.
5. **Escape and Tab when focus is on the page.** The Send button is disabled while a send is in flight, so browsers move focus to
   `<body>`. The source's keydown handler sits on the panel and then Escape stopped working. While the panel is open, `chat.js` also
   listens on `document`: Escape closes and Tab is held inside the panel. The panel's own handling is the same as the source.

## Not reproduced or not testable here

- AI paths (`ai: true`, the disclosure text, and the reply delay) are not exercised: the local server has the AI off.
  The disclosure code is only reached through the `ai` field, and its text is copied from the source.
- Real Turnstile: the local `/config` has `turnstileSiteKey: null`, so the security check is not rendered.
- Real GTM or GA4 events from the chat: none are sent by the widget.

## Test harness

Not in the repo. `C:\Users\abdul\AppData\Local\Temp\claude\s\577005484910\scratchpad\chat-test\run.cjs` (puppeteer-core 25.16.0
from the repo's `node_modules`, Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe`). Results are written next to it as
`results.json` and `results.txt`.

## Results (local, 2026-12-09)

Final state of `chat.js` (after the Escape fix). 75 checks, 75 PASS, 0 FAIL, in 6 runs (the server's rate limits forced batching,
see below). Scenario counts: presence 6, conversation 10, restore 8, ownerReply 4, wire 19, email 6, mobile390 6, badToken 8,
limits 2, pollLimit 3, unread 3.

What is covered: launcher on `/`, absent on `/book/` and `/book/manage/`; open, focus, intro, `/config` once; start (201), bot reply,
`ttl_chat` = `{id, token}`; reload resumes with an immediate poll, poll cadence 4.0 s while open; owner reply from the CRM shown in
about 2.6 s; HTML in a message shown as text and not executed; honeypot off-screen; Escape closes and returns focus to the launcher;
keyboard open, Tab trap, Enter sends; 2000 limit (2001 refused, draft kept, 2000 sent); 403 on poll forgets the conversation and
polling stops; 403 on send shows the ended message and keeps the draft; a send after reset starts a new conversation and gets owner
replies; email step (invalid email is local, valid email posts `/chat/identify` with the token in the body, thanks shown); 390px:
no overflow, panel 390x844; 429 on send shows the server message; 429 on poll backs off to the 60 s Retry-After; closed panel gets
the unread dot in about 44.5 s; token never in a URL; poll token only in `X-Chat-Token`.

Not asserted: the harness records console and page errors but has no check on them, so "console has no errors" is UNVERIFIED.

Failures found during testing (all fixed or explained):
- Escape did not close the panel after a send (focus on a disabled button). Fixed with the document-level handler above.
- Two full-suite runs failed because the booking server's per-IP limit on conversation starts (3 per 10 minutes) was used up. Starts
  return 429 until the window clears. The results above come from runs spaced to stay under that limit. This is not a widget bug, and
  the limit was not changed.
- One unread run failed (no dot in 55 s) right after the poll-limit burst. The same test passed in a later window, with the poll
  timeline 200 at 9 ms and 200 at 45 s. The failing run's root cause is not confirmed.
- Two harness expectations were wrong (the reload unread check, and the poll-429 timing). They were corrected and the rerun is recorded.

Test data: the runs created real conversations (and one lead from the email step) in the local booking store through the public
API, and the CRM replies went through the CRM API. Nothing was edited on disk under `booking-server/`.

Not tested: AI paths (`ai: true`, disclosure text), real Turnstile, real email delivery. The harness is in the scratchpad (see above).
