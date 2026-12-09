<?php
/**
 * Slack incoming-webhook sender. The webhook URL is a secret: it is never logged.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Posts to Slack with a 10 second timeout and no redirects. Mirrors notify-slack.mjs.
 */
final class TTLB_Notify {

	/** Timeout in seconds (notify-slack.mjs uses 10 s). */
	const TIMEOUT = 10;

	/**
	 * The webhook setting (or wp-config constant) is a valid https URL.
	 *
	 * @return bool
	 */
	public static function configured(): bool {
		return TTLB_Util::is_http_url( (string) TTLB_Settings::secret_value( 'slack_webhook_url' ), true );
	}

	/**
	 * Posts a message. Failures are logged by code only and return false.
	 *
	 * @param string     $text   Fallback text (shown in notifications).
	 * @param array|null $blocks Optional Block Kit blocks.
	 * @return bool True on a 2xx response.
	 */
	public static function slack( string $text, ?array $blocks = null ): bool {
		TTLB_Util::ensure_runtime();
		$url = (string) TTLB_Settings::secret_value( 'slack_webhook_url' );
		if ( ! TTLB_Util::is_http_url( $url, true ) ) {
			return false;
		}
		$payload = array( 'text' => $text );
		if ( null !== $blocks ) {
			$payload['blocks'] = $blocks;
		}
		try {
			$res = wp_remote_post(
				$url,
				array(
					'timeout'     => self::TIMEOUT,
					'redirection' => 0,
					'headers'     => array( 'content-type' => 'application/json' ),
					'body'        => json_encode( $payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR ),
				)
			);
		} catch ( Throwable $e ) {
			error_log( 'TTLB Slack: request failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return false;
		}
		if ( is_wp_error( $res ) ) {
			error_log( 'TTLB Slack: request failed (' . $res->get_error_code() . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return false;
		}
		$code = (int) wp_remote_retrieve_response_code( $res );
		if ( $code < 200 || $code > 299 ) {
			error_log( 'TTLB Slack: HTTP ' . $code . '.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return false;
		}
		return true;
	}
}
