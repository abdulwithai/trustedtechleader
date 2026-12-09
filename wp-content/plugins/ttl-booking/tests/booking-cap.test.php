<?php
/**
 * Booking cap checks (C1). Run through WP-CLI:
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/booking-cap.test.php
 * Exits 0 only when every check passes. Shared state rules: see tests/support/harness.php.
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file.\n" );
	exit( 2 );
}
require_once TTLB_DIR . 'tests/support/harness.php';

$now_ms = gmmktime( 15, 0, 0, 12, 9, 2026 ) * 1000;
$state  = ttlb_harness_start( $now_ms );
$now_s  = intdiv( $now_ms, 1000 );

// Parsing: the value read back from DATETIME(3) must give the instant, with or without a fraction.
ttlb_t( 'store: DATETIME(3) read back parses to the instant', TTLB_Booking_Store::sql_to_ms( '2026-12-09 15:00:00.000' ) === $now_ms );
$probe_id = ttlb_insert_booking( array( 'created_ms' => $now_ms - 600000 ) );
ttlb_t( 'store: created_since returns the exact seconds of a DATETIME(3) row', in_array( $now_s - 600, TTLB_Booking_Store::created_since( $now_s - 3600 ), true ) );
$GLOBALS['wpdb']->query( 'DELETE FROM ' . TTLB_Booking_Store::table() . " WHERE id = '" . $probe_id . "'" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared

// 1. Hourly limit: 10 bookings in the last hour -> the 11th is 429 with Retry-After equal to the oldest row's expiry.
$hour_ids = array();
for ( $i = 0; $i < 10; $i++ ) {
	$hour_ids[] = ttlb_insert_booking( array( 'created_ms' => $now_ms - ( $i + 1 ) * 5 * 60000 ) );
}
$oldest_s = $now_s - 50 * 60; // created 50 minutes ago
$refused  = ttlb_expect_error( static function () {
	TTLB_Booking_Service::book( ttlb_book_input( '2026-12-14T15:00:00Z', 'ttlb-cap-a@example.invalid' ) );
} );
ttlb_t( 'cap: 11th booking in the hour is 429 booking_capacity', null !== $refused && 429 === $refused->status && 'booking_capacity' === $refused->error_code, null === $refused ? 'no error thrown' : $refused->status . ' ' . $refused->error_code );
$retry = null !== $refused ? (int) ( $refused->headers['Retry-After'] ?? 0 ) : 0;
ttlb_t( 'cap: Retry-After is at least 1', $retry >= 1, 'got ' . $retry );
ttlb_t( 'cap: Retry-After equals the oldest row expiry (created + 3600 - now)', $retry === $oldest_s + 3600 - $now_s, 'got ' . $retry . ' expected ' . ( $oldest_s + 3600 - $now_s ) );
$rows_before_refusal = (int) $GLOBALS['wpdb']->get_var( 'SELECT COUNT(*) FROM ' . TTLB_Booking_Store::table() );
ttlb_expect_error( static function () {
	TTLB_Booking_Service::book( ttlb_book_input( '2026-12-14T15:00:00Z', 'ttlb-cap-z@example.invalid' ) );
} );
ttlb_t( 'cap: a refused request creates no row', $rows_before_refusal === (int) $GLOBALS['wpdb']->get_var( 'SELECT COUNT(*) FROM ' . TTLB_Booking_Store::table() ) );

// One Slack alert per trip. The bookings above were not allowed, so the first refusal opened the trip.
$cap_posts = static function (): int {
	$n = 0;
	foreach ( $GLOBALS['ttlb_slack_posts'] as $p ) {
		if ( is_array( $p ) && false !== strpos( (string) ( $p['text'] ?? '' ), 'Booking cap reached' ) ) {
			++$n;
		}
	}
	return $n;
};
ttlb_t( 'cap: first refusal of a trip posts one Slack alert', 1 === $cap_posts(), 'alerts=' . $cap_posts() );
ttlb_expect_error( static function () {
	TTLB_Booking_Service::book( ttlb_book_input( '2026-12-14T16:00:00Z', 'ttlb-cap-b@example.invalid' ) );
} );
ttlb_t( 'cap: a second refusal in the same trip posts no new alert', 1 === $cap_posts(), 'alerts=' . $cap_posts() );

// Time travel: 51 minutes later the oldest row has left the hour. The next booking is allowed and closes the trip.
ttlb_set_now( $now_ms + 51 * 60000 );
$ok = null;
try {
	$ok = TTLB_Booking_Service::book( ttlb_book_input( '2026-12-14T15:00:00Z', 'ttlb-cap-c@example.invalid' ) );
} catch ( TTLB_Api_Error $e ) {
	$ok = $e;
}
ttlb_t( 'cap: after the window passes, a booking is allowed', is_array( $ok ) && ! empty( $ok['ok'] ), $ok instanceof TTLB_Api_Error ? $ok->error_code : '' );
ttlb_t( 'cap: an allowed request clears the trip', '0' === (string) get_option( TTLB_Booking_Cap::TRIP_OPTION, '0' ) );

// A new trip posts exactly one more alert.
ttlb_set_now( $now_ms + 51 * 60000 );
for ( $i = 0; $i < 9; $i++ ) {
	ttlb_insert_booking( array( 'created_ms' => $now_ms + 51 * 60000 - ( $i + 1 ) * 60000 ) );
}
ttlb_expect_error( static function () {
	TTLB_Booking_Service::book( ttlb_book_input( '2026-12-15T15:00:00Z', 'ttlb-cap-d@example.invalid' ) );
} );
ttlb_t( 'cap: a new trip posts one more alert (two in total)', 2 === $cap_posts(), 'alerts=' . $cap_posts() );

// Failure does not consume the cap: a slot conflict (409) creates no row.
ttlb_set_now( $now_ms + 5 * 3600000 );
$taken_start = '2026-12-16T15:00:00Z';
TTLB_Booking_Service::book( ttlb_book_input( $taken_start, 'ttlb-cap-e@example.invalid' ) );
$before_rows = (int) $GLOBALS['wpdb']->get_var( 'SELECT COUNT(*) FROM ' . TTLB_Booking_Store::table() );
$conflict    = ttlb_expect_error( static function () use ( $taken_start ) {
	TTLB_Booking_Service::book( ttlb_book_input( $taken_start, 'ttlb-cap-f@example.invalid' ) );
} );
$after_rows = (int) $GLOBALS['wpdb']->get_var( 'SELECT COUNT(*) FROM ' . TTLB_Booking_Store::table() );
ttlb_t( 'cap: a failed booking (409) releases nothing and creates no row', null !== $conflict && 'slot_taken' === $conflict->error_code && $before_rows === $after_rows );

// 2. Daily limit: 30 bookings in the last day, none in the last hour -> refused by the day window with a positive wait.
ttlb_set_now( $now_ms );
$wpdb = $GLOBALS['wpdb'];
$wpdb->query( 'DELETE FROM ' . TTLB_Booking_Store::table() . " WHERE email_lower LIKE '%@example.invalid'" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
$day_oldest = null;
for ( $i = 0; $i < 30; $i++ ) {
	$created = $now_ms - ( 2 * 3600000 + $i * 40 * 60000 );
	$day_oldest = null === $day_oldest ? $created : min( $day_oldest, $created );
	ttlb_insert_booking( array( 'created_ms' => $created ) );
}
$day_refused = ttlb_expect_error( static function () {
	TTLB_Booking_Service::book( ttlb_book_input( '2026-12-14T15:00:00Z', 'ttlb-cap-g@example.invalid' ) );
} );
$day_retry = null !== $day_refused ? (int) ( $day_refused->headers['Retry-After'] ?? 0 ) : 0;
ttlb_t( 'cap: daily limit 30 refuses with 429', null !== $day_refused && 429 === $day_refused->status );
ttlb_t( 'cap: daily Retry-After is positive and equals the oldest expiry', $day_retry >= 1 && $day_retry === intdiv( $day_oldest, 1000 ) + 86400 - $now_s, 'got ' . $day_retry );

ttlb_harness_stop( $state );
ttlb_finish( 'booking-cap' );
