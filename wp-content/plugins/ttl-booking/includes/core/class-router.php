<?php
/**
 * Request router for the booking API. Runs on plugins_loaded (priority 1) and answers under /api/booking and /wpapi/booking.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Follows createHandler in booking-server/src/server.mjs step by step, in the same order:
 * path prefix, CORS and Vary, OPTIONS (204 for any path under the prefix), route lookup (404 or 405), per-IP limiter (429),
 * then for body routes Content-Type (415), size (413) and JSON (400), then the handler. Any unexpected throwable becomes
 * 500 internal_error, and only its class name is logged.
 */
final class TTLB_Router {

	/** Route prefixes. Both map to the same routes. /api/booking is the production prefix, /wpapi/booking the A/B prefix. */
	const PREFIXES = array( '/api/booking', '/wpapi/booking' );

	/** Body size limit in bytes (MAX_BODY_BYTES in server.mjs). */
	const MAX_BODY = 16384;

	/** Methods allowed by CORS (as in server.mjs). */
	const CORS_METHODS = 'GET, POST, OPTIONS';

	/** Request headers allowed by CORS. */
	const CORS_HEADERS = 'Content-Type, X-Booking-Token';

	/** Preflight cache time in seconds. */
	const CORS_MAX_AGE = '600';

	/** Nesting depth for json_decode. Large enough for any body that fits in MAX_BODY. */
	const JSON_DEPTH = 8192;

	/** @var array<string,array<string,mixed>> Keyed by "METHOD /route". */
	private static $routes = array();

	/** @var bool Whether ttlb_register_routes has run in this request. */
	private static $booted = false;

	/**
	 * Registers a route. Call it from a ttlb_register_routes action callback.
	 *
	 * Options:
	 *  - limiter: name from TTLB_RateLimit (reads, writes, manage, contact, chat, chatPoll, forms), or 'none' (default).
	 *  - captcha: bool. Documentation only: the handler calls $request->require_captcha() after validation, as in server.mjs.
	 *  - auth:    'public' (default) or 'admin' (WordPress login cookie with manage_options; 401 unauthorized otherwise).
	 *  - body:    bool. Read and check a JSON body. Default: true for every method except GET.
	 *  - max_body: int bytes. Default MAX_BODY (16384).
	 *
	 * @param string   $method  GET, POST, PUT, PATCH or DELETE.
	 * @param string   $path    Route path such as /book (leading slash, no trailing slash).
	 * @param callable $handler Receives TTLB_Request. Returns TTLB_Response or an array (sent as 200 JSON).
	 * @param array<string,mixed> $opts See above.
	 * @return void
	 * @throws LogicException On an invalid definition or a duplicate route.
	 */
	public static function add( string $method, string $path, callable $handler, array $opts = array() ): void {
		if ( ! in_array( $method, array( 'GET', 'POST', 'PUT', 'PATCH', 'DELETE' ), true ) ) {
			throw new LogicException( 'Unsupported method for route.' );
		}
		$route = self::normalize_route( $path );
		$key   = $method . ' ' . $route;
		if ( isset( self::$routes[ $key ] ) ) {
			throw new LogicException( 'Duplicate route: ' . $key );
		}
		$limiter = isset( $opts['limiter'] ) ? (string) $opts['limiter'] : 'none';
		if ( 'none' !== $limiter && null === TTLB_RateLimit::limit( $limiter ) ) {
			throw new LogicException( 'Unknown limiter: ' . $limiter );
		}
		$auth = isset( $opts['auth'] ) ? (string) $opts['auth'] : 'public';
		if ( ! in_array( $auth, array( 'public', 'admin' ), true ) ) {
			throw new LogicException( 'Unknown auth mode.' );
		}
		self::$routes[ $key ] = array(
			'method'   => $method,
			'route'    => $route,
			'handler'  => $handler,
			'limiter'  => $limiter,
			'captcha'  => ! empty( $opts['captcha'] ),
			'auth'     => $auth,
			'body'     => array_key_exists( 'body', $opts ) ? (bool) $opts['body'] : 'GET' !== $method,
			'max_body' => isset( $opts['max_body'] ) ? (int) $opts['max_body'] : self::MAX_BODY,
		);
	}

	/**
	 * Registered routes for introspection and tests.
	 *
	 * @return array<string,array<string,mixed>>
	 */
	public static function routes(): array {
		return self::$routes;
	}

	/**
	 * Clears all routes and the boot flag. Tests only.
	 *
	 * @return void
	 */
	public static function reset(): void {
		self::$routes = array();
		self::$booted = false;
	}

	/**
	 * plugins_loaded priority 1 callback. Returns at once unless the request path is under a prefix. Under a prefix it
	 * answers and exits.
	 *
	 * @return void
	 */
	public static function maybe_dispatch(): void {
		if ( PHP_SAPI === 'cli' || ( defined( 'WP_CLI' ) && WP_CLI ) || ( defined( 'DOING_CRON' ) && DOING_CRON ) ) {
			return;
		}
		$path = TTLB_Request::normalize_path( TTLB_Request::raw_path() );
		foreach ( self::PREFIXES as $prefix ) {
			if ( $path === $prefix || 0 === strpos( $path, $prefix . '/' ) ) {
				self::dispatch( $path, $prefix );
				exit;
			}
		}
	}

	/**
	 * Answers one API request. Always sends a response.
	 *
	 * @param string $path   Normalised request path.
	 * @param string $prefix Matched prefix.
	 * @return void
	 */
	public static function dispatch( string $path, string $prefix ): void {
		$response = null;
		// A notice or warning must never reach the output before the headers (m1). wpdb errors are kept out of the output too.
		ini_set( 'display_errors', '0' ); // phpcs:ignore WordPress.PHP.IniSet.display_errors_Blacklisted
		global $wpdb;
		if ( is_object( $wpdb ) ) {
			$wpdb->hide_errors();
		}
		TTLB_Util::ensure_runtime(); // Loads helper functions only; no database access.
		$cors   = self::cors_headers();
		$method = isset( $_SERVER['REQUEST_METHOD'] ) && is_string( $_SERVER['REQUEST_METHOD'] ) ? $_SERVER['REQUEST_METHOD'] : 'GET';
		// Label for logs: method and route only. The raw path is never logged.
		$label = 'request';
		try {
			// Preflight first, as Node does: it never depends on the database schema or on module code.
			if ( 'OPTIONS' === $method ) {
				self::send( new TTLB_Response( 204 ), $cors );
			}

			TTLB_Util::ensure_runtime();
			TTLB_Db::maybe_upgrade();
			self::boot();

			$route = substr( $path, strlen( $prefix ) );
			$route = rtrim( $route, '/' );
			$route = '' === $route ? '/' : $route;

			$key   = $method . ' ' . $route;
			$label = $key;
			if ( ! isset( self::$routes[ $key ] ) ) {
				$response = self::path_exists( $route )
					? TTLB_Http::error( 405, 'method_not_allowed' )
					: TTLB_Http::error( 404, 'not_found' );
				self::send( $response, $cors );
			}
			$def = self::$routes[ $key ];

			$ip = TTLB_Request::client_ip();
			if ( 'none' !== $def['limiter'] ) {
				list( $max, $window ) = TTLB_RateLimit::limit( $def['limiter'] );
				$hit                 = TTLB_RateLimit::hit( $def['limiter'], $ip, $max, $window );
				if ( ! $hit['allowed'] ) {
					// Retry-After is the full window, as server.mjs sends it.
					self::send(
						TTLB_Http::error( 429, 'rate_limited', array( 'headers' => array( 'Retry-After' => (string) $window ) ) ),
						$cors
					);
				}
			}

			if ( 'admin' === $def['auth'] ) {
				self::require_admin();
			}

			$body = array();
			if ( $def['body'] ) {
				$body = self::read_body( (int) $def['max_body'] );
			}

			$request = new TTLB_Request(
				$method,
				$def['route'],
				TTLB_Request::headers_from_server(),
				TTLB_Request::parse_query( TTLB_Request::raw_query() ),
				$ip,
				$body
			);
			$result = call_user_func( $def['handler'], $request );
			if ( $result instanceof TTLB_Response ) {
				$response = $result;
			} elseif ( is_array( $result ) ) {
				$response = TTLB_Http::json( $result, 200 );
			} else {
				$response = TTLB_Http::error( 500, 'internal_error' );
				error_log( 'TTLB router: handler for ' . $key . ' returned an unsupported value.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		} catch ( TTLB_Api_Error $e ) {
			$extra = array( 'headers' => $e->headers );
			if ( '' !== $e->getMessage() ) {
				$extra['message'] = $e->getMessage();
			}
			if ( $e->status >= 500 ) {
				error_log( 'TTLB router: ' . $e->error_code . ' on ' . $label . ' (HTTP ' . $e->status . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
			$response = TTLB_Http::error( $e->status, $e->error_code, $extra );
		} catch ( Throwable $e ) {
			error_log( 'TTLB router: unexpected ' . get_class( $e ) . ' on ' . $label . '.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			$response = TTLB_Http::error( 500, 'internal_error' );
		}
		self::send( $response, $cors );
	}

	/**
	 * Runs the ttlb_register_routes action once per request, so modules and core routes register before the lookup.
	 *
	 * @return void
	 */
	private static function boot(): void {
		if ( self::$booted ) {
			return;
		}
		self::$booted = true;
		self::run_isolated( 'ttlb_register_routes' );
	}

	/**
	 * Runs every callback of a hook one by one. A callback that throws is logged (callback label and class name only) and
	 * skipped, so one broken module cannot stop the others or the API. Same order as do_action (priority, then insertion).
	 *
	 * @param string $hook Action name.
	 * @return void
	 */
	private static function run_isolated( string $hook ): void {
		global $wp_filter;
		if ( empty( $wp_filter[ $hook ] ) || ! $wp_filter[ $hook ] instanceof WP_Hook ) {
			return;
		}
		foreach ( $wp_filter[ $hook ]->callbacks as $callbacks ) {
			foreach ( $callbacks as $callback ) {
				try {
					call_user_func( $callback['function'] );
				} catch ( Throwable $e ) {
					error_log( 'TTLB routes: ' . self::callback_label( $callback['function'] ) . ' skipped (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				}
			}
		}
	}

	/**
	 * Label of a hook callback for logs: the file of a closure (for example booking/module.php) or the class and method.
	 *
	 * @param callable $callback Callback.
	 * @return string
	 */
	private static function callback_label( $callback ): string {
		if ( $callback instanceof Closure ) {
			$file = ( new ReflectionFunction( $callback ) )->getFileName();
			return 'closure in ' . ( is_string( $file ) ? basename( dirname( $file ) ) . '/' . basename( $file ) : 'unknown file' );
		}
		if ( is_array( $callback ) ) {
			$class = is_object( $callback[0] ) ? get_class( $callback[0] ) : (string) $callback[0];
			return $class . '::' . (string) $callback[1];
		}
		return is_string( $callback ) ? $callback : 'callable';
	}

	/**
	 * Sends a response with the CORS headers and exits.
	 *
	 * @param TTLB_Response        $response Response.
	 * @param array<string,string> $cors     Headers from cors_headers().
	 * @return void
	 */
	private static function send( TTLB_Response $response, array $cors ): void {
		$response->send( $cors );
		exit;
	}

	/**
	 * Vary and, for an allowed origin, the Access-Control headers. Same values as server.mjs.
	 *
	 * @return array<string,string>
	 */
	private static function cors_headers(): array {
		$headers = array( 'Vary' => 'Origin' );
		$origin  = isset( $_SERVER['HTTP_ORIGIN'] ) && is_string( $_SERVER['HTTP_ORIGIN'] ) ? $_SERVER['HTTP_ORIGIN'] : '';
		if ( '' === $origin ) {
			return $headers;
		}
		try {
			$allowed = TTLB_Settings::allowed_origins();
		} catch ( Throwable $e ) {
			// Settings unreadable: no CORS header. The preflight still answers 204, as it must.
			$allowed = array();
		}
		if ( in_array( $origin, $allowed, true ) ) {
			$headers['Access-Control-Allow-Origin']  = $origin;
			$headers['Access-Control-Allow-Methods'] = self::CORS_METHODS;
			$headers['Access-Control-Allow-Headers'] = self::CORS_HEADERS;
			$headers['Access-Control-Max-Age']       = self::CORS_MAX_AGE;
		}
		return $headers;
	}

	/**
	 * True when any method is registered for the route (used for 405 versus 404).
	 *
	 * @param string $route Route path.
	 * @return bool
	 */
	private static function path_exists( string $route ): bool {
		foreach ( self::$routes as $def ) {
			if ( $def['route'] === $route ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Reads and checks a JSON object body. Order and messages as readJsonBody in server.mjs.
	 *
	 * @param int $max Size limit in bytes.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 415, 413 or 400.
	 */
	private static function read_body( int $max ): array {
		$type_raw = isset( $_SERVER['CONTENT_TYPE'] ) && is_string( $_SERVER['CONTENT_TYPE'] ) ? $_SERVER['CONTENT_TYPE'] : '';
		$parts    = explode( ';', $type_raw );
		$type     = strtolower( trim( $parts[0] ) );
		if ( 'application/json' !== $type ) {
			throw new TTLB_Api_Error( 415, 'unsupported_media_type' );
		}
		$declared = isset( $_SERVER['CONTENT_LENGTH'] ) && is_numeric( $_SERVER['CONTENT_LENGTH'] ) ? (float) $_SERVER['CONTENT_LENGTH'] : 0.0;
		if ( $declared > $max ) {
			throw new TTLB_Api_Error( 413, 'payload_too_large' );
		}

		$data = '';
		$fh   = fopen( 'php://input', 'rb' );
		if ( false === $fh ) {
			throw new TTLB_Api_Error( 400, 'invalid_json' );
		}
		while ( ! feof( $fh ) ) {
			$chunk = fread( $fh, 8192 );
			if ( false === $chunk ) {
				break;
			}
			$data .= $chunk;
			if ( strlen( $data ) > $max ) {
				fclose( $fh );
				throw new TTLB_Api_Error( 413, 'payload_too_large' );
			}
		}
		fclose( $fh );

		try {
			$object = json_decode( $data, false, self::JSON_DEPTH, JSON_THROW_ON_ERROR );
		} catch ( JsonException $e ) {
			throw new TTLB_Api_Error( 400, 'invalid_json' );
		}
		if ( ! $object instanceof stdClass ) {
			throw new TTLB_Api_Error( 400, 'invalid_json', TTLB_Http::MESSAGE_NOT_OBJECT );
		}
		return (array) json_decode( $data, true, self::JSON_DEPTH, JSON_THROW_ON_ERROR );
	}

	/**
	 * Admin routes: a valid logged-in cookie for a user with manage_options. Anything else is 401.
	 *
	 * @return void
	 * @throws TTLB_Api_Error 401 unauthorized.
	 */
	private static function require_admin(): void {
		$user = 0;
		if ( function_exists( 'wp_validate_auth_cookie' ) ) {
			$user = (int) wp_validate_auth_cookie( '', 'logged_in' );
		}
		if ( $user <= 0 || ! user_can( $user, 'manage_options' ) ) {
			throw new TTLB_Api_Error( 401, 'unauthorized' );
		}
	}

	/**
	 * Route with a leading slash, no trailing slash ('/' for root).
	 *
	 * @param string $path Input.
	 * @return string
	 */
	private static function normalize_route( string $path ): string {
		if ( '' === $path || '/' !== $path[0] ) {
			throw new LogicException( 'Route path must start with /.' );
		}
		$route = rtrim( $path, '/' );
		return '' === $route ? '/' : $route;
	}
}
