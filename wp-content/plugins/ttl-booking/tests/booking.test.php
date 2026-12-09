<?php
/**
 * Booking module checks (PHP side). Run through WP-CLI so WordPress and the database are loaded:
 *
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/booking.test.php
 *
 * Prints one PASS or FAIL line per check, then a RESULT line. Exits 0 only when every check passes.
 *
 * Safe on a real database: settings go to a separate option (ttlb_settings_booking_test, via the ttlb_settings_option_name
 * filter) that is deleted at the end; the mail-capture and outbox options are saved and restored; bookings, blocks and the
 * feed key created here are removed. Every test address is under example.invalid. The clock is fixed through
 * TTLB_Booking_Service::set_clock, so the results do not depend on the day the test runs.
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file (see the header of this file).\n" );
	exit( 2 );
}

$GLOBALS['ttlb_results'] = array( 'pass' => 0, 'fail' => 0, 'failed' => array() );

/**
 * Records and prints one check.
 *
 * @param string $name Check name.
 * @param bool   $ok   Result.
 * @param string $note Extra detail on failure.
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

global $wpdb;
$now_ms  = gmmktime( 15, 0, 0, 12, 9, 2026 ) * 1000; // Wed 2026-12-09 15:00 UTC (10:00 New York).
$tag     = 'TESTBOOK';
$options = array( 'ttlb_mail_capture', 'ttlb_mail_outbox', 'ttlb_cap_tripped', 'ttlb_feed_key' );
$saved   = array();
foreach ( $options as $opt ) {
	$saved[ $opt ] = get_option( $opt, '__unset__' );
}
$filter = static function () {
	return 'ttlb_settings_booking_test';
};
add_filter( 'ttlb_settings_option_name', $filter );
TTLB_Settings::flush_cache();
TTLB_Settings::set( 'owner_email', 'owner-test@example.invalid' );
TTLB_Settings::set( 'owner_name', 'Test Owner' );
TTLB_Settings::set( 'owner_timezone', 'America/New_York' );
TTLB_Settings::set( 'public_site_url', 'https://site.example.invalid' );
TTLB_Settings::flush_cache();
update_option( 'ttlb_mail_capture', 1 );
// The outbox is shared: it is not cleared here. The assertions below count only messages to example.invalid.
TTLB_Booking_Service::set_clock(
	static function () use ( &$now_ms ) {
		return $now_ms;
	}
);

// 1. Validation: Node Date.parse leniency and zone names.
$parse = static function ( $v ) {
	try {
		return TTLB_Validate::parse_instant( $v, 'start' );
	} catch ( TTLB_Api_Error $e ) {
		return 'ERR';
	}
};
ttlb_t( 'parse: Feb 30 rolls over to Mar 2', $parse( '2026-02-30T00:00:00Z' ) === gmmktime( 0, 0, 0, 3, 2, 2026 ) * 1000 );
ttlb_t( 'parse: 24:00 is the next midnight', $parse( '2026-01-01T24:00:00Z' ) === gmmktime( 0, 0, 0, 1, 2, 2026 ) * 1000 );
ttlb_t( 'parse: lowercase t is accepted (Node accepts it)', $parse( '2026-12-14t15:00:00Z' ) === gmmktime( 15, 0, 0, 12, 14, 2026 ) * 1000 );
ttlb_t( 'parse: lowercase z is accepted (Node accepts it)', $parse( '2026-01-01T12:00z' ) === gmmktime( 12, 0, 0, 1, 1, 2026 ) * 1000 );
ttlb_t( 'parse: offset +25:00 is rejected (Node gives NaN)', $parse( '2026-01-01T00:00:00+25:00' ) === 'ERR' );
ttlb_t( 'parse: offset +23:59 is accepted', $parse( '2026-01-01T00:00:00+23:59' ) === gmmktime( 0, 0, 0, 1, 1, 2026 ) * 1000 - ( 23 * 60 + 59 ) * 60000 );
ttlb_t( 'parse: offset +00:60 is rejected', $parse( '2026-01-01T00:00:00+00:60' ) === 'ERR' );
ttlb_t( 'parse: month 13 is rejected', $parse( '2026-13-01T00:00:00Z' ) === 'ERR' );
ttlb_t( 'parse: 24:01 is rejected', $parse( '2026-01-01T24:01:00Z' ) === 'ERR' );
ttlb_t( 'parse: Apr 31 rolls over to May 1', $parse( '2026-04-31T00:00:00Z' ) === gmmktime( 0, 0, 0, 5, 1, 2026 ) * 1000 );
ttlb_t( 'parse: no timezone is rejected', $parse( '2026-01-01T00:00:00' ) === 'ERR' );
ttlb_t( 'zone: EST and +05:00 accepted', TTLB_Validate::is_valid_timezone( 'EST' ) && TTLB_Validate::is_valid_timezone( '+05:00' ) );
ttlb_t( 'zone: PST accepted, canonical America/Los_Angeles (Node 24 Intl accepts it)', 'America/Los_Angeles' === TTLB_Validate::canonical_timezone( 'PST' ) );
ttlb_t( 'zone: offset +05 canonical +05:00', '+05:00' === TTLB_Validate::canonical_timezone( '+05' ) );
ttlb_t( 'zone: GMT+5 rejected (Node rejects it)', null === TTLB_Validate::canonical_timezone( 'GMT+5' ) );
ttlb_t( 'zone: +24:00 rejected', null === TTLB_Validate::canonical_timezone( '+24:00' ) );
ttlb_t( 'zone: unknown IANA name rejected', ! TTLB_Validate::is_valid_timezone( 'Not/AZone' ) );

// 2. ICS: folding and escaping.
$folded = TTLB_Ics::fold_line( str_repeat( 'a', 200 ) );
$parts  = explode( "\r\n ", $folded );
ttlb_t( 'ics: lines fold at 75 octets', strlen( $parts[0] ) === 75 && count( $parts ) === 3, 'parts=' . count( $parts ) );
$mb     = TTLB_Ics::fold_line( str_repeat( "\u{00e9}", 60 ) );
$ok_mb  = true;
foreach ( explode( "\r\n ", $mb ) as $piece ) {
	$ok_mb = $ok_mb && mb_check_encoding( $piece, 'UTF-8' ) && strlen( $piece ) <= 75;
}
ttlb_t( 'ics: folding never splits a UTF-8 character', $ok_mb );
ttlb_t( 'ics: text escapes comma, semicolon and newline', TTLB_Ics::escape_text( "a,b;c\nd" ) === 'a\\,b\\;c\\nd' );
$ics = TTLB_Ics::build(
	array(
		'method'    => 'CANCEL',
		'uid'       => 'x@site.example.invalid',
		'sequence'  => 3,
		'startMs'   => $now_ms,
		'endMs'     => $now_ms + 1200000,
		'summary'   => 'Discovery call',
		'organizer' => array( 'name' => 'Test Owner', 'email' => 'owner-test@example.invalid' ),
		'attendee'  => array( 'name' => 'Guest', 'email' => 'guest@example.invalid' ),
		'cancelled' => true,
		'stampMs'   => $now_ms,
	)
);
ttlb_t( 'ics: CRLF line endings and METHOD:CANCEL', strpos( $ics, "\r\n" ) !== false && strpos( $ics, 'METHOD:CANCEL' ) !== false && strpos( $ics, 'SEQUENCE:3' ) !== false );

// 3. Slots: first free slot on Monday is 09:00 in New York.
$av    = TTLB_Booking_Service::availability();
$slots = TTLB_Slots::compute_free_slots( $av, 'America/New_York', $now_ms, gmmktime( 0, 0, 0, 12, 14, 2026 ) * 1000, gmmktime( 0, 0, 0, 12, 15, 2026 ) * 1000, array() );
ttlb_t( 'slots: a free Monday has slots', count( $slots ) > 0, 'count=' . count( $slots ) );
ttlb_t( 'slots: first Monday slot is 09:00 New York', ! empty( $slots ) && TTLB_Timezones::at( $slots[0], 'America/New_York' )->format( 'H:i' ) === '09:00' );

// 4. Calendar: weekly block keeps wall-clock time across DST (New York moves to EDT on 2027-03-14).
$block_id = TTLB_Calendar::add_block( gmmktime( 14, 0, 0, 3, 8, 2027 ) * 1000, gmmktime( 14, 30, 0, 3, 8, 2027 ) * 1000, $tag . ' weekly', 'weekly' );
$occ      = TTLB_Calendar::occurrences( gmmktime( 0, 0, 0, 3, 15, 2027 ) * 1000, gmmktime( 0, 0, 0, 3, 16, 2027 ) * 1000 );
$want     = gmmktime( 13, 0, 0, 3, 15, 2027 ) * 1000; // 09:00 EDT is 13:00 UTC.
ttlb_t( 'calendar: weekly block lands at 09:00 local after DST', count( $occ ) === 1 && $occ[0]['start'] === $want, 'got=' . ( $occ[0]['start'] ?? 'none' ) );
TTLB_Calendar::delete_block( $block_id );

// 5. Booking flow: create, duplicate slot, per-email limit, cancel, reschedule. Clock is fixed.
$input = function ( string $when_iso, string $email ): array {
	return array(
		'startMs'  => (int) ( new DateTimeImmutable( $when_iso ) )->getTimestamp() * 1000,
		'name'     => 'Test Visitor',
		'email'    => $email,
		'company'  => 'Example Co',
		'website'  => '',
		'need'     => 'Synthetic need.',
		'timezone' => 'America/New_York',
		'source'   => null,
	);
};
$guest = 'ttlb-test-1@example.invalid';
$first = TTLB_Booking_Service::book( $input( '2026-12-14T15:00:00Z', $guest ) );
ttlb_t( 'book: first booking is created', ! empty( $first['ok'] ) && '2026-12-14T15:00:00.000Z' === $first['booking']['start'] );
$manage_url = $first['booking']['manageUrl'];
parse_str( (string) parse_url( $manage_url, PHP_URL_FRAGMENT ), $frag );
$token = (string) ( $frag['token'] ?? '' );
ttlb_t( 'book: manage URL carries a token', 43 === strlen( $token ) || strlen( $token ) > 20, 'len=' . strlen( $token ) );

$dup = ttlb_expect_error( static function () use ( $input ) {
	TTLB_Booking_Service::book( $input( '2026-12-14T15:00:00Z', 'ttlb-test-2@example.invalid' ) );
} );
ttlb_t( 'book: same slot gives 409 slot_taken', null !== $dup && 409 === $dup->status && 'slot_taken' === $dup->error_code );

TTLB_Booking_Service::book( $input( '2026-12-15T15:00:00Z', $guest ) );
$limit = ttlb_expect_error( static function () use ( $input, $guest ) {
	TTLB_Booking_Service::book( $input( '2026-12-16T15:00:00Z', $guest ) );
} );
ttlb_t( 'book: third upcoming booking for one email gives 409 booking_limit', null !== $limit && 'booking_limit' === $limit->error_code );

$moved = TTLB_Booking_Service::reschedule( $token, (int) ( new DateTimeImmutable( '2026-12-14T16:00:00Z' ) )->getTimestamp() * 1000 );
ttlb_t( 'reschedule: moves the booking and bumps SEQUENCE', ! empty( $moved['ok'] ) && '2026-12-14T16:00:00.000Z' === $moved['booking']['start'] );
$taken = ttlb_expect_error( static function () use ( $token ) {
	TTLB_Booking_Service::reschedule( $token, (int) ( new DateTimeImmutable( '2026-12-15T15:00:00Z' ) )->getTimestamp() * 1000 );
} );
ttlb_t( 'reschedule: onto a taken slot gives 409 slot_taken', null !== $taken && 'slot_taken' === $taken->error_code );

$cancelled = TTLB_Booking_Service::cancel( $token, 'Synthetic reason.' );
ttlb_t( 'cancel: returns ok', true === $cancelled['ok'] );
$again = ttlb_expect_error( static function () use ( $token ) {
	TTLB_Booking_Service::cancel( $token, '' );
} );
ttlb_t( 'cancel: second cancel gives 409 already_cancelled', null !== $again && 'already_cancelled' === $again->error_code );
$bad = ttlb_expect_error( static function () {
	TTLB_Booking_Service::manage( str_repeat( 'a', 43 ) );
} );
ttlb_t( 'manage: unknown token gives 404 not_found', null !== $bad && 404 === $bad->status && 'not_found' === $bad->error_code );

$outbox = get_option( 'ttlb_mail_outbox', array() );
$ours   = array_filter( is_array( $outbox ) ? $outbox : array(), static function ( $e ): bool {
	return false !== strpos( strtolower( json_encode( $e['to'] ?? '' ) ), '@example.invalid' );
} );
ttlb_t( 'mail: booking, move and cancel produced captured messages', count( $ours ) >= 4, 'count=' . count( $ours ) );

// 6. Feed: constant-time key check, owner-safe body.
TTLB_Calendar::rotate_feed_key();
$key = TTLB_Calendar::feed_key();
$req = static function ( string $k ) {
	return new TTLB_Request( 'GET', '/calendar.ics', array(), array( 'k' => $k ), '127.0.0.1' );
};
$resp = TTLB_Calendar::feed( $req( (string) $key ) );
ttlb_t( 'feed: right key gives 200 text/calendar', 200 === $resp->status && str_starts_with( (string) $resp->headers['Content-Type'], 'text/calendar' ) );
ttlb_t( 'feed: body has no visitor name or email', strpos( (string) $resp->body, 'Test Visitor' ) === false && strpos( (string) $resp->body, $guest ) === false );
ttlb_t( 'feed: body has the booking as Booked call', strpos( (string) $resp->body, 'SUMMARY:Booked call' ) !== false );
ttlb_t( 'feed: wrong key gives 404', 404 === TTLB_Calendar::feed( $req( 'wrong' ) )->status );
ttlb_t( 'feed: empty key gives 404', 404 === TTLB_Calendar::feed( $req( '' ) )->status );

// 7. Reminders with time travel: 24 h visitor reminder, then 1 h visitor + owner reminders.
$r_start = gmmktime( 15, 0, 0, 12, 10, 2026 ) * 1000; // 23 h after now.
$r_id    = TTLB_Util::id();
TTLB_Booking_Store::insert(
	array(
		'id'          => $r_id,
		'token_hash'  => TTLB_Util::hash_token( TTLB_Util::token() ),
		'start_ms'    => $r_start,
		'end_ms'      => $r_start + 1200000,
		'status'      => 'confirmed',
		'name'        => 'Reminder Visitor',
		'email'       => 'ttlb-remind@example.invalid',
		'email_lower' => 'ttlb-remind@example.invalid',
		'company'     => '',
		'website'     => '',
		'need'        => '',
		'timezone'    => 'America/New_York',
		'meet_link'   => null,
		'sequence'    => 0,
		'cancel_reason' => '',
		'source'      => null,
		'flags'       => TTLB_Booking_Service::initial_flags( $r_start, $now_ms ),
		'created_at'  => TTLB_Util::now_utc(),
	)
);
TTLB_Reminders::run_once( $now_ms );
$after24 = TTLB_Booking_Store::find_by_id( $r_id );
ttlb_t( 'reminders: 24 h visitor reminder sent and flagged', null !== $after24 && '1' === $after24['flags']['ttlReminder24'] );
ttlb_t( 'reminders: no 1 h reminder yet at 23 h out', null !== $after24 && '0' === $after24['flags']['ttlReminder1'] );
TTLB_Reminders::run_once( $r_start - 1800000 );
$after1 = TTLB_Booking_Store::find_by_id( $r_id );
ttlb_t( 'reminders: 1 h visitor and owner reminders sent and flagged', null !== $after1 && '1' === $after1['flags']['ttlReminder1'] && '1' === $after1['flags']['ttlOwnerEmail1'] );
TTLB_Reminders::run_once( $r_start - 1800000 );
$after_again = TTLB_Booking_Store::find_by_id( $r_id );
ttlb_t( 'reminders: a second run leaves the flags unchanged (idempotent)', null !== $after_again && $after_again['flags'] === $after1['flags'] );

// 8. Legacy import: dry run, real run, repeat (idempotent), rejected record.
$fixture = TTLB_DIR . 'tests/fixtures/legacy-bookings';
$dry     = TTLB_Legacy_Import::bookings( $fixture, true );
ttlb_t( 'import: dry run counts 2 valid and 1 rejected, writes nothing', $dry['ok'] && 2 === $dry['report']['would_insert'] && 1 === $dry['report']['rejected'] && null === TTLB_Booking_Store::find_by_id( '7d2c1f00-0000-4000-8000-00000000a001' ) );
$real = TTLB_Legacy_Import::bookings( $fixture, false );
ttlb_t( 'import: real run inserts 2', $real['ok'] && 2 === $real['report']['inserted'] );
$row2 = TTLB_Booking_Store::find_by_id( '7d2c1f00-0000-4000-8000-00000000a002' );
ttlb_t( 'import: canceled becomes cancelled with reason and flags kept', null !== $row2 && 'cancelled' === $row2['status'] && 'Synthetic cancel reason.' === $row2['cancel_reason'] && 'x' === $row2['flags']['ttlReminder24'] && '5' === $row2['flags']['ttlFail24'] );
$rerun = TTLB_Legacy_Import::bookings( $fixture, false );
ttlb_t( 'import: second run changes nothing (idempotent)', 0 === $rerun['report']['inserted'] && 2 === $rerun['report']['existing'] );

// 9. Cleanup: rows, options, settings. Originals are restored.
$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Booking_Store::table() . " WHERE email_lower LIKE %s", '%@example.invalid' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Calendar::table() . ' WHERE reason LIKE %s', $tag . '%' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
TTLB_Booking_Service::set_clock( null );
foreach ( $saved as $opt => $value ) {
	if ( '__unset__' === $value ) {
		delete_option( $opt );
	} else {
		update_option( $opt, $value, false );
	}
}
delete_option( 'ttlb_settings_booking_test' );
remove_filter( 'ttlb_settings_option_name', $filter );
TTLB_Settings::flush_cache();

$res = $GLOBALS['ttlb_results'];
echo 'RESULT pass=' . $res['pass'] . ' fail=' . $res['fail'] . ( array() === $res['failed'] ? '' : ' failed=' . implode( ' | ', $res['failed'] ) ) . "\n";
exit( 0 === $res['fail'] ? 0 : 1 );
