<?php
/**
 * Gemini key, model and switch for the website chat. Ported from booking-server/src/features/chat/ai-settings.mjs.
 *
 * Storage: the key is the core secret `gemini_key` (TTLB_Settings, encrypted with TTLB_Crypto; the constant
 * TTLB_GEMINI_KEY overrides it). Model and switch are in the option `ttlb_chat_ai` (not autoloaded).
 * Nothing here returns, logs or echoes the key. status() carries the last four characters at most.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Settings for the chat AI, with the key kept encrypted and a rate-limited connection test.
 */
final class TTLB_Chat_Ai_Settings {

	const OPTION        = 'ttlb_chat_ai';
	const KEY_MIN       = 20;
	const KEY_MAX       = 200;
	const MODEL_RE      = '/^[A-Za-z0-9._-]{1,100}$/D';
	const KEY_CHARS_RE  = '/^[!-~]+$/D';
	const TEST_LIMIT    = 5;
	const TEST_WINDOW   = 60;
	const TEST_BUCKET   = 'chat_ai_test';

	/**
	 * Defaults of the stored part.
	 *
	 * @return array{model:?string,enabled:bool}
	 */
	public static function defaults(): array {
		return array(
			'model'   => null,
			'enabled' => true,
		);
	}

	/**
	 * Stored model and switch, with defaults for anything missing.
	 *
	 * @return array{model:?string,enabled:bool}
	 */
	public static function stored(): array {
		$raw = get_option( self::OPTION, array() );
		$raw = is_array( $raw ) ? $raw : array();
		$model = isset( $raw['model'] ) && is_string( $raw['model'] ) && 1 === preg_match( self::MODEL_RE, $raw['model'] ) ? $raw['model'] : null;
		return array(
			'model'   => $model,
			'enabled' => array_key_exists( 'enabled', $raw ) ? (bool) $raw['enabled'] : true,
		);
	}

	/**
	 * Checks a key for shape: 20 to 200 visible ASCII characters (no spaces, no control characters).
	 *
	 * @param mixed $value Input.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function validate_api_key( $value ): string {
		if ( ! is_string( $value ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The API key must be text.' );
		}
		$len = strlen( $value );
		if ( $len < self::KEY_MIN || $len > self::KEY_MAX ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The API key must be ' . self::KEY_MIN . ' to ' . self::KEY_MAX . ' characters.' );
		}
		if ( 1 !== preg_match( self::KEY_CHARS_RE, $value ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The API key has characters that are not allowed. Copy it again from Google AI Studio, with no spaces.' );
		}
		return $value;
	}

	/**
	 * Checks a model id.
	 *
	 * @param mixed $value Input.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function validate_model( $value ): string {
		if ( ! is_string( $value ) || 1 !== preg_match( self::MODEL_RE, $value ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The model must be a model id such as gemini-3.5-flash.' );
		}
		return $value;
	}

	/**
	 * Checks an admin save. apiKey missing or '' keeps the saved key. model '' resets to the default model.
	 *
	 * @param mixed $input Input array.
	 * @return array{apiKey?:string,model?:?string,enabled?:bool}
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function parse_input( $input ): array {
		if ( ! is_array( $input ) || ( array() !== $input && array_is_list( $input ) ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'Send an object with apiKey, model or enabled.' );
		}
		foreach ( array_keys( $input ) as $name ) {
			if ( ! in_array( $name, array( 'apiKey', 'model', 'enabled' ), true ) ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'Unknown field in the request.' );
			}
		}
		$out = array();
		if ( array_key_exists( 'apiKey', $input ) && '' !== $input['apiKey'] ) {
			$out['apiKey'] = self::validate_api_key( $input['apiKey'] );
		}
		if ( array_key_exists( 'model', $input ) ) {
			$out['model'] = '' === $input['model'] ? null : self::validate_model( $input['model'] );
		}
		if ( array_key_exists( 'enabled', $input ) ) {
			if ( ! is_bool( $input['enabled'] ) ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'enabled must be true or false.' );
			}
			$out['enabled'] = $input['enabled'];
		}
		return $out;
	}

	/**
	 * The key in use and where it came from, or null. A stored key that cannot be decrypted (salt or TTLB_KEY changed)
	 * is ignored, and needsReentry is set.
	 *
	 * @return array{key:?string,source:string,needsReentry:bool}
	 */
	public static function key_state(): array {
		$constant = defined( 'TTLB_GEMINI_KEY' ) ? (string) constant( 'TTLB_GEMINI_KEY' ) : '';
		if ( '' !== $constant ) {
			return array(
				'key'           => $constant,
				'source'        => 'constant',
				'needsReentry'  => false,
			);
		}
		$key    = TTLB_Settings::secret_value( 'gemini_key' );
		$stored = get_option( TTLB_Settings::option_name(), array() );
		$blob   = is_array( $stored ) && isset( $stored['gemini_key'] ) && is_string( $stored['gemini_key'] ) ? $stored['gemini_key'] : '';
		if ( null !== $key && '' !== $key ) {
			return array(
				'key'          => $key,
				'source'       => 'stored',
				'needsReentry' => false,
			);
		}
		return array(
			'key'          => null,
			'source'       => 'none',
			'needsReentry' => '' !== $blob,
		);
	}

	/**
	 * The model in use: the stored one, else the constant TTLB_GEMINI_MODEL, else the default.
	 *
	 * @return string
	 */
	public static function model_in_use(): string {
		$stored = self::stored();
		if ( null !== $stored['model'] ) {
			return $stored['model'];
		}
		$constant = defined( 'TTLB_GEMINI_MODEL' ) ? (string) constant( 'TTLB_GEMINI_MODEL' ) : '';
		if ( '' !== $constant && 1 === preg_match( self::MODEL_RE, $constant ) ) {
			return $constant;
		}
		return TTLB_Chat_Ai::DEFAULT_MODEL;
	}

	/**
	 * Whether the chat may call the model at all: a key, the switch on, and not forced off by TTLB_CHAT_AI_ENABLED.
	 *
	 * @return bool
	 */
	public static function switch_allows(): bool {
		if ( defined( 'TTLB_CHAT_AI_ENABLED' ) && false === constant( 'TTLB_CHAT_AI_ENABLED' ) ) {
			return false;
		}
		return self::stored()['enabled'];
	}

	/**
	 * What the settings page shows. The key itself never appears: only its source and its last four characters.
	 *
	 * @return array{configured:bool,source:string,last4:?string,model:string,enabled:bool,needsReentry:bool,active:bool}
	 */
	public static function status(): array {
		$key = self::key_state();
		return array(
			'configured'   => 'none' !== $key['source'],
			'source'       => $key['source'],
			'last4'        => null !== $key['key'] ? substr( $key['key'], -4 ) : null,
			'model'        => self::model_in_use(),
			'enabled'      => self::stored()['enabled'],
			'needsReentry' => $key['needsReentry'],
			'active'       => null !== $key['key'] && self::switch_allows(),
		);
	}

	/**
	 * Key and model for a model call, or null when AI is not active.
	 *
	 * @return array{key:string,model:string}|null
	 */
	public static function effective(): ?array {
		$key = self::key_state();
		if ( null === $key['key'] || ! self::switch_allows() ) {
			return null;
		}
		return array(
			'key'   => $key['key'],
			'model' => self::model_in_use(),
		);
	}

	/**
	 * Saves an admin change. Returns the new status.
	 *
	 * @param mixed $input Form input.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400 or 503 ai_settings_unavailable (when the key cannot be encrypted).
	 */
	public static function save( $input ): array {
		$changes = self::parse_input( $input );
		if ( isset( $changes['apiKey'] ) ) {
			if ( ! TTLB_Settings::set( 'gemini_key', $changes['apiKey'] ) ) {
				throw new TTLB_Api_Error( 503, 'ai_settings_unavailable', 'Saving a key needs libsodium on the server.' );
			}
		}
		$stored = self::stored();
		if ( array_key_exists( 'model', $changes ) ) {
			$stored['model'] = $changes['model'];
		}
		if ( array_key_exists( 'enabled', $changes ) ) {
			$stored['enabled'] = $changes['enabled'];
		}
		update_option( self::OPTION, $stored, false );
		return self::status();
	}

	/**
	 * Removes the saved key. The constant TTLB_GEMINI_KEY, when set, still applies. Returns the new status.
	 *
	 * @return array<string,mixed>
	 */
	public static function remove_key(): array {
		TTLB_Settings::set( 'gemini_key', '' );
		return self::status();
	}

	/**
	 * One connection test: one small model call with the key in use, whether or not the switch is on.
	 * Returns ok, or the error code with Google's reason and detail when present. Never the key.
	 *
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 409 no_key, or 429 rate_limited (5 tests per minute).
	 */
	public static function test_connection(): array {
		$key = self::key_state();
		if ( null === $key['key'] ) {
			throw new TTLB_Api_Error( 409, 'no_key', 'Save a Gemini API key first.' );
		}
		$hit = TTLB_RateLimit::hit( self::TEST_BUCKET, 'admin', self::TEST_LIMIT, self::TEST_WINDOW );
		if ( ! $hit['allowed'] ) {
			throw new TTLB_Api_Error( 429, 'rate_limited', 'Too many connection tests. Please wait a minute and try again.', array( 'Retry-After' => '60' ) );
		}
		try {
			$client = TTLB_Chat_Ai::client( $key['key'], self::model_in_use() );
			$client->reply(
				array(
					'system'  => TTLB_Chat_Prompt::build( array(), 'gathering' ),
					'history' => array(
						array(
							'from' => 'visitor',
							'text' => 'Hi',
						),
					),
				)
			);
			return array( 'ok' => true );
		} catch ( TTLB_Chat_Ai_Error $err ) {
			$out = array(
				'ok'   => false,
				'code' => $err->error_code,
			);
			if ( null !== $err->reason ) {
				$out['reason'] = $err->reason;
			}
			if ( null !== $err->detail ) {
				$out['detail'] = $err->detail;
			}
			return $out;
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat: connection test failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return array(
				'ok'   => false,
				'code' => 'ai_error',
			);
		}
	}
}
