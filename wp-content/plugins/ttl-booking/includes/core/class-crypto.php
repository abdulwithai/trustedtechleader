<?php
/**
 * Symmetric encryption for secrets stored in the database (API keys, webhook URLs).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * libsodium secretbox. The key is derived from wp_salt('auth') and, when defined, the TTLB_KEY constant from wp-config.php.
 * Changing either value makes previously stored secrets unreadable: they then read as "not set" and must be typed again.
 */
final class TTLB_Crypto {

	/** Version prefix of every stored blob. */
	const PREFIX = 'v1:';

	/**
	 * True when libsodium secretbox is available. PHP 8.3 bundles it.
	 *
	 * @return bool
	 */
	public static function available(): bool {
		return function_exists( 'sodium_crypto_secretbox' ) && defined( 'SODIUM_CRYPTO_SECRETBOX_KEYBYTES' );
	}

	/**
	 * Derives the 32-byte secretbox key.
	 *
	 * @return string 32 raw bytes.
	 */
	private static function key(): string {
		TTLB_Util::ensure_runtime();
		$ikm = wp_salt( 'auth' ) . "\0" . ( defined( 'TTLB_KEY' ) ? (string) constant( 'TTLB_KEY' ) : '' );
		return hash_hmac( 'sha256', 'ttlb-secretbox-v1', $ikm, true );
	}

	/**
	 * Encrypts a plain string. Output is "v1:" + base64(nonce . ciphertext).
	 *
	 * @param string $plain Plain text.
	 * @return string|null Null when libsodium is missing.
	 */
	public static function encrypt( string $plain ): ?string {
		if ( ! self::available() ) {
			return null;
		}
		$nonce = random_bytes( SODIUM_CRYPTO_SECRETBOX_NONCEBYTES );
		$box   = sodium_crypto_secretbox( $plain, $nonce, self::key() );
		return self::PREFIX . base64_encode( $nonce . $box ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
	}

	/**
	 * Decrypts a blob made by encrypt(). Returns null for any tampered, truncated or foreign value.
	 *
	 * @param string $blob Stored blob.
	 * @return string|null Plain text, or null on failure.
	 */
	public static function decrypt( string $blob ): ?string {
		if ( ! self::available() || 0 !== strpos( $blob, self::PREFIX ) ) {
			return null;
		}
		$raw = base64_decode( substr( $blob, strlen( self::PREFIX ) ), true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		if ( false === $raw || strlen( $raw ) < SODIUM_CRYPTO_SECRETBOX_NONCEBYTES + SODIUM_CRYPTO_SECRETBOX_MACBYTES ) {
			return null;
		}
		$nonce = substr( $raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES );
		$box   = substr( $raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES );
		$plain = sodium_crypto_secretbox_open( $box, $nonce, self::key() );
		return false === $plain ? null : $plain;
	}
}
