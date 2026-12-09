<?php
/**
 * Plugin Name: TTL staging guard
 * Description: Must-use plugin installed ONLY on the staging site by deploy.sh. Stops every outgoing email unless the
 *              environment type is production. Staging must never email a customer, a visitor or the owner.
 *
 * Note: the ttl-booking plugin treats a send as successful when wp_mail returns true, so tests still pass.
 */

defined( 'ABSPATH' ) || exit;

add_filter(
	'pre_wp_mail',
	static function ( $null ) {
		if ( function_exists( 'wp_get_environment_type' ) && 'production' === wp_get_environment_type() ) {
			return $null;
		}
		error_log( 'ttl-staging-guard: outgoing mail suppressed (environment is not production).' );
		return true;
	},
	0
);
