<?php
/**
 * Plugin Name: TTL Booking
 * Description: Booking, availability calendar, contact and CRM for trustedtechleader.com. Replaces the Node booking-server.
 * Version: 0.1.0
 * Requires at least: 6.4
 * Requires PHP: 8.3
 * Text Domain: ttl-booking
 * License: Proprietary
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

define( 'TTLB_VERSION', '0.1.0' );
define( 'TTLB_FILE', __FILE__ );
define( 'TTLB_DIR', plugin_dir_path( __FILE__ ) );

require_once TTLB_DIR . 'includes/core/class-util.php';
require_once TTLB_DIR . 'includes/core/class-crypto.php';
require_once TTLB_DIR . 'includes/core/class-db.php';
require_once TTLB_DIR . 'includes/core/class-settings.php';
require_once TTLB_DIR . 'includes/core/class-http.php';
require_once TTLB_DIR . 'includes/core/class-request.php';
require_once TTLB_DIR . 'includes/core/class-ratelimit.php';
require_once TTLB_DIR . 'includes/core/class-router.php';
require_once TTLB_DIR . 'includes/core/class-mail.php';
require_once TTLB_DIR . 'includes/core/class-notify.php';
require_once TTLB_DIR . 'includes/core/class-turnstile.php';
require_once TTLB_DIR . 'includes/core/class-cron.php';
require_once TTLB_DIR . 'includes/core/class-core-routes.php';
require_once TTLB_DIR . 'includes/admin/class-menu.php';
require_once TTLB_DIR . 'includes/admin/class-settings-page.php';

/**
 * Modules: each module ships includes/<module>/module.php. It is loaded here, in name order. A module adds its tables
 * with the ttlb_schemas filter, its routes with the ttlb_register_routes action, and its cron events with TTLB_Cron.
 */
foreach ( glob( TTLB_DIR . 'includes/*/module.php' ) ?: array() as $ttlb_module_file ) {
	// One broken module must not stop the others or the API. The failure is logged by module folder and class name only.
	try {
		require_once $ttlb_module_file;
	} catch ( Throwable $ttlb_e ) {
		error_log( 'TTLB module ' . basename( dirname( $ttlb_module_file ) ) . ' failed to load (' . get_class( $ttlb_e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
	}
}

/**
 * Activation: create or update the tables and schedule the core cron job.
 *
 * @return void
 */
function ttlb_activate(): void {
	TTLB_Util::ensure_runtime();
	TTLB_Db::install();
	TTLB_Cron::schedule( 'ttlb_prune_rate', HOUR_IN_SECONDS );
}

/**
 * Deactivation: remove the plugin's cron events. Data is kept.
 *
 * @return void
 */
function ttlb_deactivate(): void {
	TTLB_Cron::unschedule_all();
}

register_activation_hook( __FILE__, 'ttlb_activate' );
register_deactivation_hook( __FILE__, 'ttlb_deactivate' );

// Runs before WordPress parses the request. Requests under /api/booking/ or /wpapi/booking/ are answered here and the
// process exits. Every other request passes through untouched.
add_action( 'plugins_loaded', array( 'TTLB_Router', 'maybe_dispatch' ), 1 );

add_action( 'ttlb_register_routes', array( 'TTLB_Core_Routes', 'register' ) );

/**
 * Normal requests: cron intervals and the core job, the admin menu and the admin-post handler.
 */
add_action(
	'plugins_loaded',
	static function (): void {
		TTLB_Cron::init();
		TTLB_Cron::schedule( 'ttlb_prune_rate', HOUR_IN_SECONDS );
		add_action( 'ttlb_prune_rate', array( 'TTLB_RateLimit', 'prune' ) );
		TTLB_Admin_Menu::init();
	},
	10
);

/**
 * Admin, WP-CLI and cron requests also bring the schema up to date (API requests do it in the router). Runs after the
 * modules are loaded (priority 10). Respects the failure backoff and the lock inside TTLB_Db::maybe_upgrade().
 */
add_action(
	'plugins_loaded',
	static function (): void {
		$is_cron = defined( 'DOING_CRON' ) && DOING_CRON;
		$is_cli  = defined( 'WP_CLI' ) && WP_CLI;
		if ( is_admin() || $is_cli || $is_cron ) {
			TTLB_Db::maybe_upgrade();
		}
	},
	20
);
