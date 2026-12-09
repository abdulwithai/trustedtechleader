<?php
/**
 * Gemini client for the website chat. The only class that talks to Google. Ported from booking-server/src/features/chat/ai.mjs.
 *
 * The API key travels only in the x-goog-api-key header. It never goes in the URL, a body, an error message or a log line.
 * Errors are TTLB_Chat_Ai_Error with a short code (ai_timeout, ai_network, ai_http_<status>, ai_bad_output, ai_blocked).
 * Callers log the code only.
 *
 * The HTTP layer is injectable: the filter `ttlb_chat_ai_http` may return a callable that replaces the transport. Tests use a
 * fake transport that returns canned JSON, so no test makes a network call.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Coded failure of a model call. The message is fixed text, never provider text.
 */
final class TTLB_Chat_Ai_Error extends RuntimeException {

	/** @var string Short code, e.g. ai_timeout or ai_http_503. */
	public string $error_code;

	/** @var string|null Google's reason token (for example API_KEY_INVALID), when present. */
	public ?string $reason = null;

	/** @var string|null Short cleaned message from Google, key removed, at most 240 characters. */
	public ?string $detail = null;

	/**
	 * @param string $error_code Short code.
	 * @param string $message    Fixed message.
	 * @param array{reason?:?string,detail?:?string} $extra Google reason and detail, when present.
	 */
	public function __construct( string $error_code, string $message, array $extra = array() ) {
		parent::__construct( $message );
		$this->error_code = $error_code;
		$this->reason     = $extra['reason'] ?? null;
		$this->detail     = $extra['detail'] ?? null;
	}
}

/**
 * The client, the output checks and the request shape.
 */
final class TTLB_Chat_Ai {

	const GEMINI_ORIGIN       = 'https://generativelanguage.googleapis.com';
	const DEFAULT_MODEL       = 'gemini-3.5-flash';
	const STAGES              = array( 'gathering', 'confirming', 'confirmed' );
	const REPLY_MAX           = 1500;
	const MAX_OUTPUT_TOKENS   = 2048;
	const TEMPERATURE         = 0.6;
	const TIMEOUT_MS          = 10000;
	const DEADLINE_MS         = 25000;
	const OVERLOAD_DELAY_MS   = 800;
	const ERROR_BODY_MAX      = 4096;
	const DETAIL_MAX          = 240;
	const OVERLOAD_CODES      = array( 'ai_http_503', 'ai_http_429', 'ai_timeout', 'ai_network' );
	const REASON_RE           = '/^[A-Z][A-Z0-9_]{2,60}$/D';

	/** Caps for each lead field the model returns (characters). Longer values are cut, not rejected. */
	const LEAD_LIMITS = array(
		'name'         => 100,
		'email'        => 254,
		'phone'        => 50,
		'company'      => 200,
		'requirements' => 2000,
	);

	/** Model calls that found thinkingConfig rejected by the model, per model id, for this PHP process. @var array<string,bool> */
	public static array $thinking_rejected = array();

	/**
	 * Thinking config by model family: gemini-2.5 takes thinkingBudget 0, gemini-3.x takes thinkingLevel minimal. Others none.
	 *
	 * @param string $model Model id.
	 * @return array<string,mixed>|null
	 */
	public static function thinking_config_for( string $model ): ?array {
		if ( 1 === preg_match( '/^gemini-2\.5/', $model ) ) {
			return array( 'thinkingBudget' => 0 );
		}
		if ( 1 === preg_match( '/^gemini-3/', $model ) ) {
			return array( 'thinkingLevel' => 'minimal' );
		}
		return null;
	}

	/**
	 * JSON schema the model must follow (Gemini responseSchema subset). Same as RESPONSE_SCHEMA in ai.mjs.
	 *
	 * @return array<string,mixed>
	 */
	public static function response_schema(): array {
		return array(
			'type'       => 'OBJECT',
			'properties' => array(
				'reply' => array(
					'type'        => 'STRING',
					'description' => 'The next chat message to the visitor. 2 to 4 short sentences.',
				),
				'lead'  => array(
					'type'        => 'OBJECT',
					'description' => 'Every lead detail known so far. Use an empty string for anything unknown.',
					'properties'  => array(
						'name'         => array( 'type' => 'STRING' ),
						'email'        => array( 'type' => 'STRING' ),
						'phone'        => array( 'type' => 'STRING' ),
						'company'      => array( 'type' => 'STRING' ),
						'requirements' => array( 'type' => 'STRING' ),
					),
					'required'    => array( 'name', 'email', 'phone', 'company', 'requirements' ),
				),
				'stage' => array(
					'type' => 'STRING',
					'enum' => self::STAGES,
				),
			),
			'required'   => array( 'reply', 'lead', 'stage' ),
		);
	}

	/**
	 * Checks the model's JSON and returns the validated shape. Throws ai_bad_output for anything else.
	 *
	 * @param string $text Model text (JSON).
	 * @return array{reply:string,lead:array<string,string>,stage:string}
	 * @throws TTLB_Chat_Ai_Error ai_bad_output.
	 */
	public static function parse_output( string $text ): array {
		$value = json_decode( $text, true );
		if ( JSON_ERROR_NONE !== json_last_error() || ! self::is_object_like( $value ) ) {
			throw self::bad();
		}
		$reply = is_string( $value['reply'] ?? null ) ? trim( $value['reply'] ) : '';
		if ( '' === $reply || TTLB_Chat_Model::js_len( $reply ) > self::REPLY_MAX ) {
			throw self::bad();
		}
		if ( ! self::is_object_like( $value['lead'] ?? null ) ) {
			throw self::bad();
		}
		$stage = $value['stage'] ?? null;
		if ( ! is_string( $stage ) || ! in_array( $stage, self::STAGES, true ) ) {
			throw self::bad();
		}
		$lead = array();
		foreach ( self::LEAD_LIMITS as $key => $max ) {
			$raw = $value['lead'][ $key ] ?? '';
			if ( ! is_string( $raw ) ) {
				throw self::bad();
			}
			$lead[ $key ] = mb_substr( trim( $raw ), 0, $max, 'UTF-8' );
		}
		return array(
			'reply' => $reply,
			'lead'  => $lead,
			'stage' => $stage,
		);
	}

	/**
	 * Maps chat messages to Gemini contents: visitor is 'user', bot and owner are 'model'. Consecutive turns with the same
	 * role are merged, and leading 'model' turns are dropped (Gemini wants a user turn first).
	 *
	 * @param array<int,array{from:string,text:string}> $history Messages, oldest first.
	 * @return array<int,array{role:string,parts:array<int,array{text:string}>}>
	 */
	public static function to_contents( array $history ): array {
		$out = array();
		foreach ( $history as $m ) {
			$text = (string) ( $m['text'] ?? '' );
			if ( '' === $text ) {
				continue;
			}
			$role = 'visitor' === ( $m['from'] ?? '' ) ? 'user' : 'model';
			$last = count( $out ) - 1;
			if ( $last >= 0 && $out[ $last ]['role'] === $role ) {
				$out[ $last ]['parts'][0]['text'] .= "\n" . $text;
			} else {
				$out[] = array(
					'role'  => $role,
					'parts' => array( array( 'text' => $text ) ),
				);
			}
		}
		while ( array() !== $out && 'user' !== $out[0]['role'] ) {
			array_shift( $out );
		}
		return $out;
	}

	/**
	 * The default transport: wp_remote_post with a per-attempt timeout. Its error text is never kept.
	 *
	 * @return callable(array{url:string,headers:array<string,string>,body:string,timeout_ms:int}):array{status:int,body:string}
	 */
	public static function default_transport(): callable {
		return static function ( array $request ): array {
			$response = wp_remote_post(
				$request['url'],
				array(
					'timeout'     => max( 1, $request['timeout_ms'] ) / 1000,
					'redirection' => 0,
					'headers'     => $request['headers'],
					'body'        => $request['body'],
				)
			);
			if ( is_wp_error( $response ) ) {
				$message = strtolower( $response->get_error_message() );
				if ( str_contains( $message, 'timed out' ) || str_contains( $message, 'timeout' ) ) {
					throw new TTLB_Chat_Ai_Error( 'ai_timeout', 'Chat AI timed out' );
				}
				throw new TTLB_Chat_Ai_Error( 'ai_network', 'Chat AI request failed' );
			}
			return array(
				'status' => (int) wp_remote_retrieve_response_code( $response ),
				'body'   => (string) wp_remote_retrieve_body( $response ),
			);
		};
	}

	/**
	 * The transport in use: the filter `ttlb_chat_ai_http` may supply one (tests, or a proxy), else the default.
	 *
	 * @return callable
	 */
	public static function transport(): callable {
		if ( ! self::custom_transport_allowed() ) {
			return self::default_transport();
		}
		$custom = apply_filters( 'ttlb_chat_ai_http', null );
		return is_callable( $custom ) ? $custom : self::default_transport();
	}

	/**
	 * The ttlb_chat_ai_http filter is honoured only in a local or development environment, or when the wp-config constant
	 * TTLB_ALLOW_AI_TRANSPORT is true. On production a stray filter cannot send the visitor's text or the key elsewhere.
	 *
	 * @return bool
	 */
	public static function custom_transport_allowed(): bool {
		if ( defined( 'TTLB_ALLOW_AI_TRANSPORT' ) && true === constant( 'TTLB_ALLOW_AI_TRANSPORT' ) ) {
			return true;
		}
		// Test seam for the production branch (WordPress caches the environment type, so it cannot be changed at run time).
		// The filter can only lower the answer: it is combined with is_local_env() by AND, never used to enable the transport.
		return TTLB_Util::is_local_env() && (bool) apply_filters( 'ttlb_chat_ai_local_env', true );
	}

	/**
	 * A model client for one key and model.
	 *
	 * @param string $api_key Key (never logged, never returned).
	 * @param string $model   Model id.
	 * @param array{timeout_ms?:int,deadline_ms?:int,retry_delay_ms?:int,transport?:callable|null} $opts Overrides for tests.
	 * @return TTLB_Chat_Ai_Client
	 */
	public static function client( string $api_key, string $model = self::DEFAULT_MODEL, array $opts = array() ): TTLB_Chat_Ai_Client {
		return new TTLB_Chat_Ai_Client( $api_key, $model, $opts );
	}

	/**
	 * Not an object or list that the output contract accepts. Empty arrays count as objects (JSON {} decodes to []).
	 *
	 * @param mixed $value Decoded JSON value.
	 * @return bool
	 */
	public static function is_object_like( $value ): bool {
		// A non-empty JSON list is rejected, as Node does. An empty array is accepted: after json_decode( ..., true ) an empty
		// [] and an empty {} look the same, and a lead with no fields is valid.
		return is_array( $value ) && ( array() === $value || ! array_is_list( $value ) );
	}

	/**
	 * The format error.
	 *
	 * @return TTLB_Chat_Ai_Error
	 */
	public static function bad(): TTLB_Chat_Ai_Error {
		return new TTLB_Chat_Ai_Error( 'ai_bad_output', 'Chat AI returned an unusable answer' );
	}
}

/**
 * One model client: a key and a model. Retries and deadlines follow ai.mjs.
 */
final class TTLB_Chat_Ai_Client {

	/** @var string */
	private string $api_key;

	/** @var string */
	private string $model;

	/** @var int */
	private int $timeout_ms;

	/** @var int */
	private int $deadline_ms;

	/** @var int */
	private int $retry_delay_ms;

	/** @var callable */
	private $transport;

	/**
	 * @param string $api_key Key.
	 * @param string $model   Model id.
	 * @param array{timeout_ms?:int,deadline_ms?:int,retry_delay_ms?:int,transport?:callable|null} $opts Options.
	 */
	public function __construct( string $api_key, string $model, array $opts = array() ) {
		if ( '' === $api_key ) {
			throw new InvalidArgumentException( 'A Gemini client needs a key.' );
		}
		$this->api_key        = $api_key;
		$this->model          = '' !== $model ? $model : TTLB_Chat_Ai::DEFAULT_MODEL;
		$this->timeout_ms     = (int) ( $opts['timeout_ms'] ?? TTLB_Chat_Ai::TIMEOUT_MS );
		$this->deadline_ms    = (int) ( $opts['deadline_ms'] ?? TTLB_Chat_Ai::DEADLINE_MS );
		$this->retry_delay_ms = (int) ( $opts['retry_delay_ms'] ?? TTLB_Chat_Ai::OVERLOAD_DELAY_MS );
		$this->transport      = $opts['transport'] ?? TTLB_Chat_Ai::transport();
	}

	/**
	 * One model turn. Returns the validated answer or throws TTLB_Chat_Ai_Error. Per call, at most one retry for each reason:
	 * a 400 on a request that carried thinkingConfig is retried without it, and a 503, 429, timeout or network error is
	 * retried once as the same request after 800 ms. Everything runs under one deadline (25 s).
	 *
	 * @param array{system:string,history:array<int,array{from:string,text:string}>} $input System text and history.
	 * @return array{reply:string,lead:array<string,string>,stage:string}
	 * @throws TTLB_Chat_Ai_Error On failure.
	 */
	public function reply( array $input ): array {
		$thinking        = TTLB_Chat_Ai::thinking_config_for( $this->model );
		$deadline        = microtime( true ) + $this->deadline_ms / 1000;
		$with_thinking   = null !== $thinking && empty( TTLB_Chat_Ai::$thinking_rejected[ $this->model ] );
		$thinking_retry  = false;
		$overload_retry  = false;
		$rejected_now    = false;

		for ( ;; ) {
			$remaining_ms = (int) floor( ( $deadline - microtime( true ) ) * 1000 );
			if ( $remaining_ms <= 0 ) {
				throw new TTLB_Chat_Ai_Error( 'ai_timeout', 'Chat AI timed out' );
			}
			try {
				$out = $this->send( $input, $with_thinking ? $thinking : null, min( $this->timeout_ms, $remaining_ms ) );
				if ( $rejected_now ) {
					TTLB_Chat_Ai::$thinking_rejected[ $this->model ] = true;
				}
				return $out;
			} catch ( TTLB_Chat_Ai_Error $err ) {
				if ( $with_thinking && ! $thinking_retry && 'ai_http_400' === $err->error_code ) {
					$thinking_retry = true;
					$rejected_now   = true;
					$with_thinking  = false;
					continue;
				}
				if ( in_array( $err->error_code, TTLB_Chat_Ai::OVERLOAD_CODES, true ) && ! $overload_retry ) {
					$overload_retry = true;
					if ( $this->retry_delay_ms > 0 ) {
						usleep( $this->retry_delay_ms * 1000 );
					}
					continue;
				}
				throw $err;
			}
		}
	}

	/**
	 * One HTTP call and the parsing of its answer.
	 *
	 * @param array{system:string,history:array<int,array{from:string,text:string}>} $input    Input.
	 * @param array<string,mixed>|null                                                $thinking Thinking config or null.
	 * @param int                                                                     $attempt_ms Time this attempt may take.
	 * @return array{reply:string,lead:array<string,string>,stage:string}
	 * @throws TTLB_Chat_Ai_Error
	 */
	private function send( array $input, ?array $thinking, int $attempt_ms ): array {
		$generation = array(
			'responseMimeType' => 'application/json',
			'responseSchema'   => TTLB_Chat_Ai::response_schema(),
			'temperature'      => TTLB_Chat_Ai::TEMPERATURE,
			'maxOutputTokens'  => TTLB_Chat_Ai::MAX_OUTPUT_TOKENS,
		);
		if ( null !== $thinking ) {
			$generation['thinkingConfig'] = $thinking;
		}
		$body = wp_json_encode(
			array(
				'systemInstruction' => array( 'parts' => array( array( 'text' => $input['system'] ) ) ),
				'contents'          => TTLB_Chat_Ai::to_contents( $input['history'] ),
				'generationConfig'  => $generation,
			),
			JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE
		);
		if ( false === $body ) {
			throw TTLB_Chat_Ai::bad();
		}
		$url = TTLB_Chat_Ai::GEMINI_ORIGIN . '/v1beta/models/' . rawurlencode( $this->model ) . ':generateContent';

		$response = call_user_func(
			$this->transport,
			array(
				'url'        => $url,
				'headers'    => array(
					'Content-Type'   => 'application/json',
					'x-goog-api-key' => $this->api_key,
				),
				'body'       => $body,
				'timeout_ms' => $attempt_ms,
			)
		);
		$status = (int) ( $response['status'] ?? 0 );
		$raw    = (string) ( $response['body'] ?? '' );

		if ( $status < 200 || $status > 299 ) {
			$info = $this->read_error( $raw );
			throw new TTLB_Chat_Ai_Error( 'ai_http_' . $status, 'Chat AI returned HTTP ' . $status, $info );
		}

		$json = json_decode( $raw, true );
		if ( JSON_ERROR_NONE !== json_last_error() || ! is_array( $json ) ) {
			throw TTLB_Chat_Ai::bad();
		}
		// Blocked or filtered: no candidate, a block reason, or a SAFETY finish. This is not a model format problem.
		$candidates = $json['candidates'] ?? null;
		$candidate  = is_array( $candidates ) && array_is_list( $candidates ) && isset( $candidates[0] ) ? $candidates[0] : null;
		$blocked    = $json['promptFeedback']['blockReason'] ?? null;
		if ( ! is_array( $candidate ) || ( null !== $blocked && '' !== $blocked ) || ( $candidate['finishReason'] ?? '' ) === 'SAFETY' ) {
			throw new TTLB_Chat_Ai_Error( 'ai_blocked', 'Chat AI blocked the request' );
		}
		// A cut-off answer is a format problem, not a block.
		if ( ( $candidate['finishReason'] ?? '' ) === 'MAX_TOKENS' ) {
			throw TTLB_Chat_Ai::bad();
		}
		$parts = $candidate['content']['parts'] ?? null;
		$text  = '';
		if ( is_array( $parts ) ) {
			foreach ( $parts as $part ) {
				$text .= is_array( $part ) && is_string( $part['text'] ?? null ) ? $part['text'] : '';
			}
		}
		if ( '' === $text ) {
			throw TTLB_Chat_Ai::bad();
		}
		return TTLB_Chat_Ai::parse_output( $text );
	}

	/**
	 * Reads the start of a failed response. Keeps Google's reason token and a cleaned message, with the key removed.
	 * Never throws: a body that is not JSON gives no extra fields.
	 *
	 * @param string $raw Response body.
	 * @return array{reason?:string,detail?:string}
	 */
	private function read_error( string $raw ): array {
		$json = json_decode( substr( $raw, 0, TTLB_Chat_Ai::ERROR_BODY_MAX ), true );
		if ( ! is_array( $json ) || ! TTLB_Chat_Ai::is_object_like( $json['error'] ?? null ) ) {
			return array();
		}
		$error   = $json['error'];
		$details = is_array( $error['details'] ?? null ) ? $error['details'] : array();
		$reason  = null;
		foreach ( $details as $d ) {
			if ( is_array( $d ) && is_string( $d['reason'] ?? null ) && 1 === preg_match( TTLB_Chat_Ai::REASON_RE, $d['reason'] ) ) {
				$reason = $d['reason'];
				break;
			}
		}
		if ( null === $reason && is_string( $error['status'] ?? null ) && 1 === preg_match( TTLB_Chat_Ai::REASON_RE, $error['status'] ) ) {
			$reason = $error['status'];
		}
		$out = array();
		if ( null !== $reason ) {
			$out['reason'] = $reason;
		}
		if ( is_string( $error['message'] ?? null ) ) {
			$detail = str_replace( $this->api_key, '', $error['message'] );
			$detail = (string) preg_replace( '/[\x00-\x1f\x7f]/', ' ', $detail );
			$detail = trim( (string) preg_replace( '/\s+/', ' ', $detail ) );
			$detail = trim( mb_substr( $detail, 0, TTLB_Chat_Ai::DETAIL_MAX, 'UTF-8' ) );
			if ( '' !== $detail ) {
				$out['detail'] = $detail;
			}
		}
		return $out;
	}
}
