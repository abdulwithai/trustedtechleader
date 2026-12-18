#!/usr/bin/env bash
# replace-contact-email.sh: replace the old contact address with the current one in the WordPress database
# (page bodies, the ttlb_settings owner email, AIOSEO's link-checker cache). Code already uses hello@; only the DB still has abdul@.
#
# Usage on the server (root or the deploy user, from the live WordPress root):
#   replace-contact-email.sh <wp-path>            dry run: prints how many replacements WOULD be made, changes nothing
#   replace-contact-email.sh <wp-path> --apply    takes a backup first, then replaces and flushes caches
#
# <wp-path> is the live WordPress directory (verified: /var/www/ttl-wp/live/current on the production server).
# --apply runs `sudo /usr/local/sbin/ttl-wp-backup live` first and aborts if that fails.
# Not run by CI or deploy.sh. A person runs it once.
set -euo pipefail

OLD='abdul@trustedtechleader.com'
NEW='hello@trustedtechleader.com'

wp_path="${1:-}"
mode="${2:-dry-run}"
if [[ -z "$wp_path" ]] || { [[ ! -f "$wp_path/wp-config.php" ]] && [[ ! -f "$wp_path/../wp-config.php" ]]; }; then
	echo "usage: $0 <wp-path> [--apply]   (wp-path must hold a WordPress install)" >&2
	exit 2
fi
if [[ "$mode" != "dry-run" && "$mode" != "--apply" ]]; then
	echo "unknown argument: $mode" >&2
	exit 2
fi

wp_cmd() { wp --path="$wp_path" "$@"; }
if [[ "$(id -u)" -eq 0 ]]; then
	wp_cmd() { wp --allow-root --path="$wp_path" "$@"; }
fi

echo "==> Dry run: replacements that would be made"
# User tables are skipped: they hold login names and account emails, which this script must not change silently.
SKIP='--skip-tables=*users,*usermeta'
wp_cmd search-replace "$OLD" "$NEW" --all-tables "$SKIP" --dry-run --report-changed-only

if [[ "$mode" != "--apply" ]]; then
	echo "Dry run only. Add --apply to take a backup and make the change."
	exit 0
fi

echo "==> Backup"
# The backup tool backs up the live site, so only run --apply against the live path.
case "$(readlink -f "$wp_path")" in
	# "current" is a symlink into the live release dir, so accept both the symlink and its resolved target.
	/var/www/ttl-wp/live/*|/var/www/ttl-releases/live/*) ;;
	*) echo "--apply is only for the live site (/var/www/ttl-wp/live/... or /var/www/ttl-releases/live/...). Got: $wp_path" >&2; exit 2 ;;
esac
sudo /usr/local/sbin/ttl-wp-backup live

echo "==> Replacing"
wp_cmd search-replace "$OLD" "$NEW" --all-tables "$SKIP" --report-changed-only
wp_cmd cache flush

# Case-insensitive check; a wp error must not read as "0 left".
if ! out="$(wp_cmd db search "abdul@trustedtechleader" --all-tables 2>&1)"; then
	echo "Verification failed to run: $out" >&2
	exit 1
fi
echo "==> Remaining matches (users tables are skipped on purpose, so a few may remain there):"
echo "$out" | grep -v '^Warning' | head -20
echo "Also purge any full-page cache or CDN: wp cache flush only clears the object cache."
