<?php
/**
 * Document title, meta description, canonical, robots, head tags and JSON-LD.
 * Output follows the post meta in wordpress/docs/contract.md. Empty meta falls back to the site defaults.
 *
 * @package ttl-core
 */

defined( 'ABSPATH' ) || exit;

/**
 * Post ID of the current singular request, or 0.
 *
 * @return int
 */
function ttl_seo_post_id() {
	return is_singular() ? (int) get_queried_object_id() : 0;
}

/**
 * Document title. The theme must call add_theme_support( 'title-tag' ) for WordPress to print it.
 *
 * @param string $title Title WordPress would print.
 * @return string
 */
function ttl_resolved_title( $title = '' ) {
	$seo = ttl_get_meta_string( ttl_seo_post_id(), '_ttl_seo_title' );
	if ( '' !== $seo ) {
		return $seo;
	}
	return ttl_site_defaults()['title'];
}

add_filter( 'pre_get_document_title', 'ttl_resolved_title', 20 );

/**
 * Meta description with the site default.
 *
 * @return string
 */
function ttl_resolved_description() {
	$description = ttl_get_meta_string( ttl_seo_post_id(), '_ttl_seo_description' );
	return '' !== $description ? $description : ttl_site_defaults()['description'];
}

/**
 * Canonical URL. Uses the stored value, or the page path on the production origin.
 *
 * @return string Empty when there is no canonical for this request.
 */
function ttl_resolved_canonical() {
	$post_id   = ttl_seo_post_id();
	$canonical = ttl_get_meta_string( $post_id, '_ttl_canonical' );
	// Imported pages (with a source path) keep exactly the source canonical, including none.
	if ( '' !== $canonical || ! $post_id || '' !== ttl_get_meta_string( $post_id, '_ttl_source_path' ) ) {
		return $canonical;
	}
	$path = wp_parse_url( get_permalink( $post_id ), PHP_URL_PATH );
	return ttl_public_url( is_string( $path ) ? $path : '/' );
}

/**
 * Attribute names allowed on stored head tags. Covers what the importer writes (name, property, content, rel,
 * href, type) and the other attributes the head uses for link and meta tags.
 *
 * @return string[]
 */
function ttl_head_tag_attributes() {
	return array( 'name', 'property', 'content', 'rel', 'href', 'hreflang', 'type', 'media', 'sizes', 'as', 'crossorigin' );
}

/**
 * Renders one head tag from a stored { tag, attrs } entry. Only meta and link tags are allowed.
 *
 * @param mixed $entry Decoded entry.
 * @return string HTML, or an empty string if the entry is not valid.
 */
function ttl_render_head_tag( $entry ) {
	if ( ! is_array( $entry ) || ! isset( $entry['tag'], $entry['attrs'] ) || ! is_array( $entry['attrs'] ) ) {
		return '';
	}
	if ( ! in_array( $entry['tag'], array( 'meta', 'link' ), true ) ) {
		return '';
	}
	$html = '';
	foreach ( $entry['attrs'] as $name => $value ) {
		// Only attributes the importer stores (og/twitter, canonical, alternate). Anything else is dropped,
		// which also rules out http-equiv, refresh, on* handlers and style.
		if ( ! is_string( $name ) || ! in_array( strtolower( $name ), ttl_head_tag_attributes(), true ) ) {
			continue;
		}
		if ( ! is_scalar( $value ) || preg_match( '/^\s*javascript:/i', (string) $value ) ) {
			continue;
		}
		$html .= ' ' . strtolower( $name ) . '="' . esc_attr( (string) $value ) . '"';
	}
	// A tag with no identifying attribute (name, property or rel) would print as a stray <meta content="...">.
	if ( '' === $html || ! preg_match( '/ (name|property|rel)="/', $html ) ) {
		return '';
	}
	return '<' . $entry['tag'] . $html . ' />' . "\n";
}

/**
 * Key used to avoid printing the same og/twitter property twice.
 *
 * @param array<string, mixed> $entry Entry with attrs.
 * @return string
 */
function ttl_head_entry_key( $entry ) {
	$attrs = isset( $entry['attrs'] ) && is_array( $entry['attrs'] ) ? $entry['attrs'] : array();
	if ( isset( $attrs['property'] ) && is_string( $attrs['property'] ) ) {
		return 'property:' . strtolower( $attrs['property'] );
	}
	if ( isset( $attrs['name'] ) && is_string( $attrs['name'] ) ) {
		return 'name:' . strtolower( $attrs['name'] );
	}
	return '';
}

/**
 * Default social tags from the root layout (openGraph and twitter), built for the current page.
 *
 * @param string $title       Resolved title.
 * @param string $description Resolved description.
 * @return array<int, array<string, mixed>>
 */
function ttl_default_head_entries( $title, $description ) {
	$defaults = ttl_site_defaults();
	$image    = ttl_public_url( $defaults['og_image'] );
	$meta     = static function ( $key, $value ) {
		$attr = false !== strpos( $key, 'twitter:' ) ? 'name' : 'property';
		return array(
			'tag'   => 'meta',
			'attrs' => array(
				$attr   => $key,
				'content' => $value,
			),
		);
	};

	return array(
		$meta( 'og:type', 'website' ),
		$meta( 'og:site_name', $defaults['name'] ),
		$meta( 'og:locale', $defaults['locale'] ),
		$meta( 'og:title', $title ),
		$meta( 'og:description', $description ),
		$meta( 'og:image', $image ),
		$meta( 'og:image:width', '1200' ),
		$meta( 'og:image:height', '630' ),
		$meta( 'twitter:card', 'summary_large_image' ),
		$meta( 'twitter:title', $title ),
		$meta( 'twitter:description', $description ),
		$meta( 'twitter:image', $image ),
	);
}

/**
 * Prints the TTL head block: description, canonical, robots, stored head tags (with defaults
 * for anything missing), and JSON-LD.
 *
 * @return void
 */
function ttl_output_seo_head() {
	$post_id = ttl_seo_post_id();

	echo '<meta name="description" content="' . esc_attr( ttl_resolved_description() ) . '" />' . "\n";

	$canonical = ttl_resolved_canonical();
	if ( '' !== $canonical ) {
		echo '<link rel="canonical" href="' . esc_url( $canonical ) . '" />' . "\n";
	}

	$robots = ttl_get_meta_string( $post_id, '_ttl_robots' );
	if ( '' !== $robots ) {
		echo '<meta name="robots" content="' . esc_attr( $robots ) . '" />' . "\n";
	}

	$stored  = ttl_decode_json_list( ttl_get_meta_string( $post_id, '_ttl_head_meta' ) );
	$present = array();
	foreach ( $stored as $entry ) {
		echo ttl_render_head_tag( $entry ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped inside.
		$key = ttl_head_entry_key( is_array( $entry ) ? $entry : array() );
		if ( '' !== $key ) {
			$present[ $key ] = true;
		}
	}

	// Imported pages carry their exact source tags; defaults are only for content created in wp-admin.
	$defaults = '' === ttl_get_meta_string( $post_id, '_ttl_source_path' )
		? ttl_default_head_entries( ttl_resolved_title(), ttl_resolved_description() )
		: array();
	foreach ( $defaults as $entry ) {
		$key = ttl_head_entry_key( $entry );
		if ( isset( $present[ $key ] ) ) {
			continue;
		}
		echo ttl_render_head_tag( $entry ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped inside.
	}

	foreach ( ttl_decode_json_list( ttl_get_meta_string( $post_id, '_ttl_jsonld' ) ) as $body ) {
		if ( ! is_string( $body ) ) {
			continue;
		}
		$data = json_decode( $body, true );
		if ( JSON_ERROR_NONE !== json_last_error() || ! is_array( $data ) ) {
			continue;
		}
		// JSON_HEX_TAG keeps "</script>" out of the output.
		$json = wp_json_encode( $data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG );
		if ( false === $json ) {
			continue;
		}
		wp_print_inline_script_tag( $json, array( 'type' => 'application/ld+json' ) );
	}
}

add_action( 'wp_head', 'ttl_output_seo_head', 1 );
