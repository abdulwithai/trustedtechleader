<?php
/**
 * WP-Cron helpers. Production runs `wp cron event run --due-now` from the system cron every minute (runbook).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Custom intervals are registered on every request. WordPress needs the schedule to be known whenever it reschedules
 * an event, so modules must call schedule() on each request, not only at activation.
 */
final class TTLB_Cron {

	/** Prefix of every event hook and schedule name owned by this plugin. */
	const PREFIX = 'ttlb_';

	/** @var array<string,int> Schedule name => seconds. */
	private static $intervals = array();

	/** @var bool Whether the cron_schedules filter is attached. */
	private static $hooked = false;

	/**
	 * Attaches the cron_schedules filter once per request.
	 *
	 * @return void
	 */
	public static function init(): void {
		if ( ! self::$hooked ) {
			add_filter( 'cron_schedules', array( __CLASS__, 'add_schedules' ) );
			self::$hooked = true;
		}
	}

	/**
	 * Adds the plugin's intervals to the schedule list.
	 *
	 * @param array<string,array{interval:int,display:string}> $schedules Existing schedules.
	 * @return array<string,array{interval:int,display:string}>
	 */
	public static function add_schedules( array $schedules ): array {
		foreach ( self::$intervals as $name => $seconds ) {
			$schedules[ $name ] = array(
				'interval' => $seconds,
				'display'  => sprintf( 'TTL Booking every %d seconds', $seconds ),
			);
		}
		return $schedules;
	}

	/**
	 * Registers the interval and schedules $hook if it is not already scheduled. Call this on every request that loads the
	 * plugin. The callback itself is attached separately with add_action( $hook, ... ).
	 *
	 * @param string $hook             Event hook, must start with ttlb_.
	 * @param int    $interval_seconds Seconds between runs (at least 60).
	 * @return void
	 * @throws InvalidArgumentException For a hook outside the plugin prefix or an interval below 60 seconds.
	 */
	public static function schedule( string $hook, int $interval_seconds ): void {
		if ( 0 !== strpos( $hook, self::PREFIX ) || $interval_seconds < 60 ) {
			throw new InvalidArgumentException( 'Invalid cron schedule.' );
		}
		self::init();
		$name                     = self::PREFIX . 'every_' . $interval_seconds;
		self::$intervals[ $name ] = $interval_seconds;
		$next = wp_next_scheduled( $hook );
		if ( false === $next ) {
			wp_schedule_event( time() + 60, $name, $hook );
			return;
		}
		// An existing event with a different interval is replaced, so changing a module's interval takes effect.
		$event = function_exists( 'wp_get_scheduled_event' ) ? wp_get_scheduled_event( $hook ) : false;
		if ( is_object( $event ) && isset( $event->interval ) && (int) $event->interval !== $interval_seconds ) {
			wp_clear_scheduled_hook( $hook );
			wp_schedule_event( time() + 60, $name, $hook );
		}
	}

	/**
	 * Takes a named lock that expires. Atomic: add_option() fails when the row exists. An expired lock is taken over with a
	 * compare-and-swap UPDATE, so two processes cannot both win. Release with unlock().
	 *
	 * @param string $name Lock name (letters, digits, underscore, at most 40 characters).
	 * @param int    $ttl  Seconds until the lock expires on its own (1 to 3600).
	 * @return bool True when this caller holds the lock.
	 * @throws InvalidArgumentException For an invalid name or ttl.
	 */
	public static function lock( string $name, int $ttl ): bool {
		global $wpdb;
		if ( 1 !== preg_match( '/^[a-z0-9_]{1,40}$/', $name ) || $ttl < 1 || $ttl > 3600 ) {
			throw new InvalidArgumentException( 'Invalid lock.' );
		}
		$option  = self::lock_option( $name );
		$expires = time() + $ttl;
		if ( add_option( $option, (string) $expires, '', 'no' ) ) {
			return true;
		}
		$current = (int) get_option( $option, 0 );
		if ( $current >= time() ) {
			return false; // Held and not expired.
		}
		// Expired: take it over only if nobody else has changed the row since we read it.
		$wpdb->last_error = '';
		$changed          = $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->options} SET option_value = %s WHERE option_name = %s AND option_value = %s", (string) $expires, $option, (string) $current ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		wp_cache_delete( $option, 'options' );
		return 1 === (int) $changed;
	}

	/**
	 * Releases a lock taken with lock().
	 *
	 * @param string $name Lock name.
	 * @return void
	 */
	public static function unlock( string $name ): void {
		delete_option( self::lock_option( $name ) );
	}

	/**
	 * Option name of a lock.
	 *
	 * @param string $name Lock name.
	 * @return string
	 */
	private static function lock_option( string $name ): string {
		return self::PREFIX . 'lock_' . $name;
	}

	/**
	 * Removes every scheduled event whose hook starts with ttlb_. Used on deactivation and uninstall.
	 * Tables and options are not touched.
	 *
	 * @return int Number of hooks cleared.
	 */
	public static function unschedule_all(): int {
		$cron    = _get_cron_array();
		$cleared = array();
		if ( is_array( $cron ) ) {
			foreach ( $cron as $events ) {
				if ( ! is_array( $events ) ) {
					continue;
				}
				foreach ( array_keys( $events ) as $hook ) {
					if ( is_string( $hook ) && 0 === strpos( $hook, self::PREFIX ) ) {
						$cleared[ $hook ] = true;
					}
				}
			}
		}
		foreach ( array_keys( $cleared ) as $hook ) {
			wp_clear_scheduled_hook( $hook );
		}
		return count( $cleared );
	}
}
