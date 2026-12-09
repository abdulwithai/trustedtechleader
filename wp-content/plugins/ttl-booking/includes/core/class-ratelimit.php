<?php
/**
 * Fixed-window rate limiter backed by the ttlb_rate table.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * One hit is one atomic statement: INSERT ... ON DUPLICATE KEY UPDATE on the (bucket, hashed key) row. The per-request count
 * comes back from LAST_INSERT_ID(expr) on the same connection, so two parallel requests can never read the same count.
 * A refused hit still increments the counter, which keeps the key denied until the window ends. Admission is the same as
 * a refused hit not counted, because a fixed window only needs the count to pass the limit once.
 *
 * Every named limit must use a window of at most PRUNE_AFTER seconds (3600), or pruning could reset a live window early.
 *
 * Failure policy: when the database fails, the bucket 'reads' is allowed (fail open) and every other bucket is denied with
 * retry_after equal to its window (fail closed). Writes, contact, chat, forms and unknown buckets therefore never pass
 * while the limiter is broken.
 */
final class TTLB_RateLimit {

	/**
	 * Named limits, the same as inventory section 5c. Values are [max hits, window seconds].
	 * The `ttlb_limits` filter can add or change names.
	 */
	const DEFAULT_LIMITS = array(
		'reads'    => array( 30, 60 ),
		'writes'   => array( 10, 600 ),
		'manage'   => array( 30, 60 ),
		'contact'  => array( 3, 600 ),
		'chat'     => array( 60, 600 ),
		'chatPoll' => array( 40, 60 ),
		'forms'    => array( 10, 600 ),
	);

	/** Rows whose window started more than this many seconds ago are pruned. Must be at least the longest window in use. */
	const PRUNE_AFTER = 3600;

	/** Rows removed per DELETE statement. */
	const PRUNE_BATCH = 1000;

	/** Maximum DELETE statements in one prune run (50 000 rows). */
	const PRUNE_MAX_BATCHES = 50;

	/** Bucket that fails open when the database is unavailable. */
	const FAIL_OPEN_BUCKET = 'reads';

	/** @var callable|null Injectable clock for tests; returns int epoch seconds. */
	private static $clock = null;

	/**
	 * Replaces the clock (tests only). Pass null to restore time().
	 *
	 * @param callable|null $clock Returns an int epoch time.
	 * @return void
	 */
	public static function set_clock( ?callable $clock ): void {
		self::$clock = $clock;
	}

	/**
	 * Current epoch seconds from the injected clock or time().
	 *
	 * @return int
	 */
	public static function now(): int {
		return null === self::$clock ? time() : (int) call_user_func( self::$clock );
	}

	/**
	 * All named limits after the `ttlb_limits` filter.
	 *
	 * @return array<string,array{0:int,1:int}>
	 */
	public static function limits(): array {
		$limits = apply_filters( 'ttlb_limits', self::DEFAULT_LIMITS );
		return is_array( $limits ) ? $limits : self::DEFAULT_LIMITS;
	}

	/**
	 * Returns [max, window] for a named limit, or null when the name is unknown.
	 *
	 * @param string $name Limit name.
	 * @return array{0:int,1:int}|null
	 */
	public static function limit( string $name ): ?array {
		$limits = self::limits();
		if ( ! isset( $limits[ $name ] ) || ! is_array( $limits[ $name ] ) ) {
			return null;
		}
		return array( (int) $limits[ $name ][0], (int) $limits[ $name ][1] );
	}

	/**
	 * Records one hit for (bucket, key) against a fixed window of $window seconds that starts at a multiple of $window.
	 *
	 * @param string $bucket Limit name, at most 32 characters.
	 * @param string $key    Usually the client IP. Stored only as an HMAC, never in clear text.
	 * @param int    $max    Hits allowed per window (at least 1).
	 * @param int    $window Window length in seconds (at least 1).
	 * @return array{allowed:bool,retry_after:int,count:int,error:bool} retry_after is 0 when allowed. error is true when the
	 *         database failed and the failure policy decided the result.
	 * @throws InvalidArgumentException For an invalid definition.
	 */
	public static function hit( string $bucket, string $key, int $max, int $window ): array {
		global $wpdb;
		if ( '' === $bucket || strlen( $bucket ) > 32 || $max < 1 || $window < 1 ) {
			throw new InvalidArgumentException( 'Invalid rate limit definition.' );
		}
		$now   = self::now();
		$start = intdiv( $now, $window ) * $window;
		$rkey  = hash_hmac( 'sha256', $key, self::salt() );
		$table = self::table();

		$wpdb->last_error = '';
		$sql    = $wpdb->prepare(
			"INSERT INTO {$table} (bucket, rkey, window_start, hits) VALUES (%s, %s, %d, LAST_INSERT_ID(1)) " . // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			'ON DUPLICATE KEY UPDATE hits = LAST_INSERT_ID(IF(window_start = VALUES(window_start), hits + 1, 1)), window_start = VALUES(window_start)',
			$bucket,
			$rkey,
			$start
		);
		$result = $wpdb->query( $sql );
		$count  = 0;
		if ( false !== $result && '' === (string) $wpdb->last_error ) {
			$count = (int) $wpdb->get_var( 'SELECT LAST_INSERT_ID()' ); // Same connection: the value this statement set for this row.
		}
		if ( $count < 1 || '' !== (string) $wpdb->last_error ) {
			error_log( 'TTLB rate limit: database error on bucket ' . $bucket . '; ' . ( $bucket === self::FAIL_OPEN_BUCKET ? 'allowed (fail open)' : 'denied (fail closed)' ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			if ( self::FAIL_OPEN_BUCKET === $bucket ) {
				return array( 'allowed' => true, 'retry_after' => 0, 'count' => 0, 'error' => true );
			}
			return array( 'allowed' => false, 'retry_after' => $window, 'count' => 0, 'error' => true );
		}

		$allowed = $count <= $max;
		return array(
			'allowed'     => $allowed,
			'retry_after' => $allowed ? 0 : max( 1, $start + $window - $now ),
			'count'       => $count,
			'error'       => false,
		);
	}

	/**
	 * Deletes rows whose window started more than $older_than seconds ago, in batches of PRUNE_BATCH with a cap of
	 * PRUNE_MAX_BATCHES statements per run.
	 *
	 * @param int $older_than Seconds.
	 * @return int Rows removed.
	 */
	public static function prune( int $older_than = self::PRUNE_AFTER ): int {
		global $wpdb;
		$table  = self::table();
		$cutoff = self::now() - $older_than;
		$total  = 0;
		for ( $i = 0; $i < self::PRUNE_MAX_BATCHES; $i++ ) {
			$wpdb->last_error = '';
			$removed          = $wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE window_start < %d LIMIT %d", $cutoff, self::PRUNE_BATCH ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			if ( false === $removed || '' !== (string) $wpdb->last_error ) {
				error_log( 'TTLB rate limit: prune failed on batch ' . $i . '.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				break;
			}
			$total += (int) $removed;
			if ( (int) $removed < self::PRUNE_BATCH ) {
				break;
			}
		}
		return $total;
	}

	/**
	 * Table name of the counters. The ttlb_rate_table filter exists so tests can point it at a missing table and exercise the
	 * failure policy. Production never changes it.
	 *
	 * @return string
	 */
	private static function table(): string {
		$name = apply_filters( 'ttlb_rate_table', TTLB_Db::table( 'rate' ) );
		return is_string( $name ) && '' !== $name ? $name : TTLB_Db::table( 'rate' );
	}

	/**
	 * Secret used to HMAC rate-limit keys: wp_salt('auth'), so the stored keys cannot be reversed to IP addresses.
	 *
	 * @return string
	 */
	private static function salt(): string {
		TTLB_Util::ensure_runtime();
		return wp_salt( 'auth' );
	}
}
