<?php
/**
 * Booking module: loader. Loaded by ttl-booking.php for every includes/<module>/module.php file.
 *
 * Adds the tables (ttlb_bookings, ttlb_blocks) through ttlb_schemas, the public routes (ttlb_register_routes), the single
 * reminder cron job, the admin screens (ttlb_admin_menu), the legacy importer (ttlb_legacy_importers, run by the shared
 * `wp ttlb import-legacy` command) and, under WP-CLI, `wp ttlb reminders run`. See docs/ttlb-booking.md.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/class-text.php';
require_once __DIR__ . '/class-validate.php';
require_once __DIR__ . '/class-timezones.php';
require_once __DIR__ . '/class-slots.php';
require_once __DIR__ . '/class-ics.php';
require_once __DIR__ . '/class-templates.php';
require_once __DIR__ . '/class-store.php';
require_once __DIR__ . '/class-cap.php';
require_once __DIR__ . '/class-service.php';
require_once __DIR__ . '/class-calendar.php';
require_once __DIR__ . '/class-routes.php';
require_once __DIR__ . '/class-reminders.php';
require_once __DIR__ . '/class-legacy-import.php';

add_filter(
	'ttlb_schemas',
	static function ( $schemas ) {
		global $wpdb;
		$charset = $wpdb->get_charset_collate();
		if ( ! is_array( $schemas ) ) {
			$schemas = array();
		}
		$schemas['bookings'] = 'CREATE TABLE ' . TTLB_Db::table( 'bookings' ) . " (
  id char(36) NOT NULL,
  token_hash char(64) NOT NULL,
  start_at datetime(3) NOT NULL,
  end_at datetime(3) NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'confirmed',
  name varchar(100) NOT NULL DEFAULT '',
  email varchar(254) NOT NULL DEFAULT '',
  email_lower varchar(254) NOT NULL DEFAULT '',
  company varchar(150) NOT NULL DEFAULT '',
  website varchar(200) NOT NULL DEFAULT '',
  need text NOT NULL,
  timezone varchar(64) NOT NULL DEFAULT '',
  meet_link varchar(500) NULL,
  sequence int(10) unsigned NOT NULL DEFAULT 0,
  cancel_reason text NOT NULL,
  source longtext NULL,
  reminder_24 char(1) NOT NULL DEFAULT '0',
  reminder_1 char(1) NOT NULL DEFAULT '0',
  slack_1 char(1) NOT NULL DEFAULT '0',
  owner_email_1 char(1) NOT NULL DEFAULT '0',
  fail_24 tinyint(3) unsigned NOT NULL DEFAULT 0,
  fail_1 tinyint(3) unsigned NOT NULL DEFAULT 0,
  created_at datetime(3) NOT NULL,
  updated_at datetime(3) NOT NULL,
  PRIMARY KEY  (id),
  UNIQUE KEY token_hash (token_hash),
  KEY start_at (start_at),
  KEY email_lower (email_lower),
  KEY status_start (status, start_at)
) {$charset};";
		$schemas['blocks']   = 'CREATE TABLE ' . TTLB_Db::table( 'blocks' ) . " (
  id char(36) NOT NULL,
  start_at datetime(3) NOT NULL,
  end_at datetime(3) NOT NULL,
  reason varchar(200) NOT NULL DEFAULT '',
  recurrence varchar(10) NOT NULL DEFAULT 'none',
  created_at datetime(3) NOT NULL,
  PRIMARY KEY  (id),
  KEY start_at (start_at)
) {$charset};";
		return $schemas;
	}
);

add_action( 'ttlb_register_routes', array( 'TTLB_Booking_Routes', 'register' ) );

// Reminders: one WP-cron job every five minutes (production can run `wp cron event run --due-now` from system cron).
add_action(
	'plugins_loaded',
	static function (): void {
		TTLB_Cron::schedule( 'ttlb_reminders', TTLB_Reminders::INTERVAL );
	},
	20
);
add_action( 'ttlb_reminders', array( 'TTLB_Reminders', 'cron' ) );

// Admin screens: the Calendar and Bookings submenus, and their admin-post handlers (nonce and capability checked there).
require_once __DIR__ . '/../admin/booking-calendar.php';
require_once __DIR__ . '/../admin/booking-bookings.php';
add_action( 'ttlb_admin_menu', array( 'TTLB_Admin_Calendar', 'menu' ) );
add_action( 'ttlb_admin_menu', array( 'TTLB_Admin_Bookings', 'menu' ) );

// Legacy importer for `wp ttlb import-legacy bookings <dir> [--dry-run]`. A failure ends the command with a fixed message
// (the shared command only catches its own error class), so no report is printed for a bad directory.
add_filter(
	'ttlb_legacy_importers',
	static function ( $importers ) {
		$importers = is_array( $importers ) ? $importers : array();
		$importers['bookings'] = static function ( string $dir, bool $dry_run ): array {
			$real = realpath( $dir );
			if ( false === $real || ! is_dir( $real ) ) {
				WP_CLI::error( 'The directory does not exist. (dir_missing)' );
			}
			$result = TTLB_Legacy_Import::bookings( $real, $dry_run );
			if ( ! $result['ok'] ) {
				WP_CLI::error( $result['error'] . ' (file_invalid)' );
			}
			$result['rejected'] = array_slice( $result['rejected'], 0, 200 );
			return $result;
		};
		return $importers;
	}
);

if ( defined( 'WP_CLI' ) && WP_CLI ) {
	require_once TTLB_DIR . 'cli/booking.php';
	require_once TTLB_DIR . 'cli/legacy.php';
}
