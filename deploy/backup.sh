#!/usr/bin/env bash
# ttl-wp-backup: database dump, uploads archive and a copy of wp-config.php for one target. Runs as root.
# Installed root-owned at /usr/local/sbin/ttl-wp-backup (0755) by server-provision.sh. The deploy user may run exactly
# "sudo /usr/local/sbin/ttl-wp-backup live" and "... staging" (see sudoers/ttl-wp-deploy.sudoers). deploy.sh calls it
# before every live change.
#
# Usage:
#   sudo ttl-wp-backup <live|staging>
#   RETAIN_DAYS=14 (default) sets how long complete backup sets are kept.
#
# Exit codes: 64 usage, 66 missing source, 74 low disk, 75 is reserved for deploy.sh's HOLD (not used here),
# 76 backup lock busy, 77 not root, 78 special files (FIFO, socket, device) under uploads.
#
# The dump uses the root unix-socket login of MariaDB (no password is read or written here). UNVERIFIED on the server:
# that root@localhost authenticates through unix_socket (Ubuntu default).
#
# Output: /var/backups/ttl-wp/<target>/<UTC stamp>/{db.sql.gz, uploads.tar.gz, wp-config.php, SHA256SUMS}
# The tree is root-only (0700 directories, 0600 files). It holds personal data (bookings, leads) and the salts.
set -euo pipefail

usage() {
  echo "usage: ttl-wp-backup <live|staging>" >&2
  exit 64
}

[[ $# -eq 1 ]] || usage
target=$1
case "$target" in
  live) db=ttl_wp ;;
  staging) db=ttl_wp_staging ;;
  *) usage ;;
esac

if [[ $EUID -ne 0 ]]; then
  echo "ttl-wp-backup: must run as root" >&2
  exit 77
fi

exec 8>/run/lock/ttl-wp-backup.lock
flock -w 900 8 || { echo "ttl-wp-backup: another backup holds the lock" >&2; exit 76; }

retain_days=${RETAIN_DAYS:-14}
[[ $retain_days =~ ^[0-9]+$ ]] || { echo "ttl-wp-backup: RETAIN_DAYS must be a whole number" >&2; exit 64; }

root_dir=/var/www/ttl-wp-shared/$target
backup_root=/var/backups/ttl-wp
backup_dir=$backup_root/$target

umask 077
install -d -m 0700 -o root -g root "$backup_root"
install -d -m 0700 -o root -g root "$backup_dir"

[[ -f $root_dir/wp-config.php ]] || { echo "ttl-wp-backup: missing $root_dir/wp-config.php" >&2; exit 66; }
[[ -d $root_dir/uploads ]] || { echo "ttl-wp-backup: missing $root_dir/uploads" >&2; exit 66; }
# tar must not archive or block on special files (FIFO, socket, device). Refuse instead.
if [[ -n $(find "$root_dir/uploads" \( -type p -o -type s -o -type b -o -type c \) -print -quit) ]]; then
  echo "ttl-wp-backup: special files under $root_dir/uploads; refusing" >&2
  exit 78
fi

free_kb=$(df -Pk "$backup_dir" | awk 'NR==2 {print $4}')
if (( free_kb < 2 * 1024 * 1024 )); then
  echo "ttl-wp-backup: less than 2 GB free on the backup volume; refusing" >&2
  exit 74
fi

stamp=$(date -u +%Y%m%dT%H%M%SZ)
tmp=$(mktemp -d "$backup_dir/.tmp.XXXXXX")
trap 'rm -rf -- "$tmp"' EXIT

mariadb-dump --single-transaction --routines --triggers --events "$db" | gzip -9 > "$tmp/db.sql.gz"
gzip -t "$tmp/db.sql.gz"
tar -C "$root_dir" -czf "$tmp/uploads.tar.gz" uploads
install -m 0600 -o root -g root "$root_dir/wp-config.php" "$tmp/wp-config.php"
( cd "$tmp" && sha256sum db.sql.gz uploads.tar.gz wp-config.php > SHA256SUMS )
chmod 0600 "$tmp"/*
mv -- "$tmp" "$backup_dir/$stamp"
trap - EXIT

# Leftovers from interrupted runs, then sets older than the retention window.
find "$backup_dir" -mindepth 1 -maxdepth 1 -type d -name '.tmp.*' -mmin +120 -exec rm -rf -- {} +
find "$backup_dir" -mindepth 1 -maxdepth 1 -type d -name '20*T*Z' -mtime +"$retain_days" -exec rm -rf -- {} +

echo "ttl-wp-backup: ok $backup_dir/$stamp"
