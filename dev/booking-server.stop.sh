#!/usr/bin/env bash
# Stops the local booking-server and the local Slack listener started by booking-server.start.sh.
# Usage: bash wordpress/dev/booking-server.stop.sh
set -euo pipefail

export MSYS_NO_PATHCONV=1

LOCAL_DIR="${BOOKING_LOCAL_DIR:-$(cygpath -m "${TMPDIR:-/tmp}" 2>/dev/null || echo "${TMPDIR:-/tmp}")/ttl-booking-local}"

# Git Bash starts Windows programs with a bash pid. Stop the Windows process tree too, so node.exe is not left behind.
stop_pidfile() {
	local name="$1" file="$LOCAL_DIR/$1.pid" pid winpid
	if [[ ! -f "$file" ]]; then
		echo "$name: no pid file"
		return 0
	fi
	pid="$(cat "$file")"
	if ! kill -0 "$pid" 2>/dev/null; then
		echo "$name: pid $pid is not running"
		rm -f "$file"
		return 0
	fi
	winpid="$(cat "/proc/$pid/winpid" 2>/dev/null || true)"
	if [[ -n "$winpid" ]]; then
		taskkill //PID "$winpid" //T //F >/dev/null 2>&1 || true
	fi
	kill "$pid" 2>/dev/null || true
	rm -f "$file"
	echo "$name: stopped (pid $pid)"
}

stop_pidfile booking-server
stop_pidfile slack-listener

if curl -fs "http://127.0.0.1:9300/api/booking/health" >/dev/null 2>&1; then
	echo "WARNING: something still answers on 127.0.0.1:9300" >&2
	exit 1
fi
echo "Port 9300 is closed."
