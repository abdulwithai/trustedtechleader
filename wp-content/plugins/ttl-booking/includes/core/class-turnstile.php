<?php
/**
 * Cloudflare Turnstile server-side check. Fails closed. Mirrors booking-server/src/turnstile.mjs and requireCaptcha in server.mjs.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * The secret and the token are never logged or put in error messages.
 */
final class TTLB_Turnstile {

	/** siteverify endpoint. */
	const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

	/** Timeout in seconds (turnstile.mjs uses 5 s). */
	const TIMEOUT = 5;

	/** Maximum token length (TURNSTILE_TOKEN_MAX in server.mjs). */
	const TOKEN_MAX = 2048;

	/** Error codes that mean the server or Cloudflare is at fault. These map to "unavailable" (503). */
	const SERVER_SIDE_CODES = array( 'internal-error', 'missing-input-secret', 'invalid-input-secret' );

	/** Visitor text for captcha_failed. Same as server.mjs. */
	const MSG_FAILED = 'Please complete the security check and try again.';

	/** Visitor text for captcha_unavailable. Same as server.mjs, with the owner address from settings. */
	const MSG_UNAVAILABLE = 'The security check is temporarily unavailable. Please try again in a few minutes or email %s.';

	/**
	 * CAPTCHA is configured when a site key is set. A missing, unreadable or wrong secret does NOT switch the check off:
	 * the widget is still required, and verify() then fails closed (503 captcha_unavailable). The settings page refuses to
	 * save a site key without a secret, so this state only comes from a salt change or a damaged blob.
	 *
	 * @return bool
	 */
	public static function enabled(): bool {
		return '' !== (string) TTLB_Settings::get( 'turnstile_site_key', '' );
	}

	/**
	 * Public site key for the widget, or null when the CAPTCHA is off. The secret is never returned.
	 *
	 * @return string|null
	 */
	public static function site_key(): ?string {
		return self::enabled() ? (string) TTLB_Settings::get( 'turnstile_site_key', '' ) : null;
	}

	/**
	 * Verifies one token with Cloudflare. Never throws.
	 *
	 * @param string $token Token from the widget.
	 * @param string $ip    Client IP. Sent only when known.
	 * @return array{ok:bool,reason:?string} reason is 'invalid' or 'unavailable' when ok is false.
	 */
	public static function verify( string $token, string $ip = '' ): array {
		try {
			TTLB_Util::ensure_runtime();
			$secret = TTLB_Settings::secret_value( 'turnstile_secret' );
			if ( null === $secret ) {
				return array( 'ok' => false, 'reason' => 'unavailable' );
			}
			$form = array(
				'secret'   => $secret,
				'response' => $token,
			);
			if ( '' !== $ip && 'unknown' !== $ip ) {
				$form['remoteip'] = $ip;
			}
			$res = wp_remote_post(
				self::SITEVERIFY_URL,
				array(
					'timeout'     => self::TIMEOUT,
					'redirection' => 0,
					'body'        => $form,
				)
			);
			if ( is_wp_error( $res ) || 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
				return array( 'ok' => false, 'reason' => 'unavailable' );
			}
			$data = json_decode( (string) wp_remote_retrieve_body( $res ), true );
			if ( ! is_array( $data ) ) {
				return array( 'ok' => false, 'reason' => 'unavailable' );
			}
			if ( true === ( $data['success'] ?? null ) ) {
				return array( 'ok' => true, 'reason' => null );
			}
			$codes = isset( $data['error-codes'] ) && is_array( $data['error-codes'] ) ? $data['error-codes'] : array();
			if ( array() !== array_intersect( self::SERVER_SIDE_CODES, $codes ) ) {
				return array( 'ok' => false, 'reason' => 'unavailable' );
			}
			return array( 'ok' => false, 'reason' => 'invalid' );
		} catch ( Throwable $e ) {
			error_log( 'TTLB Turnstile: verify failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return array( 'ok' => false, 'reason' => 'unavailable' );
		}
	}

	/**
	 * Checks the request body's turnstileToken. No-op when the CAPTCHA is off.
	 *
	 * @param array<string,mixed> $body Parsed body.
	 * @param string              $ip   Client IP.
	 * @return void
	 * @throws TTLB_Api_Error 400 captcha_failed, or 503 captcha_unavailable (fail closed).
	 */
	public static function require_captcha( array $body, string $ip ): void {
		if ( ! self::enabled() ) {
			return;
		}
		$token = $body['turnstileToken'] ?? null;
		if ( ! is_string( $token ) || '' === trim( $token ) || strlen( $token ) > self::TOKEN_MAX ) {
			throw new TTLB_Api_Error( 400, 'captcha_failed', self::MSG_FAILED );
		}
		$verdict = self::verify( trim( $token ), $ip );
		if ( $verdict['ok'] ) {
			return;
		}
		if ( 'unavailable' === $verdict['reason'] ) {
			$owner = (string) TTLB_Settings::get( 'owner_email', '' );
			$who   = '' !== $owner ? $owner : 'us';
			throw new TTLB_Api_Error( 503, 'captcha_unavailable', sprintf( self::MSG_UNAVAILABLE, $who ) );
		}
		throw new TTLB_Api_Error( 400, 'captcha_failed', self::MSG_FAILED );
	}
}
