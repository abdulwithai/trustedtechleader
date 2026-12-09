# trustedtechleader.com (WordPress)

Custom classic theme plus plugins on WordPress 7.x (PHP 8.3, MariaDB). The previous Next.js static site and its Node
booking-server live on branch `legacy/nextjs-static` (kept as the backup and as the source of the old site until cutover).

## Layout

- `wp-content/themes/ttl` : the theme (page content comes from the database, behaviours are plain deferred scripts).
- `wp-content/plugins/ttl-core` : custom post types (case_study, industry, service), routing, cleanup.
- `wp-content/plugins/ttl-booking` : booking, availability calendar, contact API, ICS feed, reminders, CRM leads and the lead import. It answers the same URLs as the old Node service under `/api/booking/`.
- `public/` : static files served as-is (assets, media, case-study screenshots, robots.txt, sitemap.xml, llms.txt, favicons).
- `tools/import/` : content importer (extract, import, verify) and the committed `content.json` / `shells.json`.
- `deploy/` : production deployment kit (scripts, nginx configs, checklist). Start with `docs/deployment-plan.md`.
- `docs/` : plans, contracts and module docs. `archive/` : removed features (chat, campaigns, hosted forms), not deployed.
- `docker-compose.yml`, `bin/`, `nginx/` : local development stack (`bash bin/up.sh`, then http://localhost:9200). Copy `.env.example` to `.env` first.
- `dev/` : helpers for running the OLD Node booking-server next to WordPress for comparison; they need the `booking-server/` folder from branch `legacy/nextjs-static`.

## Deploying

Merging to `production` triggers `.github/workflows/deploy-production.yml`. Do not merge the WordPress layout before the
steps in `deploy/cutover-checklist.md` (phase M) are done: the server-side deploy script must be replaced first.
