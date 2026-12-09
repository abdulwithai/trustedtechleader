<?php
/**
 * JSON responses and error shapes that match booking-server/src/server.mjs (sendJson, sendError).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * A finished HTTP response. The router adds the CORS headers and calls send().
 */
final class TTLB_Response {

	/** @var int */
	public $status;

	/** @var array<string,string> */
	public $headers;

	/** @var string|null Null for 204. */
	public $body;

	/**
	 * @param int                  $status  HTTP status.
	 * @param array<string,string> $headers Extra headers.
	 * @param string|null          $body    Response body.
	 */
	public function __construct( int $status, array $headers = array(), ?string $body = null ) {
		$this->status  = $status;
		$this->headers = $headers;
		$this->body    = $body;
	}

	/**
	 * Writes status, headers and body, then returns. The caller must exit afterwards.
	 *
	 * @param array<string,string> $extra Headers added before this response's own headers (for example CORS).
	 * @return void
	 */
	public function send( array $extra = array() ): void {
		while ( ob_get_level() > 0 ) {
			ob_end_clean();
		}
		if ( ! headers_sent() ) {
			header_remove( 'X-Powered-By' );
			if ( null === $this->body ) {
				// PHP adds text/html by default. A bodiless response (204 preflight) must not carry it, as in Node.
				header_remove( 'Content-Type' );
				header( 'Content-Type:' );
			}
			http_response_code( $this->status );
			foreach ( array_merge( $extra, $this->headers ) as $name => $value ) {
				header( $name . ': ' . $value, true );
			}
			if ( null !== $this->body ) {
				header( 'Content-Length: ' . strlen( $this->body ) );
			}
		}
		if ( null !== $this->body ) {
			echo $this->body; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON body, served with application/json.
		}
	}
}

/**
 * Thrown by handlers to answer with an error. The router turns it into the Node error shape.
 */
class TTLB_Api_Error extends RuntimeException {

	/** @var int */
	public $status;

	/** @var string */
	public $error_code;

	/** @var array<string,string> */
	public $headers;

	/**
	 * @param int                  $status  HTTP status (400 to 599).
	 * @param string               $code    Machine code, for example captcha_failed.
	 * @param string               $message Visitor-safe text. Empty uses the default for the code.
	 * @param array<string,string> $headers Extra headers, for example Retry-After.
	 */
	public function __construct( int $status, string $code, string $message = '', array $headers = array() ) {
		if ( '' === $message ) {
			// A code without a default message gets a generic text. tests/core.test.php fails on such codes, so this is a last resort.
			$message = TTLB_Http::message_for( $code );
			if ( '' === $message ) {
				$message = TTLB_Http::MESSAGES['internal_error'];
			}
		}
		parent::__construct( $message );
		$this->status     = $status;
		$this->error_code = $code;
		$this->headers    = $headers;
	}
}

/**
 * Builders for JSON responses and the {"error":code,"message":text} shape.
 */
final class TTLB_Http {

	/**
	 * Default messages, identical to booking-server/src/server.mjs and the captcha texts in its routes.
	 * Codes without a default need an explicit message.
	 */
	const MESSAGES = array(
		'invalid_json'           => 'The request body must be valid JSON.',
		'invalid_input'          => 'Some of the details are not valid. Please check them and try again.',
		'not_found'              => 'Not found.',
		'method_not_allowed'     => 'That method is not allowed for this endpoint.',
		'unsupported_media_type' => 'Send the request body as application/json.',
		'payload_too_large'      => 'The request is too large.',
		'rate_limited'           => 'Too many requests. Please wait a few minutes and try again.',
		'internal_error'         => 'Something went wrong. Please try again.',
		'captcha_failed'         => 'Please complete the security check and try again.',
		'captcha_unavailable'    => 'The security check is temporarily unavailable. Please try again in a few minutes or email us.',
		'unauthorized'           => 'Sign in to continue.',
		'invalid_credentials'    => 'That password is not correct.',
		'csrf_rejected'          => 'This request must come from the CRM page.',
		'forbidden'              => 'This request could not be verified. Please start again.',
		'slot_taken'             => 'Sorry, that time is no longer available. Please choose another slot.',
		'booking_limit'          => 'You already have the maximum number of upcoming calls booked. Reply to our email if you need more.',
		'booking_capacity'       => 'We are receiving a lot of bookings right now. Please try again later or email us.',
		'already_cancelled'      => 'This booking was already cancelled.',
		'too_late'               => 'This call can no longer be changed online. Reply to our email to make a change.',
		'range_too_large'        => 'The date range can be at most 31 days.',
		'contact_unavailable'    => 'The contact form is temporarily unavailable. Please email us instead.',
		'contact_failed'         => 'We could not send your message. Please email us instead.',
		'google_error'           => 'The calendar service is unavailable right now. Please try again shortly.',
		'invalid_token'          => 'This link is not valid. Reply to any email we sent and we will help.',
		'already_enrolled'       => 'This lead is already in this sequence.',
		'conversation_closed'    => 'Reopen this conversation before replying.',
		'duplicate'              => 'A lead with this email already exists.',
		'no_key'                 => 'Save a Gemini API key first.',
		'not_active'             => 'Activate the sequence before enrolling leads.',
		'suppressed'             => 'This address has unsubscribed or been suppressed.',
		'slug_taken'             => 'Another form already uses this link name (slug). Choose a different one.',
		'chat_busy'              => 'Chat is busy right now. Please use the contact form and we will reply as soon as we can.',
		'ai_settings_unavailable' => 'Saving a key needs the CRM session secret on the server.',
		'postal_address_missing' => 'Campaign emails are refused until a postal address is set on the server.',
		'template_in_use'        => 'This template is used by a sequence or an open broadcast. Remove it from those first.',
		'not_editable'           => 'Only drafts can be edited. Unschedule or cancel it first.',
		'not_deletable'          => 'Only drafts can be deleted. Cancel a scheduled broadcast instead.',
		'not_cancellable'        => 'This broadcast has already finished.',
		'not_schedulable'        => 'This broadcast cannot be scheduled.',
		'not_unschedulable'      => 'Only scheduled broadcasts can be unscheduled.',
	);

	/**
	 * Every code used on the public API and by modules. The test suite fails when one of them has no default message.
	 *
	 * @return string[]
	 */
	public static function codes(): array {
		return array_keys( self::MESSAGES );
	}

	/**
	 * Forces a JSON object ({}) for an empty or list-like array. A plain empty array encodes as [] in json_encode.
	 * Use it for every JSON object in a response that may be empty, for example a map of settings.
	 *
	 * @param array<string,mixed> $data Data. Numeric keys produce object keys such as "0".
	 * @return stdClass
	 */
	public static function obj( array $data = array() ): stdClass {
		return (object) $data;
	}

	/** Message for the object-body check (JSON that is not an object). */
	const MESSAGE_NOT_OBJECT = 'The request body must be a JSON object.';

	/**
	 * Default message for a code.
	 *
	 * @param string $code Error code.
	 * @return string
	 */
	public static function message_for( string $code ): string {
		return self::MESSAGES[ $code ] ?? '';
	}

	/**
	 * JSON success response. Sets Content-Type, Cache-Control no-store and X-Content-Type-Options nosniff, as sendJson does.
	 * An empty top-level array is encoded as {}.
	 *
	 * @param mixed                $data    Payload.
	 * @param int                  $status  HTTP status.
	 * @param array<string,string> $headers Extra headers (override the defaults).
	 * @return TTLB_Response
	 */
	public static function json( $data, int $status = 200, array $headers = array() ): TTLB_Response {
		if ( is_array( $data ) && array() === $data ) {
			$data = new stdClass();
		}
		$body = json_encode(
			$data,
			JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS | JSON_THROW_ON_ERROR
		);
		$base = array(
			'Content-Type'           => 'application/json; charset=utf-8',
			'Cache-Control'          => 'no-store',
			'X-Content-Type-Options' => 'nosniff',
		);
		return new TTLB_Response( $status, array_merge( $base, $headers ), $body );
	}

	/**
	 * Error response: {"error":"<code>","message":"<text>"} plus any extra fields. Recognised $extra keys:
	 * 'message' (text, default from MESSAGES) and 'headers' (extra response headers). Other keys are added to the body.
	 *
	 * @param int                  $status HTTP status.
	 * @param string               $code   Machine code.
	 * @param array<string,mixed>  $extra  See above.
	 * @return TTLB_Response
	 */
	public static function error( int $status, string $code, array $extra = array() ): TTLB_Response {
		$headers = isset( $extra['headers'] ) && is_array( $extra['headers'] ) ? $extra['headers'] : array();
		$message = isset( $extra['message'] ) && is_string( $extra['message'] ) ? $extra['message'] : self::message_for( $code );
		unset( $extra['headers'], $extra['message'] );
		$payload = array_merge( array( 'error' => $code, 'message' => $message ), $extra );
		return self::json( $payload, $status, $headers );
	}
}
