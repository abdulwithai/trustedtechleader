<?php
/**
 * Table names and schema installation through dbDelta.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Owns every ttlb_ table. Modules add their CREATE TABLE statements through the `ttlb_schemas` filter.
 *
 * dbDelta formatting rules (dbDelta is a text diff, not a SQL parser; break any rule and the table is silently not updated):
 *  - Two spaces after PRIMARY KEY: `PRIMARY KEY  (id)`.
 *  - One column or key per line, with the column name first and no comma-separated column definitions on one line.
 *  - Use KEY, not INDEX, for secondary indexes.
 *  - No foreign keys (dbDelta ignores them). Enforce relations in PHP.
 *  - Use the charset from $wpdb->get_charset_collate() on the last line, then a semicolon.
 *  - Field types in lower case with an explicit length: int(10) unsigned, varchar(191), char(36), datetime.
 */
final class TTLB_Db {

	/** Option holding the fingerprint of the installed schemas. */
	const VERSION_OPTION = 'ttlb_db_version';

	/** Transient that holds the backoff after a failed install (5 minutes). */
	const BACKOFF_TRANSIENT = 'ttlb_db_backoff';

	/** Seconds to wait after a failed install before trying again. */
	const BACKOFF_SECONDS = 300;

	/** Seconds a dbDelta lock is held before it counts as stale. */
	const LOCK_TTL = 120;

	/**
	 * Returns the prefixed table name, for example {$wpdb->prefix}ttlb_bookings.
	 *
	 * @param string $name Short name in lowercase (letters, digits, underscore).
	 * @return string
	 * @throws InvalidArgumentException When the name is not a plain identifier.
	 */
	public static function table( string $name ): string {
		global $wpdb;
		if ( 1 !== preg_match( '/^[a-z][a-z0-9_]{0,40}$/', $name ) ) {
			throw new InvalidArgumentException( 'Invalid table name.' );
		}
		return $wpdb->prefix . 'ttlb_' . $name;
	}

	/**
	 * All CREATE TABLE statements keyed by short table name. The core table `rate` is always present.
	 * Modules add theirs with: add_filter( 'ttlb_schemas', function ( array $s ) { $s['bookings'] = '...'; return $s; } ).
	 *
	 * @return array<string,string>
	 */
	public static function schemas(): array {
		global $wpdb;
		$charset = $wpdb->get_charset_collate();
		$rate    = self::table( 'rate' );

		$schemas = array(
			'rate' => "CREATE TABLE {$rate} (
  bucket varchar(32) NOT NULL,
  rkey char(64) NOT NULL,
  window_start int(10) unsigned NOT NULL,
  hits int(10) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (bucket,rkey),
  KEY window_start (window_start)
) {$charset};",
		);

		$filtered = apply_filters( 'ttlb_schemas', $schemas );
		$filtered = is_array( $filtered ) ? $filtered : $schemas;
		ksort( $filtered );
		return $filtered;
	}

	/**
	 * Fingerprint of the current schemas. Stored in VERSION_OPTION; a change in any statement triggers install().
	 *
	 * @return string
	 */
	public static function fingerprint(): string {
		return '1:' . substr( hash( 'sha256', implode( "\n", self::schemas() ) ), 0, 16 );
	}

	/**
	 * Runs install() when the stored fingerprint differs from the current schemas. Cheap when nothing changed. Respects the
	 * failure backoff (at most one attempt per BACKOFF_SECONDS after a failure) and a lock, so concurrent requests never run
	 * dbDelta together. When another process holds the lock this returns false at once; that process finishes the job.
	 *
	 * @return bool True when the schemas are installed (or were already).
	 */
	public static function maybe_upgrade(): bool {
		if ( get_option( self::VERSION_OPTION ) === self::fingerprint() ) {
			return true;
		}
		if ( false !== get_transient( self::BACKOFF_TRANSIENT ) ) {
			return false;
		}
		if ( ! TTLB_Cron::lock( 'db_install', self::LOCK_TTL ) ) {
			return false;
		}
		try {
			// Another process may have finished while we waited for the lock.
			if ( get_option( self::VERSION_OPTION ) === self::fingerprint() ) {
				return true;
			}
			$ok = self::install();
			if ( ! $ok ) {
				set_transient( self::BACKOFF_TRANSIENT, time(), self::BACKOFF_SECONDS );
			}
			return $ok;
		} finally {
			TTLB_Cron::unlock( 'db_install' );
		}
	}

	/**
	 * Creates or updates every table with dbDelta, then checks that each one exists. The version option is written only
	 * when all tables exist, so a failed install is retried later. Safe to run any number of times. Logs (error_log) the
	 * name of each table that failed. Never logs SQL values.
	 *
	 * @return bool True when every table exists.
	 */
	public static function install(): bool {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$wpdb->hide_errors();

		$schemas = self::schemas();
		$wpdb->last_error = '';
		dbDelta( array_values( $schemas ) );
		if ( '' !== (string) $wpdb->last_error ) {
			error_log( 'TTLB db: dbDelta reported an error (' . self::error_class( (string) $wpdb->last_error ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}

		$ok = true;
		foreach ( array_keys( $schemas ) as $name ) {
			$table = self::table( (string) $name );
			$found = $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $table ) ) );
			if ( $found !== $table ) {
				$ok = false;
				error_log( 'TTLB db: table ' . $table . ' is missing after install.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
		if ( $ok ) {
			update_option( self::VERSION_OPTION, self::fingerprint(), false );
			delete_transient( self::BACKOFF_TRANSIENT );
		}
		return $ok;
	}

	/**
	 * Short class label for a database error text. The error text itself can echo values, so only its kind is logged.
	 *
	 * @param string $error Database error text.
	 * @return string
	 */
	private static function error_class( string $error ): string {
		if ( false !== stripos( $error, 'syntax' ) ) {
			return 'syntax';
		}
		if ( false !== stripos( $error, 'denied' ) ) {
			return 'privileges';
		}
		return 'query';
	}
}
