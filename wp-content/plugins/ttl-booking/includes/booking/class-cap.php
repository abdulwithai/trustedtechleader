<?php
/**
 * Global cap on new bookings: a rolling hour and a rolling day (booking-cap.mjs), backed by the bookings table. A refused
 * request creates nothing, so there is nothing to release. The check runs inside the booking lock, so concurrent requests
 * cannot overshoot.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * "First trip" (one Slack alert per trip) is kept in the option ttlb_cap_tripped, which is cleared by the next allowed
 * request, as `tripped` is in booking-cap.mjs.
 */
final class TTLB_Booking_Cap {

	/** Option that records an open trip. */
	const TRIP_OPTION = 'ttlb_cap_tripped';

	/** Seconds in an hour and a day. */
	const HOUR = 3600;
	const DAY  = 86400;

	/**
	 * Checks whether one more booking fits. Call inside the booking lock. Nothing is recorded here: the booking row is the
	 * record.
	 *
	 * @param int $now_sec Unix time in seconds.
	 * @return array{allowed:bool,retry_after:int,first_trip:bool,window:string,max:int}
	 */
	public static function check( int $now_sec ): array {
		$max_hour = max( 1, (int) TTLB_Settings::get('booking_max_per_hour') );
		$max_day  = max( 1, (int) TTLB_Settings::get('booking_max_per_day') );
		$times    = TTLB_Booking_Store::created_since( $now_sec - self::DAY );
		$hourly   = array_values( array_filter( $times, static function ( int $t ) use ( $now_sec ): bool {
			return $now_sec - $t < self::HOUR;
		} ) );

		$blocked = array();
		if ( count( $hourly ) >= $max_hour ) {
			$blocked[] = array(
				'wait'   => self::wait( $hourly, self::HOUR, $max_hour, $now_sec ),
				'window' => 'hour',
				'max'    => $max_hour,
			);
		}
		if ( count( $times ) >= $max_day ) {
			$blocked[] = array(
				'wait'   => self::wait( $times, self::DAY, $max_day, $now_sec ),
				'window' => 'day',
				'max'    => $max_day,
			);
		}

		if ( array() !== $blocked ) {
			$worst = $blocked[0];
			foreach ( $blocked as $entry ) {
				if ( $entry['wait'] > $worst['wait'] ) {
					$worst = $entry;
				}
			}
			$first = '1' !== (string) get_option( self::TRIP_OPTION, '0' );
			if ( $first ) {
				update_option( self::TRIP_OPTION, '1', false );
			}
			return array(
				'allowed'     => false,
				'retry_after' => max( 1, (int) $worst['wait'] ),
				'first_trip'  => $first,
				'window'      => $worst['window'],
				'max'         => (int) $worst['max'],
			);
		}

		if ( '1' === (string) get_option( self::TRIP_OPTION, '0' ) ) {
			update_option( self::TRIP_OPTION, '0', false );
		}
		return array(
			'allowed'     => true,
			'retry_after' => 0,
			'first_trip'  => false,
			'window'      => '',
			'max'         => 0,
		);
	}

	/**
	 * Seconds until one entry leaves a window that holds $max entries: the entry at index (count - max) in ascending order.
	 *
	 * @param int[] $times   Creation times inside the window, ascending.
	 * @param int   $window  Window length in seconds.
	 * @param int   $max     Limit.
	 * @param int   $now_sec Now.
	 * @return int
	 */
	private static function wait( array $times, int $window, int $max, int $now_sec ): int {
		$index = count( $times ) - $max;
		return (int) $times[ $index ] + $window - $now_sec;
	}
}
