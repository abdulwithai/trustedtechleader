# Deploying trustedtechleader.com

The site is plain HTML, built by Node scripts. The booking service is a small Node program. nginx serves the site and passes booking requests to the service.

The switch from WordPress is done (December 26, 2026). The full switch checklist and the migration scripts are not needed anymore. They are in git history at commit `120376e` (for example `git show 120376e:deploy/GO-LIVE.md`).

This folder holds:
- `deploy.sh`: the deploy script that runs on the server
- `nginx/`: the nginx files for the site

## How deploys work

- Merging into the `production` branch runs `.github/workflows/deploy-production.yml`. It connects to the server and runs `bash /opt/trustedtechleader/deploy.sh`.
- The script updates `/opt/trustedtechleader/site-repo` from `origin/production`, builds the site, runs the checks, installs the booking service packages, and publishes `dist/` to `/var/www/trustedtechleader.com`. Then it restarts the booking service.
- If the build or a check fails, nothing is published and the live site stays as it is.
- The previous version is kept in `/opt/trustedtechleader/previous-site`.

**Pause deploys (HOLD):** while the file `/opt/trustedtechleader/HOLD` exists, the deploy does nothing.

```bash
sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD     # pause
sudo -u trustedtechleader rm /opt/trustedtechleader/HOLD        # resume
```

**Undo the last deploy:** this puts back the previous version of the site, one version back. The booking service is not changed.

```bash
sudo -u trustedtechleader bash /opt/trustedtechleader/deploy.sh --rollback
sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD     # so the next merge does not publish the bad version again
```

Keep this order. HOLD blocks the rollback too, so if HOLD is already there, remove it first. Remove HOLD again when the fix is ready.

### Install an updated deploy.sh

The server keeps its own copy of the script, at `/opt/trustedtechleader/deploy.sh`. Changes in `deploy/deploy.sh` do not reach the server by themselves. After a deploy has updated `site-repo`, copy the new version over:

```bash
sudo install -o trustedtechleader -g trustedtechleader -m 750 \
  /opt/trustedtechleader/site-repo/deploy/deploy.sh /opt/trustedtechleader/deploy.sh
```

### Install updated nginx files

**Do not copy the site file over the live one.** The live file has the certbot `acme-challenge` block, and the file in this folder does not. Without that block nginx still starts, but the certificate stops renewing.

Back up the live file and look at the differences:

```bash
cd /opt/trustedtechleader/site-repo/deploy/nginx
LIVE=/etc/nginx/sites-available/trustedtechleader-static.conf
sudo cp -p $LIVE ~/trustedtechleader-static.conf.bak
sudo diff $LIVE trustedtechleader.conf
```

Edit the live file by hand (`sudo nano $LIVE`) and bring over only the changes you want. Keep the server's `acme-challenge` block and its values on the lines marked `CHECK`. Then:

```bash
sudo cp ttl-headers.conf /etc/nginx/snippets/ttl-headers.conf
sudo nginx -t && sudo systemctl reload nginx
```

## Booking service settings

The settings are in `/etc/ttl-booking/booking.env`. This file is outside the code folder, so deploys do not overwrite it. After you change it, restart the service:

```bash
sudo systemctl restart ttl-booking
curl -s http://127.0.0.1:9300/api/booking/health
```

- `DATA_DIR=/var/lib/ttl-booking`: bookings and leads are stored here. It survives deploys. Back it up.
- `PUBLIC_SITE_URL=https://trustedtechleader.com`
- `OWNER_EMAIL=hello@trustedtechleader.com`: bookings, reminders and contact messages go to this address.
- `NOTIFY_EMAILS`: optional. Extra addresses, separated by commas, that get the same messages.
- `AUDIT_MINUTES`: length of the security audit call. The default is 60. Set it only if you want another length. If you change it, also change the wording on the site (see `booking-server/README.md`, "Call types").
- Mail to `hello@` has to leave the server. `/etc/postfix/transport` must send it to Zoho. Without that line, the mail stays in a mailbox on the server.
- The demo at `/demo/` uses the website chat's Gemini key. Without a key, it runs on fixed rules.

**systemd WorkingDirectory:** the service must run from the new folder. Open an override:

```bash
sudo systemctl edit ttl-booking
```

Add this (if another override already sets `WorkingDirectory`, change that line instead):

```ini
[Service]
WorkingDirectory=/opt/trustedtechleader/site-repo/booking-server
```

Then check it with `systemctl cat ttl-booking`. If `ExecStart` still names an old folder, override it too. Put an empty `ExecStart=` line first, then the new one. Restart to apply it: `sudo systemctl restart ttl-booking`.

## Going back to WordPress

WordPress stays installed on the server for about 30 days after December 26, 2026. Its backups are in `/root/before-static`: `wordpress.sql.gz`, `booking-data.tgz`, `nginx-before/` (a copy of `/etc/nginx`), `deploy.sh.wordpress` and `ttl-wp.cron`.

1. Stop automatic deploys: `sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD`
2. Stop the booking service: `sudo systemctl disable --now ttl-booking`
3. In `/etc/nginx/sites-enabled/`, remove the static site link and link the WordPress site file back. The original links are in `/root/before-static/nginx-before/sites-enabled/`. Then run `sudo nginx -t && sudo systemctl reload nginx`.
4. Put the WordPress cron jobs back: `sudo mv /root/before-static/ttl-wp.cron /etc/cron.d/ttl-wp`
5. Put the WordPress deploy script back: `sudo cp -p /root/before-static/deploy.sh.wordpress /opt/trustedtechleader/deploy.sh`
6. **Leave HOLD in place.** The `production` branch has no WordPress code, so the WordPress deploy script must not run on it.

Bookings made on the new site must be added to WordPress by hand.

## Removing WordPress (after about 30 quiet days)

1. Take one last database backup and keep it somewhere private. The database name is `DB_NAME` in `wp-config.php`:
   ```bash
   umask 077; set -o pipefail
   sudo mysqldump --single-transaction DATABASE | gzip > wordpress-final.sql.gz && gunzip -t wordpress-final.sql.gz && echo "backup is good"
   ```
   Stop here if it does not say "backup is good".
2. Check that nothing else uses that database or the PHP pool. For example, `sudo grep -rn fastcgi_pass /etc/nginx/` should show no other site that uses WordPress's PHP pool.
3. Remove WordPress, its database and its PHP pool.
4. **Keep `/etc/nginx/conf.d/ttl-wp-limits.conf`.** Its zone `ttlb_api` is still used by the static site (see the comment at the top of `nginx/trustedtechleader.conf`). Without it, nginx will not reload.
5. Check the config and reload: `sudo nginx -t && sudo systemctl reload nginx`
