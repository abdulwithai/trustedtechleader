<?php
/**
 * Public chat routes: POST /chat/start, POST /chat/send, GET /chat/poll, POST /chat/identify. Same URLs, limiters, validation
 * order, status codes and response shapes as booking-server/src/features/chat/index.mjs.
 *
 * The poll token is read only from the X-Chat-Token header. A token in the query string is never read.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Route handlers for the public chat API.
 */
final class TTLB_Chat_Routes {

	/**
	 * Registers the four routes. Called from the ttlb_register_routes action.
	 *
	 * @return void
	 */
	public static function register(): void {
		TTLB_Router::add(
			'POST',
			'/chat/start',
			array( __CLASS__, 'start' ),
			array(
				'limiter' => 'contact',
				'captcha' => true,
			)
		);
		TTLB_Router::add( 'POST', '/chat/send', array( __CLASS__, 'send' ), array( 'limiter' => 'chat' ) );
		TTLB_Router::add(
			'GET',
			'/chat/poll',
			array( __CLASS__, 'poll' ),
			array(
				'limiter' => 'chatPoll',
				'body'    => false,
			)
		);
		TTLB_Router::add( 'POST', '/chat/identify', array( __CLASS__, 'identify' ), array( 'limiter' => 'chat' ) );
	}

	/**
	 * POST /chat/start. A filled honeypot gets a plausible answer (201, no 'ai' field) and nothing is stored. Otherwise the
	 * CAPTCHA runs after validation, inside the core, before any write.
	 *
	 * @param TTLB_Request $request Request.
	 * @return TTLB_Response
	 */
	public static function start( TTLB_Request $request ): TTLB_Response {
		$body = $request->json();
		if ( is_string( $body['hp'] ?? null ) && '' !== trim( $body['hp'] ) ) {
			return TTLB_Http::json(
				array(
					'id'         => TTLB_Util::id(),
					'token'      => TTLB_Util::token(),
					'messages'   => array(),
					'status'     => 'open',
					'emailKnown' => false,
					'askEmail'   => false,
				),
				201
			);
		}
		$source = isset( $body['source'] ) && is_array( $body['source'] ) && ( array() === $body['source'] || ! array_is_list( $body['source'] ) ) ? $body['source'] : null;
		$ip     = $request->ip();
		$out    = TTLB_Chat_Core::start(
			array(
				'name'   => $body['name'] ?? null,
				'email'  => $body['email'] ?? null,
				'text'   => $body['text'] ?? null,
				'source' => $source,
			),
			static function () use ( $body, $ip ): void {
				TTLB_Turnstile::require_captcha( $body, $ip );
			}
		);
		return TTLB_Http::json( $out, 201 );
	}

	/**
	 * POST /chat/send. A visitor message. Reopens a closed conversation.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,mixed>
	 */
	public static function send( TTLB_Request $request ): array {
		$body = $request->json();
		return TTLB_Chat_Core::send(
			array(
				'id'    => $body['id'] ?? null,
				'token' => $body['token'] ?? null,
				'text'  => $body['text'] ?? null,
			)
		);
	}

	/**
	 * GET /chat/poll?id=&after=. Token in X-Chat-Token only.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,mixed>
	 */
	public static function poll( TTLB_Request $request ): array {
		return TTLB_Chat_Core::poll(
			array(
				'id'    => $request->query_value( 'id' ) ?? '',
				'token' => $request->header( 'x-chat-token' ),
				'after' => $request->query_value( 'after' ) ?? '',
			)
		);
	}

	/**
	 * POST /chat/identify. Sets the name and email of the visitor.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,mixed>
	 */
	public static function identify( TTLB_Request $request ): array {
		$body = $request->json();
		return TTLB_Chat_Core::identify(
			array(
				'id'    => $body['id'] ?? null,
				'token' => $body['token'] ?? null,
				'name'  => $body['name'] ?? null,
				'email' => $body['email'] ?? null,
			)
		);
	}
}
