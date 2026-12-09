# Production runbook: WordPress cutover (phase 1)

> **SUPERSEDED for deployment (2026-12-10).** The authoritative plan is `docs/deployment-plan.md` with the scripts and the
> checklist in `deploy/` (`deploy/cutover-checklist.md`). That plan uses a dedicated `ttlwp` PHP-FPM user, release directories
> and a root-owned export of the deploy scripts; the www-data permission model, importer paths (`/opt/trustedtechleader/import`)
> and deploy steps below are older and differ from it. Section 13 (how the owner imports a lead list) is still current.

Status: plan only. Nothing in this document has been run against the server. Every server-specific value is marked
**verify on server**. Do not fill a value in from this file; read it from the server, or choose it and record it.
Placeholders are written as `<LIKE_THIS>`.

Target: Ubuntu 24.04, nginx, PHP 8.3-fpm (already installed), MariaDB (to be installed), WordPress with the `ttl` theme
and the `ttl-core` plugin from this repo (`wordpress/`). Production today: the static Next.js export in
`/var/www/trustedtechleader.com`, the booking service `ttl-booking` on `127.0.0.1:9300`, and an nginx vhost that is not in
this repo (**verify on server**: path, name, and the snippets it includes).

## 0. Before you start: collect the facts on the server (read only)

Record each value. None of them is in this repo.

| Item | How to read it on the server | Value |
| --- | --- | --- |
| OS release | `lsb_release -a` | verify on server (expect 24.04) |
| nginx version and vhost file | `nginx -v`; `nginx -T \| less` (lists every included file) | verify on server |
| PHP-FPM socket | `grep -E '^(listen|user|group) ' /etc/php/8.3/fpm/pool.d/www.conf` | verify on server (Ubuntu default: `/run/php/php8.3-fpm.sock`) |
| Security headers snippet | the `include` line in the vhost | verify on server (name and content) |
| `/notepad/` snippet (the other app) | the `include` line in the vhost; read the snippet and note each `location` and its modifier | verify on server. It must capture `/notepad/` only |
| `/f/<slug>` rewrite (hosted-form client, dropped 2026-12-09) | the live vhost: `location ~ ^/f/[a-z0-9-]+/?$ { ... rewrite ^ /f/index.html break; }` and `location /assets/ { try_files $uri =404; }` | verify on server. Remove the `/f/` rewrite with the vhost switch (section 6); keep `/assets/` only if something else uses it |
| `/api/booking` proxy | the `location` blocks in the vhost: `location /api/booking/` and `location = /api/booking/book` (both proxy to `127.0.0.1:9300`) | verify on server |

> Spelling warning: the other app is `/notepad/` (one p), and the proxy snippet uses that spelling. The site's own pages are
> `/notipad/privacy/` and `/notipad/support/` (WordPress pages, two p's). The two spellings differ on purpose. Do not
> "correct" one into the other.
| TLS certificate paths | the `ssl_certificate` lines | verify on server |
| `www` redirect policy | the existing server blocks | verify on server |
| Deploy user | `/opt/trustedtechleader/deploy.sh` owner, the `trustedtechleader` user in the workflow | verify on server |
| Booking service unit | `systemctl cat ttl-booking` | verify on server |
| Free disk and RAM | `df -h /var`, `free -h` | verify on server (WordPress plus MariaDB need room for DB dumps) |

## 1. Packages

```bash
sudo apt update
sudo apt install -y mariadb-server php8.3-mysql php8.3-curl php8.3-xml php8.3-mbstring php8.3-zip php8.3-intl php8.3-gd
# Extensions WordPress uses. Check the list against the WordPress "Requirements" page for the version you install.
mariadb --version           # verify on server (Ubuntu 24.04 ships MariaDB 10.11; the local stack uses mariadb:11)
php -m | grep -E 'mysqli|curl|dom|mbstring|xml|zip|intl|gd'
```

Harden MariaDB once: `sudo mariadb-secure-installation` (answer: set a root password through the socket or leave
unix_socket auth; do not put the root password in any file in this repo).

## 2. Secrets: one root-only directory

```bash
sudo install -d -o root -g root -m 0700 /etc/ttl-wordpress
```

Generate the database password here. Do not write it into the repo, the shell history or a chat.

```bash
DB_PASS="$(openssl rand -base64 36 | tr -d '\n/+=' )"    # generated, never printed
sudo sh -c 'umask 077; cat > /etc/ttl-wordpress/db.env' <<EOF
DB_NAME=<DB_NAME>
DB_USER=<DB_USER>
DB_PASSWORD=$DB_PASS
DB_HOST=localhost
EOF
sudo chmod 0600 /etc/ttl-wordpress/db.env
unset DB_PASS
```

Choose `<DB_NAME>` and `<DB_USER>` (verify on server that they do not already exist). Create the database and user, limited to
that database, from the MariaDB shell:

```sql
CREATE DATABASE <DB_NAME> CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_520_ci;
CREATE USER '<DB_USER>'@'localhost' IDENTIFIED BY '<the DB_PASSWORD value from db.env>';
GRANT ALL PRIVILEGES ON <DB_NAME>.* TO '<DB_USER>'@'localhost';
FLUSH PRIVILEGES;
```

Salts: generate eight keys (AUTH_KEY, SECURE_AUTH_KEY, LOGGED_IN_KEY, NONCE_KEY, AUTH_SALT, SECURE_AUTH_SALT,
LOGGED_IN_SALT, NONCE_SALT), each `openssl rand -base64 64 | tr -d '\n'`, and append them to `/etc/ttl-wordpress/db.env`
(the file is root-only, so the salts stay out of the web root). Each key must be unique. Never reuse the local
`wordpress/.env` values.

## 3. Layout and ownership

```
/opt/trustedtechleader/repo            git checkout of the production branch (owner: deploy user)
/var/www/ttl-wp/public                 nginx document root for the WordPress site (owner: deploy user, group www-data)
/var/www/ttl-wp/public/wp-content/uploads   the only writable tree for www-data
/var/www/ttl-wp/wp-config.php          outside the web root (WordPress reads it from the parent of ABSPATH)
/var/www/trustedtechleader.com         the old static folder, kept untouched for rollback
```
`<WP_ROOT>` = `/var/www/ttl-wp` is a suggestion. **Verify on server** that the path is free.

Ownership and modes:
- Code (`public/`, theme, plugin): `deploy:www-data`, directories 0750, files 0640. www-data reads, cannot write.
- `wp-content/uploads`: `www-data:www-data`, 0750 directories. This is the only path www-data writes.
- `wp-config.php`: `root:www-data`, 0640. The web server reads it, nothing writes it except root.
- `/etc/ttl-wordpress`: `root:root`, 0700 (section 2).

Copy WordPress core (the version you tested locally, verify the version with `wp core version` in the Docker stack) into
`public/`, with `wp-config.php` placed one level above it.

## 4. wp-config.php

Generate it once as root from `wp-config-sample.php`, or write it by hand. Include the `db.env` values with the eight salts.
Do not commit it. Keep the file at `root:www-data 0640`.

```php
<?php
define( 'DB_NAME', '<DB_NAME>' );          // from /etc/ttl-wordpress/db.env
define( 'DB_USER', '<DB_USER>' );
define( 'DB_PASSWORD', '<from db.env>' );
define( 'DB_HOST', 'localhost' );
define( 'DB_CHARSET', 'utf8mb4' );
$table_prefix = 'wp_';                     // local stack uses wp_; verify the value on server

define( 'AUTH_KEY', '<unique>' );          // eight keys, see section 2
// ...SECURE_AUTH_KEY, LOGGED_IN_KEY, NONCE_KEY, AUTH_SALT, SECURE_AUTH_SALT, LOGGED_IN_SALT, NONCE_SALT

define( 'WP_HOME', 'https://<PRODUCTION_HOST>' );      // verify on server (trustedtechleader.com)
define( 'WP_SITEURL', 'https://<PRODUCTION_HOST>' );
define( 'WP_ENVIRONMENT_TYPE', 'production' );
define( 'WP_DEBUG', false );
define( 'WP_DEBUG_LOG', false );
define( 'WP_DEBUG_DISPLAY', false );
define( 'DISALLOW_FILE_EDIT', true );      // no theme or plugin editor in wp-admin
define( 'DISALLOW_FILE_MODS', true );      // recommended: code arrives from git only (decide and record)
define( 'FORCE_SSL_ADMIN', true );
define( 'DISABLE_WP_CRON', true );         // run wp-cron from a system timer, see section 9 (verify on server)
define( 'WP_AUTO_UPDATE_CORE', false );
/* end of the settings above: the standard wp-config-sample.php tail (the salts and the "stop editing" line) follows */
```

WordPress looks for `wp-config.php` in ABSPATH and then in the directory above ABSPATH, so with the layout in section 3 no
path is needed. The local stack sets `WP_HOME` and `WP_SITEURL` from `wordpress/.env` (`WP_SITE_URL`); production uses the
production host (verify on server).

Do not add `TTL_CANONICAL_ORIGIN` unless the canonical host must differ from the production origin. The default is
`https://trustedtechleader.com` (`ttl-core/includes/site.php`).

## 5. Install the code

From the checkout (run as the deploy user):

```bash
REPO=/opt/trustedtechleader/repo
WP=/var/www/ttl-wp/public
rsync -a --delete "$REPO/wordpress/wp-content/themes/ttl/"            "$WP/wp-content/themes/ttl/"  --exclude tools/
rsync -a --delete "$REPO/wordpress/wp-content/plugins/ttl-core/"      "$WP/wp-content/plugins/ttl-core/"
```

Static files from `public/` go into the web root, at the same URL paths (list from `wordpress/docker-compose.yml`):
`assets/`, `case-studies/`, `media/`, `video-assets/`, `favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, `robots.txt`,
`sitemap.xml`, `llms.txt`, `BingSiteAuth.xml`, and the IndexNow key file `a3c0fc53926cfb6e6b324a660dacefaa.txt`.
`public/notipad/` (the `privacy` and `support` pages) is copied with the rest. Those two URLs are WordPress pages in phase 1,
so the copied files are deployed but harmless. The other app at `/notepad/` (one p) is not in `public/`; the proxy snippet
(section 6) serves it. Confirm the snippet's locations (section 0) before cutover.

`sitemap.xml`, `robots.txt` and `llms.txt` stay static in phase 1 (contract). ttl-core turns off the core sitemap.

**Hosted forms were dropped on 2026-12-09, so there is no `/f/<slug>` client to ship.** The hosted-form build output
(`out/f/index.html`) and its `/_next/static/` chunks are not copied to the server. Before the vhost switch, confirm that no
other page uses `/_next/static/`, then remove the `/f/` rewrite (section 6). `/f/<slug>` then returns 404 after cutover
(verify on server with the test in section 12). The archived code is under `wordpress/archive/campaigns-forms-features`.

## 6. nginx vhost

Start from `wordpress/nginx/ttl.conf` and make these changes. The docker-only parts are removed.

- `server_name trustedtechleader.com www.trustedtechleader.com;` plus the existing `www` redirect policy (verify on server).
- `root /var/www/ttl-wp/public;` (not `/var/www/html`).
- TLS: `listen 443 ssl http2;`, the certificate paths from section 0, and a port 80 server that redirects to https.
- Security headers: `include <existing headers snippet>;` (verify on server; the name is not in this repo). The Next build
  used `public/_headers` for the same policy, which nginx does not read, so the live policy is the snippet. Keep it in
  sync with any change to `public/_headers`. Re-check the CSP against the WordPress output. Inline scripts from the
  imported HTML and the JSON-LD blocks need the same allowances as before (verify with the browser console on staging).
- `/notepad/` (the other app; not the site's `/notipad/` pages): `include <existing notepad snippet>;` inside the same
  server block (verify on server). Its `location /notepad/` must become `location ^~ /notepad/` (see the precedence note).
- `/api/booking/`: keep the existing `location` block that proxies to `127.0.0.1:9300`, changed to
  `location ^~ /api/booking/` (see the precedence note). Keep `location = /api/booking/book` as the exact match. The booking
  service stays until phase 2 replaces it. The WordPress routes do not handle `/api/booking`.
- `/f/<slug>`: keep the live rewrite, copied exactly from the current vhost (verify on server):
  `location ~ ^/f/[a-z0-9-]+/?$ { include <existing headers snippet>; rewrite ^ /f/index.html break; }`, and keep
  `location /assets/ { try_files $uri =404; }`. Both stay until phase 2. `/f/` with no slug does not match the regex, so
  it renders the WordPress page. The files that rewrite serves are in section 5.
- **nginx precedence (read before editing any location).** `ttl.conf` has regex locations: the dotfile rule, `\.php$`, and
  the static-file rule `~* \.(css|js|...|svg|...)$`. nginx takes the longest matching prefix first, but a plain prefix
  location loses to a regex location that matches the same request. So `location /notepad/` loses to the static-file
  regex for `/notepad/app.js` or `/notepad/logo.svg`, which then runs `try_files $uri =404` on the web root and returns
  404. The fix is `location ^~ /notepad/` and `location ^~ /api/booking/`: `^~` stops the regex search when that prefix
  matches. The exact `=` location already wins and needs no change. The live vhost (verify on server) declares
  `location /api/booking/` and `location = /api/booking/book`, and the snippet declares `location /notepad/`. Change the
  two prefix forms to `^~`. Test both (section 12).
- `fastcgi_pass unix:<PHP_FPM_SOCKET>;` (replaces `fastcgi_pass php:9000;`). The socket path is from section 0.
- Remove the `PROD:` comments once each line is set.
- The deny rules in `ttl.conf` (PHP, tools, `*.md`, `*.mjs`, `*.txt`, readme files under themes and plugins; uploads PHP;
  dotfiles; `readme.html`, `license.txt`, `wp-config*.php`; `xmlrpc.php`) stay as they are.

Test and reload only after `nginx -t` passes:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

## 7. Staging first (separate hostname)

Use a separate staging hostname, `<STAGING_HOST>` (choose and record; **verify on server** that DNS and TLS exist for it),
with its own vhost, its own database (`<DB_NAME>_staging`), its own salts and its own `db.env` entries. Staging must not
share the production database or uploads.

On staging:
1. Install and copy as in sections 1 to 5, with `WP_HOME` set to `https://<STAGING_HOST>`.
2. Make sure staging is not publicly indexed: set `Discourage search engines` in Settings > Reading (this adds the
   `noindex` robots tag on every page) and block the staging host in its vhost, or behind basic auth (verify on server).
   Do not rely on robots.txt alone.
3. Run the importer (section 8) and verify (`node wordpress/tools/import/verify.mjs https://<STAGING_HOST>`).
4. Check the rest of section 10 on staging.

## 8. Content import

The importer reads `content.json`, which is produced by the extractor from the Next export. The Next build is used on the
workstation to produce `out/` and the extract, never on the server.

On the workstation, with the repo at the commit being released:
```bash
npm run build                                   # produces out/ (workstation only)
cd wordpress/tools/import && npm ci && node extract.mjs
```
Copy `wordpress/tools/import/content.json` to the server (for example `/opt/trustedtechleader/import/content.json`, **verify on server**).

Before the first import, check the site timezone. The source dates are site-local and `post_date_gmt` is derived from
the site timezone, so the RSS `pubDate` depends on it. The old feed says `00:00:00 GMT`, which is what a UTC site gives:
```bash
sudo -u www-data wp --path=/var/www/ttl-wp/public option get timezone_string   # must print UTC (local stack value)
# if it is empty or different, and the gmt_offset is 0 (verify on server):
sudo -u www-data wp --path=/var/www/ttl-wp/public option update timezone_string UTC
```
Record the value.

On the server, from the WordPress root. wp-cli runs as `www-data`, because `wp-config.php` is `root:www-data 0640` and the
deploy user cannot read it:
```bash
sudo -u www-data wp --path=/var/www/ttl-wp/public eval-file /opt/trustedtechleader/import/import.php /opt/trustedtechleader/import/content.json dry-run
sudo -u www-data wp --path=/var/www/ttl-wp/public eval-file /opt/trustedtechleader/import/import.php /opt/trustedtechleader/import/content.json
```
The default run skips any post that someone edited in wp-admin (`skipped (edited in wp-admin)`). Use the `overwrite` argument
only when the source is the truth for every page. Read the dry run first. `import.php` needs `ttl-core` active (CPTs).

`sudo -u www-data` needs a sudoers rule for the deploy user, or the deploy script runs as root (**verify on server** which
one is used). Installing wp-cli as a system-wide `wp` (phar, checksum-verified, in `/usr/local/bin`) is assumed; **verify on server**.
Keep the file ownership from section 3 intact.

## 9. Deploy script: what changes

Current (`/opt/trustedtechleader/deploy.sh`, from `booking-server/README.md`): pulls `origin/production` into
`/opt/trustedtechleader/repo`, runs `npm ci` and `next build`, syncs `out/` into `/var/www/trustedtechleader.com`,
runs `npm ci --omit=dev` in `booking-server`, restarts `ttl-booking`, and checks `127.0.0.1:9300/api/booking/health`.
**verify on server** that this is the current script before you replace it.

New script (describe only; write it on the server during the cutover, then review it):
1. `set -euo pipefail`. Lock with `flock` so two deploys cannot overlap (the workflow already sets `concurrency`).
2. `git -C /opt/trustedtechleader/repo fetch origin production`, then
   `git -C /opt/trustedtechleader/repo merge --ff-only origin/production` (no `npm`). `git reset --ff-only` is not a valid
   command. This repo directory is deploy-only (no local edits), so the fast-forward is the right operation. If the merge
   fails, the checkout is dirty or has diverged: stop and look. Do not replace it with `reset --hard` without checking what
   was local.
3. Do not run `npm ci` or `next build` in the repo. Do not write to `/var/www/trustedtechleader.com` (see the rollback
   snapshot in section 10).
4. `rsync` the theme (without `tools/`) and `ttl-core` into `/var/www/ttl-wp/public/wp-content/...` (section 5).
5. Copy the static files from `public/` (section 5 list). Do not rsync `out/`.
6. Fix ownership and modes (section 3). Never give www-data write access to code.
7. `sudo -u www-data wp --path=... cache flush` and `sudo -u www-data wp --path=... rewrite flush` (soft; nginx handles the
   front controller). Use `rewrite flush` because `ttl-core` adds the `/blog/feed.xml` rule.

**WARNING: never run rsync with `--delete` into the WordPress web root** (`/var/www/ttl-wp/public`) or into
`wp-content/`. It would delete `wp-content/uploads` and the WordPress core files. The `--delete` in section 5 is only for
the theme and plugin folders, which are the `ttl` and `ttl-core` targets and nothing else. Static files are copy-only, with no
`--delete`, one folder at a time, for example:
```bash
for d in assets case-studies media video-assets notipad; do rsync -a "$REPO/public/$d/" "$WP/$d/"; done
for f in favicon.ico favicon.svg apple-touch-icon.png robots.txt sitemap.xml llms.txt BingSiteAuth.xml a3c0fc53926cfb6e6b324a660dacefaa.txt; do cp "$REPO/public/$f" "$WP/$f"; done
```
`--ignore-existing` is not used for static files either: it would skip a file that changed in the repo.
8. Keep the booking step for phase 1 only: `npm ci --omit=dev` in `booking-server`, `sudo systemctl restart ttl-booking`,
   and the health check on `127.0.0.1:9300/api/booking/health`. Remove it in phase 2.
9. Smoke test: `curl -fsS https://<PRODUCTION_HOST>/` and two imported pages. Fail the deploy on a non-200.
10. Never import content from deploy.sh. Imports are a separate, reviewed step (section 8).

### WordPress cron (DISABLE_WP_CRON is true, so a timer must run it)

`wp-config.php` sets `DISABLE_WP_CRON` to true, so WordPress never runs its own cron events on a page request. Without a
timer, scheduled events (including any ttl-core events in phase 2) never run. Add a systemd timer that runs due events
every 5 minutes. **Verify on server:** the wp-cli path, the WordPress root and the unit names.

`/etc/systemd/system/ttl-wp-cron.service`:
```ini
[Unit]
Description=WordPress due cron events (TTL)

[Service]
Type=oneshot
User=www-data
Group=www-data
ExecStart=/usr/local/bin/wp --path=/var/www/ttl-wp/public cron event run --due-now --quiet
```

`/etc/systemd/system/ttl-wp-cron.timer`:
```ini
[Unit]
Description=Run WordPress due cron events every 5 minutes (TTL)

[Timer]
OnBootSec=5min
OnUnitActiveSec=5min
AccuracySec=30s
Unit=ttl-wp-cron.service

[Install]
WantedBy=timers.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now ttl-wp-cron.timer
systemctl list-timers ttl-wp-cron.timer          # shows the next run
sudo -u www-data wp --path=/var/www/ttl-wp/public cron event list --due-now   # any events waiting
```
(A cron entry works too, in root's crontab: `*/5 * * * * sudo -u www-data wp --path=/var/www/ttl-wp/public cron event run --due-now --quiet`.
Use one of the two, not both.)

The workflow file (`.github/workflows/deploy-production.yml`) can keep its SSH call. Only the server-side script changes.
Note: `wordpress/` is currently untracked in git, so the first deploy needs the folder committed to the `production` branch
(not part of this runbook; decide and record).

## 10. Backups, rollback, DB restore

Before cutover, and then daily:
- Database: `mariadb-dump --single-transaction --routines --triggers <DB_NAME> | gzip > /var/backups/ttl-wp/<date>.sql.gz`
  (verify on server: the backup directory, its owner 0700, its retention, and whether copies go off the server).
- `wp-content/uploads` (empty in phase 1 unless an editor uploads media): rsync it to the same backup location.
- Test a restore into a scratch database on staging once before cutover.

Rollback plan (keep until phase 1 has run cleanly for an agreed period, **verify on server** how long):
1. Keep `/var/www/trustedtechleader.com` (the static Next export) as the rollback source. Once the new deploy script (section 9)
   stops updating it, that folder goes stale. So snapshot it at cutover, as the last step before the vhost switch:
   `sudo cp -a /var/www/trustedtechleader.com /var/www/trustedtechleader.com.pre-wp-<YYYYMMDD>` (**verify on server**: disk
   space). Roll back to the snapshot, not the live folder: point the old vhost's `root` at the snapshot, or copy the snapshot
   back. Choose one at cutover and write it down.
2. Keep the current nginx vhost file. Copy it to a dated name before the cutover (for example
   `/etc/nginx/sites-available/<current-vhost>.pre-wp`, **verify on server** for the exact name).
3. Rollback: put the old vhost back, `sudo nginx -t && sudo systemctl reload nginx`. The static site is served again at once.
4. The WordPress database is not needed for rollback. Keep it; do not drop it. If WordPress content was edited after cutover
   and must be kept, export it from the database before you roll back.
5. `ttl-booking` keeps running throughout, so rollback does not touch bookings or leads (`DATA_DIR` is separate).

## 11. Cutover order (production)

1. Staging passes the go/no-go list (section 12).
2. Announce a short window. Take a DB backup, copy the vhost, and snapshot `/var/www/trustedtechleader.com` (section 10).
3. Import on production (dry run, then the real run, section 8). Check the import output for `errors=0`.
4. Switch the nginx vhost to the WordPress version, `nginx -t`, reload.
5. Run verify against production: `node wordpress/tools/import/verify.mjs https://<PRODUCTION_HOST>`, and the checks in section 12.
6. Watch nginx and PHP-FPM logs and `journalctl -u ttl-booking` for 30 minutes.
7. If a check fails and cannot be fixed in the window, roll back (section 10).

## 12. Go / no-go checklist

Each item is a yes or no before the next step. A no on any item stops the cutover.

Infrastructure
- [ ] Every "verify on server" value in sections 0 and 6 is read from the server and written down.
- [ ] MariaDB installed; `mariadb-secure-installation` done; the DB user can reach only `<DB_NAME>`.
- [ ] `/etc/ttl-wordpress/` is `0700 root:root`; `db.env` is `0600`; no secret is in the repo or the nginx config.
- [ ] Eight unique salts in `wp-config.php`. `WP_DEBUG` false. `DISALLOW_FILE_EDIT` true. `WP_HOME` is the production host.
- [ ] `nginx -t` passes with the production vhost; `fastcgi_pass` points at the real PHP-FPM socket.
- [ ] Security headers snippet included and the CSP checked in the browser on staging (no blocked inline scripts).
- [ ] `/notepad/` snippet captures `/notepad/` only, and its location is `^~ /notepad/`. Test (verify on server): an asset
      that the other app serves, e.g. `curl -sI https://<PRODUCTION_HOST>/notepad/<existing-asset>.js` and a `.svg`, returns
      the other app's 200 and not a 404 from `try_files`.
- [ ] `/notipad/privacy/` and `/notipad/support/` return the WordPress pages (not the other app).
- [ ] `/api/booking/` location is `^~`; `curl -fsS https://<PRODUCTION_HOST>/api/booking/config` returns 200, and `/api/booking/health` is NOT public (404 through nginx, 200 only on `127.0.0.1:9300`); no CDN in front (else add real_ip rules)
      (verify on server). An asset-style path under it (for example `/api/booking/x.js`) must not 404 from the static rule.
- [ ] `/f/<some-slug>` is no longer served by the vhost (hosted forms were dropped on 2026-12-09): it returns 404 and `/f/` renders the WordPress page.
- [ ] WordPress cron timer `ttl-wp-cron.timer` is enabled, and `systemctl list-timers` shows its next run.

Code and content
- [ ] `wordpress/` committed to the `production` branch; the deploy script has the new steps (section 9) and no `next build`.
- [ ] `ttl-core` and `ttl` active; `wp rewrite flush` done; `/blog/feed.xml` returns RSS 200.
- [ ] Site timezone recorded as `UTC` (section 8) before the import.
- [ ] Core feeds return 404 noindex: `/feed/`, `/comments/feed/`, `/?feed=rss2`, `/?feed=comments-rss2`. None of `/`, `/blog/`,
      `/about/`, `/feed/` contains the admin login name (`curl -s <url> | grep -c <ADMIN_LOGIN>` is 0).
- [ ] `/About/` returns 301 to `/about/`.
- [ ] Import dry run shows no unexpected changes; real run `errors=0`; a second run reports unchanged or skipped with 0 errors.
- [ ] `verify.mjs` against staging and against production passes every page (94/94 at the time of writing; re-run for the release).
- [ ] `/?author=1`, `/wp-json/wp/v2/users`, `/blog/author/<anything>/`, `/?s=test`, `/blog/page/2/` return 404 with noindex.
- [ ] Theme and plugin files return 404 through nginx: `themes/ttl/header.php`, `themes/ttl/README.md`,
  `themes/ttl/tools/sync-assets.mjs`. A theme CSS file returns 200.

Operations
- [ ] DB backup taken before cutover, and a restore tested on staging.
- [ ] Rollback steps tested on staging (vhost swap and reload).
- [ ] Monitoring or at least log watch for nginx 5xx and PHP-FPM errors for 30 minutes after cutover.
- [ ] Someone owns the go/no-go decision and the rollback call, and it is written in the change record.
- [ ] Phase 2 scope (booking, CRM) is tracked, so the booking proxy is removed when it moves.
- [ ] No public response exposes the admin login: `curl -s "<host>/wp-json/oembed/1.0/embed?url=<host>/about/"`, `<host>/feed/`, `<host>/wp-json/wp/v2/users`, `<host>/?author=1` return 404, and `curl -s <host>/wp-json/wp/v2/posts?_embed | grep -c <ADMIN_LOGIN>` prints 0. Use a display name and nicename that differ from the login.
- [ ] Deploy-script timing: the new deploy.sh replaces the old one only at the vhost-switch step (the old one keeps the live static folder current until then). Staging needs its own DB user or grant for <DB_NAME>_staging. /opt/trustedtechleader/import/ must be readable and traversable by www-data for wp eval-file.

## 13. How to import your lead list (for the owner)

You can add a list of contacts to the CRM from the WordPress admin. You do not need a developer for this.

1. Prepare the file. In Excel choose Save As, then "CSV UTF-8 (Comma delimited)". The first row must have column names.
   One column must hold the email address. Name, company, phone, website, status, tags, value, next follow-up, note and
   source are optional. Download the template from the import screen to see the layout.
2. Write dates as yyyy-mm-dd, for example 2027-01-15. A date written as dd/mm/yyyy is accepted only when the day is above
   12 (for example 25/01/2027); otherwise it is dropped and the contact is still imported. Values can be written as 1200,
   1,200 or $1,200.
3. Check the size. A file can hold up to 5000 contacts and be up to 5 MB. Split a bigger list into several files.
4. Log in to WordPress as an administrator. Go to Leads, then click "Import leads".
5. Upload the file. If the screen says the file is not UTF-8 text, save it again as "CSV UTF-8 (Comma delimited)" and
   upload again. If your file was saved by an older Excel and accented names show wrongly, tick "My file is Windows-1252
   (Excel CSV)" and upload again.
6. On the next screen, check that each field points to the right column. Choose what to do with contacts who are already
   in the CRM: skip them (the default, nothing changes) or fill their empty fields. Choose the status for contacts who have
   none (the default is New). You can also add one tag to every new contact, for example the month of the import, so you
   can find them again.
7. Read the preview. Nothing is saved at this step. It shows how many contacts will be added, how many are skipped as
   duplicates, and how many rows are not valid, with the row number and a short reason. It never shows the contact data
   in those rows.
8. Click "Import". A short file is imported at once. A longer one shows a progress page: keep it open until the report
   appears. If the page shows an error, press Retry, or Cancel the import. Contacts already saved stay in the CRM and are
   not added twice.
9. Read the report. "Warnings" means a contact was imported but one field was left out, for example a date that could
   not be read or a value that was not a number. Add those fields by hand if you need them. If some rows were not
   imported, download the rejected rows. The download has your original columns and a reason column, so you can fix those
   rows and import them again.

Good to know:

- The import sends no email to anyone.
- The import does not change contacts that already exist, except to fill empty fields when you chose "fill".
- Running the same file again is safe: the contacts are already in the CRM, so they are skipped as duplicates.
- If the browser page is closed part-way through a long import, upload the file again. The contacts already imported are
  counted as duplicates and nothing is added twice.
- Only one import can run at a time for your account.
- Unfinished uploads expire after 30 minutes. The report and the rejected-rows download are kept for the same time. If
  that happens, upload the file again.
