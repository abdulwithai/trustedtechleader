#!/usr/bin/env bash
# ttl-wp-maint: the only WP-CLI entry point the deploy user may reach (sudo -u ttlwp, or cron as ttlwp).
# Installed root-owned at /usr/local/sbin/ttl-wp-maint (0755) by server-provision.sh. The deploy user cannot edit the
# installed copy. deploy.sh compares it with origin/<branch>:deploy/ttl-wp-maint.sh before it advances the checkout
# and refuses to run on a mismatch (plan section 5.4).
#
# Usage:
#   ttl-wp-maint <live|staging> <subcommand> [release-path]
#
# Subcommands (anything else is refused, exit 64):
#   installed      exit 0: WordPress is installed. exit 3: cleanly NOT installed (DB reachable, no WordPress tables).
#                  exit 70: database error or anything else. Never a silent success.
#   check          release and uploads readable, wp core version, wp-config require check, installed status, db check.
#                  deploy.sh relies on this for the wp-config and uploads checks: both are root:ttlwp, which the deploy
#                  user cannot read.
#   activate       activate the ttl theme and the ttl-core and ttl-booking plugins, only when not already active
#   update-db      wp core update-db
#   cache-flush    wp cache flush
#   rewrite-flush  wp rewrite flush
#   cron-due       wp cron event run --due-now (live only; /etc/cron.d/ttl-wp calls this every minute under flock)
#
# Not installed (exit 3) and no cutover flag: activate, update-db, cache-flush, rewrite-flush and cron-due print a
# message and exit 0. Not installed and CUTOVER_DONE present: exit 71 (a live site must never skip maintenance).
# A database error (exit 70) is always a hard failure.
#
# PHP settings: this wrapper passes -d memory_limit=256M itself. Nothing is installed in the global php.ini.
#
# release-path defaults to /var/www/ttl-wp/<target>/current. It must resolve to /var/www/ttl-releases/<target>/<12 hex>.
# Exit codes: 64 usage, 65 bad release path, 66 release or wp-config not readable or not valid, 70 DB/unknown, 71 live not installed.
set -euo pipefail

readonly WP_BIN=/usr/local/bin/wp
readonly PHP_BIN=/usr/bin/php
readonly SITE_BASE=/var/www/ttl-wp
readonly RELEASES=/var/www/ttl-releases
readonly CUTOVER_FLAG=/opt/trustedtechleader/CUTOVER_DONE

usage() {
  echo "usage: ttl-wp-maint <live|staging> <installed|check|activate|update-db|cache-flush|rewrite-flush|cron-due> [release-path]" >&2
  exit 64
}

[[ $# -ge 2 && $# -le 3 ]] || usage
target=$1
sub=$2
rel=${3:-$SITE_BASE/$target/current}

case "$target" in
  live|staging) ;;
  *) usage ;;
esac
case "$sub" in
  installed|check|activate|update-db|cache-flush|rewrite-flush) ;;
  cron-due)
    [[ $target == live ]] || usage
    ;;
  *) usage ;;
esac

# Work from a directory the deploy user does not control (wp-cli reads wp-cli.yml from the current directory).
cd /var/lib/ttl-wp || { echo "ttl-wp-maint: /var/lib/ttl-wp missing" >&2; exit 66; }

rel_real=$(readlink -f -- "$rel") || { echo "ttl-wp-maint: release path not found: $rel" >&2; exit 66; }
if ! [[ $rel_real =~ ^${RELEASES}/${target}/[0-9a-f]{12}$ ]]; then
  echo "ttl-wp-maint: release path is not under $RELEASES/$target" >&2
  exit 65
fi
conf=$rel_real/wp-config.php
if [[ ! -r $conf ]]; then
  echo "ttl-wp-maint: wp-config.php is not readable by $(id -un)" >&2
  exit 66
fi
if [[ ! -d $rel_real/wp-content/uploads ]]; then
  echo "ttl-wp-maint: wp-content/uploads is missing or not readable by $(id -un)" >&2
  exit 66
fi
# The template must load WordPress. A file generated before this line existed would silently serve nothing useful.
if ! grep -qF "require_once ABSPATH . 'wp-settings.php';" "$conf"; then
  echo "ttl-wp-maint: wp-config.php has no wp-settings.php require (template out of date; see plan section 4.6)" >&2
  exit 66
fi

export HOME=/var/lib/ttl-wp
export WP_CLI_CACHE_DIR=/var/cache/ttl-wp-cli

wp_run() {
  "$PHP_BIN" -d memory_limit=256M -d max_execution_time=0 "$WP_BIN" --path="$rel_real" --no-color "$@"
}

echo "ttl-wp-maint: $(date -u +%FT%TZ) target=$target sub=$sub release=${rel_real##*/}" >&2

# Cutover flag state. If the flag cannot be checked (the parent directory is not searchable by ttlwp), the answer is
# "unknown", and unknown is treated as live (fail safe).
cutover_state() {
  if [[ -e $CUTOVER_FLAG ]]; then echo live; return; fi
  if [[ -x /opt/trustedtechleader ]]; then echo staging-or-pre; return; fi
  echo unknown
}

# Install status. Returns 0 installed, 3 cleanly not installed, 70 anything else.
install_status() {
  # --skip-plugins/--skip-themes: install status must not depend on plugin code loading.
  if wp_run core is-installed --skip-plugins --skip-themes >/dev/null 2>&1; then
    return 0
  fi
  # is-installed also fails when the database is unreachable. db check tells the two apart.
  if wp_run db check >/dev/null 2>&1; then
    return 3
  fi
  return 70
}

if [[ $sub == installed ]]; then
  rc=0
  install_status || rc=$?
  case $rc in
    0) echo "installed"; exit 0 ;;
    3) echo "not installed"; exit 3 ;;
    *) echo "database error or unknown install state" >&2; exit 70 ;;
  esac
fi

if [[ $sub == check ]]; then
  wp_run core version
  rc=0
  install_status || rc=$?
  case $rc in
    0) echo "core: installed"; wp_run option get siteurl ;;
    3) echo "core: NOT installed yet (owner runs wp core install, plan section 4.5)" ;;
    *) echo "core: database error" >&2; exit 70 ;;
  esac
  wp_run db check
  exit 0
fi

# Maintenance subcommands.
rc=0
install_status || rc=$?
case $rc in
  0) ;;
  3)
    # Only the live target can be in production. Its flag decides whether a skip is allowed at all.
    if [[ $target == live && $(cutover_state) != staging-or-pre ]]; then
      echo "ttl-wp-maint: live is not installed but the cutover flag is set or unknown; refusing $sub" >&2
      exit 71
    fi
    echo "ttl-wp-maint: WordPress is not installed on $target yet; skipping $sub" >&2
    exit 0
    ;;
  *)
    echo "ttl-wp-maint: database error; refusing $sub" >&2
    exit 70
    ;;
esac

case "$sub" in
  activate)
    wp_run theme is-active ttl || wp_run theme activate ttl
    for plugin in ttl-core ttl-booking; do
      wp_run plugin is-active "$plugin" || wp_run plugin activate "$plugin"
    done
    ;;
  update-db) wp_run core update-db ;;
  cache-flush) wp_run cache flush ;;
  rewrite-flush) wp_run rewrite flush ;;
  cron-due) wp_run cron event run --due-now --quiet ;;
esac
