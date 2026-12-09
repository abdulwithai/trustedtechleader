#!/usr/bin/env bash
# Starts the local WordPress stack and configures WordPress. Safe to run again.
# Usage: bash wordpress/bin/up.sh
set -euo pipefail

# Git Bash on Windows rewrites arguments that start with "/" (e.g. /blog/%postname%/). Stop that.
export MSYS_NO_PATHCONV=1

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Reads KEY=VALUE lines into the environment. The file is never sourced or evaluated, so spaces, $, quotes and
# backticks in values are kept as written. Accepted: blank lines, "# comments", an optional "export " prefix,
# values in single or double quotes (no escapes inside), and an unquoted value's trailing " # comment".
# Other lines are reported and skipped. Usage: load_env_file <file>
load_env_file() {
	local file="$1" line key value
	while IFS= read -r line || [[ -n "$line" ]]; do
		line="${line%$'\r'}"
		[[ -z "${line//[[:space:]]/}" || "$line" =~ ^[[:space:]]*# ]] && continue
		if [[ ! "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]]; then
			echo "Ignored a line in $file that is not KEY=VALUE" >&2
			continue
		fi
		key="${BASH_REMATCH[2]}"
		value="${BASH_REMATCH[3]}"
		value="${value#"${value%%[![:space:]]*}"}"
		value="${value%"${value##*[![:space:]]}"}"
		if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then
			value="${BASH_REMATCH[1]}"
		else
			value="${value%%[[:space:]]#*}"
			value="${value%"${value##*[![:space:]]}"}"
		fi
		printf -v "$key" '%s' "$value"
		export "$key"
	done < "$file"
}

if [[ ! -f .env ]]; then
	echo "wordpress/.env is missing. Copy .env.example to .env and set real values." >&2
	exit 1
fi

load_env_file ./.env

: "${WP_SITE_URL:?WP_SITE_URL is not set in .env}"
: "${WP_ADMIN_USER:?WP_ADMIN_USER is not set in .env}"
: "${WP_ADMIN_PASSWORD:?WP_ADMIN_PASSWORD is not set in .env}"
: "${WP_ADMIN_EMAIL:?WP_ADMIN_EMAIL is not set in .env}"
WP_TIMEZONE="${WP_TIMEZONE:-UTC}"
WP_TITLE="TrustedTechLeader"

COMPOSE=(docker compose -f docker-compose.yml)

warn() { echo "WARNING: $*" >&2; }

# Runs wp-cli in the wpcli container (profile "tools"). No TTY, so -T.
wpc() { "${COMPOSE[@]}" --profile tools run --rm -T wpcli wp "$@"; }

# Deletes posts or pages matching a slug. Quiet when nothing matches.
delete_default() {
	local post_type="$1" slug="$2" ids
	ids="$(wpc post list --post_type="$post_type" --name="$slug" --post_status=any --format=ids 2>/dev/null || true)"
	if [[ -n "$ids" ]]; then
		echo "Deleting default $post_type '$slug' ($ids)"
		wpc post delete $ids --force >/dev/null
	fi
}

echo "==> Starting db, php and nginx"
"${COMPOSE[@]}" up -d --wait db php nginx

echo "==> Waiting for wp-config.php"
for _ in $(seq 1 60); do
	if "${COMPOSE[@]}" exec -T php test -f /var/www/html/wp-config.php >/dev/null 2>&1; then
		break
	fi
	sleep 2
done
"${COMPOSE[@]}" exec -T php test -f /var/www/html/wp-config.php >/dev/null 2>&1 || {
	echo "wp-config.php was not created in the php container." >&2
	exit 1
}

echo "==> Waiting for the database"
db_ready=0
for _ in $(seq 1 60); do
	if wpc db query 'SELECT 1' >/dev/null 2>&1; then
		db_ready=1
		break
	fi
	sleep 2
done
if [[ "$db_ready" -ne 1 ]]; then
	echo "Database did not answer in time." >&2
	exit 1
fi

if wpc core is-installed >/dev/null 2>&1; then
	echo "==> WordPress already installed"
else
	echo "==> Installing WordPress"
	# The password goes in on stdin (--prompt reads it), so it is not in the process list or the shell history.
	printf '%s\n' "$WP_ADMIN_PASSWORD" | wpc core install \
		--url="$WP_SITE_URL" \
		--title="$WP_TITLE" \
		--admin_user="$WP_ADMIN_USER" \
		--admin_email="$WP_ADMIN_EMAIL" \
		--prompt=admin_password \
		--skip-email >/dev/null
fi

echo "==> Settings"
wpc option update timezone_string "$WP_TIMEZONE" >/dev/null
wpc option update blogname "$WP_TITLE" >/dev/null
wpc rewrite structure '/blog/%postname%/' >/dev/null
wpc option update default_comment_status closed >/dev/null
wpc option update default_ping_status closed >/dev/null
wpc option update default_pingback_flag 0 >/dev/null

echo "==> Removing default content"
delete_default post hello-world
delete_default page sample-page
delete_default page privacy-policy

echo "==> Plugin and theme"
if ! wpc plugin activate ttl-core >/dev/null 2>&1; then
	warn "ttl-core could not be activated. Check wp-content/plugins/ttl-core."
fi
if ! wpc theme activate ttl >/dev/null 2>&1; then
	warn "theme 'ttl' is not active yet. It is expected until the theme is in wp-content/themes/ttl. Run: bash wordpress/bin/wp.sh theme activate ttl"
fi

echo "==> Flushing rewrite rules"
wpc rewrite flush >/dev/null

code="$(curl -s -o /dev/null -w '%{http_code}' "$WP_SITE_URL/" || true)"
echo "==> Front page HTTP status: ${code:-none}"
echo "Site:  $WP_SITE_URL/"
echo "Admin: $WP_SITE_URL/wp-admin/  (user from wordpress/.env)"
