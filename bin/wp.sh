#!/usr/bin/env bash
# Runs wp-cli in the wpcli container. Example: bash wordpress/bin/wp.sh plugin list
set -euo pipefail

export MSYS_NO_PATHCONV=1

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

tty_flag=(-T)
if [[ -t 0 && -t 1 ]]; then
	tty_flag=()
fi

exec docker compose -f docker-compose.yml --profile tools run --rm "${tty_flag[@]}" wpcli wp "$@"
