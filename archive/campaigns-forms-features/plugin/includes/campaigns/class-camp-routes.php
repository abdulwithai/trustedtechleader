<?php
/**
 * Public campaign route and the booking hooks. Route and answers are those of routes.mjs (createPublicRoutes).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class TTLB_Camp_Routes {

	/**
	 * Registers POST /campaigns/unsubscribe (limiter contact, 3 per 10 minutes). Called from ttlb_register_routes.
	 *
	 * @return void
	 */
	public static function register(): void {
		TTLB_Router::add( 'POST', '/campaigns/unsubscribe', array( __CLASS__, 'unsubscribe' ), array( 'limiter' => 'contact' ) );
	}

	/**
	 * Unsubscribe. The same answer for every valid token, whether or not the address was already suppressed. The response
	 * never includes the address.
	 *
	 * @param TTLB_Request $request Request (body t).
	 * @return array<string,mixed>|TTLB_Response
	 */
	public static function unsubscribe( TTLB_Request $request ) {
		$body = $request->json();
		try {
			$ok = TTLB_Camp_Engine::unsubscribe( $body['t'] ?? null );
		} catch ( Throwable $e ) {
			// The suppression was not recorded. Answer with an error, never with the success message.
			error_log( 'TTLB campaigns: unsubscribe failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return TTLB_Http::error(
				500,
				'unsubscribe_failed',
				array(
					'message' => 'We could not record your request. Please try again in a few minutes.',
				)
			);
		}
		if ( ! $ok ) {
			return TTLB_Http::error(
				400,
				'invalid_token',
				array(
					'message' => 'This unsubscribe link is not valid. Reply to any campaign email and we will remove you.',
				)
			);
		}
		return array(
			'ok'      => true,
			'message' => 'You have been unsubscribed from campaign emails.',
		);
	}
}

/**
 * Listeners for booking actions. The booking module fires them; campaigns never calls it.
 * Expected booking fields (array or object): id, email, name, end (UTC "Y-m-d H:i:s" or ISO 8601).
 */
final class TTLB_Camp_Hooks {

	/**
	 * Reads one field from an array or object booking.
	 *
	 * @param mixed  $booking Booking.
	 * @param string $key     Field.
	 * @return mixed
	 */
	private static function field( $booking, string $key ) {
		if ( is_array( $booking ) ) {
			return $booking[ $key ] ?? null;
		}
		if ( is_object( $booking ) ) {
			return $booking->{$key} ?? null;
		}
		return null;
	}

	/**
	 * Booking end as Unix time, or 0 when missing or unreadable.
	 *
	 * @param mixed $booking Booking.
	 * @return int
	 */
	private static function end_ts( $booking ): int {
		// The booking module sends endMs (Unix milliseconds). end and end_at are accepted too.
		$ms = self::field( $booking, 'endMs' );
		if ( is_numeric( $ms ) ) {
			return (int) floor( (float) $ms / 1000 );
		}
		$end = self::field( $booking, 'end' );
		if ( null === $end ) {
			$end = self::field( $booking, 'end_at' );
		}
		if ( is_int( $end ) ) {
			return $end;
		}
		if ( ! is_string( $end ) || '' === $end ) {
			return 0;
		}
		if ( 1 === preg_match( '/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $end ) ) {
			return TTLB_Camp_Store::ts( $end );
		}
		$ts = strtotime( $end );
		return false === $ts ? 0 : $ts;
	}

	/**
	 * ttlb_booking_booked and ttlb_booking_rescheduled: schedules (or moves) the review request.
	 *
	 * @param mixed $booking Booking.
	 * @return void
	 */
	public static function scheduled( $booking ): void {
		try {
			TTLB_Camp_Engine::schedule_review(
				(string) self::field( $booking, 'id' ),
				(string) self::field( $booking, 'email' ),
				(string) self::field( $booking, 'name' ),
				self::end_ts( $booking )
			);
		} catch ( Throwable $e ) {
			error_log( 'TTLB campaigns: review request not scheduled (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * ttlb_booking_cancelled: cancels the review request for the booking.
	 *
	 * @param mixed $booking Booking.
	 * @return void
	 */
	public static function cancelled( $booking ): void {
		try {
			TTLB_Camp_Engine::cancel_review( (string) self::field( $booking, 'id' ) );
		} catch ( Throwable $e ) {
			error_log( 'TTLB campaigns: review request not cancelled (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}
}
