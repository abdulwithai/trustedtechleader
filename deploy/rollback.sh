#!/usr/bin/env bash
# rollback.sh: point <target>/current back at an earlier release, reload php-fpm, health check. No database change.
#
# Usage (deploy user, from the repo checkout):
#   rollback.sh <live|staging> [--to <sha12>] [--dry-run]
#       Without --to: the previous release is taken from the switch history file
#       /var/www/ttl-wp/<target>/history (one sha12 per line, appended by deploy.sh on every successful switch).
#       "Previous" = the most recent sha in the history that differs from the current one and is NOT in
#       /var/www/ttl-wp/<target>/failed (releases that failed a health check are recorded there by deploy.sh).
#       Mtimes are not used.
#       With --to: that release must still exist under /var/www/ttl-releases/<target>/ (pruning keeps the last 5).
#
# Locking: the same lock as deploy.sh (/opt/trustedtechleader/.deploy.lock, wait up to 5 minutes), so a rollback
# never overlaps a deploy. The symlink is swapped through a unique temporary name.
#
# Root-only database restore (run the INSTALLED copy as root; the deploy user cannot):
#   sudo /usr/local/sbin/ttl-wp-rollback --restore-db <live|staging> <backup-set-dir> --i-understand-this-replaces-the-database [--force]
#       0. <backup-set-dir> must resolve under /var/backups/ttl-wp/<target>/, and /opt/trustedtechleader/HOLD must
#          exist (create it first to freeze deploys). --force skips the HOLD check and is for the owner only.
#          Takes the deploy lock (/opt/trustedtechleader/.deploy.lock).
#       1. takes a fresh backup of the target (/usr/local/sbin/ttl-wp-backup <target>)
#       2. verifies SHA256SUMS of <backup-set-dir> (refuses on a mismatch)
#       3. loads db.sql.gz into the target database through the root socket login
#       The code is not changed by this. Use the release rollback above if the code must change too.
#
# This script never touches nginx. The vhost rollback (the static site comes back) is cutover-checklist.md, section R.
# Installed as /usr/local/sbin/ttl-wp-rollback (0755 root) by server-provision.sh.
set -euo pipefail

readonly BASE=/opt/trustedtechleader
readonly LOCK_FILE=$BASE/.deploy.lock
readonly RELEASES=/var/www/ttl-releases
readonly SITE_BASE=/var/www/ttl-wp
readonly LIVE_HOST=${LIVE_HOST:-trustedtechleader.com}
readonly LIVE_PORT=${LIVE_PORT:-8080}
readonly STAGE_PORT=${STAGE_PORT:-8081}

usage() {
  cat >&2 <<'EOF'
usage: rollback.sh <live|staging> [--to <sha12>] [--dry-run]
       sudo /usr/local/sbin/ttl-wp-rollback --restore-db <live|staging> <backup-set-dir> --i-understand-this-replaces-the-database [--force]
EOF
  exit 64
}

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

http_200() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H "Host: $2" "$1") || return 1
  [[ $code == 200 ]]
}

health_ok() {
  local target=$1 base host attempt
  if [[ $target == live ]]; then
    base="http://127.0.0.1:$LIVE_PORT"; host=$LIVE_HOST
  else
    base="http://127.0.0.1:$STAGE_PORT"; host="127.0.0.1:$STAGE_PORT"
  fi
  for attempt in 1 2 3 4 5; do
    if http_200 "$base/" "$host" && http_200 "$base/api/booking/config" "$host"; then
      return 0
    fi
    sleep 4
  done
  return 1
}

restore_db() {
  local target=$1 set_dir=$2 force=$3 db real
  [[ $EUID -eq 0 ]] || die "--restore-db must run as root (use /usr/local/sbin/ttl-wp-rollback)"
  case "$target" in
    live) db=ttl_wp ;;
    staging) db=ttl_wp_staging ;;
    *) usage ;;
  esac
  # Only backup sets written by ttl-wp-backup. The path is resolved first, so a symlink cannot point elsewhere.
  real=$(readlink -f -- "$set_dir") || die "$set_dir does not exist"
  [[ $real == /var/backups/ttl-wp/$target/* ]] || die "$real is not under /var/backups/ttl-wp/$target/; refusing"
  [[ -f $real/db.sql.gz && -f $real/SHA256SUMS ]] || die "$real is not a complete backup set"
  # A restore must not run while deploys are live. HOLD is the freeze marker; --force overrides it knowingly.
  if [[ ! -e $BASE/HOLD && $force -ne 1 ]]; then
    die "$BASE/HOLD is absent: create it to freeze deploys first (or pass --force)"
  fi
  # Same lock as deploy.sh and rollback: no deploy or release rollback overlaps the restore.
  exec 9>"$LOCK_FILE"
  flock -w 300 9 || die "a deploy holds $LOCK_FILE; try again after it finishes"
  ( cd "$real" && sha256sum -c SHA256SUMS ) || die "checksum mismatch in $real; not restoring"
  gzip -t "$real/db.sql.gz"
  [[ -x /usr/local/sbin/ttl-wp-backup ]] || die "/usr/local/sbin/ttl-wp-backup is missing; run server-provision.sh"
  log "fresh backup of $db before the restore"
  /usr/local/sbin/ttl-wp-backup "$target" 9>&-
  log "restoring $real/db.sql.gz into $db"
  gunzip -c "$real/db.sql.gz" | mariadb "$db"
  log "restore done. If the code must change too: rollback.sh $target --to <sha12>"
}

# Root restore path (installed copy).
if [[ ${1:-} == --restore-db ]]; then
  restore_force=0
  case $# in
    4) [[ ${4:-} == --i-understand-this-replaces-the-database ]] || usage ;;
    5)
      [[ ${4:-} == --i-understand-this-replaces-the-database && ${5:-} == --force ]] || usage
      restore_force=1
      ;;
    *) usage ;;
  esac
  restore_db "$2" "$3" "$restore_force"
  exit 0
fi

[[ $# -ge 1 ]] || usage
target=$1
shift
to=""
dry=0
while (( $# )); do
  case "$1" in
    --to)
      to=${2:-}
      [[ -n $to ]] || usage
      shift
      ;;
    --dry-run) dry=1 ;;
    *) usage ;;
  esac
  shift
done
case "$target" in
  live|staging) ;;
  *) usage ;;
esac

site=$SITE_BASE/$target
history=$site/history
failed=$site/failed
[[ -L $site/current ]] || die "$site/current is not a symlink; nothing to roll back"

# Same lock as deploy.sh (fd 9). Waits up to 5 minutes for a running deploy to finish.
exec 9>"$LOCK_FILE"
flock -w 300 9 || die "a deploy holds $LOCK_FILE; try again after it finishes"

current_real=$(readlink -f -- "$site/current")
current_sha=${current_real##*/}

if [[ -n $to ]]; then
  [[ $to =~ ^[0-9a-f]{12}$ ]] || die "--to must be a 12-character release id"
  dest=$RELEASES/$target/$to
  [[ -d $dest ]] || die "$dest does not exist (pruned?). Choose another release or restore from a backup."
  if [[ -f $failed ]] && grep -qx "$to" "$failed"; then
    log "WARNING: $to failed a health check earlier (see $failed); rolling back to it anyway because --to was given"
  fi
else
  [[ -s $history ]] || die "no switch history at $history; use --to <sha12>"
  dest_sha=$(awk -v cur="$current_sha" -v failed_file="$failed" '
    BEGIN {
      while ((getline line < failed_file) > 0) bad[line] = 1
    }
    NF { a[++n] = $1 }
    END {
      for (i = n; i > 0; i--) if (a[i] != cur && !(a[i] in bad)) { print a[i]; exit }
    }' "$history" 2>/dev/null || true)
  [[ -n $dest_sha ]] || die "no earlier healthy release in the history to roll back to; use --to <sha12>"
  dest=$RELEASES/$target/$dest_sha
  [[ -d $dest ]] || die "$dest does not exist (pruned?). Use --to <sha12>."
fi

log "$target: $current_sha -> ${dest##*/}"
if (( dry )); then
  log "dry-run: nothing changed"
  exit 0
fi

# Dashboard-install layout: point the shared plugin and theme links at the release we return to (skipped for a release
# built with the older layout, which has no ttl-plugins folder). rollback.sh runs as root, so it may write the folders.
shared=/var/www/ttl-wp-shared/$target
if [[ -d $dest/wp-content/ttl-plugins && -d $shared/plugins && -d $shared/themes ]]; then
  for name in ttl-core ttl-booking; do
    ltmp=$(mktemp -u "$shared/plugins/.link.XXXXXX"); ln -s -- "$dest/wp-content/ttl-plugins/$name" "$ltmp"; mv -T -- "$ltmp" "$shared/plugins/$name"
  done
  ltmp=$(mktemp -u "$shared/themes/.link.XXXXXX"); ln -s -- "$dest/wp-content/ttl-themes/ttl" "$ltmp"; mv -T -- "$ltmp" "$shared/themes/ttl"
fi
tmp=$(mktemp -u "$site/.current.XXXXXX")
ln -s -- "$dest" "$tmp"
mv -T -- "$tmp" "$site/current"
echo "${dest##*/}" >> "$history"
sudo -n /usr/bin/systemctl reload php8.3-fpm 9>&-
if ! health_ok "$target"; then
  die "health check failed after rollback; check the logs and the vhost (cutover-checklist.md, section R)"
fi
log "rollback ok: $target now serves ${dest##*/}"
