#!/usr/bin/env bash
# Starts booking-server for local WordPress testing, in the background, on 127.0.0.1:9300.
#
# Mode: FILE storage (no GOOGLE_*), CRM on, Turnstile off, Gemini off, no Zoho, no Resend.
# Notifications: SLACK_WEBHOOK_URL points at a local listener (slack-listener.mjs) that writes each
# message to a file instead of sending it. Email is not configured locally (see wordpress/dev/README.md).
#
# Usage: bash wordpress/dev/booking-server.start.sh
# Stop:  bash wordpress/dev/booking-server.stop.sh
#
# Files (all under BOOKING_LOCAL_DIR, never inside the repo):
#   booking-data/        DATA_DIR (bookings.json)
#   tls/                 self-signed cert for the local Slack listener (generated once)
#   crm.env              CRM password hash and session secret (generated once)
#   booking-server.pid / .log, slack-listener.pid / .log
#   slack-capture.jsonl  every Slack message the server tried to send
set -euo pipefail

# Keeps Git Bash from rewriting arguments that look like Windows or Unix paths.
export MSYS_NO_PATHCONV=1

# Windows-style paths (D:/...) are used because node.exe does not understand Git Bash /d/... paths.
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && (pwd -W 2>/dev/null || pwd))"
SERVER_DIR="$REPO/booking-server"
LOCAL_DIR="${BOOKING_LOCAL_DIR:-$(cygpath -m "${TMPDIR:-/tmp}" 2>/dev/null || echo "${TMPDIR:-/tmp}")/ttl-booking-local}"
PORT=9300
SLACK_PORT=9443

mkdir -p "$LOCAL_DIR/booking-data" "$LOCAL_DIR/tls"

alive() { # pid file -> 0 when the pid is running
	local pid
	pid="$(cat "$1" 2>/dev/null || true)"
	[[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}

if [[ -f "$LOCAL_DIR/booking-server.pid" ]] && alive "$LOCAL_DIR/booking-server.pid"; then
	echo "booking-server is already running (pid $(cat "$LOCAL_DIR/booking-server.pid")). Stop it first." >&2
	exit 1
fi

# 1. Self-signed cert for the local Slack listener (booking-server only accepts https webhook URLs).
if [[ ! -f "$LOCAL_DIR/tls/cert.pem" ]]; then
	echo "==> Creating a throwaway self-signed certificate (localhost only)"
	openssl req -x509 -newkey rsa:2048 -nodes -keyout "$LOCAL_DIR/tls/key.pem" -out "$LOCAL_DIR/tls/cert.pem" \
		-days 3650 -subj "/CN=localhost" -addext "subjectAltName=IP:127.0.0.1,DNS:localhost" >/dev/null 2>&1
fi

# 2. CRM login: a throwaway password, hashed by the repo's own tool. The password is not stored.
#    Local login password (throwaway): local-dev-only-crm
if ! grep -q '^CRM_PASSWORD_HASH=scrypt' "$LOCAL_DIR/crm.env" 2>/dev/null; then
	echo "==> Creating throwaway CRM login settings"
	printf '%s' 'local-dev-only-crm' | node "$SERVER_DIR/scripts/crm-password.mjs" > "$LOCAL_DIR/crm.env" 2>/dev/null
fi
CRM_PASSWORD_HASH="$(sed -n 's/^CRM_PASSWORD_HASH=//p' "$LOCAL_DIR/crm.env")"
CRM_SESSION_SECRET="$(sed -n 's/^CRM_SESSION_SECRET=//p' "$LOCAL_DIR/crm.env")"

# 3. Local Slack listener (captures notifications, sends nothing).
if [[ -f "$LOCAL_DIR/slack-listener.pid" ]] && alive "$LOCAL_DIR/slack-listener.pid"; then
	echo "==> Slack listener already running (pid $(cat "$LOCAL_DIR/slack-listener.pid"))"
else
	echo "==> Starting local Slack listener on https://127.0.0.1:$SLACK_PORT"
	SLACK_LISTENER_PORT="$SLACK_PORT" \
	SLACK_LISTENER_KEY="$LOCAL_DIR/tls/key.pem" \
	SLACK_LISTENER_CERT="$LOCAL_DIR/tls/cert.pem" \
	SLACK_CAPTURE_OUT="$LOCAL_DIR/slack-capture.jsonl" \
		nohup node "$REPO/wordpress/dev/slack-listener.mjs" >> "$LOCAL_DIR/slack-listener.log" 2>&1 &
	echo $! > "$LOCAL_DIR/slack-listener.pid"
fi

# 4. booking-server. Values are set here, not in booking-server/.env (that file is not read).
echo "==> Starting booking-server on 127.0.0.1:$PORT (file storage)"
(
	cd "$SERVER_DIR"
	export PORT=$PORT
	export HOST=127.0.0.1
	export PUBLIC_SITE_URL="http://localhost:9200"
	export OWNER_NAME="Test Owner"
	export OWNER_EMAIL="owner@example.invalid"
	export OWNER_TIMEZONE="America/New_York"
	export DATA_DIR="$LOCAL_DIR/booking-data"
	export CRM_PASSWORD_HASH CRM_SESSION_SECRET
	export CRM_COOKIE_SECURE=false
	# booking-server loads booking-server/.env by default. Point it at a file that does not exist, so no
	# Google or Zoho settings from that file can switch this local run out of file mode.
	export ENV_FILE="$LOCAL_DIR/no-env-file-here.env"
	export SLACK_WEBHOOK_URL="https://127.0.0.1:$SLACK_PORT/services/LOCAL/DEV/ONLY"
	export NODE_EXTRA_CA_CERTS="$LOCAL_DIR/tls/cert.pem"
	# Deliberately unset so these stay off locally: GOOGLE_*, ZOHO_*, RESEND_API_KEY, EMAIL_FROM,
	# TURNSTILE_*, GEMINI_API_KEY, MEETING_LINK.
	unset GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_REFRESH_TOKEN RESEND_API_KEY EMAIL_FROM \
		TURNSTILE_SITE_KEY TURNSTILE_SECRET_KEY GEMINI_API_KEY MEETING_LINK
	nohup node src/server.mjs >> "$LOCAL_DIR/booking-server.log" 2>&1 &
	echo $! > "$LOCAL_DIR/booking-server.pid"
)

# 5. Wait for health (up to 20 seconds).
for _ in $(seq 1 40); do
	if health="$(curl -fs "http://127.0.0.1:$PORT/api/booking/health" 2>/dev/null)"; then
		if ! grep -q '"storage":"file"' <<<"$health"; then
			echo "booking-server is not in file mode (health: $health). Stopping it." >&2
			bash "$REPO/wordpress/dev/booking-server.stop.sh" >&2 || true
			exit 1
		fi
		echo "==> booking-server is up in file mode (pid $(cat "$LOCAL_DIR/booking-server.pid"))"
		echo "    log:   $LOCAL_DIR/booking-server.log"
		echo "    data:  $LOCAL_DIR/booking-data"
		echo "    Slack captures: $LOCAL_DIR/slack-capture.jsonl"
		exit 0
	fi
	sleep 0.5
done
echo "booking-server did not answer on 127.0.0.1:$PORT. Last log lines:" >&2
tail -n 20 "$LOCAL_DIR/booking-server.log" >&2 || true
exit 1
