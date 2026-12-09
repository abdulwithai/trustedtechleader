#!/usr/bin/env bash
# Differential run for the forms routes: GET /forms/definition and POST /forms/submit, Node booking service (127.0.0.1:9300)
# against the WordPress plugin (local nginx, 127.0.0.1:9200), through tests/support/diff.mjs. Prints PASS or DIFF per case.
#
# Setup creates the same two forms on both sides (tsth-diff active, tsth-diff-off inactive): on Node through the CRM API
# (node-diff-form.mjs, deleted again at the end) and on WordPress through the forms-http fixture (diff action). Every case
# is a read or a request that is refused before anything is stored (unknown or inactive form, honeypot, validation error,
# media type), so no submission is written on either side.
#
#   bash wordpress/wp-content/plugins/ttl-booking/tests/support/run-diff-forms.sh
#
# Exit code: 0 when every case is PASS, 1 when any case is DIFF, 2 when a request or setup step could not be made.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && (pwd -W 2>/dev/null || pwd))"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)"   # the wordpress/ directory
DIFF="$HERE/diff.mjs"
NODE_FORM="$HERE/node-diff-form.mjs"
export MSYS_NO_PATHCONV=1

pass=0
diffs=0
broken=0
n=0
node_ids=()

reset_wp_rate() {
  # Only the buckets these cases hit: 'reads' (GET /forms/definition) and 'forms' (POST /forms/submit). Other buckets are left alone.
  (cd "$ROOT" && bash bin/wp.sh db query "DELETE FROM wp_ttlb_rate WHERE bucket IN ('forms','reads')" >/dev/null 2>&1)
}

# Setup: forms on both sides.
for slug in tsth-diff; do
  out="$(node "$NODE_FORM" create "$slug" 2>&1)" || { echo "ERROR setup: Node create $slug failed: $out"; exit 2; }
  node_ids+=("$(printf '%s' "$out" | grep -o '"id"[^,}]*' | head -n 1 | sed 's/.*"\([^"]*\)"$/\1/')")
done
out="$(DIFF_INACTIVE=1 node "$NODE_FORM" create tsth-diff-off 2>&1)" || { echo "ERROR setup: Node create tsth-diff-off failed: $out"; exit 2; }
node_ids+=("$(printf '%s' "$out" | grep -o '"id"[^,}]*' | head -n 1 | sed 's/.*"\([^"]*\)"$/\1/')")
wp_setup="$(cd "$ROOT" && bash bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/support/forms-http-fixture.php diff 2>&1)" || { echo "ERROR setup: WordPress fixture failed"; exit 2; }
case "$wp_setup" in
  *"FIXTURE "*) ;;
  *) echo "ERROR setup: WordPress fixture printed no FIXTURE line"; exit 2 ;;
esac

teardown() {
  for id in "${node_ids[@]}"; do
    [ -n "$id" ] && node "$NODE_FORM" delete "$id" >/dev/null 2>&1
  done
}
trap teardown EXIT

# run_case <label> <METHOD> <PATH> <body|-> [extra args...]
run_case() {
  local label="$1"; shift
  n=$((n + 1))
  local ip="10.78.$((n / 250)).$((n % 250 + 1))"
  reset_wp_rate
  local out code
  out="$(node "$DIFF" "$@" "X-Forwarded-For:$ip" 2>&1)"
  code=$?
  local first
  first="$(printf '%s\n' "$out" | head -n 1)"
  case $code in
    0) pass=$((pass + 1)); echo "PASS [$label] $first" ;;
    1) diffs=$((diffs + 1)); echo "DIFF [$label]"; printf '%s\n' "$out" | sed 's/^/      /' ;;
    *) broken=$((broken + 1)); echo "ERROR [$label] exit $code"; printf '%s\n' "$out" | sed 's/^/      /' ;;
  esac
}

# GET /forms/definition
run_case "GET definition, active form" GET "/forms/definition?slug=tsth-diff" -
run_case "GET definition, inactive form" GET "/forms/definition?slug=tsth-diff-off" -
run_case "GET definition, unknown slug" GET "/forms/definition?slug=tsth-nothing-here" -

# POST /forms/submit (every case is refused before anything is stored)
run_case "POST submit, honeypot filled (ok, nothing stored)" POST /forms/submit \
  '{"slug":"tsth-diff","values":{"name":"Jane","email":"jane@example.invalid"},"hp":"http://spam.example"}'
run_case "POST submit, several errors (400)" POST /forms/submit \
  '{"slug":"tsth-diff","values":{"name":"","email":"jane@"}}'
run_case "POST submit, unknown slug (404)" POST /forms/submit \
  '{"slug":"tsth-missing","values":{"name":"Jane","email":"jane@example.invalid"}}'
run_case "POST submit, inactive form" POST /forms/submit \
  '{"slug":"tsth-diff-off","values":{"name":"Jane"}}'
run_case "POST submit, wrong value type for email (400)" POST /forms/submit \
  '{"slug":"tsth-diff","values":{"name":"Jane","email":["jane@example.invalid"]}}'
run_case "POST submit, missing required name (400)" POST /forms/submit \
  '{"slug":"tsth-diff","values":{"email":"jane@example.invalid"}}'
run_case "POST submit, text/plain body (415)" POST /forms/submit \
  '{"slug":"tsth-diff","values":{"name":"Jane","email":"jane@example.invalid"}}' 'Content-Type:text/plain'

echo ""
echo "forms differential: $pass PASS, $diffs DIFF, $broken ERROR (of $n)"
[ "$broken" -gt 0 ] && exit 2
[ "$diffs" -gt 0 ] && exit 1
exit 0
