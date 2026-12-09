<?php
/**
 * Owner timezone (item 5) and booking lead reporting (item 4). Shared state goes through the harness (settings seam, mail
 * capture, restore on exit). Run:
 *   wp eval-file wp-content/plugins/ttl-booking/tests/booking-owner-tz-lead.test.php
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
$GLOBALS['ttlb_otl_state'] = $state;
register_shutdown_function( static function () {
	if ( ! empty( $GLOBALS['ttlb_otl_state'] ) ) {
		ttlb_harness_stop( $GLOBALS['ttlb_otl_state'] );
		$GLOBALS['ttlb_otl_state'] = null;
	}
} );

// --- item 5: owner timezone -------------------------------------------------------------------------------------------
// Raw values as they might be stored (TTLB_Settings::set does not validate non-secret values). The getter must return the
// canonical zone the visitor path uses, and an unusable value must fall back.
$from_ms = (int) ( new DateTimeImmutable( '2026-12-15T00:00:00Z' ) )->getTimestamp() * 1000;
$to_ms   = $from_ms + 3 * 86400000;

$cases = array(
	'America/New_York' => 'America/New_York',
	'+05:00'           => '+05:00',
	'PST'              => 'America/Los_Angeles',
	'asia/karachi'     => 'Asia/Karachi',
	'GMT+5'            => 'America/New_York', // unusable: falls back
);
foreach ( $cases as $raw => $expected ) {
	TTLB_Settings::set( 'owner_timezone', $raw );
	TTLB_Settings::flush_cache();
	$got = TTLB_Booking_Service::owner_timezone();
	ttlb_t( 'owner timezone: stored "' . $raw . '" reads as ' . $expected, $got === $expected, 'got ' . $got );
}

// The same slots come out for the raw abbreviation as for the canonical IANA zone (the engine gets the canonical name).
TTLB_Settings::set( 'owner_timezone', 'PST' );
TTLB_Settings::flush_cache();
$slots_pst = TTLB_Booking_Service::free_slots( $from_ms, $to_ms );
TTLB_Settings::set( 'owner_timezone', 'America/Los_Angeles' );
TTLB_Settings::flush_cache();
$slots_la = TTLB_Booking_Service::free_slots( $from_ms, $to_ms );
ttlb_t( 'owner timezone PST generates the same slots as America/Los_Angeles', $slots_pst === $slots_la && count( $slots_la ) > 0, 'counts ' . count( $slots_pst ) . ' / ' . count( $slots_la ) );

// An offset owner zone generates slots too (no exception, non-empty).
TTLB_Settings::set( 'owner_timezone', '+05:00' );
TTLB_Settings::flush_cache();
$slots_off = TTLB_Booking_Service::free_slots( $from_ms, $to_ms );
ttlb_t( 'owner timezone +05:00 generates slots', is_array( $slots_off ) && count( $slots_off ) > 0, 'count ' . count( $slots_off ) );

// New York generates slots, and the offset and New York differ (the zone changes the working hours).
TTLB_Settings::set( 'owner_timezone', 'America/New_York' );
TTLB_Settings::flush_cache();
$slots_ny = TTLB_Booking_Service::free_slots( $from_ms, $to_ms );
ttlb_t( 'owner timezone America/New_York generates slots', count( $slots_ny ) > 0, 'count ' . count( $slots_ny ) );
ttlb_t( 'owner timezone: offset and New York give different slot lists', $slots_off !== $slots_ny );

// --- item 4: a booking lead event reports through the result slot -----------------------------------------------------
// The live CRM listener is detached for this part (it would write leads for example.invalid addresses).
$crm_cb  = array( 'TTLB_Lead_Events', 'on_lead_event' );
$had_crm = false !== has_action( 'ttlb_lead_event', $crm_cb );
if ( $had_crm ) {
	remove_action( 'ttlb_lead_event', $crm_cb, 10 );
}
$seen  = array();
$error = static function ( string $type, array $event ) use ( &$seen ): void {
	$seen[] = array( 'type' => $type, 'has_result' => isset( $event['result'] ) && $event['result'] instanceof stdClass );
	$event['result']->error = true;
};
$log_path = sys_get_temp_dir() . '/ttlb-lead-test-' . getmypid() . '.log';
$old_log  = (string) ini_get( 'error_log' );
ini_set( 'error_log', $log_path ); // phpcs:ignore WordPress.PHP.IniSet.Risky -- test-only, restored below.

add_action( 'ttlb_lead_event', $error, 10, 2 );
$row_ok = TTLB_Booking_Service::book( ttlb_book_input( '2026-12-15T15:00:00Z', 'lead-error-test@example.invalid' ) );
remove_action( 'ttlb_lead_event', $error, 10 );
$log_error = is_file( $log_path ) ? (string) file_get_contents( $log_path ) : ''; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents

ttlb_t( 'lead: the booking lead event receives a result slot', 1 === count( $seen ) && true === $seen[0]['has_result'], json_encode( $seen ) );
ttlb_t( 'lead: a CRM error does not undo the booking', is_array( $row_ok ) && isset( $row_ok['booking'] ) );
ttlb_t( 'lead: a CRM error is logged distinctly and not retried', false !== strpos( $log_error, 'CRM reported an error for booked' ) && false !== strpos( $log_error, 'not retried' ), 'log=' . substr( $log_error, 0, 160 ) );

// A listener that stores the lead (sets the id) produces no error line.
if ( is_file( $log_path ) ) {
	unlink( $log_path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.unlink_unlink
}
$stored = static function ( string $type, array $event ): void {
	$event['result']->id = 'crm-lead-ok';
};
add_action( 'ttlb_lead_event', $stored, 10, 2 );
TTLB_Booking_Service::book( ttlb_book_input( '2026-12-16T15:00:00Z', 'lead-ok-test@example.invalid' ) );
remove_action( 'ttlb_lead_event', $stored, 10 );
$log_ok = is_file( $log_path ) ? (string) file_get_contents( $log_path ) : ''; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
ttlb_t( 'lead: a stored lead (id reported) logs no lead error', false === strpos( $log_ok, 'TTLB lead event' ), 'log=' . substr( $log_ok, 0, 160 ) );

ini_set( 'error_log', $old_log ); // phpcs:ignore WordPress.PHP.IniSet.Risky -- restore.
if ( is_file( $log_path ) ) {
	unlink( $log_path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.unlink_unlink
}
if ( $had_crm ) {
	add_action( 'ttlb_lead_event', $crm_cb, 10, 2 );
}

ttlb_harness_stop( $state );
$GLOBALS['ttlb_otl_state'] = null;
ttlb_finish( 'booking-owner-tz-lead' );
