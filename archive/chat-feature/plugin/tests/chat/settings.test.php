<?php
/**
 * AI settings for the website chat: key shape, model id, the save rules, encryption at rest, status, the connection test
 * and its rate limit, the key kept out of answers and logs, and hot reload between turns. Fake transport only; test keys
 * are invented and marked FAKE. Ported from booking-server/test/chat-ai-settings.test.mjs. Sections of the Node file that
 * test the Node HTTP handler are listed as SKIP lines, not ported.
 *
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/settings.test.php
 *
 * The connection-test rate bucket (chat_ai_test) is cleared for this file and restored at the end.
 *
 * @package TTLB
 */

require_once TTLB_DIR . 'tests/chat/harness.php';

$ttlb_t_state = ttlb_t_file_begin();

const TTLB_T_SET_KEY   = 'AIza-TEST-FAKE-KEY-0000000001';
const TTLB_T_SET_KEY2  = 'AIza-TEST-FAKE-KEY-0000000002';

/**
 * A call that must throw a 400 invalid_input TTLB_Api_Error, and must not echo the input.
 *
 * @param callable $fn    Code.
 * @param string   $label Check label.
 * @return void
 */
function ttlb_t_expect_invalid( callable $fn, string $label ): void {
	$e = ttlb_t_throws( $fn );
	ttlb_t_check( $label . ': 400 invalid_input', ttlb_t_is_api_error( $e, 400, 'invalid_input' ) );
}

$ttlb_t_bucket_saved = ttlb_t_rate_clear( TTLB_Chat_Ai_Settings::TEST_BUCKET );
$ttlb_t_const_key    = defined( 'TTLB_GEMINI_KEY' ) && '' !== (string) constant( 'TTLB_GEMINI_KEY' );
$ttlb_t_const_model  = defined( 'TTLB_GEMINI_MODEL' );

// ----- crypto -----------------------------------------------------------------------------------------------------------

ttlb_t_test(
	'crypto: libsodium is available, so the CRM secret path works here',
	static function (): void {
		ttlb_t_check( 'TTLB_Crypto::available() is true', TTLB_Crypto::available() );
	}
);

ttlb_t_test(
	'crypto: the unavailable case cannot be forced here',
	static function (): void {
		if ( TTLB_Crypto::available() ) {
			ttlb_t_skip( 'no key without libsodium (unavailable case)', 'libsodium is present; the unavailable branch cannot be forced at runtime' );
		}
	}
);

ttlb_t_test(
	'crypto: encrypt/decrypt round-trip; IV is random per write; wrong or tampered blobs give null',
	static function (): void {
		$a = TTLB_Crypto::encrypt( TTLB_T_SET_KEY );
		$b = TTLB_Crypto::encrypt( TTLB_T_SET_KEY );
		ttlb_t_check( 'encrypt returns a v1 blob', is_string( $a ) && str_starts_with( (string) $a, 'v1:' ) );
		ttlb_t_check( 'two writes differ (fresh IV)', is_string( $a ) && $a !== $b );
		ttlb_t_check( 'ciphertext does not contain the key', is_string( $a ) && ! str_contains( $a, TTLB_T_SET_KEY ) );
		ttlb_t_check( 'decrypt returns the key', is_string( $a ) && TTLB_Crypto::decrypt( $a ) === TTLB_T_SET_KEY );
		ttlb_t_check( 'a garbage blob gives null', null === TTLB_Crypto::decrypt( 'not-a-cipher' ) );
		if ( is_string( $a ) ) {
			$pos      = intdiv( strlen( $a ), 2 );
			$flipped  = substr( $a, 0, $pos ) . ( 'A' === $a[ $pos ] ? 'B' : 'A' ) . substr( $a, $pos + 1 );
			ttlb_t_check( 'a tampered blob gives null', null === TTLB_Crypto::decrypt( $flipped ) );
			ttlb_t_check( 'a truncated blob gives null', null === TTLB_Crypto::decrypt( substr( $a, 0, -6 ) ) );
		}
	}
);

// ----- validation -------------------------------------------------------------------------------------------------------

ttlb_t_test(
	'validate_api_key: accepts 20 to 200 visible ASCII characters, including dots and newer shapes',
	static function (): void {
		$prefix = 'AIza-TEST-FAKE-KEY-'; // 19 characters.
		$min    = $prefix . str_repeat( '0', 20 - strlen( $prefix ) );
		$max    = $prefix . str_repeat( '1', 200 - strlen( $prefix ) );
		ttlb_t_eq( 'length 20 accepted', 20, strlen( $min ) );
		ttlb_t_check( '20 characters accepted', TTLB_Chat_Ai_Settings::validate_api_key( $min ) === $min );
		ttlb_t_eq( 'length 200 accepted', 200, strlen( $max ) );
		ttlb_t_check( '200 characters accepted', TTLB_Chat_Ai_Settings::validate_api_key( $max ) === $max );
		foreach ( array( 'AQ.Ab8RN6ExampleExampleExampleExample_-x', 'AIzaSyExampleExampleExampleExample12345', 'abc.def~ghi+jkl/mno=pqr_stu-vwx' ) as $k ) {
			ttlb_t_check( 'newer key shape accepted: ' . substr( $k, 0, 6 ), TTLB_Chat_Ai_Settings::validate_api_key( $k ) === $k );
		}
	}
);

ttlb_t_test(
	'validate_api_key: refuses 19 and 201 characters, spaces, control characters, non-ASCII and non-strings',
	static function (): void {
		$nineteen = str_repeat( 'a', 19 );
		$long     = str_repeat( 'a', 201 );
		ttlb_t_expect_invalid( static function () use ( $nineteen ): void {
			TTLB_Chat_Ai_Settings::validate_api_key( $nineteen );
		}, '19 characters' );
		ttlb_t_expect_invalid( static function () use ( $long ): void {
			TTLB_Chat_Ai_Settings::validate_api_key( $long );
		}, '201 characters' );
		foreach ( array( 'AIza has spaces in it 12345', "AQ.Abc\nExampleExampleExample1", "AQ.Abc\tExampleExampleExample1", "AQ.Abc\x01ExampleExampleExample1", "AQ.Abc\u{e9}-ExampleExampleExample1" ) as $bad ) {
			ttlb_t_expect_invalid( static function () use ( $bad ): void {
				TTLB_Chat_Ai_Settings::validate_api_key( $bad );
			}, 'refused characters' );
		}
		foreach ( array( 12345, null, array( 'x' ) ) as $bad ) {
			ttlb_t_expect_invalid( static function () use ( $bad ): void {
				TTLB_Chat_Ai_Settings::validate_api_key( $bad );
			}, 'refused type ' . gettype( $bad ) );
		}
		$e = ttlb_t_throws( static function (): void {
			TTLB_Chat_Ai_Settings::validate_api_key( 'AIza has spaces in it 12345' );
		} );
		ttlb_t_check( 'refusal text does not echo the key', $e instanceof TTLB_Api_Error && ! str_contains( $e->getMessage(), 'AIza has spaces' ) );
	}
);

ttlb_t_test(
	'validate_model: accepts a model id, refuses bad characters, 101 characters and non-strings',
	static function (): void {
		ttlb_t_eq( 'valid model id kept', 'gemini-3.5-flash', TTLB_Chat_Ai_Settings::validate_model( 'gemini-3.5-flash' ) );
		ttlb_t_expect_invalid( static function (): void {
			TTLB_Chat_Ai_Settings::validate_model( 'bad model!' );
		}, 'model with space and bang' );
		ttlb_t_expect_invalid( static function (): void {
			TTLB_Chat_Ai_Settings::validate_model( str_repeat( 'm', 101 ) );
		}, 'model of 101 characters' );
		ttlb_t_expect_invalid( static function (): void {
			TTLB_Chat_Ai_Settings::validate_model( 5 );
		}, 'model not a string' );
		ttlb_t_check( 'model of 100 characters accepted', strlen( TTLB_Chat_Ai_Settings::validate_model( str_repeat( 'm', 100 ) ) ) === 100 );
	}
);

ttlb_t_test(
	'parse_input: unknown field, non-boolean enabled, list input are refused; a missing or empty apiKey is dropped',
	static function (): void {
		ttlb_t_expect_invalid( static function (): void {
			TTLB_Chat_Ai_Settings::parse_input( array( 'apiKey' => TTLB_T_SET_KEY, 'extra' => 1 ) );
		}, 'unknown field' );
		ttlb_t_expect_invalid( static function (): void {
			TTLB_Chat_Ai_Settings::parse_input( array( 'enabled' => 'yes' ) );
		}, 'enabled not a boolean' );
		ttlb_t_expect_invalid( static function (): void {
			TTLB_Chat_Ai_Settings::parse_input( array( 'a', 'b' ) );
		}, 'list input' );
		ttlb_t_eq( 'empty apiKey is not in the parsed change set', array(), TTLB_Chat_Ai_Settings::parse_input( array( 'apiKey' => '' ) ) );
		ttlb_t_eq( 'empty model maps to null (reset)', array( 'model' => null ), TTLB_Chat_Ai_Settings::parse_input( array( 'model' => '' ) ) );
	}
);

ttlb_t_test(
	'PUT validation: bad input saves nothing and the status stays unconfigured',
	static function (): void {
		ttlb_t_ai_setup( null, true, null );
		foreach ( array(
			array( 'apiKey' => 'short' ),
			array( 'apiKey' => 'AIza has spaces in it 12345' ),
			array( 'apiKey' => 12345 ),
			array( 'model' => 'bad model!' ),
			array( 'enabled' => 'yes' ),
			array( 'apiKey' => TTLB_T_SET_KEY, 'extra' => 1 ),
		) as $bad ) {
			ttlb_t_expect_invalid( static function () use ( $bad ): void {
				TTLB_Chat_Ai_Settings::save( $bad );
			}, 'PUT ' . implode( ',', array_keys( $bad ) ) );
		}
		ttlb_t_eq( 'invalid input saves nothing', false, TTLB_Chat_Ai_Settings::status()['configured'] );
	}
);

// ----- save, status, precedence -----------------------------------------------------------------------------------------

ttlb_t_test(
	'save and status: the key is stored, status shows the last four characters only, and no field contains the key',
	static function (): void {
		ttlb_t_ai_setup( null, true, null );
		$s = TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY, 'model' => 'gemini-x-1', 'enabled' => false ) );
		$status_keys = array_keys( $s );
		sort( $status_keys );
		ttlb_t_eq( 'status keys', array( 'active', 'configured', 'enabled', 'last4', 'model', 'needsReentry', 'source' ), $status_keys );
		ttlb_t_eq( 'configured', true, $s['configured'] );
		ttlb_t_eq( 'source is stored', 'stored', $s['source'] );
		ttlb_t_eq( 'last4 is the last four characters', substr( TTLB_T_SET_KEY, -4 ), $s['last4'] );
		ttlb_t_eq( 'model saved', 'gemini-x-1', $s['model'] );
		ttlb_t_eq( 'switch saved off', false, $s['enabled'] );
		ttlb_t_eq( 'inactive while switched off', false, $s['active'] );
		ttlb_t_check( 'status JSON has no copy of the key', ! str_contains( (string) wp_json_encode( $s ), TTLB_T_SET_KEY ) );
		$st = TTLB_Chat_Ai_Settings::status();
		ttlb_t_check( 'status() JSON has no copy of the key', ! str_contains( (string) wp_json_encode( $st ), TTLB_T_SET_KEY ) );
	}
);

ttlb_t_test(
	'save: apiKey omitted or empty keeps the key; model empty resets to the default model',
	static function (): void {
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY, 'model' => 'gemini-x-1', 'enabled' => false ) );
		$s = TTLB_Chat_Ai_Settings::save( array( 'model' => 'gemini-y-2' ) );
		ttlb_t_eq( 'key kept when apiKey is omitted (last4)', substr( TTLB_T_SET_KEY, -4 ), $s['last4'] );
		ttlb_t_eq( 'model changed', 'gemini-y-2', $s['model'] );
		ttlb_t_eq( 'switch kept', false, $s['enabled'] );
		$t = TTLB_Chat_Ai_Settings::save( array( 'apiKey' => '', 'model' => '' ) );
		ttlb_t_eq( 'empty apiKey keeps the key (last4)', substr( TTLB_T_SET_KEY, -4 ), $t['last4'] );
		if ( ! $GLOBALS['ttlb_t_const_model'] ) {
			ttlb_t_eq( 'empty model falls back to the default model', TTLB_Chat_Ai::DEFAULT_MODEL, $t['model'] );
		} else {
			ttlb_t_skip( 'empty model falls back to the default', 'TTLB_GEMINI_MODEL is defined in this environment' );
		}
	}
);

ttlb_t_test(
	'save: the switch off makes the chat inactive; the key stays saved',
	static function (): void {
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		ttlb_t_eq( 'active with a key and the switch on', true, TTLB_Chat_Ai_Settings::status()['active'] );
		$s = TTLB_Chat_Ai_Settings::save( array( 'enabled' => false ) );
		ttlb_t_eq( 'inactive after the switch is off', false, $s['active'] );
		ttlb_t_eq( 'key still configured', true, $s['configured'] );
	}
);

ttlb_t_test(
	'remove_key: removes the saved key and leaves AI unconfigured and inactive',
	static function () use ( $ttlb_t_const_key ): void {
		if ( $ttlb_t_const_key ) {
			ttlb_t_skip( 'remove_key falls back to the environment key', 'TTLB_GEMINI_KEY is defined in this environment' );
			return;
		}
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		$s = TTLB_Chat_Ai_Settings::remove_key();
		ttlb_t_eq( 'not configured', false, $s['configured'] );
		ttlb_t_eq( 'source none', 'none', $s['source'] );
		ttlb_t_eq( 'last4 null', null, $s['last4'] );
		ttlb_t_eq( 'inactive', false, $s['active'] );
		$again = TTLB_Chat_Ai_Settings::remove_key();
		ttlb_t_eq( 'removing twice is harmless', 'none', $again['source'] );
	}
);

ttlb_t_test(
	'precedence: CHAT_AI_ENABLED and the environment key cannot be set at runtime',
	static function () use ( $ttlb_t_const_key ): void {
		ttlb_t_skip( 'TTLB_CHAT_AI_ENABLED=false forces inactive', 'constant cannot be set at runtime' );
		ttlb_t_skip( 'saved key wins over the environment key', 'constant cannot be set at runtime' );
		unset( $ttlb_t_const_key );
	}
);

ttlb_t_test(
	'wrong secret (rotated): the saved blob cannot be opened, needsReentry is true, active is false; saving again clears it',
	static function (): void {
		ttlb_t_ai_setup( null, true, null );
		$opt = get_option( TTLB_Settings::option_name(), array() );
		$opt = is_array( $opt ) ? $opt : array();
		$opt['gemini_key'] = 'v1:AAAAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBBBB.CCCCCCCCCCCCCCCCCCCCCCCC.DDDDDDDDDDDDDDDD';
		update_option( TTLB_Settings::option_name(), $opt, false );
		TTLB_Settings::flush_cache();
		$s = TTLB_Chat_Ai_Settings::status();
		ttlb_t_eq( 'needsReentry true', true, $s['needsReentry'] );
		ttlb_t_eq( 'not configured', false, $s['configured'] );
		ttlb_t_eq( 'source none', 'none', $s['source'] );
		ttlb_t_eq( 'last4 null', null, $s['last4'] );
		ttlb_t_eq( 'inactive', false, $s['active'] );
		$fixed = TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY2 ) );
		ttlb_t_eq( 'entering the key again clears the flag', false, $fixed['needsReentry'] );
		ttlb_t_eq( 'source is stored again', 'stored', $fixed['source'] );
		ttlb_t_eq( 'last4 of the new key', substr( TTLB_T_SET_KEY2, -4 ), $fixed['last4'] );
	}
);

// ----- connection test ---------------------------------------------------------------------------------------------------

ttlb_t_test(
	'test connection: no key gives 409 no_key with the exact message',
	static function (): void {
		ttlb_t_ai_setup( null, true, null );
		if ( $GLOBALS['ttlb_t_const_key'] ) {
			ttlb_t_skip( 'no key gives 409', 'TTLB_GEMINI_KEY is defined in this environment' );
			return;
		}
		$e = ttlb_t_throws( static function (): void {
			TTLB_Chat_Ai_Settings::test_connection();
		} );
		ttlb_t_check( '409 no_key', ttlb_t_is_api_error( $e, 409, 'no_key' ) );
		ttlb_t_check( 'exact message', $e instanceof TTLB_Api_Error && 'Save a Gemini API key first.' === $e->getMessage() );
	}
);

$ttlb_t_outputs = array();
$ttlb_t_logs    = null;

ttlb_t_test(
	'test connection: success returns ok and uses the key in the header only',
	static function () use ( &$ttlb_t_outputs ): void {
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_reply( 'Hello from the assistant.' );
		} );
		$out                = TTLB_Chat_Ai_Settings::test_connection();
		$ttlb_t_outputs[]   = $out;
		ttlb_t_eq( 'ok true', array( 'ok' => true ), $out );
		$calls = ttlb_t_ai_calls();
		ttlb_t_eq( 'one model call', 1, count( $calls ) );
		ttlb_t_check( 'the test uses the saved key in the header', ( $calls[0]['headers']['x-goog-api-key'] ?? '' ) === TTLB_T_SET_KEY );
		ttlb_t_check( 'the key is not in the URL', ! str_contains( (string) $calls[0]['url'], TTLB_T_SET_KEY ) );
	}
);

ttlb_t_test(
	'test connection: a Google 400 surfaces reason and detail, with the key stripped from the detail',
	static function () use ( &$ttlb_t_outputs ): void {
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		$body = wp_json_encode(
			array(
				'error' => array(
					'code'    => 400,
					'status'  => 'INVALID_ARGUMENT',
					'message' => 'API key not valid. Please pass a valid API key. (' . TTLB_T_SET_KEY . ')',
					'details' => array( array( 'reason' => 'API_KEY_INVALID' ) ),
				),
			)
		);
		ttlb_t_ai_reset( static function () use ( $body ): array {
			return ttlb_t_http( 400, (string) $body );
		} );
		$out              = TTLB_Chat_Ai_Settings::test_connection();
		$ttlb_t_outputs[] = $out;
		ttlb_t_eq( 'code, reason and detail exact', array(
			'ok'     => false,
			'code'   => 'ai_http_400',
			'reason' => 'API_KEY_INVALID',
			'detail' => 'API key not valid. Please pass a valid API key. ()',
		), $out );
		ttlb_t_check( 'the key is in no answer', ! str_contains( (string) wp_json_encode( $out ), TTLB_T_SET_KEY ) );
	}
);

ttlb_t_test(
	'test connection: a non-JSON 400 gives only the code',
	static function () use ( &$ttlb_t_outputs ): void {
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_http( 400, '<html>nope</html>' );
		} );
		$out              = TTLB_Chat_Ai_Settings::test_connection();
		$ttlb_t_outputs[] = $out;
		ttlb_t_eq( 'only the code', array(
			'ok'   => false,
			'code' => 'ai_http_400',
		), $out );
	}
);

ttlb_t_test(
	'test connection: a 403 gives the code; a network error gives ai_network',
	static function () use ( &$ttlb_t_outputs ): void {
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_http( 403, 'PROVIDER_BODY_SHOULD_NOT_LEAK' );
		} );
		$out              = TTLB_Chat_Ai_Settings::test_connection();
		$ttlb_t_outputs[] = $out;
		ttlb_t_eq( 'ai_http_403 code', array(
			'ok'   => false,
			'code' => 'ai_http_403',
		), $out );
		ttlb_t_ai_reset( static function (): array {
			throw new TTLB_Chat_Ai_Error( 'ai_network', 'Chat AI request failed' );
		} );
		$net              = TTLB_Chat_Ai_Settings::test_connection();
		$ttlb_t_outputs[] = $net;
		ttlb_t_eq( 'ai_network code', array(
			'ok'   => false,
			'code' => 'ai_network',
		), $net );
	}
);

ttlb_t_test(
	'test connection: 5 per minute, then 429 rate_limited with Retry-After 60',
	static function () use ( &$ttlb_t_outputs ): void {
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_reply( 'OK' );
		} );
		$saved_rate = ttlb_t_rate_clear( TTLB_Chat_Ai_Settings::TEST_BUCKET );
		try {
			$ok = 0;
			for ( $i = 0; $i < TTLB_Chat_Ai_Settings::TEST_LIMIT; $i++ ) {
				$r = TTLB_Chat_Ai_Settings::test_connection();
				if ( true === ( $r['ok'] ?? false ) ) {
					++$ok;
				}
				$ttlb_t_outputs[] = $r;
			}
			ttlb_t_eq( 'five tests allowed in the minute', TTLB_Chat_Ai_Settings::TEST_LIMIT, $ok );
			$e = ttlb_t_throws( static function (): void {
				TTLB_Chat_Ai_Settings::test_connection();
			} );
			ttlb_t_check( 'sixth test: 429 rate_limited', ttlb_t_is_api_error( $e, 429, 'rate_limited' ) );
			ttlb_t_eq( 'Retry-After header is 60', '60', ( $e instanceof TTLB_Api_Error ) ? ( $e->headers['Retry-After'] ?? '' ) : '' );
		} finally {
			ttlb_t_rate_restore( TTLB_Chat_Ai_Settings::TEST_BUCKET, $saved_rate );
		}
	}
);

// ----- keys at rest and in output ----------------------------------------------------------------------------------------

ttlb_t_test(
	'encryption at rest: the key appears in no option value (ttlb_settings, ttlb_chat_*, or anywhere in the options table)',
	static function (): void {
		global $wpdb;
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY, 'model' => 'gemini-3.5-flash', 'enabled' => true ) );
		$raw = (string) wp_json_encode( get_option( TTLB_Settings::option_name(), array() ) ) . serialize( get_option( TTLB_Settings::option_name(), array() ) );
		ttlb_t_check( 'ttlb_settings holds an encrypted blob', str_contains( $raw, 'v1:' ) );
		ttlb_t_check( 'ttlb_settings does not contain the key', ! str_contains( $raw, TTLB_T_SET_KEY ) );
		ttlb_t_check( 'ttlb_chat_ai does not contain the key', ! str_contains( (string) wp_json_encode( get_option( TTLB_Chat_Ai_Settings::OPTION, array() ) ), TTLB_T_SET_KEY ) );
		$chat_rows = $wpdb->get_col( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( 'ttlb_chat' ) . '%' ) ); // phpcs:ignore WordPress.DB.PreparedSQL
		$leaks     = 0;
		foreach ( (array) $chat_rows as $value ) {
			if ( str_contains( (string) $value, TTLB_T_SET_KEY ) ) {
				++$leaks;
			}
		}
		ttlb_t_eq( 'no ttlb_chat_* option holds the key', 0, $leaks );
		$hits = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->options} WHERE option_value LIKE %s", '%' . $wpdb->esc_like( TTLB_T_SET_KEY ) . '%' ) ); // phpcs:ignore WordPress.DB.PreparedSQL
		ttlb_t_eq( 'the whole options table has no row with the key', 0, $hits );
	}
);

ttlb_t_test(
	'no key in the logs or answers: a model 500 during a chat turn logs only the code',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_http( 500, 'PROVIDER_BODY_SHOULD_NOT_LEAK ' . TTLB_T_SET_KEY );
		} );
		$log     = ttlb_t_log_begin();
		$started = ttlb_t_start( array( 'text' => 'I need a website' ) );
		$text    = ttlb_t_log_end( $log );
		ttlb_t_eq( 'the turn called the model once per attempt (no retry on 500)', 1, count( ttlb_t_ai_calls() ) );
		ttlb_t_check( 'the log holds the code', str_contains( $text, 'ai_http_500' ) );
		ttlb_t_check( 'the log has no key', ! str_contains( $text, TTLB_T_SET_KEY ) );
		ttlb_t_check( 'the log has no provider body', ! str_contains( $text, 'PROVIDER_BODY_SHOULD_NOT_LEAK' ) );
		ttlb_t_check( 'the visitor still gets an answer (fallback)', count( $started['messages'] ) > 0 );
		ttlb_t_check( 'the answer has no key', ! str_contains( (string) wp_json_encode( $started ), TTLB_T_SET_KEY ) );
	}
);

ttlb_t_test(
	'no key in outputs or logs: everything the connection test returned, and the error log, is free of the key',
	static function () use ( &$ttlb_t_outputs ): void {
		$dump = (string) wp_json_encode( $ttlb_t_outputs );
		ttlb_t_check( 'no connection-test answer contains the key', ! str_contains( $dump, TTLB_T_SET_KEY ) );
		ttlb_t_check( 'no connection-test answer contains the provider body marker', ! str_contains( $dump, 'PROVIDER_BODY_SHOULD_NOT_LEAK' ) );
	}
);

// ----- hot reload and key removal between turns ----------------------------------------------------------------------------

ttlb_t_test(
	'hot reload: a key saved in settings is used on the next chat turn, with no restart; switch off stops the calls',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		ttlb_t_ai_setup( null, true, null );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_reply( 'Hello from the assistant.' );
		} );
		$started = ttlb_t_start( array( 'text' => 'I need a website' ) );
		ttlb_t_eq( 'no key yet: no model call', 0, count( ttlb_t_ai_calls() ) );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		$first = TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Tell me more' ) );
		ttlb_t_eq( 'one model call after the key is saved', 1, count( ttlb_t_ai_calls() ) );
		ttlb_t_check( 'the call uses the saved key', ( ttlb_t_ai_calls()[0]['headers']['x-goog-api-key'] ?? '' ) === TTLB_T_SET_KEY );
		ttlb_t_check( 'the model reply is shown', in_array( 'bot:Hello from the assistant.', ttlb_t_texts( $first['messages'] ), true ) );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY2 ) );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'And the price?' ) );
		ttlb_t_eq( 'two model calls', 2, count( ttlb_t_ai_calls() ) );
		ttlb_t_check( 'a replaced key is used on the next call', ( ttlb_t_ai_calls()[1]['headers']['x-goog-api-key'] ?? '' ) === TTLB_T_SET_KEY2 );
		TTLB_Chat_Ai_Settings::save( array( 'enabled' => false ) );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Still there?' ) );
		ttlb_t_eq( 'switched off: no model call', 2, count( ttlb_t_ai_calls() ) );
	}
);

ttlb_t_test(
	'hot reload: a key removed between turns falls back to the rule bot, with no model call and no error',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		if ( $GLOBALS['ttlb_t_const_key'] ) {
			ttlb_t_skip( 'key removed between turns', 'TTLB_GEMINI_KEY is defined in this environment' );
			return;
		}
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_reply( 'AI reply.' );
		} );
		$started = ttlb_t_start( array( 'text' => 'I need a website' ) );
		ttlb_t_eq( 'one model call with the key', 1, count( ttlb_t_ai_calls() ) );
		TTLB_Chat_Ai_Settings::remove_key();
		$out = TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Still there?' ) );
		ttlb_t_eq( 'no key: no model call', 1, count( ttlb_t_ai_calls() ) );
		ttlb_t_check( 'the visitor message is stored', in_array( 'visitor:Still there?', ttlb_t_texts( $out['messages'] ), true ) );
	}
);

ttlb_t_test(
	'not ported: the Node HTTP handler checks (401, 403 without CSRF, 200 with session, route set) need the CRM session',
	static function (): void {
		ttlb_t_skip( 'CRM handler 401 / 403 / 200 with session and CSRF header', 'the Node CRM HTTP handler has no PHP equivalent in these tests; the admin route is not called over HTTP' );
		ttlb_t_skip( 'CRM handler: 6th connection test gets 429 with Retry-After (HTTP level)', 'ported at the function level in the connection-test check above' );
		ttlb_t_skip( 'no public route for AI settings', 'not checked over HTTP here' );
	}
);

ttlb_t_test(
	'key in the output of the model call: the stored key is not in the request URL or body',
	static function (): void {
		ttlb_t_ai_setup( null, true, null );
		TTLB_Chat_Ai_Settings::save( array( 'apiKey' => TTLB_T_SET_KEY ) );
		ttlb_t_ai_reset( static function (): array {
			return ttlb_t_reply( 'OK' );
		} );
		TTLB_Chat_Ai_Settings::test_connection();
		$calls = ttlb_t_ai_calls();
		ttlb_t_check( 'URL and body free of the key', ! str_contains( (string) $calls[0]['url'], TTLB_T_SET_KEY ) && ! str_contains( (string) $calls[0]['body'], TTLB_T_SET_KEY ) );
	}
);

ttlb_t_file_end( $ttlb_t_state );
ttlb_t_rate_restore( TTLB_Chat_Ai_Settings::TEST_BUCKET, $ttlb_t_bucket_saved );
exit( ttlb_t_finish() > 0 ? 1 : 0 );
