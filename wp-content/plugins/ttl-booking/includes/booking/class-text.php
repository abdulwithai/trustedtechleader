<?php
/**
 * Text helpers with the same rules as booking-server (JavaScript strings): lengths in UTF-16 units, trim, clipping by
 * code points, and HTML / Slack escaping.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Stateless string functions shared by the booking validators, templates and ICS builder.
 */
final class TTLB_Text {

	/** Control characters removed by cleanText in validate.mjs (tab, newline and carriage return are kept). */
	const CONTROL_RE = '/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/';

	/** Characters that JavaScript trim() and \s remove, written as a PCRE character class body. */
	const SPACE_CLASS = '\s\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}';

	/**
	 * Length of a string in JavaScript units (UTF-16 code units): astral characters count twice.
	 *
	 * @param string $value UTF-8 text.
	 * @return int
	 */
	public static function js_length( string $value ): int {
		$astral = preg_match_all( '/[\x{10000}-\x{10FFFF}]/u', $value );
		return mb_strlen( $value, 'UTF-8' ) + ( is_int( $astral ) ? $astral : 0 );
	}

	/**
	 * JavaScript trim().
	 *
	 * @param string $value Input.
	 * @return string
	 */
	public static function js_trim( string $value ): string {
		$class = '[' . self::SPACE_CLASS . ']';
		return (string) preg_replace( '/^' . $class . '+|' . $class . '+\z/u', '', $value );
	}

	/**
	 * cleanText in validate.mjs: control characters removed, then trimmed.
	 *
	 * @param string $value Input.
	 * @return string
	 */
	public static function clean_text( string $value ): string {
		return self::js_trim( (string) preg_replace( self::CONTROL_RE, '', $value ) );
	}

	/**
	 * Single-line text: line breaks and tabs become spaces, runs of spaces collapse, then trimmed.
	 *
	 * @param string $value Input (already cleaned or not).
	 * @return string
	 */
	public static function single_line( string $value ): string {
		$value = (string) preg_replace( '/[\r\n\t]+/', ' ', $value );
		$value = (string) preg_replace( '/ {2,}/', ' ', $value );
		return self::js_trim( $value );
	}

	/**
	 * oneLine in templates.mjs: every whitespace run becomes one space.
	 *
	 * @param string $value Input.
	 * @return string
	 */
	public static function one_line( string $value ): string {
		$class = '[' . self::SPACE_CLASS . ']';
		$value = (string) preg_replace( '/[\r\n\t]+/', ' ', $value );
		$value = (string) preg_replace( '/' . $class . '{2,}/u', ' ', $value );
		return self::js_trim( $value );
	}

	/**
	 * Keeps at most $max code points (Array.from(value).slice(0, max).join('')).
	 *
	 * @param string $value Input.
	 * @param int    $max   Code points.
	 * @return string
	 */
	public static function clip_points( string $value, int $max ): string {
		return mb_strlen( $value, 'UTF-8' ) > $max ? mb_substr( $value, 0, $max, 'UTF-8' ) : $value;
	}

	/**
	 * The longest prefix whose JavaScript length is at most $units. Never splits a character.
	 *
	 * @param string $value Input.
	 * @param int    $units Maximum UTF-16 units.
	 * @return string
	 */
	public static function take_units( string $value, int $units ): string {
		$out  = '';
		$used = 0;
		foreach ( mb_str_split( $value, 1, 'UTF-8' ) as $char ) {
			$width = strlen( $char ) >= 4 ? 2 : 1;
			if ( $used + $width > $units ) {
				break;
			}
			$out  .= $char;
			$used += $width;
		}
		return $out;
	}

	/**
	 * HTML escaping for the five characters escapeHtml in templates.mjs handles.
	 *
	 * @param string $value Input.
	 * @return string
	 */
	public static function escape_html( string $value ): string {
		return strtr(
			$value,
			array(
				'&' => '&amp;',
				'<' => '&lt;',
				'>' => '&gt;',
				'"' => '&quot;',
				"'" => '&#39;',
			)
		);
	}

	/**
	 * Slack mrkdwn escaping: only &, < and >.
	 *
	 * @param string $value Input.
	 * @return string
	 */
	public static function escape_slack( string $value ): string {
		return strtr(
			$value,
			array(
				'&' => '&amp;',
				'<' => '&lt;',
				'>' => '&gt;',
			)
		);
	}

	/**
	 * slackText in templates.mjs: escape first, then clip to $max units without splitting an entity. A clipped value
	 * ends with an ellipsis.
	 *
	 * @param string $value Plain user text (never text that already has mrkdwn).
	 * @param int    $max   Maximum JavaScript units of the result.
	 * @return string
	 */
	public static function slack_text( string $value, int $max ): string {
		$escaped = self::escape_slack( $value );
		if ( self::js_length( $escaped ) <= $max ) {
			return $escaped;
		}
		$head = self::take_units( $escaped, $max - 1 );
		$amp  = strrpos( $head, '&' );
		if ( false !== $amp && false === strpos( substr( $head, $amp ), ';' ) ) {
			$head = substr( $head, 0, $amp );
		}
		return $head . "\u{2026}";
	}

	/**
	 * Returns the input when it is a plain http(s) URL, otherwise null. Adds the trailing slash that the WHATWG URL
	 * parser adds to a bare host, so the value matches the Node output.
	 *
	 * @param mixed $value Candidate.
	 * @return string|null
	 */
	public static function safe_http_url( $value ): ?string {
		if ( ! is_string( $value ) ) {
			return null;
		}
		$text = self::js_trim( $value );
		if ( '' === $text || 1 !== preg_match( '~^https?://[^\s/?#]+~i', $text ) ) {
			return null;
		}
		if ( 1 === preg_match( '/[\x00-\x20\x7f]/', $text ) ) {
			return null;
		}
		if ( 1 === preg_match( '~^(https?://[^/?#]+)([?#].*)?$~i', $text, $m ) ) {
			return $m[1] . '/' . ( $m[2] ?? '' );
		}
		return $text;
	}

	/**
	 * A single-line address that is safe to show and to put in a mailto link, or null.
	 *
	 * @param mixed $value Candidate.
	 * @return string|null
	 */
	public static function plain_address( $value ): ?string {
		if ( ! is_string( $value ) ) {
			return null;
		}
		$text = self::one_line( $value );
		return 1 === preg_match( TTLB_Validate::EMAIL_RE, $text ) ? $text : null;
	}
}
