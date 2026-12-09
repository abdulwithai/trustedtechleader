<?php
/**
 * Keeps user names and archive pages out of the public site. The source site has none of them, so every one of
 * these requests gets the theme's 404 page (with noindex), not a redirect or a listing.
 *
 * @package ttl-core
 */

defined( 'ABSPATH' ) || exit;

/* ---------- user enumeration ---------- */

/**
 * Removes the user routes from the REST API for anyone who cannot list users.
 * Keeps /wp/v2/users/me, which the block editor uses for the signed-in user.
 */
add_filter(
	'rest_endpoints',
	static function ( $endpoints ) {
		if ( current_user_can( 'list_users' ) ) {
			return $endpoints;
		}
		unset( $endpoints['/wp/v2/users'], $endpoints['/wp/v2/users/(?P<id>[\d]+)'] );
		return $endpoints;
	}
);

/* ---------- archives, search and paging ---------- */

/**
 * Sends the theme's 404 template with a 404 status and noindex.
 *
 * @return void Exits.
 */
function ttl_send_404() {
	global $wp_query;
	if ( $wp_query instanceof WP_Query ) {
		$wp_query->set_404();
	}
	status_header( 404 );
	nocache_headers();
	// A feed request has already set the RSS content type by this point; the 404 page is HTML.
	header( 'Content-Type: text/html; charset=UTF-8' );
	header( 'X-Robots-Tag: noindex' );
	$template = get_404_template();
	if ( $template ) {
		include $template;
	}
	exit;
}

/**
 * Runs before redirect_canonical (priority 10), so ?author=N gets a 404 and not a redirect to /blog/author/<slug>/.
 *
 * Blocked: author, category, tag, other taxonomy, date, search, attachment, paged, post type archives and every core
 * feed (/feed/, /?feed=rss2, /comments/feed/, /about/feed/, ...). Core feeds list the login name in dc:creator and
 * are not part of the source site. /blog/feed.xml is served by feed.php at template_redirect priority 0, so it exits
 * before this runs. Any other request that is not a singular post or page, the static front page, a 404 or a feed
 * also gets a 404 (this is what index.php would otherwise render).
 *
 * @return void
 */
function ttl_block_non_content_requests() {
	if ( is_admin() ) {
		return;
	}
	$blocked = is_author()
		|| is_category()
		|| is_tag()
		|| is_tax()
		|| is_date()
		|| is_search()
		|| is_attachment()
		|| is_paged()
		|| is_post_type_archive()
		|| is_feed();

	$content = is_singular() || is_front_page() || is_404();

	if ( $blocked || ! $content ) {
		ttl_send_404();
	}
}

add_action( 'template_redirect', 'ttl_block_non_content_requests', 1 );

/**
 * A singular page or post requested with the wrong letter case (/About/) gets a 301 to the canonical-case permalink.
 * Only a case-only difference is redirected. MySQL matches the slug case-insensitively, so without this the same page
 * would be served at both URLs. Runs before ttl_block_non_content_requests.
 *
 * @return void Exits when it redirects.
 */
function ttl_redirect_wrong_case() {
	if ( is_admin() || ! is_singular() || ! isset( $_SERVER['REQUEST_URI'] ) ) {
		return;
	}
	$requested = (string) wp_parse_url( wp_unslash( (string) $_SERVER['REQUEST_URI'] ), PHP_URL_PATH );
	$permalink = get_permalink( get_queried_object_id() );
	$canonical = (string) wp_parse_url( (string) $permalink, PHP_URL_PATH );
	if ( '' === $requested || '' === $canonical || $requested === $canonical ) {
		return;
	}
	if ( strtolower( $requested ) === strtolower( $canonical ) ) {
		wp_safe_redirect( $permalink, 301 );
		exit;
	}
}

add_action( 'template_redirect', 'ttl_redirect_wrong_case', 0 );

/**
 * `name` is a reserved WordPress query variable (the post slug). The booking page is prefilled with /book/?name=Jo, and
 * WordPress would read that as "find the post called Jo", then redirect to the closest slug (/industries/job-shops/)
 * or 404. The visitor's browser script reads ?name= from the address bar, so the server can safely ignore it.
 * Only the query string is cleared. Rewrite-rule matches still set `name` for real permalinks.
 *
 * @param bool $do_parse Whether WordPress should parse the request. Passed through unchanged.
 * @return bool
 */
function ttl_ignore_name_query_arg( $do_parse ) {
	if ( ! is_admin() ) {
		unset( $_GET['name'], $_REQUEST['name'] );
	}
	return $do_parse;
}

add_filter( 'do_parse_request', 'ttl_ignore_name_query_arg', 1 );
