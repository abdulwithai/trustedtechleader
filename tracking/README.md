# Tracking setup (Google Tag Manager + GA4)

How it works: the root layout renders `src/components/Tracking.tsx`. It sets Google Consent Mode v2 defaults before loading GTM (`GTM-MCJ562FF`) and pushes events to `dataLayer`. EEA, UK and Switzerland visitors are opt-in: analytics and ad signals are denied until they click Accept. Everyone else gets analytics on by default, with ads always denied (the site runs no ads). Global Privacy Control is honored as an opt-out. The opt-in banner shows automatically only to visitors who appear to be in Europe (timezone) with no stored choice. The footer "Your privacy choices" button (`CookieSettingsButton`) reopens the banner for anyone. GA4 (`G-1CFSMGK5M4`) is configured inside GTM, so no GA code lives in the pages. Choices are stored in `localStorage` key `ttl_consent`.

## Accounts
- GA4 property `trustedtechleader.com` (web stream `https://trustedtechleader.com`) in the existing Analytics account.
- GTM account "Trusted Tech Leader", web container `trustedtechleader.com`. `gtm-container.json` was imported with Merge; it already contains the real GA4 ID.
- Search Console: the domain's DNS TXT verification belongs to a different Google account. Add a property from the account that should own it and submit `https://trustedtechleader.com/sitemap.xml`.

## Events pushed by the site
| Event | Fires when |
|---|---|
| `generate_lead` | a `mailto:` link or a link starting with `SITE.bookHref` (`src/lib/site.ts`, the on-site `/book/` page) is clicked; `method` is `email` or `booking` |
| `booking_complete` | a booking on `/book/` succeeds. Pushed as `{ event: 'booking_complete' }` with no extra parameters |
| `cta_click` | a `.btn` link to the same site is clicked |
| `outbound_click` | a link to another domain (other than the booking link) is clicked |
| `consent_choice` | the visitor accepts or declines (not mapped to a GA4 tag) |

All carry `link_text`, `link_url` and `page_path`. In GA4 > Admin > Events, mark `booking_complete` (confirmed booking) and `generate_lead` (click on a booking/email link) as key events once GA4 lists them (up to 24-48 h after the first hit).


## Deployment notes
- `public/_headers` carries a CSP that allows GTM and GA4. The live server is nginx and returns the same CSP, but how the header is produced lives in the server's `deploy.sh`, which is not in this repo. After deploying, confirm the live CSP includes `https://www.googletagmanager.com`, otherwise GTM is blocked.
- `frame-src 'none'` also blocks GTM Preview (Tag Assistant). Temporarily add `frame-src https://www.googletagmanager.com` to preview on the live site.

## AI / LLM tracking
Three layers track whether AI assistants send visitors and crawl the site. The monthly manual check of what the assistants say about the business is in `tracking/llm-visibility.md`.

1. **GA4 "AI assistants" channel group** (GA4 > Admin > Channel groups > "Channels incl. AI assistants"; the AI channel is ordered first, and it is a "partially matches regex" rule on Source). Sessions whose source matches `chatgpt\.com|chat\.openai\.com|openai|perplexity|claude\.ai|anthropic|gemini\.google|bard\.google|copilot\.microsoft|copilot\.cloud\.microsoft|you\.com|phind|mistral|deepseek|meta\.ai|grok|poe\.com` are grouped there. Visits from these assistants show up in GA4 reports under that group.
2. **Server crawler report** `scripts/ai-crawler-report.py` (Python 3 stdlib only). It reads the nginx access log `/var/log/nginx/trustedtechleader.access.log*` (plain and `.gz`), and for one day records AI crawler hits by category (`ai_training`, `ai_search`, `ai_user_fetch`, `search_engine`) and human visits to HTML pages referred by AI assistants. Results go to:
   - `/var/log/trustedtechleader-ai/ai-crawlers.csv` (`date,category,bot,hits,pages_hit,top_paths`)
   - `/var/log/trustedtechleader-ai/ai-referrals.csv` (`date,source,visits,top_landing_pages`)

   Re-running a date replaces its rows, so it is safe to repeat. Cron on the server (create `/var/log/trustedtechleader-ai` first; the script reads rotated and gzipped logs, so logrotate timing does not matter). Counts are indicative: user agents and referers are not IP-verified, and the server referral count (Referer host or `utm_source`, GET 200 HTML pages) is a lower bound:
   ```
   15 2 * * * /usr/bin/python3 /opt/trustedtechleader/ai-crawler-report.py >> /var/log/trustedtechleader-ai/cron.log 2>&1
   ```
   Manual runs: `python3 ai-crawler-report.py --date 2026-11-28`, or `--days 7` for a stdout summary of the last 7 full days (no CSV written).
3. **IndexNow** `scripts/indexnow-submit.mjs`. It sends every URL in `public/sitemap.xml` to the IndexNow endpoint (Bing, Copilot and other engines) using the key file `public/a3c0fc53926cfb6e6b324a660dacefaa.txt`. Run it after each deploy:
   ```
   npm run indexnow            # submit URLs from public/sitemap.xml
   npm run indexnow -- --dry-run   # show payload size and first 3 URLs, send nothing
   ```
   Use `-- --from-out` to read `out/sitemap.xml` after a build. Keep the key file in place on the live site, because IndexNow checks it.
