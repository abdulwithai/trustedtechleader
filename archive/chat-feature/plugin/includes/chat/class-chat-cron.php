<?php
/**
 * Chat maintenance jobs on WP cron: prune every 6 hours, lead retry every 10 minutes. Same semantics as the Node jobs
 * 'prune' and 'ai-lead-retry' (booking-server/src/features/chat/index.mjs). A failure is logged by class name only.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Cron callbacks for the chat.
 */
final class TTLB_Chat_Cron {

	/** Prune interval in seconds (6 hours). */
	const PRUNE_SECONDS = 21600;

	/** Lead retry interval in seconds (10 minutes). */
	const RETRY_SECONDS = 600;

	/**
	 * Registers the two events. Called on every normal request, as TTLB_Cron requires.
	 *
	 * @return void
	 */
	public static function schedule(): void {
		TTLB_Cron::schedule( 'ttlb_chat_prune', self::PRUNE_SECONDS );
		TTLB_Cron::schedule( 'ttlb_chat_retry', self::RETRY_SECONDS );
	}

	/**
	 * Hooks the callbacks. Called from the module loader.
	 *
	 * @return void
	 */
	public static function hook(): void {
		add_action( 'ttlb_chat_prune', array( __CLASS__, 'prune' ) );
		add_action( 'ttlb_chat_retry', array( __CLASS__, 'retry' ) );
	}

	/**
	 * Closes idle conversations and deletes old closed ones.
	 *
	 * @return void
	 */
	public static function prune(): void {
		try {
			TTLB_Chat_Core::prune();
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat: prune failed (' . get_class( $e ) . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * Retries lead saves for confirmed conversations.
	 *
	 * @return void
	 */
	public static function retry(): void {
		try {
			TTLB_Chat_Core::retry_qualified_leads();
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat: lead retry failed (' . get_class( $e ) . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}
}
