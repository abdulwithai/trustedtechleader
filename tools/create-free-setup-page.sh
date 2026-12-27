#!/usr/bin/env bash
# Creates the published page /free-setup/ (slug "free-setup") and its SEO meta. Idempotent: re-running changes nothing that already exists.
#
# Body and layout come from wp-content/themes/ttl/page-free-setup.php (picked up by slug, no DB content needed).
# Meta set here: _ttl_seo_title, _ttl_seo_description. _ttl_robots is deleted if present so the page stays indexable.
#
# DEPLOYMENT: this script is NOT run automatically. When deploying, run it against PRODUCTION with wp-cli over ssh, e.g.:
#   WP_CMD="ssh <prod-host> wp --path=<wp-root>" bash tools/create-free-setup-page.sh
# Production runs as root, so add --allow-root to WP_CMD. WP_CMD is split on spaces (no spaces in paths).
# (<prod-host> and <wp-root> are placeholders; set them for your server). Without WP_CMD it uses the local docker wp-cli via bin/wp.sh.
set -euo pipefail

SLUG="free-setup"
TITLE="Free CRM and Lead Follow-up Setup"
SEO_TITLE="Free CRM and Lead Follow-up Setup | TrustedTechLeader"
SEO_DESCRIPTION="Free one-time CRM and lead follow-up setup for US small businesses. Month-to-month, no long-term contract, and your accounts stay in your name."

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# WP_CMD overrides the wp-cli invocation (for example an ssh command to production). Word-split on purpose.
if [[ -n "${WP_CMD:-}" ]]; then
	read -r -a WP <<< "$WP_CMD"
else
	WP=(bash bin/wp.sh)
fi

if (( ${#SEO_DESCRIPTION} > 155 )); then
	echo "SEO description is ${#SEO_DESCRIPTION} characters; must be 155 or fewer." >&2
	exit 1
fi

existing_id="$("${WP[@]}" post list --post_type=page --name="$SLUG" --post_status=publish,draft,pending,private,trash --field=ID | head -n 1)"

if [[ -z "$existing_id" ]]; then
	echo "Creating page /$SLUG/"
	post_id="$("${WP[@]}" post create --post_type=page --post_status=publish --post_name="$SLUG" --post_title="$TITLE" --porcelain)"
else
	echo "Page /$SLUG/ already exists (ID $existing_id); updating meta only"
	post_id="$existing_id"
fi

"${WP[@]}" post meta update "$post_id" _ttl_seo_title "$SEO_TITLE"
"${WP[@]}" post meta update "$post_id" _ttl_seo_description "$SEO_DESCRIPTION"
# Mark the page as managed by ttl-core (source path set), so AIOSEO's duplicate description, canonical and social tags are
# suppressed and ttl-core prints one set. Managed pages get no default social tags, so they are stored here.
SITE="https://trustedtechleader.com"
"${WP[@]}" post meta update "$post_id" _ttl_source_path "/$SLUG/"
"${WP[@]}" post meta update "$post_id" _ttl_canonical "$SITE/$SLUG/"
# Values contain no double quotes or backslashes, so plain printf is enough to build the JSON (no python or jq needed).
IMG="$SITE/assets/img/og-default.png"
HEAD_META="$(printf '[{"tag":"meta","attrs":{"property":"og:title","content":"%s"}},{"tag":"meta","attrs":{"property":"og:description","content":"%s"}},{"tag":"meta","attrs":{"property":"og:url","content":"%s"}},{"tag":"meta","attrs":{"property":"og:site_name","content":"TrustedTechLeader"}},{"tag":"meta","attrs":{"property":"og:image","content":"%s"}},{"tag":"meta","attrs":{"property":"og:type","content":"website"}},{"tag":"meta","attrs":{"name":"twitter:card","content":"summary_large_image"}},{"tag":"meta","attrs":{"name":"twitter:title","content":"%s"}},{"tag":"meta","attrs":{"name":"twitter:description","content":"%s"}},{"tag":"meta","attrs":{"name":"twitter:image","content":"%s"}}]' "$SEO_TITLE" "$SEO_DESCRIPTION" "$SITE/$SLUG/" "$IMG" "$SEO_TITLE" "$SEO_DESCRIPTION" "$IMG")"
"${WP[@]}" post meta update "$post_id" _ttl_head_meta "$HEAD_META"
# Keep the page indexable: remove any robots override. Deleting a missing key is not an error we need to stop on.
"${WP[@]}" post meta delete "$post_id" _ttl_robots >/dev/null 2>&1 || true

echo "Done: page ID $post_id, /$SLUG/"
