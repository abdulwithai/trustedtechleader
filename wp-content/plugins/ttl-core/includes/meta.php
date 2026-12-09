<?php
/**
 * Post meta registered for pages, posts and the three content types. Keys and meanings are in wordpress/docs/contract.md.
 *
 * @package ttl-core
 */

defined( 'ABSPATH' ) || exit;

/**
 * Post types that carry TTL meta.
 *
 * @return string[]
 */
function ttl_meta_post_types() {
	return array( 'page', 'post', 'case_study', 'industry', 'service' );
}

/**
 * Meta keys and their sanitizers.
 *
 * @return array<string, callable>
 */
function ttl_meta_keys() {
	return array(
		'_ttl_source_path'     => 'sanitize_text_field',
		'_ttl_seo_title'       => 'sanitize_text_field',
		'_ttl_seo_description' => 'sanitize_text_field',
		'_ttl_canonical'       => 'esc_url_raw',
		'_ttl_robots'          => 'sanitize_text_field',
		'_ttl_head_meta'       => 'ttl_sanitize_json_list',
		'_ttl_jsonld'          => 'ttl_sanitize_json_list',
		'_ttl_html_class'      => 'sanitize_text_field',
		'_ttl_body_class'      => 'sanitize_text_field',
		'_ttl_shell'           => 'sanitize_key',
	);
}

/**
 * Registers every TTL meta key on every supported post type.
 *
 * @return void
 */
function ttl_register_meta() {
	foreach ( ttl_meta_post_types() as $post_type ) {
		foreach ( ttl_meta_keys() as $key => $sanitize ) {
			$auth = ttl_meta_auth_callback( $key );
			register_post_meta(
				$post_type,
				$key,
				array(
					'type'              => 'string',
					'single'            => true,
					'show_in_rest'      => true,
					'sanitize_callback' => $sanitize,
					'auth_callback'     => $auth,
				)
			);
		}
	}
}

/**
 * Meta keys that change what the server prints as markup or routing (source path, shell, raw head tags and
 * JSON-LD, classes). Only administrators may write them; editors may write the SEO text fields.
 *
 * @return string[]
 */
function ttl_admin_only_meta_keys() {
	return array(
		'_ttl_source_path',
		'_ttl_shell',
		'_ttl_head_meta',
		'_ttl_jsonld',
		'_ttl_html_class',
		'_ttl_body_class',
	);
}

/**
 * Auth callback for a TTL meta key. Writing needs edit rights on that post; admin-only keys also need manage_options.
 * For a new post (no ID yet) the check falls back to edit_posts.
 *
 * @param string $key Meta key.
 * @return callable
 */
function ttl_meta_auth_callback( $key ) {
	$admin_only = in_array( $key, ttl_admin_only_meta_keys(), true );
	return static function ( $allowed, $meta_key, $post_id ) use ( $admin_only ) {
		$post_id = (int) $post_id;
		$can     = $post_id > 0 ? current_user_can( 'edit_post', $post_id ) : current_user_can( 'edit_posts' );
		if ( ! $can ) {
			return false;
		}
		return $admin_only ? current_user_can( 'manage_options' ) : true;
	};
}

/**
 * Sanitizer for meta that holds a JSON array. Keeps the value only if it decodes to an array.
 *
 * @param mixed $value Raw value.
 * @return string Re-encoded JSON array, or an empty string.
 */
function ttl_sanitize_json_list( $value ) {
	if ( ! is_string( $value ) || '' === trim( $value ) ) {
		return '';
	}
	$decoded = json_decode( $value, true );
	if ( JSON_ERROR_NONE !== json_last_error() || ! is_array( $decoded ) ) {
		return '';
	}
	$encoded = wp_json_encode( $decoded, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	return false === $encoded ? '' : $encoded;
}

/**
 * Reads a TTL meta value as a trimmed string.
 *
 * @param int    $post_id Post ID, 0 for none.
 * @param string $key     Meta key.
 * @return string
 */
function ttl_get_meta_string( $post_id, $key ) {
	if ( ! $post_id ) {
		return '';
	}
	$value = get_post_meta( (int) $post_id, $key, true );
	return is_string( $value ) ? trim( $value ) : '';
}

/**
 * Decodes a stored JSON-array meta value.
 *
 * @param string $raw Raw meta string.
 * @return array<int, mixed> Empty array when invalid.
 */
function ttl_decode_json_list( $raw ) {
	if ( '' === $raw ) {
		return array();
	}
	$decoded = json_decode( $raw, true );
	return is_array( $decoded ) ? array_values( $decoded ) : array();
}

/**
 * Adds the per-page extra body classes to the body class list.
 */
add_filter(
	'body_class',
	static function ( $classes ) {
		$extra = ttl_get_meta_string( is_singular() ? get_queried_object_id() : 0, '_ttl_body_class' );
		foreach ( preg_split( '/\s+/', $extra, -1, PREG_SPLIT_NO_EMPTY ) as $class ) {
			$classes[] = sanitize_html_class( $class );
		}
		return $classes;
	}
);
