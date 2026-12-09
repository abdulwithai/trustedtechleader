<?php
/**
 * WP-CLI: `wp ttlb reminders run [--now=<ISO 8601>]`. Loaded only under WP-CLI by includes/booking/module.php.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Runs one reminder pass. Output has counts only, never an address or a name.
 */
final class TTLB_Reminders_CLI {

	/**
	 * Runs one reminder pass.
	 *
	 * ## OPTIONS
	 *
	 * [--now=<time>]
	 * : Treat this ISO 8601 date-time (with a timezone) as now. For tests. Default: the current time.
	 *
	 * ## EXAMPLES
	 *
	 *     wp ttlb reminders run
	 *     wp ttlb reminders run --now=2026-12-10T09:00:00Z
	 *
	 * @param array<int,string>   $args  Unused.
	 * @param array<string,mixed> $assoc Options.
	 * @return void
	 */
	public function run( $args, $assoc ): void {
		unset( $args );
		$now = TTLB_Booking_Service::now_ms();
		if ( isset( $assoc['now'] ) && ! TTLB_Util::is_local_env() && ! isset( $assoc['force'] ) ) {
			// Time travel moves the reminder window. On a live site it must be an explicit decision.
			WP_CLI::error( '--now is refused outside a local environment. Add --force to run it anyway.' );
		}
		if ( isset( $assoc['now'] ) ) {
			try {
				$now = TTLB_Validate::parse_instant( (string) $assoc['now'], 'now' );
			} catch ( TTLB_Api_Error $e ) {
				WP_CLI::error( 'The --now value is not a valid date-time with a timezone.' );
			}
		}
		$result = TTLB_Reminders::run_once( $now );
		if ( ! empty( $result['skipped'] ) ) {
			WP_CLI::log( 'Another reminder run is in progress. Nothing done.' );
			return;
		}
		if ( ! empty( $result['error'] ) ) {
			WP_CLI::error( 'The reminder run failed. See the PHP error log.' );
		}
		WP_CLI::success( 'Reminder run done. Bookings checked: ' . (int) $result['processed'] . '.' );
	}
}

WP_CLI::add_command( 'ttlb reminders', 'TTLB_Reminders_CLI' );
