<?php
/**
 * Campaigns module: email templates, broadcasts, drip sequences, review requests, suppression and unsubscribe.
 * Loaded by ttl-booking.php through includes/<module>/module.php. Documentation: docs/ttlb-campaigns.md.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/class-camp-validate.php';
require_once __DIR__ . '/class-camp-render.php';
require_once __DIR__ . '/class-camp-tokens.php';
require_once __DIR__ . '/class-camp-store.php';
require_once __DIR__ . '/class-camp-audience.php';
require_once __DIR__ . '/class-camp-engine.php';
require_once __DIR__ . '/class-camp-service.php';
require_once __DIR__ . '/class-camp-routes.php';
require_once __DIR__ . '/class-camp-import.php';
require_once TTLB_DIR . 'includes/admin/campaigns-pages.php';

add_filter( 'ttlb_schemas', array( 'TTLB_Camp_Store', 'schemas' ) );
add_action( 'ttlb_register_routes', array( 'TTLB_Camp_Routes', 'register' ) );

// The engine tick: once a minute from WP-cron (production: system cron runs `wp cron event run --due-now`). The interval and
// the event are registered on every request, as TTLB_Cron requires.
add_action(
	'plugins_loaded',
	static function (): void {
		TTLB_Cron::schedule( 'ttlb_campaign_tick', 60 );
	},
	20
);
add_action(
	'ttlb_campaign_tick',
	static function (): void {
		TTLB_Camp_Engine::tick();
	}
);

// Booking events (fired by the booking module). Only listeners: there is no direct dependency on the booking code.
add_action( 'ttlb_booking_booked', array( 'TTLB_Camp_Hooks', 'scheduled' ), 10, 1 );
add_action( 'ttlb_booking_rescheduled', array( 'TTLB_Camp_Hooks', 'scheduled' ), 10, 1 );
add_action( 'ttlb_booking_cancelled', array( 'TTLB_Camp_Hooks', 'cancelled' ), 10, 1 );

// Admin: a "Campaigns" submenu under TTL Booking, and the single admin-post entry point (nonce and capability checked there).
add_action( 'ttlb_admin_menu', array( 'TTLB_Camp_Admin', 'register_menu' ) );
add_action( 'admin_post_ttlb_campaigns', array( 'TTLB_Camp_Admin', 'handle_post' ) );

// The legacy importer is registered with the ttlb_legacy_importers filter (used by `wp ttlb import-legacy`).
add_filter(
	'ttlb_legacy_importers',
	static function ( $importers ) {
		$importers = is_array( $importers ) ? $importers : array();
		$importers['campaigns'] = array( 'TTLB_Camp_Import', 'run' );
		return $importers;
	}
);

// WP-CLI commands (`wp ttlb campaigns tick`, `wp ttlb import-legacy campaigns`). Loaded only under WP-CLI.
if ( defined( 'WP_CLI' ) && WP_CLI ) {
	require_once TTLB_DIR . 'cli/campaigns.php';
}
