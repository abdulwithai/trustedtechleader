<?php
/**
 * Imports the Node booking store (bookings.json, file mode, inventory section 3) into ttlb_bookings.
 *
 * Rules: every record is validated; the token hash and the reminder flags are kept; existing ids are skipped (so a second
 * run changes nothing); statuses are converted (canceled -> cancelled). The importer never prints a value. Its report
 * holds counts and record positions with a reason code only.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Used by `wp ttlb import-legacy bookings <dir> [--dry-run]`.
 */
final class TTLB_Legacy_Import {

	/** Largest file accepted (bytes). */
	const MAX_BYTES = 52428800;

	/**
	 * Imports <dir>/bookings.json.
	 *
	 * @param string $dir     Directory that holds bookings.json.
	 * @param bool   $dry_run When true nothing is written.
	 * @return array{ok:bool,error?:string,report:array<string,int>,rejected:array<int,string>}
	 */
	public static function bookings( string $dir, bool $dry_run ): array {
		$report   = array(
			'records'        => 0,
			'would_insert'   => 0,
			'inserted'       => 0,
			'existing'       => 0,
			'rejected'       => 0,
			'token_conflict' => 0,
			'failed'         => 0,
		);
		$rejected = array();
		$path     = rtrim( $dir, '/\\' ) . DIRECTORY_SEPARATOR . 'bookings.json';
		if ( ! is_file( $path ) || ! is_readable( $path ) || filesize( $path ) > self::MAX_BYTES ) {
			return array(
				'ok'       => false,
				'error'    => 'bookings.json is missing, unreadable or too large',
				'report'   => $report,
				'rejected' => $rejected,
			);
		}
		$data = json_decode( (string) file_get_contents( $path ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		$list = is_array( $data ) && isset( $data['bookings'] ) && is_array( $data['bookings'] ) ? $data['bookings'] : null;
		if ( null === $list ) {
			return array(
				'ok'       => false,
				'error'    => 'bookings.json must be an object with a bookings array',
				'report'   => $report,
				'rejected' => $rejected,
			);
		}

		foreach ( $list as $index => $record ) {
			++$report['records'];
			$mapped = is_array( $record )
				? self::to_row( $record )
				: array(
					'row'    => null,
					'reason' => 'record_not_object',
				);
			if ( null === $mapped['row'] ) {
				++$report['rejected'];
				$rejected[] = 'record ' . $index . ': ' . $mapped['reason'];
				continue;
			}
			$row = $mapped['row'];
			if ( null !== TTLB_Booking_Store::find_by_id( $row['id'] ) ) {
				++$report['existing'];
				continue;
			}
			if ( null !== TTLB_Booking_Store::find_by_token_hash( $row['token_hash'] ) ) {
				++$report['token_conflict'];
				$rejected[] = 'record ' . $index . ': token_conflict';
				continue;
			}
			if ( $dry_run ) {
				++$report['would_insert'];
				continue;
			}
			if ( TTLB_Booking_Store::insert( $row ) ) {
				++$report['inserted'];
			} else {
				++$report['failed'];
				$rejected[] = 'record ' . $index . ': insert_failed';
			}
		}
		return array(
			'ok'       => true,
			'report'   => $report,
			'rejected' => $rejected,
		);
	}

	/**
	 * Validates one record and maps it to a booking row.
	 *
	 * @param array<string,mixed> $r Record from bookings.json.
	 * @return array{row:?array<string,mixed>,reason:string}
	 */
	public static function to_row( array $r ): array {
		$fail = static function ( string $reason ): array {
			return array(
				'row'    => null,
				'reason' => $reason,
			);
		};
		$id = isset( $r['id'] ) && is_string( $r['id'] ) ? $r['id'] : '';
		if ( 1 !== preg_match( '/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/', $id ) ) {
			return $fail( 'id_invalid' );
		}
		$hash = isset( $r['tokenHash'] ) && is_string( $r['tokenHash'] ) ? strtolower( $r['tokenHash'] ) : '';
		if ( 1 !== preg_match( '/^[0-9a-f]{64}$/', $hash ) ) {
			return $fail( 'token_hash_invalid' );
		}
		try {
			$start = TTLB_Validate::parse_instant( $r['start'] ?? null, 'start' );
			$end   = TTLB_Validate::parse_instant( $r['end'] ?? null, 'end' );
		} catch ( TTLB_Api_Error $e ) {
			return $fail( 'time_invalid' );
		}
		if ( $end <= $start ) {
			return $fail( 'time_order_invalid' );
		}
		$status = isset( $r['status'] ) && is_string( $r['status'] ) ? strtolower( $r['status'] ) : '';
		if ( 'canceled' === $status ) {
			$status = 'cancelled';
		}
		if ( ! in_array( $status, array( 'confirmed', 'cancelled' ), true ) ) {
			return $fail( 'status_invalid' );
		}
		$email = isset( $r['email'] ) && is_string( $r['email'] ) ? $r['email'] : '';
		if ( ! TTLB_Validate::is_valid_email( $email ) ) {
			return $fail( 'email_invalid' );
		}
		$text = static function ( $key, int $max ) use ( $r ): ?string {
			$value = $r[ $key ] ?? '';
			if ( ! is_string( $value ) || TTLB_Text::js_length( $value ) > $max ) {
				return null;
			}
			return $value;
		};
		$name     = $text( 'name', 100 );
		$company  = $text( 'company', 150 );
		$website  = $text( 'website', 200 );
		$need     = $text( 'need', 1000 );
		$cancel   = $text( 'cancelReason', 500 );
		if ( null === $name || null === $company || null === $website || null === $need || null === $cancel ) {
			return $fail( 'text_invalid' );
		}
		$meet = isset( $r['meetLink'] ) && is_string( $r['meetLink'] ) ? TTLB_Text::safe_http_url( $r['meetLink'] ) : null;
		if ( null !== $meet && strlen( $meet ) > 500 ) {
			$meet = null;
		}
		$created = self::sql_time( $r['createdAt'] ?? null, $start );
		$updated = self::sql_time( $r['updatedAt'] ?? null, $start );

		$flags = array();
		foreach ( array( 'ttlReminder24', 'ttlReminder1', 'ttlSlack1', 'ttlOwnerEmail1' ) as $flag ) {
			$value         = isset( $r['flags'][ $flag ] ) ? (string) $r['flags'][ $flag ] : '0';
			$flags[ $flag ] = in_array( $value, array( '0', '1', 'x' ), true ) ? $value : '0';
		}
		foreach ( array( 'ttlFail24', 'ttlFail1' ) as $flag ) {
			$value         = isset( $r['flags'][ $flag ] ) ? (string) $r['flags'][ $flag ] : '0';
			$flags[ $flag ] = ctype_digit( $value ) ? min( 255, (int) $value ) : 0;
		}

		$source = null;
		if ( isset( $r['source'] ) && is_array( $r['source'] ) ) {
			$normalized = TTLB_Validate::normalize_source( $r['source'] );
			$source     = $normalized;
		}

		return array(
			'row'    => array(
				'id'            => strtolower( $id ),
				'token_hash'    => $hash,
				'start_ms'      => $start,
				'end_ms'        => $end,
				'status'        => $status,
				'name'          => $name,
				'email'         => $email,
				'email_lower'   => mb_strtolower( $email, 'UTF-8' ),
				'company'       => $company,
				'website'       => $website,
				'need'          => $need,
				'timezone'      => TTLB_Timezones::visitor_zone( $r['timezone'] ?? null ),
				'meet_link'     => $meet,
				'sequence'      => isset( $r['sequence'] ) && is_int( $r['sequence'] ) && $r['sequence'] >= 0 ? $r['sequence'] : 0,
				'cancel_reason' => $cancel,
				'source'        => $source,
				'flags'         => $flags,
				'created_at'    => $created,
				'updated_at'    => $updated,
			),
			'reason' => 'ok',
		);
	}

	/**
	 * Parses an ISO time to a DATETIME string (UTC, seconds). Falls back to the booking start when missing or invalid.
	 *
	 * @param mixed $value    Candidate.
	 * @param int   $fallback Epoch milliseconds to use instead.
	 * @return string
	 */
	private static function sql_time( $value, int $fallback ): string {
		try {
			$ms = TTLB_Validate::parse_instant( $value, 'time' );
		} catch ( TTLB_Api_Error $e ) {
			$ms = $fallback;
		}
		return gmdate( 'Y-m-d H:i:s', intdiv( $ms, 1000 ) );
	}
}
