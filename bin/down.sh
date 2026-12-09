#!/usr/bin/env bash
# Stops the local WordPress stack. Keeps the database and uploads.
# Usage: bash wordpress/bin/down.sh            (keep data)
#        bash wordpress/bin/down.sh --volumes  (delete the local database and WordPress files)
set -euo pipefail

export MSYS_NO_PATHCONV=1

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ "${1:-}" == "--volumes" ]]; then
	docker compose -f docker-compose.yml --profile tools down --remove-orphans --volumes
else
	docker compose -f docker-compose.yml --profile tools down --remove-orphans
fi
