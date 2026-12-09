<?php
/**
 * Input validation for the booking and contact routes. Same order, rules and messages as booking-server/src/validate.mjs
 * and contact.mjs. Errors are thrown as TTLB_Api_Error 400 invalid_input.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Validators return plain arrays. Attribution (source) is normalised here as well, because it arrives inside the
 * booking body.
 */
final class TTLB_Validate {

	/** Longest slot query range in days (MAX_RANGE_DAYS). */
	const MAX_RANGE_DAYS = 31;

	/** Milliseconds per day. */
	const DAY_MS = 86400000;

	/** Email rule (EMAIL_RE in validate.mjs). */
	const EMAIL_RE = '/^[^\s@<>"\',;]+@[^\s@<>"\',;]+\.[^\s@<>"\',;]+$/D';

	/** YYYY-MM-DD. */
	const DATE_RE = '/^(\d{4})-(\d{2})-(\d{2})$/D';

	/** ISO 8601 instant with a timezone designator (INSTANT_RE). */
	const INSTANT_RE = '/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})$/iD';

	/** Manage token: 43 base64url characters. */
	const TOKEN_RE = '/^[A-Za-z0-9_-]{43}$/D';

	/** Attribution per-field caps (validate.mjs). */
	const SOURCE_PATH_MAX = 200;
	const SOURCE_UTM_MAX  = 100;
	const SOURCE_PAGES_MAX = 10;
	const SOURCE_TAG_MAX  = 100;

	/** Stored attribution JSON limit, in JavaScript units. */
	const SOURCE_JSON_MAX = 900;

	/** UTM keys in output order. */
	const SOURCE_UTM_KEYS = array( 'source', 'medium', 'campaign', 'term', 'content' );

	/** Click id names that may be kept (the value itself is never read). */
	const SOURCE_CLICK_IDS = array( 'gclid', 'fbclid', 'msclkid' );

	/** @var array<string,string>|null Lowercase IANA name => canonical name. */
	private static $zones = null;

	/**
	 * Throws the Node validation error shape.
	 *
	 * @param string $message Visitor-safe text.
	 * @return TTLB_Api_Error
	 */
	public static function invalid( string $message ): TTLB_Api_Error {
		return new TTLB_Api_Error( 400, 'invalid_input', $message );
	}

	/**
	 * True when the name is an IANA zone (case-insensitive, as Intl) or a fixed offset such as +05:00 (Intl accepts those too).
	 *
	 * @param mixed $tz Candidate.
	 * @return bool
	 */
	public static function is_valid_timezone( $tz ): bool {
		return null !== self::canonical_timezone( $tz );
	}

	/**
	 * The stored form of an accepted visitor timezone, or null when Node's Intl would reject it (probed on Node 24).
	 * Accepted: a fixed offset (hours 00-23, minutes 00-59, the colon optional, "+05" allowed), an IANA name in any letter
	 * case, and a three or four letter abbreviation that ICU maps to an IANA zone (EST, PST). Offsets are stored as
	 * "+HH:MM" (-00:00 becomes +00:00). Names are stored as the IANA id, so formatting never sees a raw visitor string.
	 *
	 * @param mixed $tz Candidate.
	 * @return string|null
	 */
	public static function canonical_timezone( $tz ): ?string {
		if ( ! is_string( $tz ) || '' === $tz || TTLB_Text::js_length( $tz ) > 64 ) {
			return null;
		}
		if ( 1 === preg_match( '/^([+-])([01]\d|2[0-3])(?::?([0-5]\d))?$/', $tz, $m ) ) {
			$minutes = isset( $m[3] ) && '' !== $m[3] ? $m[3] : '00';
			$sign    = ( '00' === $m[2] && '00' === $minutes ) ? '+' : $m[1];
			return $sign . $m[2] . ':' . $minutes;
		}
		$index = self::zone_index();
		if ( isset( $index[ strtolower( $tz ) ] ) ) {
			return $index[ strtolower( $tz ) ];
		}
		if ( 1 === preg_match( '/^[A-Za-z]{3,4}$/', $tz ) && class_exists( 'IntlTimeZone' ) ) {
			$zone = IntlTimeZone::createTimeZone( strtoupper( $tz ) );
			$id   = null === $zone ? '' : (string) $zone->getID();
			if ( '' !== $id && 'Etc/Unknown' !== $id && 0 !== strpos( $id, 'Etc/' ) && 0 !== strpos( $id, 'GMT' ) ) {
				return (string) IntlTimeZone::getCanonicalID( $id );
			}
		}
		return null;
	}

	/**
	 * Index of every zone name PHP knows, lowercased.
	 *
	 * @return array<string,string>
	 */
	private static function zone_index(): array {
		if ( null === self::$zones ) {
			self::$zones = array();
			foreach ( DateTimeZone::listIdentifiers( DateTimeZone::ALL_WITH_BC ) as $name ) {
				self::$zones[ strtolower( $name ) ] = $name;
			}
		}
		return self::$zones;
	}

	/**
	 * Email rule with the 200 character limit measured in JavaScript units.
	 *
	 * @param mixed $value Candidate.
	 * @return bool
	 */
	public static function is_valid_email( $value ): bool {
		return is_string( $value ) && TTLB_Text::js_length( $value ) <= 200 && 1 === preg_match( self::EMAIL_RE, $value );
	}

	/**
	 * Parses an ISO 8601 instant the way Date.parse does in Node: lenient day roll-over, 24:00 allowed, lowercase t or z
	 * rejected. Returns epoch milliseconds.
	 *
	 * @param mixed  $value Candidate.
	 * @param string $field Field name for the message.
	 * @return int
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function parse_instant( $value, string $field = 'start' ): int {
		if ( ! is_string( $value ) || TTLB_Text::js_length( $value ) > 40 || 1 !== preg_match( self::INSTANT_RE, $value, $m ) ) {
			throw self::invalid( $field . ' must be an ISO 8601 date-time with a timezone, e.g. 2026-12-01T09:00:00Z' );
		}
		// Node's INSTANT_RE is case-insensitive and V8 Date.parse accepts lowercase t and z, so both are accepted here.
		$year   = (int) $m[1];
		$month  = (int) $m[2];
		$day    = (int) $m[3];
		$hour   = (int) $m[4];
		$minute = (int) $m[5];
		$second = isset( $m[6] ) && '' !== $m[6] ? (int) $m[6] : 0;
		$milli  = isset( $m[7] ) && '' !== $m[7] ? (int) str_pad( $m[7], 3, '0' ) : 0;
		$zone   = $m[8];
		if ( $month < 1 || $month > 12 || $day < 1 || $day > 31 || $minute > 59 || $second > 59 ) {
			throw self::invalid( $field . ' is not a valid date-time' );
		}
		if ( $hour > 24 || ( 24 === $hour && ( $minute || $second || $milli ) ) ) {
			throw self::invalid( $field . ' is not a valid date-time' );
		}
		$offset_minutes = 0;
		if ( 'Z' !== strtoupper( $zone ) ) {
			$digits = str_replace( ':', '', substr( $zone, 1 ) );
			// V8 Date.parse gives NaN for an offset of 24 h or more, or minutes of 60 or more (probed on Node 24).
			if ( (int) substr( $digits, 0, 2 ) > 23 || (int) substr( $digits, 2, 2 ) > 59 ) {
				throw self::invalid( $field . ' is not a valid date-time' );
			}
			$offset_minutes = (int) substr( $digits, 0, 2 ) * 60 + (int) substr( $digits, 2, 2 );
			if ( '-' === $zone[0] ) {
				$offset_minutes = -$offset_minutes;
			}
		}
		$seconds = gmmktime( $hour, $minute, $second, $month, $day, $year ) - $offset_minutes * 60;
		return $seconds * 1000 + $milli;
	}

	/**
	 * Parses YYYY-MM-DD as the UTC midnight of a real calendar date.
	 *
	 * @param mixed  $value Candidate.
	 * @param string $field Field name.
	 * @return int Epoch milliseconds.
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function parse_date_only( $value, string $field ): int {
		if ( ! is_string( $value ) || 1 !== preg_match( self::DATE_RE, $value, $m ) ) {
			throw self::invalid( $field . ' must be a date like 2026-12-01' );
		}
		$year  = (int) $m[1];
		$month = (int) $m[2];
		$day   = (int) $m[3];
		if ( ! checkdate( $month, $day, $year ) ) {
			throw self::invalid( $field . ' is not a real calendar date' );
		}
		return gmmktime( 0, 0, 0, $month, $day, $year ) * 1000;
	}

	/**
	 * Validates GET /slots. The end day is inclusive: the result is the exclusive end in milliseconds.
	 *
	 * @param array<string,string> $query Query values (first occurrence wins).
	 * @return array{from:int,to:int}
	 * @throws TTLB_Api_Error 400.
	 */
	public static function slots_query( array $query ): array {
		$from = self::parse_date_only( $query['from'] ?? null, 'from' );
		$to   = self::parse_date_only( $query['to'] ?? null, 'to' ) + self::DAY_MS;
		if ( $to <= $from ) {
			throw self::invalid( 'to must be on or after from' );
		}
		if ( ( $to - $from ) / self::DAY_MS > self::MAX_RANGE_DAYS ) {
			throw new TTLB_Api_Error( 400, 'range_too_large', 'The date range can be at most ' . self::MAX_RANGE_DAYS . ' days' );
		}
		return array(
			'from' => $from,
			'to'   => $to,
		);
	}

	/**
	 * JavaScript String() of a decoded JSON value, for the few places that stringify input.
	 *
	 * @param mixed $value Decoded JSON value.
	 * @return string
	 */
	public static function js_string( $value ): string {
		if ( is_string( $value ) ) {
			return $value;
		}
		if ( is_bool( $value ) ) {
			return $value ? 'true' : 'false';
		}
		if ( is_int( $value ) || is_float( $value ) ) {
			return (string) $value;
		}
		if ( is_array( $value ) ) {
			if ( array() !== $value && array_is_list( $value ) ) {
				return implode( ',', array_map( array( __CLASS__, 'js_string' ), $value ) );
			}
			return '[object Object]';
		}
		return '';
	}

	/**
	 * Honeypot: any non-blank `hp` value marks a bot.
	 *
	 * @param array<string,mixed> $body Parsed body.
	 * @return bool
	 */
	public static function is_honeypot( array $body ): bool {
		if ( ! array_key_exists( 'hp', $body ) || null === $body['hp'] ) {
			return false;
		}
		return '' !== TTLB_Text::js_trim( self::js_string( $body['hp'] ) );
	}

	/**
	 * readString in validate.mjs.
	 *
	 * @param array<string,mixed> $body     Parsed body.
	 * @param string              $field    Field name.
	 * @param int                 $min      Minimum JavaScript units (after cleaning).
	 * @param int                 $max      Maximum JavaScript units.
	 * @param bool                $optional Missing or blank is allowed (returns '').
	 * @param bool                $single   Single-line field.
	 * @return string
	 * @throws TTLB_Api_Error 400.
	 */
	public static function read_string( array $body, string $field, int $min, int $max, bool $optional = false, bool $single = false ): string {
		$raw = $body[ $field ] ?? null;
		if ( null === $raw ) {
			if ( $optional ) {
				return '';
			}
			throw self::invalid( $field . ' is required' );
		}
		if ( ! is_string( $raw ) ) {
			throw self::invalid( $field . ' must be a string' );
		}
		$value = TTLB_Text::clean_text( $raw );
		if ( $single ) {
			$value = TTLB_Text::single_line( $value );
		}
		if ( '' === $value && $optional ) {
			return '';
		}
		$length = TTLB_Text::js_length( $value );
		if ( $length < $min ) {
			throw self::invalid( $field . ' is required' );
		}
		if ( $length > $max ) {
			throw self::invalid( $field . ' must be at most ' . $max . ' characters' );
		}
		return $value;
	}

	/**
	 * Validates POST /book (validateBookInput). Attribution is normalised and omitted when empty.
	 *
	 * @param array<string,mixed> $body Parsed body.
	 * @return array<string,mixed> Keys: startMs, name, email, company, website, need, timezone, source (array|null).
	 * @throws TTLB_Api_Error 400.
	 */
	public static function book_input( array $body ): array {
		$start_ms = self::parse_instant( $body['start'] ?? null, 'start' );
		$name     = self::read_string( $body, 'name', 1, 100, false, true );
		$email    = self::read_string( $body, 'email', 1, 200, false, true );
		if ( ! self::is_valid_email( $email ) ) {
			throw self::invalid( 'email must be a valid email address' );
		}
		$company  = self::read_string( $body, 'company', 0, 150, true, true );
		$website  = self::read_string( $body, 'website', 0, 200, true, true );
		$need     = self::read_string( $body, 'need', 1, 1000 );
		$timezone = self::canonical_timezone( self::read_string( $body, 'timezone', 1, 64, false, true ) );
		if ( null === $timezone ) {
			throw self::invalid( 'timezone must be a valid IANA timezone, e.g. Europe/Berlin' );
		}
		return array(
			'startMs'  => $start_ms,
			'name'     => $name,
			'email'    => $email,
			'company'  => $company,
			'website'  => $website,
			'need'     => $need,
			'timezone' => $timezone,
			'source'   => self::normalize_source( $body['source'] ?? null ),
		);
	}

	/**
	 * Validates POST /manage.
	 *
	 * @param array<string,mixed> $body Parsed body.
	 * @return string The token (format is checked by the service, so an unknown token gives 404).
	 * @throws TTLB_Api_Error 400.
	 */
	public static function manage_input( array $body ): string {
		return self::read_string( $body, 'token', 1, 200 );
	}

	/**
	 * Validates POST /cancel.
	 *
	 * @param array<string,mixed> $body Parsed body.
	 * @return array{token:string,reason:string}
	 * @throws TTLB_Api_Error 400.
	 */
	public static function cancel_input( array $body ): array {
		$token  = self::read_string( $body, 'token', 1, 200 );
		$reason = self::read_string( $body, 'reason', 0, 500, true );
		return array(
			'token'  => $token,
			'reason' => $reason,
		);
	}

	/**
	 * Validates POST /reschedule.
	 *
	 * @param array<string,mixed> $body Parsed body.
	 * @return array{token:string,startMs:int}
	 * @throws TTLB_Api_Error 400.
	 */
	public static function reschedule_input( array $body ): array {
		$token    = self::read_string( $body, 'token', 1, 200 );
		$start_ms = self::parse_instant( $body['start'] ?? null, 'start' );
		return array(
			'token'   => $token,
			'startMs' => $start_ms,
		);
	}

	/**
	 * Checks the token format (43 base64url characters).
	 *
	 * @param string $token Token.
	 * @return bool
	 */
	public static function is_token( string $token ): bool {
		return 1 === preg_match( self::TOKEN_RE, $token );
	}

	/**
	 * Single contact field (readField in contact.mjs). Messages differ from readString on purpose: they are the contact
	 * form's own texts.
	 *
	 * @param array<string,mixed> $body     Parsed body.
	 * @param string              $field    Field name.
	 * @param int                 $min      Minimum units.
	 * @param int                 $max      Maximum units.
	 * @param bool                $required Required flag.
	 * @param bool                $single   Single-line flag.
	 * @return string
	 * @throws TTLB_Api_Error 400.
	 */
	private static function contact_field( array $body, string $field, int $min, int $max, bool $required, bool $single ): string {
		$raw = $body[ $field ] ?? null;
		if ( null === $raw ) {
			if ( $required ) {
				throw self::invalid( $field . ' is required' );
			}
			return '';
		}
		if ( ! is_string( $raw ) ) {
			throw self::invalid( $field . ' must be a string' );
		}
		$value = TTLB_Text::clean_text( $raw );
		if ( $single ) {
			$value = TTLB_Text::single_line( $value );
		}
		if ( '' === $value ) {
			if ( $required ) {
				throw self::invalid( $field . ' is required' );
			}
			return '';
		}
		$length = TTLB_Text::js_length( $value );
		if ( $length < $min ) {
			throw self::invalid( $field . ' must be at least ' . $min . ' characters' );
		}
		if ( $length > $max ) {
			throw self::invalid( $field . ' must be at most ' . $max . ' characters' );
		}
		return $value;
	}

	/**
	 * Validates POST /contact (validateContactInput).
	 *
	 * @param array<string,mixed> $body Parsed body.
	 * @return array{name:string,email:string,phone:string,company:string,message:string}
	 * @throws TTLB_Api_Error 400.
	 */
	public static function contact_input( array $body ): array {
		$name    = self::contact_field( $body, 'name', 2, 100, true, true );
		$email   = self::contact_field( $body, 'email', 0, 254, true, true );
		if ( 1 !== preg_match( self::EMAIL_RE, $email ) ) {
			throw self::invalid( 'email must be a valid email address' );
		}
		$phone   = self::contact_field( $body, 'phone', 0, 40, false, true );
		$company = self::contact_field( $body, 'company', 0, 120, false, true );
		$message = self::contact_field( $body, 'message', 10, 2000, true, false );
		if ( ( $body['consent'] ?? null ) !== true ) {
			throw self::invalid( 'consent is required' );
		}
		return array(
			'name'    => $name,
			'email'   => $email,
			'phone'   => $phone,
			'company' => $company,
			'message' => $message,
		);
	}

	/**
	 * One attribution text value: a string, control characters and line breaks removed, cut to $max code points.
	 *
	 * @param mixed $value Candidate.
	 * @param int   $max   Code points.
	 * @return string
	 */
	private static function source_text( $value, int $max ): string {
		if ( ! is_string( $value ) ) {
			return '';
		}
		$text = TTLB_Text::single_line( TTLB_Text::clean_text( $value ) );
		return TTLB_Text::clip_points( $text, $max );
	}

	/**
	 * Visitor attribution (normalizeSource). Malformed parts are dropped, never an error. Returns null when nothing is left.
	 *
	 * @param mixed $raw Decoded `source` value.
	 * @return array<string,mixed>|null
	 */
	public static function normalize_source( $raw ): ?array {
		if ( ! is_array( $raw ) || ( array() !== $raw && array_is_list( $raw ) ) ) {
			return null;
		}
		$utm_raw = ( isset( $raw['utm'] ) && is_array( $raw['utm'] ) && ! ( array() !== $raw['utm'] && array_is_list( $raw['utm'] ) ) ) ? $raw['utm'] : array();
		$utm     = array();
		foreach ( self::SOURCE_UTM_KEYS as $key ) {
			$value = self::source_text( $utm_raw[ $key ] ?? null, self::SOURCE_UTM_MAX );
			if ( '' !== $value ) {
				$utm[ $key ] = $value;
			}
		}
		$pages = array();
		if ( isset( $raw['pages'] ) && is_array( $raw['pages'] ) && ( array() === $raw['pages'] || array_is_list( $raw['pages'] ) ) ) {
			foreach ( $raw['pages'] as $page ) {
				$text = self::source_text( $page, self::SOURCE_PATH_MAX );
				if ( '' !== $text ) {
					$pages[] = $text;
				}
			}
			$pages = array_slice( $pages, 0, self::SOURCE_PAGES_MAX );
		}
		$click = isset( $raw['clickId'] ) && is_string( $raw['clickId'] ) && in_array( $raw['clickId'], self::SOURCE_CLICK_IDS, true ) ? $raw['clickId'] : '';

		$source = array(
			'landing'   => self::source_text( $raw['landing'] ?? null, self::SOURCE_PATH_MAX ),
			'referrer'  => self::source_text( $raw['referrer'] ?? null, self::SOURCE_PATH_MAX ),
			'bookFrom'  => self::source_text( $raw['bookFrom'] ?? null, self::SOURCE_PATH_MAX ),
			'from'      => self::source_text( $raw['from'] ?? null, self::SOURCE_TAG_MAX ),
			'ref'       => self::source_text( $raw['ref'] ?? null, self::SOURCE_TAG_MAX ),
			'utm'       => $utm,
			'clickId'   => $click,
			'pages'     => $pages,
		);
		$has_content = '' !== $source['landing'] || '' !== $source['referrer'] || '' !== $source['bookFrom']
			|| '' !== $source['from'] || '' !== $source['ref'] || '' !== $click || array() !== $pages || array() !== $utm;
		return $has_content ? $source : null;
	}

	/**
	 * Compact JSON of a normalised source for storage (sourceToJson). Drops the oldest pages, then utm, then the text
	 * fields, then the tags, until the JSON fits SOURCE_JSON_MAX units.
	 *
	 * @param array<string,mixed> $source Output of normalize_source().
	 * @return string
	 */
	public static function source_to_json( array $source ): string {
		$s = $source;
		$fits = static function ( array $value ): bool {
			return TTLB_Text::js_length( self::encode_source( $value ) ) <= self::SOURCE_JSON_MAX;
		};
		while ( ! $fits( $s ) && array() !== $s['pages'] ) {
			array_shift( $s['pages'] );
		}
		if ( ! $fits( $s ) ) {
			$s['utm'] = array();
		}
		if ( ! $fits( $s ) ) {
			$s['referrer'] = '';
			$s['landing']  = '';
			$s['bookFrom'] = '';
		}
		if ( ! $fits( $s ) ) {
			$s['from'] = '';
			$s['ref']  = '';
		}
		return self::encode_source( $s );
	}

	/**
	 * JSON text of a source, with the key order and escaping of JSON.stringify.
	 *
	 * @param array<string,mixed> $s Normalised source.
	 * @return string
	 */
	private static function encode_source( array $s ): string {
		$out = array(
			'landing'  => $s['landing'],
			'referrer' => $s['referrer'],
			'bookFrom' => $s['bookFrom'],
			'from'     => $s['from'],
			'ref'      => $s['ref'],
			'utm'      => (object) $s['utm'],
			'clickId'  => $s['clickId'],
			'pages'    => array_values( $s['pages'] ),
		);
		return (string) json_encode( $out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS );
	}

	/**
	 * Reads a stored source (JSON text). Anything invalid gives null, so old or damaged rows still load.
	 *
	 * @param mixed $raw Stored value.
	 * @return array<string,mixed>|null
	 */
	public static function parse_stored_source( $raw ): ?array {
		$value = $raw;
		if ( is_string( $raw ) ) {
			$value = json_decode( $raw, true );
			if ( null === $value && 'null' !== strtolower( trim( $raw ) ) ) {
				return null;
			}
		}
		return self::normalize_source( $value );
	}
}
