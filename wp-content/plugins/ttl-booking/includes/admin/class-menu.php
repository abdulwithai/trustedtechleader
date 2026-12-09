<?php
/**
 * Top-level "TTL Booking" admin menu. Modules add their own submenus through the ttlb_admin_menu action.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Menu registration and the admin-post entry for saving settings.
 */
final class TTLB_Admin_Menu {

	/** Parent slug. The first submenu reuses it, so the top item is "Settings". */
	const SLUG = 'ttlb';

	/**
	 * Attaches the admin hooks. Called on every request; the hooks only run in wp-admin.
	 *
	 * @return void
	 */
	public static function init(): void {
		add_action( 'admin_menu', array( __CLASS__, 'register' ) );
		add_action( 'admin_post_ttlb_save_settings', array( 'TTLB_Settings_Page', 'handle_save' ) );
	}

	/**
	 * Registers the top-level menu and the Settings submenu, then lets modules add theirs.
	 *
	 * @return void
	 */
	public static function register(): void {
		add_menu_page(
			__( 'TTL Booking', 'ttl-booking' ),
			__( 'TTL Booking', 'ttl-booking' ),
			'manage_options',
			self::SLUG,
			array( 'TTLB_Settings_Page', 'render' ),
			'dashicons-calendar-alt',
			58
		);
		add_submenu_page(
			self::SLUG,
			__( 'Settings', 'ttl-booking' ),
			__( 'Settings', 'ttl-booking' ),
			'manage_options',
			self::SLUG,
			array( 'TTLB_Settings_Page', 'render' )
		);
		do_action( 'ttlb_admin_menu', self::SLUG );
	}
}
