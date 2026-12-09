<?php
/**
 * Input checks for campaigns. Port of booking-server/src/features/campaigns/validate.mjs.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * A campaign error with a machine code and a message that is safe to show. Messages never echo a submitted value.
 */
final class TTLB_Camp_Error extends RuntimeException {

	/** @var string Machine code, for example invalid_input or postal_address_missing. */
	public $error_code;

	/**
	 * @param string $error_code Machine code.
	 * @param string $message    Safe message.
	 */
	public function __construct( string $error_code, string $message ) {
		parent::__construct( $message );
		$this->error_code = $error_code;
	}
}

/**
 * Validators. Each returns clean values or throws TTLB_Camp_Error('invalid_input', ...).
 */
final class TTLB_Camp_Validate {

	/** Trigger names of sequences. */
	const TRIGGERS = array( 'booking', 'form', 'chat', 'contact', 'tag', 'manual' );

	/** Trigger to the timeline event that must be the lead's first origin event (as TRIGGER_EVENT in validate.mjs). */
	const TRIGGER_EVENT = array(
		'booking' => 'booking.booked',
		'form'    => 'form.submitted',
		'chat'    => 'chat.started',
		'contact' => 'contact.message',
	);

	/** Lead statuses (src/crm/store.mjs STATUSES). */
	const STATUSES = array( 'new', 'contacted', 'qualified', 'proposal', 'won', 'lost' );

	const MAX_STEPS   = 10;
	const MAX_DELAY   = 365;
	const MAX_TAGS    = 20;
	const EMAIL_RE    = '/^[^\s@<>"\',;]+@[^\s@<>"\',;]+\.[^\s@<>"\',;]+$/';

	/**
	 * @param string $message Safe message.
	 * @return TTLB_Camp_Error
	 */
	public static function invalid( string $message ): TTLB_Camp_Error {
		return new TTLB_Camp_Error( 'invalid_input', $message );
	}

	/**
	 * Single-line text. Required text must not be empty after cleaning.
	 *
	 * @param mixed  $value    Input.
	 * @param string $field    Field label for messages.
	 * @param int    $max      Maximum characters.
	 * @param bool   $required Whether empty is refused.
	 * @return string
	 */
	public static function text( $value, string $field, int $max, bool $required = true ): string {
		if ( null !== $value && ! is_string( $value ) ) {
			throw self::invalid( $field . ' must be text.' );
		}
		$text = TTLB_Camp_Render::one_line( (string) $value, $max );
		if ( $required && '' === $text ) {
			throw self::invalid( $field . ' is required.' );
		}
		return $text;
	}

	/**
	 * Email address: trimmed, lower-cased, at most 254 characters, same rule as the Node service.
	 *
	 * @param mixed $value Input.
	 * @return string
	 */
	public static function email( $value ): string {
		$email = is_string( $value ) ? trim( $value ) : '';
		if ( '' === $email || strlen( $email ) > 254 || 1 !== preg_match( self::EMAIL_RE, $email ) ) {
			throw self::invalid( 'Enter a valid email address.' );
		}
		return mb_strtolower( $email, 'UTF-8' );
	}

	/**
	 * Multi-line template text: line endings normalised, control characters removed (tab and newline kept).
	 *
	 * @param mixed $value Input.
	 * @return string
	 */
	public static function body( $value ): string {
		if ( ! is_string( $value ) ) {
			throw self::invalid( 'Body must be text.' );
		}
		$text = str_replace( array( "\r\n", "\r" ), "\n", $value );
		$text = (string) preg_replace( '/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', '', $text );
		return trim( $text );
	}

	/**
	 * A date or date-time. A bare date is midnight UTC; a value without a zone designator is read in the owner's timezone.
	 *
	 * @param mixed $value Input.
	 * @return int|null Unix time, or null when empty.
	 */
	public static function datetime( $value ): ?int {
		if ( null === $value || '' === $value ) {
			return null;
		}
		if ( ! is_string( $value ) ) {
			throw self::invalid( 'Enter a valid date.' );
		}
		$value = trim( $value );
		if ( 1 === preg_match( '/^\d{4}-\d{2}-\d{2}$/', $value ) ) {
			$ts = strtotime( $value . 'T00:00:00Z' );
		} elseif ( 1 === preg_match( '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/', $value ) ) {
			$zone = new DateTimeZone( (string) TTLB_Settings::get( 'owner_timezone', 'America/New_York' ) );
			$dt   = DateTimeImmutable::createFromFormat( strlen( $value ) === 16 ? 'Y-m-d\TH:i' : 'Y-m-d\TH:i:s', $value, $zone );
			$ts   = $dt ? $dt->getTimestamp() : false;
		} else {
			$ts = strtotime( $value );
		}
		if ( false === $ts || null === $ts ) {
			throw self::invalid( 'Enter a valid date.' );
		}
		return (int) $ts;
	}

	/**
	 * Segment: statuses (empty means any), tags (lead has any of them, case-insensitive), createdAfter (optional).
	 *
	 * @param mixed $input Input (array).
	 * @return array{statuses:string[],tags:string[],created_after:?string}
	 */
	public static function segment( $input ): array {
		$seg      = is_array( $input ) ? $input : array();
		$statuses = isset( $seg['statuses'] ) && is_array( $seg['statuses'] ) ? array_values( $seg['statuses'] ) : array();
		foreach ( $statuses as $status ) {
			if ( ! is_string( $status ) || ! in_array( $status, self::STATUSES, true ) ) {
				throw self::invalid( 'Status must be one of: ' . implode( ', ', self::STATUSES ) . '.' );
			}
		}
		$raw_tags = isset( $seg['tags'] ) && is_array( $seg['tags'] ) ? array_values( $seg['tags'] ) : array();
		if ( count( $raw_tags ) > self::MAX_TAGS ) {
			throw self::invalid( 'Use at most ' . self::MAX_TAGS . ' tags in a segment.' );
		}
		$tags = array();
		$seen = array();
		foreach ( $raw_tags as $raw ) {
			$tag = self::text( $raw, 'Tag', 40, false );
			$key = strtolower( $tag );
			if ( '' === $tag || isset( $seen[ $key ] ) ) {
				continue;
			}
			$seen[ $key ] = true;
			$tags[]       = $tag;
		}
		$after = self::datetime( $seg['createdAfter'] ?? null );
		return array(
			'statuses'      => array_values( array_unique( $statuses ) ),
			'tags'          => $tags,
			'created_after' => null === $after ? null : gmdate( 'Y-m-d H:i:s', $after ),
		);
	}

	/**
	 * Trigger and, for a tag trigger, the tag (lower-cased).
	 *
	 * @param mixed $trigger     Trigger name.
	 * @param mixed $trigger_tag Tag for a tag trigger.
	 * @return array{trigger:string,trigger_tag:?string}
	 */
	public static function trigger( $trigger, $trigger_tag ): array {
		if ( ! is_string( $trigger ) || ! in_array( $trigger, self::TRIGGERS, true ) ) {
			throw self::invalid( 'Trigger must be one of: ' . implode( ', ', self::TRIGGERS ) . '.' );
		}
		if ( 'tag' === $trigger ) {
			return array(
				'trigger'     => $trigger,
				'trigger_tag' => strtolower( self::text( $trigger_tag, 'Tag', 40 ) ),
			);
		}
		return array(
			'trigger'     => $trigger,
			'trigger_tag' => null,
		);
	}

	/**
	 * Steps: each has a delay in whole days (0 to 365) and a template id.
	 *
	 * @param mixed $steps Input (list).
	 * @return array<int,array{delay_days:int,template_id:string}>
	 */
	public static function steps( $steps ): array {
		if ( ! is_array( $steps ) || count( $steps ) < 1 || count( $steps ) > self::MAX_STEPS ) {
			throw self::invalid( 'A sequence needs 1 to ' . self::MAX_STEPS . ' steps.' );
		}
		$out = array();
		foreach ( array_values( $steps ) as $step ) {
			if ( ! is_array( $step ) ) {
				throw self::invalid( 'Each step must be an object.' );
			}
			$raw = $step['delayDays'] ?? null;
			$days = is_int( $raw ) ? $raw : ( is_string( $raw ) && 1 === preg_match( '/^\d{1,3}$/', $raw ) ? (int) $raw : -1 );
			if ( $days < 0 || $days > self::MAX_DELAY ) {
				throw self::invalid( "Each step's delay must be a whole number of days from 0 to " . self::MAX_DELAY . '.' );
			}
			$template = isset( $step['templateId'] ) && is_string( $step['templateId'] ) ? $step['templateId'] : '';
			if ( '' === $template ) {
				throw self::invalid( 'Each step needs a template.' );
			}
			$out[] = array(
				'delay_days'  => $days,
				'template_id' => $template,
			);
		}
		return $out;
	}
}
