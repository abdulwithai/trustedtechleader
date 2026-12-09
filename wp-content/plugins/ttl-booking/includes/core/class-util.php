<?php
/**
 * Shared helpers: random tokens, hashes, UTC time, text clipping and validation rules copied from booking-server/src/validate.mjs.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Stateless helper functions used by every module.
 */
final class TTLB_Util {

	/** Same pattern as isValidEmail in booking-server/src/validate.mjs (PCRE anchored with D). */
	const EMAIL_RE = '/^[^\s@<>"\',;]+@[^\s@<>"\',;]+\.[^\s@<>"\',;]+$/D';

	/**
	 * Returns a manage token: 32 random bytes, base64url without padding (43 characters), as the Node service does.
	 *
	 * @return string
	 */
	public static function token(): string {
		return rtrim( strtr( base64_encode( random_bytes( 32 ) ), '+/', '-_' ), '=' );
	}

	/**
	 * Returns the SHA-256 hex digest of a token. Only this digest is ever stored, never the token.
	 *
	 * @param string $token Raw token.
	 * @return string 64 lowercase hex characters.
	 */
	public static function hash_token( string $token ): string {
		return hash( 'sha256', $token );
	}

	/**
	 * Returns a random UUID v4 string.
	 *
	 * @return string
	 */
	public static function id(): string {
		$b    = random_bytes( 16 );
		$b[6] = chr( ( ord( $b[6] ) & 0x0f ) | 0x40 );
		$b[8] = chr( ( ord( $b[8] ) & 0x3f ) | 0x80 );
		$hex  = bin2hex( $b );
		return substr( $hex, 0, 8 ) . '-' . substr( $hex, 8, 4 ) . '-' . substr( $hex, 12, 4 ) . '-' . substr( $hex, 16, 4 ) . '-' . substr( $hex, 20, 12 );
	}

	/**
	 * Current UTC time as a MySQL DATETIME string, the format used by the created_at and updated_at columns.
	 *
	 * @return string Y-m-d H:i:s in UTC.
	 */
	public static function now_utc(): string {
		return gmdate( 'Y-m-d H:i:s' );
	}

	/**
	 * Truncates a UTF-8 string to at most $max characters.
	 *
	 * @param string $value Input.
	 * @param int    $max   Maximum characters.
	 * @return string
	 */
	public static function clip( string $value, int $max ): string {
		return mb_strlen( $value, 'UTF-8' ) > $max ? mb_substr( $value, 0, $max, 'UTF-8' ) : $value;
	}

	/**
	 * Removes control characters (except tab and newline) and trims, as cleanText in validate.mjs does.
	 *
	 * @param string $value Input.
	 * @return string
	 */
	public static function clean_text( string $value ): string {
		return trim( (string) preg_replace( '/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', '', $value ) );
	}

	/**
	 * True for a string of at most 200 characters that matches the booking email rule.
	 *
	 * @param mixed $value Candidate.
	 * @return bool
	 */
	public static function is_valid_email( $value ): bool {
		return is_string( $value ) && strlen( $value ) <= 200 && 1 === preg_match( self::EMAIL_RE, $value );
	}

	/**
	 * True when the value is an absolute http or https URL with a host.
	 *
	 * @param mixed $value      Candidate.
	 * @param bool  $https_only Accept only https when true.
	 * @return bool
	 */
	public static function is_http_url( $value, bool $https_only = false ): bool {
		if ( ! is_string( $value ) || '' === $value || strlen( $value ) > 500 ) {
			return false;
		}
		$parts = wp_parse_url( $value );
		if ( ! is_array( $parts ) || empty( $parts['host'] ) || empty( $parts['scheme'] ) ) {
			return false;
		}
		$scheme = strtolower( $parts['scheme'] );
		return $https_only ? 'https' === $scheme : in_array( $scheme, array( 'http', 'https' ), true );
	}

	/**
	 * Returns the origin (scheme://host[:port]) of a URL, or null when it is not an absolute http(s) URL.
	 *
	 * @param string $url URL.
	 * @return string|null
	 */
	public static function origin( string $url ): ?string {
		if ( ! self::is_http_url( $url ) ) {
			return null;
		}
		$parts = wp_parse_url( $url );
		$out   = strtolower( $parts['scheme'] ) . '://' . strtolower( $parts['host'] );
		if ( ! empty( $parts['port'] ) ) {
			$out .= ':' . (int) $parts['port'];
		}
		return $out;
	}

	/**
	 * True when WP_ENVIRONMENT_TYPE is local or development. The local Docker stack sets it through the php and wpcli services.
	 * Test-only features (test routes, mail capture) need this, or the TTLB_ALLOW_CAPTURE-style constant, to be active.
	 *
	 * @return bool
	 */
	public static function is_local_env(): bool {
		return in_array( wp_get_environment_type(), array( 'local', 'development' ), true );
	}

	/**
	 * Escapes a value for an iCalendar TEXT property (RFC 5545 section 3.3.11): backslash, semicolon, comma and newlines.
	 * Use it for every visitor-supplied string placed in SUMMARY, DESCRIPTION, LOCATION, ATTENDEE CN and similar.
	 *
	 * @param string $value Raw text.
	 * @return string Escaped text, without folding (see ics_fold()).
	 */
	public static function ics_escape( string $value ): string {
		// Backslash first: escaping it after the others would double the backslashes of the escapes added below.
		$value = str_replace( '\\', '\\\\', $value );
		$value = str_replace( ';', '\\;', $value );
		$value = str_replace( ',', '\\,', $value );
		return str_replace( array( "\r\n", "\r", "\n" ), '\\n', $value );
	}

	/**
	 * Folds one content line to 75 octets (RFC 5545 section 3.1) with CRLF and a leading space on each continuation line.
	 * Folds never split a UTF-8 sequence. Returns the lines joined with CRLF and no trailing CRLF; the caller adds the
	 * CRLF after the last line.
	 *
	 * @param string $line One content line (already escaped), without CR or LF.
	 * @return string
	 */
	public static function ics_fold( string $line ): string {
		$out   = '';
		$first = true;
		while ( strlen( $line ) > 0 ) {
			$limit = $first ? 75 : 74; // Continuation lines start with one space, which counts toward the 75 octets.
			if ( strlen( $line ) <= $limit ) {
				$out .= ( $first ? '' : ' ' ) . $line;
				break;
			}
			$cut = $limit;
			while ( $cut > 0 && ( ord( $line[ $cut ] ) & 0xC0 ) === 0x80 ) {
				--$cut; // Back off to the start of a UTF-8 sequence.
			}
			$out  .= ( $first ? '' : ' ' ) . substr( $line, 0, $cut ) . "\r\n";
			$line  = (string) substr( $line, $cut );
			$first = false;
		}
		return $out;
	}

	/**
	 * Escapes text for HTML output. Thin wrapper over esc_html() so module code can call TTLB_Util::html().
	 *
	 * @param string $value Text.
	 * @return string
	 */
	public static function html( string $value ): string {
		return esc_html( $value );
	}

	/**
	 * Loads the WordPress files that define wp_mail, wp_remote_post and wp_salt. Plugins run at plugins_loaded
	 * priority 1, before WordPress loads them. pluggable.php guards every function with function_exists, so loading
	 * it early is safe.
	 *
	 * @return void
	 */
	public static function ensure_runtime(): void {
		if ( ! function_exists( 'wp_salt' ) || ! function_exists( 'wp_mail' ) ) {
			require_once ABSPATH . WPINC . '/pluggable.php';
		}
		if ( ! function_exists( 'wp_remote_post' ) ) {
			require_once ABSPATH . WPINC . '/http.php';
		}
	}
}
