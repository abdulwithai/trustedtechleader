<?php
/**
 * Plugin Name:       TTL Core
 * Plugin URI:        https://trustedtechleader.com
 * Description:       Content types, post meta, SEO head output and the blog feed for the TrustedTechLeader site.
 * Version:           0.1.0
 * Requires at least: 6.5
 * Requires PHP:      8.3
 * Author:            TrustedTechLeader
 * License:           Proprietary
 * Text Domain:       ttl-core
 */

defined( 'ABSPATH' ) || exit;

define( 'TTL_CORE_VERSION', '0.1.0' );
define( 'TTL_CORE_DIR', plugin_dir_path( __FILE__ ) );

require_once TTL_CORE_DIR . 'includes/site.php';
require_once TTL_CORE_DIR . 'includes/post-types.php';
require_once TTL_CORE_DIR . 'includes/meta.php';
require_once TTL_CORE_DIR . 'includes/seo.php';
require_once TTL_CORE_DIR . 'includes/feed.php';
require_once TTL_CORE_DIR . 'includes/cleanup.php';
require_once TTL_CORE_DIR . 'includes/routing.php';

add_action( 'init', 'ttl_register_post_types' );
add_action( 'init', 'ttl_register_meta' );
add_action( 'init', 'ttl_register_feed_rewrite' );

register_activation_hook( __FILE__, 'ttl_core_activate' );
register_deactivation_hook( __FILE__, 'ttl_core_deactivate' );

/**
 * Registers the content types and the feed rule, then flushes rewrite rules.
 * Does not delete data, so reactivating is safe.
 *
 * @return void
 */
function ttl_core_activate() {
	ttl_register_post_types();
	ttl_register_feed_rewrite();
	flush_rewrite_rules();
}

/**
 * Flushes rewrite rules so the custom routes disappear once the plugin is off.
 * Content is kept.
 *
 * @return void
 */
function ttl_core_deactivate() {
	flush_rewrite_rules();
}
