<?php
/**
 * /blog/feed.xml: RSS 2.0 of published posts, matching src/app/blog/feed.xml/route.ts.
 *
 * @package ttl-core
 */

defined( 'ABSPATH' ) || exit;

/**
 * Feed description and channel title, copied from the Next.js route.
 *
 * @return array<string, string>
 */
function ttl_feed_channel() {
	return array(
		'title'       => ttl_site_defaults()['name'] . ' blog',
		'description' => 'Plain-language notes on SEO, GEO and AEO, Google Business Profile, hiring a marketing partner and how a month-to-month plan works.',
	);
}

/**
 * Adds the rewrite rule for /blog/feed.xml. Rules are flushed on activation.
 *
 * @return void
 */
function ttl_register_feed_rewrite() {
	add_rewrite_rule( '^blog/feed\.xml$', 'index.php?ttl_feed=1', 'top' );
}

add_filter(
	'query_vars',
	static function ( $vars ) {
		$vars[] = 'ttl_feed';
		return $vars;
	}
);

/**
 * Serves the feed before WordPress picks a template or redirects.
 *
 * @return void
 */
function ttl_maybe_render_feed() {
	if ( '1' !== (string) get_query_var( 'ttl_feed' ) ) {
		return;
	}
	// Only at the pretty URL. A ?ttl_feed=1 on any other URL is ignored and renders as that page.
	$path = (string) wp_parse_url( wp_unslash( isset( $_SERVER['REQUEST_URI'] ) ? (string) $_SERVER['REQUEST_URI'] : '/' ), PHP_URL_PATH );
	if ( '/blog/feed.xml' !== $path ) {
		return;
	}

	$posts = ttl_feed_posts();
	$newest = '';
	foreach ( $posts as $post ) {
		if ( $post->post_modified_gmt > $newest && '0000-00-00 00:00:00' !== $post->post_modified_gmt ) {
			$newest = $post->post_modified_gmt;
		}
	}

	$body = ttl_build_feed_xml( $posts );
	$etag = '"' . md5( $body ) . '"';

	status_header( 200 );
	header( 'Content-Type: application/rss+xml; charset=utf-8' );
	header( 'Cache-Control: public, max-age=300' );
	header( 'ETag: ' . $etag );
	if ( '' !== $newest ) {
		header( 'Last-Modified: ' . ttl_feed_date( $newest ) );
	}

	$if_none_match = isset( $_SERVER['HTTP_IF_NONE_MATCH'] ) ? trim( wp_unslash( (string) $_SERVER['HTTP_IF_NONE_MATCH'] ) ) : '';
	if ( '' !== $if_none_match && in_array( $etag, array_map( 'trim', explode( ',', $if_none_match ) ), true ) ) {
		status_header( 304 );
		exit;
	}

	echo $body; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built with ttl_feed_xml_text().
	exit;
}

/**
 * Item title as the old static feed had it: the article's first <h1> (the source's headline), with the stored
 * post title as the fallback.
 *
 * @param WP_Post $post Post.
 * @return string Plain text.
 */
function ttl_feed_item_title( $post ) {
	if ( preg_match( '/<h1[^>]*>(.*?)<\/h1>/is', (string) $post->post_content, $m ) ) {
		$title = trim( html_entity_decode( wp_strip_all_tags( $m[1] ), ENT_QUOTES, 'UTF-8' ) );
		if ( '' !== $title ) {
			return $title;
		}
	}
	return html_entity_decode( $post->post_title, ENT_QUOTES, 'UTF-8' );
}

/** Feed size cap: the newest published posts. */
const TTL_FEED_MAX_ITEMS = 50;

/**
 * Published posts for the feed, newest first, capped at TTL_FEED_MAX_ITEMS.
 *
 * @return WP_Post[]
 */
function ttl_feed_posts() {
	return get_posts(
		array(
			'post_type'        => 'post',
			'post_status'      => 'publish',
			'numberposts'      => TTL_FEED_MAX_ITEMS,
			// Newest first. Posts on the same day follow menu_order, which the importer sets from the /blog/ hub
			// listing (the old static feed's order), then ID.
			'orderby'          => array(
				'date'       => 'DESC',
				'menu_order' => 'ASC',
				'ID'         => 'ASC',
			),
			'no_found_rows'    => true,
			'suppress_filters' => true,
		)
	);
}

add_action( 'template_redirect', 'ttl_maybe_render_feed', 0 );

/**
 * Escapes text for XML, same rules as the Next.js route (& < > " ').
 *
 * @param string $value Text.
 * @return string
 */
function ttl_feed_xml_text( $value ) {
	return htmlspecialchars( (string) $value, ENT_XML1 | ENT_QUOTES, 'UTF-8' );
}

/**
 * RFC 822 date in GMT.
 *
 * @param string $gmt_mysql_date Date as stored in post_date_gmt or post_modified_gmt.
 * @return string
 */
function ttl_feed_date( $gmt_mysql_date ) {
	return gmdate( 'D, d M Y H:i:s', strtotime( $gmt_mysql_date . ' UTC' ) ) . ' GMT';
}

/**
 * Builds the RSS document from published posts, newest first.
 *
 * @return string
 */
function ttl_build_feed_xml( array $posts ) {
	$channel  = ttl_feed_channel();
	$origin   = ttl_site_origin();
	$feed_url = ttl_public_url( '/blog/feed.xml' );
	$blog_url = ttl_public_url( '/blog/' );

	// Without posts the date is fixed (not "now"), so the ETag stays the same between requests.
	$last_build = ttl_feed_date( '1970-01-01 00:00:00' );
	$newest     = '';
	$items      = array();

	foreach ( $posts as $post ) {
		if ( $post->post_modified_gmt > $newest && '0000-00-00 00:00:00' !== $post->post_modified_gmt ) {
			$newest = $post->post_modified_gmt;
		}
		$path = wp_parse_url( get_permalink( $post ), PHP_URL_PATH );
		$link = $origin . ( is_string( $path ) ? $path : '/blog/' . $post->post_name . '/' );

		$description = ttl_get_meta_string( $post->ID, '_ttl_seo_description' );
		if ( '' === $description ) {
			$description = wp_strip_all_tags( (string) $post->post_excerpt );
		}
		$description = html_entity_decode( $description, ENT_QUOTES, 'UTF-8' );

		$items[] = implode(
			"\n",
			array(
				'    <item>',
				'      <title>' . ttl_feed_xml_text( ttl_feed_item_title( $post ) ) . '</title>',
				'      <link>' . ttl_feed_xml_text( $link ) . '</link>',
				'      <guid isPermaLink="true">' . ttl_feed_xml_text( $link ) . '</guid>',
				'      <pubDate>' . ttl_feed_date( $post->post_date_gmt ) . '</pubDate>',
				'      <description>' . ttl_feed_xml_text( $description ) . '</description>',
				'    </item>',
			)
		);
	}

	if ( '' !== $newest ) {
		$last_build = ttl_feed_date( $newest );
	}

	$lines = array(
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
		'  <channel>',
		'    <title>' . ttl_feed_xml_text( $channel['title'] ) . '</title>',
		'    <link>' . ttl_feed_xml_text( $blog_url ) . '</link>',
		'    <description>' . ttl_feed_xml_text( $channel['description'] ) . '</description>',
		'    <language>en-us</language>',
		'    <lastBuildDate>' . $last_build . '</lastBuildDate>',
		'    <atom:link href="' . ttl_feed_xml_text( $feed_url ) . '" rel="self" type="application/rss+xml" />',
	);
	if ( $items ) {
		$lines[] = implode( "\n", $items );
	}
	$lines[] = '  </channel>';
	$lines[] = '</rss>';

	return implode( "\n", $lines ) . "\n";
}
