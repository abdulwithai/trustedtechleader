<?php
/**
 * CRM leads: the rules of booking-server/src/crm/store.mjs, kept in ttlb_leads (one row per lead) and ttlb_lead_events
 * (the timeline). Every statement is prepared. Writes run in a transaction with the lead row locked, which replaces the
 * Node write queue.
 *
 * Errors are TTLB_Api_Error with the Node codes: 400 invalid_input (ValidationError), 404 not_found, 409 duplicate.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Lead rules and storage. Summaries (no timeline) are arrays with the same keys as the Node JSON.
 */
final class TTLB_Leads {

	/** Lead statuses, in pipeline order. */
	const STATUSES = array( 'new', 'contacted', 'qualified', 'proposal', 'won', 'lost' );

	/** Timeline types. recordEvent rejects any other type. */
	const TIMELINE_TYPES = array(
		'created',
		'booking.booked',
		'booking.rescheduled',
		'booking.cancelled',
		'contact.message',
		'note',
		'status',
		'edit',
		'form.submitted',
		'chat.started',
		'chat.message',
		'campaign.email',
		'campaign.unsubscribed',
	);

	/** Event types that may create a lead when none exists for the email. Other types for an unknown email record nothing. */
	const LEAD_CREATING_TYPES = array( 'booking.booked', 'contact.message', 'form.submitted', 'chat.started' );

	/** Timeline entries kept per lead. The oldest are dropped. */
	const TIMELINE_MAX = 500;

	/** Attribution and event data: stored only when the JSON form is at most this many bytes. */
	const SOURCE_JSON_MAX = 2048;

	/** Field limits, in characters. */
	const LIMITS = array(
		'name'    => 200,
		'email'   => 254,
		'company' => 200,
		'website' => 300,
		'phone'   => 50,
		'note'    => 5000,
		'tag'     => 40,
		'tags'    => 20,
		'query'   => 200,
	);

	/** Sort keys accepted by list(). */
	const SORTS = array( 'updated', 'created', 'name', 'nextFollowUp', 'value' );

	/** Fields a PATCH may change, in the order their timeline text lists them. */
	const EDITABLE = array( 'name', 'email', 'phone', 'company', 'website', 'status', 'tags', 'value', 'nextFollowUp' );

	/** Field names in timeline text where the key is not the words to show. */
	const EDIT_LABELS = array( 'nextFollowUp' => 'next follow-up' );

	/** Columns of the CSV export, in order: [key, header]. */
	const CSV_COLUMNS = array(
		array( 'id', 'id' ),
		array( 'name', 'name' ),
		array( 'email', 'email' ),
		array( 'phone', 'phone' ),
		array( 'company', 'company' ),
		array( 'website', 'website' ),
		array( 'status', 'status' ),
		array( 'tags', 'tags' ),
		array( 'value', 'value' ),
		array( 'nextFollowUp', 'nextFollowUp' ),
		array( 'firstSource', 'firstSource' ),
		array( 'lastSource', 'lastSource' ),
		array( 'createdAt', 'createdAt' ),
		array( 'updatedAt', 'updatedAt' ),
		array( 'lastActivityAt', 'lastActivityAt' ),
	);

	/** Control characters, as store.mjs CONTROL_RE. */
	const CONTROL_RE = '/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/';

	/** Email rule, as store.mjs EMAIL_RE. D: "$" matches only at the very end. */
	const EMAIL_RE = '/^[^\s@<>"\',;]+@[^\s@<>"\',;]+\.[^\s@<>"\',;]+$/uD';

	/** YYYY-MM-DD follow-up dates. */
	const DATE_ONLY_RE = '/^\d{4}-\d{2}-\d{2}$/D';

	/** Attribution click ids, as validate.mjs. */
	const SOURCE_CLICK_IDS = array( 'gclid', 'fbclid', 'msclkid' );

	/** Test seam: a callable returning milliseconds since the epoch, or null for the real clock. */
	private static $clock = null;

	/** Test seam: a callable returning a UUID, or null for TTLB_Util::id(). */
	private static $uuid = null;

	/**
	 * Replaces the clock and the id generator (tests only).
	 *
	 * @param callable|null $clock Returns int milliseconds, or null.
	 * @param callable|null $uuid  Returns a string id, or null.
	 * @return void
	 */
	public static function set_seams( ?callable $clock, ?callable $uuid ): void {
		self::$clock = $clock;
		self::$uuid  = $uuid;
	}

	/**
	 * Current time in milliseconds.
	 *
	 * @return int
	 */
	public static function now_ms(): int {
		return null === self::$clock ? (int) floor( microtime( true ) * 1000 ) : (int) call_user_func( self::$clock );
	}

	/**
	 * A new id (UUID v4).
	 *
	 * @return string
	 */
	public static function new_id(): string {
		return null === self::$uuid ? TTLB_Util::id() : (string) call_user_func( self::$uuid );
	}

	/**
	 * Millisecond timestamp as the API shows it: 2026-12-01T10:00:00.000Z.
	 *
	 * @param int $ms Milliseconds since the epoch.
	 * @return string
	 */
	public static function iso( int $ms ): string {
		return gmdate( 'Y-m-d\TH:i:s', intdiv( $ms, 1000 ) ) . sprintf( '.%03dZ', $ms % 1000 );
	}

	/**
	 * Milliseconds as stored in a DATETIME(3) column (UTC).
	 *
	 * @param int $ms Milliseconds since the epoch.
	 * @return string
	 */
	public static function db_time( int $ms ): string {
		return gmdate( 'Y-m-d H:i:s', intdiv( $ms, 1000 ) ) . sprintf( '.%03d', $ms % 1000 );
	}

	/**
	 * DATETIME(3) value from the database, as the API shows it.
	 *
	 * @param string $db Value such as 2026-12-01 10:00:00.000.
	 * @return string
	 */
	public static function from_db( string $db ): string {
		$ms = strlen( $db ) >= 23 ? substr( $db, 20, 3 ) : '000';
		return str_replace( ' ', 'T', substr( $db, 0, 19 ) ) . '.' . $ms . 'Z';
	}

	/**
	 * Parses an instant (ISO string, or a number of milliseconds) to milliseconds. Null when it cannot be parsed.
	 *
	 * @param mixed $value Input.
	 * @return int|null
	 */
	public static function parse_ms( $value ): ?int {
		if ( is_int( $value ) || is_float( $value ) ) {
			return (int) $value;
		}
		if ( ! is_string( $value ) || '' === trim( $value ) ) {
			return null;
		}
		try {
			$date = new DateTimeImmutable( trim( $value ), new DateTimeZone( 'UTC' ) );
		} catch ( Exception $e ) {
			return null;
		}
		return $date->getTimestamp() * 1000 + intdiv( (int) $date->format( 'u' ), 1000 );
	}

	/* ------------------------------------------------------------------ validation */

	/**
	 * Cleans text as store.mjs text(): strips control characters, clamps to $max characters. Single-line values lose
	 * line breaks and repeated blanks. Null is ''. Other non-text values are refused.
	 *
	 * @param string $field     Field name for the message.
	 * @param mixed  $value     Input.
	 * @param int    $max       Maximum characters.
	 * @param bool   $multiline Keep line breaks.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input when the value is not text.
	 */
	public static function text( string $field, $value, int $max, bool $multiline = false ): string {
		if ( null === $value ) {
			return '';
		}
		if ( ! is_string( $value ) && ! is_int( $value ) && ! is_float( $value ) ) {
			throw self::invalid( $field . ' must be text' );
		}
		$out = (string) preg_replace( self::CONTROL_RE, '', (string) $value );
		if ( $multiline ) {
			$out = trim( $out );
		} else {
			$out = trim( (string) preg_replace( '/ {2,}/', ' ', (string) preg_replace( '/[\r\n\t]+/', ' ', $out ) ) );
		}
		if ( mb_strlen( $out, 'UTF-8' ) > $max ) {
			$out = trim( mb_substr( $out, 0, $max, 'UTF-8' ) );
		}
		return $out;
	}

	/**
	 * Email: single-line text, then the rule. Returns the email as given (case kept).
	 *
	 * @param mixed $value Input.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_email( $value ): string {
		$email = self::text( 'email', $value, self::LIMITS['email'] );
		if ( 1 !== preg_match( self::EMAIL_RE, $email ) ) {
			throw self::invalid( 'email must be a valid email address' );
		}
		return $email;
	}

	/**
	 * Tags: a list or a comma-separated string. Each tag is single-line text, at most 40 characters. Duplicates (case-
	 * insensitive) are dropped, at most 20 are kept, and at most 200 input items are read.
	 *
	 * @param mixed $value Input.
	 * @return string[]
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_tags( $value ): array {
		if ( null === $value || '' === $value ) {
			return array();
		}
		if ( is_array( $value ) && ( array() === $value || array_is_list( $value ) ) ) {
			$list = $value;
		} elseif ( is_string( $value ) ) {
			$list = explode( ',', $value );
		} else {
			throw self::invalid( 'tags must be a list' );
		}
		$out  = array();
		$seen = array();
		foreach ( array_slice( array_values( $list ), 0, 200 ) as $raw ) {
			if ( ! is_string( $raw ) ) {
				throw self::invalid( 'tags must be text' );
			}
			$tag = self::text( 'tag', $raw, self::LIMITS['tag'] );
			if ( '' === $tag ) {
				continue;
			}
			$key = mb_strtolower( $tag, 'UTF-8' );
			if ( isset( $seen[ $key ] ) ) {
				continue;
			}
			$seen[ $key ] = true;
			$out[]        = $tag;
			if ( count( $out ) >= self::LIMITS['tags'] ) {
				break;
			}
		}
		return $out;
	}

	/**
	 * Deal value: null, a number, or numeric text, from 0 to 1e12, rounded to cents.
	 *
	 * @param mixed $value Input.
	 * @return float|null
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_value( $value ): ?float {
		if ( null === $value ) {
			return null;
		}
		if ( is_string( $value ) ) {
			$trimmed = trim( $value );
			if ( '' === $trimmed ) {
				return null;
			}
			$number = is_numeric( $trimmed ) ? (float) $trimmed : NAN;
		} elseif ( is_int( $value ) || is_float( $value ) ) {
			$number = (float) $value;
		} else {
			$number = NAN;
		}
		if ( ! is_finite( $number ) || $number < 0 || $number > 1e12 ) {
			throw self::invalid( 'value must be a number from 0 to 1000000000000' );
		}
		return round( $number * 100 ) / 100;
	}

	/**
	 * Follow-up date: YYYY-MM-DD (kept as given) or any parsable instant (stored as ISO).
	 *
	 * @param mixed $value Input.
	 * @return string|null
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_follow_up( $value ): ?string {
		if ( null === $value || '' === $value ) {
			return null;
		}
		$raw = self::text( 'nextFollowUp', $value, 40 );
		if ( 1 === preg_match( self::DATE_ONLY_RE, $raw ) ) {
			$parts = array_map( 'intval', explode( '-', $raw ) );
			if ( ! checkdate( $parts[1], $parts[2], $parts[0] ) ) {
				throw self::invalid( 'nextFollowUp must be a valid date' );
			}
			return $raw;
		}
		$ms = self::parse_ms( $raw );
		if ( null === $ms ) {
			throw self::invalid( 'nextFollowUp must be a valid date' );
		}
		return self::iso( $ms );
	}

	/**
	 * Status: one of STATUSES.
	 *
	 * @param mixed $value Input.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_status( $value ): string {
		if ( ! is_string( $value ) || ! in_array( $value, self::STATUSES, true ) ) {
			throw self::invalid( 'status must be one of: ' . implode( ', ', self::STATUSES ) );
		}
		return $value;
	}

	/**
	 * Attribution object as validate.mjs normalizeSource reads it. Only the known keys are kept, each clipped; malformed
	 * parts are dropped silently. Null when nothing is left.
	 *
	 * @param mixed $raw Input.
	 * @return array<string,mixed>|null
	 */
	public static function normalize_source( $raw ): ?array {
		if ( ! is_array( $raw ) || ( array() !== $raw && array_is_list( $raw ) ) ) {
			return null;
		}
		$utm_raw = ( isset( $raw['utm'] ) && is_array( $raw['utm'] ) && ! array_is_list( $raw['utm'] ) ) ? $raw['utm'] : array();
		$utm     = array();
		foreach ( array( 'source', 'medium', 'campaign', 'term', 'content' ) as $key ) {
			$value = self::source_text( $utm_raw[ $key ] ?? null, 100 );
			if ( '' !== $value ) {
				$utm[ $key ] = $value;
			}
		}
		$pages = array();
		if ( isset( $raw['pages'] ) && is_array( $raw['pages'] ) && array_is_list( $raw['pages'] ) ) {
			foreach ( array_slice( $raw['pages'], 0, 10 ) as $page ) {
				$text = self::source_text( $page, 200 );
				if ( '' !== $text ) {
					$pages[] = $text;
				}
			}
		}
		$click = isset( $raw['clickId'] ) && is_string( $raw['clickId'] ) && in_array( $raw['clickId'], self::SOURCE_CLICK_IDS, true ) ? $raw['clickId'] : '';
		$source = array(
			'landing'  => self::source_text( $raw['landing'] ?? null, 200 ),
			'referrer' => self::source_text( $raw['referrer'] ?? null, 200 ),
			'bookFrom' => self::source_text( $raw['bookFrom'] ?? null, 200 ),
			'from'     => self::source_text( $raw['from'] ?? null, 100 ),
			'ref'      => self::source_text( $raw['ref'] ?? null, 100 ),
			'utm'      => $utm,
			'clickId'  => $click,
			'pages'    => $pages,
		);
		$has = '' !== $source['landing'] || '' !== $source['referrer'] || '' !== $source['bookFrom'] || '' !== $source['from']
			|| '' !== $source['ref'] || '' !== $click || array() !== $pages || array() !== $utm;
		return $has ? $source : null;
	}

	/**
	 * Single-line clipped text for attribution (non-strings give '').
	 *
	 * @param mixed $value Input.
	 * @param int   $max   Characters.
	 * @return string
	 */
	private static function source_text( $value, int $max ): string {
		if ( ! is_string( $value ) ) {
			return '';
		}
		$text = trim( (string) preg_replace( '/ {2,}/', ' ', (string) preg_replace( '/[\r\n\t]+/', ' ', (string) preg_replace( self::CONTROL_RE, '', $value ) ) ) );
		return mb_substr( $text, 0, $max, 'UTF-8' );
	}

	/**
	 * Keeps a value only when its JSON form is at most SOURCE_JSON_MAX bytes. Lists are refused, as in capJson.
	 *
	 * @param mixed $value Input.
	 * @return array<mixed>|null
	 */
	public static function cap_json( $value ): ?array {
		if ( ! is_array( $value ) || ( array() !== $value && array_is_list( $value ) ) ) {
			return null;
		}
		$json = json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
		if ( false === $json || strlen( $json ) > self::SOURCE_JSON_MAX ) {
			return null;
		}
		return json_decode( $json, true );
	}

	/* ------------------------------------------------------------------ reads */

	/**
	 * Lead summaries (no timeline), filtered and sorted. Default sort: updatedAt, newest first.
	 *
	 * @param array{q?:?string,status?:?string,tag?:?string,sort?:?string} $opts Filters.
	 * @return array<int,array<string,mixed>>
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function list( array $opts = array() ): array {
		$needle = mb_strtolower( self::text( 'q', $opts['q'] ?? null, self::LIMITS['query'] ), 'UTF-8' );
		$status = $opts['status'] ?? null;
		if ( null !== $status && '' !== $status && ! in_array( $status, self::STATUSES, true ) ) {
			throw self::invalid( 'status must be one of: ' . implode( ', ', self::STATUSES ) );
		}
		$sort = $opts['sort'] ?? null;
		$sort = null === $sort || '' === $sort ? 'updated' : $sort;
		if ( ! in_array( $sort, self::SORTS, true ) ) {
			throw self::invalid( 'sort must be one of: ' . implode( ', ', self::SORTS ) );
		}
		$tag_key = '';
		if ( isset( $opts['tag'] ) && '' !== $opts['tag'] ) {
			$tag_key = mb_strtolower( self::text( 'tag', $opts['tag'], self::LIMITS['tag'] ), 'UTF-8' );
		}

		$rows = array();
		foreach ( self::all_summaries() as $lead ) {
			if ( $status && $lead['status'] !== $status ) {
				continue;
			}
			if ( '' !== $tag_key && ! self::has_tag( $lead['tags'], $tag_key ) ) {
				continue;
			}
			if ( '' !== $needle ) {
				$haystack = array_merge( array( $lead['name'], $lead['email'], $lead['company'] ), $lead['tags'] );
				$found    = false;
				foreach ( $haystack as $value ) {
					if ( false !== mb_strpos( mb_strtolower( (string) $value, 'UTF-8' ), $needle, 0, 'UTF-8' ) ) {
						$found = true;
						break;
					}
				}
				if ( ! $found ) {
					continue;
				}
			}
			$rows[] = $lead;
		}
		usort( $rows, self::sorter( $sort ) );
		return $rows;
	}

	/**
	 * @param string[] $tags    Lead tags.
	 * @param string   $key     Lower-case tag to find.
	 * @return bool
	 */
	private static function has_tag( array $tags, string $key ): bool {
		foreach ( $tags as $tag ) {
			if ( mb_strtolower( $tag, 'UTF-8' ) === $key ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Comparison for a sort key. Nulls go last (follow-up dates and values), as in store.mjs.
	 *
	 * @param string $sort Sort key.
	 * @return callable
	 */
	private static function sorter( string $sort ): callable {
		return static function ( array $a, array $b ) use ( $sort ): int {
			switch ( $sort ) {
				case 'created':
					return strcmp( $b['createdAt'], $a['createdAt'] );
				case 'name':
					return strcmp( mb_strtolower( $a['name'], 'UTF-8' ), mb_strtolower( $b['name'], 'UTF-8' ) );
				case 'nextFollowUp':
					if ( null === $a['nextFollowUp'] || null === $b['nextFollowUp'] ) {
						return ( null === $a['nextFollowUp'] ? 1 : 0 ) <=> ( null === $b['nextFollowUp'] ? 1 : 0 );
					}
					return strcmp( $a['nextFollowUp'], $b['nextFollowUp'] );
				case 'value':
					if ( null === $a['value'] || null === $b['value'] ) {
						return ( null === $a['value'] ? 1 : 0 ) <=> ( null === $b['value'] ? 1 : 0 );
					}
					return $b['value'] <=> $a['value'];
				default:
					return strcmp( $b['updatedAt'], $a['updatedAt'] );
			}
		};
	}

	/**
	 * Every lead summary, with lastActivityAt (the newest timeline entry, or updatedAt when there is none).
	 *
	 * @return array<int,array<string,mixed>>
	 */
	private static function all_summaries(): array {
		global $wpdb;
		$leads  = TTLB_Db::table( 'leads' );
		$events = TTLB_Db::table( 'lead_events' );
		$sql    = "SELECT l.*, (SELECT e.at FROM {$events} e WHERE e.lead_id = l.id ORDER BY e.seq DESC LIMIT 1) AS last_at FROM {$leads} l";
		$rows   = $wpdb->get_results( $sql, ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names come from TTLB_Db::table(), no user input.
		return array_map( array( __CLASS__, 'summary_from_row' ), is_array( $rows ) ? $rows : array() );
	}

	/**
	 * One lead with its full timeline.
	 *
	 * @param string $id Lead id.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 404 not_found.
	 */
	public static function get( string $id ): array {
		global $wpdb;
		$table = TTLB_Db::table( 'leads' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT l.*, NULL AS last_at FROM {$table} l WHERE l.id = %s", $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		if ( ! is_array( $row ) ) {
			throw self::not_found();
		}
		$lead             = self::summary_from_row( $row );
		$lead['timeline'] = self::timeline( $id );
		return $lead;
	}

	/**
	 * Lead count per status, plus total.
	 *
	 * @return array<string,int>
	 */
	public static function counts(): array {
		global $wpdb;
		$table = TTLB_Db::table( 'leads' );
		$rows  = $wpdb->get_results( "SELECT status, COUNT(*) AS n FROM {$table} GROUP BY status", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
		$out   = array( 'total' => 0 );
		foreach ( self::STATUSES as $status ) {
			$out[ $status ] = 0;
		}
		foreach ( is_array( $rows ) ? $rows : array() as $row ) {
			$out[ $row['status'] ] = (int) $row['n'];
			$out['total']         += (int) $row['n'];
		}
		return $out;
	}

	/**
	 * CSV of every lead in list order (updatedAt, newest first). RFC 4180, formula-safe cells, CRLF.
	 *
	 * @return string
	 */
	public static function to_csv(): string {
		$header = array_map( static fn( $c ) => $c[1], self::CSV_COLUMNS );
		$rows   = array();
		foreach ( self::list() as $lead ) {
			$row = array();
			foreach ( self::CSV_COLUMNS as $column ) {
				$key   = $column[0];
				$row[] = 'tags' === $key ? implode( '; ', $lead['tags'] ) : $lead[ $key ];
			}
			$rows[] = $row;
		}
		return TTLB_Csv::document( $header, $rows );
	}

	/**
	 * Timeline entries of one lead, oldest first.
	 *
	 * @param string $lead_id Lead id.
	 * @return array<int,array<string,mixed>>
	 */
	public static function timeline( string $lead_id ): array {
		global $wpdb;
		$table = TTLB_Db::table( 'lead_events' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, at, type, text, data FROM {$table} WHERE lead_id = %s ORDER BY seq ASC", $lead_id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		$out   = array();
		foreach ( is_array( $rows ) ? $rows : array() as $row ) {
			$item = array(
				'id'   => $row['id'],
				'at'   => self::from_db( $row['at'] ),
				'type' => $row['type'],
				'text' => $row['text'],
			);
			if ( null !== $row['data'] && '' !== $row['data'] ) {
				$item['data'] = json_decode( $row['data'], true );
			}
			$out[] = $item;
		}
		return $out;
	}

	/* ------------------------------------------------------------------ writes */

	/**
	 * Manual lead. A duplicate email (case-insensitive) is 409 duplicate.
	 *
	 * @param array<string,mixed> $input Fields: name, email, phone, company, website, status, tags, value, nextFollowUp.
	 * @param array<string,mixed> $opts  Optional, all default: event_text (text of the created entry, default "Added
	 *                                   manually"), source (attribution object, see normalize_source), note (one 'note'
	 *                                   timeline entry written in the same transaction). Nothing here sends mail or fires
	 *                                   a hook.
	 * @return array<string,mixed> The new lead with its timeline.
	 * @throws TTLB_Api_Error 400, 409, 500.
	 */
	public static function create( array $input, array $opts = array() ): array {
		$data = array(
			'name'         => self::normalize_name( $input['name'] ?? null ),
			'email'        => self::normalize_email( $input['email'] ?? null ),
			'phone'        => self::text( 'phone', $input['phone'] ?? null, self::LIMITS['phone'] ),
			'company'      => self::text( 'company', $input['company'] ?? null, self::LIMITS['company'] ),
			'website'      => self::text( 'website', $input['website'] ?? null, self::LIMITS['website'] ),
			'status'       => array_key_exists( 'status', $input ) ? self::normalize_status( $input['status'] ) : 'new',
			'tags'         => self::normalize_tags( $input['tags'] ?? null ),
			'value'        => self::normalize_value( $input['value'] ?? null ),
			'nextFollowUp' => self::normalize_follow_up( $input['nextFollowUp'] ?? null ),
		);
		$source               = isset( $opts['source'] ) && is_array( $opts['source'] ) ? self::cap_json( $opts['source'] ) : null;
		$data['firstSource']  = $source;
		$data['lastSource']   = $source;
		$event_text           = isset( $opts['event_text'] ) && is_string( $opts['event_text'] ) && '' !== $opts['event_text'] ? $opts['event_text'] : 'Added manually';
		$note                 = isset( $opts['note'] ) && is_string( $opts['note'] ) ? self::text( 'note', $opts['note'], self::LIMITS['note'], true ) : '';
		global $wpdb;
		$leads = TTLB_Db::table( 'leads' );
		$now   = self::now_ms();
		$id    = self::new_id();
		self::begin();
		try {
			if ( self::email_taken( mb_strtolower( $data['email'], 'UTF-8' ), null ) ) {
				throw self::duplicate();
			}
			$row = self::lead_row( $id, $data, $now );
			if ( false === $wpdb->insert( $leads, $row ) ) {
				throw self::insert_failed();
			}
			self::insert_event( $id, $now, 'created', $event_text, null );
			if ( '' !== $note ) {
				self::insert_event( $id, $now, 'note', $note, null );
			}
			self::commit();
		} catch ( Throwable $e ) {
			self::rollback();
			throw $e;
		}
		return self::get( $id );
	}

	/**
	 * Patches the whitelisted fields. Records a status entry and an edit entry. Unchanged values write nothing.
	 *
	 * @param string              $id    Lead id.
	 * @param array<string,mixed> $patch Fields to change. Keys not listed in EDITABLE are ignored.
	 * @return array<string,mixed> The lead with its timeline.
	 * @throws TTLB_Api_Error 400, 404, 409.
	 */
	public static function update( string $id, array $patch ): array {
		$changes = array();
		foreach ( self::EDITABLE as $key ) {
			if ( array_key_exists( $key, $patch ) ) {
				$changes[ $key ] = self::normalize_field( $key, $patch[ $key ] );
			}
		}
		global $wpdb;
		$leads = TTLB_Db::table( 'leads' );
		self::begin();
		try {
			$current = self::locked_row( $id );
			if ( array_key_exists( 'email', $changes ) && self::email_taken( mb_strtolower( (string) $changes['email'], 'UTF-8' ), $id ) ) {
				throw self::duplicate();
			}
			$now     = self::now_ms();
			$before  = self::summary_from_row( $current );
			$set     = array();
			$changed = array();
			foreach ( $changes as $key => $next ) {
				$prev = $before[ $key ] ?? null;
				if ( json_encode( $prev ) === json_encode( $next ) ) {
					continue;
				}
				$set[ $key ] = $next;
				$changed[]   = $key;
			}
			if ( array() === $changed ) {
				self::commit();
				return self::get( $id );
			}
			$columns = array();
			foreach ( $set as $key => $next ) {
				$columns[ self::column( $key ) ] = self::to_column( $key, $next );
			}
			if ( array_key_exists( 'email', $set ) ) {
				$columns['email_lower'] = mb_strtolower( (string) $set['email'], 'UTF-8' );
			}
			$columns['updated_at'] = self::db_time( $now );
			if ( false === $wpdb->update( $leads, $columns, array( 'id' => $id ) ) ) {
				throw self::insert_failed();
			}

			if ( in_array( 'status', $changed, true ) ) {
				self::insert_event( $id, $now, 'status', 'Status changed from ' . $before['status'] . ' to ' . $set['status'], null );
			}
			$others = array();
			foreach ( $changed as $key ) {
				if ( 'status' !== $key ) {
					$others[] = self::EDIT_LABELS[ $key ] ?? $key;
				}
			}
			if ( array() !== $others ) {
				self::insert_event( $id, $now, 'edit', 'Edited ' . implode( ', ', $others ), null );
			}
			self::prune_timeline( $id );
			self::commit();
		} catch ( Throwable $e ) {
			self::rollback();
			throw $e;
		}
		return self::get( $id );
	}

	/**
	 * Appends a note. Empty text after cleaning is refused.
	 *
	 * @param string $id   Lead id.
	 * @param mixed  $text Note text (up to 5000 characters, line breaks kept).
	 * @return array<string,mixed> The lead with its timeline.
	 * @throws TTLB_Api_Error 400, 404.
	 */
	public static function add_note( string $id, $text ): array {
		$note = self::text( 'note', $text, self::LIMITS['note'], true );
		if ( '' === $note ) {
			throw self::invalid( 'Note text is required' );
		}
		self::begin();
		try {
			self::locked_row( $id );
			$now = self::now_ms();
			self::insert_event( $id, $now, 'note', $note, null );
			self::touch( $id, $now );
			self::prune_timeline( $id );
			self::commit();
		} catch ( Throwable $e ) {
			self::rollback();
			throw $e;
		}
		return self::get( $id );
	}

	/**
	 * Deletes a lead and its timeline.
	 *
	 * @param string $id Lead id.
	 * @return void
	 * @throws TTLB_Api_Error 404 not_found.
	 */
	public static function remove( string $id ): void {
		global $wpdb;
		self::begin();
		try {
			self::locked_row( $id );
			if ( false === $wpdb->delete( TTLB_Db::table( 'lead_events' ), array( 'lead_id' => $id ) ) || false === $wpdb->delete( TTLB_Db::table( 'leads' ), array( 'id' => $id ) ) ) {
				throw self::write_failed();
			}
			self::commit();
		} catch ( Throwable $e ) {
			self::rollback();
			throw $e;
		}
	}

	/**
	 * Upserts by email from an event (see record_event_once). One retry when a concurrent request inserted the same email
	 * between the lookup and the insert; the second attempt then finds the row and updates it.
	 *
	 * @param array<string,mixed> $input Event.
	 * @return array<string,mixed>|null
	 */
	public static function record_event( array $input ): ?array {
		try {
			return self::record_event_once( $input );
		} catch ( TTLB_Api_Error $e ) {
			if ( 409 !== $e->status ) {
				throw $e;
			}
			return self::record_event_once( $input );
		}
	}

	/**
	 * Upserts by email from an event (booking, contact, form, chat, campaign). Creates the lead (status new) only for the
	 * types in LEAD_CREATING_TYPES. Other events for an unknown email record nothing and return null, so a deleted lead
	 * never comes back. For a known lead: fills only empty name, phone, company and website, updates lastSource (and
	 * firstSource when it was empty), appends the timeline entry, and never changes the status.
	 *
	 * @param array<string,mixed> $input Keys: email, type (required); name, company, website, phone, source (object),
	 *                                   text, data (object), at (ISO string or milliseconds).
	 * @return array<string,mixed>|null The lead with its timeline, or null when nothing was recorded.
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	private static function record_event_once( array $input ): ?array {
		$email = self::normalize_email( $input['email'] ?? null );
		$type  = $input['type'] ?? null;
		if ( ! is_string( $type ) || ! in_array( $type, self::TIMELINE_TYPES, true ) ) {
			throw self::invalid( 'Unknown timeline type' );
		}
		$email_lower = mb_strtolower( $email, 'UTF-8' );
		$incoming    = array(
			'name'    => self::text( 'name', $input['name'] ?? null, self::LIMITS['name'] ),
			'phone'   => self::text( 'phone', $input['phone'] ?? null, self::LIMITS['phone'] ),
			'company' => self::text( 'company', $input['company'] ?? null, self::LIMITS['company'] ),
			'website' => self::text( 'website', $input['website'] ?? null, self::LIMITS['website'] ),
		);
		$source     = self::cap_json_or_null( $input['source'] ?? null );
		$event_text = self::text( 'text', $input['text'] ?? null, self::LIMITS['note'], true );
		$data       = self::cap_json_or_null( $input['data'] ?? null );

		global $wpdb;
		$leads = TTLB_Db::table( 'leads' );
		self::begin();
		try {
			$now = self::now_ms();
			$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . $leads . ' WHERE email_lower = %s FOR UPDATE', $email_lower ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
			if ( ! is_array( $row ) ) {
				if ( ! in_array( $type, self::LEAD_CREATING_TYPES, true ) ) {
					self::commit();
					return null;
				}
				$id   = self::new_id();
				$data_row = array(
					'name'         => '' !== $incoming['name'] ? $incoming['name'] : $email,
					'email'        => $email,
					'phone'        => $incoming['phone'],
					'company'      => $incoming['company'],
					'website'      => $incoming['website'],
					'status'       => 'new',
					'tags'         => array(),
					'value'        => null,
					'nextFollowUp' => null,
					'firstSource'  => $source,
					'lastSource'   => $source,
				);
				if ( false === $wpdb->insert( $leads, self::lead_row( $id, $data_row, $now ) ) ) {
					throw self::insert_failed();
				}
				self::insert_event( $id, $now, 'created', 'Created automatically', null );
			} else {
				$id     = $row['id'];
				$fill   = array();
				foreach ( array( 'name', 'phone', 'company', 'website' ) as $key ) {
					if ( '' === (string) $row[ $key ] && '' !== $incoming[ $key ] ) {
						$fill[ self::column( $key ) ] = $incoming[ $key ];
					}
				}
				if ( null !== $source ) {
					$fill['last_source'] = self::json( $source );
					if ( null === $row['first_source'] || '' === $row['first_source'] ) {
						$fill['first_source'] = self::json( $source );
					}
				}
				if ( array() !== $fill ) {
					if ( false === $wpdb->update( $leads, $fill, array( 'id' => $id ) ) ) {
						throw self::insert_failed();
					}
				}
			}
			$at = self::parse_ms( $input['at'] ?? null ) ?? $now;
			self::insert_event( $id, $at, $type, $event_text, $data );
			self::touch( $id, $now );
			self::prune_timeline( $id );
			self::commit();
		} catch ( Throwable $e ) {
			self::rollback();
			throw $e;
		}
		return self::get( $id );
	}

	/* ------------------------------------------------------------------ helpers */

	/**
	 * Value of one editable field after its normalizer.
	 *
	 * @param string $key   Field name.
	 * @param mixed  $value Input.
	 * @return mixed
	 */
	private static function normalize_field( string $key, $value ) {
		switch ( $key ) {
			case 'name':
				return self::normalize_name( $value );
			case 'email':
				return self::normalize_email( $value );
			case 'phone':
				return self::text( 'phone', $value, self::LIMITS['phone'] );
			case 'company':
				return self::text( 'company', $value, self::LIMITS['company'] );
			case 'website':
				return self::text( 'website', $value, self::LIMITS['website'] );
			case 'status':
				return self::normalize_status( $value );
			case 'tags':
				return self::normalize_tags( $value );
			case 'value':
				return self::normalize_value( $value );
			default:
				return self::normalize_follow_up( $value );
		}
	}

	/**
	 * @param mixed $value Input.
	 * @return string
	 * @throws TTLB_Api_Error 400 when empty.
	 */
	private static function normalize_name( $value ): string {
		$name = self::text( 'name', $value, self::LIMITS['name'] );
		if ( '' === $name ) {
			throw self::invalid( 'name is required' );
		}
		return $name;
	}

	/**
	 * Database column for a field name.
	 *
	 * @param string $key Field name (camelCase).
	 * @return string
	 */
	private static function column( string $key ): string {
		$map = array(
			'nextFollowUp' => 'next_follow_up',
			'firstSource'  => 'first_source',
			'lastSource'   => 'last_source',
		);
		return $map[ $key ] ?? $key;
	}

	/**
	 * Value for a column: tags and sources as JSON; value as a decimal; empty text stays empty.
	 *
	 * @param string $key   Field name.
	 * @param mixed  $value Normalized value.
	 * @return mixed
	 */
	private static function to_column( string $key, $value ) {
		if ( 'tags' === $key ) {
			return self::json( array_values( $value ) );
		}
		return $value;
	}

	/**
	 * Full row for an insert.
	 *
	 * @param string              $id   Lead id.
	 * @param array<string,mixed> $data Normalized fields.
	 * @param int                 $now  Milliseconds.
	 * @return array<string,mixed>
	 */
	private static function lead_row( string $id, array $data, int $now ): array {
		return array(
			'id'              => $id,
			'name'            => $data['name'],
			'email'           => $data['email'],
			'email_lower'     => mb_strtolower( $data['email'], 'UTF-8' ),
			'phone'           => $data['phone'],
			'company'         => $data['company'],
			'website'         => $data['website'],
			'status'          => $data['status'],
			'tags'            => self::json( array_values( $data['tags'] ) ),
			'value'           => $data['value'],
			'next_follow_up'  => $data['nextFollowUp'],
			'first_source'    => null === ( $data['firstSource'] ?? null ) ? null : self::json( $data['firstSource'] ),
			'last_source'     => null === ( $data['lastSource'] ?? null ) ? null : self::json( $data['lastSource'] ),
			'created_at'      => self::db_time( $now ),
			'updated_at'      => self::db_time( $now ),
		);
	}

	/**
	 * Inserts one timeline entry.
	 *
	 * @param string      $lead_id Lead id.
	 * @param int         $at      Milliseconds.
	 * @param string      $type    Timeline type.
	 * @param string      $text    Text.
	 * @param array|null  $data    Optional data (already capped).
	 * @return void
	 */
	private static function insert_event( string $lead_id, int $at, string $type, string $text, ?array $data ): void {
		global $wpdb;
		if ( false === $wpdb->insert(
			TTLB_Db::table( 'lead_events' ),
			array(
				'id'      => self::new_id(),
				'lead_id' => $lead_id,
				'at'      => self::db_time( $at ),
				'type'    => $type,
				'text'    => $text,
				'data'    => null === $data ? null : self::json( $data ),
			)
		) ) {
			throw self::write_failed();
		}
	}

	/**
	 * Keeps the newest TIMELINE_MAX entries of a lead (by insertion order). The oldest go first.
	 *
	 * @param string $lead_id Lead id.
	 * @return void
	 */
	private static function prune_timeline( string $lead_id ): void {
		global $wpdb;
		$table     = TTLB_Db::table( 'lead_events' );
		$threshold = $wpdb->get_var( $wpdb->prepare( "SELECT seq FROM {$table} WHERE lead_id = %s ORDER BY seq DESC LIMIT 1 OFFSET %d", $lead_id, self::TIMELINE_MAX - 1 ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		if ( null !== $threshold ) {
			if ( false === $wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE lead_id = %s AND seq < %d", $lead_id, (int) $threshold ) ) ) {
				throw self::write_failed();
			} // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		}
	}

	/**
	 * Sets updated_at on a lead.
	 *
	 * @param string $id  Lead id.
	 * @param int    $now Milliseconds.
	 * @return void
	 */
	private static function touch( string $id, int $now ): void {
		global $wpdb;
		if ( false === $wpdb->update( TTLB_Db::table( 'leads' ), array( 'updated_at' => self::db_time( $now ) ), array( 'id' => $id ) ) ) {
			throw self::write_failed();
		}
	}

	/**
	 * Locks the lead row (SELECT ... FOR UPDATE). Must run inside a transaction.
	 *
	 * @param string $id Lead id.
	 * @return array<string,mixed> Raw row.
	 * @throws TTLB_Api_Error 404.
	 */
	private static function locked_row( string $id ): array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE id = %s FOR UPDATE', $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		if ( ! is_array( $row ) ) {
			throw self::not_found();
		}
		return $row;
	}

	/**
	 * Whether another lead (or any lead when $except is null) uses this lower-case email.
	 *
	 * @param string      $email_lower Lower-case email.
	 * @param string|null $except      Lead id to ignore.
	 * @return bool
	 */
	private static function email_taken( string $email_lower, ?string $except ): bool {
		global $wpdb;
		$table = TTLB_Db::table( 'leads' );
		$found = null === $except
			? $wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$table} WHERE email_lower = %s LIMIT 1", $email_lower ) ) // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
			: $wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$table} WHERE email_lower = %s AND id <> %s LIMIT 1", $email_lower, $except ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		return null !== $found;
	}

	/**
	 * Summary array from a raw row (no timeline).
	 *
	 * @param array<string,mixed> $row Row with optional last_at.
	 * @return array<string,mixed>
	 */
	private static function summary_from_row( array $row ): array {
		$updated = self::from_db( (string) $row['updated_at'] );
		$last    = $row['last_at'] ?? null;
		return array(
			'id'             => (string) $row['id'],
			'name'           => (string) $row['name'],
			'email'          => (string) $row['email'],
			'emailLower'     => (string) $row['email_lower'],
			'phone'          => (string) $row['phone'],
			'company'        => (string) $row['company'],
			'website'        => (string) $row['website'],
			'status'         => (string) $row['status'],
			'tags'           => self::decode_list( $row['tags'] ?? null ),
			'value'          => null === $row['value'] ? null : (float) $row['value'],
			'nextFollowUp'   => null === $row['next_follow_up'] ? null : (string) $row['next_follow_up'],
			'firstSource'    => self::decode_object( $row['first_source'] ?? null ),
			'lastSource'     => self::decode_object( $row['last_source'] ?? null ),
			'createdAt'      => self::from_db( (string) $row['created_at'] ),
			'updatedAt'      => $updated,
			'lastActivityAt' => null === $last ? $updated : self::from_db( (string) $last ),
		);
	}

	/**
	 * @param mixed $json Stored JSON text or null.
	 * @return string[]
	 */
	private static function decode_list( $json ): array {
		$list = is_string( $json ) ? json_decode( $json, true ) : null;
		return is_array( $list ) ? array_values( $list ) : array();
	}

	/**
	 * @param mixed $json Stored JSON text or null.
	 * @return array<mixed>|null
	 */
	private static function decode_object( $json ): ?array {
		if ( ! is_string( $json ) || '' === $json ) {
			return null;
		}
		$value = json_decode( $json, true );
		return is_array( $value ) ? $value : null;
	}

	/**
	 * @param mixed $value Input.
	 * @return array<mixed>|null
	 */
	private static function cap_json_or_null( $value ): ?array {
		return null === $value ? null : self::cap_json( $value );
	}

	/**
	 * JSON for storage: no slash or unicode escaping, so the stored bytes match the Node JSON.
	 *
	 * @param mixed $value Value.
	 * @return string
	 */
	private static function json( $value ): string {
		return (string) json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	}

	/**
	 * A write the database refused. Inside a transaction the caller rolls back; nothing partial is kept.
	 *
	 * @return TTLB_Api_Error
	 */
	public static function write_failed(): TTLB_Api_Error {
		return new TTLB_Api_Error( 500, 'internal_error', 'Could not save. Nothing was changed.' );
	}

	/**
	 * A refused insert or update: a duplicate email is a 409, anything else is a 500.
	 *
	 * @return TTLB_Api_Error
	 */
	private static function insert_failed(): TTLB_Api_Error {
		global $wpdb;
		return false !== strpos( (string) $wpdb->last_error, 'Duplicate entry' ) ? self::duplicate() : self::write_failed();
	}

	/** @var bool True between begin() and commit()/rollback(). Lead writes never nest. */
	private static bool $tx_open = false;

	/**
	 * Opens a transaction. Refuses to nest: a second START TRANSACTION would commit the first one implicitly, so a nested
	 * call is a programming error and throws before anything is written. No caller nests today (see the docs).
	 *
	 * @return void
	 * @throws RuntimeException When a transaction is already open, or the server refuses to start one.
	 */
	private static function begin(): void {
		global $wpdb;
		if ( self::$tx_open ) {
			throw new RuntimeException( 'nested lead transaction refused' );
		}
		if ( false === $wpdb->query( 'START TRANSACTION' ) ) {
			throw new RuntimeException( 'could not start a lead transaction' );
		}
		self::$tx_open = true;
	}

	/**
	 * Commits. A COMMIT the server refuses is not success: the work is rolled back and a 500 is thrown, so the caller never
	 * reports the write as saved (the listener then sets result->error and leaves result->id unset).
	 *
	 * @return void
	 * @throws TTLB_Api_Error 500 internal_error when the commit fails.
	 */
	private static function commit(): void {
		global $wpdb;
		self::$tx_open = false;
		if ( false === $wpdb->query( 'COMMIT' ) ) {
			$wpdb->query( 'ROLLBACK' );
			throw self::write_failed();
		}
	}

	/**
	 * Rolls back.
	 *
	 * @return void
	 */
	private static function rollback(): void {
		global $wpdb;
		self::$tx_open = false;
		$wpdb->query( 'ROLLBACK' );
	}

	/**
	 * @param string $message Visitor-safe message.
	 * @return TTLB_Api_Error
	 */
	private static function invalid( string $message ): TTLB_Api_Error {
		return new TTLB_Api_Error( 400, 'invalid_input', $message );
	}

	/**
	 * @return TTLB_Api_Error
	 */
	private static function not_found(): TTLB_Api_Error {
		return new TTLB_Api_Error( 404, 'not_found', 'Lead not found.' );
	}

	/**
	 * @return TTLB_Api_Error
	 */
	private static function duplicate(): TTLB_Api_Error {
		return new TTLB_Api_Error( 409, 'duplicate', 'A lead with this email already exists.' );
	}
}
