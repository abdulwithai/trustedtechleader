<?php
/**
 * Time zone labels for visitor and owner text (timezones.mjs). Visitors only see their own zone. The owner zone is
 * shown to the owner only, and only when its UTC offset differs.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Names come from Intl (IntlDateFormatter, en_US), the same source as luxon in the Node service.
 */
final class TTLB_Timezones {

	/** Used when a visitor zone is missing or invalid. Never the owner zone. */
	const VISITOR_FALLBACK = 'America/New_York';

	/** Friendly names for US zones and aliases (US_ZONE_NAMES). */
	const US_ZONE_NAMES = array(
		'America/New_York'          => 'Eastern Time',
		'America/Detroit'           => 'Eastern Time',
		'America/Indianapolis'      => 'Eastern Time',
		'America/Louisville'        => 'Eastern Time',
		'US/Eastern'                => 'Eastern Time',
		'US/Michigan'               => 'Eastern Time',
		'EST5EDT'                   => 'Eastern Time',
		'America/Chicago'           => 'Central Time',
		'America/Indiana/Knox'      => 'Central Time',
		'America/Indiana/Tell_City' => 'Central Time',
		'America/Menominee'         => 'Central Time',
		'US/Central'                => 'Central Time',
		'CST6CDT'                   => 'Central Time',
		'America/Denver'            => 'Mountain Time',
		'America/Boise'             => 'Mountain Time',
		'US/Mountain'               => 'Mountain Time',
		'MST7MDT'                   => 'Mountain Time',
		'America/Phoenix'           => 'Arizona Time',
		'US/Arizona'                => 'Arizona Time',
		'America/Los_Angeles'       => 'Pacific Time',
		'US/Pacific'                => 'Pacific Time',
		'PST8PDT'                   => 'Pacific Time',
		'America/Anchorage'         => 'Alaska Time',
		'America/Juneau'            => 'Alaska Time',
		'America/Nome'              => 'Alaska Time',
		'America/Sitka'             => 'Alaska Time',
		'America/Yakutat'           => 'Alaska Time',
		'US/Alaska'                 => 'Alaska Time',
		'Pacific/Honolulu'          => 'Hawaii Time',
		'US/Hawaii'                 => 'Hawaii Time',
	);

	/** Zone families that share one friendly name (US_ZONE_PREFIXES). */
	const US_ZONE_PREFIXES = array(
		array( 'America/Indiana/', 'Eastern Time' ),
		array( 'America/Kentucky/', 'Eastern Time' ),
		array( 'America/North_Dakota/', 'Central Time' ),
	);

	/**
	 * The visitor zone when it is valid, otherwise the fallback.
	 *
	 * @param mixed $zone Stored visitor zone.
	 * @return string
	 */
	public static function visitor_zone( $zone ): string {
		$canonical = TTLB_Validate::canonical_timezone( $zone );
		return null === $canonical ? self::VISITOR_FALLBACK : $canonical;
	}

	/**
	 * Formats a value with Intl for an instant.
	 *
	 * @param string $zone    IANA zone (already validated).
	 * @param int    $ms      Epoch milliseconds.
	 * @param string $pattern ICU pattern, for example zzz or vvvv.
	 * @return string
	 */
	private static function intl( string $zone, int $ms, string $pattern ): string {
		// Fixed offsets are not Intl zones: label them here (ICU would throw IntlException for them).
		if ( 1 === preg_match( '/^[+-]\d{2}:\d{2}$/', $zone ) ) {
			return 'GMT' . $zone;
		}
		try {
			$fmt = new IntlDateFormatter( 'en_US', IntlDateFormatter::FULL, IntlDateFormatter::FULL, $zone, IntlDateFormatter::GREGORIAN, $pattern );
			$out = $fmt->format( self::seconds( $ms ) );
		} catch ( Throwable $e ) {
			return '';
		}
		return is_string( $out ) ? $out : '';
	}

	/**
	 * Whole seconds of an epoch millisecond value.
	 *
	 * @param int $ms Milliseconds.
	 * @return int
	 */
	private static function seconds( int $ms ): int {
		return (int) floor( $ms / 1000 );
	}

	/**
	 * A DateTimeImmutable for an instant in a zone.
	 *
	 * @param int    $ms   Milliseconds.
	 * @param string $zone Zone name or offset.
	 * @return DateTimeImmutable
	 */
	public static function at( int $ms, string $zone ): DateTimeImmutable {
		return ( new DateTimeImmutable( '@' . self::seconds( $ms ) ) )->setTimezone( new DateTimeZone( $zone ) );
	}

	/**
	 * Friendly long name: "Eastern Time" for US zones, else the Intl generic name, else the city from the zone id.
	 *
	 * @param string $zone IANA zone (validated).
	 * @param int    $ms   Instant used to resolve the name.
	 * @return string
	 */
	public static function friendly_name( string $zone, int $ms ): string {
		if ( isset( self::US_ZONE_NAMES[ $zone ] ) ) {
			return self::US_ZONE_NAMES[ $zone ];
		}
		foreach ( self::US_ZONE_PREFIXES as $pair ) {
			if ( 0 === strpos( $zone, $pair[0] ) ) {
				return $pair[1];
			}
		}
		$part = self::intl( $zone, $ms, 'vvvv' );
		if ( '' !== $part && 0 !== strpos( $part, 'GMT' ) ) {
			return $part;
		}
		$segments = explode( '/', $zone );
		return str_replace( '_', ' ', (string) end( $segments ) );
	}

	/**
	 * Short abbreviation at an instant: EST, EDT, GMT+1.
	 *
	 * @param string $zone IANA zone.
	 * @param int    $ms   Instant.
	 * @return string
	 */
	public static function abbreviation( string $zone, int $ms ): string {
		return self::intl( $zone, $ms, 'zzz' );
	}

	/**
	 * Owner label: the friendly name without its Time suffix ("Eastern", "Pakistan").
	 *
	 * @param string $zone IANA zone.
	 * @param int    $ms   Instant.
	 * @return string
	 */
	public static function short_name( string $zone, int $ms ): string {
		return (string) preg_replace( '/\s+(?:(?:Standard|Daylight)\s+)?Time$/', '', self::friendly_name( $zone, $ms ) );
	}

	/**
	 * Wall-clock text in a zone: "Monday, December 7, 2026 at 5:00 AM EST".
	 *
	 * @param string $zone IANA zone.
	 * @param int    $ms   Instant.
	 * @return string
	 */
	public static function plain_when( string $zone, int $ms ): string {
		$dt = self::at( $ms, $zone );
		return $dt->format( 'l, F j, Y' ) . ' at ' . $dt->format( 'g:i A' ) . ' ' . self::abbreviation( $zone, $ms );
	}

	/**
	 * Visitor-facing time in the visitor zone only: "Monday, December 7, 2026 at 5:00 AM Eastern Time (EST)".
	 *
	 * @param int   $ms       Instant.
	 * @param mixed $timezone Visitor zone (invalid falls back).
	 * @return string
	 */
	public static function format_visitor_when( int $ms, $timezone ): string {
		$zone = self::visitor_zone( $timezone );
		$dt   = self::at( $ms, $zone );
		return $dt->format( 'l, F j, Y' ) . ' at ' . $dt->format( 'g:i A' ) . ' ' . self::friendly_name( $zone, $ms )
			. ' (' . self::abbreviation( $zone, $ms ) . ')';
	}

	/**
	 * UTC offset in seconds of a zone at an instant.
	 *
	 * @param string $zone IANA zone or offset.
	 * @param int    $ms   Instant.
	 * @return int
	 */
	public static function offset( string $zone, int $ms ): int {
		return ( new DateTimeZone( $zone ) )->getOffset( new DateTimeImmutable( '@' . self::seconds( $ms ) ) );
	}

	/**
	 * Owner-facing times for one instant (formatOwnerTimes). Owner only: never used for visitor text or ICS.
	 *
	 * @param int         $ms         Instant.
	 * @param mixed       $visitor_tz Visitor zone (invalid falls back).
	 * @param string      $owner_tz   OWNER_TIMEZONE.
	 * @param string|null $local_tz   OWNER_LOCAL_TIMEZONE or null.
	 * @return array{customer:array{label:string,text:string},owner:?array{label:string,text:string},local:?array{label:string,text:string}}
	 */
	public static function owner_times( int $ms, $visitor_tz, string $owner_tz, ?string $local_tz = null ): array {
		$zone            = self::visitor_zone( $visitor_tz );
		$customer_offset = self::offset( $zone, $ms );
		$customer        = array(
			'label' => 'Customer',
			'text'  => self::plain_when( $zone, $ms ) . ' (' . self::friendly_name( $zone, $ms ) . ')',
		);

		$owner_valid  = TTLB_Validate::is_valid_timezone( $owner_tz );
		$owner_offset = $owner_valid ? self::offset( $owner_tz, $ms ) : $customer_offset;
		$owner        = null;
		if ( $owner_valid && $owner_offset !== $customer_offset ) {
			$owner = array(
				'label' => self::short_name( $owner_tz, $ms ) . ' (your hours)',
				'text'  => self::plain_when( $owner_tz, $ms ),
			);
		}

		$local_valid  = null !== $local_tz && TTLB_Validate::is_valid_timezone( $local_tz );
		$local_offset = $local_valid ? self::offset( (string) $local_tz, $ms ) : null;
		$local        = null;
		if ( $local_valid && $local_offset !== $customer_offset && $local_offset !== $owner_offset ) {
			$local = array(
				'label' => 'Your local time',
				'text'  => self::plain_when( (string) $local_tz, $ms ),
			);
		}

		return array(
			'customer' => $customer,
			'owner'    => $owner,
			'local'    => $local,
		);
	}
}
