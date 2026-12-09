# Widgets: contact, hosted forms, unsubscribe (vanilla JS)

Files (theme `ttl`, `assets/js/behaviors/`, loaded deferred by `functions.php` on every page, each a no-op when its markup is absent):

| File | Ports | Markup it binds |
| --- | --- | --- |
| `contact.js` | `contact/ContactForm.tsx` | `form.contact-form` (static export), adds errors, alert, success panel, Turnstile container |
| `forms.js` | `forms/HostedForm.tsx`, `forms/CrmForm.tsx` (`FormFallback.tsx` is replaced by the nginx `/f/<slug>` rewrite) | `main p[role=status]` starting "Loading the form", replaced by the rendered form |
| `unsubscribe.js` | `unsubscribe/UnsubscribeClient.tsx` | `main [role=status][aria-live=polite] p` |

Uses `window.ttlApi` from `api.js` (`post`, `get`, `config`, `turnstile`, `source`). No innerHTML, no inline handlers, no libraries; DOM is built with createElement and textContent.

## Contracts (from the server, `booking-server/src`)

- `POST /api/booking/contact` `{name,email,phone,company,message,consent:true,hp,turnstileToken?}`. No `source`. Errors come as `{error, message}`; the message is shown.
- `GET /api/booking/forms/definition?slug=` (404 = missing or inactive). `POST /api/booking/forms/submit` `{slug, values, hp, source, turnstileToken?}`; success `{ok, message, redirectUrl}`.
- `POST /api/booking/campaigns/unsubscribe` `{t}`; 200 done, 400 invalid.
- The contact limiter (3 per 10 min, sliding) is shared with unsubscribe. Forms submit: 10 per 10 min. Reads (`/config`, definition): 30 per min.

## Class names

CrmForm uses CSS modules, so its classes in the build are `PfSLQa_<name>` (`PfSLQa` is the hash for `CrmForm.module.css`, found in `out/_next/static/chunks/03uz3501mvwbw.css`). `forms.js` has it as `CSS_HASH`. If the CSS file moves or is renamed, the hash changes and that constant must be updated.

## Differences from React

1. Success text on hosted forms is the definition's `successMessage` (as in CrmForm), also for the honeypot's fake success.
2. Redirects: same-site path or https only, as in the source, plus whitespace refused. A tab in `"/\t/evil.com"` makes browsers read `//evil.com`, so the source would follow it. This is stricter than the source.
3. The site email is read from the first `mailto:` link in the page footer rather than from `SITE.email`.
4. `GET /forms/definition` goes through `ttlApi`, so it has no `cache: 'no-store'`.
5. Contact does not push `generate_lead` on submit (the source does not either; the mailto click in `consent.js` does).
6. The Turnstile loading and error copy matches the source. Its state comes from `ttlApi.turnstile().ready`.

## Verification (headless Chrome against http://localhost:9200)

Harness: `C:\Users\abdul\AppData\Local\Temp\claude\s\577005484910\scratchpad\forms-test\run.cjs` (not in the repo). Output: `phaseA2.out`, `phaseA3.out`, `phaseB2.out` in the same folder.

- Phase A2 (includes real contact requests): 75 PASS, 1 FAIL. The FAIL was a harness keyboard-loop bug, fixed and re-run in A3.
- Phase A3 (`SKIP_REAL_CONTACT=1`, after the fix): 62 of 62 PASS.
- Phase B (real unsubscribe request): 2 PASS, 1 FAIL. The server answered 429 from the shared contact limiter, so the client showed the generic error copy. This is not the expected 400 invalid_token. The check is not verified.

Earlier runs before the limiter was clear were discarded: the first valid contact request was already 429, so those results do not count.

Verified outcomes:
- Contact: validation messages and focus on the first invalid field, no request on invalid input, valid submit gives the success panel and focus, body has the documented fields and no `source`, Slack capture has the message, honeypot gives success and nothing reaches Slack, the 4th request in the window shows the server's rate-limit message, mocked 503/502/400 and network failures show the server or generic message, captcha-on path blocks submit without a token, 390px no overflow, keyboard works, no script errors.
- Hosted form (`ttl-test-all-types`, all 8 field types): renders with labels, required marks, select options, honeypot; empty and invalid input messages; valid submit with the correct body; the CRM list stores the submission; honeypot is not stored; same-site redirect followed; `//evil.com`, `/\evil.com`, tab-prefixed path and `javascript:` refused, `https://` followed (mocked responses); server 400 and network failure mocked; inactive and unknown slug show "not available" with no extra request; `/f/` and `/f/?id=bad` show the incomplete message; legacy `/f/?id=` works; 390px no overflow; keyboard works.
- Unsubscribe: malformed, missing and bad-character tokens give the invalid copy with zero requests; mocked 200, 500 and network failure give the done and error copies; 390px no overflow.

## Not verified

- Real 502 `contact_failed` and 503 `contact_unavailable`: only mocked.
- Real Turnstile: the Cloudflare script did not load in this environment, so the "could not load" path ran, not a verified token.
- Unsubscribe with a real bad signature (blocked by the shared limiter, see Phase B) and the done path with a valid signed token (not tested, no campaign secret used).
- Forms rate limit (10 per 10 min) not exercised.
- Uppercase `/f/<SLUG>` paths: nginx only matches lowercase; not tested.

## Notes for other owners

- `wordpress/docs/behaviors.md` still lists `contact/*`, `forms/*` and `unsubscribe/*` as "Not ported (phase 2)". It should point here.
- The brief's CRM address `http://localhost:9200/crm/` returns 404 through nginx (`/crm/` is not proxied). The CRM API works directly at `http://127.0.0.1:9300/crm/api/...`.
