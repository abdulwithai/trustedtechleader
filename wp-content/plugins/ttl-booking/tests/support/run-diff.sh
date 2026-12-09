#!/usr/bin/env bash
# Differential run: sends each case to the Node booking service (127.0.0.1:9300) and to the WordPress plugin (through the
# local nginx, 127.0.0.1:9200) with tests/support/diff.mjs, and prints PASS or DIFF per case.
#
# Only requests that do not write a booking are used (validation errors, reads, unknown tokens, method and media type
# errors, honeypots). Each case gets its own X-Forwarded-For address, which the Node service honours from loopback. The
# WordPress rate table is emptied before each case, because the plugin sees the proxy address for every request.
#
#   bash wordpress/wp-content/plugins/ttl-booking/tests/support/run-diff.sh
#
# Exit code: 0 when every case is PASS, 1 when any case is DIFF, 2 when a request could not be made.
set -u

# pwd -W prints Windows paths under Git Bash, which Node needs; plain pwd elsewhere.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && (pwd -W 2>/dev/null || pwd))"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)"   # the wordpress/ directory
WP_SH="$ROOT/bin/wp.sh"
DIFF="$HERE/diff.mjs"
export MSYS_NO_PATHCONV=1

if [ ! -f "$DIFF" ]; then
  echo "diff.mjs not found at $DIFF" >&2
  exit 2
fi

pass=0
diffs=0
broken=0
n=0

reset_wp_rate() {
  bash "$WP_SH" db query "DELETE FROM wp_ttlb_rate WHERE bucket IN ('reads','writes','manage','contact')" >/dev/null 2>&1
}

# run_case <label> <METHOD> <PATH> <body|-> [extra args...]
run_case() {
  local label="$1"; shift
  n=$((n + 1))
  local ip="10.77.$((n / 250)).$((n % 250 + 1))"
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

# Reads and routing.
# ownerName and emailEnabled depend on the environment's own settings (the WordPress site has a valid admin email and
# its own owner name; the Node test configuration does not), so they are ignored here and reported separately.
run_case "GET /config (environment keys ignored)" GET /config - --ignore=ownerName,emailEnabled
# Every public key, nothing ignored: any difference shows up here by name (the two environment keys above are expected to).
run_case "GET /config all public keys (no ignores)" GET /config -
run_case "GET /slots 2026-12-14..20 (known Node-side busy slot)" GET "/slots?from=2026-12-14&to=2026-12-20" -
run_case "GET /slots 2026-12-21..27" GET "/slots?from=2026-12-21&to=2026-12-27" -
run_case "GET /slots bad from" GET "/slots?from=not-a-date&to=2026-12-20" -
run_case "GET /slots to before from" GET "/slots?from=2026-12-20&to=2026-12-14" -
run_case "GET /slots range over the limit" GET "/slots?from=2026-01-01&to=2026-12-31" -
run_case "GET /slots missing params" GET "/slots" -
run_case "PUT /config (405)" PUT /config -
run_case "POST /book as text/plain (415)" POST /book '{"start":"x"}' Content-Type:text/plain

# Validation of /book (every case is rejected before any booking is written).
run_case "POST /book empty object" POST /book '{}'
run_case "POST /book start not an instant" POST /book '{"start":"2026-12-14 15:00","name":"A","email":"a@example.invalid","timezone":"America/New_York"}'
run_case "POST /book start with lowercase t" POST /book '{"start":"2026-12-14t15:00:00Z","name":"A","email":"a@example.invalid","timezone":"America/New_York"}'
run_case "POST /book missing name" POST /book '{"start":"2026-12-14T15:00:00Z","email":"a@example.invalid","timezone":"America/New_York"}'
run_case "POST /book bad email" POST /book '{"start":"2026-12-14T15:00:00Z","name":"A","email":"not-an-email","timezone":"America/New_York"}'
run_case "POST /book bad timezone" POST /book '{"start":"2026-12-14T15:00:00Z","name":"A","email":"a@example.invalid","timezone":"PST"}'
run_case "POST /book website not http" POST /book '{"start":"2026-12-14T15:00:00Z","name":"A","email":"a@example.invalid","timezone":"America/New_York","website":"ftp://example.invalid"}'
run_case "POST /book name too long" POST /book "{\"start\":\"2026-12-14T15:00:00Z\",\"name\":\"$(printf 'x%.0s' {1..150})\",\"email\":\"a@example.invalid\",\"timezone\":\"America/New_York\"}"
run_case "POST /book body is an array" POST /book '[]'
run_case "POST /book invalid JSON" POST /book '{"start":'

# Other writes that validate first.
run_case "POST /manage empty object" POST /manage '{}'
run_case "POST /manage unknown token" POST /manage '{"token":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'
run_case "POST /cancel empty object" POST /cancel '{}'
run_case "POST /reschedule empty object" POST /reschedule '{}'
run_case "POST /contact empty object" POST /contact '{}'

# Honeypots: a filled hp gets the fake success without any validation.
# manageUrl is ${public site URL}/book/, and the two services have different configured site URLs, so it is ignored here.
run_case "POST /book honeypot (manageUrl ignored: site URL setting)" POST /book '{"hp":"bot","start":"2026-12-14T15:00:00Z"}' --ignore=manageUrl
run_case "POST /contact honeypot" POST /contact '{"hp":"bot"}'

echo
echo "RESULT pass=$pass diff=$diffs error=$broken total=$n"
if [ "$broken" -gt 0 ]; then exit 2; fi
if [ "$diffs" -gt 0 ]; then exit 1; fi
exit 0
