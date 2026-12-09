<?php
/**
 * Routes owned by the foundation: GET /health, and the test-only routes used by tests/router.test.mjs.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Registers routes on the ttlb_register_routes action.
 */
final class TTLB_Core_Routes {

	/** Option that enables the test routes. Set by the test script with wp-cli and removed afterwards. */
	const TEST_OPTION = 'ttlb_test_routes';

	/**
	 * Registers the public health route and, when the test gate is open, the test routes.
	 *
	 * @return void
	 */
	public static function register(): void {
		TTLB_Router::add( 'GET', '/health', array( __CLASS__, 'health' ), array( 'limiter' => 'none' ) );

		if ( ! self::test_routes_enabled() ) {
			return;
		}
		// Tiny windows so the tests can see 429, Retry-After and recovery in seconds. The limiter test uses a 2 s window; the
		// concurrency test uses 10 hits in 60 s and its own bucket, so it cannot be disturbed by the other tests.
		add_filter(
			'ttlb_limits',
			static function ( $limits ) {
				$limits = is_array( $limits ) ? $limits : array();
				$limits['test']       = array( 2, 2 );
				$limits['test_burst'] = array( 10, 60 );
				return $limits;
			}
		);
		TTLB_Router::add( 'GET', '/__test/limit', array( __CLASS__, 'test_limit' ), array( 'limiter' => 'test' ) );
		TTLB_Router::add( 'POST', '/__test/body', array( __CLASS__, 'test_body' ) );
		TTLB_Router::add( 'POST', '/__test/limited-body', array( __CLASS__, 'test_body' ), array( 'limiter' => 'test' ) );
		TTLB_Router::add( 'GET', '/__test/burst', array( __CLASS__, 'test_limit' ), array( 'limiter' => 'test_burst' ) );
		TTLB_Router::add( 'GET', '/__test/admin', array( __CLASS__, 'test_admin' ), array( 'auth' => 'admin' ) );
	}

	/**
	 * GET /health. Public, no limiter. Reports booleans only, never a secret or an address.
	 *
	 * Differs from the Node shape on purpose: { ok, storage: "wordpress", email, slack, captcha } (Node reports
	 * google, zohoCalendar, crm, googleAuth and storage mode, which do not exist here). captcha is true when a site key is
	 * configured, which is when the check is enforced.
	 *
	 * @return array<string,mixed>
	 */
	public static function health(): array {
		return array(
			'ok'      => true,
			'storage' => 'wordpress',
			'email'   => TTLB_Mail::configured(),
			'slack'   => TTLB_Notify::configured(),
			'captcha' => TTLB_Turnstile::enabled(),
		);
	}

	/**
	 * Whether the test routes are registered. Both conditions must hold:
	 *  - the option ttlb_test_routes is '1' (set by the test script with wp-cli, removed afterwards), and
	 *  - the TTLB_TEST_ROUTES constant is true, OR the environment type is local or development (WP_ENVIRONMENT_TYPE).
	 * On a production server with neither, the option has no effect.
	 *
	 * @return bool
	 */
	public static function test_routes_enabled(): bool {
		if ( '1' !== get_option( self::TEST_OPTION, '' ) ) {
			return false;
		}
		return ( defined( 'TTLB_TEST_ROUTES' ) && true === constant( 'TTLB_TEST_ROUTES' ) ) || TTLB_Util::is_local_env();
	}

	/**
	 * Test route for the limiter (limit 2 per 2 seconds, or 10 per 60 seconds for /__test/burst).
	 *
	 * @return array<string,bool>
	 */
	public static function test_limit(): array {
		return array( 'ok' => true );
	}

	/**
	 * Test route for body checks. Returns the number of keys in the parsed body.
	 *
	 * @param TTLB_Request $request Request.
	 * @return array<string,mixed>
	 */
	public static function test_body( TTLB_Request $request ): array {
		return array(
			'ok'   => true,
			'keys' => count( $request->json() ),
		);
	}

	/**
	 * Test route for admin auth.
	 *
	 * @return array<string,bool>
	 */
	public static function test_admin(): array {
		return array( 'ok' => true );
	}
}
