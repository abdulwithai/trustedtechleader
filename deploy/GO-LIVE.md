# Switching the live site from WordPress to this one

Done on December 26, 2026. Backups are in `/root/before-static`. Kept for the way back and as a record.
WordPress stays installed until the last step, so you can go back at any point.

**Do not merge into `production` before step 1.** GitHub would start the WordPress deploy script on code that has no WordPress.

## 1. Stop automatic deploys
```bash
sudo -u trustedtechleader touch /opt/trustedtechleader/HOLD
```

## 2. Back up
```bash
umask 077; mkdir -p ~/before-static && cd ~/before-static
sudo mysqldump --single-transaction DATABASE | gzip > wordpress.sql.gz     # the name is DB_NAME in wp-config.php
sudo tar czf booking-data.tgz -C /var/lib ttl-booking
sudo cp -a /etc/nginx nginx-before
sudo cp -a /opt/trustedtechleader/deploy.sh deploy.sh.wordpress
gunzip -t wordpress.sql.gz && sudo tar tzf booking-data.tgz >/dev/null && echo "backups are readable"
```

## 3. Get the code and build it
Merge into `production` (HOLD keeps the site as it is), then:
```bash
sudo -iu trustedtechleader
cd /opt/trustedtechleader
git clone --branch production "$(git -C legacy-repo remote get-url origin)" site-repo
cd site-repo && node --version                     # must be 22 or newer
node site/build.mjs && node site/check.mjs         # must end with "All good"
(cd booking-server && npm ci --omit=dev)
```

## 4. Check the booking service settings
WordPress kept its settings in its own dashboard, so look at both sides.
- Open `/etc/ttl-booking/booking.env`. Compare time zone, working hours, meeting length, minimum notice, meeting link,
  email and Slack with **WordPress > Booking settings**. Copy over anything you changed since December 9.
- Set `OWNER_EMAIL=hello@trustedtechleader.com`. Bookings, reminders and contact messages go to this address. Add more people in `NOTIFY_EMAILS`.
- Mail to `hello@` must leave the server: `/etc/postfix/transport` sends it to Zoho. Without that line it stays in a mailbox on the server.
- The demo at `/demo/` uses the website chat's Gemini key. Without one it runs on fixed rules.
- Audits take 60 minutes. Set `AUDIT_MINUTES` only if you want another length.
- `DATA_DIR` must be `/var/lib/ttl-booking`, and `PUBLIC_SITE_URL` must be `https://trustedtechleader.com`.
- Point the service at the new folder with `sudo systemctl edit ttl-booking`. If another override sets the same line, change that one:
```
[Service]
WorkingDirectory=/opt/trustedtechleader/site-repo/booking-server
```
- Run `systemctl cat ttl-booking`. If `ExecStart` names an old folder, override that too (an empty `ExecStart=` line first).

## 5. Prepare nginx, without switching
```bash
cd /opt/trustedtechleader/site-repo/deploy/nginx
sudo cp ttl-headers.conf /etc/nginx/snippets/ttl-headers.conf
sudo cp trustedtechleader.conf /etc/nginx/sites-available/trustedtechleader-static.conf
sudo grep -rn "zone=ttl_book" /etc/nginx/conf.d/    # must find one line
```
Compare the lines marked CHECK with the site file in use now, and copy its `acme-challenge` block over.

## 6. Switch. Bookings pause for a few minutes
Close WordPress first, so nobody books there after the export:
```bash
ls -l /etc/nginx/sites-enabled/                     # note the WordPress site file's exact name
sudo rm /etc/nginx/sites-enabled/trustedtechleader-wp.conf
sudo ln -s /etc/nginx/sites-available/trustedtechleader-static.conf /etc/nginx/sites-enabled/
sudo nginx -t                                       # stop here if this fails, and put the old link back
```
Publish the files, then reload:
```bash
sudo rsync -a --delete --exclude .well-known/ --chown=trustedtechleader:trustedtechleader \
  /opt/trustedtechleader/site-repo/dist/ /var/www/trustedtechleader.com/
sudo systemctl stop ttl-booking
sudo systemctl reload nginx                         # the new site is live, the calendar is not yet
```
Stop WordPress's own reminders too, or people get every reminder twice:
```bash
sudo mv /etc/cron.d/ttl-wp ~/before-static/ttl-wp.cron
```

Move the bookings and leads:
```bash
umask 077; T=$(mktemp -d); cd /opt/trustedtechleader/site-repo
sudo mysql --batch --raw --skip-column-names --default-character-set=utf8mb4 DATABASE < deploy/wp-export/export.sql > $T/rows.jsonl
node deploy/wp-export/convert.mjs $T/rows.jsonl $T/out
```
Compare the counts with WordPress. If it lists blocked times, add them to `WORKING_HOURS` or your calendar.
**These files replace the ones in `/var/lib/ttl-booking`.** The old ones were loaded into WordPress in December, so they should all be
in the export. If the old files have more records than the export, stop and find out why.
```bash
sudo install -o trustedtechleader -g trustedtechleader -m 600 $T/out/bookings.json $T/out/leads.json /var/lib/ttl-booking/
sudo systemctl enable --now ttl-booking
curl -s http://127.0.0.1:9300/api/booking/health    # "ok":true, and "email":true
rm -r $T
```

## 7. Test on the live site
- Book a call with your own email, open the manage link, move it, cancel it. Check both emails.
- Book a free audit at `/book/security-audit/` too. It must block a full hour in your calendar, and the email must say "AI security audit". Then cancel it.
- Open an old manage link from before the switch.
- `/feed/`, `/sitemap_index.xml`, `/f/`, `http://` and `www.` go to the right page. `/wp-login.php` answers 410.
- `/notepad/` and `crm.trustedtechleader.com` still work. The CRM is the booking service again, not WordPress.
- Open a few pages with the browser console open. No red errors.

## 8. Turn automatic deploys on
```bash
sudo install -o trustedtechleader -g trustedtechleader -m 750 \
  /opt/trustedtechleader/site-repo/deploy/deploy.sh /opt/trustedtechleader/deploy.sh
sudo -u trustedtechleader rm /opt/trustedtechleader/HOLD
```
Run the workflow by hand once in GitHub. Then follow the launch day list in `SEO-AEO-PLAN.md`.

## Going back
- **Back to WordPress:** create HOLD, `sudo systemctl disable --now ttl-booking`, swap the two links in `sites-enabled`,
  `sudo nginx -t && sudo systemctl reload nginx`, put `ttl-wp.cron` back as `/etc/cron.d/ttl-wp`, put `deploy.sh.wordpress` back.
  Bookings made on the new site must be added to WordPress by hand.
- **Back one version of this site:** `bash /opt/trustedtechleader/deploy.sh --rollback`

## 9. After about 30 quiet days
Take one last database backup and keep it somewhere private, then remove WordPress, its database and PHP pool.
Check that nothing else on the server uses that database or PHP first.
