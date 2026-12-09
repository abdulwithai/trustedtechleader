# Deployment plan: WordPress replaces the Next.js static site (trustedtechleader.com)

Status: PLAN ONLY. Nothing in this document, and nothing in `wordpress/deploy/`, has been run against the server, GitHub or
the repo's branches. Every command that changes a shared system is marked **OWNER** or **NOT YET RUN**.
This plan supersedes `wordpress/docs/production-runbook.md` where they differ. Section 16 lists the corrections.
Items marked **UNVERIFIED** could not be checked from the repo or from the read-only server facts. Each one needs a check
on the server before it is relied on.

Companion files (all under `wordpress/deploy/` unless noted):
- `cutover-checklist.md`: the minute-by-minute runbook, rollback at every step, post-cutover verification.
- `deploy.sh`, `deploy-stub.sh`, `server-provision.sh`, `backup.sh`, `rollback.sh`, `ttl-wp-maint.sh`: the scripts.
- `nginx/ttl-wp.conf` (production vhost), `nginx/ttl-wp-staging.conf` (localhost staging), `nginx/snippets/*`, `nginx/conf.d/ttl-wp-limits.conf`.
- `php/ttl-wp-fpm-pool.conf` (installed), `php/99-ttl-wp.ini` (documentation only, not installed), `sudoers/ttl-wp-deploy.sudoers`
  (not installed by the repo), `systemd/ttl-booking-legacy-repo.conf` (documentation).
- `staging/ttl-staging-guard.php` (mail block on staging only), `github/ci.yml` and `github/deploy-production.yml` (DRAFTS).

---

## 1. Current state (facts)

Read-only inspection, 2026-12-09, host `contabo`, Ubuntu 24.04, 4 vCPU, 8 GB RAM, 89 GB free.

- The box is shared. These must not be disturbed: `crm.trustedtechleader.com` (nginx proxies `/crm/` to the Node booking
  service on 127.0.0.1:9300), `mail.`, `pharmacore.`, `shop.`, postfix, dovecot, opendkim, postgres, redis, a "notepad"
  Node app (served at `/notepad/` through `/etc/nginx/snippets/notepad.conf`), certbot (`certbot.timer`), ufw (only
  OpenSSH and nginx are open).
- nginx vhost `/etc/nginx/sites-enabled/trustedtechleader.com`: static root `/var/www/trustedtechleader.com` (Next export,
  owned by user `trustedtechleader`). Per-location include `snippets/trustedtechleader-headers.conf` (CSP
  `default-src 'self'`, `script-src 'self' 'unsafe-inline' https://www.googletagmanager.com`, GA and GTM in `connect-src`,
  `frame-src none`, `frame-ancestors none`, HSTS one year, X-Frame-Options DENY). `location /api/booking/` proxies to
  127.0.0.1:9300 (`client_max_body_size 32k`, no-store). `location = /api/booking/book` has `limit_req zone=ttl_book`
  (zone in `/etc/nginx/conf.d/ttl-booking-limit.conf`, 5 r/min, burst 3). `location ~ ^/f/[a-z0-9-]+/?$` rewrites to
  `/f/index.html` (hosted forms, now dropped). Port 80 redirects to https. www redirects to apex. TLS by certbot under
  `/etc/letsencrypt/live/trustedtechleader.com/`.
- Services: nginx, php8.3-fpm (www-data pool, socket `/run/php/php8.3-fpm.sock`, memory_limit 128M, upload 2M, post 8M,
  max_execution_time 30), postgresql, redis, `ttl-booking` (systemd, WorkingDirectory
  `/opt/trustedtechleader/repo/booking-server`, EnvironmentFile `/etc/ttl-booking/booking.env`, data in
  `/var/lib/ttl-booking`, runs as `trustedtechleader`).
- PHP 8.3.6 with curl, gd, imagick, intl, mbstring, sodium, xml, zip, opcache. **No mysqli/mysqlnd. No MariaDB or MySQL.**
  No wp-cli, no composer. apt candidate `mariadb-server` 1:10.11.14. node v22.
- Current deploy: `.github/workflows/deploy-production.yml` on push to `production` (and manual). It runs
  `ssh trustedtechleader@<host> 'bash /opt/trustedtechleader/deploy.sh'` with secrets `DEPLOY_SSH_KEY`, `DEPLOY_HOST`,
  optional `DEPLOY_KNOWN_HOSTS`. The server script (not in the repo) does `git fetch`, `git reset --hard origin/production`
  in `/opt/trustedtechleader/repo`, `npm ci && npm run build`, `rsync -a --delete out/` into the static root,
  `npm ci --omit=dev` in `booking-server`, `sudo -n systemctl restart ttl-booking` (the deploy user's only sudo right),
  and a health check on `127.0.0.1:9300/api/booking/health`. Runs take about 1.5 minutes. Releases are PRs into
  `production`. **No branch protection** is configured.
- Repo state: branch `feat/ai-chat-support-only`. `wordpress/` is untracked. `.gitignore` already ignores `wordpress/.env`
  (checked with `git check-ignore`).

### 1.1 Facts that are not verified (check before relying on them)

- **UNVERIFIED:** the exact WordPress version pinned locally. `wordpress/docker-compose.yml` uses `wordpress:php8.3-fpm`
  with no version tag. Read it with `bash wordpress/bin/wp.sh core version` before provisioning.
- **UNVERIFIED:** that the old script on the server matches the description above (`/opt/trustedtechleader/deploy.sh` is
  not in the repo). Copy it to `deploy.sh.pre-wp` before any change.
- **UNVERIFIED:** how the server authenticates to GitHub (deploy key, HTTPS token). It matters for the clone in step M2.
- **UNVERIFIED:** the static site's `public/` folder is the only source of `assets/`, `media/`, `case-studies/`,
  `video-assets/`, `notipad/`, `robots.txt`, `sitemap.xml`, `llms.txt`, `BingSiteAuth.xml`, the IndexNow key file.
  See decision D2.
- **UNVERIFIED:** the postfix configuration (`postconf -n`), especially `non_smtpd_milters` (mail submitted locally by
  PHP or the Node service must be signed by opendkim) and `inet_interfaces`.
- **UNVERIFIED:** outbound port 25 from the Contabo host is open. Test it before relying on mail.
- **UNVERIFIED:** which sites use the existing www-data pool (`/etc/php/8.3/fpm/pool.d/www.conf`). Check before the cutover.
- **UNVERIFIED:** the contents of `/etc/nginx/snippets/notepad.conf` and `trustedtechleader-headers.conf`. The plan assumes
  the notepad snippet has a plain `location /notepad/` (it needs `^~`, section 6).

---

## 2. Target architecture

```
                        Internet
                           |  443 (TLS, certbot)            80 -> https
                           v
   +---------------------------------------------------------------+
   | nginx (host)                                                  |
   |  vhost trustedtechleader-wp.conf (production, after cutover)  |
   |   /                 -> try_files $uri /index.php?$args        |
   |   /wp-admin, /wp-login.php -> ttl-wp pool, admin CSP, rate    |
   |   /api/booking/*    -> ttl-wp pool (ttl-booking plugin)       |
   |   static files      -> /var/www/ttl-wp/live/current (release) |
   |   /notepad/         -> notepad app (snippet, unchanged)       |
   |  127.0.0.1:8080     -> same site, loopback only (deploy health)|
   +------------------+-----------------------+--------------------+
                      | fastcgi unix socket   | (static reads)
                      v                       v
   +-----------------------------+   /var/www/ttl-wp/live/current
   | php-fpm pool "ttl-wp"       |     -> /var/www/ttl-releases/live/<sha12>
   |  user ttlwp (no login shell)|          wp-content/themes/ttl
   |  memory 256M               |          wp-content/plugins/{ttl-core,ttl-booking}
   +--------------+--------------+          core files (copy of /var/www/ttl-wp-core/<ver>)
                  |                          wp-config.php  -> symlink to shared
                  v                          wp-content/uploads -> symlink to shared
   +-----------------------------+          public static files (copied from repo)
   | MariaDB 10.11 (127.0.0.1)   |
   |  DB ttl_wp (live)           |   /var/www/ttl-wp-shared/live/
   |  DB ttl_wp_staging          |     wp-config.php   root:ttlwp 0640  (salts, TTLB_KEY, DB password)
   +-----------------------------+     uploads/        ttlwp:www-data 0750
                                  /var/cache/ttl-wp-cli, /var/log/ttl-wp, /var/backups/ttl-wp (root 0700)

   cron: /etc/cron.d/ttl-wp, every minute, as ttlwp: ttl-wp-maint live cron-due (after CUTOVER_DONE)
   mail: wp_mail -> PHP sendmail -> postfix (local) -> opendkim -> internet

   Staging: nginx 127.0.0.1:8081 (no DNS, no TLS) -> /var/www/ttl-wp/staging/current, DB ttl_wp_staging,
            mail blocked by mu-plugin, no cron. Reached through an SSH tunnel.

   Until CUTOVER_DONE: the static site still serves from /var/www/trustedtechleader.com, fed by the legacy
   checkout (/opt/trustedtechleader/legacy-repo, pinned to the backup branch) and ttl-booking still runs from it.
```

Deploy path (after cutover): GitHub push to `production` -> workflow -> ssh -> `deploy.sh` (WordPress checkout) fetches
`origin/production`, builds `/var/www/ttl-releases/live/<sha12>`, runs `backup.sh` (root), runs the maintenance wrapper
as `ttlwp`, reloads php-fpm, switches `current`, health-checks on loopback, keeps 5 releases, rolls the symlink back if
the health check fails.

---

## 3. Repo and branch strategy

### 3.1 Goal
The `production` branch becomes the WordPress tree at the repo root (`wp-content/`, `deploy/`, `public/` static files,
`tools/import/`, `docs/`, `archive/`, `nginx/`, `docker-compose.yml`, `bin/`, `dev/`, `.env.example`). The Next.js source
moves to a backup branch that is never deployed again except through the legacy checkout.

### 3.2 Branches
- `legacy/nextjs-static`: a copy of the commit currently on `production` (the Next.js site and `booking-server/`). It is the
  source of the old site until cutover (decision D1). It stays forever as history.
- `production`: after the WordPress PR, the WordPress tree. Deployed by `deploy-production.yml`.
- `main`: unchanged in this plan. Recommended (section 3.5): promote `main` to `production` by PR.
- Feature branch for the layout move: `feat/wp-root-layout` from `origin/main` (or from the current feature branch, as the
  owner chooses).

### 3.3 Git procedure (NOT YET RUN; for the coordinator, only after the owner approves section 15)

**Base is `origin/production`, not `origin/main`.** Checked read-only: `git rev-list --left-right --count origin/main...origin/production`
gives `0 7`. Production has 7 commits that main lacks, and main has none that production lacks. Basing the layout move on
main would silently drop those 7 commits. `public/` has 264 tracked files on `origin/production` (`git ls-tree -r --name-only
origin/production public | wc -l`). Record the SHA before starting.

Nothing below uses `git add .`, `git add -A`, `git rm -r .` or `cp -r wordpress/. .`. Every path is named.

```bash
# NOT YET RUN. Stop at the first check that fails.

# 1. Backup branch of the Next.js site. Never force-pushed.
git fetch origin
git rev-parse --short origin/production                  # record this SHA in the change ticket
git branch legacy/nextjs-static origin/production
test "$(git rev-parse legacy/nextjs-static)" = "$(git rev-parse origin/production)" && echo "backup ok"
git push origin legacy/nextjs-static

# 2. Feature branch for the layout move, from origin/production (not main).
git switch -c feat/wp-root-layout origin/production

# 3. Ignore rules first, in the same commit. Root .gitignore gets these lines (add only the missing ones):
#      .env
#      **/.env
#      node_modules/
#      customer-data/
#      SECURITY-AUDIT-*
#    AGENTS.md is already ignored (root .gitignore line 9). CLAUDE.md does not exist. Do not add either.
git check-ignore -v wordpress/.env                       # must print a match before anything is copied

# 4. Remove the Next.js tree by name. KEEP: public/, .github/ (the old deploy workflow stays until deploy-stub.sh is
#    installed, checklist phase M), .gitignore. Review the list against `git ls-tree --name-only origin/production` first.
git rm -r -- booking-server design scripts social src tracking
git rm -- next.config.mjs package.json package-lock.json tsconfig.json README.md
#    Decide before this step: README.md (replace with a WordPress README, or keep and rewrite).

# 5. Copy the WordPress tree to the root, excluding secrets, dependencies, dumps and customer data.
#    Check for name collisions first: anything in wordpress/ that already exists at the root must be reviewed by hand.
ls wordpress/ ; ls -d public 2>/dev/null
rsync -a --exclude '.env' --exclude 'node_modules/' --exclude 'vendor/' --exclude 'out/' \
  --exclude '*.sql' --exclude '*.sql.gz' --exclude 'customer-data/' --exclude 'data/' \
  --exclude 'bookings.json' --exclude 'leads.json' wordpress/ ./
#    UNVERIFIED: rsync is not installed on the owner's Windows workstation by default. Git Bash may lack it too.
#    If it is missing, do the copy from a clean export instead, never with cp -r of the whole folder.

# 6. Stage only the named paths. Adjust the list to what exists after step 5.
git add -- wp-content deploy nginx docs docker-compose.yml .env.example
git add -- .gitignore

# 7. Mandatory verification. Each line must print what is stated; any failure stops the commit.
git status --short                                       # review every path, no surprises
git diff --cached --name-only | grep -E '(^|/)\.env$|node_modules/|customer-data/|booking-server/data/|\.sql(\.gz)?$|(^|/)(bookings|leads)\.json$' \
  && echo "FORBIDDEN STAGED" || echo "no forbidden path staged"
git diff --cached --name-only | wc -l                    # reviewed count
git ls-files public | wc -l                              # must still be 264 (no public file was removed)
git diff --cached --stat | tail -1

# 8. Commit (with the attribution line the team uses), then open the PR feat/wp-root-layout -> production.
#    Required checks: php-lint, bash-syntax, no-secrets-or-customer-data (section 3.5).
#    MERGING INTO production DEPLOYS. Merge only after checklist phase M (HOLD flag set, legacy path migrated).
```

Note on `wordpress/docker-compose.yml`: it reads `../public` (the repo-root static folder) and `./wp-content` relative to
`wordpress/`. After step 5 the compose file sits at the root, so `../public` must become `./public`. It is a local-only
stack and is not deployed. **UNVERIFIED** until the local stack is started after the move. The archived features stay
under `archive/` (not deployed).

**Decision D21 (owner):** `feat/ai-chat-support-only` and `main` are based on the older tree and do not contain the 7
production commits. Decide how `main` is brought up to `production` before any later feature branch is cut from `main`.

### 3.4 Pipeline after the change
1. Feature branch -> PR into `main` (CI: `ci.yml`).
2. `main` -> PR into `production` (CI again; one approving review, branch protection).
3. Merge into `production` -> `deploy-production.yml` -> `deploy.sh` on the server -> post-deploy public check.
4. Rollback: `rollback.sh live --to <previous sha12>` on the server (no git revert needed for a bad release).

### 3.5 Branch protection (OWNER, recommended)
- `production`: require a PR, require status checks `php-lint`, `bash-syntax`, `no-secrets-or-customer-data`, require one
  approval, disallow force pushes and deletions. Currently there is no protection.
- Optional: a GitHub environment `production` with required reviewers, and `environment: production` in the deploy
  workflow. This adds a manual approval per deploy. The draft has it commented out.

### 3.6 What must never be committed
`wordpress/.env` (ignored), `booking-server/data/`, `customer-data/`, `bookings.json`, `leads.json`, any `*.sql(.gz)`, any
`wp-config.php` (the server creates it), any private key. `ci.yml` checks the tracked tree. `deploy.sh` refuses to deploy
a checkout that tracks such a file.

Anchored rules (review fix C2, the same list in `deploy.sh` and `ci.yml`): `.env` anywhere, `booking-server/data/`,
`customer-data/`, `*.sql`, `*.sql.gz`, `*.pem`, `*.key`, `*.p12`, `id_rsa*`, `id_ed25519*`, `.htpasswd`. `bookings.json` and
`leads.json` are forbidden everywhere except under `tests/fixtures/`. The fixtures are allowed because they hold synthetic
data only, and `ci.yml` fails if any e-mail address in a fixture is not at `example.invalid`. Checked on the workstation
(not on the server): every e-mail address in the two fixture files is at `@example.invalid`, and the one phone value
(in `leads.json`) is `+1 555 010 0101`, in the 555-01xx fictional range. Names are placeholders such as "Import One".

**Root `AGENTS.md`:** it is on disk, ignored by the root `.gitignore` (line 9), and holds a block that `next dev` writes.
Do not commit it or copy it into the WordPress tree. It is not needed for the WordPress build. `CLAUDE.md` does not exist.

---

## 4. Server provisioning

Script: `deploy/server-provision.sh`. It is idempotent, has `--dry-run`, and refuses to change anything without
`--i-have-owner-approval`. Its steps and the facts behind each choice:

### 4.1 Packages and MariaDB
- `apt-get install mariadb-server php8.3-mysql` (only what is missing). Ubuntu 24.04 ships MariaDB 10.11, the version the runbook
  assumes. The local stack uses MariaDB 11. WordPress supports both.
- `/etc/mysql/mariadb.conf.d/99-ttl-wp.cnf`: `bind-address = 127.0.0.1`, `skip-name-resolve`, `local-infile = 0`.
- Hardening (the same statements as `mariadb-secure-installation`, without a password): remove anonymous accounts, remote
  root and the test database. Root keeps unix-socket login. The root password is not set and is not written anywhere.
- **OWNER** may still run `mariadb-secure-installation` by hand. It is not required.

### 4.2 Databases and users
- `ttl_wp` (live) with user `ttl_wp`, and `ttl_wp_staging` with user `ttl_wp_staging`. Each user is `@localhost` and gets
  `ALL PRIVILEGES` on its own database only. Staging cannot reach the live database.
- Passwords: `openssl rand -hex 24`, generated once, written to `/etc/ttl-wp/db.env` (live) and
  `/etc/ttl-wp/db-staging.env` (staging), mode 0600, root:root. The script reuses an existing password on re-run, so the DB
  and the file never diverge. Passwords are never printed.
- **Deviation D7:** the brief asked for `root:www-data 0640`. Here the env files are `root:root 0600`, because every other
  PHP site on the host runs as www-data and would be able to read the database password. `wp-config.php` contains the same
  password for the WordPress process, and that file is group `ttlwp`.

### 4.3 PHP
- Pool `ttl-wp` (`php/ttl-wp-fpm-pool.conf`), **decision D5**. Options considered:
  - *Reuse the www-data pool.* Simplest. Rejected: WordPress would share a uid with every other PHP site, which can read
    `wp-config.php`. Its memory limit would also need raising for every site.
  - *Dedicated pool and uid `ttlwp`.* Chosen. `wp-config.php` is `root:ttlwp 0640`. The pool runs at 256M, above the 128M default
    of the shared pool (WordPress recommends at least 128M and the admin screens and imports need more; UNVERIFIED under load). Its socket is `/run/php/ttl-wp-fpm.sock`
    (owner www-data, mode 0660, so nginx can connect).
  - The pool keeps `open_basedir` to the WordPress trees. **UNVERIFIED:** a request may need one more path (the session
    directory is listed). Check on staging.
- **No global PHP settings (decision D22).** Every WordPress PHP setting is in the pool file (`php_admin_value`). Nothing
  is installed into `/etc/php/8.3/fpm/conf.d` or `/etc/php/8.3/cli/conf.d`, because those settings would change every other
  site on the host. `php/99-ttl-wp.ini` is documentation only. The CLI path passes `php -d memory_limit=256M` itself, in
  `ttl-wp-maint`. A `99-ttl-wp.ini` left by an earlier draft must be removed by hand after review (server-provision prints a note).
- OPcache in the pool: only the per-request settings (`validate_timestamps` on, `revalidate_freq` 2). The size and enable
  settings (`opcache.memory_consumption`, `opcache.max_accelerated_files`, `opcache.enable`) are PHP_INI_SYSTEM, and the
  OPcache memory is shared per FPM master, so they cannot be honest per-pool settings. This repo sets none of them; the
  defaults apply (decision D22). The realpath cache (`realpath_cache_size`, `realpath_cache_ttl = 60`) is per process and
  is set in the pool. The deploy reloads php-fpm after each symlink switch, which empties OPcache. Do not set
  `revalidate_freq = 0` without a measured reason. **UNVERIFIED:** that the `opcache` extension is loaded on this host.
  **UNVERIFIED (review round 3, m12):** that php-fpm applies the pool-level `realpath_cache_*` and `opcache.*` values from
  `php_admin_value` / `php_admin_flag` (some of them are system-level ini settings). Check with `php-fpm8.3 -tt` and a
  phpinfo check through the staging pool.
- **Installing packages:** step 1 of `server-provision.sh` may install `php8.3-mysql`. **UNVERIFIED:** that this restarts or
  reloads `php8.3-fpm`, which would briefly drop the other PHP sites on the host. Run that step inside the approved window.
- `pm.max_children = 12` at 256M is a worst case of about 3 GB. Postgres, redis, the Node services and mail also run on the
  box, so this is the main resource risk on 8 GB (section 12, R20).

### 4.4 Users, directories, ownership
| Path | Owner:group | Mode | Why |
| --- | --- | --- | --- |
| `/var/www/ttl-wp-core/<ver>` (+ `current` symlink) | root:root | 0755, files a+r, no go+w | pinned WordPress core, read-only to all |
| `/var/www/ttl-wp-shared/<target>/` | root:root | 0755 | the deploy user cannot rename or delete the config here |
| `/var/www/ttl-wp-shared/<target>/wp-config.php` | root:ttlwp | 0640 | DB password, salts, TTLB_KEY |
| `/var/www/ttl-wp-shared/<target>/uploads/` | ttlwp:www-data | 0750 | the only writable tree for WordPress; nginx reads it through the group |
| `/var/www/ttl-wp/<target>/` | trustedtechleader | 0755 | holds the `current` symlink the deploy swaps |
| `/var/www/ttl-releases/<target>/<sha12>/` | trustedtechleader | 0755 dirs, 0644 files | built code; readable by nginx and by ttlwp, writable only by the deploy user |
| `/etc/ttl-wp/` | root:root | 0700 | env files |
| `/var/backups/ttl-wp/` | root:root | 0700 | dumps and wp-config copies |
| `/var/log/ttl-wp/`, `/var/lib/ttl-wp/`, `/var/cache/ttl-wp-cli/` | ttlwp | 0750 / 0750 / 0700 | WordPress runtime |
| `/usr/local/sbin/ttl-wp-{maint,backup,rollback}` | root:root | 0755 | the only commands the deploy user can run as root or ttlwp; the deploy user cannot edit them |

**Deviation D8:** releases are kept per target (`/var/www/ttl-releases/live/` and `.../staging/`), not in one folder. A
release contains a symlink to its target's `wp-config.php`, so staging and live cannot share a release.

**Deviation (WP-config):** the brief asked for `wp config create`. The script writes the file from a template instead,
because `wp config create` writes its own `ABSPATH`, which breaks when the file is reached through a release symlink, and
it fetches salts from the network. The template generates eight salts and a `TTLB_KEY` locally, one time only.

### 4.5 WP-CLI and WordPress core
- WP-CLI phar from the WP-CLI GitHub release, verified with `--wp-cli-sha256` (the owner copies the hash from the release
  page; nothing is installed without it). Installed as `/usr/local/bin/wp`, root-owned.
- Core: `wp core download --version=<pinned> --skip-content` into `/var/www/ttl-wp-core/<ver>`, then
  `core verify-checksums`. `--skip-content` leaves out the default themes and plugins. **UNVERIFIED:** that
  `--skip-content` exists in the WP-CLI version pinned; `wp core download --help` will show it.
- Version: **OWNER** chooses. The brief says 7.2.x. Do not pin a version that has not been tested on staging.
- **Core install is an owner step (M2), once for each target.** `server-provision.sh` downloads core but does not install
  WordPress. The owner runs `core install` by hand against the release that the deploy built: staging at checklist S2a,
  live at checklist L1a. The admin password never goes on a command line or into a file the script writes. It is read
  from a root-only file through `--prompt=admin_password`, with the file opened by the root shell:
  ```bash
  # owner, as root. /root/ttl-admin-<target>.pass holds the password only (mode 0600, not committed, shredded after use).
  sudo -u ttlwp /usr/bin/php -d memory_limit=256M /usr/local/bin/wp --path=/var/www/ttl-releases/<target>/<sha12> --no-color \
    core install --url=<URL> --title="<site title>" --admin_user=<login> --admin_email=<email> --skip-email \
    --prompt=admin_password < /root/ttl-admin-<target>.pass
  sudo shred -u /root/ttl-admin-<target>.pass
  ```
  `ttlwp` never needs to read `/root`. **UNVERIFIED:** that the pinned WP-CLI version reads a piped line for
  `--prompt=admin_password` (test on staging first, S2a).
  Until the install runs, `ttl-wp-maint` reports "not installed" (exit 3). Before the cutover, the maintenance steps then
  skip with exit 0, which is why the first release on each target is built without a health check (checklist S2). After
  `CUTOVER_DONE` exists, a live target that is not installed is refused: `ttl-wp-maint` exits 71 and `deploy.sh` stops
  before any switch. Live is never switched without its maintenance.
  - **Live order (checklist L1a to L1d):** `core install` on the live release; `ttl-wp-maint live installed` exits 0; re-run
    `deploy.sh --cutover-prepare --i-have-owner-approval` (same commit, the release is reused, a fresh backup is taken, and
    `activate`, `update-db`, `cache-flush` and `rewrite-flush` now run); `ttl-wp-maint live check` prints `core: installed`.
    The live imports (L2, C5 to C7) wait for this.
  - **Staging order (checklist S2a and S2b):** the same install, then `deploy.sh --stage` again, which runs the health check.
- **Content import order (M2).** After `core install`: (1) deploy activates `ttl-core` and `ttl-booking` (their post types and
  rewrite rules register on activation), (2) `wp rewrite flush` runs in the maintenance step, (3) only then the content import
  of section 8 runs, so that imported posts use registered post types. Re-running the import after a rewrite flush is safe.

### 4.6 wp-config.php (template, written once)
`DB_*` constants, `$table_prefix 'wp_'`, eight salts plus `TTLB_KEY`, and:
`WP_HOME`/`WP_SITEURL` (production: `https://trustedtechleader.com`; staging: `http://127.0.0.1:8081`),
`WP_ENVIRONMENT_TYPE` (production or staging), `WP_DEBUG` false, `DISALLOW_FILE_EDIT` true, `DISALLOW_FILE_MODS` true,
`FORCE_SSL_ADMIN` (true on production, false on staging, because staging is plain http), `DISABLE_WP_CRON` true,
`WP_MEMORY_LIMIT` and `WP_MAX_MEMORY_LIMIT` 256M, `WP_CACHE` false, and **last**: `require_once ABSPATH . 'wp-settings.php';`.

**Fix C1 (critical, found in review):** the first template had no `wp-settings.php` require. WordPress would not boot and the
site would return a blank page. The line is now in the template. Two independent checks enforce it: `server-provision.sh`
refuses to finish `config_once` if the written file lacks the line, and `deploy.sh` and `ttl-wp-maint` refuse to run
against a `wp-config.php` without it. A wp-config generated before this fix must be re-generated (move the old file aside,
run server-provision, check). **ABSPATH** comes from `wp-load.php`, which defines it before including this file. The
template deliberately has no fallback `define( 'ABSPATH', __DIR__ . '/' )`: this file is reached through a symlink and PHP
reports its real path (`/var/www/ttl-wp-shared/<target>/`), so `__DIR__` would point at the shared directory, not the release.

**Deviation D4:** the brief lists `WP_AUTO_UPDATE_CORE=minor`. The script sets `false`. Reason: the release directory is
read-only to the web and ttlwp users, so an automatic core update would fail partway through, and could leave the site in
maintenance mode. Core updates are a pinned-version change through a PR, tested on staging. **OWNER to confirm.**

`TTLB_KEY` and the salts: the plugin encrypts the Turnstile secret and the Slack URL with a key derived from
`wp_salt('auth')` and `TTLB_KEY`. Losing either makes those values unreadable. See section 10 (backups) and R8.

---

## 5. Filesystem and deploy model (why releases and symlinks)

- Each release is a complete tree: WordPress core copied from the pinned core, the theme (without `tools/`, `tests/`,
  `*.md`), the two plugins (without `tests/`), the static files from the repo's `public/`, and two symlinks: `wp-config.php`
  and `wp-content/uploads`. Nothing else is shared.
- `current` is switched atomically (`ln -s` to a temporary name, then `mv -T`). Rollback is one symlink change plus a
  php-fpm reload (`rollback.sh`).
- **No `rsync --delete` into a live web root.** The only `--delete` is inside a fresh release directory that nothing serves
  until the switch.
- `deploy.sh` runs `ttl-wp-maint` for `check`, `activate`, `update-db`, `cache-flush`, `rewrite-flush` against the new
  release **before** the switch. Database changes must therefore be backward compatible with the previous release, because
  rollback does not reverse them (R21).
- No `npm` or node build on the server for WordPress. The Next build is only needed to produce `tools/import/content.json`
  on a workstation.

### 5.4 Root-owned copies: drift procedure (review fix M12)
The three scripts the deploy calls as root or as ttlwp (`ttl-wp-maint`, `ttl-wp-backup`, `ttl-wp-rollback`) are copies made
by `server-provision.sh` step 8. The deploy user cannot edit them. Because the copies are not updated by a `git pull`,
they can drift from the repo.
- `deploy.sh` compares `ttl-wp-maint`, `ttl-wp-backup` and `ttl-wp-rollback` with the copy of `origin/<branch>` **before**
  it merges anything. A mismatch stops the deploy with a message. Every deploy run fails until the root copies are current.
- **Deadlock that this procedure avoids (review round 2, fix 2):** the checkout is advanced only by a deploy, and the root
  copies are installed only from a checkout. The fix is an explicit owner procedure, not a deploy:
  1. `git -C wp-repo fetch origin <branch>` (as trustedtechleader);
  2. REVIEW the deploy tooling that changed: `git -C wp-repo diff HEAD..origin/<branch> -- deploy/`. Record it;
  3. `git -C wp-repo merge --ff-only origin/<branch>` (only after the review);
  4. Export the merged commit into a root-only directory, with the export rule in the checklist (`git -C wp-repo archive
     <sha> deploy | sudo tar -x --no-same-owner -C /root/ttl-deploy-<sha>`, then `chown -R root:root` and `chmod -R go-w`).
     Then run `sudo bash /root/ttl-deploy-<sha>/deploy/server-provision.sh ... --source /root/ttl-deploy-<sha>
     --expect-commit <sha> --i-have-owner-approval`. The script checks that the directory is named after the commit, is
     root-owned, has no group or other write bits, and holds only regular files and directories. It reads every file it
     installs from that directory. It runs no git as root (review round 3, M4).
  5. Check: `cmp` of the export and the installed copy prints nothing. Then run the deploy.
  The checklist step is M10. P4 (the first install, before the merge) exports the WordPress PR head from a separate clone
  (`/opt/trustedtechleader/provision-src`), because `wp-repo` is still on Next code then.
- **What the root copies trust (decision D27, updated in review round 3).** Root no longer runs git, and no hook, filter
  or config file from a repository is read as root. The remaining trust is: (a) the export's content. The deploy user
  creates it with `git archive`, which honours `.git/info/attributes`; the deploy user can write that file, so
  `export-ignore` and `export-subst` could change the exported bytes. The owner's review of the diff at M10 is the control
  for what the commit says. (b) WP-CLI run as root with `--path`, from `/`, with `--skip-plugins --skip-themes` and
  `WP_CLI_CONFIG_PATH=/dev/null`, and the phar checked by its pinned SHA-256. (c) Core downloaded from wordpress.org and
  checked with `core verify-checksums`. The follow-up is to archive from a signed tag, or to use a root-owned clone.
  The owner accepts this (D27).
- Never edit `/usr/local/sbin/ttl-wp-*` on the server by hand. The next compare will fail, which is the intent.

---

## 6. nginx vhosts

### 6.1 Production: `nginx/ttl-wp.conf` (complete, NOT enabled)
Key decisions, in the order they matter:
- **Two server blocks on 443 plus port 80.** Port 80 and `www` redirect to the apex, as now. The certbot ACME location
  must be kept (the file has a commented placeholder; copy the real block from the current vhost).
- **Loopback listener `127.0.0.1:8080`** in the main server block. The deploy health checks use it. `/api/booking/health`
  (public, lists integrations) returns 404 unless `$server_port` is 8080, so only the host can read it.
- **Booking API:** `location ^~ /api/booking/` (not a plain prefix). Plain prefixes lose to the regex static rule, so
  `/api/booking/x.js` would return a static 404. `location = /api/booking/book` keeps the `ttl_book` zone (copy the burst
  value from the current vhost, verify).
- **WordPress admin:** `location ~ ^/wp-admin/.*\.php$` (before the general PHP rule, because the first matching regex
  wins) and `location = /wp-login.php` (rate limited, zone `ttl_login`). **Not** `location ^~ /wp-admin/`: a `^~` prefix
  with `try_files $uri` would serve `wp-admin/index.php` as text, which exposes PHP source.
- **`rewrite ^/wp-admin/?$ /wp-admin/index.php last;`** handles the directory without a redirect loop.
- **Deny rules** before the PHP and static rules: `xmlrpc.php`, `wp-cron.php`, `readme.html`, `license.txt`,
  `wp-config*.php`, dotfiles (except `.well-known`), any PHP under `wp-content` or `wp-includes`, tools and tests inside
  theme or plugins, `*.md`, `*.mjs`, `*.txt` in theme or plugin folders, readme and changelog files.
- **`/f/<slug>` (hosted form client): CONFLICTING SOURCES, owner decision G8.** This plan says the hosted forms were dropped
  on 2026-12-09. The runbook (`docs/production-runbook.md`, section 6) and the local `nginx/ttl.conf` still describe a
  production rewrite of `/f/<slug>` to a static `/f/index.html` that is built outside this repo. The vhost therefore has
  `location ~ ^/f/[a-z0-9-]+/?$ { try_files /f/index.html =404; }`. If the forms are retired, delete that block and gate G8
  is closed. If they stay, add the built file to `public/f/` in the same PR. Either way it must be decided before C10.
- **PHP allowlist.** Only `/index.php` (exact), `/wp-login.php` (exact), `/wp-admin/admin-ajax.php` and a named list of
  WordPress core admin screens under `/wp-admin/` run (for example `index`, `admin`, `admin-post`, `edit`, `post`, `options`,
  `plugins`, `users`, `tools`). Every other file under `/wp-admin/` (including `install.php`, `upgrade.php` and anything in
  `includes/`) returns 404. The list is **UNVERIFIED**: it must be checked on staging by walking every admin menu, and a plugin
  screen that needs its own file is added after a test (decision D29). Review round 3 (m2): `media-new`, `privacy-policy-guide`
  and `site-editor` are in the list (**UNVERIFIED** that each exists in the pinned core and theme: check on staging, S5).
  `setup-config` is removed: the setup screen must never run on a configured site. `wp-mail`, `wp-signup`,
  `wp-activate`, `wp-trackback`, `wp-comments-post`, `wp-blog-header`, `wp-load`, `wp-settings`, `wp-links-opml`, `install`
  and `upgrade` return 404. Any other `*.php` returns 404 from a catch-all regex, so an unlisted PHP file is never served as
  source. Regex locations beat the plain `/` prefix, so the static `try_files` never sees it. (Comments stay disabled, so
  `wp-comments-post.php` is not needed: UNVERIFIED with the owner.)
- **Root tooling denied.** Root-level `*.sh`, `*.sql`, `*.bak`, `*.orig`, `*.env`, `*.ini`, `*.log`, `*.lock`, `*.yml`,
  `*.yaml`, `*.tar`, `*.gz`, `*.zip`, `*.bz2`, `*.md` return 404. (The public tree has none of these today; checked on the
  production branch, the root `public/` listing.)
- **`/wp-admin/admin-ajax.php` and `/wp-json/`** have their own rate-limit zones (section 6.5), so a flood of logged-out
  requests is slowed at the edge, not only in WordPress.
- **PHP:** `fastcgi_pass unix:/run/php/ttl-wp-fpm.sock` (the `ttl-wp` pool). Every PHP location sets `SCRIPT_FILENAME` from
  `$realpath_root` (the resolved release directory), not from `$document_root`. The `try_files $uri =404` rule stays before
  PHP, so `/index.php/x` cannot run. The FastCGI convention is written at the top of `nginx/ttl-wp.conf`. **UNVERIFIED:**
  the nginx version on the server supports `$realpath_root` (`nginx -V`; it exists in current builds).
- **TLS listener syntax.** `listen 443 ssl http2;` is used (accepted on nginx 1.24, the Ubuntu 24.04 default, **UNVERIFIED**
  on the server). On nginx 1.25.1 or later, `listen 443 ssl;` plus `http2 on;` is the current form.
- **Body limits.** The site default is 8m (wp-admin media uploads). `/api/booking/` is 64k. The live vhost value of the
  booking route before the cutover is **UNVERIFIED** (the local reference config uses 64k; the old live value must be read
  from `nginx -T` and compared, because a smaller limit on the new route would reject a form that passed before).
- **No `/wp-json/wp/v2/users`, feed or author leak in nginx.** The ttl-core plugin blocks those (`routing.php`,
  `cleanup.php`, `rest_endpoints`). The checklist tests them.

### 6.2 `/notepad/` snippet change (OWNER, on the server, before enabling the WordPress vhost)
`/etc/nginx/snippets/notepad.conf` must use a prefix that wins over the static regex:
```nginx
location ^~ /notepad/ { ... }     # was: location /notepad/ { ... }
```
Test at step M6 (the static vhost is still live) and again at step C12: an asset of the notepad app (`.js`, `.svg`) must return the
notepad app's 200, not a 404 from `try_files`. The other app is `/notepad/` with one p. The site's own pages are
`/notipad/privacy/` and `/notipad/support/` (two p). Do not "correct" one into the other.

### 6.3 Headers and CSP
- `nginx/snippets/ttl-wp-headers-front.conf`: HSTS one year **without includeSubDomains** (crm., mail., pharmacore., shop.
  share the box and are not all verified on HTTPS), nosniff, X-Frame-Options DENY, a referrer policy, a permissions policy,
  and the public CSP. The public CSP keeps the current allowances (`'unsafe-inline'` scripts for the GTM snippet and the
  JSON-LD blocks, the GA and GTM endpoints in `connect-src`, `frame-src 'none'`). It adds `style-src 'self' 'unsafe-inline'`
  and `img-src 'self' data: https:` because WordPress and the theme need them; **UNVERIFIED** until the browser console
  shows no CSP errors on staging.
- `nginx/snippets/ttl-wp-headers-admin.conf`: a stricter CSP for wp-admin and wp-login (`'self'` plus inline script and
  style for core, gravatar images, no GTM, no `'unsafe-eval'`). Add `'unsafe-eval'` only if a core or plugin script is
  blocked on staging. **Frame policy for admin is SAMEORIGIN, not DENY** (`X-Frame-Options` and `frame-ancestors 'self'`):
  WordPress shows its "session expired" re-login dialog in a same-origin iframe, and DENY breaks it. Public pages stay DENY.
  A location that sets `add_header` does not inherit the server-level headers, so each admin or static location includes
  the snippet again. All header lines use `always`, so 4xx and 5xx responses keep them too.
- **Every CSP line here is a draft. UNVERIFIED** until a browser test on staging (console open; accept and decline
  consent; submit the booking form; open the CRM pages and the session-expired dialog) shows no blocked source. Each
  allowance is written down with the reason. `'unsafe-inline'` for scripts stays until the GTM setup is changed.
- The current snippet is `trustedtechleader-headers.conf` (not in the repo). Compare the two before enabling, and keep the
  new one in sync with any change to the Next `public/_headers` file (which nginx does not read).

### 6.4 Caching
- Static files (css, js, fonts, images, `ico`, video) under the static regex: 30 days, as now for most assets.
- `/assets/`, `/media/`, `/video-assets/`: 7 days, the same as the current `/assets/` rule.
- WordPress HTML: WordPress sends its own cache headers. No nginx cache. A page cache plugin is not part of this plan
  (decision for later, section 14).
- Versioned enqueues (`?ver=`) would allow longer caching later; that is a follow-up, not part of cutover.

### 6.5 Rate limits (`nginx/conf.d/ttl-wp-limits.conf`, http context)
- `ttl_login`: 10 requests per minute per IP, burst 5, on `wp-login.php`.
- `ttlb_api`: 20 requests per second per IP, burst 40, on `/api/booking/`. Generous, because the widgets poll.
- `ttl_book`: already in `ttl-booking-limit.conf`. **Do not delete that file** during the retirement: the WordPress vhost
  uses the zone. The CRM vhost used it too.
- `ttl_ajax`: 30 requests per second per IP, burst 20, on `/wp-admin/admin-ajax.php` (used by logged-out widgets too).
- `ttl_rest`: 30 requests per second per IP, burst 30, on `/wp-json/`.
- `ttl_rest_qs`: the same rate for `?rest_route=` (the REST API without pretty permalinks). Keyed by client address only when
  the query string carries `rest_route`; an empty key is not limited, so ordinary requests are untouched.
- `ttl_https_loopback`: a `map` on `$server_port` that sets HTTPS for the 8080 loopback listener only (section 6.1).
- **All rates are starting points, not measured.** Read the error log for "limiting requests" for a week after the cutover
  before calling the numbers final. Keys are client addresses: if a CDN or proxy is ever put in front, set real-IP first.
- Status code: the zones use nginx's default 503 on rejection, as the current vhost does. Changing it to 429 would change
  the booking contract, so it is left alone (decision for later).

### 6.6 Staging: `nginx/ttl-wp-staging.conf` (complete, NOT enabled)
Localhost only (`127.0.0.1:8081`), plain http, same locations as production minus TLS, the notepad snippet and the
8080 trick (the health route is simply open on loopback). See section 7.

### 6.7 Testing procedure (`nginx -t` and the tests that matter)
```bash
# On the server, with the files in place but NOT enabled:
nginx -v                                       # version: decides the http2 syntax (6.1)
sudo nginx -t                                  # must print: syntax is ok / test is successful
#  nginx -t only parses sites-enabled and conf.d. It does NOT parse sites-available. Read the staged file with a
#  tool, not nginx -t:  sudo nginx -T | grep -n 'ttl-wp'   after enabling, or diff the file against this repo.
sudo nginx -T | grep -n 'realpath_root' | head -3   # the directive is in use after enabling
# Before M6 and again before C10 (read only):
sudo nginx -T | grep -n 'notepad.conf'          # shows which snippet the live vhost includes
sudo nginx -T | grep -n 'acme-challenge'        # the certbot block that must be copied into the new port-80 block (C10 gate)
# Enable only the staging vhost for the first test (no DNS, no public port):
sudo ln -s /etc/nginx/sites-available/ttl-wp-staging.conf /etc/nginx/sites-enabled/ttl-wp-staging.conf
sudo nginx -t && sudo systemctl reload nginx
curl -sI http://127.0.0.1:8081/ | head -1      # 200 once a staging release exists
```
The production vhost is tested the same way, but only at cutover (checklist step C10). Tests that must pass on staging
before the cutover (all through the tunnel or from the host): `/notepad/` assets, `/notipad/privacy/`, `/api/booking/config`
returns JSON, `/api/booking/health` is 404 on 443 and 200 on 8080, `/wp-admin/` redirects to login, `/wp-login.php` works,
an uploads `.php` is 404, `wp-config.php` is 404, `/xmlrpc.php` is 404, a theme `.php` is 404, `/wp-content/themes/ttl/style.css` is 200.

---

## 7. Staging strategy (no DNS changes)

Options:
1. **SSH tunnel to a localhost-only vhost (recommended now).** `ttl-wp-staging.conf` on `127.0.0.1:8081`. The owner runs
   `ssh -L 8081:127.0.0.1:8081 <host-alias>` and opens `http://127.0.0.1:8081/`. Needs no DNS, no certificate, no public
   port, and no change to the shared box. Caveats: WP_HOME is `http://127.0.0.1:8081` (so every link and asset URL on
   staging points there), `FORCE_SSL_ADMIN` is off, and the Host header of health checks must match WP_HOME.
2. **Staging hostname** (for example `staging.trustedtechleader.com`). Needs an owner-added DNS A record (**OWNER: DNS**),
   a certbot certificate, a vhost, basic auth, and noindex. More moving parts and a public surface on a box that already
   serves five hostnames. Choose it only if a reviewer outside the owner must see staging.

**Recommendation: option 1.** Revisit option 2 if a second reviewer is needed. The staging vhost must not be publicly
indexed in either case: the staging DB sets "Discourage search engines" in Settings > Reading, and option 2 also needs basic
auth.

Staging rules (enforced in the code):
- Own DB (`ttl_wp_staging`), own user, own salts, own `wp-config.php`. It never shares the live database or uploads.
- `WP_ENVIRONMENT_TYPE` is `staging`. The `ttl-staging-guard.php` mu-plugin is installed only on staging and blocks all
  outgoing mail (`pre_wp_mail`). The ttl-booking plugin's mail capture is off on staging because it is only on for
  `local` and `development`.
- No cron on staging (`/etc/cron.d/ttl-wp` runs live only).
- The Slack webhook and the Turnstile secret must stay empty on staging (**OWNER** checks in the staging admin).

**URL handling at cutover:** the live database is built from its own import of `content.json` with the production `WP_HOME`.
It is not a copy of the staging database. So no `wp search-replace` is needed. If anyone decides to clone staging into live
instead, the clone must be followed by `wp search-replace 'http://127.0.0.1:8081' 'https://trustedtechleader.com' --dry-run`
first, and the output reviewed. Verify afterwards with `grep -c 127.0.0.1:8081` on a dump of the live DB (must be 0).

---

## 8. First-deploy content import

Source: `wordpress/tools/import/` (`extract.mjs`, `import.php`, `verify.mjs`, `lib.mjs`, `content.json` (committed),
`shells.json`).

Order:
1. **Workstation, from the `legacy/nextjs-static` branch (the Next source is needed here, not on the server):**
   `npm ci && npm run build` (produces `out/`), then `cd tools/import && npm ci && node extract.mjs`. This regenerates
   `content.json`. The result is committed to `production` in the WordPress PR (it is already in the tree).
2. **Copy the importer to the server (read only for ttlwp):** `/var/lib/ttl-wp/import/` with `import.php` and
   `content.json`: directory 0750 root:ttlwp (created by server-provision step 4), files 0640 root:ttlwp. Do not put it in a
   release, and do not put it under `/opt/trustedtechleader` (review round 3, M3: ttlwp has only traverse there). The
   legacy data for the legacy importer goes to `/var/tmp/ttl-legacy-<stamp>/` (checklist C4), not here.
3. **Timezone check:** `wp option get timezone_string` must print `UTC` on each target (see the runbook section 8). The
   feed dates depend on it.
4. **Import, staging first, then live:**
   ```bash
   # run as root; wp runs as ttlwp because wp-config.php is root:ttlwp 0640
   sudo -u ttlwp /usr/bin/php /usr/local/bin/wp --path=/var/www/ttl-releases/staging/<sha12> \
     eval-file /var/lib/ttl-wp/import/import.php /var/lib/ttl-wp/import/content.json dry-run
   sudo -u ttlwp /usr/bin/php /usr/local/bin/wp --path=/var/www/ttl-releases/staging/<sha12> \
     eval-file /var/lib/ttl-wp/import/import.php /var/lib/ttl-wp/import/content.json
   ```
   Read the dry run first. The default run skips any post an editor changed in wp-admin. Use the `overwrite` argument only
   when the file is the truth for every page. Require `errors=0`, and run it a second time: it must report no changes.
   **Precondition (M2):** WordPress is installed (section 4.5, owner `core install`) and the `ttl-core` and `ttl-booking`
   plugins are active on that target, so the post types and rewrite rules exist before the first post is written. Run
   `ttl-wp-maint <target> check` first; it must print "core: installed" and the DB check must pass.
5. **Verify:** `node tools/import/verify.mjs http://127.0.0.1:8081` through the tunnel for staging, and the production URL
   after the cutover. **UNVERIFIED:** the page count. The brief says 95 URLs and the runbook says 94/94 at the time of
   writing. Use the count `verify.mjs` reports on the release, and record it.

The import is an owner-run, reviewed step. `deploy.sh` never imports.

---

## 9. Data migration (legacy Node data to WordPress)

Data: `/var/lib/ttl-booking` on the server (`bookings.json`, `leads.json`, and other small files). It holds personal data.

- Importers: `wp ttlb import-legacy bookings <dir> [--dry-run]` (bookings, with token hash and reminder flags kept) and
  `wp ttlb import-legacy leads <dir> [--dry-run]` (CRM leads). Both are idempotent (existing ids are skipped). Records are
  validated, and reports contain counts and reason codes, never values.
- **Read-only handling:**
  1. Record the SHA-256 of every legacy file (`sha256sum /var/lib/ttl-booking/*.json`), with the time.
  2. Copy (never move) the files into a root-owned temp directory, `/var/tmp/ttl-legacy-<stamp>/`, mode 0750 root:ttlwp,
     files 0440 root:ttlwp, with `cp -p`.
  3. Run the importers against the copies only. Check the originals' SHA-256 again: unchanged.
  4. Delete the temp directory after the last import (it holds personal data).
- **Order:** staging rehearsal first, then production in the window. Dry run, then the real run, then a second real run that
  must change nothing. **Staging gets synthetic data only.** No live customer record is copied to staging (S9): the staging
  rehearsal uses the fixtures under `plugins/ttl-booking/tests/fixtures/` (example.invalid addresses) or a staging snapshot
  that was itself made from synthetic data.
- **Rollback of the import:** take `ttl-wp-backup live` immediately before the real run. A failed import is undone with
  `sudo /usr/local/sbin/ttl-wp-rollback --restore-db live <backup-set-dir> --i-understand-this-replaces-the-database`
  (root only; the installed copy, not the repo file), which takes a fresh backup first and checks SHA256SUMS. The legacy
  files are untouched either way.
- **Reminder flags:** the imported reminder flags stop the WordPress reminders from re-sending messages the Node service
  already sent. That only holds if the Node service has stopped before the final export (checklist step C3) and if the
  Apps Script reminders are disabled (risk R10).

---

## 10. Cron, backups, monitoring

### 10.1 WordPress cron
- `DISABLE_WP_CRON` is true. `/etc/cron.d/ttl-wp` runs `ttl-wp-maint live cron-due` every minute as `ttlwp`, with a guard
  that does nothing until `/opt/trustedtechleader/CUTOVER_DONE` exists. **Overlap guard (M11):** the line is wrapped in
  `flock -n /run/lock/ttl-wp-cron.lock`, so a slow run skips the next minute instead of piling up. **UNVERIFIED:** that
  `/run/lock` is writable by `ttlwp` on Ubuntu 24.04 (it is normally a 1777 directory; check with `ls -ld /run/lock`). The ttl-booking reminder hook is registered every
  five minutes by the plugin and runs inside that minute-by-minute event list.
- **Deviation:** the runbook suggested a systemd timer every five minutes. The brief asked for a system cron every minute.
  The cron file was chosen. The reminder job already runs on its own five-minute schedule.
- Check: `sudo -u ttlwp ... wp cron event list --due-now` shows no growing backlog; `/var/log/ttl-wp/cron.log` has no errors.

### 10.2 Backups (`backup.sh`, installed root-only as `/usr/local/sbin/ttl-wp-backup`)
- Runs before every live deploy (`deploy.sh` calls `sudo ttl-wp-backup live`). A daily run needs a root cron entry or
  systemd timer that this repo does not create (**OWNER**).
- Content: `mariadb-dump --single-transaction --routines --triggers --events` (root unix socket, no password handling),
  `uploads.tar.gz`, a copy of `wp-config.php` (**salts and TTLB_KEY**), and `SHA256SUMS`. Directories 0700, files 0600.
- Retention: 14 days by default (`RETAIN_DAYS`). Refuses to run with less than 2 GB free.
- **OWNER decisions:** an off-server copy (the box is the only copy today; R17), encryption of that copy, and who holds the
  offline copy of `wp-config.php` salts and `TTLB_KEY` (a password manager is suitable). Without them, a lost server means
  lost secrets and lost bookings.
- Locking (review fix): `backup.sh` and `rollback.sh` take `/run/lock/ttl-wp-backup.lock` and `.rollback.lock`, so two runs
  cannot overlap. `deploy.sh` holds `/opt/trustedtechleader/.deploy.lock` for the whole run (fd 9, closed for children).
- Restore test (checklist S9): restore a backup into `ttl_wp_staging` once before the cutover. The source must be a
  **staging** backup made from synthetic data, or the live backup restored into staging **after** the owner has approved
  copying live personal data to the staging host (decision D23; default is no). Never copy live personal data to staging
  silently.
- Deploy logs: `/opt/trustedtechleader/logs/deploy-*.log` and `stub-*.log` grow with every run. Rotate them with
  `/etc/logrotate.d/ttl-wp-deploy` (weekly, 8 rotations, compress, owner trustedtechleader), installed by
  `server-provision.sh` step 10 (UNVERIFIED that the directory path matches the server).

### 10.3 Monitoring and health checks
- Deploy health (`deploy.sh`): `/`, `/api/booking/config` (JSON) and `/api/booking/health` (`"ok": true`), on loopback, with
  the right Host header. Failure rolls the symlink back.
- Public health (workflow, after the ssh step): `https://trustedtechleader.com/` and `/api/booking/config`. The `/health` 404
  check is added after the cutover only.
- After cutover, for 30 minutes: `tail -f /var/log/nginx/ttl-wp.error.log /var/log/ttl-wp/php-fpm-error.log`, and
  `systemctl status php8.3-fpm mariadb`. Use `journalctl -u php8.3-fpm --since "-30 min"`.
- Recommended, not in this plan's scope: an external uptime check of the home page and `/api/booking/config`.

### 10.4 Security updates (monthly, OWNER; required because automatic updates are off)
`WP_AUTO_UPDATE_CORE` is false (D4) and `DISALLOW_FILE_MODS` is true, so WordPress will not patch itself. The process:
1. Once a month, and on any security advisory for core, ttl-core, ttl-booking or the theme: check the WordPress release
   notes and the advisories for the pinned version. Record the date.
2. A patch release of core: pin it in a PR (version in the server-provision call and in the plan section 4.5), deploy to
   staging (plan S-phase tests, at least S5 and S8), then live through the normal `--live` deploy. The core download is a
   new directory under `/var/www/ttl-wp-core/<ver>`; `current` is switched by server-provision step 6.
3. Plugin and theme changes are code changes in the repo, reviewed through the PR process (section 3.4).
4. Dependency changes on the booking code are reviewed like any other change; there is no automatic upgrade on the server.
5. A missed month is a finding in the change record, not a silent skip.
**UNVERIFIED:** the owner's capacity for a monthly patch cycle. If it is not there, say so in D4 and accept the risk in writing.

---

## 11. Mail

Facts: the SPF record for the domain is `v=spf1 include:zohomail.com mx ip4:185.218.124.79 -all`. The server runs postfix,
dovecot and opendkim. The current booking service sends through a local sendmail (its inventory describes
`EMAIL_TRANSPORT=sendmail`, `SENDMAIL_PATH` default `/usr/sbin/sendmail`). **UNVERIFIED:** that production actually sets
that transport.

What WordPress does: `wp_mail` uses PHP `mail()`, which calls `sendmail_path` (Ubuntu default `/usr/sbin/sendmail -t -i`).
The ttl-booking plugin calls `wp_mail` and adds the text part, the ICS attachment and the Reply-To header.

Checklist (**OWNER decides** items marked D10):
1. **D10: the From address.** Choose a real mailbox on the domain (for example a no-reply or a booking address). The default
   `wordpress@trustedtechleader.com` is not what the owner wants to show visitors. Set it with a `wp_mail_from` filter in a
   must-use plugin, not in the repo.
2. **Alignment.** The From domain must match the DKIM `d=` domain and the envelope sender. PHPMailer sets the envelope
   sender (`-f`) from the From address. **UNVERIFIED** until a test message's headers show `smtp.mailfrom` and `header.d` both
   on trustedtechleader.com.
3. **SPF.** The server IP 185.218.124.79 is listed, so mail sent from this host passes SPF. **UNVERIFIED:** that the IP is
   this host (`dig +short A <host>` and `ip -4 addr`). The `-all` ending means any other sender fails.
4. **DKIM.** opendkim must sign mail that is submitted locally by sendmail. Check `postconf non_smtpd_milters` includes the
   opendkim socket. **UNVERIFIED.** Without it, mail from PHP is unsigned.
5. **DMARC.** **UNVERIFIED:** whether a DMARC record exists. The owner decides the policy (none, quarantine, reject).
6. **Port 25.** **UNVERIFIED:** outbound 25 is open on this provider. A test message to a mailbox outside the domain settles it.
7. **Test before the cutover, on staging with the mail block turned off for one message only** (**OWNER** decides; the block
   is in the mu-plugin): the owner's mailbox receives a test, and the headers show `Authentication-Results: spf=pass dkim=pass`.
8. **Staging never sends.** Enforced by the mu-plugin.

---

## 12. Risks (likelihood L, impact I: low / medium / high)

| ID | Risk | L | I | Mitigation / status |
| --- | --- | --- | --- | --- |
| R1 | **Layout lands on `production` while the old `deploy.sh` still runs.** `git reset --hard origin/production` deletes `/opt/trustedtechleader/repo/booking-server` (the Node service's WorkingDirectory). `npm ci` then fails, and the booking API breaks on the next restart. | high if unmitigated | high | Mitigated by design: the legacy checkout is `legacy-repo`, pinned to `legacy/nextjs-static`, and the new `wp-repo` is separate. Checklist phase M (steps M1 to M7) must be finished before the merge; M7 is the merge itself. Freeze during the migration. |
| R2 | CSP blocks GTM, JSON-LD, or WordPress inline scripts and styles. | medium | medium | Staging browser test (console clean on /, a case study, a service page, an admin page) before cutover. |
| R3 | WordPress hits the 128M default under load or during imports. | medium | medium | ttl-wp pool at 256M; CLI ini 256M; `WP_MEMORY_LIMIT` 256M. |
| R4 | Plugin and core updates. Admin updates are blocked (`DISALLOW_FILE_MODS`), so updates are releases. Core auto-update is off (D4). | medium | medium | Pinned core per release; plugin changes through git and staging. Owner tracks WordPress security releases. |
| R5 | **wp-admin exposure and brute force.** WordPress has no login rate limit. | high | high | `ttl_login` zone (10/min); `FORCE_SSL_ADMIN`; no `xmlrpc`; `DISALLOW_FILE_EDIT`. Decide on 2FA (D9): a plugin or an nginx IP allowlist for `/wp-admin` and `/wp-login.php`. Use a strong admin login with a display name that is not the login name. |
| R6 | **Deploy user abused.** The deploy user can change the release code, which runs as `ttlwp` and can read the DB password. | medium | high | Root-owned wrappers; narrow sudo (no shell, no root `cp`, `rsync` or `tee`). The SSH key can be restricted with `command=` in `authorized_keys` (D18), which keeps the key from opening a shell. The residual risk (a stolen deploy key means code execution as the web user) is inherent to git-based deploys and is accepted by the owner. |
| R7 | DB credentials handling (env files, wp-config, dumps). | low | high | `db.env` root-only; `wp-config.php` `root:ttlwp 0640`; dumps 0600 in a 0700 root directory; staging uses its own user. |
| R8 | **Salts and `TTLB_KEY` lost** (backup or server loss). Stored secrets become unreadable; the Turnstile secret and the Slack URL must be re-entered. | low | medium | Offline copy of `wp-config.php` secrets in the owner's password manager (OWNER). Never rotate salts without a plan (`ttlb-core.md`). |
| R9 | **Double reminders:** the Node service and WordPress both email the same visitors. | medium | high | Node stopped at C3 (`systemctl stop ttl-booking`) before the final export; imported reminder flags; cron guard until `CUTOVER_DONE`. |
| R10 | **Apps Script reminders** (Google side) still send after the cutover. | medium | high | **OWNER:** confirm the Apps Script triggers are disabled. The plugin replaces them (`phase2-contract.md`). UNVERIFIED. |
| R11 | Mail deliverability (SPF alignment, DKIM not applied to local submissions, port 25). | medium | medium | Section 11 checks, run before the cutover. |
| R12 | SEO: URL changes, `/f/` 404s, sitemap and robots differences. | medium | medium | Static `sitemap.xml`, `robots.txt`, `llms.txt` are copied, not generated; ttl-core turns off the core sitemap. Checklist compares 95 URLs and redirects. |
| R13 | Import errors (duplicate posts, timezone-dependent dates). | low | medium | Dry run, `errors=0`, second run changes nothing, `timezone_string` UTC. |
| R14 | nginx location precedence (notepad, api, static, wp-admin). | medium | high | `^~` where required, `.php` regex before the general rule, tests in section 6.7 and checklist step C12. |
| R15 | Health route leaks integrations (`/api/booking/health` public). | medium | low | 404 unless port 8080 (checklist test). |
| R16 | Static folder missing from the repo after the root move (`public/`). | medium | high | `deploy.sh` refuses to build without `public/robots.txt`, `sitemap.xml`, `assets/`, `media/`, `case-studies/`, `notipad/`, and so on. Decision D2. |
| R17 | Single copy of backups on the same box. | high | high | Off-server copy (OWNER, D11). |
| R18 | Unknown PHP runtime issues (`open_basedir`, `mail()`, extensions). | medium | medium | Staging run of the whole checklist; `open_basedir` is listed as UNVERIFIED in the pool file. |
| R19 | Other PHP sites on the www-data pool could read `wp-config.php`. | high if shared uid | high | Avoided: WordPress runs as `ttlwp` (D5). |
| R20 | Resource contention on 8 GB (pm.max_children 12 at 256M; postgres, redis, Node, mail on the same box). | low | medium | Watch `free -h` during the first 30 minutes; lower `pm.max_children` if swap is used. |
| R21 | Rollback after a DB migration: the old release may not run on the new schema. | low | high | Migrations must be additive; `update-db` runs before the switch; restore from backup only with owner approval. |
| R22 | Certbot renewal breaks when the vhost changes. | low | high | Keep the ACME location in the port-80 block; check `certbot renew --dry-run` on the new vhost (checklist). |
| R23 | WordPress cron not running, so reminders are late. | medium | medium | `/etc/cron.d/ttl-wp`; checklist step C14 and the first-30-minutes watch. |
| R24 | The old site is frozen on the legacy branch until cutover, so content changes to it must go to that branch. | high | low | Decision D1 announced to the owner; the stub deploys from `legacy/nextjs-static`. |
| R25 | `wordpress/.env` or other secrets committed. | low | high | `.gitignore` (checked), `ci.yml` secret check, `deploy.sh` refuses tracked forbidden files. |
| R26 | The CRM at `crm.trustedtechleader.com` is down from C3 until it is retired or rolled back (it was served by the Node booking service). | high | medium | Gate G6 (checklist): owner accepts the window in writing (D26), or the CRM stays on the legacy path longer. WordPress CRM screens are the replacement. |
| R27 | `ttl-booking` (Node) restarts during the WordPress window (a deploy, a reboot or `systemctl restart` in a rollback) and answers beside WordPress. | medium | medium | Phase C3 disables the unit (`systemctl disable --now ttl-booking`, M6). Rollback R2 re-enables it deliberately. The stub never restarts it after CUTOVER_DONE. |
| R28 | A deploy runs during the cutover window (a push to `production`). | medium | high | HOLD flag (checklist "Flags") from before C3 until the end of the rollback window. `deploy.sh` and the stub refuse with exit 75. Freeze announced to the team. |
| R29 | The deploy user can run arbitrary PHP as `ttlwp` through the release tree (see the sudoers header), and so read the live DB password. | low (needs deploy access) | high | Accepted for now (D20). Root-owned releases are the follow-up. |
| R30 | `/f/<slug>` returns 404 after cutover because the built form client is not in the release. | medium | medium | Gate G8 (D25): decide, then either ship `public/f/index.html` or delete the vhost block. |
| R31 | A certificate renewal fails silently after the vhost switch because the ACME location was not copied. | medium | high | Gate C10: copy the exact block from the current vhost, then `certbot renew --dry-run` on the server after the switch. |

---

## 13. Go / no-go

Full checklist in `cutover-checklist.md`. The gates, in short:
- **Before the migration (M phase):** owner approves decisions D1 to D26 (the blocking ones are listed in checklist G1); facts in section 1.1 read
  from the server; deploy script copied as `deploy.sh.pre-wp`; backups taken.
- **Before the first merge to `production`:** legacy checkout in place and `ttl-booking` healthy from its new path; stub
  installed; the workflow run that follows shows the legacy build and booking health.
- **Before the staging test:** sudoers installed and `visudo -c` passes; staging vhost tested with `nginx -t`.
- **Before the cutover:** staging passes the full checklist; the live release is prepared (`--cutover-prepare`); a fresh
  backup exists; the rollback steps were run once on staging; owner has signed the go decision and named the rollback owner.
- **Gates added in the review fix (all must be recorded as done before the step they guard):**
  - **G6 (CRM):** owner accepts in writing that `crm.trustedtechleader.com` is down from C3 until retirement or rollback (D26).
    Without that acceptance, C3 does not start.
  - **G8 (`/f/<slug>`):** D25 decided. Either `public/f/index.html` is in the release or the vhost block is deleted.
  - **C10 (ACME):** the certbot block is copied from the current vhost into the new port-80 block, and the path is confirmed.
  - **HOLD:** `/opt/trustedtechleader/HOLD` exists before M3 and is removed only at the end of the rollback window (flags table
    in `cutover-checklist.md`).
  - **Notepad (M6):** `sudo nginx -T | grep -n notepad.conf` read before M6, and again before C10.
  - **Merge freeze (M1 to M7):** no merges to `production`. The flag `HOLD` only works after the stub is installed (M5).
  - **Checkout advance (M10):** the WordPress checkout is advanced, its `deploy/` diff reviewed, and the root copies installed
    with `--expect-commit`, before the first staging deploy (S2). Deploys fail on purpose until then.

---

## 14. Retirement (a separate, later step; owner approval required)

Only after the WordPress site has run cleanly for an agreed period (**OWNER: D16**, proposed 14 days):
1. Stop and disable `ttl-booking` (it has been stopped since cutover; confirm the data directory is intact first).
2. Remove the crm vhost (`crm.trustedtechleader.com`, which proxies `/crm/` to 127.0.0.1:9300). It is replaced by the WordPress
   admin (`wordpress/docs/phase2-contract.md`, "Admin UI"). Do not delete the `ttl_book` zone file (section 6.5).
   **Not applied by this plan (owner proposal only):** the WordPress CRM screens (`ttl-booking`, "Leads") are the
   replacement, and the crm hostname could redirect to `https://trustedtechleader.com/wp-admin/admin.php?page=ttlb-leads` after
   the owner confirms that page works for the team (UNVERIFIED on staging). Until then the hostname has no service (R26, G6).
3. Remove the `/f/` rewrite and the `/assets/` static rule from any copy of the old vhost. The old vhost file is archived,
   not deleted.
4. Archive `/var/www/trustedtechleader.com` (rename it, do not delete for the first month) and the legacy checkout.
5. Remove `/opt/trustedtechleader/legacy-repo`, the `CUTOVER_DONE`-gated legacy branch of the stub (replace the stub with the
   plain `exec` of `deploy.sh`), and the drop-in for `ttl-booking`.
6. Drop the old `booking-server` data only after a final backup. Data in `/var/lib/ttl-booking` is never deleted by any
   script here.

Irreversible after retirement: deleting the static folder, the legacy checkout, the Node data, or the old vhost file.
Reversible: stopping and disabling services, removing a symlink in sites-enabled.

---

## 15. Owner approvals and irreversible steps

Every item needs an explicit owner approval. Nothing below is run by the coordinator without it.

| Step | Approval needed | Reversible? |
| --- | --- | --- |
| Create `legacy/nextjs-static` and push it | yes (branch on GitHub) | yes (delete the branch; history stays) |
| Merge `feat/wp-root-layout` into `production` | yes (PR review) | yes (revert PR or `rollback.sh`) |
| Migration steps 3 to 6 (move checkout, drop-in, restart ttl-booking) | yes | yes (documented rollback) |
| `server-provision.sh --i-have-owner-approval` (installs MariaDB and PHP config) | yes | mostly (remove packages; drop the DB) |
| Install `sudoers/ttl-wp-deploy.sudoers` | yes | yes (remove the file) |
| Enable the staging vhost | yes | yes |
| `deploy.sh --cutover-prepare` (migrates the EMPTY live DB, builds the live release) | yes | yes (drop the live DB before import) |
| Legacy import into live DB | yes | yes via `--restore-db` from the backup taken just before |
| Content import into live DB | yes | yes via `--restore-db` |
| Enable production vhost, disable the static vhost | yes | yes (symlink back, nginx reload) |
| Stop `ttl-booking` (booking writes stop) | yes | yes (start it again; note the rollback) |
| Create `CUTOVER_DONE` (enables live cron and live deploys) | yes | yes (checklist R0: remove it first, with HOLD set, and wait for the cron lock) |
| Disable Apps Script reminders (Google side) | yes | yes (re-enable) |
| Send test mail to external addresses | yes | n/a (mail is sent) |
| Retirement steps 1 to 6 | yes | steps 1 to 3 reversible; 4 to 6 largely irreversible |
| Off-server backup destination and encryption | yes | n/a |

Irreversible in practice: any email sent to a customer (reminders, confirmations) cannot be unsent; the live DB changes made
by visitors after the cutover (bookings, leads) are lost by a rollback unless exported first; deleting the static site,
the legacy checkout or the old data.

---

## 16. Corrections to the existing runbook (`wordpress/docs/production-runbook.md`)

- Section 9 (`git reset --ff-only`): not a valid command. Replaced by a fast-forward merge in a deploy-only checkout.
- Section 3 and 5 (`/var/www/ttl-wp/public`, rsync of theme and plugins into the web root): replaced by release directories
  and a `current` symlink (section 5 here). The rsync `--delete` warning there still applies to any remaining tooling.
- Section 4 and 2 (`/etc/ttl-wordpress`, `DB_HOST` and `wp-config.php` with `ABSPATH` logic): replaced by `/etc/ttl-wp`
  and the template in section 4.6.
- Section 6 (`fastcgi_pass unix:<PHP_FPM_SOCKET>`): the socket is the ttl-wp pool socket, not the shared www-data socket.
- Section 6 (`/f/` rewrite kept until phase 2): removed. Hosted forms are dropped.
- Section 6 and 12 (`/api/booking/health` public check with 404 "through nginx"): kept, with the loopback listener and
  `$server_port` test that the runbook did not spell out.
- Section 9 (systemd timer every 5 minutes for WP cron): replaced by `/etc/cron.d/ttl-wp` every minute (brief).
- Section 10 (`mariadb-dump` to `/var/backups/ttl-wp/<date>.sql.gz`): replaced by `backup.sh` (root, checksums, retention).
- Section 12 (`sudo -u www-data` for wp-cli): wp-cli runs as `ttlwp`.
- Section 12 (`verify.mjs` 94/94): the brief says 95 URLs. Count from the release.

---

## 17. Decisions the owner must make (blocking ones first)

| ID | Decision | Default in this plan |
| --- | --- | --- |
| D1 | Old site source during the migration: pinned to `legacy/nextjs-static` (chosen), or keep following `production` (impossible after the merge) | pinned to the backup branch; content changes to the old site go to that branch until cutover |
| D2 | Static files (`public/`): keep a copy at the repo root (needed by `deploy.sh`) | keep `public/` (without `CNAME` and `_headers`) at the root |
| D3 | Staging access: localhost tunnel (recommended) or a staging hostname (DNS, certificate, basic auth) | localhost tunnel |
| D4 | `WP_AUTO_UPDATE_CORE`: the brief said `minor`; the plan sets `false` (reason in section 4.6) | `false` |
| D5 | Dedicated pool and uid `ttlwp` instead of the www-data pool (section 4.3) | dedicated |
| D6 | Template for `wp-config.php` instead of `wp config create` (section 4.4) | template |
| D7 | Env files `root:root 0600` instead of `root:www-data 0640` (section 4.2) | root-only |
| D8 | Release directories per target (section 4.4) | per target |
| D9 | wp-admin protection: 2FA plugin, nginx IP allowlist for `/wp-admin` and `/wp-login.php`, or both | rate limit only, until decided |
| D10 | Mail From address and mailbox, and whether to use the existing postfix path (section 11) | From to be chosen; postfix |
| D11 | Off-server backup destination and encryption | none yet (blocks the cutover) |
| D12 | GitHub branch protection on `production` and the `production` environment reviewers | recommended: both |
| D13 | Stopping `ttl-booking` (R9) and disabling Apps Script reminders (R10): timing | stop at C3 of the window |
| D14 | Cookie consent (`consent.js`) and GTM: does the WordPress site keep the current consent behaviour exactly, and does the owner want to test it | keep; owner to test on staging |
| D15 | Who holds go/no-go and rollback decisions, and the change window | owner names them |
| D16 | Retirement timing and how long the static folder and the old vhost are kept | 14 days, then archive |
| D17 | Whether `/wp-json/oembed` and the other REST endpoints stay open (ttl-core currently blocks users and oEmbed author data) | keep ttl-core as it is |
| D18 | SSH forced command for the deploy key (`command="..."` in `authorized_keys`) | recommended, owner applies |
| D19 | Whether `pharmacore.` or `shop.` use the www-data pool (affects D5 only if they do not) | check before cutover |
| D20 | The deploy user builds releases that the `ttlwp` maintenance path then executes. Accept that (write access to a release is arbitrary PHP as `ttlwp`, so live DB password), or build as root and make releases read-only to `trustedtechleader` | accepted for now (sudoers header); root-side build is the follow-up |
| D21 | Base of the layout move and the state of `main`: 7 production commits are not on `main` (section 3.3) | base on `origin/production`; owner decides how `main` catches up |
| D22 | No global PHP settings: every WordPress PHP setting stays in the pool; CLI passes `-d memory_limit` (section 4.3) | pool only |
| D23 | Copying live personal data to the staging host for a rehearsal (section 10.2) | no; synthetic data only |
| D24 | Host key for the deploy workflow: trust on first use until `DEPLOY_KNOWN_HOSTS` is set (github/deploy-production.yml) | TOFU warning stays until the owner sets the secret |
| D25 | `/f/<slug>` hosted form client: retire (delete the vhost block) or keep (ship `public/f/index.html`) (section 6.1, gate G8) | owner decides before C10 |
| D26 | CRM at `crm.trustedtechleader.com`: dead from C3 until retirement or rollback (section 14, gate G6) | owner accepts the outage window in writing, or keeps the CRM on the legacy path longer |
| D27 | Root installs from an export the deploy user creates with `git archive <commit> deploy`, into `/root/ttl-deploy-<sha>` (section 5.4). Root runs no git and reads no repo file. What remains: the export honours `.git/info/attributes` (export-ignore, export-subst), which the deploy user can write; the hash pins the content, not the author; WP-CLI runs as root from `/` with `--path`, `--skip-plugins`, `--skip-themes` and no config file; core comes from wordpress.org with checksums. Follow-up: archive from a signed tag or a root-owned clone | accepted for now, with the human diff review at M10 |
| D28 | A MySQL/MariaDB server already on the host: abort (default), or `--adopt-existing-db` (create only the database and user, never configure, restart or harden the server) | abort; the owner decides per host after P1 |
| D29 | Who maintains the `/wp-admin/` screen allowlist (nginx): a plugin that adds an admin screen needs a reviewed line in both vhosts | the owner accepts this cost, or allows all of wp-admin PHP and takes the risk in writing |
| D30 | Before the cutover, each push to `production` restarts `ttl-booking` (about 2 seconds of booking downtime), and staging stops auto-deploying after the cutover | owner accepts both in writing |
| D31 | `ttlwp` may traverse `/opt/trustedtechleader` through an ACL (`setfacl -m u:ttlwp:x`, traverse only, no read or listing). It is needed for the `CUTOVER_DONE` checks by cron and maintenance. Alternative: move `CUTOVER_DONE` and `HOLD` to a directory `ttlwp` can reach, and change the cron guard, maint and the stub | accept the ACL (default), or choose the move, before C14 |
| D32 | `rollback.sh --restore-db` refuses unless `HOLD` exists and the backup set is under `/var/backups/ttl-wp/<target>/`. `--force` skips the HOLD check | accept the refusal; `--force` is for the owner only, in writing |

---

## 18. Open items (UNVERIFIED summary)

All items from sections 1.1 and 11, plus:
- `wp core download --skip-content` availability in the pinned WP-CLI version.
- The WP-CLI release URL pattern used by `server-provision.sh`.
- `root@localhost` unix-socket login for `mariadb-dump` and `mariadb` (Ubuntu default; check `mariadb -e 'select current_user()'` as root).
- `php8.3-fpm` `pm.max_children` value against the real RAM use.
- Whether `plugin activate` on an already active plugin exits 0 (the wrapper checks `is-active` first, so it should not matter).
- The `open_basedir` list in the pool file.
- Whether `ttl-booking` `ExecStart` contains the old path (affects the drop-in, section deploy-stub step 4).
- The PHP-FPM handling of a duplicate `fastcgi_param` (the API locations set `SCRIPT_NAME` and `SCRIPT_FILENAME` after
  `fastcgi_params`, as the local `wordpress/nginx/ttl.conf` already does). Test on staging: `/api/booking/config` must return
  JSON, not "No input file specified".
- Whether `/` over plain http on the 8080 listener redirects (the health check expects 200 without a redirect).
- That `php -l` passes on every PHP file in the repo (including `archive/`). PHP is not installed on the workstation, so no
  local lint was run; CI runs it.
- That `bash -n` passes on every script (it does, checked on the workstation), and that `shellcheck` was not available.
- That `nginx -t` passes with the files (nginx is not installed on the workstation; the test is on the server, section 6.7).
- **Not run in this round:** `nginx -t`, `php -l` and `shellcheck` were NOT run. None of the three is installed on the
  workstation. Only `bash -n` was run, on every script (section "Checks run" in the change report).
- The original server-side deploy script (`/opt/trustedtechleader/deploy.sh` as it is today) is not in this repo. The stub's
  legacy steps were written from the workflow and from the owner's description. The owner must diff against
  `deploy.sh.pre-wp` before installing the stub, and carry over PATH, GIT_SSH_COMMAND, extra rsync excludes and npm flags.
- The legacy static root's `.well-known` contents (the `--exclude` in the stub assumes it may exist).
- `MIN_FILES` (50) in the stub is a placeholder for the sanity check on `out/`. Calibrate it on the real build.
- Whether `/f/index.html` exists on the live server today (gate G8).
- The live vhost body limit for `/api/booking/` (the new value 64k is a choice, not a measurement).
- The `opcache` zend extension is loaded in the `ttl-wp` FPM pool; `realpath_cache_ttl` and `opcache` directives accepted.
- `$realpath_root` is available on the server's nginx build (`nginx -V`).
- Whether `php8.3-mysql` installation restarts `php8.3-fpm` (step 1 of server-provision).
- Whether `/run/lock` is writable by `ttlwp` (the cron `flock`).
- Whether the admin CSP and the public CSP break any page (browser test on staging; see 6.3).
- The pinned WP-CLI version accepts the `core install` flags in section 4.5.
- Whether comments stay disabled (`wp-comments-post.php` is blocked on the assumption that they are).
- Whether the public tree has any root-level file that the new deny rules would block (checked against the tracked
  `public/` listing only, not against the server).
- The staging rehearsal of the stub legacy path (checklist M7) is not run. Nothing in this repo has been run on a server.
- The `/wp-admin/` allowlist (nginx) is complete for the admin screens the team uses (checklist S5 walks them).
- `dpkg-query` and `ss -ltn` output on the server: the P1 checks parse what they print (UNVERIFIED on Ubuntu 24.04).
- Review round 3 replaced the `git show`-as-root design. These are UNVERIFIED until run on the server or on staging:
  - `git -C wp-repo archive <sha> deploy | tar -x --no-same-owner` produces the expected tree on the server's git and tar versions.
  - The ACL `setfacl -m u:ttlwp:x /opt/trustedtechleader` works (the filesystem supports ACLs), and `sudo -u ttlwp test -x` then passes (checklist P4).
  - `wp core download` and `verify-checksums` as root with `--skip-plugins --skip-themes` and `WP_CLI_CONFIG_PATH=/dev/null` work with the pinned WP-CLI.
  - `core install --prompt=admin_password` reads a piped line (checklist L1a, S2a).
  - `core is-installed --skip-plugins --skip-themes` gives the same answer as the full load (maint `installed`).
  - The pool failure path (`install_pool` in server-provision step 9) was exercised only with a fake `php-fpm8.3` in a scratch
    directory: the real `php-fpm8.3 -t` on the server is not run.
  - `flock -w 180 /run/lock/ttl-wp-cron.lock true` waits for a running cron job (checklist R0 step 3).
  - The cron wrapper prints a `sub=cron-due` line on every run (checklist C14 check (b), the positive check).
  - `systemctl cat ttl-booking` on the server matches what the drop-in corrects (checklist M3, step 1 decides it).
- Pool-level `realpath_cache_*` and `opcache.*` values take effect (see 4.3).
- Whether `logrotate` `su` plus `maxage` behaves as written on the server's logrotate version (UNVERIFIED).
- `/opt/trustedtechleader` is searchable by `ttlwp`, which the cutover-flag check in `ttl-wp-maint` assumes. If it is not,
  the check fails safe (refuses maintenance on live), which must be tested on staging.
- Whether `mktemp -u` plus `ln -s` plus `mv -T` is atomic on the server's filesystem (it is on a single filesystem, UNVERIFIED).

---

## 19. Dashboard plugin and theme installs (owner decision 2026-12-09)

`DISALLOW_FILE_MODS` is false on live. Releases stay read-only: in each release `wp-content/plugins` and `wp-content/themes`
are symlinks to `/var/www/ttl-wp-shared/<target>/plugins` and `themes` (owner `ttlwp`, group `trustedtechleader`, mode 2775).
Plugins and themes installed from the dashboard are written there and survive deploys.

The repo's own plugins (`ttl-core`, `ttl-booking`) and theme (`ttl`) are built into the release as `wp-content/ttl-plugins/`
and `wp-content/ttl-themes/`. `deploy.sh` (`link_ttl_code`) points links inside the shared folders at the release before the
maintenance steps run, and again on an automatic rollback. `rollback.sh` does the same as root. A release built with the
older layout has no `ttl-plugins` folder and is left alone.

Limits: dashboard-installed code is not in git and not in the DB backup (reinstall from the dashboard). Core updates stay
a deploy matter (the core folder is root-owned). The code editor stays off (`DISALLOW_FILE_EDIT`). A plugin installed from the
dashboard runs with the same rights as the site, so install only plugins you trust.
