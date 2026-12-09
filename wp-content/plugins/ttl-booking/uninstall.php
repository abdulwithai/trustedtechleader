<?php
/**
 * Uninstall. Deliberately keeps the data: bookings, leads and the settings option are business records.
 * It removes only this plugin's scheduled cron events.
 *
 * @package TTLB
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

$ttlb_cron = _get_cron_array();
if ( is_array( $ttlb_cron ) ) {
	foreach ( $ttlb_cron as $ttlb_events ) {
		if ( ! is_array( $ttlb_events ) ) {
			continue;
		}
		foreach ( array_keys( $ttlb_events ) as $ttlb_hook ) {
			if ( is_string( $ttlb_hook ) && 0 === strpos( $ttlb_hook, 'ttlb_' ) ) {
				wp_clear_scheduled_hook( $ttlb_hook );
			}
		}
	}
}
