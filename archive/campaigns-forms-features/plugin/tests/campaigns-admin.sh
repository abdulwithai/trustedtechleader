#!/usr/bin/env bash
# Nonce and capability checks for the Campaigns admin POST handler (admin-post.php?action=ttlb_campaigns).
#
# Creates a temporary administrator and a temporary subscriber with random passwords (never printed), logs both in through
# wp-login.php, then checks, for schedule, send-now, cancel, retry-failed, suppression add and suppression remove:
#   - an administrator POST without a nonce is refused (403)
#   - a subscriber POST without a nonce is refused (403)
#   - a subscriber POST with a valid administrator nonce is refused (403): the capability check runs first
#   - an administrator POST with a valid nonce is accepted (302 back to the Campaigns screen)
# Accepted POSTs use a broadcast id that does not exist (the handler answers with a not-found notice and writes nothing).
# The suppression add uses a random @example.invalid address, which is removed again at the end.
# Both temporary users are deleted at the end, even when a check fails.
#
# Run from the repository root (local stack only):
#   bash wordpress/wp-content/plugins/ttl-booking/tests/campaigns-admin.sh
# Exit code 0 when all checks pass.

set -u
export MSYS_NO_PATHCONV=1
BASE=${TTLB_WP_BASE:-http://localhost:9200}
WP="bash wordpress/bin/wp.sh"
DIR="$(cd "$(dirname "$0")" && (pwd -W 2>/dev/null || pwd))"
SUFFIX=$(openssl rand -hex 4)
ADMIN_USER="ttlb-camp-admin-${SUFFIX}"
SUB_USER="ttlb-camp-sub-${SUFFIX}"
ADMIN_PASS=$(openssl rand -hex 16)
SUB_PASS=$(openssl rand -hex 16)
JAR_A="${DIR}/.camp-admin-jar-a-${SUFFIX}.txt"
JAR_S="${DIR}/.camp-admin-jar-s-${SUFFIX}.txt"
SUPP_EMAIL="camp-admin-${SUFFIX}@example.invalid"
pass=0
fail=0
ok()  { pass=$((pass + 1)); echo "PASS  $1"; }
bad() { fail=$((fail + 1)); echo "FAIL  $1${2:+  -- $2}"; }

cleanup() {
  $WP user delete "$ADMIN_USER" --yes >/dev/null 2>&1
  $WP user delete "$SUB_USER" --yes >/dev/null 2>&1
  rm -f "$JAR_A" "$JAR_S"
}
trap cleanup EXIT

if ! $WP user create "$ADMIN_USER" "${ADMIN_USER}@example.invalid" --role=administrator --user_pass="$ADMIN_PASS" >/dev/null 2>&1; then
  echo "could not create the temporary administrator"; exit 2
fi
if ! $WP user create "$SUB_USER" "${SUB_USER}@example.invalid" --role=subscriber --user_pass="$SUB_PASS" >/dev/null 2>&1; then
  echo "could not create the temporary subscriber"; exit 2
fi

login() { # $1 user, $2 pass, $3 jar
  curl -s -o /dev/null -c "$3" -b "$3" -X POST "$BASE/wp-login.php" \
    --data-urlencode "log=$1" --data-urlencode "pwd=$2" \
    -d "wp-submit=Log+In&testcookie=1&redirect_to=$BASE/wp-admin/&rememberme=0" \
    -H "Cookie: wordpress_test_cookie=WP+Cookie+check"
}
login "$ADMIN_USER" "$ADMIN_PASS" "$JAR_A"
login "$SUB_USER" "$SUB_PASS" "$JAR_S"

# POST one form. $1 jar, $2 body. Sets CODE (HTTP status) and LOC (redirect target, if any).
post() {
  local meta
  meta=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -b "$1" -X POST "$BASE/wp-admin/admin-post.php" -d "$2" 2>/dev/null)
  CODE=${meta%% *}
  LOC=${meta#* }
  [ "$LOC" = "$meta" ] && LOC=""
}

# The nonce for the Campaigns forms (one nonce per action, not per tab), read from the administrator's settings tab, which
# always renders a form. The broadcasts tab has no form when there are no broadcasts, so it cannot be used.
page=$(curl -s -b "$JAR_A" "$BASE/wp-admin/admin.php?page=ttlb-campaigns&tab=settings")
NONCE=$(printf '%s' "$page" | grep -Eo 'name="_wpnonce" value="[^"]+"' | head -1 | sed -E 's/.*value="([^"]+)"/\1/')
if [ -z "$NONCE" ]; then
  bad "administrator can read the Campaigns form nonce" "no _wpnonce on the settings tab (screen unavailable or not an administrator)"
  echo ""; echo "RESULT  pass=$pass  fail=$fail  total=$((pass + fail))"; exit 1
fi
ok "administrator can read the Campaigns form nonce from the settings tab"

ghost="broadcast-does-not-exist-${SUFFIX}"

# Each case: label, op, tab, extra fields. The POST body always starts with action=ttlb_campaigns.
cases=(
  "schedule|broadcast_schedule|broadcasts|camp[id]=${ghost}&camp[when]="
  "send-now|broadcast_schedule|broadcasts|camp[id]=${ghost}&camp[send_now]=1"
  "cancel|broadcast_cancel|broadcasts|camp[id]=${ghost}"
  "retry-failed|broadcast_retry_failed|broadcasts|camp[id]=${ghost}"
  "suppression-add|suppression_add|suppression|camp[email]=${SUPP_EMAIL}"
  "suppression-remove|suppression_remove|suppression|camp[email]=${SUPP_EMAIL}x"
)

for c in "${cases[@]}"; do
  IFS='|' read -r label op tab extra <<< "$c"
  base="action=ttlb_campaigns&op=${op}&tab=${tab}&${extra}"

  post "$JAR_A" "$base"
  if [ "$CODE" = "403" ]; then ok "${label}: administrator POST without a nonce is refused (403)"; else bad "${label}: administrator POST without a nonce" "HTTP $CODE"; fi

  post "$JAR_S" "$base"
  if [ "$CODE" = "403" ]; then ok "${label}: subscriber POST without a nonce is refused (403)"; else bad "${label}: subscriber POST without a nonce" "HTTP $CODE"; fi

  post "$JAR_S" "${base}&_wpnonce=${NONCE}"
  if [ "$CODE" = "403" ]; then ok "${label}: subscriber POST with a valid nonce is refused (403)"; else bad "${label}: subscriber POST with a valid nonce" "HTTP $CODE"; fi

  post "$JAR_A" "${base}&_wpnonce=${NONCE}"
  if [ "$CODE" = "302" ] && printf '%s' "$LOC" | grep -q 'ttlb-campaigns'; then
    ok "${label}: administrator POST with a valid nonce is accepted (302 to the Campaigns screen)"
  else
    bad "${label}: administrator POST with a valid nonce" "HTTP $CODE, location: $LOC"
  fi
done

# The suppression address written by the accepted add above is removed here. The remove is checked as accepted too.
post "$JAR_A" "action=ttlb_campaigns&op=suppression_remove&tab=suppression&camp[email]=${SUPP_EMAIL}&_wpnonce=${NONCE}"
if [ "$CODE" = "302" ]; then ok "temporary suppression address removed again"; else bad "temporary suppression address not removed" "HTTP $CODE"; fi

echo ""
echo "RESULT  pass=$pass  fail=$fail  total=$((pass + fail))"
[ "$fail" -eq 0 ]
