<?php
/**
 * Booking reminders (reminders.mjs). One WP-cron job runs every five minutes. It sends the visitor 24 h and 1 h emails,
 * and the owner 1 h email and Slack ping. Each send writes its own flag as soon as it succeeds, so a later failure cannot
 * lose an earlier success. A visitor reminder gives up after five failures in a row.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * `wp ttlb reminders run --now=<ISO>` calls run_once() with a chosen instant, for tests (time travel).
 */
final class TTLB_Reminders {

	/** Cron hook name. */
	const HOOK = 'ttlb_reminders';

	/** Seconds between runs. */
	const INTERVAL = 300;

	/** Bookings starting within this many milliseconds are considered (LOOKAHEAD_MS). */
	const LOOKAHEAD_MS = 90000000;

	/**
	 * Test seams are honoured only on a local environment or when TTLB_ALLOW_TEST_SEAMS is defined as true. Production
	 * requests never see a test-only filter applied.
	 *
	 * @return bool
	 */
	public static function test_seams_allowed(): bool {
		return TTLB_Util::is_local_env() || ( defined( 'TTLB_ALLOW_TEST_SEAMS' ) && true === constant( 'TTLB_ALLOW_TEST_SEAMS' ) );
	}

	/** Consecutive visitor-email failures before giving up (MAX_VISITOR_ATTEMPTS). */
	const MAX_VISITOR_ATTEMPTS = 5;

	/** Flag value for "given up" (GAVE_UP). */
	const GAVE_UP = 'x';

	/**
	 * MySQL lock name, scoped with the table prefix so two sites on one server do not block each other.
	 *
	 * @return string
	 */
	public static function lock_name(): string {
		global $wpdb;
		return $wpdb->prefix . 'ttlb_reminders';
	}

	/**
	 * Cron callback.
	 *
	 * @return void
	 */
	public static function cron(): void {
		self::run_once( TTLB_Booking_Service::now_ms() );
	}

	/**
	 * Whether a flag is finished ("1" sent, or "x" given up).
	 *
	 * @param string $value Flag value.
	 * @return bool
	 */
	private static function is_done( string $value ): bool {
		return '1' === $value || self::GAVE_UP === $value;
	}

	/**
	 * One pass over the bookings that start in the next 25 hours.
	 *
	 * @param int $now_ms Instant to treat as now.
	 * @return array{processed?:int,skipped?:bool,error?:bool}
	 */
	public static function run_once( int $now_ms ): array {
		global $wpdb;
		$got = $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, 0)', self::lock_name() ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( '1' !== (string) $got ) {
			return array( 'skipped' => true );
		}
		try {
			$bookings = TTLB_Booking_Store::list_upcoming( $now_ms, $now_ms + self::LOOKAHEAD_MS );
			// Test seam: lets a test change a booking between the candidate query and the per-booking re-read. Production
			// passes the list through unchanged.
			if ( self::test_seams_allowed() ) {
				$bookings = apply_filters( 'ttlb_reminders_candidates', $bookings, $now_ms );
			}
			foreach ( $bookings as $snapshot ) {
				try {
					self::process( (string) $snapshot['id'], $now_ms );
				} catch ( Throwable $e ) {
					error_log( 'TTLB reminders: processing failed for one booking (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				}
			}
			return array( 'processed' => count( $bookings ) );
		} catch ( Throwable $e ) {
			error_log( 'TTLB reminders: run failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return array( 'error' => true );
		} finally {
			$wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', self::lock_name() ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		}
	}

	/**
	 * Processes one booking. It is read again here, so a cancelled booking is skipped and a moved booking is judged by its
	 * new start. Each send writes its own flag straight away.
	 *
	 * @param string $id     Booking id.
	 * @param int    $now_ms Now.
	 * @return void
	 */
	private static function process( string $id, int $now_ms ): void {
		$booking = TTLB_Booking_Store::find_by_id( $id );
		if ( null === $booking || 'cancelled' === $booking['status'] ) {
			return;
		}
		$start_ms = (int) $booking['start_ms'];
		if ( $start_ms <= $now_ms ) {
			return;
		}
		$remaining = $start_ms - $now_ms;
		$hour      = TTLB_Slots::HOUR_MS;
		$data      = TTLB_Booking_Service::notification_data( $booking );
		$mail_on   = TTLB_Mail::configured();
		$email     = (string) $data['email'];

		if ( $remaining <= 24 * $hour && ! self::is_done( (string) $booking['flags']['ttlReminder24'] ) ) {
			if ( $remaining > $hour && $mail_on && '' !== $email ) {
				$mail = TTLB_Templates::visitor_email( 'reminder24', $data );
				self::attempt( $booking, 'ttlReminder24', 'ttlFail24', static function () use ( $email, $mail ): bool {
					return TTLB_Booking_Service::send_guarded( 'reminder:visitor24', 'reminder24', $email, $mail, array( 'reply_to' => TTLB_Booking_Service::owner_reply_to() ) );
				} );
			} else {
				self::set_flag( $booking, 'ttlReminder24', '1' );
			}
		}

		if ( $remaining > $hour ) {
			return;
		}
		if ( ! self::is_done( (string) $booking['flags']['ttlReminder1'] ) ) {
			if ( $mail_on && '' !== $email ) {
				$mail = TTLB_Templates::visitor_email( 'reminder1', $data );
				self::attempt( $booking, 'ttlReminder1', 'ttlFail1', static function () use ( $email, $mail ): bool {
					return TTLB_Booking_Service::send_guarded( 'reminder:visitor1', 'reminder1', $email, $mail, array( 'reply_to' => TTLB_Booking_Service::owner_reply_to() ) );
				} );
			} else {
				self::set_flag( $booking, 'ttlReminder1', '1' );
			}
		}
		if ( TTLB_Notify::configured() && '1' !== (string) $booking['flags']['ttlSlack1'] ) {
			$slack = TTLB_Templates::slack( 'reminder1', $data );
			self::attempt( $booking, 'ttlSlack1', null, static function () use ( $slack ): bool {
				return TTLB_Notify::slack( $slack['text'], $slack['blocks'] );
			} );
		}
		$owner = TTLB_Booking_Service::owner_recipients();
		if ( $mail_on && array() !== $owner && '1' !== (string) $booking['flags']['ttlOwnerEmail1'] ) {
			$mail = TTLB_Templates::owner_email( 'reminder1', $data );
			self::attempt( $booking, 'ttlOwnerEmail1', null, static function () use ( $owner, $mail, $email ): bool {
				return TTLB_Booking_Service::send_guarded( 'reminder:owner1', 'reminder1', $owner, $mail, array( 'reply_to' => '' !== $email ? $email : null ) );
			} );
		}
	}

	/**
	 * Writes one flag, guarded on the booking's start (a moved booking is not touched).
	 *
	 * @param array<string,mixed> $booking Booking as read for this run.
	 * @param string              $flag    Node flag name.
	 * @param string              $value   Value.
	 * @return bool
	 */
	private static function set_flag( array $booking, string $flag, string $value ): bool {
		$ok = TTLB_Booking_Store::update_flags( (string) $booking['id'], array( $flag => $value ), (int) $booking['start_ms'] );
		if ( ! $ok ) {
			error_log( 'TTLB reminders: progress not saved (booking changed or missing).' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
		return $ok;
	}

	/**
	 * Runs one send and saves the outcome at once. A visitor reminder (with a failure counter) gives up after
	 * MAX_VISITOR_ATTEMPTS failures in a row. Owner and Slack reminders are retried on the next run.
	 *
	 * @param array<string,mixed> $booking  Booking as read for this run.
	 * @param string              $flag     Flag to set on success.
	 * @param string|null         $fail_key Failure counter flag for visitor reminders, otherwise null.
	 * @param callable            $send     Returns true on success.
	 * @return void
	 */
	private static function attempt( array $booking, string $flag, ?string $fail_key, callable $send ): void {
		try {
			$ok = (bool) $send();
		} catch ( Throwable $e ) {
			$ok = false;
		}
		$start = (int) $booking['start_ms'];
		$id    = (string) $booking['id'];
		if ( $ok ) {
			TTLB_Booking_Store::update_flags( $id, array( $flag => '1' ), $start );
			return;
		}
		if ( null === $fail_key ) {
			error_log( 'TTLB reminders: ' . $flag . ' failed; will retry on the next run.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return;
		}
		$failures = (int) ( $booking['flags'][ $fail_key ] ?? 0 ) + 1;
		if ( $failures >= self::MAX_VISITOR_ATTEMPTS ) {
			TTLB_Booking_Store::update_flags( $id, array( $flag => self::GAVE_UP, $fail_key => (string) $failures ), $start );
			error_log( 'TTLB reminders: ' . $flag . ' failed ' . $failures . ' times in a row; giving up on this reminder.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return;
		}
		TTLB_Booking_Store::update_flags( $id, array( $fail_key => (string) $failures ), $start );
		error_log( 'TTLB reminders: ' . $flag . ' failed (attempt ' . $failures . ' of ' . self::MAX_VISITOR_ATTEMPTS . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
	}
}
