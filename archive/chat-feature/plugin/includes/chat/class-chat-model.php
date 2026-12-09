<?php
/**
 * Pure rules for the website chat: limits, text and settings checks, token checks, keyword rules, business hours,
 * timestamps and transcripts. Ported from booking-server/src/features/chat/model.mjs. No database access here.
 *
 * Timestamps are UTC strings 'Y-m-d H:i:s.v' (millisecond precision, as the DATETIME(3) columns store them).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Chat rules shared by the core, the routes, the cron jobs and the admin screens.
 */
final class TTLB_Chat_Model {

	/** Field limits. Same values as LIMITS in model.mjs. */
	const LIMITS = array(
		'message'      => 2000,
		'name'         => 100,
		'email'        => 254,
		'greeting'     => 500,
		'offline'      => 500,
		'rules'        => 50,
		'keywords'     => 10,
		'keyword'      => 40,
		'answer'       => 1000,
		'ask_email_max' => 20,
		'messages'     => 200,
		'source'       => 2048,
		'after'        => 64,
	);

	const DAY_MS           = 86400000;
	const MINUTE_MS        = 60000;
	const PRUNE_AFTER_MS   = 15552000000; // 180 days.
	const IDLE_CLOSE_MS    = 2592000000;  // 30 days.
	const SILENCE_MS       = 600000;      // 10 minutes.
	const NOTIFY_GAP_MS    = 600000;      // 10 minutes.
	const SENDS_PER_MINUTE = 20;
	const MAX_OPEN         = 2000;

	const DEFAULT_GREETING = 'Hi, thanks for visiting. Ask us anything here and we will get back to you.';
	const DEFAULT_OFFLINE  = 'Thanks for your message. We are not online right now, but we will reply as soon as we can. Leave your email address if you would like a reply by email.';
	const ASK_EMAIL        = 'Could you leave your email address? Then we can follow up if we are not around when you need us.';

	const STATUSES = array( 'open', 'closed' );

	/** Email shape, the same as TTLB_Util::EMAIL_RE and cleanEmail in model.mjs. */
	const EMAIL_RE = '/^[^\s@<>"\',;]+@[^\s@<>"\',;]+\.[^\s@<>"\',;]+$/D';

	/** Stops the clock for tests. Null means the real clock. @var callable|null */
	private static $clock = null;

	/**
	 * Replaces the clock (tests only). The callable returns milliseconds since the epoch.
	 *
	 * @param callable|null $clock Clock or null.
	 * @return void
	 */
	public static function set_clock( ?callable $clock ): void {
		self::$clock = $clock;
	}

	/**
	 * Current time in milliseconds.
	 *
	 * @return int
	 */
	public static function now_ms(): int {
		if ( null !== self::$clock ) {
			return (int) call_user_func( self::$clock );
		}
		return (int) floor( microtime( true ) * 1000 );
	}

	/**
	 * Milliseconds to the stored UTC form.
	 *
	 * @param int $ms Milliseconds since the epoch.
	 * @return string
	 */
	public static function iso( int $ms ): string {
		$seconds = intdiv( $ms, 1000 );
		$rest    = $ms - $seconds * 1000;
		return gmdate( 'Y-m-d H:i:s', $seconds ) . sprintf( '.%03d', $rest );
	}

	/**
	 * Milliseconds to ISO 8601 with a Z suffix, the form the widget and the Node service send (toISOString).
	 *
	 * @param int $ms Milliseconds since the epoch.
	 * @return string
	 */
	public static function js_iso( int $ms ): string {
		$seconds = intdiv( $ms, 1000 );
		$rest    = $ms - $seconds * 1000;
		return gmdate( 'Y-m-d\TH:i:s', $seconds ) . sprintf( '.%03dZ', $rest );
	}

	/**
	 * Stored UTC form to milliseconds. Returns 0 for null or a value that does not parse.
	 *
	 * @param string|null $value Stored timestamp.
	 * @return int
	 */
	public static function ms( ?string $value ): int {
		if ( null === $value || '' === $value ) {
			return 0;
		}
		$date = DateTimeImmutable::createFromFormat( 'Y-m-d H:i:s.v', $value, new DateTimeZone( 'UTC' ) );
		if ( false === $date ) {
			$date = DateTimeImmutable::createFromFormat( 'Y-m-d H:i:s', $value, new DateTimeZone( 'UTC' ) );
		}
		if ( false === $date ) {
			return 0;
		}
		return $date->getTimestamp() * 1000 + (int) $date->format( 'v' );
	}

	/**
	 * Length in UTF-16 code units, as JavaScript counts string length.
	 *
	 * @param string $value Text (UTF-8).
	 * @return int
	 */
	public static function js_len( string $value ): int {
		$astral = preg_match_all( '/[\x{10000}-\x{10FFFF}]/u', $value );
		return mb_strlen( $value, 'UTF-8' ) + ( false === $astral ? 0 : $astral );
	}

	/**
	 * Default bot settings for a fresh install. Keys match chat.json in the legacy store.
	 *
	 * @return array<string,mixed>
	 */
	public static function default_settings(): array {
		return array(
			'enabled'       => true,
			'greeting'      => self::DEFAULT_GREETING,
			'offlineMessage' => self::DEFAULT_OFFLINE,
			'askEmailAfter' => 3,
			'rules'         => array(),
			'businessHours' => null,
		);
	}

	/**
	 * Trims and checks a text field. Control characters are removed. Too long is an error, not a cut.
	 *
	 * @param string $field     Field name for the message.
	 * @param mixed  $value     Input.
	 * @param int    $max       Maximum length (UTF-16 units).
	 * @param bool   $required  Empty is an error.
	 * @param bool   $multiline Keep line breaks.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function clean_text( string $field, $value, int $max, bool $required = true, bool $multiline = true ): string {
		if ( null === $value ) {
			$value = '';
		}
		if ( ! is_string( $value ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', $field . ' must be text' );
		}
		$out = (string) preg_replace( '/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', '', $value );
		if ( $multiline ) {
			$out = trim( (string) preg_replace( '/\r\n?/', "\n", $out ) );
		} else {
			$out = trim( (string) preg_replace( '/ {2,}/', ' ', (string) preg_replace( '/[\r\n\t]+/', ' ', $out ) ) );
		}
		if ( self::js_len( $out ) > $max ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', $field . ' must be ' . $max . ' characters or fewer' );
		}
		if ( $required && '' === $out ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', $field . ' is required' );
		}
		return $out;
	}

	/**
	 * A checked email address (lower case is not applied; the value is stored as typed).
	 *
	 * @param mixed $value Input.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function clean_email( $value ): string {
		$email = self::clean_text( 'email', $value, self::LIMITS['email'], true, false );
		if ( 1 !== preg_match( self::EMAIL_RE, $email ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'email must be a valid email address' );
		}
		return $email;
	}

	/**
	 * A checked email, or '' when the value is empty or not a valid address (as safeEmail in core.mjs).
	 *
	 * @param mixed $value Input.
	 * @return string
	 */
	public static function safe_email( $value ): string {
		if ( ! is_string( $value ) || '' === $value ) {
			return '';
		}
		try {
			return self::clean_email( $value );
		} catch ( TTLB_Api_Error $e ) {
			return '';
		}
	}

	/**
	 * Checks a token against the stored SHA-256 hash, in constant time. Tokens longer than 128 characters are refused.
	 *
	 * @param string $stored_hash Hash stored with the conversation.
	 * @param mixed  $token       Token from the request.
	 * @return bool
	 */
	public static function token_matches( string $stored_hash, $token ): bool {
		if ( ! is_string( $token ) || '' === $token || strlen( $token ) > 128 || '' === $stored_hash ) {
			return false;
		}
		return hash_equals( $stored_hash, TTLB_Util::hash_token( $token ) );
	}

	/**
	 * Checks and normalises bot settings from the admin form or an import. Missing keys take the previous value.
	 *
	 * @param mixed                $input    Settings array.
	 * @param array<string,mixed>  $previous Current settings.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400 invalid_input with the message shown to the admin.
	 */
	public static function normalize_settings( $input, array $previous = array() ): array {
		if ( ! is_array( $input ) || ( array() !== $input && array_is_list( $input ) ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'settings must be an object' );
		}
		$base = array_merge( self::default_settings(), $previous );
		$pick = static function ( string $key ) use ( $input, $base ) {
			return array_key_exists( $key, $input ) ? $input[ $key ] : $base[ $key ];
		};

		$enabled = $pick( 'enabled' );
		if ( ! is_bool( $enabled ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'enabled must be true or false' );
		}
		$greeting = self::clean_text( 'greeting', $pick( 'greeting' ), self::LIMITS['greeting'], false );
		$offline  = self::clean_text( 'offlineMessage', $pick( 'offlineMessage' ), self::LIMITS['offline'], false );

		$ask = $pick( 'askEmailAfter' );
		if ( ! is_int( $ask ) || $ask < 0 || $ask > self::LIMITS['ask_email_max'] ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'askEmailAfter must be a whole number from 0 to ' . self::LIMITS['ask_email_max'] . ' (0 means never ask)' );
		}

		$raw_rules = $pick( 'rules' );
		if ( ! is_array( $raw_rules ) || ! array_is_list( $raw_rules ) || count( $raw_rules ) > self::LIMITS['rules'] ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'rules must be a list of up to ' . self::LIMITS['rules'] . ' rules' );
		}
		$seen  = array();
		$rules = array();
		foreach ( $raw_rules as $rule ) {
			if ( ! is_array( $rule ) || ( array() !== $rule && array_is_list( $rule ) ) ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'each rule must be an object' );
			}
			$keywords = $rule['keywords'] ?? null;
			if ( ! is_array( $keywords ) || ! array_is_list( $keywords ) || count( $keywords ) < 1 || count( $keywords ) > self::LIMITS['keywords'] ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'each rule needs 1 to ' . self::LIMITS['keywords'] . ' keywords' );
			}
			$clean_keywords = array();
			foreach ( $keywords as $keyword ) {
				$clean_keywords[] = self::clean_text( 'keyword', $keyword, self::LIMITS['keyword'], true, false );
			}
			$answer = self::clean_text( 'answer', $rule['answer'] ?? null, self::LIMITS['answer'] );
			$active = array_key_exists( 'active', $rule ) ? $rule['active'] : true;
			if ( ! is_bool( $active ) ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'rule active must be true or false' );
			}
			$id = ( isset( $rule['id'] ) && is_string( $rule['id'] ) && 1 === preg_match( '/^[a-z0-9-]{1,40}$/D', $rule['id'] ) ) ? $rule['id'] : TTLB_Util::id();
			if ( isset( $seen[ $id ] ) ) {
				$id = TTLB_Util::id();
			}
			$seen[ $id ] = true;
			$rules[]     = array(
				'id'       => $id,
				'keywords' => $clean_keywords,
				'answer'   => $answer,
				'active'   => $active,
			);
		}

		return array(
			'enabled'        => $enabled,
			'greeting'       => $greeting,
			'offlineMessage' => $offline,
			'askEmailAfter'  => $ask,
			'rules'          => $rules,
			'businessHours'  => self::normalize_hours( array_key_exists( 'businessHours', $input ) ? $input['businessHours'] : $base['businessHours'] ),
		);
	}

	/**
	 * Business hours: null, or days 0 (Sun) to 6 (Sat) with HH:MM start and end.
	 *
	 * @param mixed $hours Input.
	 * @return array{days:int[],start:string,end:string}|null
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_hours( $hours ): ?array {
		if ( null === $hours ) {
			return null;
		}
		if ( ! is_array( $hours ) || ( array() !== $hours && array_is_list( $hours ) ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'businessHours must be an object or null' );
		}
		$days = $hours['days'] ?? null;
		if ( ! is_array( $days ) || count( $days ) < 1 || count( $days ) > 7 ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'businessHours needs one to seven days' );
		}
		$days = array_values( array_unique( $days, SORT_REGULAR ) );
		foreach ( $days as $d ) {
			if ( ! is_int( $d ) || $d < 0 || $d > 6 ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'businessHours days are 0 (Sun) to 6 (Sat)' );
			}
		}
		sort( $days );
		$start = $hours['start'] ?? null;
		$end   = $hours['end'] ?? null;
		$time  = '/^([01]\d|2[0-3]):[0-5]\d$/D';
		if ( ! is_string( $start ) || 1 !== preg_match( $time, $start ) || ! is_string( $end ) || 1 !== preg_match( $time, $end ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'businessHours start and end must be HH:MM' );
		}
		if ( strcmp( $start, $end ) >= 0 ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'businessHours end must be after start' );
		}
		return array(
			'days'  => $days,
			'start' => $start,
			'end'   => $end,
		);
	}

	/**
	 * True when the instant falls inside the hours, in the owner's time zone. No hours means "not known to be open".
	 *
	 * @param array{days:int[],start:string,end:string}|null $hours    Hours.
	 * @param int                                             $ms       Instant in milliseconds.
	 * @param string                                          $timezone IANA zone.
	 * @return bool
	 */
	public static function is_within_hours( ?array $hours, int $ms, string $timezone ): bool {
		if ( null === $hours ) {
			return false;
		}
		try {
			$zone  = new DateTimeZone( $timezone );
			$local = ( new DateTimeImmutable( '@' . intdiv( $ms, 1000 ) ) )->setTimezone( $zone );
		} catch ( Throwable $e ) {
			return false;
		}
		$day     = (int) $local->format( 'w' );
		$minutes = (int) $local->format( 'G' ) * 60 + (int) $local->format( 'i' );
		$from    = (int) substr( $hours['start'], 0, 2 ) * 60 + (int) substr( $hours['start'], 3, 2 );
		$to      = (int) substr( $hours['end'], 0, 2 ) * 60 + (int) substr( $hours['end'], 3, 2 );
		return in_array( $day, $hours['days'], true ) && $minutes >= $from && $minutes < $to;
	}

	/**
	 * Whole-word, case-insensitive pattern for one keyword. No letter or digit may touch either side of the match.
	 *
	 * @param string $keyword Keyword.
	 * @param string $text    Visitor text.
	 * @return bool
	 */
	public static function keyword_matches( string $keyword, string $text ): bool {
		$pattern = '/(?<![\p{L}\p{N}])' . preg_quote( $keyword, '/' ) . '(?![\p{L}\p{N}])/iu';
		return 1 === preg_match( $pattern, $text );
	}

	/**
	 * First active rule (in list order) with a keyword in the text, or null.
	 *
	 * @param array<int,array<string,mixed>> $rules Rules.
	 * @param string                         $text  Visitor text.
	 * @return array<string,mixed>|null
	 */
	public static function match_rule( array $rules, string $text ): ?array {
		foreach ( $rules as $rule ) {
			if ( empty( $rule['active'] ) ) {
				continue;
			}
			foreach ( (array) $rule['keywords'] as $keyword ) {
				if ( self::keyword_matches( (string) $keyword, $text ) ) {
					return $rule;
				}
			}
		}
		return null;
	}

	/**
	 * Plain-text transcript for the lead timeline. Keeps the newest text when it is longer than $max.
	 *
	 * @param array<int,array{from:string,text:string}> $messages Messages.
	 * @param int                                       $max      Maximum length.
	 * @return string
	 */
	public static function transcript_text( array $messages, int $max = 4000 ): string {
		$labels = array(
			'visitor' => 'Visitor',
			'bot'     => 'Automatic reply',
			'owner'   => 'Reply from us',
		);
		$lines = array();
		foreach ( $messages as $m ) {
			$label   = $labels[ $m['from'] ] ?? 'Message';
			$lines[] = $label . ': ' . $m['text'];
		}
		$text = implode( "\n", $lines );
		if ( mb_strlen( $text, 'UTF-8' ) > $max ) {
			$text = "(earlier messages omitted)\n" . mb_substr( $text, -$max, null, 'UTF-8' );
		}
		return $text;
	}

	/**
	 * Keeps a source (attribution) object only when its JSON form is at most 2048 bytes. Otherwise null.
	 *
	 * @param mixed $source Input.
	 * @return array<string,mixed>|null
	 */
	public static function cap_source( $source ): ?array {
		if ( ! is_array( $source ) || ( array() !== $source && array_is_list( $source ) ) ) {
			return null;
		}
		$json = wp_json_encode( $source, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
		if ( false === $json || strlen( $json ) > self::LIMITS['source'] ) {
			return null;
		}
		return $source;
	}

	/**
	 * Messages the visitor is shown: id, at, from and text only.
	 *
	 * @param array<string,mixed> $message Stored message.
	 * @return array{id:string,at:string,from:string,text:string}
	 */
	public static function public_message( array $message ): array {
		return array(
			'id'   => (string) $message['id'],
			'at'   => self::js_iso( self::ms( (string) $message['at'] ) ),
			'from' => (string) $message['from'],
			'text' => (string) $message['text'],
		);
	}
}
