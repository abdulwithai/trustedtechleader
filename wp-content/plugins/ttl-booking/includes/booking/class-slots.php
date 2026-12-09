<?php
/**
 * Pure slot engine (slots.mjs). No I/O: the caller passes the busy intervals in. All instants are epoch milliseconds
 * (integers). Working hours are wall-clock times in the owner zone, so DST is handled by DateTimeZone.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Availability is an array:
 *   meetingMinutes, bufferMinutes, stepMinutes, minNoticeHours, maxDaysAhead,
 *   workingHours: [ 'mon' => [ ['startMin' => 540, 'endMin' => 1020], ... ], ... ]
 * Busy intervals are arrays: ['start' => ms, 'end' => ms].
 */
final class TTLB_Slots {

	const MIN_MS  = 60000;
	const HOUR_MS = 3600000;
	const DAY_MS  = 86400000;

	/** Keys of workingHours. Index = ISO weekday (1 = Monday) minus one. */
	const DAY_KEYS = array( 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun' );

	/**
	 * Converts the settings value (HH:MM-HH:MM strings per weekday) into windows in minutes.
	 *
	 * @param array<string,mixed> $hours Settings working_hours.
	 * @return array<string,array<int,array{startMin:int,endMin:int}>>
	 */
	public static function windows_from_settings( array $hours ): array {
		$out = array();
		foreach ( self::DAY_KEYS as $key ) {
			$out[ $key ] = array();
			foreach ( (array) ( $hours[ $key ] ?? array() ) as $item ) {
				if ( ! is_string( $item ) || 1 !== preg_match( '/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/', $item, $m ) ) {
					continue;
				}
				$start = (int) $m[1] * 60 + (int) $m[2];
				$end   = (int) $m[3] * 60 + (int) $m[4];
				if ( $end > $start ) {
					$out[ $key ][] = array(
						'startMin' => $start,
						'endMin'   => $end,
					);
				}
			}
		}
		return $out;
	}

	/**
	 * The part of [from, to) that can be booked now, or null when empty.
	 *
	 * @param int $now_ms          Current instant.
	 * @param int $from_ms         Range start.
	 * @param int $to_ms           Range end (exclusive).
	 * @param int $min_notice_h    Minimum notice in hours.
	 * @param int $max_days_ahead  Maximum days ahead.
	 * @return array{lo:int,hi:int}|null
	 */
	public static function bookable_window( int $now_ms, int $from_ms, int $to_ms, int $min_notice_h, int $max_days_ahead ): ?array {
		$lo = max( $from_ms, $now_ms + $min_notice_h * self::HOUR_MS );
		$hi = min( $to_ms, $now_ms + $max_days_ahead * self::DAY_MS );
		return $lo < $hi ? array(
			'lo' => $lo,
			'hi' => $hi,
		) : null;
	}

	/**
	 * Wall-clock time of a day at $minutes after midnight in $zone, as epoch milliseconds.
	 *
	 * @param string       $ymd     Date Y-m-d in the zone.
	 * @param int          $minutes Minutes after midnight.
	 * @param DateTimeZone $zone    Zone.
	 * @return int|null
	 */
	private static function wall_clock( string $ymd, int $minutes, DateTimeZone $zone ): ?int {
		$text = sprintf( '%s %02d:%02d:00', $ymd, intdiv( $minutes, 60 ), $minutes % 60 );
		$dt   = new DateTimeImmutable( $text, $zone );
		return $dt->getTimestamp() * 1000;
	}

	/**
	 * Local calendar date (Y-m-d) of an instant in a zone.
	 *
	 * @param int          $ms   Instant.
	 * @param DateTimeZone $zone Zone.
	 * @return string
	 */
	private static function local_date( int $ms, DateTimeZone $zone ): string {
		return ( new DateTimeImmutable( '@' . (int) floor( $ms / 1000 ) ) )->setTimezone( $zone )->format( 'Y-m-d' );
	}

	/**
	 * Every candidate start on the step grid, inside working hours, where the meeting still ends before the window closes,
	 * and whose start is in [from, to). Sorted, unique.
	 *
	 * @param string $timezone      Owner zone.
	 * @param array  $working_hours Windows (see windows_from_settings).
	 * @param int    $meeting_min   Meeting length in minutes.
	 * @param int    $step_min      Grid step in minutes.
	 * @param int    $from_ms       Range start.
	 * @param int    $to_ms         Range end (exclusive).
	 * @return int[]
	 */
	public static function candidate_starts( string $timezone, array $working_hours, int $meeting_min, int $step_min, int $from_ms, int $to_ms ): array {
		$zone       = new DateTimeZone( $timezone );
		$meeting_ms = $meeting_min * self::MIN_MS;
		$step_ms    = $step_min * self::MIN_MS;
		$found      = array();
		$day        = new DateTimeImmutable( self::local_date( $from_ms, $zone ) . ' 00:00:00', new DateTimeZone( 'UTC' ) );
		$last       = self::local_date( $to_ms, $zone );
		$day        = $day->modify( '-1 day' );
		$end_day    = ( new DateTimeImmutable( $last . ' 00:00:00', new DateTimeZone( 'UTC' ) ) )->modify( '+1 day' )->format( 'Y-m-d' );
		for ( $ymd = $day->format( 'Y-m-d' ); $ymd <= $end_day; $ymd = ( new DateTimeImmutable( $ymd . ' 00:00:00', new DateTimeZone( 'UTC' ) ) )->modify( '+1 day' )->format( 'Y-m-d' ) ) {
			$weekday = (int) ( new DateTimeImmutable( $ymd . ' 00:00:00', new DateTimeZone( 'UTC' ) ) )->format( 'N' );
			$key     = self::DAY_KEYS[ $weekday - 1 ];
			foreach ( $working_hours[ $key ] ?? array() as $window ) {
				$open  = self::wall_clock( $ymd, (int) $window['startMin'], $zone );
				$close = self::wall_clock( $ymd, (int) $window['endMin'], $zone );
				if ( null === $open || null === $close ) {
					continue;
				}
				for ( $t = $open; $t + $meeting_ms <= $close; $t += $step_ms ) {
					if ( $t >= $from_ms && $t < $to_ms ) {
						$found[ $t ] = true;
					}
				}
			}
		}
		$out = array_map( 'intval', array_keys( $found ) );
		sort( $out );
		return $out;
	}

	/**
	 * True when [start - buffer, start + meeting + buffer) does not overlap any busy interval (half-open).
	 *
	 * @param int   $start_ms Candidate start.
	 * @param array $av       Availability.
	 * @param array $busy     Busy intervals.
	 * @return bool
	 */
	public static function is_free( int $start_ms, array $av, array $busy ): bool {
		$buffer = (int) $av['bufferMinutes'] * self::MIN_MS;
		$from   = $start_ms - $buffer;
		$to     = $start_ms + (int) $av['meetingMinutes'] * self::MIN_MS + $buffer;
		foreach ( $busy as $b ) {
			if ( $from < $b['end'] && $b['start'] < $to ) {
				return false;
			}
		}
		return true;
	}

	/**
	 * All free slot starts in [from, to), with min notice, max days ahead, working hours and buffers applied.
	 *
	 * @param array  $av      Availability.
	 * @param string $tz      Owner zone.
	 * @param int    $now_ms  Current instant.
	 * @param int    $from_ms Range start.
	 * @param int    $to_ms   Range end (exclusive).
	 * @param array  $busy    Busy intervals.
	 * @return int[]
	 */
	public static function compute_free_slots( array $av, string $tz, int $now_ms, int $from_ms, int $to_ms, array $busy ): array {
		$win = self::bookable_window( $now_ms, $from_ms, $to_ms, (int) $av['minNoticeHours'], (int) $av['maxDaysAhead'] );
		if ( null === $win ) {
			return array();
		}
		$candidates = self::candidate_starts( $tz, $av['workingHours'], (int) $av['meetingMinutes'], (int) $av['stepMinutes'], $win['lo'], $win['hi'] );
		return array_values( array_filter( $candidates, static function ( int $t ) use ( $av, $busy ): bool {
			return self::is_free( $t, $av, $busy );
		} ) );
	}

	/**
	 * True when one exact start is a valid, free slot right now.
	 *
	 * @param array  $av       Availability.
	 * @param string $tz       Owner zone.
	 * @param int    $now_ms   Current instant.
	 * @param int    $start_ms Start.
	 * @param array  $busy     Busy intervals.
	 * @return bool
	 */
	public static function is_bookable_start( array $av, string $tz, int $now_ms, int $start_ms, array $busy ): bool {
		return in_array( $start_ms, self::compute_free_slots( $av, $tz, $now_ms, $start_ms, $start_ms + 1, $busy ), true );
	}
}
