<?php
/**
 * Visitor timezone checks (C2). Run through WP-CLI:
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/booking-timezones.test.php
 * Each accepted spelling (the set Node's Intl accepts) is booked, stored in canonical form, and rendered through every
 * template and the ICS. None may throw, and notify() must never throw.
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file.\n" );
	exit( 2 );
}
require_once TTLB_DIR . 'tests/support/harness.php';

$now_ms = gmmktime( 15, 0, 0, 12, 9, 2026 ) * 1000;
$state  = ttlb_harness_start( $now_ms );

// Accepted spellings and the canonical form that must be stored.
$cases = array(
	'america/new_york' => 'America/New_York',
	'+05:00'           => '+05:00',
	'UTC'              => 'UTC',
	'Asia/Karachi'     => 'Asia/Karachi',
	'-03:30'           => '-03:30',
);

$day = 14;
foreach ( $cases as $raw => $canonical ) {
	ttlb_t( 'validate accepts ' . $raw, TTLB_Validate::is_valid_timezone( $raw ) );
	$email = 'ttlb-tz-' . md5( $raw ) . '@example.invalid';
	$iso   = sprintf( '2026-12-%02dT15:00:00Z', $day++ );
	try {
		$booked = TTLB_Booking_Service::book( ttlb_book_input( $iso, $email, array( 'timezone' => $raw ) ) );
		ttlb_t( 'book with timezone ' . $raw . ' succeeds', ! empty( $booked['ok'] ) );
	} catch ( Throwable $e ) {
		ttlb_t( 'book with timezone ' . $raw . ' succeeds', false, get_class( $e ) . ': ' . $e->getMessage() );
		continue;
	}
	$row = $GLOBALS['wpdb']->get_row( $GLOBALS['wpdb']->prepare( 'SELECT id FROM ' . TTLB_Booking_Store::table() . ' WHERE email_lower = %s', $email ), ARRAY_A );
	$b   = is_array( $row ) ? TTLB_Booking_Store::find_by_id( (string) $row['id'] ) : null;
	ttlb_t( 'stored timezone for ' . $raw . ' is canonical ' . $canonical, null !== $b && $canonical === $b['timezone'], null === $b ? 'no row' : 'stored ' . $b['timezone'] );

	// Every template and the ICS must render for this booking, with no exception.
	try {
		$data = TTLB_Booking_Service::notification_data( $b );
		$v    = TTLB_Templates::visitor_email( 'confirmed', $data, 'https://site.example.invalid/book/manage/#token=x' );
		$o    = TTLB_Templates::owner_email( 'booked', $data );
		$s    = TTLB_Templates::slack( 'booked', $data );
		$c    = TTLB_Templates::contact_slack( array( 'name' => 'A', 'email' => $email, 'phone' => '', 'company' => '', 'message' => 'hi' ) );
		$i    = TTLB_Booking_Service::invite( 'booked', $data, true, 'https://site.example.invalid/book/manage/#token=x' );
		$ok   = '' !== $v['subject'] && '' !== $o['subject'] && '' !== $s['text'] && '' !== $c['text'] && null !== $i && str_contains( $i['content'], 'BEGIN:VCALENDAR' );
		ttlb_t( 'templates and ICS render for ' . $raw, $ok );
	} catch ( Throwable $e ) {
		ttlb_t( 'templates and ICS render for ' . $raw, false, get_class( $e ) . ': ' . $e->getMessage() );
	}
	ttlb_t( 'visitor timezone label for ' . $raw . ' is non-empty', '' !== TTLB_Timezones::short_name( $canonical, $now_ms ) );
}

// notify() must never throw, even when a template fails. Force a template failure with a bad booking array.
try {
	TTLB_Booking_Service::notify( 'booked', array( 'email' => 'x@example.invalid' ), null );
	ttlb_t( 'notify() does not throw on malformed data', true );
} catch ( Throwable $e ) {
	ttlb_t( 'notify() does not throw on malformed data', false, get_class( $e ) . ': ' . $e->getMessage() );
}

ttlb_harness_stop( $state );
ttlb_finish( 'booking-timezones' );
