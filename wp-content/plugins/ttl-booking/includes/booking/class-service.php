<?php
/**
 * Booking use cases (bookings.mjs, with the booking-cap check from server.mjs). Same order of checks, same error codes and
 * messages. Every write runs inside one MySQL named lock (GET_LOCK 'ttlb_book'), so two requests for one slot cannot both
 * succeed.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Static service. Hooks fire after the change is saved and after the notifications were attempted. A failing hook never
 * changes the result.
 */
final class TTLB_Booking_Service {

	/** Maximum upcoming confirmed bookings per visitor email (MAX_UPCOMING_PER_EMAIL). */
	const MAX_UPCOMING_PER_EMAIL = 2;

	/** MySQL lock name shared by every booking write. */
	const LOCK_NAME = 'ttlb_book';

	/** Seconds to wait for the lock before giving up. */
	const LOCK_WAIT = 5;

	/** @var callable|null Clock for tests, returns epoch milliseconds. */
	private static $clock = null;

	/**
	 * Replaces the clock (tests only). Pass null to restore the system clock.
	 *
	 * @param callable|null $clock Returns int milliseconds.
	 * @return void
	 */
	public static function set_clock( ?callable $clock ): void {
		self::$clock = $clock;
	}

	/**
	 * Current time in epoch milliseconds.
	 *
	 * @return int
	 */
	public static function now_ms(): int {
		return null === self::$clock ? (int) floor( microtime( true ) * 1000 ) : (int) call_user_func( self::$clock );
	}

	/**
	 * ISO 8601 UTC with milliseconds, as JavaScript toISOString().
	 *
	 * @param int $ms Epoch milliseconds.
	 * @return string
	 */
	public static function iso( int $ms ): string {
		return gmdate( 'Y-m-d\TH:i:s', intdiv( $ms, 1000 ) ) . sprintf( '.%03dZ', $ms % 1000 );
	}

	/**
	 * OWNER_TIMEZONE.
	 *
	 * @return string
	 */
	public static function owner_timezone(): string {
		$zone = (string) TTLB_Settings::get('owner_timezone');
		// Canonical form, the same rule as the visitor path (an abbreviation such as PST becomes America/Los_Angeles; an unusable value falls back).
		return TTLB_Validate::canonical_timezone( $zone ) ?? 'America/New_York';
	}

	/**
	 * OWNER_LOCAL_TIMEZONE, or null.
	 *
	 * @return string|null
	 */
	public static function owner_local_timezone(): ?string {
		$zone = (string) TTLB_Settings::get('owner_local_timezone');
		return TTLB_Validate::canonical_timezone( $zone );
	}

	/**
	 * OWNER_NAME.
	 *
	 * @return string
	 */
	public static function owner_name(): string {
		return (string) TTLB_Settings::get('owner_name');
	}

	/**
	 * Owner notification recipients: notify_emails, or owner_email when the list is empty.
	 *
	 * @return string[]
	 */
	public static function owner_recipients(): array {
		$list = array_values( array_filter( array_map( 'strval', (array) TTLB_Settings::get('notify_emails') ), array( 'TTLB_Validate', 'is_valid_email' ) ) );
		if ( array() !== $list ) {
			return $list;
		}
		$owner = (string) TTLB_Settings::get('owner_email');
		return TTLB_Validate::is_valid_email( $owner ) ? array( $owner ) : array();
	}

	/**
	 * Public site URL without a trailing slash.
	 *
	 * @return string
	 */
	public static function public_site_url(): string {
		return rtrim( (string) TTLB_Settings::get('public_site_url'), '/' );
	}

	/**
	 * Host name of the public site, used in the ICS UID.
	 *
	 * @return string
	 */
	public static function host(): string {
		$host = wp_parse_url( self::public_site_url(), PHP_URL_HOST );
		return is_string( $host ) && '' !== $host ? strtolower( $host ) : 'localhost';
	}

	/**
	 * Availability settings in the shape used by TTLB_Slots.
	 *
	 * @return array<string,mixed>
	 */
	public static function availability(): array {
		return array(
			'meetingMinutes'  => (int) TTLB_Settings::get('meeting_minutes'),
			'bufferMinutes'   => (int) TTLB_Settings::get('buffer_minutes'),
			'stepMinutes'     => (int) TTLB_Settings::get('slot_step_minutes'),
			'minNoticeHours'  => (int) TTLB_Settings::get('min_notice_hours'),
			'maxDaysAhead'    => (int) TTLB_Settings::get('max_days_ahead'),
			'workingHours'    => TTLB_Slots::windows_from_settings( (array) TTLB_Settings::get('working_hours') ),
		);
	}

	/**
	 * Manage URL for a token: ${public_site_url}/book/manage/#token=<token>.
	 *
	 * @param string $token Manage token.
	 * @return string
	 */
	public static function manage_url( string $token ): string {
		return self::public_site_url() . '/book/manage/#token=' . $token;
	}

	/**
	 * Runs $fn while holding the booking lock. A lock that cannot be taken within LOCK_WAIT seconds is a 503 (no booking
	 * is made, so the visitor can retry).
	 *
	 * @param callable $fn Work to do.
	 * @return mixed
	 * @throws TTLB_Api_Error 503 booking_busy.
	 */
	public static function with_lock( callable $fn ) {
		global $wpdb;
		$got = $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, %d)', $wpdb->prefix . self::LOCK_NAME, self::LOCK_WAIT ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( '1' !== (string) $got ) {
			throw new TTLB_Api_Error( 503, 'booking_busy', 'Bookings are busy right now. Please try again in a moment.' );
		}
		try {
			return $fn();
		} finally {
			$wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', $wpdb->prefix . self::LOCK_NAME ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		}
	}

	/**
	 * Booking that a manage token resolves to. Cancelled bookings are returned too.
	 *
	 * @param string $token Token from the visitor.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 404 not_found.
	 */
	public static function find_by_token( string $token ): array {
		if ( ! TTLB_Validate::is_token( $token ) ) {
			throw self::not_found();
		}
		$booking = TTLB_Booking_Store::find_by_token_hash( TTLB_Util::hash_token( $token ) );
		if ( null === $booking ) {
			throw self::not_found();
		}
		return $booking;
	}

	/**
	 * Not found error (same text as the Node service).
	 *
	 * @return TTLB_Api_Error
	 */
	private static function not_found(): TTLB_Api_Error {
		return new TTLB_Api_Error( 404, 'not_found', 'We could not find that booking. The link may be incorrect.' );
	}

	/**
	 * Slot taken error.
	 *
	 * @return TTLB_Api_Error
	 */
	private static function slot_taken(): TTLB_Api_Error {
		return new TTLB_Api_Error( 409, 'slot_taken', 'Sorry, that time is no longer available. Please choose another slot.' );
	}

	/**
	 * Visitor-facing booking view (publicBooking).
	 *
	 * @param array<string,mixed> $b Booking.
	 * @return array<string,mixed>
	 */
	public static function public_booking( array $b ): array {
		return array(
			'start'    => self::iso( (int) $b['start_ms'] ),
			'end'      => self::iso( (int) $b['end_ms'] ),
			'name'     => '' !== $b['name'] ? $b['name'] : null,
			'email'    => '' !== $b['email'] ? $b['email'] : null,
			'meetLink' => $b['meet_link'],
			'status'   => 'cancelled' === $b['status'] ? 'cancelled' : 'confirmed',
		);
	}

	/**
	 * Free slot starts (ISO strings) in [from, to). A valid X-Booking-Token ignores that booking in the busy time, so the
	 * reschedule picker can offer its own slot.
	 *
	 * @param int         $from_ms Range start.
	 * @param int         $to_ms   Range end.
	 * @param string|null $token   Optional token from X-Booking-Token.
	 * @return string[]
	 */
	public static function free_slots( int $from_ms, int $to_ms, ?string $token = null ): array {
		$now = self::now_ms();
		$av  = self::availability();
		if ( null === TTLB_Slots::bookable_window( $now, $from_ms, $to_ms, (int) $av['minNoticeHours'], (int) $av['maxDaysAhead'] ) ) {
			return array();
		}
		$exclude = self::picker_exclusion( $token, $now );
		$busy    = TTLB_Booking_Store::list_busy( $from_ms - TTLB_Slots::DAY_MS, $to_ms + TTLB_Slots::DAY_MS, $exclude );
		$slots   = TTLB_Slots::compute_free_slots( $av, self::owner_timezone(), $now, $from_ms, $to_ms, $busy );
		return array_map( array( __CLASS__, 'iso' ), $slots );
	}

	/**
	 * Booking id to ignore in the slot picker, when the token resolves to an upcoming confirmed booking.
	 *
	 * @param string|null $token Token.
	 * @param int         $now   Now.
	 * @return string|null
	 */
	private static function picker_exclusion( ?string $token, int $now ): ?string {
		if ( null === $token || '' === $token || ! TTLB_Validate::is_token( $token ) ) {
			return null;
		}
		$booking = TTLB_Booking_Store::find_by_token_hash( TTLB_Util::hash_token( $token ) );
		if ( null === $booking || 'cancelled' === $booking['status'] || $booking['start_ms'] <= $now ) {
			return null;
		}
		return $booking['id'];
	}

	/**
	 * Fresh check that one start is still bookable. Runs inside the lock. Any failure is slot_taken.
	 *
	 * @param int         $start_ms   Start.
	 * @param string|null $exclude_id Booking to ignore (reschedule).
	 * @return void
	 * @throws TTLB_Api_Error 409 slot_taken.
	 */
	private static function assert_bookable( int $start_ms, ?string $exclude_id = null ): void {
		$now = self::now_ms();
		$av  = self::availability();
		if ( null === TTLB_Slots::bookable_window( $now, $start_ms, $start_ms + 1, (int) $av['minNoticeHours'], (int) $av['maxDaysAhead'] ) ) {
			throw self::slot_taken();
		}
		$busy = TTLB_Booking_Store::list_busy(
			$start_ms - TTLB_Slots::DAY_MS,
			$start_ms + TTLB_Slots::DAY_MS + (int) $av['meetingMinutes'] * TTLB_Slots::MIN_MS,
			$exclude_id
		);
		if ( ! TTLB_Slots::is_bookable_start( $av, self::owner_timezone(), $now, $start_ms, $busy ) ) {
			throw self::slot_taken();
		}
	}

	/**
	 * Per-email limit, checked inside the lock.
	 *
	 * @param string $email_lower Lowercase email.
	 * @return void
	 * @throws TTLB_Api_Error 409 booking_limit.
	 */
	private static function assert_under_email_limit( string $email_lower ): void {
		if ( TTLB_Booking_Store::count_upcoming_by_email( $email_lower, self::now_ms() ) >= self::MAX_UPCOMING_PER_EMAIL ) {
			throw new TTLB_Api_Error(
				409,
				'booking_limit',
				'You already have ' . self::MAX_UPCOMING_PER_EMAIL . ' upcoming calls booked. Reply to our email if you need more.'
			);
		}
	}

	/**
	 * Creates a booking. Order: global cap, slot check, per-email limit, insert. All inside the lock.
	 *
	 * @param array<string,mixed> $input Output of TTLB_Validate::book_input().
	 * @return array{ok:true,booking:array<string,mixed>}
	 * @throws TTLB_Api_Error 429 booking_capacity, 409 slot_taken or booking_limit, 500 internal_error.
	 */
	public static function book( array $input ): array {
		$start_ms    = (int) $input['startMs'];
		// Canonical zone before anything is stored, even when the caller skipped TTLB_Validate::book_input.
		$timezone = TTLB_Validate::canonical_timezone( (string) $input['timezone'] );
		if ( null === $timezone ) {
			throw TTLB_Validate::invalid( 'timezone must be a valid IANA timezone, e.g. Europe/Berlin' );
		}
		$av          = self::availability();
		$end_ms      = $start_ms + (int) $av['meetingMinutes'] * TTLB_Slots::MIN_MS;
		$email       = (string) $input['email'];
		$email_lower = mb_strtolower( $email, 'UTF-8' );
		$token       = TTLB_Util::token();
		$id          = TTLB_Util::id();
		$source      = $input['source'] ?? null;

		$outcome = self::with_lock(
			static function () use ( $start_ms, $end_ms, $email, $email_lower, $token, $id, $input, $source, $timezone ): array {
				$cap = TTLB_Booking_Cap::check( intdiv( self::now_ms(), 1000 ) );
				if ( ! $cap['allowed'] ) {
					return array( 'capped' => $cap );
				}
				self::assert_bookable( $start_ms );
				self::assert_under_email_limit( $email_lower );
				$now_sql = TTLB_Booking_Store::ms_to_sql( self::now_ms() );
				$row     = array(
					'id'          => $id,
					'token_hash'  => TTLB_Util::hash_token( $token ),
					'start_ms'    => $start_ms,
					'end_ms'      => $end_ms,
					'name'        => (string) $input['name'],
					'email'       => $email,
					'email_lower' => $email_lower,
					'company'     => (string) $input['company'],
					'website'     => (string) $input['website'],
					'need'        => (string) $input['need'],
					'timezone'    => $timezone,
					'meet_link'   => self::meeting_link(),
					'source'      => $source,
					'flags'       => self::initial_flags( $start_ms, self::now_ms() ),
					'created_at'  => $now_sql,
				);
				if ( ! TTLB_Booking_Store::insert( $row ) ) {
					throw new TTLB_Api_Error( 500, 'internal_error' );
				}
				return array( 'created' => true );
			}
		);

		if ( isset( $outcome['capped'] ) ) {
			$cap = $outcome['capped'];
			if ( $cap['first_trip'] ) {
				self::alert_cap( $cap );
			}
			$contact = (string) TTLB_Settings::get('owner_email');
			throw new TTLB_Api_Error(
				429,
				'booking_capacity',
				'We are receiving a lot of bookings right now. Please try again later or email ' . ( '' !== $contact ? $contact : 'us' ) . '.',
				array( 'Retry-After' => (string) $cap['retry_after'] )
			);
		}

		$booking = TTLB_Booking_Store::find_by_id( $id );
		if ( null === $booking ) {
			throw new TTLB_Api_Error( 500, 'internal_error' );
		}
		$manage = self::manage_url( $token );
		$data   = self::notification_data( $booking );
		self::notify( 'booked', $data, $manage );
		self::fire( 'booked', $booking['id'], $data );

		return array(
			'ok'      => true,
			'booking' => array(
				'start'     => self::iso( $start_ms ),
				'end'       => self::iso( $end_ms ),
				'meetLink'  => $booking['meet_link'],
				'manageUrl' => $manage,
			),
		);
	}

	/**
	 * Meeting link from settings (null when empty).
	 *
	 * @return string|null
	 */
	public static function meeting_link(): ?string {
		$link = trim( (string) TTLB_Settings::get('meeting_link') );
		return '' === $link ? null : $link;
	}

	/**
	 * Reminder flags written when a booking is created or moved (initialReminderFlags).
	 *
	 * @param int $start_ms Start.
	 * @param int $now_ms   Now.
	 * @return array<string,string>
	 */
	public static function initial_flags( int $start_ms, int $now_ms ): array {
		$until = $start_ms - $now_ms;
		return array(
			'ttlReminder24'  => $until <= 24 * TTLB_Slots::HOUR_MS ? '1' : '0',
			'ttlReminder1'   => $until <= TTLB_Slots::HOUR_MS ? '1' : '0',
			'ttlSlack1'      => $until <= TTLB_Slots::HOUR_MS ? '1' : '0',
			'ttlOwnerEmail1' => $until <= TTLB_Slots::HOUR_MS ? '1' : '0',
		);
	}

	/**
	 * Manage view for a token.
	 *
	 * @param string $token Token.
	 * @return array{booking:array<string,mixed>}
	 * @throws TTLB_Api_Error 404.
	 */
	public static function manage( string $token ): array {
		return array( 'booking' => self::public_booking( self::find_by_token( $token ) ) );
	}

	/**
	 * Cancels by manage token.
	 *
	 * @param string $token  Token.
	 * @param string $reason Optional reason.
	 * @return array{ok:true}
	 * @throws TTLB_Api_Error 404, 409 already_cancelled, 410 too_late.
	 */
	public static function cancel( string $token, string $reason = '' ): array {
		self::cancel_snapshot( self::find_by_token( $token ), $reason );
		return array( 'ok' => true );
	}

	/**
	 * Cancels a booking chosen by id (admin). Same effects as the token route, without a visitor manage link.
	 *
	 * @param string $id     Booking id.
	 * @param string $reason Optional reason.
	 * @return void
	 * @throws TTLB_Api_Error 404, 409, 410.
	 */
	public static function admin_cancel( string $id, string $reason = '' ): void {
		$snapshot = TTLB_Booking_Store::find_by_id( $id );
		if ( null === $snapshot ) {
			throw self::not_found();
		}
		self::cancel_snapshot( $snapshot, $reason );
	}

	/**
	 * Shared cancel path. Status is checked again under the lock, so concurrent cancels give one success.
	 *
	 * @param array<string,mixed> $snapshot Booking read before the lock.
	 * @param string              $reason   Reason.
	 * @return void
	 */
	private static function cancel_snapshot( array $snapshot, string $reason ): void {
		$reason = TTLB_Text::clip_points( TTLB_Text::clean_text( $reason ), 500 );
		$result = self::with_lock(
			static function () use ( $snapshot, $reason ): array {
				$booking = TTLB_Booking_Store::find_by_id( (string) $snapshot['id'] );
				if ( null === $booking ) {
					throw self::not_found();
				}
				if ( 'cancelled' === $booking['status'] ) {
					throw new TTLB_Api_Error( 409, 'already_cancelled', 'This call is already cancelled.' );
				}
				if ( $booking['start_ms'] <= self::now_ms() ) {
					throw new TTLB_Api_Error( 410, 'too_late', 'This call has already started or passed, so it can no longer be cancelled here.' );
				}
				$sequence = $booking['sequence'] + 1;
				TTLB_Booking_Store::update(
					$booking['id'],
					array(
						'status'        => 'cancelled',
						'cancel_reason' => $reason,
						'sequence'      => $sequence,
					)
				);
				return array(
					'booking'  => $booking,
					'sequence' => $sequence,
				);
			}
		);

		$data             = self::notification_data( $result['booking'], array( 'reason' => $reason ) );
		$data['sequence'] = $result['sequence'];
		self::notify( 'cancelled', $data, null );
		self::fire( 'cancelled', (string) $snapshot['id'], $data );
	}

	/**
	 * Moves a booking by manage token.
	 *
	 * @param string $token   Token.
	 * @param int    $start_ms New start.
	 * @return array{ok:true,booking:array<string,mixed>}
	 * @throws TTLB_Api_Error 404, 409, 410.
	 */
	public static function reschedule( string $token, int $start_ms ): array {
		$snapshot = self::find_by_token( $token );
		$result   = self::reschedule_snapshot( $snapshot, $start_ms, $token );
		return array(
			'ok'      => true,
			'booking' => $result['booking'],
		);
	}

	/**
	 * Moves a booking chosen by id (admin). The visitor email has no manage link, because the admin path has no token.
	 *
	 * @param string $id       Booking id.
	 * @param int    $start_ms New start.
	 * @return void
	 * @throws TTLB_Api_Error 404, 409, 410.
	 */
	public static function admin_reschedule( string $id, int $start_ms ): void {
		$snapshot = TTLB_Booking_Store::find_by_id( $id );
		if ( null === $snapshot ) {
			throw self::not_found();
		}
		self::reschedule_snapshot( $snapshot, $start_ms, null );
	}

	/**
	 * Shared reschedule path: status, start and availability are checked under the lock, then SEQUENCE goes up by one and
	 * the reminder flags are reset for the new start (the failure counters are kept, as in Node).
	 *
	 * @param array<string,mixed> $snapshot Booking read before the lock.
	 * @param int                 $start_ms New start.
	 * @param string|null         $token    Manage token, when the visitor came through the manage page.
	 * @return array{booking:array<string,mixed>,before:array<string,mixed>}
	 */
	private static function reschedule_snapshot( array $snapshot, int $start_ms, ?string $token ): array {
		$av     = self::availability();
		$end_ms = $start_ms + (int) $av['meetingMinutes'] * TTLB_Slots::MIN_MS;
		$result = self::with_lock(
			static function () use ( $snapshot, $start_ms, $end_ms ): array {
				$before = TTLB_Booking_Store::find_by_id( (string) $snapshot['id'] );
				if ( null === $before ) {
					throw self::not_found();
				}
				if ( 'cancelled' === $before['status'] ) {
					throw new TTLB_Api_Error( 409, 'already_cancelled', 'This call is cancelled and cannot be rescheduled.' );
				}
				if ( $before['start_ms'] <= self::now_ms() ) {
					throw new TTLB_Api_Error( 410, 'too_late', 'This call has already started or passed, so it can no longer be rescheduled here.' );
				}
				self::assert_bookable( $start_ms, $before['id'] );
				$sequence = $before['sequence'] + 1;
				$flags    = self::initial_flags( $start_ms, self::now_ms() );
				TTLB_Booking_Store::update(
					$before['id'],
					array(
						'start_ms' => $start_ms,
						'end_ms'   => $end_ms,
						'sequence' => $sequence,
						'flags'    => array(
							'ttlReminder24'  => $flags['ttlReminder24'],
							'ttlReminder1'   => $flags['ttlReminder1'],
							'ttlSlack1'      => $flags['ttlSlack1'],
							'ttlOwnerEmail1' => $flags['ttlOwnerEmail1'],
						),
					)
				);
				$updated = TTLB_Booking_Store::find_by_id( $before['id'] );
				return array(
					'before'   => $before,
					'updated'  => $updated,
					'sequence' => $sequence,
				);
			}
		);

		$manage = null === $token ? null : self::manage_url( $token );
		$data   = self::notification_data(
			$result['updated'],
			array( 'previousStartMs' => (int) $result['before']['start_ms'] )
		);
		$data['sequence'] = $result['sequence'];
		self::notify( 'rescheduled', $data, $manage );
		self::fire( 'rescheduled', (string) $result['before']['id'], $data );

		$meet = $result['updated']['meet_link'] ?? $result['before']['meet_link'] ?? null;
		return array(
			'before'  => $result['before'],
			'booking' => array(
				'start'     => self::iso( $start_ms ),
				'end'       => self::iso( $end_ms ),
				'meetLink'  => $meet,
				'manageUrl' => $manage,
			),
		);
	}

	/**
	 * Notification data for one booking (notificationData in bookings.mjs). Holds owner-only attribution in `source`, which
	 * visitor text and ICS never read.
	 *
	 * @param array<string,mixed> $b   Booking.
	 * @param array<string,mixed> $ctx Optional previousStartMs and reason.
	 * @return array<string,mixed>
	 */
	public static function notification_data( array $b, array $ctx = array() ): array {
		return array(
			'id'                 => (string) $b['id'],
			'sequence'           => (int) $b['sequence'],
			'startMs'            => (int) $b['start_ms'],
			'endMs'              => (int) $b['end_ms'],
			'name'               => (string) $b['name'],
			'email'              => (string) $b['email'],
			'company'            => (string) $b['company'],
			'website'            => (string) $b['website'],
			'need'               => (string) $b['need'],
			'timezone'           => TTLB_Timezones::visitor_zone( $b['timezone'] ),
			'ownerTimezone'      => self::owner_timezone(),
			'ownerLocalTimezone' => self::owner_local_timezone(),
			'ownerName'          => self::owner_name(),
			'meetLink'           => $b['meet_link'],
			'previousStartMs'    => $ctx['previousStartMs'] ?? null,
			'reason'             => (string) ( $ctx['reason'] ?? '' ),
			'source'             => $b['source'] ?? null,
		);
	}

	/**
	 * Sends the visitor and owner emails and the Slack message. Best effort: never throws, never changes the booking.
	 *
	 * @param string      $kind       booked, rescheduled or cancelled.
	 * @param array       $data       Notification data (with sequence).
	 * @param string|null $manage_url Manage URL for the visitor, or null.
	 * @return void
	 */
	public static function notify( string $kind, array $data, ?string $manage_url ): void {
		// Best effort as a whole: nothing in here may throw into the booking result. Each channel has its own guard, so a
		// failing template costs only that channel.
		try {
			self::notify_email( $kind, $data, $manage_url );
		} catch ( Throwable $e ) {
			error_log( 'TTLB booking: email notification skipped (' . $kind . ', ' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
		try {
			self::notify_slack( $kind, $data );
		} catch ( Throwable $e ) {
			error_log( 'TTLB booking: notification failed (slack, ' . $kind . ', ' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * Visitor and owner emails. Each message is built and sent inside its own guard.
	 *
	 * @param string      $kind       booked, rescheduled or cancelled.
	 * @param array       $data       Notification data.
	 * @param string|null $manage_url Manage URL for the visitor, or null.
	 * @return void
	 */
	private static function notify_email( string $kind, array $data, ?string $manage_url ): void {
		if ( ! TTLB_Mail::configured() ) {
			error_log( 'TTLB booking: email not configured; skipping booking emails (' . $kind . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return;
		}
		$visitor_kinds = array(
			'booked'      => 'confirmed',
			'rescheduled' => 'rescheduled',
			'cancelled'   => 'cancelled',
		);
		$visitor_kind  = $visitor_kinds[ $kind ] ?? 'confirmed';
		$visitor_email = (string) ( $data['email'] ?? '' );
		if ( '' !== $visitor_email ) {
			try {
				$mail = TTLB_Templates::visitor_email( $visitor_kind, $data, $manage_url );
				self::send_guarded( 'email:visitor', $kind, $visitor_email, $mail, array( 'reply_to' => self::owner_reply_to(), 'ics' => self::invite( $kind, $data, true, $manage_url ) ) );
			} catch ( Throwable $e ) {
				error_log( 'TTLB booking: visitor email skipped (' . $kind . ', ' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
		$recipients = self::owner_recipients();
		if ( array() !== $recipients ) {
			try {
				$mail = TTLB_Templates::owner_email( $kind, $data );
				self::send_guarded( 'email:owner', $kind, $recipients, $mail, array( 'reply_to' => '' !== $visitor_email ? $visitor_email : null, 'ics' => self::invite( $kind, $data, false, null ) ) );
			} catch ( Throwable $e ) {
				error_log( 'TTLB booking: owner email skipped (' . $kind . ', ' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
	}

	/**
	 * Slack message for one change. Failures are logged, never thrown.
	 *
	 * @param string $kind booked, rescheduled or cancelled.
	 * @param array  $data Notification data.
	 * @return void
	 */
	private static function notify_slack( string $kind, array $data ): void {
		if ( ! TTLB_Notify::configured() ) {
			return;
		}
		$slack = TTLB_Templates::slack( $kind, $data );
		if ( ! TTLB_Notify::slack( $slack['text'], $slack['blocks'] ) ) {
			error_log( 'TTLB booking: notification failed (slack, ' . $kind . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * Owner address used as Reply-To on visitor mail.
	 *
	 * @return string|null
	 */
	public static function owner_reply_to(): ?string {
		$owner = (string) TTLB_Settings::get('owner_email');
		return TTLB_Validate::is_valid_email( $owner ) ? $owner : null;
	}

	/**
	 * Sends one email with error isolation. The log has the label and the kind only, never an address.
	 *
	 * @param string       $label  Log label.
	 * @param string       $kind   Booking kind.
	 * @param string|array $to     Recipient(s).
	 * @param array        $mail   subject, html, text.
	 * @param array        $opts   reply_to, ics.
	 * @return bool
	 */
	public static function send_guarded( string $label, string $kind, $to, array $mail, array $opts ): bool {
		try {
			$ok = TTLB_Mail::send( $to, $mail['subject'], $mail['html'], $mail['text'], array_filter( $opts, static function ( $v ) {
				return null !== $v;
			} ) );
		} catch ( Throwable $e ) {
			$ok = false;
		}
		if ( ! $ok ) {
			error_log( 'TTLB booking: notification failed (' . $label . ', ' . $kind . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
		return $ok;
	}

	/**
	 * Calendar invitation for one email (inviteAttachment). The visitor copy is REQUEST or CANCEL with the attendee and
	 * the manage link. The owner copy is PUBLISH without an attendee.
	 *
	 * @param string      $kind       booked, rescheduled or cancelled.
	 * @param array       $data       Notification data.
	 * @param bool        $for_visitor True for the visitor copy.
	 * @param string|null $manage_url Manage URL (visitor copy, not on cancel).
	 * @return array{filename:string,content:string,method:string}|null
	 */
	public static function invite( string $kind, array $data, bool $for_visitor, ?string $manage_url ): ?array {
		$owner_email = (string) TTLB_Settings::get('owner_email');
		if ( ! TTLB_Validate::is_valid_email( $owner_email ) ) {
			return null;
		}
		if ( $for_visitor && '' === $data['email'] ) {
			return null;
		}
		$cancelled = 'cancelled' === $kind;
		$method    = $for_visitor ? ( $cancelled ? 'CANCEL' : 'REQUEST' ) : 'PUBLISH';
		$lines     = array(
			'Name: ' . ( '' !== $data['name'] ? $data['name'] : '-' ),
			'Email: ' . ( '' !== $data['email'] ? $data['email'] : '-' ),
			'Company: ' . ( '' !== $data['company'] ? $data['company'] : '-' ),
			'Website: ' . ( '' !== $data['website'] ? $data['website'] : '-' ),
			'',
			'What they need help with:',
			'' !== $data['need'] ? $data['need'] : '-',
		);
		if ( $for_visitor && null !== $manage_url && ! $cancelled ) {
			array_push( $lines, '', 'Manage or reschedule: ' . $manage_url );
		}
		$content = TTLB_Ics::build(
			array(
				'method'      => $method,
				'uid'         => $data['id'] . '@' . self::host(),
				'sequence'    => (int) $data['sequence'],
				'startMs'     => (int) $data['startMs'],
				'endMs'       => (int) $data['endMs'],
				'summary'     => TTLB_Text::one_line( 'Discovery call: ' . ( '' !== $data['name'] ? $data['name'] : 'Visitor' ) ),
				'description' => implode( "\n", $lines ),
				'location'    => $data['meetLink'],
				'organizer'   => array(
					'name'  => self::owner_name(),
					'email' => $owner_email,
				),
				'attendee'    => $for_visitor ? array(
					'name'  => '' !== $data['name'] ? $data['name'] : 'Guest',
					'email' => $data['email'],
				) : null,
				'cancelled'   => $cancelled,
				'stampMs'     => self::now_ms(),
			)
		);
		return array(
			'filename' => 'invite.ics',
			'content'  => $content,
			'method'   => $method,
		);
	}

	/**
	 * Fires ttlb_booking_<kind> and ttlb_lead_event. Listener errors are logged by class name only.
	 *
	 * @param string $kind booked, rescheduled or cancelled.
	 * @param string $id   Booking id.
	 * @param array  $data Notification data.
	 * @return void
	 */
	public static function fire( string $kind, string $id, array $data ): void {
		$payload       = $data;
		$payload['id'] = $id;
		try {
			do_action( 'ttlb_booking_' . $kind, $payload );
		} catch ( Throwable $e ) {
			error_log( 'TTLB booking: listener failed (' . $kind . ', ' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
		$event = self::lead_event( $kind, $data );
		// Same reporting slot as the contact route: a CRM listener sets result->id when the lead is stored and result->error
		// when the write failed. There is no retry (Node's booking hooks are fire-and-forget and do not retry either).
		$result          = new stdClass();
		$result->id      = null;
		$result->error   = false;
		$event['result'] = $result;
		try {
			do_action( 'ttlb_lead_event', $event['type'], $event );
		} catch ( Throwable $e ) {
			error_log( 'TTLB lead event: listener failed for ' . $kind . ' (' . get_class( $e ) . '); lead not stored.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return;
		}
		if ( true === $result->error ) {
			error_log( 'TTLB lead event: CRM reported an error for ' . $kind . '; lead not stored, not retried.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		} elseif ( ( ! is_string( $result->id ) || '' === $result->id ) && false !== has_action( 'ttlb_lead_event' ) ) {
			error_log( 'TTLB lead event: ' . $kind . ' not confirmed by the CRM listener; not retried.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * CRM timeline event for a booking change (crmEventFromBooking). Payload shape:
	 *   email, name, company, website, source (array|null), type, text, data (array).
	 *
	 * @param string $kind booked, rescheduled or cancelled.
	 * @param array  $d    Notification data.
	 * @return array<string,mixed>
	 */
	public static function lead_event( string $kind, array $d ): array {
		$base    = array(
			'email'   => (string) $d['email'],
			'name'    => (string) $d['name'],
			'company' => (string) $d['company'],
			'website' => (string) $d['website'],
			'source'  => $d['source'] ?? null,
		);
		$meeting = self::https_line( $d['meetLink'] ?? null );
		if ( 'booked' === $kind ) {
			$need = trim( (string) $d['need'] );
			return $base + array(
				'type' => 'booking.booked',
				'text' => 'Booked discovery call for ' . self::utc_text( (int) $d['startMs'] ) . ( '' !== $need ? "\nNeed: " . $need : '' ) . $meeting,
				'data' => array(
					'startMs'  => (int) $d['startMs'],
					'timezone' => (string) $d['timezone'],
				),
			);
		}
		if ( 'rescheduled' === $kind ) {
			return $base + array(
				'type' => 'booking.rescheduled',
				'text' => 'Rescheduled discovery call from ' . self::utc_text( (int) $d['previousStartMs'] ) . ' to ' . self::utc_text( (int) $d['startMs'] ) . $meeting,
				'data' => array(
					'startMs'         => (int) $d['startMs'],
					'previousStartMs' => (int) $d['previousStartMs'],
					'timezone'        => (string) $d['timezone'],
				),
			);
		}
		$reason = trim( (string) ( $d['reason'] ?? '' ) );
		return $base + array(
			'type' => 'booking.cancelled',
			'text' => 'Cancelled discovery call for ' . self::utc_text( (int) $d['startMs'] ) . ( '' !== $reason ? '. Reason: ' . $reason : '' ),
			'data' => array( 'startMs' => (int) $d['startMs'] ),
		);
	}

	/**
	 * "2026-12-07 14:00 UTC".
	 *
	 * @param int $ms Epoch milliseconds.
	 * @return string
	 */
	private static function utc_text( int $ms ): string {
		return gmdate( 'Y-m-d H:i', intdiv( $ms, 1000 ) ) . ' UTC';
	}

	/**
	 * "\nMeeting: <url>" when the link is https, otherwise ''.
	 *
	 * @param mixed $value Link.
	 * @return string
	 */
	private static function https_line( $value ): string {
		$url = TTLB_Text::safe_http_url( $value );
		return null !== $url && 0 === strpos( strtolower( $url ), 'https://' ) ? "\nMeeting: " . $url : '';
	}

	/**
	 * Warns the owner once per trip that the global booking cap is reached. The text has no visitor data.
	 *
	 * @param array{window:string,max:int} $cap Cap state.
	 * @return void
	 */
	private static function alert_cap( array $cap ): void {
		try {
			if ( ! TTLB_Notify::configured() ) {
				return;
			}
			$text = ':warning: Booking cap reached: ' . (int) $cap['max'] . ' new bookings per ' . $cap['window']
				. '. New bookings are refused until capacity frees up. Check for abuse.';
			TTLB_Notify::slack( $text, array( array( 'type' => 'section', 'text' => array( 'type' => 'mrkdwn', 'text' => $text ) ) ) );
		} catch ( Throwable $e ) {
			error_log( 'TTLB booking: cap alert failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}
}
