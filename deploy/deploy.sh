#!/usr/bin/env bash
# deploy.sh: builds a WordPress release from the WordPress checkout and, when asked, switches a site to it.
# Runs as user trustedtechleader on the server. Lives in the checkout at /opt/trustedtechleader/wp-repo/deploy/deploy.sh.
# /opt/trustedtechleader/deploy.sh (deploy-stub.sh) runs it after the cutover. No node build happens here.
#
# Usage:
#   deploy.sh [--stage | --live | --cutover-prepare --i-have-owner-approval | --health-only <live|staging>] [--dry-run]
#
#   (no mode)          stage while /opt/trustedtechleader/CUTOVER_DONE is absent, live once it exists
#   --stage            build, migrate and switch the STAGING site (own database, own wp-config, mail blocked)
#   --live             backup, build, migrate and switch the LIVE site. Refused unless CUTOVER_DONE exists.
#   --cutover-prepare  build the LIVE release, back up and migrate the LIVE database and point live/current at it.
#                      It skips HTTP checks (the production vhost is not enabled yet) and never creates CUTOVER_DONE.
#                      Needs --i-have-owner-approval. Run it only after the import dry run has been reviewed.
#   --health-only T    run the HTTP checks on T (live or staging) against whatever release it serves now
#   --dry-run          fetches only (no merge), checks the lock and flags, compares the root copies with origin,
#                      and prints the plan. It builds nothing, backs nothing up, switches nothing, changes no checkout.
#
# Not installed yet: while `ttl-wp-maint <target> installed` reports "not installed" (exit 3), the release is built and
# switched, the maintenance steps skip, and the HTTP health check is SKIPPED with a loud log line. This is the expected
# first run on staging (checklist S2). After `wp core install` (S2a), a re-run runs the health check (S2b).
#
# HOLD (/opt/trustedtechleader/HOLD): every mode except --health-only and --dry-run exits 75.
#
# Environment overrides: WP_REPO, WP_BRANCH (production), KEEP_RELEASES (5), LIVE_HOST, LIVE_PORT (8080), STAGE_PORT (8081)
#
# Never touched here: /opt/trustedtechleader/repo, /opt/trustedtechleader/legacy-repo, /var/www/trustedtechleader.com,
# the ttl-booking service and every nginx file.
#
# Sudo rights this script uses (see sudoers/ttl-wp-deploy.sudoers):
#   /usr/local/sbin/ttl-wp-backup live|staging      (root: database dump, uploads, wp-config copy)
#   ttlwp: /usr/local/sbin/ttl-wp-maint *           (WP-CLI maintenance as the pool user)
#   /usr/bin/systemctl reload php8.3-fpm            (opcache and pool reload, graceful)
set -euo pipefail

readonly BASE=/opt/trustedtechleader
WP_REPO=${WP_REPO:-$BASE/wp-repo}
WP_BRANCH=${WP_BRANCH:-production}
KEEP_RELEASES=${KEEP_RELEASES:-5}
LIVE_HOST=${LIVE_HOST:-trustedtechleader.com}
LIVE_PORT=${LIVE_PORT:-8080}
STAGE_PORT=${STAGE_PORT:-8081}
readonly CUTOVER_FLAG=$BASE/CUTOVER_DONE
readonly HOLD_FLAG=$BASE/HOLD
readonly LOCK_FILE=$BASE/.deploy.lock
readonly LOG_DIR=$BASE/logs
readonly SITE_BASE=/var/www/ttl-wp
readonly SHARED_BASE=/var/www/ttl-wp-shared
readonly RELEASES=/var/www/ttl-releases
readonly CORE_CURRENT=/var/www/ttl-wp-core/current
readonly MAINT=/usr/local/sbin/ttl-wp-maint
readonly BACKUP=/usr/local/sbin/ttl-wp-backup
readonly ROLLBACK=/usr/local/sbin/ttl-wp-rollback

# Forbidden in the tracked tree. Anchored on purpose: a loose pattern also matched the synthetic test fixtures.
# Rule A applies everywhere. Rule B (bookings.json / leads.json) is allowed under tests/fixtures/, which holds synthetic
# example.invalid records only (checked when the fixtures were added). Keep this list in step with ci.yml.
readonly FORBIDDEN_ANY='(^|/)\.env$|^booking-server/data/|^customer-data/|\.sql(\.gz)?$|\.pem$|\.key$|\.p12$|(^|/)id_(rsa|ed25519)[^/]*$|(^|/)\.htpasswd$'
readonly FORBIDDEN_JSON='(^|/)(bookings|leads)\.json$'

usage_text() {
  cat <<'EOF'
usage: deploy.sh [--stage | --live | --cutover-prepare --i-have-owner-approval | --health-only <live|staging>] [--dry-run]
EOF
}
usage() {
  usage_text >&2
  exit 64
}

mode=""
dry=0
approved=0
health_target=""
while (( $# )); do
  case "$1" in
    --stage) mode=stage ;;
    --live) mode=live ;;
    --cutover-prepare) mode=cutover-prepare ;;
    --health-only)
      mode=health
      health_target=${2:-}
      [[ -n $health_target ]] || { echo "deploy.sh: --health-only needs live or staging" >&2; usage; }
      shift
      ;;
    --dry-run) dry=1 ;;
    --i-have-owner-approval) approved=1 ;;
    -h|--help) usage_text; exit 0 ;;
    *) echo "deploy.sh: unknown argument: $1" >&2; usage ;;
  esac
  shift
done

mkdir -p "$LOG_DIR"
log_file=$LOG_DIR/deploy-$(date -u +%Y%m%dT%H%M%SZ).log
exec > >(tee -a "$log_file") 2>&1

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*"; exit 1; }
exists() { [[ -e $1 || -L $1 ]]; }

# fd 9 holds the deploy lock. Every child that may outlive this script, or that must not see the lock, is started with 9>&-.
exec 9>"$LOCK_FILE"
flock -w 900 9 || die "another deploy holds $LOCK_FILE (waited 15 minutes)"

if [[ -z $mode ]]; then
  if exists "$CUTOVER_FLAG"; then mode=live; else mode=stage; fi
fi
if exists "$HOLD_FLAG" && [[ $mode != health && $dry -eq 0 ]]; then
  log "HOLD flag present ($HOLD_FLAG): refusing mode $mode"
  exit 75
fi
case "$mode" in
  stage) target=staging ;;
  live)
    exists "$CUTOVER_FLAG" || die "--live needs $CUTOVER_FLAG (the owner creates it after the vhost switch)"
    target=live
    ;;
  cutover-prepare)
    [[ $approved -eq 1 ]] || die "--cutover-prepare needs --i-have-owner-approval"
    ! exists "$CUTOVER_FLAG" || die "$CUTOVER_FLAG exists; --cutover-prepare is for before the cutover"
    target=live
    ;;
  health)
    case "$health_target" in
      live|staging) target=$health_target ;;
      *) die "--health-only needs live or staging" ;;
    esac
    ;;
esac
log "mode=$mode target=$target dry_run=$dry log=$log_file"

http_200() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H "Host: $2" "$1") || return 1
  [[ $code == 200 ]]
}

health_check() {
  local t=$1 base host attempt body
  if [[ $t == live ]]; then
    base="http://127.0.0.1:$LIVE_PORT"; host=$LIVE_HOST
  else
    base="http://127.0.0.1:$STAGE_PORT"; host="127.0.0.1:$STAGE_PORT"
  fi
  for attempt in 1 2 3 4 5 6; do
    # Capture the body first. Piping curl into grep -q can fail under pipefail when grep exits early.
    body=$(curl -fsS --max-time 10 -H "Host: $host" "$base/api/booking/health" 2>/dev/null || true)
    if http_200 "$base/" "$host" \
       && http_200 "$base/api/booking/config" "$host" \
       && [[ $body =~ \"ok\"[[:space:]]*:[[:space:]]*true ]]; then
      log "health ok ($t)"
      return 0
    fi
    log "health attempt $attempt failed ($t)"
    sleep 5
  done
  return 1
}

if [[ $mode == health ]]; then
  health_check "$target" || die "health check failed for $target"
  exit 0
fi

# ---- checkout: status and branch are checked separately (a failing git must not look like a clean tree)
[[ -d $WP_REPO/.git ]] || die "$WP_REPO is not a git checkout (see the migration steps in deploy-stub.sh)"
status_out=$(git -C "$WP_REPO" status --porcelain 9>&-) || die "git status failed in $WP_REPO"
[[ -z $status_out ]] || die "$WP_REPO has local changes; refusing to deploy"
cur_branch=$(git -C "$WP_REPO" symbolic-ref --short HEAD 9>&-) || die "$WP_REPO is on a detached HEAD"
[[ $cur_branch == "$WP_BRANCH" ]] || die "$WP_REPO is on '$cur_branch', not '$WP_BRANCH'"

# Explicit refspec, then compare: fetch changes nothing in the checkout.
git -C "$WP_REPO" fetch --prune --quiet origin "+refs/heads/$WP_BRANCH:refs/remotes/origin/$WP_BRANCH" 9>&- \
  || die "fetch of origin/$WP_BRANCH failed"

# ---- root copies: the installed root scripts must match the commit we are about to adopt. Compare BEFORE any merge.
for pair in "deploy/ttl-wp-maint.sh $MAINT" "deploy/backup.sh $BACKUP" "deploy/rollback.sh $ROLLBACK"; do
  repo_path=${pair% *}
  installed=${pair#* }
  if ! git -C "$WP_REPO" show "origin/$WP_BRANCH:$repo_path" 9>&- | cmp -s - "$installed"; then
    die "$installed differs from origin/$WP_BRANCH:$repo_path; the owner must advance $WP_REPO and re-run server-provision.sh as root (plan section 5.4)"
  fi
done

if (( dry )); then
  ahead=$(git -C "$WP_REPO" rev-list --count "HEAD..origin/$WP_BRANCH" 9>&-)
  log "dry-run: checkout is at $(git -C "$WP_REPO" rev-parse --short HEAD 9>&-); origin/$WP_BRANCH is $ahead commit(s) ahead"
  log "dry-run: root copies match origin/$WP_BRANCH; flags and lock are fine"
  log "dry-run: a real run would fast-forward, build a release, back up (live only), run maintenance, switch, reload php-fpm, health-check, prune to $KEEP_RELEASES"
  exit 0
fi

git -C "$WP_REPO" merge --ff-only --quiet "origin/$WP_BRANCH" 9>&- \
  || die "cannot fast-forward to origin/$WP_BRANCH; the checkout has diverged"
[[ $(git -C "$WP_REPO" rev-parse HEAD 9>&-) == "$(git -C "$WP_REPO" rev-parse "origin/$WP_BRANCH" 9>&-)" ]] \
  || die "HEAD is not origin/$WP_BRANCH"
sha=$(git -C "$WP_REPO" rev-parse HEAD 9>&- | cut -c1-12)
[[ $sha =~ ^[0-9a-f]{12}$ ]] || die "bad release id: $sha"
log "release id $sha"

# ---- forbidden tracked files. Captured into variables: no pipe can fail open under pipefail.
tracked=$(git -C "$WP_REPO" ls-files 9>&-) || die "git ls-files failed"
bad_any=$(grep -E "$FORBIDDEN_ANY" <<<"$tracked" || true)
bad_json=$(grep -E "$FORBIDDEN_JSON" <<<"$tracked" | grep -vE '(^|/)tests/fixtures/' || true)
if [[ -n $bad_any || -n $bad_json ]]; then
  printf '%s\n' "$bad_any" "$bad_json" | grep . || true
  die "the checkout tracks files that must never be deployed (env, customer data, dumps, keys, htpasswd)"
fi

required=(
  wp-content/themes/ttl/style.css
  wp-content/themes/ttl/functions.php
  wp-content/plugins/ttl-core/ttl-core.php
  wp-content/plugins/ttl-booking/ttl-booking.php
  deploy/staging/ttl-staging-guard.php
  deploy/ttl-wp-maint.sh
  deploy/backup.sh
  deploy/rollback.sh
  public/llms.txt
  public/favicon.ico
  public/assets
  public/media
  public/case-studies
  public/notipad
)
missing=0
for f in "${required[@]}"; do
  if [[ ! -e $WP_REPO/$f ]]; then
    log "missing from checkout: $f"
    missing=1
  fi
done
(( missing == 0 )) || die "required files are missing"

# wp-config.php and the uploads directory are root:ttlwp (0640 / 0750). This user cannot read them, so they are not
# checked here. ttl-wp-maint check (run as ttlwp, below) checks both, including the wp-settings require that
# plan section 4.6 describes. The shared directory is only used as a symlink target.
shared=$SHARED_BASE/$target

[[ -f $CORE_CURRENT/wp-includes/version.php ]] || die "no WordPress core at $CORE_CURRENT (run server-provision.sh)"
wp_version=$(grep -m1 -oE "wp_version = '[^']+'" "$CORE_CURRENT/wp-includes/version.php" | cut -d"'" -f2)
[[ -n $wp_version ]] || die "cannot read the WordPress version from $CORE_CURRENT"
log "WordPress core $wp_version"

release=$RELEASES/$target/$sha
partial=$release.partial
site=$SITE_BASE/$target

# A reused release must have been built with the same core. The release id is the commit only, so a core change on
# the same commit would otherwise be ignored silently.
if [[ -d $release ]]; then
  existing_ver=$(grep -m1 -oE "wp_version = '[^']+'" "$release/wp-includes/version.php" 2>/dev/null | cut -d"'" -f2 || true)
  [[ $existing_ver == "$wp_version" ]] \
    || die "release $target/$sha was built with core '${existing_ver:-unknown}', the server has '$wp_version'. Commit a change, or remove that release directory by hand."
  log "release $target/$sha is already built with core $wp_version; reusing it"
fi

build_release() {
  rm -rf -- "$partial"
  # Dashboard installs: wp-content/plugins and wp-content/themes are symlinks to persistent folders that ttlwp may write
  # (shared/<target>/plugins and themes). The repo's own theme and plugins live in ttl-themes and ttl-plugins inside the
  # release, and link_ttl_code (below) points the shared folders at them. A release stays read-only for PHP.
  install -d -m 0755 "$partial" "$partial/wp-content" "$partial/wp-content/ttl-themes" "$partial/wp-content/ttl-plugins"

  rsync -a --exclude 'wp-content/themes/' --exclude 'wp-content/plugins/' --exclude 'wp-content/uploads/' \
    "$CORE_CURRENT/" "$partial/"

  install -d -m 0755 "$partial/wp-content/ttl-themes/ttl"
  rsync -a --exclude 'tools/' --exclude 'tests/' --exclude 'node_modules/' --exclude '*.md' \
    "$WP_REPO/wp-content/themes/ttl/" "$partial/wp-content/ttl-themes/ttl/"

  for plugin in ttl-core ttl-booking; do
    install -d -m 0755 "$partial/wp-content/ttl-plugins/$plugin"
    rsync -a --exclude 'tests/' --exclude 'node_modules/' --exclude '*.md' \
      "$WP_REPO/wp-content/plugins/$plugin/" "$partial/wp-content/ttl-plugins/$plugin/"
  done

  # Static files that nginx serves from the web root (same URL paths as before). No CNAME, no _headers.
  rsync -a --exclude 'CNAME' --exclude '_headers' "$WP_REPO/public/" "$partial/"

  if [[ $target == staging ]]; then
    install -d -m 0755 "$partial/wp-content/mu-plugins"
    install -m 0644 "$WP_REPO/deploy/staging/ttl-staging-guard.php" "$partial/wp-content/mu-plugins/ttl-staging-guard.php"
  fi

  ln -s -- "$shared/wp-config.php" "$partial/wp-config.php"
  ln -s -- "$shared/uploads" "$partial/wp-content/uploads"
  ln -s -- "$shared/plugins" "$partial/wp-content/plugins"
  ln -s -- "$shared/themes" "$partial/wp-content/themes"
  ln -s -- "$shared/upgrade" "$partial/wp-content/upgrade"   # WordPress unpacks installs and updates here
  # WordPress copies the old plugin or theme here before an update, so it can roll back. wp-content in a release is not
  # writable by PHP, so without this link every dashboard update fails with fs_temp_backup_mkdir.
  ln -s -- "$shared/upgrade-temp-backup" "$partial/wp-content/upgrade-temp-backup"
  [[ -d $shared/upgrade-temp-backup ]] || echo "WARNING: $shared/upgrade-temp-backup is missing; dashboard plugin updates will fail until it is created (see server-provision.sh)" >&2

  find "$partial" -type d -exec chmod 0755 {} +
  find "$partial" -type f -exec chmod 0644 {} +

  [[ -f $partial/index.php && -f $partial/wp-includes/version.php ]] || die "incomplete core in $partial"
  [[ -L $partial/wp-config.php && -L $partial/wp-content/uploads && -L $partial/wp-content/plugins && -L $partial/wp-content/themes \
     && -L $partial/wp-content/upgrade && -L $partial/wp-content/upgrade-temp-backup ]] \
    || die "config, uploads, plugins and themes must be symlinks"
  [[ -f $partial/wp-content/ttl-themes/ttl/style.css && -f $partial/wp-content/ttl-plugins/ttl-core/ttl-core.php \
     && -f $partial/wp-content/ttl-plugins/ttl-booking/ttl-booking.php ]] || die "the repo theme or plugins are missing from $partial"
  if [[ -n $(find "$partial" -type f \( -name '.env' -o -name '*.sql' -o -name '*.sql.gz' \
              -o -name 'bookings.json' -o -name 'leads.json' -o -name '*.pem' -o -name '*.key' \) -print -quit) ]]; then
    die "a forbidden file ended up in the release"
  fi
  mv -T -- "$partial" "$release"
}

if [[ ! -d $release ]]; then
  mkdir -p "$RELEASES/$target"
  log "building $release"
  build_release
fi

# ---- installed or not. Exit 0 installed, 3 cleanly not installed, anything else stops the deploy.
install_rc=0
sudo -n -u ttlwp "$MAINT" "$target" installed "$release" 9>&- || install_rc=$?
case $install_rc in
  0) installed=1 ;;
  3) installed=0; log "WordPress is NOT installed on $target yet: health check will be skipped (checklist S2/S2a)" ;;
  *) die "could not determine the install state of $target (exit $install_rc); not switching" ;;
esac
# Once the cutover is done, a live site that is not installed must stop the deploy. Health checks and maintenance
# must never be skipped on production (plan section 5.4, checklist C14).
if [[ $target == live ]] && exists "$CUTOVER_FLAG" && (( installed == 0 )); then
  die "live is not installed but $CUTOVER_FLAG exists; refusing to switch live"
fi

if [[ $target == live ]]; then
  log "backup before the live change"
  sudo -n "$BACKUP" live 9>&-
fi

# link_ttl_code <release>: point the repo's theme and plugins (in the shared writable folders) at this release.
# Called before the maintenance steps (they run against the release before it becomes current) and again on rollback.
# A release built before this layout has no ttl-plugins folder: nothing to link (it has its own real folders).
link_ttl_code() {
  local rel=$1 name tmp
  [[ -d $rel/wp-content/ttl-plugins ]] || return 0
  [[ -d $shared/plugins && -d $shared/themes ]] || die "$shared/plugins or $shared/themes is missing; re-run server-provision.sh"
  for name in ttl-core ttl-booking; do
    tmp=$(mktemp -u "$shared/plugins/.link.XXXXXX")
    ln -s -- "$rel/wp-content/ttl-plugins/$name" "$tmp"
    mv -T -- "$tmp" "$shared/plugins/$name"
  done
  tmp=$(mktemp -u "$shared/themes/.link.XXXXXX")
  ln -s -- "$rel/wp-content/ttl-themes/ttl" "$tmp"
  mv -T -- "$tmp" "$shared/themes/ttl"
}

maint() {
  log "maint $target $1"
  sudo -n -u ttlwp "$MAINT" "$target" "$1" "$release" 9>&-
}
link_ttl_code "$release"
maint check
maint activate
maint update-db
maint cache-flush
maint rewrite-flush

install -d -m 0755 "$site"
previous=""
if [[ -L $site/current ]]; then previous=$(readlink -f -- "$site/current"); fi

# switch_to <release-dir> <record: 1 appends to history, 0 does not>
switch_to() {
  local tmp
  tmp=$(mktemp -u "$site/.current.XXXXXX")
  ln -s -- "$1" "$tmp"
  mv -T -- "$tmp" "$site/current"
  if [[ $2 == 1 ]]; then echo "${1##*/}" >> "$site/history"; fi
}
switch_to "$release" 1
log "current -> $release (previous: ${previous:-none})"
sudo -n /usr/bin/systemctl reload php8.3-fpm 9>&-

if [[ $mode == cutover-prepare ]]; then
  log "cutover-prepare: HTTP checks skipped (the production vhost is not enabled yet)."
  log "after the vhost switch run: deploy.sh --health-only live"
elif (( installed == 0 )); then
  log "health check SKIPPED: WordPress is not installed on $target. Run core install (plan 4.5), then re-run this deploy."
else
  if health_check "$target"; then
    # A sha that failed earlier and now passes its health check is no longer skipped by rollback.sh's picker.
    if [[ -f $site/failed ]] && grep -qx -- "$sha" "$site/failed"; then
      grep -vx -- "$sha" "$site/failed" > "$site/failed.tmp" || true
      mv -f -- "$site/failed.tmp" "$site/failed"
      log "cleared $sha from $site/failed (it now passes its health check)"
    fi
  else
    # Automatic rollback: the failed sha is NOT recorded in history, and it is marked so rollback.sh never picks it.
    echo "$sha" >> "$site/failed"
    if [[ -n $previous ]]; then
      log "health check failed; switching $target back to ${previous##*/} (not recorded in history)"
      switch_to "$previous" 0
      link_ttl_code "$previous"
      sudo -n /usr/bin/systemctl reload php8.3-fpm 9>&-
      die "deploy of $sha failed and was rolled back (DB changes from update-db stay; they must be backward compatible)"
    fi
    die "health check failed and there is no previous release to return to"
  fi
fi

prune_releases() {
  local cur n=0 d
  cur=$(readlink -f -- "$site/current")
  while IFS= read -r d; do
    n=$((n + 1))
    if (( n <= KEEP_RELEASES )) || [[ $d == "$cur" ]]; then
      continue
    fi
    [[ $d == "$RELEASES/$target/"* ]] || die "refusing to delete $d"
    log "pruning old release $(basename "$d")"
    rm -rf -- "$d"
  done < <(find "$RELEASES/$target" -mindepth 1 -maxdepth 1 -type d -name '[0-9a-f]*' ! -name '*.partial' \
             -printf '%T@ %p\n' | sort -rn | cut -d' ' -f2-)
}
prune_releases

log "done: $target serves $sha (installed=$installed)"
