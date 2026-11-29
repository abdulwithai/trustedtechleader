# Tracking setup (Google Tag Manager + GA4)

How it works: the root layout renders `src/components/Tracking.tsx`. It sets Google Consent Mode v2 to "denied", shows a cookie banner, loads GTM (`GTM-MCJ562FF`), and pushes events to `dataLayer`. GA4 (`G-1CFSMGK5M4`) is configured inside GTM, so no GA code lives in the pages. The footer "Cookie settings" button (`CookieSettingsButton`) reopens the banner so visitors can change their choice. Consent is stored in `localStorage` key `ttl_consent`.

## Accounts
- GA4 property `trustedtechleader.com` (web stream `https://trustedtechleader.com`) in the existing Analytics account.
- GTM account "Trusted Tech Leader", web container `trustedtechleader.com`. `gtm-container.json` was imported with Merge; it already contains the real GA4 ID.
- Search Console: the domain's DNS TXT verification belongs to a different Google account. Add a property from the account that should own it and submit `https://trustedtechleader.com/sitemap.xml`.

## Events pushed by the site
| Event | Fires when |
|---|---|
| `generate_lead` | a `mailto:` link or a link starting with `SITE.bookHref` (Calendly, `src/lib/site.ts`) is clicked; `method` is `email` or `booking` |
| `cta_click` | a `.btn` link to the same site is clicked |
| `outbound_click` | a link to another domain (other than the booking link) is clicked |
| `consent_choice` | the visitor accepts or declines (not mapped to a GA4 tag) |

All carry `link_text`, `link_url` and `page_path`. In GA4 > Admin > Events, mark `generate_lead` as a key event.

`gtm-container.json` also holds `audit_start`, `audit_complete` and a `funnel` parameter from an earlier version of the site. Nothing pushes them now; delete them in GTM if unwanted.

## Deployment notes
- `public/_headers` carries a CSP that allows GTM and GA4. The live server is nginx and returns the same CSP, but how the header is produced lives in the server's `deploy.sh`, which is not in this repo. After deploying, confirm the live CSP includes `https://www.googletagmanager.com`, otherwise GTM is blocked.
- `frame-src 'none'` also blocks GTM Preview (Tag Assistant). Temporarily add `frame-src https://www.googletagmanager.com` to preview on the live site.
