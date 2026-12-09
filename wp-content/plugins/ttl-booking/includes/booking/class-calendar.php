<?php
/**
 * Internal calendar: time-off blocks (one-off and weekly), their expansion into busy intervals, and the private ICS feed
 * that the owner subscribes to from any calendar app.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Blocks are stored as UTC instants. A weekly block repeats at the same wall-clock time in the owner zone, so it stays
 * correct across DST changes.
 */
final class TTLB_Calendar {

	/** Option holding the encrypted feed key. */
	const FEED_OPTION = 'ttlb_feed_key';

	/** Weekly expansion stops after this many occurrences (about ten years). */
	const MAX_WEEKS = 520;

	/** Feed window: this many days before and after now. */
	const FEED_PAST_DAYS   = 30;
	const FEED_FUTURE_DAYS = 365;

	/**
	 * Table name.
	 *
	 * @return string
	 */
	public static function table(): string {
		return TTLB_Db::table( 'blocks' );
	}

	/**
	 * Every busy occurrence of blocks overlapping [from, to): one-off blocks and each weekly occurrence.
	 *
	 * @param int $from_ms Range start.
	 * @param int $to_ms   Range end (exclusive).
	 * @return array<int,array{id:string,start:int,end:int,reason:string,recurrence:string,k:int}>
	 */
	public static function occurrences( int $from_ms, int $to_ms ): array {
		global $wpdb;
		$out  = array();
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				'SELECT id, start_at, end_at, reason, recurrence FROM ' . self::table() . ' WHERE start_at < %s AND end_at > %s OR recurrence = %s ORDER BY start_at ASC', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				TTLB_Booking_Store::ms_to_sql( $to_ms ),
				TTLB_Booking_Store::ms_to_sql( $from_ms ),
				'weekly'
			),
			ARRAY_A
		);
		$zone = new DateTimeZone( TTLB_Booking_Service::owner_timezone() );
		foreach ( (array) $rows as $row ) {
			$start = TTLB_Booking_Store::sql_to_ms( (string) $row['start_at'] );
			$end   = TTLB_Booking_Store::sql_to_ms( (string) $row['end_at'] );
			if ( $end <= $start ) {
				continue;
			}
			$duration = $end - $start;
			if ( 'weekly' !== $row['recurrence'] ) {
				if ( $start < $to_ms && $end > $from_ms ) {
					$out[] = array(
						'id'         => (string) $row['id'],
						'start'      => $start,
						'end'        => $end,
						'reason'     => (string) $row['reason'],
						'recurrence' => 'none',
						'k'          => 0,
					);
				}
				continue;
			}
			$base = ( new DateTimeImmutable( '@' . intdiv( $start, 1000 ) ) )->setTimezone( $zone );
			$week = 7 * TTLB_Slots::DAY_MS;
			$k    = max( 0, intdiv( $from_ms - $start, $week ) - 1 );
			for ( ; $k <= self::MAX_WEEKS; $k++ ) {
				$occurrence_start = $base->modify( '+' . $k . ' weeks' )->getTimestamp() * 1000;
				if ( $occurrence_start >= $to_ms ) {
					break;
				}
				$occurrence_end = $occurrence_start + $duration;
				if ( $occurrence_end > $from_ms ) {
					$out[] = array(
						'id'         => (string) $row['id'],
						'start'      => $occurrence_start,
						'end'        => $occurrence_end,
						'reason'     => (string) $row['reason'],
						'recurrence' => 'weekly',
						'k'          => $k,
					);
				}
			}
		}
		return $out;
	}

	/**
	 * Adds one block.
	 *
	 * @param int    $start_ms  Start (epoch ms).
	 * @param int    $end_ms    End (epoch ms), after start.
	 * @param string $reason    Free text (at most 200 characters, single line).
	 * @param string $recurrence none or weekly.
	 * @return string Block id.
	 * @throws TTLB_Api_Error 400 when the input is not usable.
	 */
	public static function add_block( int $start_ms, int $end_ms, string $reason, string $recurrence ): string {
		global $wpdb;
		if ( $end_ms <= $start_ms ) {
			throw TTLB_Validate::invalid( 'The end must be after the start.' );
		}
		if ( ! in_array( $recurrence, array( 'none', 'weekly' ), true ) ) {
			throw TTLB_Validate::invalid( 'Recurrence must be none or weekly.' );
		}
		$reason = TTLB_Text::single_line( TTLB_Text::clean_text( $reason ) );
		$reason = TTLB_Text::clip_points( $reason, 200 );
		$id     = TTLB_Util::id();
		$ok     = $wpdb->insert(
			self::table(),
			array(
				'id'         => $id,
				'start_at'   => TTLB_Booking_Store::ms_to_sql( $start_ms ),
				'end_at'     => TTLB_Booking_Store::ms_to_sql( $end_ms ),
				'reason'     => $reason,
				'recurrence' => $recurrence,
				'created_at' => TTLB_Booking_Store::ms_to_sql( TTLB_Booking_Service::now_ms() ),
			),
			array( '%s', '%s', '%s', '%s', '%s', '%s' )
		);
		if ( false === $ok ) {
			throw new TTLB_Api_Error( 500, 'internal_error' );
		}
		return $id;
	}

	/**
	 * Deletes one block (one-off or weekly series).
	 *
	 * @param string $id Block id.
	 * @return bool
	 */
	public static function delete_block( string $id ): bool {
		global $wpdb;
		return false !== $wpdb->delete( self::table(), array( 'id' => $id ), array( '%s' ) ) && true;
	}

	/**
	 * Blocks for the admin list (newest first, at most 200).
	 *
	 * @return array<int,array<string,string>>
	 */
	public static function list_blocks(): array {
		global $wpdb;
		$rows = $wpdb->get_results( 'SELECT id, start_at, end_at, reason, recurrence FROM ' . self::table() . ' ORDER BY start_at DESC LIMIT 200', ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
		$out  = array();
		foreach ( (array) $rows as $row ) {
			$out[] = array(
				'id'         => (string) $row['id'],
				'start_ms'   => (string) TTLB_Booking_Store::sql_to_ms( (string) $row['start_at'] ),
				'end_ms'     => (string) TTLB_Booking_Store::sql_to_ms( (string) $row['end_at'] ),
				'reason'     => (string) $row['reason'],
				'recurrence' => (string) $row['recurrence'],
			);
		}
		return $out;
	}

	/**
	 * The feed key in clear text (admin use only), or null when none has been created.
	 *
	 * @return string|null
	 */
	public static function feed_key(): ?string {
		$stored = get_option( self::FEED_OPTION, '' );
		if ( ! is_string( $stored ) || '' === $stored ) {
			return null;
		}
		return TTLB_Crypto::decrypt( $stored );
	}

	/**
	 * Creates a new feed key (the old subscription URL stops working). Stored encrypted.
	 *
	 * @return string The new key.
	 * @throws RuntimeException When the key cannot be stored.
	 */
	public static function rotate_feed_key(): string {
		$key  = TTLB_Util::token();
		$blob = TTLB_Crypto::encrypt( $key );
		if ( null === $blob ) {
			throw new RuntimeException( 'Encryption unavailable.' );
		}
		update_option( self::FEED_OPTION, $blob, false );
		return $key;
	}

	/**
	 * GET /calendar.ics?k=<key>. The key is compared in constant time. A wrong or missing key gets 404 not_found.
	 *
	 * @param TTLB_Request $request Request.
	 * @return TTLB_Response
	 */
	public static function feed( TTLB_Request $request ): TTLB_Response {
		$key   = self::feed_key();
		$given = (string) $request->query_value( 'k' );
		if ( null === $key || '' === $given || ! hash_equals( $key, $given ) ) {
			return TTLB_Http::error( 404, 'not_found' );
		}
		return new TTLB_Response(
			200,
			array(
				'Content-Type'           => 'text/calendar; charset=utf-8',
				'Cache-Control'          => 'no-store',
				'X-Content-Type-Options' => 'nosniff',
			),
			self::feed_body()
		);
	}

	/**
	 * The feed document. Owner-safe fields only: no name, email, company, need or attribution. Booked calls are shown as
	 * "Booked call". Blocks show their own reason.
	 *
	 * @return string
	 */
	public static function feed_body(): string {
		$now   = TTLB_Booking_Service::now_ms();
		$from  = $now - self::FEED_PAST_DAYS * TTLB_Slots::DAY_MS;
		$to    = $now + self::FEED_FUTURE_DAYS * TTLB_Slots::DAY_MS;
		$host  = TTLB_Booking_Service::host();
		$stamp = TTLB_Ics::format_utc( $now );
		$lines = array(
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Trusted Tech Leader//Booking//EN',
			'CALSCALE:GREGORIAN',
			'METHOD:PUBLISH',
			'X-WR-CALNAME:TTL bookings',
		);
		foreach ( TTLB_Booking_Store::in_range( $from, $to ) as $b ) {
			$lines = array_merge( $lines, self::event_lines( $b['id'] . '@' . $host, $stamp, (int) $b['start_ms'], (int) $b['end_ms'], 'Booked call', (int) $b['sequence'] ) );
		}
		foreach ( self::occurrences( $from, $to ) as $o ) {
			$uid   = $o['id'] . '-' . $o['k'] . '@' . $host;
			$title = '' !== $o['reason'] ? $o['reason'] : 'Blocked';
			$lines = array_merge( $lines, self::event_lines( $uid, $stamp, $o['start'], $o['end'], $title, 0 ) );
		}
		$lines[] = 'END:VCALENDAR';
		return implode( TTLB_Ics::CRLF, array_map( array( 'TTLB_Ics', 'fold_line' ), $lines ) ) . TTLB_Ics::CRLF;
	}

	/**
	 * Lines of one VEVENT.
	 *
	 * @param string $uid     UID.
	 * @param string $stamp   DTSTAMP value.
	 * @param int    $start   Start ms.
	 * @param int    $end     End ms.
	 * @param string $summary Summary text.
	 * @param int    $seq     Sequence.
	 * @return string[]
	 */
	private static function event_lines( string $uid, string $stamp, int $start, int $end, string $summary, int $seq ): array {
		return array(
			'BEGIN:VEVENT',
			'UID:' . $uid,
			'DTSTAMP:' . $stamp,
			'DTSTART:' . TTLB_Ics::format_utc( $start ),
			'DTEND:' . TTLB_Ics::format_utc( $end ),
			'SEQUENCE:' . $seq,
			'STATUS:CONFIRMED',
			'TRANSP:OPAQUE',
			'SUMMARY:' . TTLB_Ics::escape_text( $summary ),
			'END:VEVENT',
		);
	}
}
