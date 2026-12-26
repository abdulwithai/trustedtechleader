#!/usr/bin/env bash
# Builds the static site and publishes it. GitHub runs it on every push to `production`.
# Install as /opt/trustedtechleader/deploy.sh (see deploy/GO-LIVE.md). It runs as the user trustedtechleader.
#   deploy.sh             build, check, publish, restart booking
#   deploy.sh --rollback  put the previous version of the site back
set -euo pipefail

# One block, so replacing this file during a deploy cannot change a run that has started.
{
BASE=/opt/trustedtechleader
REPO=$BASE/site-repo
WEB=/var/www/trustedtechleader.com
PREV=$BASE/previous-site

die() { echo "ERROR: $*" >&2; exit 1; }

exec 9>"$BASE/.deploy.lock"
flock -w 900 9 || die "another deploy is still running"
[[ ! -e $BASE/HOLD ]] || { echo "HOLD is set: nothing deployed."; exit 75; }
[[ -d $WEB ]] || die "$WEB is missing"

if [[ ${1:-} == --rollback ]]; then
  [[ -f $PREV/index.html ]] || die "there is no previous version in $PREV"
  rsync -a --delete --exclude '.well-known/' "$PREV/" "$WEB/"
  echo "The previous version is back. The booking service was not changed."
  exit 0
fi

git -C "$REPO" fetch --prune origin '+refs/heads/production:refs/remotes/origin/production' 9>&-
git -C "$REPO" reset --hard origin/production 9>&-

# Nothing is published unless the build and all SEO checks pass.
( cd "$REPO" && node site/build.mjs && node site/check.mjs ) 9>&-
[[ -f $REPO/dist/index.html ]] || die "dist/index.html is missing"

# Before anything is published, so a failed install leaves the site and the booking service matching.
( cd "$REPO/booking-server" && npm ci --omit=dev ) 9>&-

mkdir -p "$PREV"
[[ ! -f $WEB/index.html ]] || rsync -a --delete "$WEB/" "$PREV/"
rsync -a --delete --exclude '.well-known/' "$REPO/dist/" "$WEB/"
echo "Site published: $(git -C "$REPO" rev-parse --short HEAD)"

sudo -n /usr/bin/systemctl restart ttl-booking 9>&-
curl -fsS --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:9300/api/booking/health >/dev/null
echo "Booking service is up."
exit 0
}
