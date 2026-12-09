<?php
/**
 * Request view used by route handlers: method, route path, query, headers, client IP and parsed JSON body.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Built by the router from the PHP server variables. Parsing follows booking-server: URL path normalisation like the WHATWG
 * URL parser, URLSearchParams-style query lookups, and clientIp() from client-ip.mjs.
 */
final class TTLB_Request {

	/** @var string GET, POST, ... */
	public $method;

	/** @var string Route path under the prefix, without trailing slashes ('/' for the root). */
	public $route;

	/** @var array<string,string> Lowercase header names. */
	public $headers;

	/** @var array<string,string> Query values (first occurrence wins, as URLSearchParams.get). */
	public $query;

	/** @var string Client IP. */
	public $ip;

	/** @var array<string,mixed> Parsed JSON object body, or empty for GET. */
	public $body;

	/**
	 * @param string               $method  HTTP method.
	 * @param string               $route   Route path.
	 * @param array<string,string> $headers Lowercase headers.
	 * @param array<string,string> $query   Parsed query.
	 * @param string               $ip      Client IP.
	 * @param array<string,mixed>  $body    Parsed body.
	 */
	public function __construct( string $method, string $route, array $headers, array $query, string $ip, array $body = array() ) {
		$this->method  = $method;
		$this->route   = $route;
		$this->headers = $headers;
		$this->query   = $query;
		$this->ip      = $ip;
		$this->body    = $body;
	}

	/**
	 * Parsed JSON object body.
	 *
	 * @return array<string,mixed>
	 */
	public function json(): array {
		return $this->body;
	}

	/**
	 * Query value or null when absent.
	 *
	 * @param string $key Name.
	 * @return string|null
	 */
	public function query_value( string $key ): ?string {
		return $this->query[ $key ] ?? null;
	}

	/**
	 * Header value (lowercase name) or null.
	 *
	 * @param string $key Lowercase header name, for example x-booking-token.
	 * @return string|null
	 */
	public function header( string $key ): ?string {
		return $this->headers[ strtolower( $key ) ] ?? null;
	}

	/**
	 * Client IP address.
	 *
	 * @return string
	 */
	public function ip(): string {
		return $this->ip;
	}

	/**
	 * Runs the Turnstile check for this request's body. Call it after validating input, as server.mjs does.
	 *
	 * @return void
	 * @throws TTLB_Api_Error 400 captcha_failed or 503 captcha_unavailable.
	 */
	public function require_captcha(): void {
		TTLB_Turnstile::require_captcha( $this->body, $this->ip );
	}

	/**
	 * Path of the request as sent by the client (REQUEST_URI without the query string), not decoded.
	 *
	 * @return string
	 */
	public static function raw_path(): string {
		$uri = isset( $_SERVER['REQUEST_URI'] ) && is_string( $_SERVER['REQUEST_URI'] ) ? $_SERVER['REQUEST_URI'] : '';
		$pos = strpos( $uri, '?' );
		return false === $pos ? $uri : substr( $uri, 0, $pos );
	}

	/**
	 * Normalises a path the way the WHATWG URL parser does (backslash as slash, "." and ".." segments). Percent-encoding is
	 * kept as sent, because Node does not decode it either.
	 *
	 * @param string $path Raw path, starting with '/'.
	 * @return string
	 */
	public static function normalize_path( string $path ): string {
		$segments = explode( '/', str_replace( '\\', '/', $path ) );
		$last     = count( $segments ) - 1;
		$out      = array();
		foreach ( $segments as $i => $segment ) {
			$lower = strtolower( $segment );
			if ( '.' === $segment || '%2e' === $lower ) {
				if ( $i === $last ) {
					$out[] = '';
				}
				continue;
			}
			if ( in_array( $lower, array( '..', '.%2e', '%2e.', '%2e%2e' ), true ) ) {
				if ( count( $out ) > 1 ) {
					array_pop( $out );
				}
				if ( $i === $last ) {
					$out[] = '';
				}
				continue;
			}
			$out[] = $segment;
		}
		return implode( '/', $out );
	}

	/**
	 * Parses a query string like URLSearchParams: keys are not renamed, '+' becomes a space, the first value wins.
	 *
	 * @param string $query Raw query string without '?'.
	 * @return array<string,string>
	 */
	public static function parse_query( string $query ): array {
		$out = array();
		if ( '' === $query ) {
			return $out;
		}
		foreach ( explode( '&', $query ) as $pair ) {
			if ( '' === $pair ) {
				continue;
			}
			$eq    = strpos( $pair, '=' );
			$key   = urldecode( false === $eq ? $pair : substr( $pair, 0, $eq ) );
			$value = false === $eq ? '' : urldecode( substr( $pair, $eq + 1 ) );
			if ( ! array_key_exists( $key, $out ) ) {
				$out[ $key ] = $value;
			}
		}
		return $out;
	}

	/**
	 * Raw query string of the current request.
	 *
	 * @return string
	 */
	public static function raw_query(): string {
		$uri = isset( $_SERVER['REQUEST_URI'] ) && is_string( $_SERVER['REQUEST_URI'] ) ? $_SERVER['REQUEST_URI'] : '';
		$pos = strpos( $uri, '?' );
		return false === $pos ? '' : substr( $uri, $pos + 1 );
	}

	/**
	 * Lowercase header map from the PHP server variables.
	 *
	 * @return array<string,string>
	 */
	public static function headers_from_server(): array {
		$out = array();
		foreach ( $_SERVER as $name => $value ) {
			if ( ! is_string( $value ) ) {
				continue;
			}
			if ( 0 === strpos( $name, 'HTTP_' ) ) {
				$out[ strtolower( str_replace( '_', '-', substr( $name, 5 ) ) ) ] = $value;
			} elseif ( 'CONTENT_TYPE' === $name || 'CONTENT_LENGTH' === $name ) {
				$out[ strtolower( str_replace( '_', '-', $name ) ) ] = $value;
			}
		}
		return $out;
	}

	/**
	 * Client IP. REMOTE_ADDR, unless TTLB_TRUSTED_PROXY_HEADERS is true and REMOTE_ADDR is loopback. Then the LAST
	 * X-Forwarded-For entry is used, as client-ip.mjs does. Earlier entries can be forged, so they are never used.
	 *
	 * @return string
	 */
	public static function client_ip(): string {
		$remote = isset( $_SERVER['REMOTE_ADDR'] ) && is_string( $_SERVER['REMOTE_ADDR'] ) ? $_SERVER['REMOTE_ADDR'] : '';
		if ( defined( 'TTLB_TRUSTED_PROXY_HEADERS' ) && TTLB_TRUSTED_PROXY_HEADERS === true && in_array( $remote, array( '127.0.0.1', '::1', '::ffff:127.0.0.1' ), true ) ) {
			$xff   = isset( $_SERVER['HTTP_X_FORWARDED_FOR'] ) && is_string( $_SERVER['HTTP_X_FORWARDED_FOR'] ) ? $_SERVER['HTTP_X_FORWARDED_FOR'] : '';
			$parts = explode( ',', $xff );
			$last  = trim( (string) end( $parts ) );
			if ( '' !== $last ) {
				return substr( $last, 0, 64 );
			}
		}
		return '' !== $remote ? $remote : 'unknown';
	}
}
