<?php
/**
 * Site-wide constants. Values mirror src/lib/site.ts and src/app/layout.tsx in the Next.js source.
 *
 * @package ttl-core
 */

defined( 'ABSPATH' ) || exit;

/**
 * Public origin used for canonical URLs, feed links and Open Graph image URLs.
 * Stays the production origin on every environment, so the output matches the Next.js build.
 * Override with define( 'TTL_CANONICAL_ORIGIN', '...' ) in wp-config.php only if you must.
 *
 * @return string Origin without a trailing slash.
 */
function ttl_site_origin() {
	if ( defined( 'TTL_CANONICAL_ORIGIN' ) ) {
		return untrailingslashit( (string) TTL_CANONICAL_ORIGIN );
	}
	return 'https://trustedtechleader.com';
}

/**
 * Absolute public URL for a site path such as /blog/.
 *
 * @param string $path Path starting with a slash.
 * @return string
 */
function ttl_public_url( $path ) {
	return ttl_site_origin() . '/' . ltrim( (string) $path, '/' );
}

/**
 * Defaults from SITE and the root layout metadata.
 *
 * @return array<string, string>
 */
function ttl_site_defaults() {
	return array(
		'name'        => 'TrustedTechLeader',
		'title'       => 'Social Content, Ads, CRM & Automation | TrustedTechLeader',
		'description' => 'Done-for-you marketing for US small businesses: social posts and short videos, Meta and Google ads, CRM setup and automations. Free 20-minute consultation.',
		'locale'      => 'en_US',
		'og_image'    => '/assets/img/og-default.png',
		'theme_color' => '#F5F3EE',
	);
}
