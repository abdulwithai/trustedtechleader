<?php
/**
 * Public booking and contact routes. Registered on ttlb_register_routes, so they answer under /api/booking and
 * /wpapi/booking exactly like booking-server/src/server.mjs: same paths, limiter buckets, validation order, honeypot,
 * CAPTCHA position and status codes.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Handlers return an array (sent as 200 JSON) or a TTLB_Response (for 201 and the honeypot), or throw TTLB_Api_Error.
 */
final class TTLB_Booking_Routes {

	/**
	 * Registers the routes. Hooked to ttlb_register_routes in module.php.
	 *
	 * @return void
	 */
	public static function register(): void {
		TTLB_Router::add( 'GET', '/config', array( __CLASS__, 'config' ), array( 'limiter' => 'reads' ) );
		TTLB_Router::add( 'GET', '/slots', array( __CLASS__, 'slots' ), array( 'limiter' => 'reads' ) );
		TTLB_Router::add( 'POST', '/manage', array( __CLASS__, 'manage' ), array( 'limiter' => 'manage' ) );
		TTLB_Router::add( 'POST', '/book', array( __CLASS__, 'book' ), array( 'limiter' => 'writes', 'captcha' => true ) );
		TTLB_Router::add( 'POST', '/cancel', array( __CLASS__, 'cancel' ), array( 'limiter' => 'writes' ) );
		TTLB_Router::add( 'POST', '/reschedule', array( __CLASS__, 'reschedule' ), array( 'limiter' => 'writes' ) );
		TTLB_Router::add( 'POST', '/contact', array( __CLASS__, 'contact' ), array( 'limiter' => 'contact', 'captcha' => true ) );
		TTLB_Router::add( 'GET', '/calendar.ics', array( 'TTLB_Calendar', 'feed' ), array( 'limiter' => 'reads' ) );
	}

	/**
	 * GET /config.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,mixed>
	 */
	public static function config( TTLB_Request $request ): array {
		unset( $request );
		return array(
			'meetingMinutes'    => (int) TTLB_Settings::get('meeting_minutes'),
			'ownerName'         => TTLB_Booking_Service::owner_name(),
			'maxDaysAhead'      => (int) TTLB_Settings::get('max_days_ahead'),
			'emailEnabled'      => TTLB_Mail::configured(),
			'turnstileSiteKey'  => TTLB_Turnstile::site_key(),
		);
	}

	/**
	 * GET /slots?from=&to= with an optional X-Booking-Token header.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,mixed>
	 */
	public static function slots( TTLB_Request $request ): array {
		$range  = TTLB_Validate::slots_query( $request->query );
		$header = $request->header( 'x-booking-token' );
		$token  = null === $header ? null : TTLB_Text::js_trim( $header );
		return array(
			'slots' => TTLB_Booking_Service::free_slots( $range['from'], $range['to'], $token ),
		);
	}

	/**
	 * POST /manage.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,mixed>
	 */
	public static function manage( TTLB_Request $request ): array {
		return TTLB_Booking_Service::manage( TTLB_Validate::manage_input( $request->json() ) );
	}

	/**
	 * POST /book. Honeypot first (a fake success), then validation, then CAPTCHA, then the booking (cap, slot, limit).
	 *
	 * @param TTLB_Request $request Request.
	 * @return TTLB_Response
	 */
	public static function book( TTLB_Request $request ): TTLB_Response {
		$body = $request->json();
		if ( TTLB_Validate::is_honeypot( $body ) ) {
			$submitted = isset( $body['start'] ) && is_string( $body['start'] ) ? self::safe_instant( $body['start'] ) : null;
			$start_ms  = $submitted ?? TTLB_Booking_Service::now_ms();
			$end_ms    = $start_ms + TTLB_Booking_Service::availability()['meetingMinutes'] * TTLB_Slots::MIN_MS;
			return TTLB_Http::json(
				array(
					'ok'      => true,
					'booking' => array(
						'start'     => TTLB_Booking_Service::iso( $start_ms ),
						'end'       => TTLB_Booking_Service::iso( $end_ms ),
						'meetLink'  => null,
						'manageUrl' => TTLB_Booking_Service::public_site_url() . '/book/',
					),
				),
				200
			);
		}
		$input = TTLB_Validate::book_input( $body );
		$request->require_captcha();
		$result = TTLB_Booking_Service::book( $input );
		return TTLB_Http::json( array( 'ok' => true, 'booking' => $result['booking'] ), 201 );
	}

	/**
	 * POST /cancel.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,bool>
	 */
	public static function cancel( TTLB_Request $request ): array {
		$input = TTLB_Validate::cancel_input( $request->json() );
		return TTLB_Booking_Service::cancel( $input['token'], $input['reason'] );
	}

	/**
	 * POST /reschedule.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,mixed>
	 */
	public static function reschedule( TTLB_Request $request ): array {
		$input = TTLB_Validate::reschedule_input( $request->json() );
		return TTLB_Booking_Service::reschedule( $input['token'], $input['startMs'] );
	}

	/**
	 * POST /contact. Honeypot returns ok without sending. Otherwise: validation, CAPTCHA, then Slack, owner email and the
	 * lead event are attempted. Delivered when any one of them works.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,bool>
	 */
	public static function contact( TTLB_Request $request ): array {
		$body = $request->json();
		if ( TTLB_Validate::is_honeypot( $body ) ) {
			return array( 'ok' => true );
		}
		$data = TTLB_Validate::contact_input( $body );
		$request->require_captcha();

		$recipients  = TTLB_Booking_Service::owner_recipients();
		$slack_ready = TTLB_Notify::configured();
		$email_ready = TTLB_Mail::configured() && array() !== $recipients;
		$lead_ready  = false !== has_action( 'ttlb_lead_event' );
		if ( ! $slack_ready && ! $email_ready && ! $lead_ready ) {
			throw new TTLB_Api_Error( 503, 'contact_unavailable', 'The contact form is temporarily unavailable. Please email us instead.' );
		}

		$delivered = false;
		if ( $slack_ready ) {
			$slack = TTLB_Templates::contact_slack( $data );
			if ( TTLB_Notify::slack( $slack['text'], $slack['blocks'] ) ) {
				$delivered = true;
			} else {
				error_log( 'TTLB contact: Slack send failed.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
		if ( $email_ready ) {
			$mail = TTLB_Templates::contact_email( $data );
			if ( TTLB_Mail::send( $recipients, $mail['subject'], $mail['html'], $mail['text'], array( 'reply_to' => $data['email'] ) ) ) {
				$delivered = true;
			} else {
				error_log( 'TTLB contact: email send failed.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
		if ( $lead_ready ) {
			// The listener may set $event['result']->id to report a stored lead (the pattern the lead listeners follow). A listener
			// that swallows its own errors reports nothing, and then the lead does not count as delivered.
			$result       = new stdClass();
			$result->id   = null;
			$event        = array(
				'email'   => $data['email'],
				'name'    => $data['name'],
				'phone'   => $data['phone'],
				'company' => $data['company'],
				'source'  => null,
				'type'    => 'contact.message',
				'text'    => $data['message'],
				'data'    => array(),
				'result'  => $result,
			);
			try {
				do_action( 'ttlb_lead_event', 'contact.message', $event );
				if ( is_string( $result->id ) && '' !== $result->id ) {
					$delivered = true;
				} else {
					error_log( 'TTLB contact: lead not confirmed by the CRM listener.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				}
			} catch ( Throwable $e ) {
				error_log( 'TTLB contact: lead event failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
		if ( ! $delivered ) {
			throw new TTLB_Api_Error( 502, 'contact_failed', 'We could not send your message. Please email us instead.' );
		}
		return array( 'ok' => true );
	}

	/**
	 * A timestamp for the honeypot reply, or null when it does not parse.
	 *
	 * @param string $value Input.
	 * @return int|null
	 */
	private static function safe_instant( string $value ): ?int {
		try {
			return TTLB_Validate::parse_instant( $value, 'start' );
		} catch ( TTLB_Api_Error $e ) {
			return null;
		}
	}
}
