<?php
/**
 * Forms store and flows: port of booking-server/test/forms-routes.test.mjs (the parts that do not need HTTP) to
 * WordPress. Calls TTLB_Forms directly, with mail captured in the outbox option and no network.
 * Run:  bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/forms-store.test.php
 *
 * Test rows use @example.invalid addresses and the slug prefix "tst-". They are removed before and after the run.
 * Exit code 0 when all pass.
 *
 * @package TTLB
 */

defined( 'ABSPATH' ) || exit;

/** Run token: this run's addresses and rows carry it (cleanup and mail reads touch only those). */
$tfs_run = 't' . bin2hex( random_bytes( 6 ) );
// Constant, not a global: wp eval-file runs this file in a function scope, so functions cannot see $tfs_run.
define( 'TTFS_RUN', $tfs_run );
// Settings go to a per-run throwaway option through the ttlb_settings_option_name seam. The live ttlb_settings option is never written.
define( 'TTFS_OPTION', 'ttlb_settings_forms_' . $tfs_run );
$tfs_seam = static fn() => TTFS_OPTION;
add_filter( 'ttlb_settings_option_name', $tfs_seam );

final class TTFS {
	public static int $pass = 0;
	public static int $fail = 0;
	/** @var mixed Mail capture option as this run found it (null when absent). */
	public static $prev_capture = null;
}

/**
 * @param bool   $ok    Result.
 * @param string $label What is checked.
 * @return void
 */
function tfs_check( bool $ok, string $label ): void {
	if ( $ok ) {
		++TTFS::$pass;
		echo 'PASS ' . $label . PHP_EOL;
	} else {
		++TTFS::$fail;
		echo 'FAIL ' . $label . PHP_EOL;
	}
}

/**
 * Message of the TTLB_Api_Error thrown by $fn, with its status and code, or null.
 *
 * @param callable $fn Code.
 * @return array{status:int,code:string,message:string}|null
 */
function tfs_error( callable $fn ): ?array {
	try {
		$fn();
	} catch ( TTLB_Api_Error $e ) {
		return array( 'status' => $e->status, 'code' => $e->error_code, 'message' => $e->getMessage() );
	}
	return null;
}

/**
 * Request object for a submit (only the body and the IP matter).
 *
 * @param array<string,mixed> $body Body.
 * @return TTLB_Request
 */
function tfs_request( array $body ): TTLB_Request {
	return new TTLB_Request( 'POST', '/forms/submit', array(), array(), '203.0.113.9', $body );
}

/**
 * Removes the test forms, their submissions, and the leads created by the tests.
 *
 * @return void
 */
function tfs_cleanup(): void {
	global $wpdb;
	$forms = TTLB_Db::table( 'forms' );
	$subs  = TTLB_Db::table( 'form_submissions' );
	$leads = TTLB_Db::table( 'leads' );
	$evts  = TTLB_Db::table( 'lead_events' );
	$wpdb->query( "DELETE FROM {$subs} WHERE form_id IN (SELECT id FROM {$forms} WHERE slug LIKE 'tst-" . TTFS_RUN . "-%')" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names from TTLB_Db::table().
	$wpdb->query( "DELETE FROM {$forms} WHERE slug LIKE 'tst-" . TTFS_RUN . "-%'" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
	$wpdb->query( "DELETE FROM {$evts} WHERE lead_id IN (SELECT id FROM {$leads} WHERE email_lower LIKE '%" . TTFS_RUN . "%')" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names from TTLB_Db::table().
	$wpdb->query( "DELETE FROM {$leads} WHERE email_lower LIKE '%" . TTFS_RUN . "%'" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
}

/**
 * The contact form of the Node spec, with the tst- prefix on the slug.
 *
 * @param array<string,mixed> $over Overrides.
 * @return array<string,mixed>
 */
function tfs_contact( array $over = array() ): array {
	return array_merge(
		array(
			'slug'           => 'tst-' . TTFS_RUN . '-contact',
			'title'          => 'Contact us',
			'description'    => 'Tell us about your project.',
			'submitLabel'    => 'Send',
			'successMessage' => 'Thanks, we will reply soon.',
			'notifyOwner'    => true,
			'autoReply'      => array( 'enabled' => true, 'subject' => 'Thanks for getting in touch', 'body' => "We got your message.\nSpeak soon." ),
			'redirectUrl'    => null,
			'active'         => true,
			'fields'         => array(
				array( 'id' => 'name', 'type' => 'text', 'label' => 'Name', 'required' => true ),
				array( 'id' => 'email', 'type' => 'email', 'label' => 'Email', 'required' => true ),
				array( 'id' => 'topic', 'type' => 'select', 'label' => 'Topic', 'required' => false, 'options' => array( 'Sales', 'Support' ) ),
				array( 'id' => 'consent', 'type' => 'checkbox', 'label' => 'Consent', 'required' => true ),
				array( 'id' => 'message', 'type' => 'textarea', 'label' => 'Message', 'required' => false ),
			),
		),
		$over
	);
}

/** @var array<string,string> $valid */
$valid = array( 'name' => 'Jane Doe', 'email' => 'jane' . $tfs_run . '@example.invalid', 'topic' => 'Sales', 'consent' => true, 'message' => 'We need a CRM set up.' );

/**
 * Outbox messages (capture mode).
 *
 * @return array<int,array<string,mixed>>
 */
function tfs_outbox(): array {
	$box = get_option( 'ttlb_mail_outbox', array() );
	return is_array( $box ) ? $box : array();
}

/**
 * Count of stored submissions for a form.
 *
 * @param string $form_id Form id.
 * @return int
 */
function tfs_count( string $form_id ): int {
	global $wpdb;
	return (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'form_submissions' ) . ' WHERE form_id = %s', $form_id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
}

// Deterministic clock and ids.
$tfs_seq   = 0;
$tfs_clock = strtotime( '2026-12-05T12:00:00Z' ) * 1000;
TTLB_Leads::set_seams(
	static function () use ( &$tfs_clock ): int {
		$tfs_clock += 1000;
		return $tfs_clock;
	},
	static function () use ( $tfs_run, &$tfs_seq ): string {
		++$tfs_seq;
		return sprintf( '%s-%06d', $tfs_run, $tfs_seq );
	}
);
TTLB_Db::maybe_upgrade();
tfs_cleanup();
delete_option( TTFS_OPTION );
TTLB_Settings::flush_cache();
TTFS::$prev_capture = get_option( 'ttlb_mail_capture', null );
tfs_prime();
TTLB_Settings::flush_cache();

echo '-- management' . PHP_EOL;
$form = TTLB_Forms::create( tfs_contact() );
tfs_check( 1 === preg_match( '/^[0-9a-z-]{8,}$/', $form['id'] ) && 'tst-' . TTFS_RUN . '-contact' === $form['slug'] && true === $form['active'], 'create returns the form with its id and slug' );
tfs_check( isset( $form['createdAt'], $form['updatedAt'] ) && 0 === $form['submissionCount'], 'create returns timestamps and a zero submission count' );

$bad_slug = tfs_error( static fn() => TTLB_Forms::create( tfs_contact( array( 'slug' => 'Bad Slug!' ) ) ) );
tfs_check( null !== $bad_slug && 400 === $bad_slug['status'] && str_contains( $bad_slug['message'], 'slug must use lowercase' ), 'an invalid slug is a 400 with a clear message' );
$taken = tfs_error( static fn() => TTLB_Forms::create( tfs_contact() ) );
tfs_check( null !== $taken && 409 === $taken['status'] && 'slug_taken' === $taken['code'], 'a slug already in use is a 409 slug_taken' );
$no_email = tfs_error( static fn() => TTLB_Forms::create( tfs_contact( array( 'slug' => 'tst-' . TTFS_RUN . '-no-email', 'fields' => array( array( 'label' => 'Name', 'type' => 'text' ) ) ) ) ) );
tfs_check( null !== $no_email && str_contains( $no_email['message'], 'exactly one email field' ), 'an active form without an email field is refused' );

$updated = TTLB_Forms::update( $form['id'], tfs_contact( array( 'title' => 'Talk to us' ) ) );
tfs_check( 'Talk to us' === $updated['title'] && 'tst-' . TTFS_RUN . '-contact' === $updated['slug'] && $updated['createdAt'] === $form['createdAt'], 'an update changes the form, keeps the slug and createdAt' );
$moved = tfs_error( static fn() => TTLB_Forms::update( $form['id'], tfs_contact( array( 'slug' => 'tst-' . TTFS_RUN . '-elsewhere' ) ) ) );
tfs_check( null !== $moved && 400 === $moved['status'] && str_contains( $moved['message'], 'cannot change after a form is created' ), 'the slug cannot change after create' );
tfs_check( null !== tfs_error( static fn() => TTLB_Forms::get( '00000000-0000-0000-0000-000000000000' ) ) && 404 === tfs_error( static fn() => TTLB_Forms::get( '00000000-0000-0000-0000-000000000000' ) )['status'], 'an unknown form id is a 404' );

$dup  = TTLB_Forms::duplicate( $form['id'] );
$dup2 = TTLB_Forms::duplicate( $form['id'] );
tfs_check( 'tst-' . TTFS_RUN . '-contact-copy' === $dup['slug'] && false === $dup['active'] && 'Talk to us (copy)' === $dup['title'], 'duplicate makes an inactive copy with a new slug' );
tfs_check( 'tst-' . TTFS_RUN . '-contact-copy-2' === $dup2['slug'], 'a second duplicate gets -copy-2' );
tfs_check( $dup['id'] !== $form['id'], 'the copy has a new id' );

$del = TTLB_Forms::create( tfs_contact( array( 'slug' => 'tst-' . TTFS_RUN . '-to-delete' ) ) );
TTLB_Forms::submit( tfs_contact_body( 'tst-' . TTFS_RUN . '-to-delete', $valid ), tfs_request( tfs_contact_body( 'tst-' . TTFS_RUN . '-to-delete', $valid ) ) );
$listed = TTLB_Forms::submissions( $del['id'], 0, 10 );
$lead_of_del = $listed['submissions'][0]['leadId'] ?? null;
tfs_check( null !== $lead_of_del, 'a submission links to its lead' );
TTLB_Forms::delete( $del['id'] );
tfs_check( null !== tfs_error( static fn() => TTLB_Forms::get( $del['id'] ) ), 'delete removes the form' );
tfs_check( null !== TTLB_Leads::get( $lead_of_del )['id'] ?? null, 'delete keeps the leads' );

echo '-- public definition' . PHP_EOL;
$paused = TTLB_Forms::create( tfs_contact( array( 'slug' => 'tst-' . TTFS_RUN . '-paused', 'active' => false, 'autoReply' => array( 'enabled' => false ), 'fields' => array( array( 'label' => 'Name', 'type' => 'text' ) ) ) ) );
$def    = TTLB_Forms::definition( 'tst-' . TTFS_RUN . '-contact' );
tfs_check( 'tst-' . TTFS_RUN . '-contact' === $def['slug'] && 5 === count( $def['fields'] ) && 'email' === $def['fields'][1]['type'], 'an active form is returned for rendering' );
tfs_check( ! array_key_exists( 'autoReply', $def ) && ! array_key_exists( 'notifyOwner', $def ) && ! array_key_exists( 'active', $def ), 'the definition has no internal settings' );
$inactive = tfs_error( static fn() => TTLB_Forms::definition( 'tst-' . TTFS_RUN . '-paused' ) );
$unknown  = tfs_error( static fn() => TTLB_Forms::definition( 'tst-' . TTFS_RUN . '-nothing-here' ) );
tfs_check( null !== $inactive && null !== $unknown && 404 === $inactive['status'] && $inactive['message'] === $unknown['message'], 'an inactive form is a 404, the same as an unknown one' );
tfs_check( null !== tfs_error( static fn() => TTLB_Forms::definition( null ) ) && null !== tfs_error( static fn() => TTLB_Forms::definition( '../etc' ) ), 'a missing or malformed slug is a 404' );

echo '-- submission validation' . PHP_EOL;
TTLB_Forms::update( $form['id'], tfs_contact( array( 'redirectUrl' => '/thank-you/' ) ) );
$base_count = tfs_count( $form['id'] );
$m = static fn( array $v ) => tfs_error( static fn() => TTLB_Forms::submit( tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', $v ), tfs_request( tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', $v ) ) ) );
$e1 = $m( array_merge( $valid, array( 'name' => '' ) ) );
tfs_check( null !== $e1 && 400 === $e1['status'] && 'invalid_input' === $e1['code'] && str_contains( $e1['message'], 'Name is required' ), 'a missing required field is a 400 that names it' );
$e2 = $m( array_merge( $valid, array( 'email' => 'jane@' ) ) );
$e3 = $m( array_merge( $valid, array( 'topic' => 'Other' ) ) );
$e4 = $m( array_merge( $valid, array( 'consent' => false ) ) );
tfs_check( null !== $e2 && str_contains( $e2['message'], 'valid email address' ), 'a bad email is refused' );
tfs_check( null !== $e3 && str_contains( $e3['message'], 'listed options' ), 'an unknown option is refused' );
tfs_check( null !== $e4 && str_contains( $e4['message'], 'must be checked' ), 'an unticked consent is refused' );
$nf = tfs_error( static fn() => TTLB_Forms::submit( array( 'slug' => 'tst-' . TTFS_RUN . '-missing', 'values' => $valid ), tfs_request( array() ) ) );
tfs_check( null !== $nf && 404 === $nf['status'] && 'not_found' === $nf['code'], 'a submission to an unknown form is a 404' );
$np = tfs_error( static fn() => TTLB_Forms::submit( array( 'slug' => 'tst-' . TTFS_RUN . '-paused', 'values' => $valid ), tfs_request( array() ) ) );
tfs_check( null !== $np && 404 === $np['status'], 'a submission to an inactive form is a 404' );
tfs_check( $base_count === tfs_count( $form['id'] ), 'refused submissions store nothing' );

echo '-- honeypot and captcha' . PHP_EOL;
$before_mail = count( tfs_outbox() );
$hp_body     = tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', $valid, array( 'hp' => 'http://spam.example' ) );
$hp          = TTLB_Forms::submit( $hp_body, tfs_request( $hp_body ) );
tfs_check( true === $hp['ok'] && count( tfs_outbox() ) === $before_mail && $base_count === tfs_count( $form['id'] ), 'the honeypot gets a plausible success and nothing is stored or sent' );

// In-process only: a filter on the settings option, never a write to the shared option.
$tfs_ts_filter = static function ( $value ) {
	return is_array( $value ) ? array_merge( $value, array( 'turnstile_site_key' => 'tst-' . TTFS_RUN . '-site-key' ) ) : $value;
};
add_filter( 'option_' . TTLB_Settings::option_name(), $tfs_ts_filter );
if ( ! defined( 'TTLB_TURNSTILE_SECRET' ) ) {
	define( 'TTLB_TURNSTILE_SECRET', 'tst-' . TTFS_RUN . '-secret' );
}
TTLB_Settings::flush_cache();
TTLB_Settings::flush_cache();
$cap_body = tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', $valid );
$cap      = tfs_error( static fn() => TTLB_Forms::submit( $cap_body, tfs_request( $cap_body ) ) );
tfs_check( null !== $cap && 400 === $cap['status'] && 'captcha_failed' === $cap['code'], 'with CAPTCHA on and no token the submit is refused (captcha_failed)' );
tfs_check( $base_count === tfs_count( $form['id'] ), 'a refused CAPTCHA stores no submission' );
remove_filter( 'option_' . TTLB_Settings::option_name(), $tfs_ts_filter );

TTLB_Settings::flush_cache();

echo '-- a valid submission' . PHP_EOL;
tfs_prime();
$ok_body = tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', $valid );
$ok      = TTLB_Forms::submit( $ok_body, tfs_request( $ok_body ) );
tfs_check( true === $ok['ok'] && 'Thanks, we will reply soon.' === $ok['message'] && '/thank-you/' === $ok['redirectUrl'], 'success returns the message and the redirect' );
$subs = TTLB_Forms::submissions( $form['id'], 0, 10 );
$sub  = $subs['submissions'][0];
tfs_check( 'jane' . $tfs_run . '@example.invalid' === $sub['email'] && 'Jane Doe' === $sub['values']['name'] && true === $sub['values']['consent'], 'the submission is stored by field id' );
tfs_check( null !== $sub['leadId'], 'the submission links to its lead' );
$lead = TTLB_Leads::get( $sub['leadId'] );
tfs_check( 'jane' . $tfs_run . '@example.invalid' === $lead['email'] && 'Jane Doe' === $lead['name'], 'a lead is created from the submission' );
$ev = end( $lead['timeline'] );
tfs_check( 'form.submitted' === $ev['type'] && str_contains( $ev['text'], 'Form: Contact us' ) && str_contains( $ev['text'], 'Message: We need a CRM set up.' ) && $form['id'] === $ev['data']['formId'], 'the lead timeline has form.submitted with the answers and the form id' );

// Polled per recipient for up to 5 seconds (other suites may write to the same outbox).
$owner = tfs_wait_mail( 'owner' . $tfs_run . '@example.invalid', 'New submission: Contact us' );
$reply = tfs_wait_mail( 'jane' . $tfs_run . '@example.invalid', 'Thanks for getting in touch' );
tfs_check( null !== $owner && str_contains( (string) $owner['text'], 'Message: We need a CRM set up.' ), 'the owner gets one notification with the answers' );
tfs_check( null !== $owner && str_contains( (string) $owner['html'], 'href="mailto:jane' . $tfs_run . '@example.invalid"' ), 'the visitor email in the owner mail is a mailto link' );
tfs_check( null !== $reply && 'We got your message.' . "\n" . 'Speak soon.' === $reply['text'] && str_contains( (string) $reply['html'], 'We got your message.<br>Speak soon.' ), 'the auto-reply goes to the visitor as text with an HTML part' );

tfs_prime();
$esc_body = tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', array_merge( $valid, array( 'name' => '<img src=x onerror=alert(1)>', 'email' => 'eve' . $tfs_run . '@example.invalid' ) ) );
TTLB_Forms::submit( $esc_body, tfs_request( $esc_body ) );
$escaped = null;
foreach ( tfs_outbox() as $msg ) {
	if ( 'New submission: Contact us' === $msg['subject'] && in_array( 'owner' . $tfs_run . '@example.invalid', (array) $msg['to'], true ) && str_contains( (string) $msg['html'], 'eve' . $tfs_run . '@example.invalid' ) ) {
		$escaped = $msg;
	}
}
tfs_check( null !== $escaped && ! str_contains( (string) $escaped['html'], '<img' ) && str_contains( (string) $escaped['html'], '&lt;img src=x onerror=alert(1)&gt;' ), 'visitor values are escaped in the owner email' );

tfs_prime();
$src_body = tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', array_merge( $valid, array( 'email' => 'src' . $tfs_run . '@example.invalid' ) ), array( 'source' => array( 'landing' => '/services/', 'referrer' => 'https://www.google.com/', 'utm' => array( 'source' => 'google', 'medium' => 'cpc' ) ) ) );
TTLB_Forms::submit( $src_body, tfs_request( $src_body ) );
$src_lead = TTLB_Leads::list( array( 'q' => 'src' . $tfs_run . '@example.invalid' ) )[0];
tfs_check( '/services/' === $src_lead['firstSource']['landing'] && 'google' === $src_lead['lastSource']['utm']['source'], 'a source that fits 2 KB is stored with the lead' );

$big_source = array( 'landing' => str_repeat( 'l', 200 ), 'referrer' => str_repeat( 'r', 200 ), 'bookFrom' => str_repeat( 'b', 200 ), 'pages' => array_map( static fn( $i ) => str_repeat( (string) $i, 200 ), range( 0, 9 ) ), 'utm' => array( 'source' => str_repeat( 's', 100 ), 'medium' => str_repeat( 'm', 100 ), 'campaign' => str_repeat( 'c', 100 ) ) );
$big_body   = tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', array_merge( $valid, array( 'email' => 'big' . $tfs_run . '@example.invalid' ) ), array( 'source' => $big_source ) );
$big_res    = TTLB_Forms::submit( $big_body, tfs_request( $big_body ) );
$big_lead   = TTLB_Leads::list( array( 'q' => 'big' . $tfs_run . '@example.invalid' ) )[0] ?? null;
tfs_check( true === $big_res['ok'] && null !== $big_lead && null === $big_lead['firstSource'], 'a source over 2 KB is dropped and the submission still succeeds' );

echo '-- mail failure never fails a submission' . PHP_EOL;
delete_option( 'ttlb_mail_capture' );
$fail_filter = static fn() => false;
add_filter( 'pre_wp_mail', $fail_filter );
$fail_body = tfs_contact_body( 'tst-' . TTFS_RUN . '-contact', array_merge( $valid, array( 'email' => 'mailfail' . $tfs_run . '@example.invalid' ) ) );
$fail_res  = TTLB_Forms::submit( $fail_body, tfs_request( $fail_body ) );
remove_filter( 'pre_wp_mail', $fail_filter );
update_option( 'ttlb_mail_capture', 1, false );
$fail_lead = TTLB_Leads::list( array( 'q' => 'mailfail' . $tfs_run . '@example.invalid' ) )[0] ?? null;
tfs_check( true === $fail_res['ok'] && null !== $fail_lead, 'with every mail failing, the submission still succeeds and the lead is recorded' );

echo '-- the 5000 cap' . PHP_EOL;
global $wpdb;
$capform = TTLB_Forms::create( tfs_contact( array( 'slug' => 'tst-' . TTFS_RUN . '-cap' ) ) );
$table   = TTLB_Db::table( 'form_submissions' );
$wpdb->query( 'START TRANSACTION' );
for ( $i = 0; $i < TTLB_Form_Model::SUBMISSIONS_PER_FORM; $i++ ) {
	$wpdb->insert(
		$table,
		array(
			'id'      => sprintf( 'cap-%s-%06d', $tfs_run, $i ),
			'form_id' => $capform['id'],
			'at'      => TTLB_Leads::db_time( strtotime( '2026-01-01T00:00:00Z' ) * 1000 + $i ),
			'answers' => '{}',
			'email'   => '',
			'source'  => null,
			'lead_id' => null,
		)
	);
}
$wpdb->query( 'COMMIT' );
tfs_check( TTLB_Form_Model::SUBMISSIONS_PER_FORM === tfs_count( $capform['id'] ), 'the form holds exactly 5000 submissions before the next one' );
$cap_body = tfs_contact_body( 'tst-' . TTFS_RUN . '-cap', $valid );
TTLB_Forms::submit( $cap_body, tfs_request( $cap_body ) );
$oldest = $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . $table . ' WHERE form_id = %s ORDER BY seq ASC LIMIT 1', $capform['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
tfs_check( TTLB_Form_Model::SUBMISSIONS_PER_FORM === tfs_count( $capform['id'] ), 'a new submission keeps the count at 5000' );
tfs_check( sprintf( 'cap-%s-000000', $tfs_run ) !== $oldest, 'the oldest submission is the one dropped' );

echo '-- CSV' . PHP_EOL;
$csv_form = TTLB_Forms::create( tfs_contact( array( 'slug' => 'tst-' . TTFS_RUN . '-csv' ) ) );
foreach ( array( array( 'name' => '=HYPERLINK("http://x")', 'email' => 'a' . $tfs_run . '@example.invalid' ), array( 'email' => 'b' . $tfs_run . '@example.invalid', 'message' => 'Second, with a comma' ) ) as $n => $over ) {
	$b = tfs_contact_body( 'tst-' . TTFS_RUN . '-csv', array_merge( $valid, $over ) );
	TTLB_Forms::submit( $b, tfs_request( $b ) );
}
$export = TTLB_Forms::submissions_csv( $csv_form['id'] );
$lines  = explode( "\r\n", rtrim( $export['csv'], "\r\n" ) );
tfs_check( 3 === count( $lines ), 'the CSV has a header and one row per submission' );
tfs_check( 'Submitted at,Name,Email,Topic,Consent,Message,Lead ID,Landing page' === $lines[0], 'the CSV header lists the fields in order' );
tfs_check( str_contains( $export['csv'], '"\'=HYPERLINK(""http://x"")"' ), 'a formula answer is quoted and neutralised' );
tfs_check( str_contains( $export['csv'], '"Second, with a comma"' ), 'a comma in an answer is quoted' );
tfs_check( 1 === preg_match( '/^tst-' . preg_quote( TTFS_RUN, '/' ) . '-csv-submissions-\d{4}-\d{2}-\d{2}\.csv$/', $export['filename'] ), 'the CSV filename is <slug>-submissions-<date>.csv' );

echo '-- cleanup' . PHP_EOL;
tfs_cleanup();
tfs_restore_shared();
delete_option( TTFS_OPTION );
remove_filter( 'ttlb_settings_option_name', $tfs_seam );
TTLB_Settings::flush_cache();

echo PHP_EOL . 'forms-store: ' . TTFS::$pass . ' passed, ' . TTFS::$fail . ' failed' . PHP_EOL;
echo 'RESULT: ' . TTFS::$pass . ' passed, ' . TTFS::$fail . ' failed' . PHP_EOL;
exit( TTFS::$fail > 0 ? 1 : 0 );

/**
 * Merges one non-secret setting into the stored settings option (the original option is restored at the end).
 *
 * @param string $key   Setting key.
 * @param string $value Value.
 * @return void
 */
function tfs_set( string $key, string $value ): void {
	$stored         = get_option( TTLB_Settings::option_name(), array() );
	$stored         = is_array( $stored ) ? $stored : array();
	$stored[ $key ] = $value;
	update_option( TTLB_Settings::option_name(), $stored, false );
	TTLB_Settings::flush_cache();
}

/**
 * Makes sure the mail capture is on and this run's owner address is set, right before a mail-dependent submit.
 * Other suites on the same site may change these shared options, so they are never assumed to still be set.
 *
 * @return void
 */
function tfs_prime(): void {
	update_option( 'ttlb_mail_capture', 1, false );
	tfs_set( 'owner_email', 'owner' . TTFS_RUN . '@example.invalid' );
}

/**
 * Polls the capture outbox for one message to one recipient, for up to 5 seconds.
 *
 * @param string $to      Recipient address.
 * @param string $subject Subject.
 * @return array<string,mixed>|null
 */
function tfs_wait_mail( string $to, string $subject ): ?array {
	$deadline = microtime( true ) + 5.0;
	do {
		foreach ( tfs_outbox() as $msg ) {
			if ( $subject === $msg['subject'] && in_array( $to, (array) $msg['to'], true ) ) {
				return $msg;
			}
		}
		usleep( 200000 );
	} while ( microtime( true ) < $deadline );
	return null;
}

/**
 * Removes this run's messages from the capture outbox and puts back the capture flag this run found. The live settings are
 * never written by this suite (the per-run settings option is deleted at the end).
 * Other suites' messages, the other options and the rest of the settings are left as they are.
 *
 * @return void
 */
function tfs_restore_shared(): void {
	$box = get_option( 'ttlb_mail_outbox', array() );
	if ( is_array( $box ) ) {
		$keep = array();
		foreach ( $box as $msg ) {
			$mine = false;
			foreach ( (array) ( $msg['to'] ?? array() ) as $addr ) {
				if ( str_contains( (string) $addr, TTFS_RUN ) ) {
					$mine = true;
				}
			}
			if ( ! $mine ) {
				$keep[] = $msg;
			}
		}
		update_option( 'ttlb_mail_outbox', $keep, false );
	}
	if ( null === TTFS::$prev_capture ) {
		delete_option( 'ttlb_mail_capture' );
	} else {
		update_option( 'ttlb_mail_capture', TTFS::$prev_capture, false );
	}
}

/**
 * A submit body: the form slug, the values, and any extra keys.
 *
 * @param string              $slug   Form slug.
 * @param array<string,mixed> $values Values.
 * @param array<string,mixed> $extra  Extra body keys.
 * @return array<string,mixed>
 */
function tfs_contact_body( string $slug, array $values, array $extra = array() ): array {
	return array_merge( array( 'slug' => $slug, 'values' => $values ), $extra );
}
