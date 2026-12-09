#!/usr/bin/env bash
# deploy-stub.sh: the server-side entry point the GitHub workflow calls (`bash /opt/trustedtechleader/deploy.sh`).
# Install it as /opt/trustedtechleader/deploy.sh (owner trustedtechleader, mode 0750) during the migration (checklist M5).
# The workflow file and its secrets do not change.
#
# Order of operations (review round 2, fix 1):
#   1. take the deploy lock (/opt/trustedtechleader/.deploy.lock, wait up to 15 minutes);
#   2. ONLY THEN read the flags. A run queued behind another deploy sees the owner's HOLD or CUTOVER_DONE;
#   3. branch on the flags. The lock fd (9) is closed before any child that takes the lock itself (deploy.sh).
#
# Behaviour (flags are defined once in cutover-checklist.md, section "Flags"):
#   HOLD present                    : exit 75 at once. Nothing is deployed, nothing is restarted.
#   CUTOVER_DONE present            : exec the WordPress deploy.sh in live mode. The legacy path stops for good.
#   otherwise (before the cutover)  :
#     a. refuse if the WordPress vhost is enabled (the legacy build must not publish under a live WordPress vhost);
#     b. deploy the OLD Next.js site from /opt/trustedtechleader/legacy-repo, pinned to LEGACY_REF
#        (origin/legacy/nextjs-static), with an explicit-refspec fetch, sanity checks on out/, rsync to the static root;
#     c. restart ttl-booking ONLY if `systemctl is-enabled` says "enabled" (a disabled unit stays down);
#     d. if /opt/trustedtechleader/WP_STAGE_ENABLED exists, release the lock and run deploy.sh --stage.
#
# BEHAVIOUR THE OWNER MUST KNOW (review round 2, minor 7):
#   - Before the cutover, EVERY push to production runs step b and restarts ttl-booking: about 2 seconds of booking
#     downtime per push. Keep pushes to production rare during the migration.
#   - After CUTOVER_DONE, this stub only runs the live deploy. Pushes no longer deploy staging. To deploy staging after
#     the cutover, run deploy.sh --stage by hand.
#
# HOLD is only honoured once this stub is installed. Before that, the protection for checklist M1 to M5 is a merge
# freeze on production (checklist M1), not the flag.
#
# LEGACY_REF is pinned on purpose (decision D1). Once the WordPress layout is merged into production, origin/production has
# no Next.js code, so the old site follows the legacy backup branch.
#
# HONEST LIMIT: the original server-side deploy script is not in this repository. The legacy steps below were written
# from the workflow and from the owner's description, not copied from it. Before installing this file, the owner diffs it
# against deploy.sh.pre-wp (checklist M5) and carries over anything the old script did that is not here (PATH,
# GIT_SSH_COMMAND, extra rsync excludes, npm flags). Installing without that diff is not allowed.
set -euo pipefail

readonly BASE=/opt/trustedtechleader
readonly LEGACY_REPO=$BASE/legacy-repo
readonly LEGACY_BRANCH=legacy/nextjs-static
readonly LEGACY_REF=${LEGACY_REF:-origin/$LEGACY_BRANCH}
readonly STATIC_ROOT=/var/www/trustedtechleader.com
readonly CUTOVER_FLAG=$BASE/CUTOVER_DONE
readonly STAGE_FLAG=$BASE/WP_STAGE_ENABLED
readonly HOLD_FLAG=$BASE/HOLD
readonly WP_DEPLOY=$BASE/wp-repo/deploy/deploy.sh
readonly LOCK_FILE=$BASE/.deploy.lock
readonly WP_VHOST_ENABLED=/etc/nginx/sites-enabled/trustedtechleader-wp.conf
# Sanity limits for the static build. MIN_FILES is a placeholder the owner must calibrate on the real out/ (UNVERIFIED).
readonly MIN_FILES=${MIN_FILES:-50}

mkdir -p "$BASE/logs"
exec > >(tee -a "$BASE/logs/stub-$(date -u +%Y%m%dT%H%M%SZ).log") 2>&1

die() { echo "ERROR: $*" >&2; exit 1; }
exists() { [[ -e $1 || -L $1 ]]; }

# 1. Lock first. Flags are read only after this line.
exec 9>"$LOCK_FILE"
flock -w 900 9 || die "another deploy held $LOCK_FILE for 15 minutes"

# 2 and 3. Flags, read under the lock.
if exists "$HOLD_FLAG"; then
  echo "HOLD flag present ($HOLD_FLAG): nothing deployed."
  exit 75
fi

if exists "$CUTOVER_FLAG"; then
  [[ -f $WP_DEPLOY ]] || die "WordPress checkout missing: $WP_DEPLOY"
  echo "CUTOVER_DONE present: live WordPress deploy"
  exec 9>&-          # release the lock: deploy.sh takes it itself
  exec bash "$WP_DEPLOY"
fi

if exists "$WP_VHOST_ENABLED"; then
  die "$WP_VHOST_ENABLED is enabled: refusing the legacy path (it would publish to the static root under a live WordPress vhost)"
fi

legacy_deploy() {
  [[ -d $LEGACY_REPO/.git ]] || die "missing $LEGACY_REPO (see the migration steps)"

  # Explicit refspec: a clone moved from an older layout may track only main.
  echo "legacy: fetching $LEGACY_BRANCH with an explicit refspec"
  git -C "$LEGACY_REPO" fetch --prune origin "+refs/heads/$LEGACY_BRANCH:refs/remotes/origin/$LEGACY_BRANCH" 9>&-
  git -C "$LEGACY_REPO" rev-parse --verify --quiet "$LEGACY_REF" >/dev/null \
    || die "$LEGACY_REF does not exist after the fetch"
  git -C "$LEGACY_REPO" reset --hard "$LEGACY_REF" 9>&-

  echo "legacy: npm ci and next build"
  ( cd "$LEGACY_REPO" && npm ci 9>&- && npm run build 9>&- )

  echo "legacy: sanity checks on out/ before anything is published"
  [[ -f $LEGACY_REPO/out/index.html ]] || die "out/index.html missing; not publishing"
  [[ -d $LEGACY_REPO/out/_next ]] || die "out/_next missing; not publishing"
  local count
  count=$(find "$LEGACY_REPO/out" -type f | wc -l)
  (( count >= MIN_FILES )) || die "out/ has $count files, below $MIN_FILES; not publishing"
  echo "legacy: out/ has $count files"

  [[ -d $STATIC_ROOT ]] || die "$STATIC_ROOT is missing; not publishing (rsync --delete must have a target)"
  echo "legacy: publishing out/ to $STATIC_ROOT"
  # --exclude keeps .well-known (if present) out of the --delete. UNVERIFIED whether the static root uses it.
  rsync -a --delete --exclude '.well-known/' "$LEGACY_REPO/out/" "$STATIC_ROOT/" 9>&-

  echo "legacy: booking-server dependencies"
  ( cd "$LEGACY_REPO/booking-server" && npm ci --omit=dev 9>&- )

  # A disabled unit (after C3) stays down. Only an enabled unit is restarted.
  local state
  state=$(systemctl is-enabled ttl-booking 2>/dev/null || true)
  if [[ $state == enabled ]]; then
    echo "legacy: restarting ttl-booking (about 2 seconds of booking downtime)"
    sudo -n /usr/bin/systemctl restart ttl-booking 9>&-
    curl -fsS --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:9300/api/booking/health >/dev/null
    echo "legacy: booking health ok"
  else
    echo "legacy: ttl-booking is '$state'; not restarted and not health-checked"
  fi
}

legacy_deploy

if exists "$STAGE_FLAG"; then
  [[ -f $WP_DEPLOY ]] || die "WordPress checkout missing: $WP_DEPLOY"
  echo "wordpress: staging deploy"
  exec 9>&-          # release the lock before deploy.sh, which takes it itself
  bash "$WP_DEPLOY" --stage
fi
echo "legacy site deployed; WordPress cutover not done"
