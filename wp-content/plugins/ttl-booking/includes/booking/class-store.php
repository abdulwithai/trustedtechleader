<?php
/**
 * Database access for bookings (table ttlb_bookings). Every query uses $wpdb->prepare or $wpdb->insert/update. Times are
 * stored in UTC as DATETIME(3). The API layer works in integer epoch milliseconds.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Rows are mapped to arrays with snake_case keys (start_ms, token_hash, ...) and the reminder flags as an array keyed
 * by the Node flag names (ttlReminder24 ...).
 */
final class TTLB_Booking_Store {

	/** Node reminder flag name => column. */
	const FLAG_COLUMNS = array(
		'ttlReminder24'  => 'reminder_24',
		'ttlReminder1'   => 'reminder_1',
		'ttlSlack1'      => 'slack_1',
		'ttlOwnerEmail1' => 'owner_email_1',
		'ttlFail24'      => 'fail_24',
		'ttlFail1'       => 'fail_1',
	);

	/** Columns that a service may change through update(). */
	const UPDATABLE = array( 'status', 'cancel_reason', 'sequence', 'start_at', 'end_at' );

	/**
	 * Table name.
	 *
	 * @return string
	 */
	public static function table(): string {
		return TTLB_Db::table( 'bookings' );
	}

	/**
	 * Epoch milliseconds to a DATETIME(3) UTC string.
	 *
	 * @param int $ms Milliseconds.
	 * @return string
	 */
	public static function ms_to_sql( int $ms ): string {
		return gmdate( 'Y-m-d H:i:s', intdiv( $ms, 1000 ) ) . sprintf( '.%03d', $ms % 1000 );
	}

	/**
	 * Current time (through the service clock, so tests can time-travel) as a DATETIME(3) UTC string.
	 *
	 * @return string
	 */
	public static function clock_sql(): string {
		return self::ms_to_sql( TTLB_Booking_Service::now_ms() );
	}

	/**
	 * DATETIME(3) UTC string (with or without fraction) to epoch milliseconds.
	 *
	 * @param string $sql Value from the database.
	 * @return int
	 */
	public static function sql_to_ms( string $sql ): int {
		if ( 1 !== preg_match( '/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/', $sql, $m ) ) {
			return 0;
		}
		$milli = isset( $m[7] ) && '' !== $m[7] ? (int) str_pad( $m[7], 3, '0' ) : 0;
		return gmmktime( (int) $m[4], (int) $m[5], (int) $m[6], (int) $m[2], (int) $m[3], (int) $m[1] ) * 1000 + $milli;
	}

	/**
	 * Maps a database row to the booking array used by the service.
	 *
	 * @param array<string,mixed> $row Row from $wpdb (ARRAY_A).
	 * @return array<string,mixed>
	 */
	public static function to_booking( array $row ): array {
		$flags = array();
		foreach ( self::FLAG_COLUMNS as $key => $column ) {
			$flags[ $key ] = (string) $row[ $column ];
		}
		return array(
			'id'            => (string) $row['id'],
			'token_hash'    => (string) $row['token_hash'],
			'start_ms'      => self::sql_to_ms( (string) $row['start_at'] ),
			'end_ms'        => self::sql_to_ms( (string) $row['end_at'] ),
			'status'        => (string) $row['status'],
			'name'          => (string) $row['name'],
			'email'         => (string) $row['email'],
			'email_lower'   => (string) $row['email_lower'],
			'company'       => (string) $row['company'],
			'website'       => (string) $row['website'],
			'need'          => (string) $row['need'],
			'timezone'      => (string) $row['timezone'],
			'meet_link'     => null === $row['meet_link'] || '' === $row['meet_link'] ? null : (string) $row['meet_link'],
			'sequence'      => (int) $row['sequence'],
			'cancel_reason' => (string) $row['cancel_reason'],
			'source'        => null === $row['source'] ? null : TTLB_Validate::parse_stored_source( (string) $row['source'] ),
			'flags'         => $flags,
			'created_at'    => (string) $row['created_at'],
			'updated_at'    => (string) $row['updated_at'],
		);
	}

	/**
	 * Inserts a booking row.
	 *
	 * @param array<string,mixed> $b Booking array: id, token_hash, start_ms, end_ms, name, email, company, website, need,
	 *                              timezone, meet_link, source (array|null), flags (array), created_at (UTC string).
	 * @return bool
	 */
	public static function insert( array $b ): bool {
		global $wpdb;
		$flags = $b['flags'];
		$row   = array(
			'id'            => $b['id'],
			'token_hash'    => $b['token_hash'],
			'start_at'      => self::ms_to_sql( (int) $b['start_ms'] ),
			'end_at'        => self::ms_to_sql( (int) $b['end_ms'] ),
			'status'        => (string) ( $b['status'] ?? 'confirmed' ),
			'name'          => $b['name'],
			'email'         => $b['email'],
			'email_lower'   => $b['email_lower'],
			'company'       => $b['company'],
			'website'       => $b['website'],
			'need'          => $b['need'],
			'timezone'      => $b['timezone'],
			'meet_link'     => $b['meet_link'],
			'sequence'      => (int) ( $b['sequence'] ?? 0 ),
			'cancel_reason' => (string) ( $b['cancel_reason'] ?? '' ),
			'source'        => null === $b['source'] ? null : TTLB_Validate::source_to_json( $b['source'] ),
			'reminder_24'   => (string) ( $flags['ttlReminder24'] ?? '0' ),
			'reminder_1'    => (string) ( $flags['ttlReminder1'] ?? '0' ),
			'slack_1'       => (string) ( $flags['ttlSlack1'] ?? '0' ),
			'owner_email_1' => (string) ( $flags['ttlOwnerEmail1'] ?? '0' ),
			'fail_24'       => (int) ( $flags['ttlFail24'] ?? 0 ),
			'fail_1'        => (int) ( $flags['ttlFail1'] ?? 0 ),
			'created_at'    => $b['created_at'],
			'updated_at'    => $b['updated_at'] ?? $b['created_at'],
		);
		$formats = array( '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%d', '%s', '%s', '%s', '%s', '%s', '%s', '%d', '%d', '%s', '%s' );
		$result  = $wpdb->insert( self::table(), $row, $formats );
		return false !== $result && 1 === (int) $result;
	}

	/**
	 * Finds one booking by the SHA-256 of its manage token.
	 *
	 * @param string $token_hash 64 hex characters.
	 * @return array<string,mixed>|null
	 */
	public static function find_by_token_hash( string $token_hash ): ?array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::table() . ' WHERE token_hash = %s LIMIT 1', $token_hash ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return is_array( $row ) ? self::to_booking( $row ) : null;
	}

	/**
	 * Finds one booking by id.
	 *
	 * @param string $id Booking id.
	 * @return array<string,mixed>|null
	 */
	public static function find_by_id( string $id ): ?array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::table() . ' WHERE id = %s LIMIT 1', $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return is_array( $row ) ? self::to_booking( $row ) : null;
	}

	/**
	 * Updates whitelisted columns of one booking. `flags` takes Node flag names. `updated_at` is set here.
	 *
	 * @param string              $id      Booking id.
	 * @param array<string,mixed> $changes Keys: status, cancel_reason, sequence, start_ms, end_ms, flags (array).
	 * @return bool
	 */
	public static function update( string $id, array $changes ): bool {
		global $wpdb;
		$data    = array();
		$formats = array();
		foreach ( $changes as $key => $value ) {
			switch ( $key ) {
				case 'status':
				case 'cancel_reason':
					$data[ $key ] = (string) $value;
					$formats[]    = '%s';
					break;
				case 'sequence':
					$data['sequence'] = (int) $value;
					$formats[]        = '%d';
					break;
				case 'start_ms':
					$data['start_at'] = self::ms_to_sql( (int) $value );
					$formats[]        = '%s';
					break;
				case 'end_ms':
					$data['end_at'] = self::ms_to_sql( (int) $value );
					$formats[]      = '%s';
					break;
				case 'flags':
					foreach ( (array) $value as $flag => $flag_value ) {
						if ( isset( self::FLAG_COLUMNS[ $flag ] ) ) {
							$column = self::FLAG_COLUMNS[ $flag ];
							$data[ $column ] = in_array( $flag, array( 'ttlFail24', 'ttlFail1' ), true ) ? (int) $flag_value : (string) $flag_value;
							$formats[]       = in_array( $flag, array( 'ttlFail24', 'ttlFail1' ), true ) ? '%d' : '%s';
						}
					}
					break;
				default:
					throw new InvalidArgumentException( 'Column not updatable.' );
			}
		}
		$data['updated_at'] = self::clock_sql();
		$formats[]          = '%s';
		$result             = $wpdb->update( self::table(), $data, array( 'id' => $id ), $formats, array( '%s' ) );
		return false !== $result;
	}

	/**
	 * Writes reminder flags only while the booking is still confirmed at the same start (updateFlags in store-file.mjs).
	 *
	 * @param string              $id              Booking id.
	 * @param array<string,string> $flags          Node flag names and values.
	 * @param int                 $expect_start_ms Start the caller saw.
	 * @return bool True when the row was written.
	 */
	public static function update_flags( string $id, array $flags, int $expect_start_ms ): bool {
		global $wpdb;
		$sets = array();
		$args = array();
		foreach ( $flags as $flag => $value ) {
			if ( ! isset( self::FLAG_COLUMNS[ $flag ] ) ) {
				continue;
			}
			$column = self::FLAG_COLUMNS[ $flag ];
			$sets[] = $column . ' = %s';
			$args[] = (string) $value;
		}
		if ( array() === $sets ) {
			return false;
		}
		$sets[] = 'updated_at = %s';
		$args[] = self::clock_sql();
		$args[] = $id;
		$args[] = self::ms_to_sql( $expect_start_ms );
		$sql    = 'UPDATE ' . self::table() . ' SET ' . implode( ', ', $sets ) . " WHERE id = %s AND status = 'confirmed' AND start_at = %s"; // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$done   = $wpdb->query( $wpdb->prepare( $sql, $args ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
		return 1 === (int) $done;
	}

	/**
	 * Busy intervals for slot checks: confirmed bookings overlapping [from, to), with one booking optionally excluded,
	 * plus blocks (one-off and weekly) from TTLB_Calendar.
	 *
	 * @param int         $from_ms    Range start.
	 * @param int         $to_ms      Range end (exclusive).
	 * @param string|null $exclude_id Booking id to ignore (reschedule).
	 * @return array<int,array{start:int,end:int}>
	 */
	public static function list_busy( int $from_ms, int $to_ms, ?string $exclude_id = null ): array {
		global $wpdb;
		$sql  = 'SELECT start_at, end_at FROM ' . self::table() . " WHERE status = 'confirmed' AND start_at < %s AND end_at > %s";
		$args = array( self::ms_to_sql( $to_ms ), self::ms_to_sql( $from_ms ) );
		if ( null !== $exclude_id ) {
			$sql   .= ' AND id <> %s';
			$args[] = $exclude_id;
		}
		$rows = $wpdb->get_results( $wpdb->prepare( $sql, $args ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
		$busy = array();
		foreach ( (array) $rows as $row ) {
			$busy[] = array(
				'start' => self::sql_to_ms( (string) $row['start_at'] ),
				'end'   => self::sql_to_ms( (string) $row['end_at'] ),
			);
		}
		foreach ( TTLB_Calendar::occurrences( $from_ms, $to_ms ) as $occurrence ) {
			$busy[] = array(
				'start' => $occurrence['start'],
				'end'   => $occurrence['end'],
			);
		}
		return $busy;
	}

	/**
	 * Confirmed bookings whose start is in [from, to), ascending (reminder listing).
	 *
	 * @param int $from_ms Start of range.
	 * @param int $to_ms   End of range (exclusive).
	 * @return array<int,array<string,mixed>>
	 */
	public static function list_upcoming( int $from_ms, int $to_ms ): array {
		global $wpdb;
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				'SELECT * FROM ' . self::table() . " WHERE status = 'confirmed' AND start_at >= %s AND start_at < %s ORDER BY start_at ASC", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				self::ms_to_sql( $from_ms ),
				self::ms_to_sql( $to_ms )
			),
			ARRAY_A
		);
		return array_map( array( __CLASS__, 'to_booking' ), (array) $rows );
	}

	/**
	 * Confirmed bookings that overlap [from, to), for the calendar.
	 *
	 * @param int $from_ms Range start.
	 * @param int $to_ms   Range end.
	 * @return array<int,array<string,mixed>>
	 */
	public static function in_range( int $from_ms, int $to_ms ): array {
		global $wpdb;
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				'SELECT * FROM ' . self::table() . " WHERE status = 'confirmed' AND start_at < %s AND end_at > %s ORDER BY start_at ASC", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				self::ms_to_sql( $to_ms ),
				self::ms_to_sql( $from_ms )
			),
			ARRAY_A
		);
		return array_map( array( __CLASS__, 'to_booking' ), (array) $rows );
	}

	/**
	 * Number of confirmed bookings for one visitor email that start after $now_ms (per-email limit).
	 *
	 * @param string $email_lower Lowercase email.
	 * @param int    $now_ms      Now.
	 * @return int
	 */
	public static function count_upcoming_by_email( string $email_lower, int $now_ms ): int {
		global $wpdb;
		return (int) $wpdb->get_var(
			$wpdb->prepare(
				'SELECT COUNT(*) FROM ' . self::table() . " WHERE email_lower = %s AND status = 'confirmed' AND start_at > %s", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				$email_lower,
				self::ms_to_sql( $now_ms )
			)
		);
	}

	/**
	 * Creation times (Unix seconds) of bookings created after $since, ascending. Used by the global booking cap.
	 *
	 * @param int $since Unix seconds (exclusive).
	 * @return int[]
	 */
	public static function created_since( int $since ): array {
		global $wpdb;
		$rows = $wpdb->get_col(
			$wpdb->prepare(
				'SELECT created_at FROM ' . self::table() . ' WHERE created_at > %s ORDER BY created_at ASC', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				gmdate( 'Y-m-d H:i:s', $since )
			)
		);
		return array_map( static function ( $sql ): int {
			return intdiv( self::sql_to_ms( (string) $sql ), 1000 );
		}, (array) $rows );
	}

	/**
	 * Admin search: name, email or company text, status filter, newest start first, paged.
	 *
	 * @param string $query    Search text ('' for none).
	 * @param string $status   '' (any), confirmed or cancelled.
	 * @param int    $page     Page from 1.
	 * @param int    $per_page Rows per page.
	 * @return array{rows:array<int,array<string,mixed>>,total:int}
	 */
	public static function search( string $query, string $status, int $page, int $per_page ): array {
		global $wpdb;
		$where = array( '1=1' );
		$args  = array();
		if ( '' !== $query ) {
			$like    = '%' . $wpdb->esc_like( $query ) . '%';
			$where[] = '(name LIKE %s OR email LIKE %s OR company LIKE %s)';
			array_push( $args, $like, $like, $like );
		}
		if ( in_array( $status, array( 'confirmed', 'cancelled' ), true ) ) {
			$where[] = 'status = %s';
			$args[]  = $status;
		}
		$clause = implode( ' AND ', $where );
		$total  = (int) $wpdb->get_var( $args ? $wpdb->prepare( 'SELECT COUNT(*) FROM ' . self::table() . " WHERE {$clause}", $args ) : 'SELECT COUNT(*) FROM ' . self::table() . " WHERE {$clause}" ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$offset = max( 0, ( $page - 1 ) * $per_page );
		$list   = $args ? array_merge( $args, array( $per_page, $offset ) ) : array( $per_page, $offset );
		$rows   = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . self::table() . " WHERE {$clause} ORDER BY start_at DESC LIMIT %d OFFSET %d", $list ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return array(
			'rows'  => array_map( array( __CLASS__, 'to_booking' ), (array) $rows ),
			'total' => $total,
		);
	}
}
