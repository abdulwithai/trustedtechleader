<?php
/**
 * Shared helpers for the ttl-booking PHP checks (wp eval-file). Loaded with require_once by each test file.
 *
 * Shared-state rules, enforced here:
 *  - Settings go only to the option named by the ttlb_settings_option_name filter (ttlb_settings_booking_test). The live
 *    ttlb_settings option is never written.
 *  - ttlb_mail_capture, ttlb_mail_outbox, ttlb_cap_tripped, ttlb_feed_key, home, siteurl and admin_email are saved at start
 *    and restored (or confirmed unchanged) at stop. ttlb_mail_outbox is restored exactly, so mail from other modules is kept.
 *  - The clock is fixed through TTLB_Booking_Service::set_clock and reset at stop.
 *  - Slack: TTLB_SLACK_WEBHOOK_URL is defined for this PHP process only, and pre_http_request captures the posts. Nothing
 *    leaves the process.
 *  - Every row created has an @example.invalid address or a reason starting with TEST; both are deleted at stop.
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file.\n" );
	exit( 2 );
}

$GLOBALS['ttlb_results'] = array( 'pass' => 0, 'fail' => 0, 'failed' => array() );

/**
 * Records and prints one check.
 *
 * @param string $name Check name.
 * @param bool   $ok   Result.
 * @param string $note Detail shown on failure.
 * @return void
 */
function ttlb_t( string $name, bool $ok, string $note = '' ): void {
	if ( $ok ) {
		++$GLOBALS['ttlb_results']['pass'];
		echo 'PASS ' . $name . "\n";
		return;
	}
	++$GLOBALS['ttlb_results']['fail'];
	$GLOBALS['ttlb_results']['failed'][] = $name;
	echo 'FAIL ' . $name . ( '' !== $note ? ' -- ' . $note : '' ) . "\n";
}

/**
 * Prints the RESULT line and exits with 0 only when every check passed.
 *
 * @param string $suite Suite name.
 * @return void
 */
function ttlb_finish( string $suite ): void {
	$r = $GLOBALS['ttlb_results'];
	echo 'RESULT ' . $suite . ' pass=' . $r['pass'] . ' fail=' . $r['fail'] . ( array() === $r['failed'] ? '' : ' failed=' . implode( ' | ', $r['failed'] ) ) . "\n";
	exit( 0 === $r['fail'] ? 0 : 1 );
}

/**
 * Runs $fn and returns the TTLB_Api_Error it throws, or null.
 *
 * @param callable $fn Work.
 * @return TTLB_Api_Error|null
 */
function ttlb_expect_error( callable $fn ): ?TTLB_Api_Error {
	try {
		$fn();
	} catch ( TTLB_Api_Error $e ) {
		return $e;
	}
	return null;
}

/**
 * Serialised fingerprint of an option, or 'UNSET'.
 *
 * @param string $name Option name.
 * @return string
 */
function ttlb_opt_fp( string $name ): string {
	$v = get_option( $name, '__unset__' );
	return '__unset__' === $v ? 'UNSET' : md5( serialize( $v ) );
}

/**
 * Starts a test: settings seam, fixed clock, mail capture on, Slack capture on. Returns the state for ttlb_harness_stop.
 *
 * @param int $now_ms Fixed "now" in epoch milliseconds.
 * @return array<string,mixed>
 */
function ttlb_harness_start( int $now_ms ): array {
	// Test runs are local: they may use the reminder candidates seam (TTLB_Reminders::test_seams_allowed()).
	if ( ! defined( 'TTLB_ALLOW_TEST_SEAMS' ) ) {
		define( 'TTLB_ALLOW_TEST_SEAMS', true );
	}
	$state = array(
		'now'     => $now_ms,
		'filter'  => static function () {
			return 'ttlb_settings_booking_test';
		},
		'saved'   => array(),
		'fp'      => array(),
	);
	$keys = array( 'ttlb_mail_capture', 'ttlb_mail_outbox', 'ttlb_cap_tripped', 'ttlb_feed_key', 'ttlb_settings', 'ttlb_settings_booking_test', 'home', 'siteurl', 'admin_email' );
	foreach ( $keys as $k ) {
		$state['saved'][ $k ] = get_option( $k, '__unset__' );
		$state['fp'][ $k ]    = ttlb_opt_fp( $k );
	}
	add_filter( 'ttlb_settings_option_name', $state['filter'] );
	TTLB_Settings::flush_cache();
	TTLB_Settings::set( 'owner_email', 'owner-test@example.invalid' );
	TTLB_Settings::set( 'owner_name', 'Test Owner' );
	TTLB_Settings::set( 'owner_timezone', 'America/New_York' );
	TTLB_Settings::set( 'public_site_url', 'https://site.example.invalid' );
	TTLB_Settings::flush_cache();
	update_option( 'ttlb_mail_capture', 1 );
	$now = &$GLOBALS['ttlb_harness_now'];
	$now = $now_ms;
	TTLB_Booking_Service::set_clock(
		static function () {
			return $GLOBALS['ttlb_harness_now'];
		}
	);
	if ( ! defined( 'TTLB_SLACK_WEBHOOK_URL' ) ) {
		define( 'TTLB_SLACK_WEBHOOK_URL', 'https://hooks.example.invalid/services/TEST/TEST/TEST' );
	}
	$GLOBALS['ttlb_slack_posts'] = array();
	add_filter( 'pre_http_request', 'ttlb_capture_slack', 10, 3 );
	return $state;
}

/**
 * Sets the fixed clock for the running test.
 *
 * @param int $now_ms Epoch milliseconds.
 * @return void
 */
function ttlb_set_now( int $now_ms ): void {
	$GLOBALS['ttlb_harness_now'] = $now_ms;
}

/**
 * pre_http_request callback: records Slack posts and answers 200 without a network call.
 *
 * @param mixed  $pre  Current value.
 * @param array  $args Request args.
 * @param string $url  URL.
 * @return mixed
 */
function ttlb_capture_slack( $pre, $args, $url ) {
	if ( 0 === strpos( (string) $url, 'https://hooks.example.invalid/' ) ) {
		$GLOBALS['ttlb_slack_posts'][] = json_decode( (string) ( $args['body'] ?? '' ), true );
		return array(
			'headers'  => array(),
			'body'     => 'ok',
			'response' => array( 'code' => 200, 'message' => 'OK' ),
			'cookies'  => array(),
			'filename' => null,
		);
	}
	return $pre;
}

/**
 * Stops a test: removes rows it created, restores every saved option, clears the clock and filters.
 *
 * @param array<string,mixed> $state From ttlb_harness_start.
 * @return void
 */
function ttlb_harness_stop( array $state ): void {
	global $wpdb;
	$wpdb->query( "DELETE FROM " . TTLB_Booking_Store::table() . " WHERE email_lower LIKE '%@example.invalid'" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	$wpdb->query( "DELETE FROM " . TTLB_Calendar::table() . " WHERE reason LIKE 'TEST%'" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	TTLB_Booking_Service::set_clock( null );
	remove_filter( 'pre_http_request', 'ttlb_capture_slack', 10 );
	remove_filter( 'ttlb_settings_option_name', $state['filter'] );
	// The outbox is shared: remove only the messages this test addressed to example.invalid, and keep everything else.
	$box = get_option( 'ttlb_mail_outbox', array() );
	if ( is_array( $box ) ) {
		$kept = array_values( array_filter( $box, static function ( $entry ): bool {
			foreach ( (array) ( $entry['to'] ?? array() ) as $addr ) {
				if ( is_string( $addr ) && str_ends_with( strtolower( $addr ), '@example.invalid' ) ) {
					return false;
				}
			}
			return true;
		} ) );
		if ( count( $kept ) !== count( $box ) ) {
			update_option( 'ttlb_mail_outbox', $kept, false );
		}
	}
	foreach ( $state['saved'] as $k => $v ) {
		if ( 'ttlb_settings' === $k || 'ttlb_settings_booking_test' === $k || 'home' === $k || 'siteurl' === $k || 'admin_email' === $k || 'ttlb_mail_outbox' === $k ) {
			continue; // Never written by the tests as a whole; verified below or cleaned above.
		}
		if ( '__unset__' === $v ) {
			delete_option( $k );
		} else {
			update_option( $k, $v, false );
		}
	}
	delete_option( 'ttlb_settings_booking_test' );
	TTLB_Settings::flush_cache();
	foreach ( array( 'ttlb_settings', 'ttlb_settings_booking_test', 'home', 'siteurl', 'admin_email' ) as $k ) {
		ttlb_t( 'shared state unchanged: ' . $k, ttlb_opt_fp( $k ) === $state['fp'][ $k ] );
	}
}

/**
 * Inserts a booking row directly (for cap, reminder and time-travel setups). Bypasses slot rules on purpose.
 *
 * @param array<string,mixed> $o Overrides: created_ms, start_ms, email, status, sequence.
 * @return string Booking id.
 */
function ttlb_insert_booking( array $o ): string {
	$id = TTLB_Util::id();
	$start = (int) ( $o['start_ms'] ?? $GLOBALS['ttlb_harness_now'] + 10 * 86400000 );
	$created = (int) ( $o['created_ms'] ?? $GLOBALS['ttlb_harness_now'] );
	$email = (string) ( $o['email'] ?? 'row-' . substr( $id, 0, 8 ) . '@example.invalid' );
	$ok = TTLB_Booking_Store::insert(
		array(
			'id'            => $id,
			'token_hash'    => TTLB_Util::hash_token( TTLB_Util::token() ),
			'start_ms'      => $start,
			'end_ms'        => $start + 1200000,
			'status'        => (string) ( $o['status'] ?? 'confirmed' ),
			'name'          => 'Test Row',
			'email'         => $email,
			'email_lower'   => strtolower( $email ),
			'company'       => 'Example Co',
			'website'       => '',
			'need'          => 'Synthetic.',
			'timezone'      => 'America/New_York',
			'meet_link'     => null,
			'sequence'      => (int) ( $o['sequence'] ?? 0 ),
			'cancel_reason' => '',
			'source'        => null,
			'flags'         => TTLB_Booking_Service::initial_flags( $start, $GLOBALS['ttlb_harness_now'] ),
			'created_at'    => TTLB_Booking_Store::ms_to_sql( $created ),
		)
	);
	if ( ! $ok ) {
		throw new RuntimeException( 'test insert failed' );
	}
	return $id;
}

/**
 * Builds a valid book() input.
 *
 * @param string $iso   Start (ISO with Z).
 * @param string $email Visitor email.
 * @param array  $extra Overrides (timezone, source ...).
 * @return array<string,mixed>
 */
function ttlb_book_input( string $iso, string $email, array $extra = array() ): array {
	return array_merge(
		array(
			'startMs'  => (int) ( new DateTimeImmutable( $iso ) )->getTimestamp() * 1000,
			'name'     => 'Test Visitor',
			'email'    => $email,
			'company'  => 'Example Co',
			'website'  => '',
			'need'     => 'Synthetic need.',
			'timezone' => 'America/New_York',
			'source'   => null,
		),
		$extra
	);
}
