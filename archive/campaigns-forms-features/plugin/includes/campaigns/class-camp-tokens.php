<?php
/**
 * Unsubscribe tokens. Port of booking-server/src/features/campaigns/tokens.mjs, with the same format.
 *
 * A token is `<id>.<sig>`. The id is 16 base64url characters from 12 random bytes and maps to one email in the store. The
 * sig is base64url HMAC-SHA256 (43 characters) over "campaigns-unsubscribe-v1:" + id, keyed with the campaign secret.
 * A token carries no personal data, and the answer for a valid token never shows the address.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class TTLB_Camp_Tokens {

	/** Label mixed into every signature (same bytes as the Node service). */
	const LABEL = 'campaigns-unsubscribe-v1:';

	/** Longest token accepted. */
	const MAX_LENGTH = 100;

	/** Token shape. */
	const TOKEN_RE = '/^([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/';

	/**
	 * New random id: 16 url-safe characters (96 bits).
	 *
	 * @return string
	 */
	public static function new_id(): string {
		return self::b64url( random_bytes( 12 ) );
	}

	/**
	 * Signs an id with the raw secret key.
	 *
	 * @param string $key Raw 32-byte campaign secret.
	 * @param string $id  Token id (16 characters).
	 * @return string Token `<id>.<sig>`.
	 * @throws InvalidArgumentException For a malformed id.
	 */
	public static function sign( string $key, string $id ): string {
		if ( 1 !== preg_match( '/^[A-Za-z0-9_-]{16}$/', $id ) ) {
			throw new InvalidArgumentException( 'bad token id' );
		}
		return $id . '.' . self::mac( $key, $id );
	}

	/**
	 * The id when the token is well formed and its signature matches (constant-time compare); otherwise null.
	 *
	 * @param string $key   Raw 32-byte campaign secret.
	 * @param mixed  $token Candidate from the request.
	 * @return string|null
	 */
	public static function verify( string $key, $token ): ?string {
		if ( ! is_string( $token ) || strlen( $token ) > self::MAX_LENGTH ) {
			return null;
		}
		if ( 1 !== preg_match( self::TOKEN_RE, $token, $m ) ) {
			return null;
		}
		$id       = $m[1];
		$expected = self::mac( $key, $id );
		return hash_equals( $expected, $m[2] ) ? $id : null;
	}

	/**
	 * Base64url without padding.
	 *
	 * @param string $raw Raw bytes.
	 * @return string
	 */
	private static function b64url( string $raw ): string {
		return rtrim( strtr( base64_encode( $raw ), '+/', '-_' ), '=' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
	}

	/**
	 * HMAC for one id, base64url without padding (43 characters).
	 *
	 * @param string $key Raw key.
	 * @param string $id  Id.
	 * @return string
	 */
	private static function mac( string $key, string $id ): string {
		return self::b64url( hash_hmac( 'sha256', self::LABEL . $id, $key, true ) );
	}
}
