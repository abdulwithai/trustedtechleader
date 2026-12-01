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

1. Back up first: `sudo cp -a /etc/nginx/snippets/trustedtechleader-headers.conf{,.bak-$(date +%F)}`.
2. Check the current line: `sed -n 7p /etc/nginx/snippets/trustedtechleader-headers.conf`. Keep whatever directive form and flags it uses (for example `add_header ... always;`). Only the policy string changes. Also confirm no other nginx `server` or `location` block sets or overrides `Content-Security-Policy`: `grep -rn Content-Security-Policy /etc/nginx/`.
3. Replace the policy string on line 7 with the full new value above.
4. Test and reload: `sudo nginx -t && sudo systemctl reload nginx`. `nginx -t` only checks syntax, so the next check matters.
5. Check the header: `curl -sI https://trustedtechleader.com/book/ | grep -i content-security-policy` and confirm `challenges.cloudflare.com` appears in `script-src`, `connect-src` and `frame-src`.

Apply this before the frontend ships (step 4), so the widget is not blocked.

## 3. Booking server environment

In the server's env file (production: `/etc/ttl-booking/booking.env`, root-only; back it up first; never put it in the repo), add both lines. Set both or neither: setting only one stops the service at startup.

```
TURNSTILE_SITE_KEY=<site key from step 1>
TURNSTILE_SECRET_KEY=<secret key from step 1>
```

Then restart the booking service so it loads them. Confirm: `curl -s https://trustedtechleader.com/api/booking/config` should show `"turnstileSiteKey":"<site key>"` and no secret.

## 4. Order and rollback

The order matters. The server enforces the check as soon as both env vars are set, and the old frontend sends no token, so setting the keys first would reject every booking.

1. Apply the nginx CSP (step 2). Safe on its own.
2. Deploy the frontend (merge to `production`, the usual deploy). With the CAPTCHA still off on the server, `turnstileSiteKey` is null and the page looks the same as before.
3. Add the env vars and restart the booking server (step 3). The widget appears from now on.

A visitor whose browser cached the old page may see "complete the security check" with no widget until they reload. This is brief and unavoidable.

Rollback: remove the two env vars and restart the booking server. The form returns to the previous behavior at once. The nginx CSP can stay, since a looser policy does not break anything. To undo the CSP change, restore the `.bak` copy and run `sudo nginx -t && sudo systemctl reload nginx`.

## 5. What to check after deploy

- Booking a test slot shows the Turnstile widget above "Book this time". The button stays disabled until the check passes.
- A booking made after the check passes returns 201.
- Blocking `challenges.cloudflare.com` in the browser shows the "security check could not load" message with the email link.
