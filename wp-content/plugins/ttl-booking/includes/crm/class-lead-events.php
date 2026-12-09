<?php
/**
 * Listeners that write other modules' events to the lead timeline. Modules fire the actions; they never call the CRM
 * tables directly. See wordpress/docs/ttlb-crm.md for the payloads.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Action handlers for ttlb_lead_event and ttlb_unsubscribed.
 */
final class TTLB_Lead_Events {

	/** Text of the timeline entry written for an unsubscribe (as the Node campaign engine). */
	const UNSUBSCRIBED_TEXT = 'Unsubscribed from campaign emails';

	/**
	 * Attaches the listeners. Called once from includes/crm/module.php.
	 *
	 * @return void
	 */
	public static function init(): void {
		add_action( 'ttlb_lead_event', array( __CLASS__, 'on_lead_event' ), 10, 2 );
		add_action( 'ttlb_unsubscribed', array( __CLASS__, 'on_unsubscribed' ), 10, 1 );
	}

	/**
	 * do_action( 'ttlb_lead_event', $type, $data ). $type is a timeline type (see TTLB_Leads::TIMELINE_TYPES). $data keys:
	 * email (required), name, company, website, phone, source (object), text, data (object), at (ISO string or ms).
	 * Failures are logged by class name only and never reach the caller. $data['result'] (stdClass, optional) reports back:
	 * id (string) on success, error = true on failure.
	 *
	 * @param string $type Timeline type.
	 * @param mixed  $data Event data.
	 * @return void
	 */
	public static function on_lead_event( $type, $data = array() ): void {
		if ( ! is_string( $type ) || ! is_array( $data ) ) {
			return;
		}
		// Reporting contract (chat and booking read these): result->id is the lead id on success; result->error = true when the
		// write failed (no id then, so the caller keeps the item pending and retries).
		$result = $data['result'] ?? null;
		unset( $data['result'] );
		try {
			$lead = TTLB_Leads::record_event( array_merge( $data, array( 'type' => $type ) ) );
			if ( $result instanceof stdClass && null !== $lead ) {
				$result->id = (string) $lead['id'];
			}
		} catch ( Throwable $e ) {
			self::log( $e );
			if ( $result instanceof stdClass ) {
				$result->error = true;
			}
		}
	}

	/**
	 * do_action( 'ttlb_unsubscribed', array( 'email' => ... ) ). Writes campaign.unsubscribed. Never creates a lead.
	 *
	 * @param mixed $data Array with email.
	 * @return void
	 */
	public static function on_unsubscribed( $data ): void {
		if ( ! is_array( $data ) || ! isset( $data['email'] ) ) {
			return;
		}
		try {
			TTLB_Leads::record_event(
				array(
					'email' => $data['email'],
					'type'  => 'campaign.unsubscribed',
					'text'  => self::UNSUBSCRIBED_TEXT,
				)
			);
		} catch ( Throwable $e ) {
			self::log( $e );
		}
	}

	/**
	 * Logs the exception class only: messages can echo visitor data.
	 *
	 * @param Throwable $e Exception.
	 * @return void
	 */
	private static function log( Throwable $e ): void {
		error_log( 'TTLB CRM: lead event not recorded (' . get_class( $e ) . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
	}
}
