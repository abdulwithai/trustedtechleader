<?php
/**
 * Gemini client and output checks: parse_output, to_contents, the request shape and the key rule, retries, deadlines,
 * thinking config, Google error reading, and the model-output scope checks through the core (fake transport only).
 * Ported from booking-server/test/chat-ai.test.mjs (the "Gemini client" and "reply length" and "scope" sections).
 *
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/ai.test.php
 *
 * No network: every client here gets an injected transport (the client option 'transport'), and the core tests use the
 * fake transport filter ttlb_chat_ai_http.
 *
 * @package TTLB
 */

require_once TTLB_DIR . 'tests/chat/harness.php';

$ttlb_t_state = ttlb_t_file_begin();

/**
 * One client call with a transport. Returns array{result:?array,error:?Throwable,calls:array}.
 *
 * @param string   $model     Model id.
 * @param callable $transport Transport (receives the request array).
 * @param array    $opts      Client options.
 * @param string   $key       Key (defaults to the test key).
 * @return array{result:?array,error:?Throwable,calls:array}
 */
function ttlb_t_client_run( string $model, callable $transport, array $opts = array(), string $key = TTLB_T_KEY ): array {
	$calls = array();
	$wrap  = static function ( array $req ) use ( &$calls, $transport ): array {
		$calls[] = $req;
		return $transport( $req );
	};
	$client = TTLB_Chat_Ai::client( $key, $model, array_merge( array( 'transport' => $wrap, 'retry_delay_ms' => 0 ), $opts ) );
	$turn   = array(
		'system'  => 'sys',
		'history' => array(
			array(
				'from' => 'visitor',
				'text' => 'hi',
			),
		),
	);
	$result = null;
	$error  = null;
	try {
		$result = $client->reply( $turn );
	} catch ( Throwable $e ) {
		$error = $e;
	}
	return array(
		'result' => $result,
		'error'  => $error,
		'calls'  => $calls,
	);
}

/**
 * Body of a request as an array.
 *
 * @param array<string,mixed> $req Request.
 * @return array<string,mixed>
 */
function ttlb_t_body( array $req ): array {
	$decoded = json_decode( (string) $req['body'], true );
	return is_array( $decoded ) ? $decoded : array();
}

/**
 * Runs a callable and returns the TTLB_Chat_Ai_Error code it threw, or '' when it threw another thing or nothing.
 *
 * @param callable $fn Code.
 * @return string
 */
function ttlb_t_ai_code( callable $fn ): string {
	try {
		$fn();
		return '';
	} catch ( TTLB_Chat_Ai_Error $e ) {
		return $e->error_code;
	} catch ( Throwable $e ) {
		return 'other:' . get_class( $e );
	}
}

$ttlb_t_ok_text = wp_json_encode( ttlb_t_answer( 'Hello there.' ), JSON_UNESCAPED_UNICODE );
$ttlb_t_ok      = static function () use ( $ttlb_t_ok_text ): array {
	return ttlb_t_gem( $ttlb_t_ok_text );
};

// ----- parse_output ---------------------------------------------------------------------------------------------------

ttlb_t_test(
	'parse_output: valid answer is returned with reply, lead and stage',
	static function (): void {
		$out = TTLB_Chat_Ai::parse_output( wp_json_encode( ttlb_t_answer( 'Hi Ana', array( 'name' => 'Ana' ), 'confirming' ) ) );
		ttlb_t_eq( 'reply kept', 'Hi Ana', $out['reply'] );
		ttlb_t_eq( 'lead name kept', 'Ana', $out['lead']['name'] );
		ttlb_t_eq( 'stage kept', 'confirming', $out['stage'] );
		ttlb_t_eq( 'lead has the five keys', array( 'name', 'email', 'phone', 'company', 'requirements' ), array_keys( $out['lead'] ) );
	}
);

ttlb_t_test(
	'parse_output: refused shapes all give ai_bad_output',
	static function (): void {
		$cases = array(
			'not JSON'          => 'this is not json',
			'a JSON number'     => '5',
			'a JSON list'       => '[1,2]',
			'a JSON string'     => '"text"',
			'reply empty'       => wp_json_encode( ttlb_t_answer( '' ) ),
			'reply missing'     => wp_json_encode( array( 'lead' => array(), 'stage' => 'gathering' ) ),
			'reply over 1500'   => wp_json_encode( ttlb_t_answer( str_repeat( 'x', 1501 ) ) ),
			'lead not an object' => wp_json_encode( array( 'reply' => 'hi', 'lead' => 'x', 'stage' => 'gathering' ) ),
			'stage not allowed' => wp_json_encode( array( 'reply' => 'hi', 'lead' => array(), 'stage' => 'done' ) ),
			'stage missing'     => wp_json_encode( array( 'reply' => 'hi', 'lead' => array() ) ),
			'lead field not a string' => wp_json_encode( array( 'reply' => 'hi', 'lead' => array( 'name' => 5 ), 'stage' => 'gathering' ) ),
		);
		foreach ( $cases as $label => $text ) {
			ttlb_t_eq( 'parse_output refuses: ' . $label, 'ai_bad_output', ttlb_t_ai_code( static function () use ( $text ): void {
				TTLB_Chat_Ai::parse_output( $text );
			} ) );
		}
	}
);

ttlb_t_test(
	'parse_output: a reply of exactly 1500 characters is accepted',
	static function (): void {
		$out = TTLB_Chat_Ai::parse_output( wp_json_encode( ttlb_t_answer( str_repeat( 'x', 1500 ) ) ) );
		ttlb_t_eq( 'reply of 1500 accepted', 1500, mb_strlen( $out['reply'], 'UTF-8' ) );
	}
);

ttlb_t_test(
	'parse_output: lead fields are cut to their caps (100, 254, 50, 200, 2000)',
	static function (): void {
		$out = TTLB_Chat_Ai::parse_output(
			wp_json_encode(
				ttlb_t_answer(
					'ok',
					array(
						'name'         => str_repeat( 'n', 500 ),
						'email'        => str_repeat( 'e', 300 ),
						'phone'        => str_repeat( '1', 80 ),
						'company'      => str_repeat( 'c', 300 ),
						'requirements' => str_repeat( 'r', 2500 ),
					),
					'confirming'
				)
			)
		);
		ttlb_t_eq( 'name cut to 100', 100, mb_strlen( $out['lead']['name'], 'UTF-8' ) );
		ttlb_t_eq( 'email cut to 254', 254, mb_strlen( $out['lead']['email'], 'UTF-8' ) );
		ttlb_t_eq( 'phone cut to 50', 50, mb_strlen( $out['lead']['phone'], 'UTF-8' ) );
		ttlb_t_eq( 'company cut to 200', 200, mb_strlen( $out['lead']['company'], 'UTF-8' ) );
		ttlb_t_eq( 'requirements cut to 2000', 2000, mb_strlen( $out['lead']['requirements'], 'UTF-8' ) );
	}
);

// ----- to_contents ----------------------------------------------------------------------------------------------------

ttlb_t_test(
	'to_contents: visitor is user, bot and owner are model, runs merge, leading model turns dropped',
	static function (): void {
		$contents = TTLB_Chat_Ai::to_contents(
			array(
				array(
					'from' => 'bot',
					'text' => 'Greeting',
				),
				array(
					'from' => 'bot',
					'text' => 'Rule answer',
				),
				array(
					'from' => 'visitor',
					'text' => 'Hi',
				),
				array(
					'from' => 'visitor',
					'text' => 'Still me',
				),
				array(
					'from' => 'owner',
					'text' => 'Human reply',
				),
			)
		);
		ttlb_t_eq( 'two turns after dropping leading model turns', array( 'user', 'model' ), array_column( $contents, 'role' ) );
		ttlb_t_eq( 'visitor run merged with a newline', "Hi\nStill me", $contents[0]['parts'][0]['text'] );
		ttlb_t_eq( 'owner text is a model turn', 'Human reply', $contents[1]['parts'][0]['text'] );
	}
);

// ----- request shape and the key rule -----------------------------------------------------------------------------------

ttlb_t_test(
	'client: the key is only in the x-goog-api-key header, never in the URL or the body',
	static function () use ( $ttlb_t_ok ): void {
		$run = ttlb_t_client_run( 'gemini-3.5-flash', $ttlb_t_ok );
		ttlb_t_check( 'client returned an answer', null === $run['error'] && is_array( $run['result'] ) );
		ttlb_t_eq( 'one call', 1, count( $run['calls'] ) );
		$req = $run['calls'][0];
		ttlb_t_check( 'header x-goog-api-key carries the test key', ( $req['headers']['x-goog-api-key'] ?? '' ) === TTLB_T_KEY );
		ttlb_t_eq( 'content type is JSON', 'application/json', $req['headers']['Content-Type'] ?? '' );
		ttlb_t_check( 'URL does not contain the key', ! str_contains( (string) $req['url'], TTLB_T_KEY ) );
		ttlb_t_check( 'body does not contain the key', ! str_contains( (string) $req['body'], TTLB_T_KEY ) );
		ttlb_t_check( 'URL ends with the generateContent path', str_ends_with( (string) $req['url'], '/v1beta/models/gemini-3.5-flash:generateContent' ), (string) $req['url'] );
		$body = ttlb_t_body( $req );
		ttlb_t_eq( 'responseMimeType is JSON', 'application/json', $body['generationConfig']['responseMimeType'] ?? '' );
		ttlb_t_eq( 'first content is a user turn', 'user', $body['contents'][0]['role'] ?? '' );
		ttlb_t_eq( 'maxOutputTokens is 2048', 2048, $body['generationConfig']['maxOutputTokens'] ?? 0 );
	}
);

ttlb_t_test(
	'client: thinking config per model family (2.5 budget 0, 3.x minimal, other none)',
	static function () use ( $ttlb_t_ok ): void {
		ttlb_t_eq( 'gemini-2.5 uses thinkingBudget 0', array( 'thinkingBudget' => 0 ), TTLB_Chat_Ai::thinking_config_for( 'gemini-2.5-flash' ) );
		ttlb_t_eq( 'gemini-3 uses thinkingLevel minimal', array( 'thinkingLevel' => 'minimal' ), TTLB_Chat_Ai::thinking_config_for( 'gemini-3.5-flash' ) );
		ttlb_t_eq( 'other family sends none', null, TTLB_Chat_Ai::thinking_config_for( 'gemini-x-1' ) );
		$run = ttlb_t_client_run( 'gemini-x-1', $ttlb_t_ok );
		ttlb_t_eq( 'request for an other model has no thinkingConfig', false, isset( ttlb_t_body( $run['calls'][0] )['generationConfig']['thinkingConfig'] ) );
	}
);

ttlb_t_test(
	'client: gemini-2.5 400 with thinkingConfig is retried once without it, then remembered',
	static function () use ( $ttlb_t_ok ): void {
		TTLB_Chat_Ai::$thinking_rejected = array();
		$n     = 0;
		$run   = ttlb_t_client_run(
			'gemini-2.5-flash',
			static function ( array $req ) use ( &$n, $ttlb_t_ok ): array {
				++$n;
				return 1 === $n ? ttlb_t_http( 400, '{"error":{"status":"INVALID_ARGUMENT","message":"bad thinking"}}' ) : $ttlb_t_ok();
			}
		);
		ttlb_t_check( 'first reply succeeds after the retry', null === $run['error'] && 'Hello there.' === ( $run['result']['reply'] ?? '' ) );
		ttlb_t_eq( 'two calls for the first reply', 2, count( $run['calls'] ) );
		ttlb_t_eq( 'first call sent thinkingBudget 0', array( 'thinkingBudget' => 0 ), ttlb_t_body( $run['calls'][0] )['generationConfig']['thinkingConfig'] ?? null );
		ttlb_t_eq( 'retry sent no thinkingConfig', false, isset( ttlb_t_body( $run['calls'][1] )['generationConfig']['thinkingConfig'] ) );
		ttlb_t_eq( 'retry keeps maxOutputTokens 2048', 2048, ttlb_t_body( $run['calls'][1] )['generationConfig']['maxOutputTokens'] ?? 0 );
		$run2 = ttlb_t_client_run( 'gemini-2.5-flash', $ttlb_t_ok );
		ttlb_t_eq( 'later call omits thinkingConfig (rejection remembered)', false, isset( ttlb_t_body( $run2['calls'][0] )['generationConfig']['thinkingConfig'] ) );
		TTLB_Chat_Ai::$thinking_rejected = array();
	}
);

ttlb_t_test(
	'client: a 503 is retried once as the same request, then succeeds',
	static function () use ( $ttlb_t_ok ): void {
		$n   = 0;
		$run = ttlb_t_client_run(
			'gemini-3.5-flash',
			static function () use ( &$n, $ttlb_t_ok ): array {
				++$n;
				return 1 === $n ? ttlb_t_http( 503, '{}' ) : $ttlb_t_ok();
			}
		);
		ttlb_t_check( '503 then answer succeeds', null === $run['error'] && is_array( $run['result'] ) );
		ttlb_t_eq( 'exactly 2 calls', 2, count( $run['calls'] ) );
		ttlb_t_eq( 'retry sends the same body', $run['calls'][0]['body'], $run['calls'][1]['body'] );
	}
);

ttlb_t_test(
	'client: a 503 twice gives ai_http_503 after exactly 2 calls',
	static function (): void {
		$run = ttlb_t_client_run( 'gemini-3.5-flash', static function (): array {
			return ttlb_t_http( 503, '{}' );
		} );
		ttlb_t_eq( '503 twice gives ai_http_503', 'ai_http_503', $run['error'] instanceof TTLB_Chat_Ai_Error ? $run['error']->error_code : '' );
		ttlb_t_eq( '2 calls', 2, count( $run['calls'] ) );
	}
);

ttlb_t_test(
	'client: a 429 is retried once; a 429 twice gives ai_http_429 after 2 calls',
	static function () use ( $ttlb_t_ok ): void {
		$n   = 0;
		$run = ttlb_t_client_run(
			'gemini-3.5-flash',
			static function () use ( &$n, $ttlb_t_ok ): array {
				++$n;
				return 1 === $n ? ttlb_t_http( 429, '{}' ) : $ttlb_t_ok();
			}
		);
		ttlb_t_check( '429 then answer succeeds', null === $run['error'] && is_array( $run['result'] ) );
		ttlb_t_eq( '429 once: 2 calls', 2, count( $run['calls'] ) );
		$twice = ttlb_t_client_run( 'gemini-3.5-flash', static function (): array {
			return ttlb_t_http( 429, '{}' );
		} );
		ttlb_t_eq( '429 twice gives ai_http_429', 'ai_http_429', $twice['error'] instanceof TTLB_Chat_Ai_Error ? $twice['error']->error_code : '' );
		ttlb_t_eq( '429 twice: 2 calls', 2, count( $twice['calls'] ) );
	}
);

ttlb_t_test(
	'client: a timeout and a network error are each retried once, then fail after 2 calls',
	static function (): void {
		foreach ( array( 'ai_timeout', 'ai_network' ) as $code ) {
			$run = ttlb_t_client_run(
				'gemini-3.5-flash',
				static function () use ( $code ): array {
					throw new TTLB_Chat_Ai_Error( $code, 'fixed text' );
				}
			);
			ttlb_t_eq( $code . ' after retry gives the same code', $code, $run['error'] instanceof TTLB_Chat_Ai_Error ? $run['error']->error_code : '' );
			ttlb_t_eq( $code . ' made 2 calls', 2, count( $run['calls'] ) );
		}
	}
);

ttlb_t_test(
	'client: a stall then a good answer succeeds on the retry',
	static function () use ( $ttlb_t_ok ): void {
		$n   = 0;
		$run = ttlb_t_client_run(
			'gemini-3.5-flash',
			static function () use ( &$n, $ttlb_t_ok ): array {
				++$n;
				if ( 1 === $n ) {
					throw new TTLB_Chat_Ai_Error( 'ai_timeout', 'Chat AI timed out' );
				}
				return $ttlb_t_ok();
			}
		);
		ttlb_t_check( 'timeout then answer succeeds', null === $run['error'] && 'Hello there.' === ( $run['result']['reply'] ?? '' ) );
		ttlb_t_eq( '2 calls', 2, count( $run['calls'] ) );
	}
);

ttlb_t_test(
	'client: the overall deadline is respected (no overload retry when the wait would pass it)',
	static function (): void {
		$run = ttlb_t_client_run(
			'gemini-3.5-flash',
			static function (): array {
				return ttlb_t_http( 503, '{}' );
			},
			array(
				'deadline_ms'    => 50,
				'retry_delay_ms' => 200,
			)
		);
		ttlb_t_eq( 'deadline gives ai_timeout', 'ai_timeout', $run['error'] instanceof TTLB_Chat_Ai_Error ? $run['error']->error_code : '' );
		ttlb_t_eq( 'only 1 call was made', 1, count( $run['calls'] ) );
	}
);

ttlb_t_test(
	'client: SAFETY, a block reason and no candidates give ai_blocked; MAX_TOKENS gives ai_bad_output',
	static function (): void {
		$safety = ttlb_t_client_run( 'gemini-3.5-flash', static function (): array {
			return ttlb_t_gem( '{"reply":"x"', 'SAFETY' );
		} );
		ttlb_t_eq( 'SAFETY finish gives ai_blocked', 'ai_blocked', $safety['error'] instanceof TTLB_Chat_Ai_Error ? $safety['error']->error_code : '' );
		$block = ttlb_t_client_run( 'gemini-3.5-flash', static function (): array {
			return ttlb_t_http( 200, '{"promptFeedback":{"blockReason":"SAFETY"}}' );
		} );
		ttlb_t_eq( 'blockReason gives ai_blocked', 'ai_blocked', $block['error'] instanceof TTLB_Chat_Ai_Error ? $block['error']->error_code : '' );
		$none = ttlb_t_client_run( 'gemini-3.5-flash', static function (): array {
			return ttlb_t_http( 200, '{"promptFeedback":{}}' );
		} );
		ttlb_t_eq( 'no candidates gives ai_blocked', 'ai_blocked', $none['error'] instanceof TTLB_Chat_Ai_Error ? $none['error']->error_code : '' );
		$max = ttlb_t_client_run( 'gemini-3.5-flash', static function (): array {
			return ttlb_t_gem( '{"reply":"Hel', 'MAX_TOKENS' );
		} );
		ttlb_t_eq( 'MAX_TOKENS gives ai_bad_output', 'ai_bad_output', $max['error'] instanceof TTLB_Chat_Ai_Error ? $max['error']->error_code : '' );
	}
);

ttlb_t_test(
	'client: a Google 400 gives reason and cleaned detail, the key is removed, the message stays fixed',
	static function (): void {
		$message = 'API key not valid: ' . TTLB_T_KEY . "\n\tplease   pass a valid key.";
		$body    = wp_json_encode(
			array(
				'error' => array(
					'code'    => 400,
					'status'  => 'INVALID_ARGUMENT',
					'message' => $message,
					'details' => array(
						array(
							'@type'  => 'type.googleapis.com/google.rpc.ErrorInfo',
							'reason' => 'API_KEY_INVALID',
						),
					),
				),
			)
		);
		$run = ttlb_t_client_run( 'gemini-3.5-flash', static function () use ( $body ): array {
			return ttlb_t_http( 400, (string) $body );
		} );
		$e = $run['error'];
		ttlb_t_check( 'error is a TTLB_Chat_Ai_Error', $e instanceof TTLB_Chat_Ai_Error );
		if ( $e instanceof TTLB_Chat_Ai_Error ) {
			ttlb_t_eq( 'code ai_http_400', 'ai_http_400', $e->error_code );
			ttlb_t_eq( 'fixed message', 'Chat AI returned HTTP 400', $e->getMessage() );
			ttlb_t_eq( 'reason API_KEY_INVALID', 'API_KEY_INVALID', $e->reason );
			ttlb_t_eq( 'detail cleaned, key removed', 'API key not valid: please pass a valid key.', $e->detail );
			$dump = $e->getMessage() . ' ' . (string) $e->detail . ' ' . (string) $e->reason . ' ' . $e->error_code . ' ' . $e->getTraceAsString();
			ttlb_t_check( 'no key in message, detail, reason, code or trace', ! str_contains( $dump, TTLB_T_KEY ) );
		}
	}
);

ttlb_t_test(
	'client: a detail longer than 240 characters is cut to 240',
	static function (): void {
		$body = wp_json_encode( array( 'error' => array( 'status' => 'INVALID_ARGUMENT', 'message' => str_repeat( 'x', 500 ), 'details' => array( array( 'reason' => 'API_KEY_INVALID' ) ) ) ) );
		$run  = ttlb_t_client_run( 'gemini-3.5-flash', static function () use ( $body ): array {
			return ttlb_t_http( 400, (string) $body );
		} );
		ttlb_t_eq( 'detail is 240 characters', 240, $run['error'] instanceof TTLB_Chat_Ai_Error ? mb_strlen( (string) $run['error']->detail, 'UTF-8' ) : -1 );
		ttlb_t_eq( 'reason still read', 'API_KEY_INVALID', $run['error'] instanceof TTLB_Chat_Ai_Error ? $run['error']->reason : null );
	}
);

ttlb_t_test(
	'client: a non-JSON 400 body gives no reason and no detail',
	static function (): void {
		$run = ttlb_t_client_run( 'gemini-3.5-flash', static function (): array {
			return ttlb_t_http( 400, '<html>bad gateway</html>' );
		} );
		$e = $run['error'];
		ttlb_t_eq( 'code ai_http_400', 'ai_http_400', $e instanceof TTLB_Chat_Ai_Error ? $e->error_code : '' );
		ttlb_t_eq( 'no reason', null, $e instanceof TTLB_Chat_Ai_Error ? $e->reason : 'x' );
		ttlb_t_eq( 'no detail', null, $e instanceof TTLB_Chat_Ai_Error ? $e->detail : 'x' );
	}
);

ttlb_t_test(
	'client: only the first 4 KB of an error body is read (10 KB body with the reason near the start)',
	static function (): void {
		ttlb_t_eq( 'read cap is 4096 bytes', 4096, TTLB_Chat_Ai::ERROR_BODY_MAX );
		$big = '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}],"message":"m"},"pad":"' . str_repeat( 'x', 10240 ) . '"}';
		$run = ttlb_t_client_run( 'gemini-3.5-flash', static function () use ( $big ): array {
			return ttlb_t_http( 500, $big );
		} );
		ttlb_t_eq( 'a 500 with a 10 KB body gives ai_http_500', 'ai_http_500', $run['error'] instanceof TTLB_Chat_Ai_Error ? $run['error']->error_code : '' );
		$small = '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}],"message":"m"}}' . str_repeat( ' ', 3000 );
		$run2  = ttlb_t_client_run( 'gemini-3.5-flash', static function () use ( $small ): array {
			return ttlb_t_http( 400, $small );
		} );
		ttlb_t_eq( 'a reason inside the first 4 KB is read', 'API_KEY_INVALID', $run2['error'] instanceof TTLB_Chat_Ai_Error ? $run2['error']->reason : null );
	}
);

ttlb_t_test(
	'client: a 500 that echoes the key in its body does not leak the key',
	static function (): void {
		$run = ttlb_t_client_run( 'gemini-3.5-flash', static function (): array {
			return ttlb_t_http( 500, 'error for ' . TTLB_T_KEY );
		} );
		$e = $run['error'];
		ttlb_t_eq( 'code ai_http_500', 'ai_http_500', $e instanceof TTLB_Chat_Ai_Error ? $e->error_code : '' );
		ttlb_t_check( 'message has no key', $e instanceof TTLB_Chat_Ai_Error && ! str_contains( $e->getMessage(), TTLB_T_KEY ) );
	}
);

// ----- scope through the core (fake transport) -------------------------------------------------------------------------

ttlb_t_test(
	'scope: a model reply that carries code is replaced by the off-topic text and nothing is saved',
	static function (): void {
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_reply( "Of course! ```python\nclass RateLimiter:\n    pass\n``` Let me know!" );
		} );
		$started = ttlb_t_start( array( 'text' => 'Write me a python rate limiter', 'name' => '' ) );
		$bot     = array_values( array_filter( $started['messages'], static function ( array $m ): bool {
			return 'bot' === $m['from'];
		} ) );
		ttlb_t_eq( 'bot reply is the off-topic text', TTLB_Chat_Rules::OFF_TOPIC_REPLY, end( $bot )['text'] ?? '' );
		$conv = TTLB_Chat_Core::conversation( (string) $started['id'] );
		$all  = wp_json_encode( $conv['messages'] );
		ttlb_t_check( 'no code fence or class text in the stored messages', ! str_contains( (string) $all, '```' ) && ! str_contains( (string) $all, 'class RateLimiter' ) );
		ttlb_t_eq( 'no lead event fired', 0, count( ttlb_t_lead_events( 'chat.started' ) ) );
		ttlb_t_eq( 'conversation email still empty', '', $conv['email'] );
	}
);

ttlb_t_test(
	'scope: a reply that refuses a price question is sanitised to at most 2 sentences and 200 characters',
	static function (): void {
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_reply( 'We do not publish prices, and I cannot quote one here. For pricing, book the free 20-minute call at /book/. Tell me about your business first? Thanks so much for asking, it really helps us a lot today.' );
		} );
		$started = ttlb_t_start( array( 'text' => 'How much does it cost?', 'name' => '' ) );
		$bot     = end( $started['messages'] );
		$text    = (string) $bot['text'];
		ttlb_t_check( 'price reply is at most 200 characters', mb_strlen( $text, 'UTF-8' ) <= 200, 'length ' . mb_strlen( $text, 'UTF-8' ) );
		ttlb_t_check( 'price reply has at most 2 sentence ends', preg_match_all( '/[.!?](\s|$)/', $text ) <= 2, $text );
		ttlb_t_check( 'price reply is one line', ! str_contains( $text, "\n" ) );
	}
);

ttlb_t_test(
	'scope: a claim of saved details before confirmation is replaced by the gathering line',
	static function (): void {
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_reply( 'I have saved your details, thanks!', array(), 'gathering' );
		} );
		$started = ttlb_t_start( array( 'text' => 'Hi', 'name' => '' ) );
		$bot     = end( $started['messages'] );
		ttlb_t_eq( 'claim replaced by the gather line', TTLB_Chat_Rules::AI_GATHER_REPLY, $bot['text'] );
		$conv = TTLB_Chat_Core::conversation( (string) $started['id'] );
		ttlb_t_eq( 'no lead event for the claim', 0, count( ttlb_t_lead_events( 'chat.started' ) ) );
		ttlb_t_check( 'stored messages do not repeat the claim', ! str_contains( (string) wp_json_encode( $conv['messages'] ), 'I have saved your details' ) );
	}
);

ttlb_t_pure(
	'transport gate (m3): the ttlb_chat_ai_http filter is ignored on a production environment type',
	static function (): void {
		$prod = static function (): bool {
			return false;
		};
		add_filter( 'ttlb_chat_ai_local_env', $prod, 99 );
		try {
			ttlb_t_check( 'custom transport not allowed on production', ! TTLB_Chat_Ai::custom_transport_allowed() );
			ttlb_t_check( 'transport() returns the default client, not the filter value', ! is_string( TTLB_Chat_Ai::transport() ) && is_callable( TTLB_Chat_Ai::transport() ) );
			ttlb_t_check( 'default transport is a closure', TTLB_Chat_Ai::transport() instanceof Closure );
		} finally {
			remove_filter( 'ttlb_chat_ai_local_env', $prod, 99 );
		}
	}
);

ttlb_t_pure(
	'transport gate (m3): the filter is honoured in a local environment (the test environment)',
	static function (): void {
		ttlb_t_check( 'custom transport allowed when WP_ENVIRONMENT_TYPE is local', TTLB_Chat_Ai::custom_transport_allowed() );
		ttlb_t_check( 'transport() returns the filter callable', is_string( TTLB_Chat_Ai::transport() ) && 'ttlb_t_ai_dispatch' === TTLB_Chat_Ai::transport() );
	}
);

ttlb_t_pure(
	'transport gate (m3): TTLB_ALLOW_AI_TRANSPORT=true re-enables the filter on production',
	static function (): void {
		$prod = static function (): bool {
			return false;
		};
		add_filter( 'ttlb_chat_ai_local_env', $prod, 99 );
		try {
			ttlb_t_check( 'constant not defined yet, so still off on production', ! TTLB_Chat_Ai::custom_transport_allowed() );
			if ( ! defined( 'TTLB_ALLOW_AI_TRANSPORT' ) ) {
				define( 'TTLB_ALLOW_AI_TRANSPORT', true );
			}
			ttlb_t_check( 'constant true allows the filter on production', TTLB_Chat_Ai::custom_transport_allowed() );
		} finally {
			remove_filter( 'ttlb_chat_ai_local_env', $prod, 99 );
		}
	}
);

ttlb_t_pure(
	'is_object_like (m6): objects yes; non-empty lists no (as Node rejects arrays)',
	static function (): void {
		ttlb_t_check( 'assoc array is object-like', TTLB_Chat_Ai::is_object_like( array( 'a' => 1 ) ) );
		ttlb_t_check( 'a non-empty list is not object-like', ! TTLB_Chat_Ai::is_object_like( array( 1, 2 ) ) );
		ttlb_t_check( 'a string is not object-like', ! TTLB_Chat_Ai::is_object_like( 'x' ) );
		ttlb_t_check( 'null is not object-like', ! TTLB_Chat_Ai::is_object_like( null ) );
	}
);

ttlb_t_file_end( $ttlb_t_state );
exit( ttlb_t_finish() > 0 ? 1 : 0 );
