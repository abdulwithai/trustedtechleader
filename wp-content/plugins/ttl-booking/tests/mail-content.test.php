<?php
/**
 * Mail and ICS content: exact subject lines (inventory 5e), the source field never reaching visitor mail or ICS, and the
 * manage-token format (m10). Shared state goes through the harness. Run:
 *   wp eval-file wp-content/plugins/ttl-booking/tests/mail-content.test.php
 *
 * @package TTLB
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file.\n" );
	exit( 2 );
}
require_once __DIR__ . '/support/harness.php';

$now   = (int) ( new DateTimeImmutable( '2026-12-14T12:00:00Z' ) )->getTimestamp() * 1000;
$state = ttlb_harness_start( $now );
$GLOBALS['ttlb_mc_state'] = $state;
register_shutdown_function( static function () {
	if ( ! empty( $GLOBALS['ttlb_mc_state'] ) ) {
		ttlb_harness_stop( $GLOBALS['ttlb_mc_state'] );
		$GLOBALS['ttlb_mc_state'] = null;
	}
} );

// m10: token is 32 random bytes, base64url without padding: exactly 43 characters from the URL-safe alphabet.
$tok_ok = true;
for ( $i = 0; $i < 50; $i++ ) {
	$t = TTLB_Util::token();
	if ( 1 !== preg_match( '/^[A-Za-z0-9_-]{43}$/', $t ) ) {
		$tok_ok = false;
	}
}
ttlb_t( 'token: 50 tokens are exactly 43 chars of base64url', $tok_ok );
ttlb_t( 'token: two tokens differ', TTLB_Util::token() !== TTLB_Util::token() );

// Subject lines (inventory 5e): visitor and owner, per kind.
$id   = ttlb_insert_booking( array( 'start_ms' => $now + 3 * 86400000, 'created_ms' => $now - 10 * 3600000, 'email' => 'subject-test@example.invalid' ) );
$row  = TTLB_Booking_Store::find_by_id( $id );
$data = TTLB_Booking_Service::notification_data( $row );
$owner = (string) $data['ownerName'];
$who   = 'Test Owner' === $owner ? $owner : $owner;

$expect_visitor = array(
	'confirmed'   => 'Your call with ' . $owner . ' is confirmed',
	'rescheduled' => 'Your call with ' . $owner . ' has been rescheduled',
	'cancelled'   => 'Your call with ' . $owner . ' has been cancelled',
	'reminder24'  => 'Reminder: your call with ' . $owner . ' is tomorrow',
	'reminder1'   => 'Reminder: your call with ' . $owner . ' starts in 1 hour',
);
foreach ( $expect_visitor as $kind => $subject ) {
	$m = TTLB_Templates::visitor_email( $kind, $data, 'https://site.example.invalid/manage/x' );
	ttlb_t( 'subject visitor ' . $kind . ' exact', $m['subject'] === $subject, 'got: ' . $m['subject'] );
}

$expect_owner = array(
	'booked'      => 'New discovery call booked: ',
	'rescheduled' => 'Discovery call rescheduled: ',
	'cancelled'   => 'Discovery call cancelled: ',
	'reminder1'   => 'Call in 1 hour: ',
);
foreach ( $expect_owner as $kind => $prefix ) {
	$m = TTLB_Templates::owner_email( $kind, $data );
	ttlb_t( 'subject owner ' . $kind . ' starts with inventory headline', 0 === strpos( $m['subject'], $prefix ), 'got: ' . $m['subject'] );
}

// source never in visitor mail or the visitor ICS. The harness stores source as null, so set a unique marker on the
// notification data (the field the templates would read) and check that it appears nowhere in the visitor output.
$marker             = 'zz-src-probe-7';
$with_source        = $data;
$with_source['source'] = $marker;
$leak = false;
foreach ( array( 'confirmed', 'rescheduled', 'cancelled', 'reminder24', 'reminder1' ) as $kind ) {
	$m = TTLB_Templates::visitor_email( $kind, $with_source, 'https://site.example.invalid/manage/x' );
	if ( false !== strpos( $m['html'] . $m['text'] . $m['subject'], $marker ) ) {
		$leak = true;
	}
}
$ics = TTLB_Booking_Service::invite( 'booked', $with_source, true, 'https://site.example.invalid/manage/x' );
ttlb_t( 'visitor ICS is built (so the source check covers it)', is_array( $ics ) && '' !== (string) $ics['content'] );
if ( is_array( $ics ) && false !== strpos( (string) $ics['content'], $marker ) ) {
	$leak = true;
}
ttlb_t( 'source never appears in visitor mail or visitor ICS', ! $leak );

ttlb_harness_stop( $state );
$GLOBALS['ttlb_mc_state'] = null;
ttlb_finish( 'mail-content' );
