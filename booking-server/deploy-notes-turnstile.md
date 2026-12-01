# Deploy notes: Cloudflare Turnstile on the booking form

Owner or PM steps. Nothing here has been applied to the server. Each step is safe to do on its own.

## 1. Cloudflare widget

Cloudflare dashboard, Turnstile, Add widget. Hostname `trustedtechleader.com`, mode Managed. Copy the site key and the secret key.

## 2. Content-Security-Policy (nginx and the static site)

The repo's `public/_headers` already has the new policy. Only the server's nginx copy needs the change.

Full new CSP value (same as `public/_headers`):

```
default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:; media-src 'self' https:; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://challenges.cloudflare.com; connect-src 'self' https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' mailto:
```

Changes against the previous policy (only these three directives differ):

- `script-src` adds `https://challenges.cloudflare.com`
- `connect-src` adds `https://challenges.cloudflare.com`
- `frame-src 'none'` becomes `frame-src https://challenges.cloudflare.com`

On the server, edit `/etc/nginx/snippets/trustedtechleader-headers.conf`, line 7 (the `Content-Security-Policy` line):

1. Check the current line first: `sed -n 7p /etc/nginx/snippets/trustedtechleader-headers.conf`. Keep whatever directive form and flags it uses (for example `add_header ... always;`). Only the policy string changes.
2. Replace the policy string on line 7 with the full new value above.
3. Test and reload: `sudo nginx -t && sudo systemctl reload nginx`.
4. Check the header: `curl -sI https://trustedtechleader.com/book/ | grep -i content-security-policy` and confirm `challenges.cloudflare.com` appears in `script-src`, `connect-src` and `frame-src`.

Apply this before step 3, so the widget is not blocked when the frontend ships.

## 3. Booking server environment

In the server's `booking-server/.env` (the owner edits this, not the repo), add both lines. Set both or neither: setting only one stops the service at startup.

```
TURNSTILE_SITE_KEY=<site key from step 1>
TURNSTILE_SECRET_KEY=<secret key from step 1>
```

Then restart the booking service so it loads them. Confirm: `curl -s https://trustedtechleader.com/api/booking/config` should show `"turnstileSiteKey":"<site key>"` and no secret.

## 4. Order and rollback

1. Apply the nginx CSP (step 2).
2. Add the env vars and restart the booking server (step 3). Until the frontend ships, the page ignores the key, so this is safe.
3. Deploy the frontend (`npm run build`, then the usual deploy).

Rollback: remove the two env vars and restart the booking server. The form returns to the previous behavior at once. The nginx CSP can stay, since a looser policy does not break anything.

## 5. What to check after deploy

- Booking a test slot shows the Turnstile widget above "Book this time". The button stays disabled until the check passes.
- A booking made after the check passes returns 201.
- Blocking `challenges.cloudflare.com` in the browser shows the "security check could not load" message with the email link.
