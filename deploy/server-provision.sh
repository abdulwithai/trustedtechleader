#!/usr/bin/env bash
# server-provision.sh: idempotent provisioning of the WordPress stack on the production host (Ubuntu 24.04).
# Run as root after the owner has approved the change. Re-running is safe: each step checks before it changes.
#
# Usage:
#   sudo bash /root/ttl-deploy-<sha40>/deploy/server-provision.sh --wp-version X.Y.Z --wp-cli-version X.Y.Z \
#        --wp-cli-sha256 HEX --source /root/ttl-deploy-<sha40> --expect-commit <sha40> --i-have-owner-approval [--adopt-existing-db]
#   bash deploy/server-provision.sh --dry-run --wp-version X.Y.Z --wp-cli-version X.Y.Z --wp-cli-sha256 HEX [--source DIR]
#
# THE TRUST MODEL (review round 3, M4). Root never reads git and never runs anything from a deploy-user-writable tree.
# The owner exports the reviewed commit into a root-only directory first (checklist P5, M10):
#     sudo install -d -m 0700 /root/ttl-deploy-<sha40>
#     sudo -u trustedtechleader git -C /opt/trustedtechleader/wp-repo archive <sha40> deploy | sudo tar -x --no-same-owner -C /root/ttl-deploy-<sha40>
#     sudo chown -R root:root /root/ttl-deploy-<sha40> && sudo chmod -R go-w /root/ttl-deploy-<sha40>
# Then this script, run from that root-only copy, does the following to --source:
#   - the directory must be named ttl-deploy-<--expect-commit>, owned by root, with no group/other write bits;
#   - it must contain only regular files and directories, all owned by root (no symlinks, FIFOs or devices);
#   - every file it installs is read from that tree with plain reads. No git call runs as root, and no hook, filter
#     or config file from a repository is read.
# What the hash pins: the content of the files in the export, i.e. what `git archive <sha>` produces. It does not prove
# who wrote the commit; the owner's review of the diff does that (checklist M10). Residual risks, decision D27: git
# archive is run by the deploy user and honours .git/info/attributes (export-ignore, export-subst), which the deploy
# user can write; and the owner must check the export's contents (the script checks types and owners only).
# wp-cli runs as root only from `/` with --path, --skip-plugins, --skip-themes and WP_CLI_CONFIG_PATH=/dev/null.
#
#   --wp-version      WordPress core version to pin (no default).
#   --wp-cli-version  WP-CLI release; --wp-cli-sha256 is the SHA-256 of its wp-cli-<version>.phar, from the release page.
#   --source DIR      the export of deploy/ at the reviewed commit. Real run: root-only copy under /root. Dry run: any
#                     checkout's root directory that contains deploy/ (for example the working tree, to read it).
#   --expect-commit   the full 40-character commit the export was made from. Required for a real run.
#   --adopt-existing-db  allowed only when a MySQL/MariaDB server already exists. This run then creates only the
#                     database and the user. It does NOT install, configure, restart or harden the server, and it does
#                     not touch the root account. Decision D28.
#   --dry-run         prints every step and changes nothing. It does not need root or the approval flag.
#
# Steps (each prints [ok] when nothing had to change):
#    P1 read-only: existing MySQL/MariaDB packages and listeners, listeners on 8080 and 8081
#    1 packages: mariadb-server (not in adopt mode), php8.3-mysql
#    2 MariaDB: bind 127.0.0.1, skip-name-resolve, remove anonymous and test accounts (not in adopt mode)
#    3 databases and users: ttl_wp (live) and ttl_wp_staging, passwords generated once, kept in root-only env files
#    4 system user ttlwp, directories, owners and modes
#    5 WP-CLI phar, checksum verified, /usr/local/bin/wp
#    6 WordPress core in /var/www/ttl-wp-core/<version> (staged, verified, then moved into place), current symlink
#    7 wp-config.php per target in /var/www/ttl-wp-shared/<target>, written once, never overwritten
#    8 root-owned copies of the maintenance, backup and rollback scripts in /usr/local/sbin (from --expect-commit)
#    9 php-fpm pool "ttl-wp" (from --expect-commit), configtest, reload. No global php.ini change.
#   10 logrotate (ttl-wp, ttl-wp-deploy, with su and maxage) and /etc/cron.d/ttl-wp (live cron only after CUTOVER_DONE, under flock)
#
# Base directories for every installed path (review round 3, m11). Relative to the root of --source (the root copy):
#   deploy/ttl-wp-maint.sh, deploy/backup.sh, deploy/rollback.sh -> /usr/local/sbin/{ttl-wp-maint,ttl-wp-backup,ttl-wp-rollback}
#   deploy/php/ttl-wp-fpm-pool.conf -> /etc/php/8.3/fpm/pool.d/ttl-wp.conf
# Not installed by this script (run by hand from the same root copy, checklist P5 and P9): the sudoers snippet
# deploy/sudoers/ttl-wp-deploy.sudoers -> /etc/sudoers.d/ttl-wp-deploy, and the nginx files under deploy/nginx/.
#
# It does NOT: enable any nginx site or change nginx, install the sudoers snippet, touch /var/www/trustedtechleader.com,
# the ttl-booking service, or /var/lib/ttl-booking. Those are separate, reviewed steps (cutover-checklist.md).
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive

usage() {
  cat <<'EOF'
usage: server-provision.sh --wp-version X.Y.Z --wp-cli-version X.Y.Z --wp-cli-sha256 HEX [--source DIR] [--expect-commit SHA40]
                           [--adopt-existing-db] [--dry-run] [--i-have-owner-approval]
The full description is at the top of this file (deploy/server-provision.sh).
EOF
  exit "${1:-0}"
}

DRY=0
APPROVED=0
ADOPT=0
WP_VERSION=""
CLI_VERSION=""
CLI_SHA=""
SOURCE=""
EXPECT=""

while (( $# )); do
  case "$1" in
    --wp-version) WP_VERSION=${2:-}; shift ;;
    --wp-cli-version) CLI_VERSION=${2:-}; shift ;;
    --wp-cli-sha256) CLI_SHA=${2:-}; shift ;;
    --source) SOURCE=${2:-}; shift ;;
    --expect-commit) EXPECT=${2:-}; shift ;;
    --adopt-existing-db) ADOPT=1 ;;
    --dry-run) DRY=1 ;;
    --i-have-owner-approval) APPROVED=1 ;;
    -h|--help) usage 0 ;;
    *) echo "server-provision.sh: unknown argument: $1" >&2; usage 64 ;;
  esac
  shift
done

die() { echo "ERROR: $*" >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }
note_ok() { echo "[ok] $*"; }
run() {
  if (( DRY )); then
    echo "[dry-run] $*"
  else
    echo "[run] $*"
    "$@"
  fi
}

[[ $WP_VERSION =~ ^[0-9]+\.[0-9]+(\.[0-9]+)?$ ]] || die "--wp-version X.Y.Z is required"
[[ $CLI_VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "--wp-cli-version X.Y.Z is required"
[[ $CLI_SHA =~ ^[0-9a-f]{64}$ ]] || die "--wp-cli-sha256 (64 hex characters) is required"
[[ -n $SOURCE ]] || die "--source DIR is required (the export of deploy/ at the reviewed commit, see the header)"
[[ -d $SOURCE ]] || die "--source $SOURCE is not a directory"
SOURCE=$(cd -- "$SOURCE" && pwd -P) || die "cannot enter --source"
if [[ -n $EXPECT ]]; then
  [[ $EXPECT =~ ^[0-9a-f]{40}$ ]] || die "--expect-commit must be the full 40-character commit id"
fi

if (( ! DRY )); then
  [[ $EUID -eq 0 ]] || die "run as root (or use --dry-run)"
  (( APPROVED )) || die "refusing to run without --i-have-owner-approval (the owner signs off on cutover-checklist.md, step P4)"
  [[ -n $EXPECT ]] || die "--expect-commit <sha40> is required for a real run"
  [[ $(basename -- "$SOURCE") == "ttl-deploy-$EXPECT" ]] \
    || die "--source must be the export directory named ttl-deploy-$EXPECT (got $(basename -- "$SOURCE"))"
  [[ $SOURCE == /root/* ]] || die "--source must be under /root (the root-only export, checklist P5)"
  [[ $(stat -c '%U %a' -- "$SOURCE") =~ ^root\ [0-7]{3}$ ]] || die "$SOURCE is not owned by root"
  bad_owner=$(find "$SOURCE" ! -user root -print -quit)
  [[ -z $bad_owner ]] || die "$bad_owner is not owned by root"
  bad_type=$(find "$SOURCE" ! -type f ! -type d -print -quit)
  [[ -z $bad_type ]] || die "$bad_type is a symlink, FIFO, device or socket; refusing the export"
  bad_mode=$(find "$SOURCE" -perm /022 -print -quit)
  [[ -z $bad_mode ]] || die "$bad_mode is writable by group or others; refusing the export"
fi
# Root never runs from a relative path or from a directory the script does not own: cwd is /, and wp-cli is run with
# an explicit --path and no configuration file (see wp_root).
cd /
if [[ -f /etc/os-release ]]; then
  . /etc/os-release
fi
[[ ${VERSION_ID:-} == 24.04 ]] || echo "WARNING: this host reports ${VERSION_ID:-no os-release}; the plan was written for Ubuntu 24.04"

ROOT_TMP=$(mktemp -d)
cleanup() { rm -rf -- "$ROOT_TMP"; }
trap cleanup EXIT

# ---- where the installed files come from: plain reads from --source. No git runs as root.
[[ -f $SOURCE/deploy/ttl-wp-maint.sh ]] || die "$SOURCE/deploy/ttl-wp-maint.sh not found"
if [[ -n $EXPECT ]]; then
  echo "[ok] installing from the export of commit $EXPECT (content pinned by that commit; see the header)"
else
  echo "[dry-run] no --expect-commit: files are read from $SOURCE (dry run only)"
fi

# src_file <path relative to --source> <destination file>
src_file() {
  [[ -f $SOURCE/$1 && ! -L $SOURCE/$1 ]] || die "$1 is missing from $SOURCE"
  cp -- "$SOURCE/$1" "$2"
}

# wp_root <wp-cli args...>: WP-CLI as root, only from / with an explicit path and no config file or plugins.
wp_root() {
  (cd / && WP_CLI_CONFIG_PATH=/dev/null /usr/bin/php /usr/local/bin/wp --allow-root --skip-plugins --skip-themes "$@")
}

LIVE_DB=ttl_wp
STAGE_DB=ttl_wp_staging
ENV_LIVE=/etc/ttl-wp/db.env
ENV_STAGE=/etc/ttl-wp/db-staging.env
LIVE_HOME=https://trustedtechleader.com
STAGE_HOME=http://127.0.0.1:8081

# write_file <path> <mode>: content on stdin, root:root. Returns 0 when the file changed (or would change), 1 when identical.
write_file() {
  local path=$1 mode=$2 tmp
  tmp=$(mktemp -p "$ROOT_TMP")
  cat > "$tmp"
  if [[ -f $path ]] && cmp -s "$tmp" "$path"; then
    note_ok "$path unchanged"
    return 1
  fi
  if (( DRY )); then
    echo "[dry-run] would write $path (mode $mode, root:root)"
  else
    install -m "$mode" -o root -g root "$tmp" "$path"
    echo "[run] wrote $path"
  fi
  return 0
}

# copy_if_changed <src> <dst> <mode>: root:root copy, returns 0 when it changed.
copy_if_changed() {
  local src=$1 dst=$2 mode=$3
  if [[ -f $dst ]] && cmp -s "$src" "$dst"; then
    note_ok "$dst unchanged"
    return 1
  fi
  if (( DRY )); then
    echo "[dry-run] would install $src -> $dst (mode $mode)"
  else
    install -m "$mode" -o root -g root "$src" "$dst"
    echo "[run] installed $dst"
  fi
  return 0
}

dir() { # dir <mode> <owner> <group> <path>
  if (( DRY )); then
    echo "[dry-run] install -d -m $1 -o $2 -g $3 $4"
  else
    install -d -m "$1" -o "$2" -g "$3" "$4"
  fi
}

gen_salt() { openssl rand -base64 64 | tr -d '\n'; }

read_env_value() { # read_env_value <file> <KEY>
  [[ -f $1 ]] || return 0
  sed -n "s/^$2=//p" "$1" | head -n1
}

# ---------------------------------------------------------------- P1 existing database server (read only)
step "P1 existing database server and listeners (read only)"
db_pkgs=$(dpkg-query -W -f='${Package} ${Status}\n' 2>/dev/null \
  | grep -E '^(mariadb|mysql)-(server|server-core)[^ ]* install ok installed' | cut -d' ' -f1 || true)
db_listen=""
ports_8080_8081=""
if command -v ss >/dev/null 2>&1; then
  db_listen=$(ss -ltn 2>/dev/null | grep -E ':3306\b' || true)
  ports_8080_8081=$(ss -ltn 2>/dev/null | grep -E ':808[01]\b' || true)
fi
echo "database packages installed: ${db_pkgs:-none}"
echo "listeners on 3306:           ${db_listen:-none}"
echo "listeners on 8080 and 8081:  ${ports_8080_8081:-none (expected before the vhosts are enabled)}"
if [[ -n $db_pkgs || -n $db_listen ]]; then
  if (( ADOPT )); then
    echo "[adopt] an existing database server is present: this run will NOT install, configure, restart or harden it"
  elif (( DRY )); then
    echo "[dry-run] an existing database server is present: a real run would refuse without --adopt-existing-db"
  else
    die "an existing MySQL/MariaDB server is present (packages or a listener on 3306). Stop, review, and re-run with --adopt-existing-db only if the owner accepts sharing that server (decision D28)."
  fi
fi

# ---------------------------------------------------------------- 1 packages
step "1 packages"
missing=()
if (( ! ADOPT )); then
  dpkg -s mariadb-server >/dev/null 2>&1 || missing+=(mariadb-server)
fi
dpkg -s php8.3-mysql >/dev/null 2>&1 || missing+=(php8.3-mysql)
dpkg -s acl >/dev/null 2>&1 || missing+=(acl)   # setfacl, used in step 4 (traverse grant for ttlwp)
if (( ${#missing[@]} > 0 )); then
  run apt-get update -qq
  # UNVERIFIED: installing php8.3-mysql may restart or reload php8.3-fpm and so briefly drop the legacy site's PHP.
  # Run this step inside the approved window.
  echo "[note] installing packages may restart php8.3-fpm (UNVERIFIED); run in the approved window" >&2
  run apt-get install -y --no-install-recommends "${missing[@]}"
else
  note_ok "required packages are installed (or not needed in adopt mode)"
fi

# ---------------------------------------------------------------- 2 MariaDB
step "2 MariaDB configuration and hardening"
if (( ADOPT )); then
  note_ok "adopt mode: the existing server is not configured, restarted or hardened by this run"
else
  if write_file /etc/mysql/mariadb.conf.d/99-ttl-wp.cnf 0644 <<'CNF'
# TTL WordPress (server-provision.sh). Local access only.
[mysqld]
bind-address = 127.0.0.1
skip-name-resolve
local-infile = 0
CNF
  then
    run systemctl restart mariadb
  fi

  harden_sql=$(mktemp -p "$ROOT_TMP")
  cat > "$harden_sql" <<'SQL'
DELETE FROM mysql.global_priv WHERE User = '';
DELETE FROM mysql.global_priv WHERE User = 'root' AND Host NOT IN ('localhost', '127.0.0.1', '::1');
DROP DATABASE IF EXISTS test;
DELETE FROM mysql.db WHERE Db = 'test' OR Db = 'test\_%';
FLUSH PRIVILEGES;
SQL
  if (( DRY )); then
    echo "[dry-run] would run the hardening statements through the root socket login"
  else
    mariadb --protocol=socket < "$harden_sql"
    echo "[run] hardening statements applied (idempotent)"
  fi
fi

# ---------------------------------------------------------------- 3 databases and users
step "3 databases and users"
create_db() { # create_db <db> <user> <envfile>
  local db=$1 user=$2 envf=$3 pw sql n
  pw=$(read_env_value "$envf" DB_PASSWORD)
  if (( ! DRY )); then
    # A user that already exists but has no env file on this host has a password nobody here knows. Never reset it.
    n=$(mariadb --protocol=socket -N -B -e "SELECT COUNT(*) FROM mysql.user WHERE User='$user'")
    if [[ $n != 0 && -z $pw ]]; then
      die "database user $user already exists and $envf is missing; refusing to reset its password"
    fi
  fi
  if [[ -z $pw ]]; then
    pw=$(openssl rand -hex 24)
    write_file "$envf" 0600 <<ENV
DB_NAME=$db
DB_USER=$user
DB_PASSWORD=$pw
DB_HOST=localhost
ENV
  else
    note_ok "$envf exists; its password is reused"
  fi
  sql=$(mktemp -p "$ROOT_TMP")
  cat > "$sql" <<SQL
CREATE DATABASE IF NOT EXISTS \`$db\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_520_ci;
CREATE USER IF NOT EXISTS '$user'@'localhost' IDENTIFIED BY '$pw';
ALTER USER '$user'@'localhost' IDENTIFIED BY '$pw';
GRANT ALL PRIVILEGES ON \`$db\`.* TO '$user'@'localhost';
FLUSH PRIVILEGES;
SQL
  if (( DRY )); then
    echo "[dry-run] would create database $db and user $user (password not shown)"
  else
    mariadb --protocol=socket < "$sql"
    echo "[run] database $db and user $user are in place"
  fi
}
dir 0700 root root /etc/ttl-wp
create_db "$LIVE_DB" ttl_wp "$ENV_LIVE"
create_db "$STAGE_DB" ttl_wp_staging "$ENV_STAGE"

# ---------------------------------------------------------------- 4 user, directories
step "4 system user and directories"
if id -u ttlwp >/dev/null 2>&1; then
  note_ok "user ttlwp exists"
else
  run useradd --system --home-dir /var/lib/ttl-wp --no-create-home --shell /usr/sbin/nologin ttlwp
fi
if id -u trustedtechleader >/dev/null 2>&1; then
  note_ok "deploy user trustedtechleader exists"
elif (( DRY )); then
  echo "[dry-run] NOTE: deploy user trustedtechleader is missing on this machine (fine for a workstation dry run)"
else
  die "deploy user trustedtechleader does not exist"
fi
# ttlwp must traverse /opt/trustedtechleader to read CUTOVER_DONE (cron guard, maint cutover_state). The directory holds
# the legacy repo and env files, so the grant is an ACL for ttlwp only: traverse (x), no read, no listing, no o+x.
if (( DRY )); then
  echo "[dry-run] setfacl -m u:ttlwp:x /opt/trustedtechleader"
else
  setfacl -m u:ttlwp:x /opt/trustedtechleader
fi
if (( ! DRY )); then
  sudo -n -u ttlwp test -x /opt/trustedtechleader && echo "[ok] ttlwp can traverse /opt/trustedtechleader" \
    || die "ttlwp cannot traverse /opt/trustedtechleader (setfacl failed or the filesystem has no ACL support)"
else
  echo "[dry-run] check: sudo -n -u ttlwp test -x /opt/trustedtechleader"
fi
# Importer code (plan section 8, "Copy the importer to the server"): outside /opt. Written by root, readable by ttlwp
# through the group, not by anyone else. Legacy data is copied to /var/tmp (checklist C4), not here.
dir 0750 root ttlwp /var/lib/ttl-wp/import
dir 0755 root root /var/www/ttl-wp-core
dir 0755 root root /var/www/ttl-wp-shared
dir 0755 root root /var/www/ttl-wp-shared/live
dir 0755 root root /var/www/ttl-wp-shared/staging
dir 0750 ttlwp www-data /var/www/ttl-wp-shared/live/uploads
dir 0750 ttlwp www-data /var/www/ttl-wp-shared/staging/uploads
# Dashboard installs: writable plugin and theme folders (setgid, group = deploy user so deploy.sh and rollback.sh can keep the
# links to the repo plugins current). Releases link wp-content/plugins and wp-content/themes here.
for t in live staging; do
  dir 0750 ttlwp ttlwp /var/www/ttl-wp-shared/$t/upgrade
  dir 0750 ttlwp ttlwp /var/www/ttl-wp-shared/$t/upgrade-temp-backup
  dir 2775 ttlwp trustedtechleader /var/www/ttl-wp-shared/$t/plugins
  dir 2775 ttlwp trustedtechleader /var/www/ttl-wp-shared/$t/themes
done
dir 0755 root root /var/www/ttl-wp
dir 0755 trustedtechleader trustedtechleader /var/www/ttl-wp/live
dir 0755 trustedtechleader trustedtechleader /var/www/ttl-wp/staging
dir 0755 root root /var/www/ttl-releases
dir 0755 trustedtechleader trustedtechleader /var/www/ttl-releases/live
dir 0755 trustedtechleader trustedtechleader /var/www/ttl-releases/staging
dir 0750 ttlwp ttlwp /var/lib/ttl-wp
dir 0700 ttlwp ttlwp /var/cache/ttl-wp-cli
dir 0750 ttlwp ttlwp /var/log/ttl-wp
dir 0700 root root /var/backups/ttl-wp
dir 0755 trustedtechleader trustedtechleader /opt/trustedtechleader/logs
if (( ! DRY )); then
  [[ -f /var/log/ttl-wp/cron.log ]] || install -m 0640 -o ttlwp -g ttlwp /dev/null /var/log/ttl-wp/cron.log
fi

# ---------------------------------------------------------------- 5 WP-CLI
step "5 WP-CLI $CLI_VERSION"
if [[ -x /usr/local/bin/wp ]] && wp_root --version 2>/dev/null | grep -q "$CLI_VERSION"; then
  note_ok "WP-CLI $CLI_VERSION is installed"
elif (( DRY )); then
  echo "[dry-run] would download wp-cli-$CLI_VERSION.phar, check sha256, install /usr/local/bin/wp"
else
  curl -fsSL -o "$ROOT_TMP/wp-cli.phar" \
    "https://github.com/wp-cli/wp-cli/releases/download/v$CLI_VERSION/wp-cli-$CLI_VERSION.phar"
  echo "$CLI_SHA  $ROOT_TMP/wp-cli.phar" | sha256sum -c -
  install -m 0755 -o root -g root "$ROOT_TMP/wp-cli.phar" /usr/local/bin/wp
  echo "[run] installed /usr/local/bin/wp ($CLI_VERSION)"
fi

# ---------------------------------------------------------------- 6 core
step "6 WordPress core $WP_VERSION"
core_dir=/var/www/ttl-wp-core/$WP_VERSION
if [[ -f $core_dir/wp-includes/version.php ]] && grep -q "wp_version = '$WP_VERSION'" "$core_dir/wp-includes/version.php"; then
  note_ok "core $WP_VERSION is present"
elif (( DRY )); then
  echo "[dry-run] would download core $WP_VERSION into a staging directory, verify checksums, then move it into $core_dir"
else
  # A half-filled directory from an earlier failed download is removed. The download goes to a staging directory,
  # so $core_dir only ever holds a verified core.
  stage=/var/www/ttl-wp-core/.partial-$WP_VERSION-$$
  rm -rf -- "$stage" "$core_dir"
  install -d -m 0755 -o root -g root "$stage"
  if ! wp_root core download --version="$WP_VERSION" --locale=en_US --skip-content --path="$stage"; then
    rm -rf -- "$stage"
    die "core download failed; nothing was installed"
  fi
  if ! wp_root core verify-checksums --path="$stage"; then
    rm -rf -- "$stage"
    die "core checksums failed; nothing was installed"
  fi
  mv -T -- "$stage" "$core_dir"
  echo "[run] core $WP_VERSION installed in $core_dir"
fi
if (( ! DRY )); then
  wp_root core verify-checksums --path="$core_dir"
fi
run chmod -R a+rX,go-w "$core_dir"
run ln -sfn "$WP_VERSION" /var/www/ttl-wp-core/current

# ---------------------------------------------------------------- 7 wp-config
step "7 wp-config.php (written once per target)"
gen_config() { # gen_config <target> <home> <env_type> <db> <user> <envfile> <force_ssl true|false>
  local target=$1 home=$2 env_type=$3 db=$4 user=$5 envf=$6 ssl=$7 pw
  pw=$(read_env_value "$envf" DB_PASSWORD)
  cat <<PHP
<?php
/**
 * wp-config.php for the TTL $target site. Generated by server-provision.sh. Owner root, group ttlwp, mode 0640.
 * It lives in /var/www/ttl-wp-shared/$target and is linked into each release. Never commit it.
 * Salts and TTLB_KEY were generated on this server. If they are lost, stored secrets cannot be read (see the plan).
 */
// wp-load.php defines ABSPATH (the release directory) before it includes this file, so a direct request exits here.
// Do NOT fall back to __DIR__: this file lives in /var/www/ttl-wp-shared/<target>/ and PHP reports the real path, so
// __DIR__ would point at the shared directory, not the release.
defined( 'ABSPATH' ) || exit;

define( 'DB_NAME', '$db' );
define( 'DB_USER', '$user' );
define( 'DB_PASSWORD', '$pw' );
define( 'DB_HOST', 'localhost' );
define( 'DB_CHARSET', 'utf8mb4' );
define( 'DB_COLLATE', '' );
\$table_prefix = 'wp_';

define( 'AUTH_KEY', '$(gen_salt)' );
define( 'SECURE_AUTH_KEY', '$(gen_salt)' );
define( 'LOGGED_IN_KEY', '$(gen_salt)' );
define( 'NONCE_KEY', '$(gen_salt)' );
define( 'AUTH_SALT', '$(gen_salt)' );
define( 'SECURE_AUTH_SALT', '$(gen_salt)' );
define( 'LOGGED_IN_SALT', '$(gen_salt)' );
define( 'NONCE_SALT', '$(gen_salt)' );
define( 'TTLB_KEY', '$(gen_salt)' );

define( 'WP_HOME', '$home' );
define( 'WP_SITEURL', '$home' );
define( 'WP_ENVIRONMENT_TYPE', '$env_type' );
define( 'WP_DEBUG', false );
define( 'WP_DEBUG_LOG', false );
define( 'WP_DEBUG_DISPLAY', false );
define( 'DISALLOW_FILE_EDIT', true );
// Plugin and theme installs from the dashboard are allowed (owner decision 2026-12-09): they are written to
// /var/www/ttl-wp-shared/<target>/plugins and themes. The code editor stays off, and WordPress core stays read-only.
define( 'DISALLOW_FILE_MODS', false );
// Write straight to the linked plugin, theme and upgrade folders. Without this WordPress asks for FTP details, because
// wp-content itself is read-only in a release and WordPress only trusts a directory it can write to.
define( 'FS_METHOD', 'direct' );
define( 'FORCE_SSL_ADMIN', $ssl );
define( 'DISABLE_WP_CRON', true );
define( 'WP_AUTO_UPDATE_CORE', false );
define( 'WP_MEMORY_LIMIT', '256M' );
define( 'WP_MAX_MEMORY_LIMIT', '256M' );
define( 'WP_CACHE', false );

// Without this line WordPress never boots (the site would return a blank page). Keep it last.
require_once ABSPATH . 'wp-settings.php';
PHP
}

config_once() { # config_once <target> <home> <env_type> <db> <user> <envfile> <force_ssl>
  local target=$1 path=/var/www/ttl-wp-shared/$1/wp-config.php tmp
  if [[ -f $path ]]; then
    note_ok "$path exists; not overwritten"
    return 0
  fi
  if (( DRY )); then
    echo "[dry-run] would generate $path (owner root:ttlwp, mode 0640; salts and TTLB_KEY generated, not shown)"
    return 0
  fi
  [[ -n $(read_env_value "$6" DB_PASSWORD) ]] || die "$6 has no DB_PASSWORD (step 3 must run first)"
  tmp=$(mktemp -p "$ROOT_TMP")
  chmod 0600 "$tmp"
  gen_config "$@" > "$tmp"
  install -m 0640 -o root -g ttlwp "$tmp" "$path"
  grep -qF "require_once ABSPATH . 'wp-settings.php';" "$path" || die "$path has no wp-settings require (template bug)"
  echo "[run] wrote $path"
}
config_once live "$LIVE_HOME" production "$LIVE_DB" ttl_wp "$ENV_LIVE" true
config_once staging "$STAGE_HOME" staging "$STAGE_DB" ttl_wp_staging "$ENV_STAGE" false

# ---------------------------------------------------------------- 8 root copies of the scripts
step "8 root-owned copies of the scripts (from --source, checked with bash -n)"
for pair in "ttl-wp-maint.sh ttl-wp-maint" "backup.sh ttl-wp-backup" "rollback.sh ttl-wp-rollback"; do
  rel=deploy/${pair% *}
  dst=/usr/local/sbin/${pair#* }
  tmp_src=$ROOT_TMP/${pair#* }
  src_file "$rel" "$tmp_src"
  bash -n "$tmp_src" || die "syntax error in $rel"
  copy_if_changed "$tmp_src" "$dst" 0755 || true
done

# ---------------------------------------------------------------- 9 php
step "9 php-fpm pool ttl-wp (pool-only settings; no global php.ini change)"
# The pool file carries every PHP setting for the WordPress sites (php_admin_value / php_value). Nothing is installed
# into the global fpm or cli conf.d, so the legacy site and other pools are unaffected. The CLI path passes
# "-d memory_limit=256M" itself (ttl-wp-maint). deploy/php/99-ttl-wp.ini is documentation only.
pool_changed=0
pool_tmp=$ROOT_TMP/ttl-wp-fpm-pool.conf
POOL=/etc/php/8.3/fpm/pool.d/ttl-wp.conf
POOL_PREV=/etc/php/8.3/fpm/ttl-wp-pool.previous   # outside pool.d, so php-fpm never loads it
src_file deploy/php/ttl-wp-fpm-pool.conf "$pool_tmp"
if [[ -f $POOL ]] && cmp -s "$pool_tmp" "$POOL"; then
  note_ok "$POOL unchanged"
else
  pool_changed=1
fi
if [[ -f /etc/php/8.3/fpm/conf.d/99-ttl-wp.ini || -f /etc/php/8.3/cli/conf.d/99-ttl-wp.ini ]]; then
  echo "[note] a global 99-ttl-wp.ini exists from an earlier draft; remove it by hand after review (not removed by this script)" >&2
fi
# install_pool: the new file replaces the old one only while the php-fpm configuration test passes. On failure the
# previous file is put back (or the new one removed when there was none), so a bad pool file is never left in pool.d
# for the next restart or reboot. The restored state is tested too.
install_pool() {
  if [[ -f $POOL ]]; then install -m 0644 -o root -g root "$POOL" "$POOL_PREV"; else rm -f -- "$POOL_PREV"; fi
  install -m 0644 -o root -g root "$pool_tmp" "$POOL"
  if php-fpm8.3 -t; then
    systemctl reload php8.3-fpm
    echo "[run] php-fpm configuration test passed; reloaded php8.3-fpm"
    return 0
  fi
  echo "[error] php-fpm8.3 -t failed with the new $POOL; restoring the previous state" >&2
  if [[ -f $POOL_PREV ]]; then
    install -m 0644 -o root -g root "$POOL_PREV" "$POOL"
  else
    rm -f -- "$POOL"
  fi
  if php-fpm8.3 -t; then
    echo "[error] the previous php-fpm configuration passes again; nothing was reloaded" >&2
  else
    echo "[error] php-fpm8.3 -t still fails after the restore; fix the php-fpm configuration by hand" >&2
  fi
  die "the new pool file was rejected by php-fpm; the previous state was put back (or the file removed when there was none). php-fpm was NOT reloaded."
}
if (( pool_changed )); then
  if (( DRY )); then
    echo "[dry-run] install new $POOL, keep the previous file at $POOL_PREV, then php-fpm8.3 -t:"
    echo "[dry-run]   on pass: systemctl reload php8.3-fpm"
    echo "[dry-run]   on FAIL (simulated: php-fpm8.3 -t rejects the file): restore $POOL_PREV to $POOL (or remove $POOL"
    echo "[dry-run]            when there was none), run php-fpm8.3 -t again, then die. No reload happens."
  else
    install_pool
  fi
else
  note_ok "php pool unchanged"
fi

# ---------------------------------------------------------------- 10 logrotate and cron
step "10 logrotate and cron"
# su: rotation runs as the file owner, never as root inside a directory another user controls (symlink race).
# maxage 60: rotated logs older than 60 days are deleted by logrotate itself. No separate cleanup job is needed.
write_file /etc/logrotate.d/ttl-wp 0644 <<'LOGROTATE' || true
/var/log/ttl-wp/*.log {
    su ttlwp ttlwp
    weekly
    rotate 8
    maxage 60
    dateext
    missingok
    notifempty
    compress
    delaycompress
    create 0640 ttlwp ttlwp
}
LOGROTATE
write_file /etc/logrotate.d/ttl-wp-deploy 0644 <<'LOGROTATE' || true
/opt/trustedtechleader/logs/*.log {
    su trustedtechleader trustedtechleader
    weekly
    rotate 8
    maxage 60
    dateext
    missingok
    notifempty
    compress
    delaycompress
    create 0640 trustedtechleader trustedtechleader
}
LOGROTATE
write_file /etc/cron.d/ttl-wp 0644 <<'CRON' || true
# TTL WordPress. Live site only. DISABLE_WP_CRON is true, so due events run from here.
# Does nothing until the cutover flag exists. Staging has no cron on purpose (its mail is blocked, its reminders stay idle).
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
* * * * * ttlwp [ -f /opt/trustedtechleader/CUTOVER_DONE ] && flock -n /run/lock/ttl-wp-cron.lock /usr/local/sbin/ttl-wp-maint live cron-due >> /var/log/ttl-wp/cron.log 2>&1
CRON

step "done"
echo "Next (manual, reviewed): sudoers snippet (sudoers/ttl-wp-deploy.sudoers), nginx files (nginx/*.conf), staging vhost,"
echo "then cutover-checklist.md. Nothing in nginx or sudoers was changed by this script."
echo "WordPress is NOT installed yet. The owner runs 'wp core install' by hand (plan section 4.5): the admin password"
echo "comes from a root-only file, never from the command line. Until then maint installed reports exit 3 and"
echo "activate, update-db, cache-flush, rewrite-flush and cron-due are skipped (exit 0) on staging."
if (( DRY )); then echo "dry-run: nothing was changed"; fi
