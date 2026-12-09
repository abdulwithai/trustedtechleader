<?php
/**
 * RFC 5545 iCalendar builder for booking invitations and cancellations (ics.mjs). CRLF line endings, UTC times, escaped
 * text, and lines folded at 75 octets without splitting a UTF-8 character.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Output is a complete .ics file as a string. It is attached from memory, never written to disk.
 */
final class TTLB_Ics {

	/** Line break. */
	const CRLF = "\r\n";

	/**
	 * Escapes a TEXT value: control characters removed, then backslash, semicolon, comma and line breaks.
	 *
	 * @param string $value Input.
	 * @return string
	 */
	public static function escape_text( string $value ): string {
		$value = (string) preg_replace( TTLB_Text::CONTROL_RE, '', $value );
		$value = str_replace( '\\', '\\\\', $value );
		$value = str_replace( ';', '\\;', $value );
		$value = str_replace( ',', '\\,', $value );
		return (string) preg_replace( '/\r\n|\r|\n/', '\\n', $value );
	}

	/**
	 * Safe value for a parameter such as CN: quotes, colons and separators become spaces. Empty gives "Guest".
	 *
	 * @param string $value Input.
	 * @return string
	 */
	public static function param_value( string $value ): string {
		$clean = (string) preg_replace( '/[\x00-\x1f\x7f"\';:,]/', ' ', $value );
		$clean = trim( (string) preg_replace( '/\s+/', ' ', $clean ) );
		return '' === $clean ? 'Guest' : $clean;
	}

	/**
	 * Folds one content line so that no physical line exceeds 75 octets. Continuation lines start with a space.
	 *
	 * @param string $line Unfolded line.
	 * @return string
	 */
	public static function fold_line( string $line ): string {
		if ( strlen( $line ) <= 75 ) {
			return $line;
		}
		$parts       = array();
		$current     = '';
		$current_len = 0;
		$max         = 75;
		foreach ( mb_str_split( $line, 1, 'UTF-8' ) as $char ) {
			$bytes = strlen( $char );
			if ( $current_len + $bytes > $max ) {
				$parts[]     = $current;
				$current     = '';
				$current_len = 0;
				$max         = 74;
			}
			$current     .= $char;
			$current_len += $bytes;
		}
		$parts[] = $current;
		return implode( self::CRLF . ' ', $parts );
	}

	/**
	 * UTC basic format, for example 20261207T100000Z.
	 *
	 * @param int $ms Epoch milliseconds.
	 * @return string
	 */
	public static function format_utc( int $ms ): string {
		return gmdate( 'Ymd\THis\Z', (int) floor( $ms / 1000 ) );
	}

	/**
	 * Builds the calendar text.
	 *
	 * @param array<string,mixed> $input Keys: method (REQUEST|CANCEL|PUBLISH), uid, sequence, startMs, endMs, summary,
	 *                                   description, location, organizer {name,email}, attendee {name,email} (optional),
	 *                                   cancelled (bool), stampMs.
	 * @return string Complete file with CRLF line endings.
	 */
	public static function build( array $input ): string {
		$cancelled = (bool) ( $input['cancelled'] ?? ( 'CANCEL' === $input['method'] ) );
		$lines     = array(
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Trusted Tech Leader//Booking//EN',
			'CALSCALE:GREGORIAN',
			'METHOD:' . $input['method'],
			'BEGIN:VEVENT',
			'UID:' . $input['uid'],
			'DTSTAMP:' . self::format_utc( (int) $input['stampMs'] ),
			'DTSTART:' . self::format_utc( (int) $input['startMs'] ),
			'DTEND:' . self::format_utc( (int) $input['endMs'] ),
			'SEQUENCE:' . (int) $input['sequence'],
			'STATUS:' . ( $cancelled ? 'CANCELLED' : 'CONFIRMED' ),
			'SUMMARY:' . self::escape_text( (string) $input['summary'] ),
		);
		if ( ! empty( $input['description'] ) ) {
			$lines[] = 'DESCRIPTION:' . self::escape_text( (string) $input['description'] );
		}
		if ( ! empty( $input['location'] ) ) {
			$lines[] = 'LOCATION:' . self::escape_text( (string) $input['location'] );
		}
		$lines[] = 'ORGANIZER;CN=' . self::param_value( (string) $input['organizer']['name'] ) . ':mailto:' . $input['organizer']['email'];
		if ( isset( $input['attendee'] ) && is_array( $input['attendee'] ) ) {
			$lines[] = 'ATTENDEE;CN=' . self::param_value( (string) $input['attendee']['name'] )
				. ';ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=' . ( $cancelled ? 'FALSE' : 'TRUE' )
				. ':mailto:' . $input['attendee']['email'];
		}
		$lines[] = 'END:VEVENT';
		$lines[] = 'END:VCALENDAR';
		return implode( self::CRLF, array_map( array( __CLASS__, 'fold_line' ), $lines ) ) . self::CRLF;
	}
}
