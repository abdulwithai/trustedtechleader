# Cutover checklist: WordPress replaces the static Next.js site

Use with `wordpress/docs/deployment-plan.md` (the why, the risks and the decisions). Every box is a yes or a no. A no stops
the step; go to the rollback section for that step. Times are minutes from C0 (the start of the window). Keep a change
record: who ran each step, the time, and the output of each check.

**Status: NOT RUN on any server.** Nothing in this checklist has been executed on a server. Every command is a plan for the
owner or the coordinator. What WAS run, and where:
- `bash -n` on every script in `deploy/` (workstation).
- `nginx -t` by the coordinator in a throwaway **nginx 1.30** container, with the existing `ttl_book` zone defined, on the
  production and staging vhosts and the snippets (with stub upstreams): syntax OK, one `http2` deprecation warning. The
  server runs **nginx 1.24** (Ubuntu 24.04, UNVERIFIED on the server), so the result does not prove 1.24 behaviour.
- The local dry-run of `server-provision.sh` (dummy hash) and the usage paths of the other scripts (workstation).
- Round 3: the pool-failure path of `server-provision.sh` (`install_pool`) was run in a scratch directory with a fake
  `php-fpm8.3` (pass, restore, and no-previous cases). It did not run against a real php-fpm or the real pool.d.
- YAML parse of `ci.yml` and `deploy-production.yml` (workstation).
NOT run: `php -l` (PHP not installed), `shellcheck` (not installed), any test against the server or GitHub.

Conventions: **OWNER** = the owner runs it (sudo or a DNS/GitHub/Google setting). **GIT** = the coordinator runs it, after
the owner approves. `$RELEASE` = `/var/www/ttl-releases/live/<sha12>`, the release that `deploy.sh --cutover-prepare` built.
Installed command names (root-owned, in `/usr/local/sbin`): `ttl-wp-maint`, `ttl-wp-backup`, `ttl-wp-rollback`.
Repo copies (`wordpress/deploy/*.sh`) are never run by hand in the window, except `deploy.sh` and `rollback.sh`, which the
deploy user runs from `/opt/trustedtechleader/wp-repo/deploy/`.

Phases: P (prep), M (migration: one short freeze before the first merge to production), S (staging), L (live preparation),
C (cutover window), R (rollback), V (post-cutover verification), G (go/no-go), X (retirement, later).

## Flags (one table, used by the stub, deploy.sh and this checklist)

All flags live in `/opt/trustedtechleader/`. "Stub" is `/opt/trustedtechleader/deploy.sh` (deploy-stub.sh). "deploy.sh"
is the WordPress script. Exit 75 means "held, nothing deployed"; a red workflow run with exit 75 is intended.

| Flag | Created by | Meaning | Stub | deploy.sh |
| --- | --- | --- | --- | --- |
| `HOLD` | owner, at M1 (and again at C0) | Freeze. No deploy of any kind changes a site. | exits 75 before anything runs | refuses every mode except `--health-only` and `--dry-run` (exit 75) |
| *(none)* | | Before the cutover. | runs the legacy Next.js deploy from `legacy-repo`; then `WP_STAGE_ENABLED` decides on staging | `--stage` only (manual) |
| `WP_STAGE_ENABLED` | owner, at S2 | WordPress staging deploys run after the legacy deploy. | runs `deploy.sh --stage` after legacy | `--stage` |
| `CUTOVER_DONE` | owner, at C14 | Live. The legacy path stops for good. Live cron runs. | `exec deploy.sh` (live mode) | `--live` allowed |

Rules that follow from the table:
- **`HOLD` is only honoured once the stub is installed (M5).** Before M5 it does nothing. From M1 until the stub is
  installed and the rehearsal (M7) is done, the protection is the **merge freeze on `production`** (M1), not the flag.
- `HOLD` is removed only by the owner, at M7 (after the rehearsal) and at C16 (after the 30-minute watch). It is also
  removed in a rollback when a live deploy is needed.
- While `HOLD` exists, `ttl-booking` may be stopped or started by hand: the flag does not touch the service.
- A push to `production` during any `HOLD` window produces a red run (exit 75). That is the intended freeze.
- **Before the cutover, every push to `production` runs the legacy path, which restarts ttl-booking (about 2 seconds of
  booking downtime per push).** Keep such pushes rare during the migration (review round 2, minor 7).
- **After `CUTOVER_DONE`, pushes no longer deploy staging.** The stub runs the live deploy only. To deploy staging after
  the cutover, run `deploy.sh --stage` by hand.
- `CUTOVER_DONE` is never created while `HOLD` is absent and a deploy is running. Create it inside the window (C14).

---

## G. Go / no-go (before phase M, and again before C0)

- [ ] G1 Decisions D1 to D26 in the plan are answered in writing. Blocking before M: D1, D2, D4, D5, D10, D11, D13, D15, D20, D21, D24.
- [ ] G2 Off-server backup destination exists and one copy is confirmed readable (D11).
- [ ] G3 Owner names the person with the go/no-go call and the person with the rollback call. Both are written here: ________.
- [ ] G4 Staging passed phase S (all boxes), including the browser console test and the mail test.
- [ ] G5 Rollback was rehearsed on staging (S12).
- [ ] G6 **CRM acceptance (D26).** The owner accepts in writing that `crm.trustedtechleader.com` is down from C3 until it is
      retired or rolled back, and names the replacement (the WordPress admin "Leads" screen, UNVERIFIED on staging).
      Written acceptance: ________. Without it, C3 does not start.
- [ ] G7 Window announced to the team and to the booking users, with the expected downtime (about 20 to 30 minutes, because
      booking writes stop at C3). Freeze announced: no pushes to `production` from C0 to C16, rollback included.
- [ ] G8 **`/f/<slug>` decided (D25).** Either `public/f/index.html` is in the repo (shipped in the WordPress PR) or the
      `location ~ ^/f/` block in both vhosts is deleted. Decision: ________.
- [ ] G9 The DB backup from C2 has been checked (`SHA256SUMS` verified) before the import starts.

---

## Export rule (every root install: P4, P5, P9, M3, M10)

Root never runs anything from a tree the deploy user can write, and root never runs git (review round 3, M4). The owner
exports the reviewed commit into a root-only directory and runs every root install from that copy. Paths in the root
copy are relative to its top: `deploy/...`. Nothing else is read from the export.

```bash
SHA=<full 40-character commit>   # P4 and M3: the PR head. M10: the merged commit (git -C wp-repo rev-parse HEAD)
REPO=<checkout that has it>      # P4 and M3: /opt/trustedtechleader/provision-src. M10: /opt/trustedtechleader/wp-repo
sudo install -d -m 0700 -o root -g root /root/ttl-deploy-$SHA
sudo -u trustedtechleader git -C "$REPO" archive "$SHA" deploy | sudo tar -x --no-same-owner -C /root/ttl-deploy-$SHA
sudo chown -R root:root /root/ttl-deploy-$SHA && sudo chmod -R go-w /root/ttl-deploy-$SHA
sudo find /root/ttl-deploy-$SHA ! -type f ! -type d      # must print nothing (no links, FIFOs or devices)
```
Read the export (`sudo find /root/ttl-deploy-$SHA -type f`) before you install from it. The hash pins the content of the
files in the export (what `git archive` produces for that commit). It does not prove who wrote the commit: the review
of the diff does that. Residual risk: `git archive` honours `.git/info/attributes`, which the deploy user can write
(decision D27). Installing from the export: `server-provision.sh` checks that the directory is named `ttl-deploy-<sha>`,
is root-owned and has no group or other write bits.

## P. Preparation (days before; no customer impact)

- [ ] P1 Read-only facts from the plan, section 1.1, written into the change record. Especially: the current vhost
      (`sudo nginx -T > /root/nginx-T-before.txt`, root-only), `systemctl cat ttl-booking`, `postconf -n`,
      `postconf non_smtpd_milters`, `dig +short A trustedtechleader.com`, `ls /etc/php/8.3/fpm/pool.d/`, the old
      `/opt/trustedtechleader/deploy.sh`, `nginx -v`, `git -C /opt/trustedtechleader/repo config --get-all remote.origin.fetch`.
      **Database and listener check (read only):** `dpkg-query -W -f='${Package} ${Status}\n' | grep -E '^(mariadb|mysql)-server'`
      (an "install ok installed" line means a database server already exists: see P4 and D28);
      `sudo ss -ltnp | grep -E ':(3306|8080|8081)\b'` (3306 used by a server you did not expect: stop; 8080 and 8081 must be
      free before the vhosts are enabled).
- [ ] P2 Copy the old deploy script (read-only reference for the stub diff): `sudo -u trustedtechleader cp -a /opt/trustedtechleader/deploy.sh /opt/trustedtechleader/deploy.sh.pre-wp`.
- [ ] P3 Pin the WordPress version (plan section 4.5). Record the version, the WP-CLI release and the SHA-256 of its phar,
      taken from the release page (not from a mirror).
- [ ] P4 **OWNER** which checkout P4 uses. It is NOT `wp-repo` (still Next code until M10). Create a separate clone:
      `sudo -u trustedtechleader git clone <origin-url> /opt/trustedtechleader/provision-src`, check out the **WordPress
      PR head commit** (`git -C .../provision-src checkout <pr-head-sha>`), and export it with the export rule above
      (`SHA=<pr-head-sha>`, `REPO=/opt/trustedtechleader/provision-src`). Then:
      `sudo bash /root/ttl-deploy-$SHA/deploy/server-provision.sh --dry-run --source /root/ttl-deploy-$SHA --wp-version ... --wp-cli-version ... --wp-cli-sha256 ...`
      (review every line), then the real run:
      `sudo bash /root/ttl-deploy-$SHA/deploy/server-provision.sh --wp-version ... --wp-cli-version ... --wp-cli-sha256 ... --source /root/ttl-deploy-$SHA --expect-commit $SHA --i-have-owner-approval`.
      If the PR head changes, export again and re-run P4. Root copies installed at P4 must equal the merged
      `deploy/` content at M10 (`deploy.sh` compares content, not commit ids). Run it inside an approved window (plan 4.3).
      The script's step 4 grants ttlwp traverse (x) on `/opt/trustedtechleader` by ACL. Check:
      `sudo -u ttlwp test -x /opt/trustedtechleader && echo ok` prints `ok`.
      **If MariaDB or MySQL is already on this host** (step P1 shows it), the real run refuses unless the owner passes
      `--adopt-existing-db` (decision D28). In that mode the script creates only the database and the user.
      If `/var/www/ttl-wp-shared/<target>/wp-config.php` already exists from an earlier draft and lacks the
      `wp-settings.php` require, move it aside and re-run (plan 4.6, fix C1). Re-run once: every step must print `[ok]`.
      Check: `sudo grep -c "require_once ABSPATH . 'wp-settings.php';" /var/www/ttl-wp-shared/live/wp-config.php` prints `1`
      (root reads it: the file is root:ttlwp 0640, and the deploy user cannot).
- [ ] P5 **OWNER** install the sudoers snippet from the root copy (base directory: the export root, `deploy/sudoers/`):
      `sudo install -m 0440 -o root -g root /root/ttl-deploy-$SHA/deploy/sudoers/ttl-wp-deploy.sudoers /etc/sudoers.d/ttl-wp-deploy`
      and `sudo visudo -cf /etc/sudoers.d/ttl-wp-deploy` (must print `parsed OK`). Read its header (the release-write risk, D20).
      Check the existing `ttl-booking` restart rule is still there.
- [ ] P6 `sudo nginx -t` passes on the current configuration before anything else changes.
- [ ] P7 Disk: `df -h /var` shows at least 10 GB free (static snapshot, DB backups, releases).
- [ ] P8 Apps Script reminders (Google side): **OWNER** confirms the triggers that send booking reminders are disabled or
      in a note with the date (risk R10). Record who checked and when.
- [ ] P9 **OWNER** copy the vhost files and snippets WITHOUT enabling the vhosts. Base directory: the export root
      (`/root/ttl-deploy-$SHA/deploy/`), never a checkout:
      `sudo install -m 0644 -o root -g root /root/ttl-deploy-$SHA/deploy/nginx/ttl-wp.conf /etc/nginx/sites-available/trustedtechleader-wp.conf`
      `sudo install -m 0644 -o root -g root /root/ttl-deploy-$SHA/deploy/nginx/ttl-wp-staging.conf /etc/nginx/sites-available/ttl-wp-staging.conf`
      and the snippets from `deploy/nginx/snippets/` to `/etc/nginx/snippets/` (`ttl-wp-fastcgi.conf`, `ttl-wp-headers-front.conf`,
      `ttl-wp-headers-admin.conf`), and `deploy/nginx/conf.d/ttl-wp-limits.conf` to `/etc/nginx/conf.d/`, all with
      `install -m 0644 -o root -g root`. Then `sudo nginx -t`. nginx parses `conf.d` and the
      enabled files on every run, so the limits file and the map are checked here. The two vhost files are parsed only when
      enabled (S1 for staging, C10 for production), so they are checked then, not here.
      Check: `sudo nginx -T | grep -c ttl_https_loopback` prints a value above 0.

---

## M. Migration (one freeze, before the WordPress PR is merged into production)

**Freeze rule (explicit): from M1 until M7 (the rehearsal) there are NO MERGES to `production`.** This is the only
protection for M1 to M5, because the stub that honours `HOLD` is not installed until M5. Pushes to other branches are fine.
Nothing changes for visitors during the freeze: the static site keeps serving its last build.

- [ ] M1 **OWNER** freeze, two parts. (a) Announce: no merges to `production` until M7 is done (this is the protection; say it
      in the team channel and in the change record). (b) Create the flag: `sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD`.
      The flag does nothing until M5. Check: the file exists.
      Read `ls -la /opt/trustedtechleader`, `git -C /opt/trustedtechleader/repo status` (must be clean),
      `git -C /opt/trustedtechleader/repo remote -v`.
- [ ] M2 **GIT** (coordinator, after approval): `legacy/nextjs-static` is created at `origin/production` and pushed (plan
      section 3.3, step 1). Check: the SHA equals `origin/production`.
- [ ] M3 **OWNER** fix the service and move the checkout. Order matters (review round 3, m10): read the unit first, then
      install the drop-in, then move the checkout, then restart. HOLD stays throughout.
      ```bash
      systemctl cat ttl-booking          # 1. READ ExecStart and WorkingDirectory now; record them in the change record
      # 2. The drop-in comes from the export of the PR head (export rule above, SHA = the PR head, REPO = provision-src):
      sudo install -d -m 0755 /etc/systemd/system/ttl-booking.service.d
      sudo install -m 0644 -o root -g root /root/ttl-deploy-$SHA/deploy/systemd/ttl-booking-legacy-repo.conf /etc/systemd/system/ttl-booking.service.d/10-legacy-repo.conf
      # 3. Only now move the checkout (the drop-in already points the unit at legacy-repo):
      sudo -u trustedtechleader mv /opt/trustedtechleader/repo /opt/trustedtechleader/legacy-repo
      # 4. Reload and restart:
      sudo systemctl daemon-reload && sudo systemctl restart ttl-booking
      curl -fsS http://127.0.0.1:9300/api/booking/health
      ```
      If step 1 shows that the unit does not use the old path, the drop-in is not needed: stop and tell the owner (the drop-in
      file's header states which lines it sets).
      Check: the health call returns JSON with `"ok": true`. Check `https://trustedtechleader.com/api/booking/config`.
      **Rollback M3:** `sudo rm /etc/systemd/system/ttl-booking.service.d/10-legacy-repo.conf`, `sudo systemctl daemon-reload`,
      `sudo -u trustedtechleader mv /opt/trustedtechleader/legacy-repo /opt/trustedtechleader/repo`, `sudo systemctl restart ttl-booking`.
- [ ] M4 **OWNER** clone the WordPress checkout (not yet used): `sudo -u trustedtechleader git clone --branch production <origin-url> /opt/trustedtechleader/wp-repo`.
      Authentication to GitHub from the server is UNVERIFIED (plan section 1.1). The clone's `production` branch still has
      Next code until M8, so **`wp-repo/deploy/deploy.sh` does not exist yet**. It is advanced at M10, not before.
      Do NOT run server-provision from this clone before M10 (its `deploy/` is the old tree).
- [ ] M5 **OWNER** install the stub, only after the diff gate: diff the stub against the saved `deploy.sh.pre-wp` and record the
      output. Carry over anything the old script did that the stub does not (PATH, GIT_SSH_COMMAND, rsync excludes, npm flags;
      see the stub header). Then:
      `sudo install -m 0750 -o trustedtechleader -g trustedtechleader /root/ttl-deploy-$SHA/deploy/deploy-stub.sh /opt/trustedtechleader/deploy.sh`
      (review round 3, M4: the source is the root-only export of the PR head, as in M3, not a checkout; the stub runs as the deploy user)
      `bash -n /opt/trustedtechleader/deploy.sh`
      **Refusal test (HOLD still present):** `sudo -u trustedtechleader bash /opt/trustedtechleader/deploy.sh; echo "exit $?"`
      must print "HOLD flag present" and `exit 75`. Nothing else may run. If it runs the legacy build, stop and remove the stub.
- [ ] M6 **OWNER** the `/notepad/` snippet. Read first (read only): `sudo nginx -T | grep -n notepad.conf`. That list must name
      EVERY file that includes the snippet (review round 2, item 13). For each listed vhost, re-test the `/notepad/` asset
      after the change (the live vhost now, and the staging vhost once it is enabled). If a vhost includes the snippet but is
      missing from the list, the list is wrong: stop and fix the read first. Then change
      `location /notepad/` to `location ^~ /notepad/` in `/etc/nginx/snippets/notepad.conf` (keep a copy as `.pre-wp`).
      `sudo nginx -t && sudo systemctl reload nginx`.
      Check: an asset of the notepad app (a `.js` and a `.svg` under `/notepad/`) returns the app's 200, not 404.
      **Rollback M6:** restore the copy, `nginx -t`, reload.
- [ ] M7 **OWNER** rehearsal of the legacy path while production still holds Next code. Remove the freeze for this run only:
      `sudo -u trustedtechleader rm /opt/trustedtechleader/HOLD`, then workflow_dispatch on `production`. The log must show:
      `legacy: fetching legacy/nextjs-static with an explicit refspec`, the sanity checks on `out/`, `legacy: publishing out/`,
      `legacy: booking health ok`. Then: `curl -fsS https://trustedtechleader.com/` returns 200.
      If it fails, do not merge: `sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD` and fix the stub.
      **Rollback M7:** the stub remains, the static site is the last good build; restore `deploy.sh.pre-wp` if the stub is the cause.
- [ ] M8 **OWNER** merge the WordPress PR into `production` (required checks and review done; `HOLD` is absent after M7).
      The PR includes the new `.github/workflows/deploy-production.yml` and `ci.yml` (copied from `deploy/github/`, plan 3.3).
      Read the workflow log: it must show `legacy: booking health ok` and `legacy site deployed; WordPress cutover not done`.
      **Rollback M8:** revert the merge commit on `production`; the next run then deploys `legacy/nextjs-static` again.
- [ ] M9 Freeze lifted. Note the time. `HOLD` stays absent until the window (C0). Merges to `production` are allowed again.
- [ ] M10 **OWNER** advance the WordPress checkout and install the root copies (ordering fix, review round 2). Steps, in order:
      1. `sudo -u trustedtechleader git -C /opt/trustedtechleader/wp-repo fetch origin production`
      2. REVIEW what changed in the deploy tooling: `git -C /opt/trustedtechleader/wp-repo diff HEAD..origin/production -- deploy/`
         Record the output. Nothing is installed from an unreviewed diff.
      3. `sudo -u trustedtechleader git -C /opt/trustedtechleader/wp-repo merge --ff-only origin/production`
      4. Note the commit: `SHA=$(git -C /opt/trustedtechleader/wp-repo rev-parse HEAD)` (the merged commit, `<merged-sha>`).
      5. **Root copies.** Export the merged commit with the export rule (`REPO=/opt/trustedtechleader/wp-repo`), read the
         export, then run provision from the root-only copy (not from wp-repo):
         `sudo bash /root/ttl-deploy-$SHA/deploy/server-provision.sh --wp-version <X.Y.Z> --wp-cli-version <A.B.C> \
          --wp-cli-sha256 <hex> --source /root/ttl-deploy-$SHA --expect-commit $SHA --i-have-owner-approval`
         Provision checks the directory name, owner and types, and reads only the files in it. It runs no git as root.
         What is still trusted (decision D27): the export is made by the deploy user with `git archive`, from a commit the
         owner reviewed in step 2. The owner's diff review is the control for what the commit says.
      6. Check: `sudo cmp /root/ttl-deploy-$SHA/deploy/ttl-wp-maint.sh /usr/local/sbin/ttl-wp-maint` prints nothing (and the same
         for `backup.sh` and `rollback.sh` against `ttl-wp-backup` and `ttl-wp-rollback`).
      **Rollback M10:** the root copies are overwritten only when their content changes. Restore the previous commit with
      `git -C wp-repo reset --hard <previous-sha>` (the deploy user's checkout only), then re-run step 5 for that commit.
      Until M10 is done, every deploy run fails on purpose at the root-copy comparison (plan 5.4).

---

## S. Staging (days; the live site is unaffected)

- [ ] S1 **OWNER** test the staging vhost configuration: `sudo ln -s /etc/nginx/sites-available/ttl-wp-staging.conf /etc/nginx/sites-enabled/ttl-wp-staging.conf`,
      `sudo nginx -t`, `sudo systemctl reload nginx`. Nothing else changes.
- [ ] S2 **OWNER** create the staging flag and BUILD the first staging release (no health check yet, because WordPress is
      not installed, and a health check would fail on the install redirect):
      `sudo -u trustedtechleader touch /opt/trustedtechleader/WP_STAGE_ENABLED`, then workflow_dispatch on `production`
      (this also runs the legacy path, which restarts ttl-booking: about 2 seconds of booking downtime, expected before
      the cutover). Or run the staging deploy by hand: `sudo -u trustedtechleader bash /opt/trustedtechleader/wp-repo/deploy/deploy.sh --stage`.
      Check: the log shows `WordPress is NOT installed on staging yet: health check will be skipped`, the release is built,
      and `current -> .../staging/<sha12>`. A health failure at this point is NOT expected; any other error stops the step.
      The first-ever release has no previous release. That is fine here: nothing is rolled back and nothing is recorded as failed.
- [ ] S2a **OWNER** WordPress core install on staging (plan section 4.5, the password from a root-only file). Then
      `sudo -u ttlwp /usr/local/sbin/ttl-wp-maint staging installed` must exit 0 (print "installed").
- [ ] S2b **OWNER** re-run the staging deploy (same commit, release reused): `deploy.sh --stage`. Now the maintenance steps
      run and the health check runs. The log must show `health ok (staging)` and `done: staging serves <sha12> (installed=1)`.
      A failure here rolls back to the previous release if there is one, and records the failed sha in
      `/var/www/ttl-wp/staging/failed`. Read that file before you retry.
- [ ] S3 Staging content import, as the plan (section 8): dry run, real run, `errors=0`, a second run with no changes.
      Check: `wp option get timezone_string` prints `UTC`.
- [ ] S4 Verify through the tunnel: `ssh -L 8081:127.0.0.1:8081 <host-alias>`, then
      `node tools/import/verify.mjs http://127.0.0.1:8081` (the page count it reports is recorded: ________).
- [ ] S5 Browser test through the tunnel (record each console error): home, one case study, one service page, one notipad
      page, `/wp-admin/` login, the admin dashboard, the session-expired dialog, the booking widget (slots load), the contact
      form (mail is blocked on staging by design: check the log line `ttl-staging-guard`). No CSP violation in the console on
      public pages (the CSP is a draft, plan 6.3). If a script is blocked on the admin pages, decide between `'unsafe-eval'`
      and a fix. Admin frames are SAMEORIGIN, so the session dialog must work.
      Two explicit checks (review round 3, m3 and m4), with the expected failure modes written down before the test:
      - **S5a Admin CSP (`unsafe-eval`).** The admin CSP in `snippets/ttl-wp-headers-admin.conf` does not allow `'unsafe-eval'`.
        Expected failure mode: a console error `Refused to evaluate a string as JavaScript` on a block-editor or
        Customizer screen, or a blank widget. Record every such violation with its screen. Pass: no violation on the
        screens the team uses. Any violation is the owner's decision (add `'unsafe-eval'` to the admin policy only, or
        change the screen's plugin): it is not fixed silently.
      - **S5b Customizer preview (front `X-Frame-Options: DENY`).** The front snippet sends `DENY`, so the Customizer preview
        of the front site (an iframe on `/wp-admin/customize.php`) is refused. Expected failure mode: a blank or refused
        preview pane with `Refused to display ... in a frame` in the console. Pass: the owner accepts that the preview pane
        does not work on this site (write the acceptance in the record), or the owner decides on an exception for that
        path. Do not weaken the front header without that decision.
- [ ] S6 Booking flow on staging: create a test booking, reschedule, cancel. Check the bookings list in the admin. The ICS feed
      works with the key and returns 404 without it.
- [ ] S7 Mail test (decision D10): **OWNER** temporarily allows one test mail (remove the mu-plugin for that test only, then put it back).
      The owner's mailbox receives it; the headers show SPF and DKIM `pass` on the From domain. Record the headers.
- [ ] S8 nginx tests from plan section 6.7 all pass on staging (the list).
- [ ] S9 Restore test (no live data): take a **staging** backup and restore it into `ttl_wp_staging`. The restore needs
      `HOLD` present (the owner creates it for the test and removes it after) and a set directory under
      `/var/backups/ttl-wp/staging/`:
      `sudo /usr/local/sbin/ttl-wp-backup staging`, then `sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD`, then
      `sudo /usr/local/sbin/ttl-wp-rollback --restore-db staging <set-dir> --i-understand-this-replaces-the-database`
      (`--force` skips the HOLD check and is not used here), then remove HOLD.
      Check the admin login and a page after the restore. Copying live personal data to staging is not part of this step (D23).
- [ ] S10 Legacy import rehearsal on staging, with COPIES of synthetic legacy files (plan section 9). Dry run, real run, second run unchanged.
- [ ] S11 Admin hardening check: `/wp-json/wp/v2/users`, `/?author=1`, `/feed/`, `/?s=test`, `/blog/page/2/` return 404 or noindex (plan section 16 and the runbook section 12 list). No admin login name in the public HTML.
- [ ] S12 Rollback rehearsal: `/opt/trustedtechleader/wp-repo/deploy/rollback.sh staging --dry-run`, then a real
      `rollback.sh staging --to <older sha12>` (needs two releases; the history file must show both), then `rollback.sh staging` back. Check health after each.
- [ ] S13 Owner signs phase S. Date and initials: ________.

---

## L. Live preparation (after M9 and S13; still no customer impact)

- [ ] L1 **OWNER** `sudo -u trustedtechleader /opt/trustedtechleader/wp-repo/deploy/deploy.sh --cutover-prepare --i-have-owner-approval`.
      It takes a backup (`ttl-wp-backup live`), builds `$RELEASE`, runs the maintenance steps on the empty live DB and points
      `/var/www/ttl-wp/live/current` at it. It skips HTTP checks (the vhost is not enabled yet) and does not create `CUTOVER_DONE`.
      Check: `readlink -f /var/www/ttl-wp/live/current` prints `$RELEASE`.
      Review round 3 (M2): at this point the live database is EMPTY and WordPress is NOT installed, so `activate`,
      `update-db` and `rewrite-flush` were SKIPPED (exit 0 by design, `installed` exit 3). The maintenance steps have not run yet.
      L1a to L1d below install WordPress and then run them. Do not start the imports (L2, C5 to C7) before L1d.
- [ ] L1a **OWNER** live core install (plan 4.5, for the live target). The admin password comes from a root-only file that
      you create by hand (`sudo install -m 0600 -o root -g root /dev/null /root/ttl-admin-live.pass`, then edit it), and it
      is read by the shell as root through `--prompt=admin_password` (never on the command line):
      `sudo -u ttlwp /usr/bin/php -d memory_limit=256M /usr/local/bin/wp --path=$RELEASE --no-color core install --url=https://trustedtechleader.com --title="<site title>" --admin_user=<login> --admin_email=<owner email> --skip-email --prompt=admin_password < /root/ttl-admin-live.pass`
      Then `sudo shred -u /root/ttl-admin-live.pass`. Use `$RELEASE` (the release that `--cutover-prepare` built).
- [ ] L1b **OWNER** check: `sudo -u ttlwp /usr/local/sbin/ttl-wp-maint live installed` exits 0 and prints `installed`.
- [ ] L1c **OWNER** re-run the cutover prepare on the same commit (release reused; the new run takes a fresh backup and runs
      `activate`, `update-db`, `cache-flush` and `rewrite-flush` now that the site is installed):
      `sudo -u trustedtechleader /opt/trustedtechleader/wp-repo/deploy/deploy.sh --cutover-prepare --i-have-owner-approval`.
      Check: the log shows `maint live activate` and `maint live rewrite-flush` with no skip message.
- [ ] L1d **OWNER** check: `sudo -u ttlwp /usr/local/sbin/ttl-wp-maint live check` prints `core: installed` and the `db check` is OK.
      For staging the same steps are S2a and S2b. The imports wait for this check.
- [ ] L2 Live content import dry run (not the real run): `eval-file import.php ... dry-run` with `--path=$RELEASE` as `ttlwp`.
      Read it. Record the counts.
- [ ] L3 Timezone of the live site is `UTC`. `wp-config.php` is `root:ttlwp 0640` and `WP_HOME` is `https://trustedtechleader.com`.
- [ ] L4 Go/no-go (section G) repeated. The owner signs.

---

## C. Cutover window (minute by minute)

Before the window: the Node booking service is running, the static site is up, `/var/lib/ttl-booking` is intact.
**C0 creates `HOLD`, and `HOLD` stays until C16 (or until the rollback is over).** No push to `production` during C0 to C16.

- [ ] **C0 (t+0)** Go decision read out in the change record. `sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD`.
      Pre-checks, all must be OK:
      `sudo nginx -t`; `systemctl is-active nginx php8.3-fpm mariadb ttl-booking`; `curl -fsS -o /dev/null -w '%{http_code}\n' https://trustedtechleader.com/` returns 200;
      `readlink -f /var/www/ttl-wp/live/current` is `$RELEASE`; `ls /opt/trustedtechleader/CUTOVER_DONE` fails (absent).
      Stop here on any failure (and remove HOLD only if the window is cancelled).
- [ ] **C1 (t+2)** Snapshot of the static site and its vhost (rollback source). Disk checked first. `cp -aL` dereferences the
      symlink so the file is copied, not the link (plan M10):
      `sudo cp -a /var/www/trustedtechleader.com /var/www/trustedtechleader.com.pre-wp-$(date -u +%Y%m%d)`;
      `sudo cp -aL /etc/nginx/sites-enabled/trustedtechleader.com /etc/nginx/sites-available/trustedtechleader.com.pre-wp`;
      `sudo nginx -t` (the copy is in sites-available and is not parsed; this proves nothing about the copy).
      Check: both copies exist; `diff -r` of the two folders is empty; `file /etc/nginx/sites-available/trustedtechleader.com.pre-wp`
      says "ASCII text" (not "symbolic link"); `diff` of the copy against the content in `nginx -T` for that server block is empty.
- [ ] **C2 (t+5)** Live database backup: `sudo /usr/local/sbin/ttl-wp-backup live`. Check: the printed path exists, `SHA256SUMS` verifies (`sha256sum -c`).
- [ ] **C3 (t+7)** Stop and disable the Node booking service (writes stop, and it cannot come back at boot):
      `sudo systemctl disable --now ttl-booking`. Check: `systemctl is-active ttl-booking` prints `inactive` and
      `systemctl is-enabled ttl-booking` prints `disabled`. This is the start of the booking downtime. Plan G6 must be signed.
      **Rollback C3:** `sudo systemctl enable --now ttl-booking`, then the health call (R2).
- [ ] **C4 (t+9)** Final legacy export, read only: copy `bookings.json` and `leads.json` (and any other legacy file) from
      `/var/lib/ttl-booking` into `/var/tmp/ttl-legacy-<stamp>/` with `cp -p`, owner root:ttlwp, dirs 0750, files 0440.
      Check: SHA-256 of the originals equals the SHA-256 recorded in P1 or at this step; the copies match them.
- [ ] **C5 (t+12)** Legacy import, dry run, for each file:
      `sudo -u ttlwp /usr/bin/php -d memory_limit=256M /usr/local/bin/wp --path=$RELEASE ttlb import-legacy bookings /var/tmp/ttl-legacy-<stamp> --dry-run`
      and the same with `leads`. Check: counts as expected; `errors=0` (or the reasons are understood, recorded).
- [ ] **C6 (t+15)** Legacy import, real run. The same commands without `--dry-run`. Then a second run: it must change nothing.
      **Rollback C6:** `sudo /usr/local/sbin/ttl-wp-rollback --restore-db live <C2 set-dir> --i-understand-this-replaces-the-database` (root;
      HOLD is present in the window from C0, which the restore requires; the set directory must be under
      `/var/backups/ttl-wp/live/`), then re-check C5.
- [ ] **C7 (t+20)** Content import, real run (the dry run was done in L2): `eval-file import.php content.json` as `ttlwp`. Check: `errors=0`.
      A second run reports no changes.
- [ ] **C8 (t+25)** Delete the legacy copies: `sudo rm -rf /var/tmp/ttl-legacy-<stamp>`. The originals stay.
- [ ] **C9 (t+27)** Consistency: `wp option get siteurl` and `home` are the production URL; `wp db check` is OK; the number of
      bookings and leads equals the number of records in the legacy files (the importer's counts).
- [ ] **C10 (t+30)** Vhost switch, the point of no return for customers (rollback is R1). **GATES before this step:**
      (a) ACME: the port-80 block of `sites-available/trustedtechleader-wp.conf` contains the certbot http-01 location copied
      from the current vhost, and the path matches: `grep -n acme-challenge /etc/nginx/sites-available/trustedtechleader-wp.conf`
      shows the copied line (G-gate C10, risk R31). (b) notepad: `sudo nginx -T | grep -n notepad.conf` shows the `^~` change
      from M6. (c) G8 decided. (d) listeners (review round 3, m9): nothing listens on 8080 or 8081 except what you enabled. Before this step 8080 has
      no listener (the production vhost is not enabled yet), and 8081 has only the staging vhost, if S1 enabled it.
      Run `sudo ss -ltnp | grep -E ':808[01]\b'` and record the output: any other process on either port is a stop. Then:
      ```bash
      sudo rm /etc/nginx/sites-enabled/trustedtechleader.com            # the symlink only; the file is kept as .pre-wp (C1)
      sudo ln -s /etc/nginx/sites-available/trustedtechleader-wp.conf /etc/nginx/sites-enabled/trustedtechleader-wp.conf
      sudo nginx -t && sudo systemctl reload nginx
      ```
      Check: `nginx -t` passes. If it does not, do NOT reload: restore the old link (R1) and stop.
      (`nginx -t` parses the enabled file, so it checks the new vhost here.)
- [ ] **C11 (t+32)** Health on loopback (HOLD present: `--health-only` is allowed):
      `sudo -u trustedtechleader /opt/trustedtechleader/wp-repo/deploy/deploy.sh --health-only live`.
      Check: "health ok (live)". Then `curl -fsS https://trustedtechleader.com/` returns 200 and `/api/booking/config` returns JSON.
- [ ] **C12 (t+35)** nginx precedence and boundary tests, all must pass:
      - `curl -sI https://trustedtechleader.com/notepad/<existing>.js` and `.svg`: the notepad app's 200, not 404.
      - `curl -s -o /dev/null -w '%{http_code}' https://trustedtechleader.com/api/booking/health` returns 404.
      - `curl -fsS https://trustedtechleader.com/api/booking/config` returns JSON.
      - `curl -s -o /dev/null -w '%{http_code}' https://trustedtechleader.com/api/booking/x.js` is not a static 404 from nginx (a JSON 404 from WordPress is fine).
      - `https://trustedtechleader.com/notipad/privacy/` and `/notipad/support/` return the WordPress pages (not the notepad app).
      - `https://trustedtechleader.com/f/some-slug`: 404 if D25 was "retire", 200 if "ship" (G8).
      - `https://trustedtechleader.com/case-studies/<a-slug>/` and `/notipad/<page>/` return 200 (the `$uri` rule, plan 6.1, UNVERIFIED).
      - `https://trustedtechleader.com/wp-content/uploads/` any `.php` returns 404; an unlisted `/foo.php` returns 404.
      - `https://trustedtechleader.com/wp-mail.php`, `/wp-config.php`, `/xmlrpc.php`, `/readme.html`, `/wp-content/themes/ttl/header.php` return 404.
      - `https://trustedtechleader.com/wp-admin/` redirects to the login page; `/wp-login.php` returns 200.
      - `http://trustedtechleader.com/` and `https://www.trustedtechleader.com/` redirect to `https://trustedtechleader.com/`.
- [ ] **C13 (t+40)** Smoke test with a real booking, then cancel it: book a test slot (name "TEST cutover <date>"), check the owner's
      notification mail arrives, then cancel it from the admin. Record the booking id. (The booking appears in the owner's calendar feed while it exists.)
- [ ] **C14 (t+45)** Create the cutover flag: `sudo -u trustedtechleader touch /opt/trustedtechleader/CUTOVER_DONE`. This enables
      the live cron (the next minute) and, after C16, live deploys. Check, within 2 minutes (review round 3, M3: a positive
      check, because an empty cron log must never look like success):
      (a) `sudo -u ttlwp test -f /opt/trustedtechleader/CUTOVER_DONE && echo ok` prints `ok`;
      (b) `sudo tail -n 5 /var/log/ttl-wp/cron.log` shows a line with `sub=cron-due` from the last two minutes (the wrapper
          prints one per run). No such line means the cron job did not run: stop and go to R0;
      (c) the same log has no `ERROR` or PHP fatal lines, and `sudo -u ttlwp /usr/local/sbin/ttl-wp-maint live check` prints `core: installed`.
      **Rollback C14:** R0 (the first step of every rollback).
- [ ] **C15 (t+50)** Start the post-cutover watch (30 minutes): `tail -f /var/log/nginx/ttl-wp.error.log /var/log/ttl-wp/php-fpm-error.log`;
      `free -h` and `df -h /var` at 10 and 30 minutes. Any 5xx burst or PHP fatal is a stop: go to R0, then R1 and R2.
- [ ] **C16 (t+80)** Watch passed: `sudo -u trustedtechleader rm /opt/trustedtechleader/HOLD` (the freeze ends; live deploys
      resume). Window closed in the change record, or the rollback decision is taken (R1 to R6). Announce the end of the freeze.

---

## R. Rollback (each step has its own rollback in its section; this is the full sequence)

HOLD stays in place during a rollback, so that no deploy changes a site while the rollback runs.

**Order (review round 3, M6). Every rollback starts with R0.** After C14 the WordPress cron sends reminders, and a restarted
Node booking service sends its own. Both running at once means duplicate customer e-mails, which cannot be undone. So the
WordPress cron stops first, and Node starts only after that.

- [ ] **R0 FIRST: stop the WordPress cron and freeze deploys.**
      1. `sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD` (no deploy runs during the rollback).
      2. `sudo rm /opt/trustedtechleader/CUTOVER_DONE` (the cron guard `[ -f ... ]` fails from the next minute on).
      3. `sudo flock -w 180 /run/lock/ttl-wp-cron.lock true && echo "cron idle"` must print `cron idle`. The cron job holds this lock
         while it runs, so this waits for a run in progress. If it does not print, stop and tell the owner.
      4. Check: `sudo -u ttlwp test -e /opt/trustedtechleader/CUTOVER_DONE || echo gone` prints `gone`, and
         `sudo tail -n 2 /var/log/ttl-wp/cron.log` shows no `sub=cron-due` line after step 2.
      Only then start R1 and R2. Do not start the Node service while R0 is not complete.
- [ ] **R1 Vhost back (the static site is served again at once).**
      `sudo rm /etc/nginx/sites-enabled/trustedtechleader-wp.conf`; `sudo ln -s /etc/nginx/sites-available/trustedtechleader.com.pre-wp /etc/nginx/sites-enabled/trustedtechleader.com`;
      `sudo nginx -t && sudo systemctl reload nginx`. Check: `https://trustedtechleader.com/` returns 200 from the static site.
      Note: the `.pre-wp` file is a copy of the content (C1, `cp -aL`), so the link resolves.
- [ ] **R2 Booking service back:** `sudo systemctl enable --now ttl-booking`, then `curl -fsS http://127.0.0.1:9300/api/booking/health`.
      Required whenever R1 is done after C3: the static site's `/api/booking/` proxies to the Node service. `enable` is
      needed because C3 disabled the unit; without it the service would not start after a reboot.
- [ ] **R3 Cutover flag:** removed in R0 (step 2). Confirm it is absent. Live deploys stay frozen by HOLD until the owner removes it.
      The stub returns to the legacy path once HOLD is removed.
- [ ] **R4 Database, only if content was written to WordPress after C7 and must be kept, or if the import was wrong.**
      Export first (`sudo /usr/local/sbin/ttl-wp-backup live`), decide with the owner what to keep, then restore the C2 set
      (`sudo /usr/local/sbin/ttl-wp-rollback --restore-db live <C2 dir> --i-understand-this-replaces-the-database`, root; HOLD is
      present from R0, and the directory must be under `/var/backups/ttl-wp/live/`). Bookings made after C10 are lost by
      this step unless exported: the owner decides before the restore. Bookings made on the WordPress site after C10 that
      were confirmed to visitors must be re-entered by hand.
- [ ] **R5 Release back (only for a WordPress-side bug, with the static site not yet re-served):**
      `/opt/trustedtechleader/wp-repo/deploy/rollback.sh live --to <previous sha12>` (run as trustedtechleader; health checked).
      Without `--to` it uses the switch history file (`/var/www/ttl-wp/live/history`), never file times.
- [ ] **R6 Tell the owner and the visitors what happened.** Record the time of each step and each output in the change record.

Irreversible: any email or reminder that a visitor received during the window. Plan for it; do not count on R4 to undo it.

---

## V. Post-cutover verification (first hour, then the next day)

Content and URLs
- [ ] V1 All 95 URLs from the content list (`content.json`, pages and posts) return 200 on `https://trustedtechleader.com`. Record the
      number. Compare with the list the runbook used (94 at the time of writing: check which list is right: decision in the plan, section 8).
- [ ] V2 `verify.mjs https://trustedtechleader.com` passes for every page (record the count).
- [ ] V3 `sitemap.xml`, `robots.txt`, `llms.txt`, `BingSiteAuth.xml` and the IndexNow key file are byte-identical to the repo
      copies (`curl -s URL | sha256sum` against `sha256sum public/<file>`), and return 200.
- [ ] V4 Redirects: `/About/` returns 301 to `/about/`; any other redirect in the old `_redirects` or `vercel`/Next config is
      listed here and checked (UNVERIFIED: the list is not in the repo; the owner gives it).
- [ ] V5 Feeds: `/blog/feed.xml` returns RSS 200. `/feed/`, `/comments/feed/`, `/?feed=rss2`, `/?feed=comments-rss2` return 404 with noindex.
- [ ] V6 Login name not exposed: `curl -s https://trustedtechleader.com/ | grep -c <admin-login>` is 0 (same for `/about/`, `/blog/`, `/feed/`);
      `/wp-json/wp/v2/users`, `/?author=1`, `/blog/author/x/` return 404.

Booking and calendar
- [ ] V7 The booking widget loads slots (`/api/booking/slots`), a real test booking completes (C13), the owner's mail arrived.
- [ ] V8 Reschedule and cancel from the manage link work (test booking).
- [ ] V9 ICS feed: `/api/booking/calendar.ics?k=<wrong>` returns 404; `?k=<current key>` returns a calendar (the key is in the admin).
- [ ] V10 Contact form: a test contact reaches the owner (then delete the test lead in the admin).
- [ ] V11 Reminders: the next reminder run has no error in `/var/log/ttl-wp/cron.log` (the plugin logs failures without addresses).

Security and browser
- [ ] V12 TLS: `echo | openssl s_client -connect trustedtechleader.com:443 -servername trustedtechleader.com 2>/dev/null | openssl x509 -noout -dates` shows a valid certificate;
      `sudo certbot renew --dry-run` passes with the new vhost (R22, R31).
- [ ] V13 Headers: `curl -sI https://trustedtechleader.com/ | grep -i -E 'strict-transport|content-security|x-frame|x-content-type'` shows all four.
      HSTS has no includeSubDomains. Admin: `curl -sI https://trustedtechleader.com/wp-login.php` shows `X-Frame-Options: SAMEORIGIN`.
- [ ] V14 Browser (desktop and phone): home, a case study, a service page and the booking page have no console errors
      (CSP or mixed content). The consent banner works and GTM loads only as the consent setting allows (decision D14: the
      owner states the expected behaviour before this step; record the answer).
- [ ] V15 `wp-admin` login works over https; a wrong password is rate-limited after the threshold (the 429/503 from the
      `ttl_login` zone is expected; record what the browser shows).
- [ ] V16 `.well-known` (certbot) still served: `curl -sI http://trustedtechleader.com/.well-known/acme-challenge/x` is not 500.

Operations
- [ ] V17 Watch the logs for 30 minutes (C15). Record the count of 5xx and PHP fatals (goal: zero).
- [ ] V18 A backup ran after the cutover (`ls /var/backups/ttl-wp/live`) and its `SHA256SUMS` verifies.
- [ ] V19 Off-server backup copy made (D11).
- [ ] V20 Next day: `free -h`, `df -h /var`, `systemctl status php8.3-fpm mariadb nginx` all normal; `/etc/cron.d/ttl-wp` runs
      without errors; deploy logs are rotated (`/etc/logrotate.d/ttl-wp-deploy`); the owner has seen the admin dashboard.
- [ ] V21 Owner signs off the cutover. Date and initials: ________.

---

## X. Retirement (separate step, later; see plan section 14)

- [ ] X1 Owner approves the retirement date (D16). At least the agreed period has passed with no rollback.
- [ ] X2 Final backup of `/var/lib/ttl-booking` and of the legacy checkout, copied off the server (D11).
- [ ] X3 `ttl-booking` removed from boot: `sudo systemctl disable --now ttl-booking` (already disabled at C3; confirm). The drop-in is removed.
- [ ] X4 CRM vhost (`crm.trustedtechleader.com`) removed or redirected, as the owner decides (plan section 14). The `ttl_book` zone file stays (the WordPress vhost uses it).
- [ ] X5 The old static folder renamed to an archive name, not deleted, for one more month.
- [ ] X6 The stub replaced by a plain `exec` of the WordPress `deploy.sh`; the legacy branch of the stub removed; `legacy-repo` archived.
- [ ] X7 Owner signs off the retirement. Date and initials: ________.
