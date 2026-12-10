<?php
/**
 * Removes WordPress head output that duplicates ttl-core, and turns off core sitemaps and XML-RPC.
 *
 * @package ttl-core
 */

defined( 'ABSPATH' ) || exit;

// Head duplicates. ttl-core prints canonical, and the other tags are not part of the static site.
remove_action( 'wp_head', 'rel_canonical' );
remove_action( 'wp_head', 'wp_generator' );
remove_action( 'wp_head', 'wp_shortlink_wp_head', 10 );
remove_action( 'wp_head', 'rest_output_link_wp_head', 10 );
remove_action( 'wp_head', 'wp_oembed_add_discovery_links' );
remove_action( 'wp_head', 'wlwmanifest_link' );
remove_action( 'wp_head', 'rsd_link' );
remove_action( 'template_redirect', 'rest_output_link_header', 11 );
remove_action( 'template_redirect', 'wp_shortlink_header', 11 );

// Emoji scripts and styles.
remove_action( 'wp_head', 'print_emoji_detection_script', 7 );
remove_action( 'admin_print_scripts', 'print_emoji_detection_script' );
remove_action( 'wp_print_styles', 'print_emoji_styles' );
remove_action( 'admin_print_styles', 'print_emoji_styles' );
remove_filter( 'the_content_feed', 'wp_staticize_emoji' );
remove_filter( 'comment_text_rss', 'wp_staticize_emoji' );
remove_filter( 'wp_mail', 'wp_staticize_emoji_for_email' );

// Core adds <style id="wp-img-auto-sizes-contain-inline-css"> to every page and sizes="auto" to images. The source has
// neither, so both are off.
add_filter( 'wp_img_tag_add_auto_sizes', '__return_false' );
remove_action( 'wp_head', 'wp_print_auto_sizes_contain_css_fix', 1 );

// One sitemap only: AIOSEO serves sitemap.xml dynamically, so turn off the core one.
add_filter( 'wp_sitemaps_enabled', '__return_false' );

// XML-RPC is not used. Pingbacks are off with it.
add_filter( 'xmlrpc_enabled', '__return_false' );
add_filter(
	'wp_headers',
	static function ( $headers ) {
		unset( $headers['X-Pingback'] );
		return $headers;
	}
);

// oEmbed is not used. Its REST route exposes the author login (author_name, author_url) of any post.
remove_action( 'rest_api_init', 'wp_oembed_register_route' );
add_filter( 'embed_oembed_discover', '__return_false' );
add_filter(
	'oembed_response_data',
	static function ( $data ) {
		unset( $data['author_name'], $data['author_url'] );
		return $data;
	}
);

// The login form must not say whether a username exists. Core words "unknown username" and "wrong password" differently,
// which lets anyone list valid logins. Both now get the same message.
add_filter(
	'login_errors',
	static function ( $message ) {
		global $errors;
		if ( $errors instanceof WP_Error ) {
			$codes = array( 'invalid_username', 'invalid_email', 'incorrect_password' );
			foreach ( $codes as $code ) {
				if ( $errors->get_error_code() === $code || in_array( $code, $errors->get_error_codes(), true ) ) {
					return '<strong>Error:</strong> The username or password is incorrect.';
				}
			}
		}
		return $message;
	}
);
