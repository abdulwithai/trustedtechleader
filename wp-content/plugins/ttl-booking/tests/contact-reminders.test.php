<?php
/**
 * Contact delivery (M1), reminder give-up and skips, too_late. Shared state goes through the harness (settings seam,
 * outbox cleanup, restore on exit). Run: wp eval-file wp-content/plugins/ttl-booking/tests/contact-reminders.test.php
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
// If a case throws, still restore shared options (the harness state is otherwise left behind).
$crm_cb = array( 'TTLB_Lead_Events', 'on_lead_event' );
// The live CRM listener would write real leads for the example addresses, and reports ids when it does. Detach it for the
// run so each failure case controls the CRM channel itself. Reattached on exit (and on shutdown after a crash).
$had_crm = false !== has_action( 'ttlb_lead_event', $crm_cb );
if ( $had_crm ) {
	remove_action( 'ttlb_lead_event', $crm_cb, 10 );
}
$GLOBALS['ttlb_cr_crm'] = $had_crm;
$GLOBALS['ttlb_cr_state'] = $state;
register_shutdown_function( static function () {
	if ( ! empty( $GLOBALS['ttlb_cr_state'] ) ) {
		if ( ! empty( $GLOBALS['ttlb_cr_crm'] ) ) {
			add_action( 'ttlb_lead_event', array( 'TTLB_Lead_Events', 'on_lead_event' ), 10, 2 );
		}
		ttlb_harness_stop( $GLOBALS['ttlb_cr_state'] );
		$GLOBALS['ttlb_cr_state'] = null;
	}
} );

/** Contact request body that passes validation. */
$contact_body = static function (): array {
	return array(
		'name'    => 'Pat Tester',
		'email'   => 'pat-contact@example.invalid',
		'message' => 'Hello, I would like to ask about the booking module.',
		'consent' => true,
	);
};
$contact_req  = static function ( array $body ): TTLB_Request {
	return new TTLB_Request( 'POST', '/contact', array(), array(), '127.0.0.1', $body );
};

// --- M1: contact delivery ----------------------------------------------------------------------------------------------
// Every channel fails: Slack returns an error, mail fails (capture off, pre_wp_mail false), CRM listener throws.
// A 500 response from the webhook host: TTLB_Notify::slack() checks the status code and reports failure.
$slack_fail = static function ( $pre, $args, $url ) {
	if ( 0 === strpos( (string) $url, 'https://hooks.example.invalid/' ) ) {
		return array(
			'headers'  => array(),
			'body'     => 'simulated outage',
			'response' => array( 'code' => 500, 'message' => 'Internal Server Error' ),
			'cookies'  => array(),
			'filename' => null,
		);
	}
	return $pre;
};
$mail_fail = static function () {
	return false;
};
$throwing = static function ( string $type, array $event ): void {
	throw new RuntimeException( 'crm down' );
};
$reporting = static function ( string $type, array $event ): void {
	$event['result']->id = 'crm-test-lead-1';
};
$silent = static function ( string $type, array $event ): void {
	return;
};
$run_contact = static function () use ( $contact_req, $contact_body ) {
	try {
		return TTLB_Booking_Routes::contact( $contact_req( $contact_body() ) );
	} catch ( TTLB_Api_Error $e ) {
		return $e;
	}
};

update_option( 'ttlb_mail_capture', 0, false );
add_filter( 'pre_http_request', $slack_fail, 20, 3 ); // after the harness capture (priority 10), which otherwise overwrites it with 200
add_filter( 'pre_wp_mail', $mail_fail, 10, 2 );

add_action( 'ttlb_lead_event', $throwing, 10, 2 );
$res = $run_contact();
remove_action( 'ttlb_lead_event', $throwing, 10 );
ttlb_t( 'contact: all channels failing and CRM throws -> 502 contact_failed', $res instanceof TTLB_Api_Error && 502 === $res->status && 'contact_failed' === $res->error_code, $res instanceof TTLB_Api_Error ? $res->error_code : 'returned ok' );

add_action( 'ttlb_lead_event', $silent, 10, 2 );
$res = $run_contact();
remove_action( 'ttlb_lead_event', $silent, 10 );
ttlb_t( 'contact: all channels failing and CRM silent (no id) -> 502', $res instanceof TTLB_Api_Error && 502 === $res->status, $res instanceof TTLB_Api_Error ? $res->status . ' ' . $res->error_code : 'returned ' . json_encode( $res ) );

add_action( 'ttlb_lead_event', $reporting, 10, 2 );
$res = $run_contact();
remove_action( 'ttlb_lead_event', $reporting, 10 );
ttlb_t( 'contact: CRM reports the stored lead id -> ok', is_array( $res ) && true === ( $res['ok'] ?? false ) );

remove_filter( 'pre_wp_mail', $mail_fail, 10 );
update_option( 'ttlb_mail_capture', 1, false );

// One channel ok (Slack succeeds again, mail capture on), CRM throws: 200.
remove_filter( 'pre_http_request', $slack_fail, 20 );
add_action( 'ttlb_lead_event', $throwing, 10, 2 );
$res = $run_contact();
remove_action( 'ttlb_lead_event', $throwing, 10 );
ttlb_t( 'contact: one channel ok (Slack) and CRM throws -> ok', is_array( $res ) && true === ( $res['ok'] ?? false ), $res instanceof TTLB_Api_Error ? $res->error_code : '' );

// --- too_late: cancelling a booking that has started is refused with 410 ------------------------------------------
// fixture: the token hash is set directly (the store's update() does not change token hashes, by design).
global $wpdb;
$late_id  = ttlb_insert_booking( array( 'start_ms' => $now - 60000, 'email' => 'late-test@example.invalid' ) );
$late_tok = TTLB_Util::token();
$wpdb->update( $wpdb->prefix . 'ttlb_bookings', array( 'token_hash' => TTLB_Util::hash_token( $late_tok ) ), array( 'id' => $late_id ) );
$err3 = ttlb_expect_error( static function () use ( $late_tok ) {
	TTLB_Booking_Service::cancel( $late_tok );
} );
ttlb_t( 'too_late: cancelling a started call gives 410', null !== $err3 && 410 === $err3->status && 'too_late' === $err3->error_code );

// --- reminders ------------------------------------------------------------------------------------------------------
// Fixture: a booking made more than 24 h ahead has every reminder flag pending. initial_flags() would mark a booking inside the
// window as already reminded, so the flags are reset here to the state a 24 h-ahead booking would have.
$pending = static function ( string $id, int $start ): void {
	TTLB_Booking_Store::update_flags( $id, array( 'ttlReminder24' => '0', 'ttlReminder1' => '0', 'ttlSlack1' => '0', 'ttlOwnerEmail1' => '0' ), $start );
};
// Skip cancelled: a cancelled booking inside the 24 h window is never sent.
$cancelled_id = ttlb_insert_booking( array( 'start_ms' => $now + 20 * 3600000, 'created_ms' => $now - 10 * 3600000, 'email' => 'cancelled-test@example.invalid' ) );
$pending( $cancelled_id, $now + 20 * 3600000 );
TTLB_Booking_Store::update( $cancelled_id, array( 'status' => 'cancelled' ) ); // cancel after the flags are pending, as the real flow does
TTLB_Reminders::run_once( $now );
$c = TTLB_Booking_Store::find_by_id( $cancelled_id );
ttlb_t( 'reminders: cancelled booking is skipped (flag untouched)', '0' === (string) $c['flags']['ttlReminder24'], 'flag=' . (string) $c['flags']['ttlReminder24'] );

// Give up after five failures: wp_mail fails (capture off, pre_wp_mail returns false) on each run.
update_option( 'ttlb_mail_capture', 0, false );
$fail_mail = static function () {
	return false;
};
add_filter( 'pre_wp_mail', $fail_mail, 10, 2 );
$fail_id = ttlb_insert_booking( array( 'start_ms' => $now + 20 * 3600000, 'created_ms' => $now - 10 * 3600000, 'email' => 'giveup-test@example.invalid' ) );
$pending( $fail_id, $now + 20 * 3600000 );
for ( $i = 0; $i < 5; $i++ ) {
	TTLB_Reminders::run_once( $now + $i * 300000 );
}
remove_filter( 'pre_wp_mail', $fail_mail, 10 );
update_option( 'ttlb_mail_capture', 1, false );
$f = TTLB_Booking_Store::find_by_id( $fail_id );
ttlb_t( 'reminders: visitor 24h gives up after 5 failures (flag x)', 'x' === (string) $f['flags']['ttlReminder24'], 'flag=' . (string) $f['flags']['ttlReminder24'] );
ttlb_t( 'reminders: failure counter stops at 5', 5 === (int) $f['flags']['ttlFail24'], 'count=' . (int) $f['flags']['ttlFail24'] );

// Skip moved (real re-read path): the booking is inside the 25 h candidate window, then its start is moved AFTER the
// candidate query and BEFORE the per-booking re-read (ttlb_reminders_candidates seam). The reminder must not be sent.
$moved_id = ttlb_insert_booking( array( 'start_ms' => $now + 20 * 3600000, 'created_ms' => $now - 10 * 3600000, 'email' => 'moved-test@example.invalid' ) );
$pending( $moved_id, $now + 20 * 3600000 );
$moved_to = $now + 5 * 86400000;
$mover    = static function ( $list, $run_now ) use ( $moved_id, $moved_to, $wpdb ) {
	foreach ( (array) $list as $row ) {
		if ( (string) $row['id'] === $moved_id ) {
			$wpdb->update(
				$wpdb->prefix . 'ttlb_bookings',
				array(
					'start_at' => TTLB_Booking_Store::ms_to_sql( $moved_to ),
					'end_at'   => TTLB_Booking_Store::ms_to_sql( $moved_to + 1200000 ),
				),
				array( 'id' => $moved_id )
			);
		}
	}
	return $list;
};
add_filter( 'ttlb_reminders_candidates', $mover, 10, 2 );
$candidates_before = TTLB_Booking_Store::list_upcoming( $now, $now + 90000000 );
$was_candidate     = false;
foreach ( $candidates_before as $row ) {
	$was_candidate = $was_candidate || (string) $row['id'] === $moved_id;
}
TTLB_Reminders::run_once( $now );
remove_filter( 'ttlb_reminders_candidates', $mover, 10 );
$m = TTLB_Booking_Store::find_by_id( $moved_id );
ttlb_t( 'reminders: moved booking was a candidate before the move', $was_candidate );
ttlb_t( 'reminders: moved booking was re-read with the new start', (int) $m['start_ms'] === $moved_to );
ttlb_t( 'reminders: moved booking outside the 24 h window is not sent (flag untouched)', '0' === (string) $m['flags']['ttlReminder24'], 'flag=' . (string) $m['flags']['ttlReminder24'] );

ttlb_harness_stop( $state );
$GLOBALS['ttlb_cr_state'] = null;
if ( $had_crm ) {
	add_action( 'ttlb_lead_event', $crm_cb, 10, 2 );
}
ttlb_finish( 'contact-reminders' );
