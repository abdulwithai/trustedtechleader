<?php
/**
 * Test fixture for tests/forms-http.test.mjs. Run only through wp eval-file:
 *   setup <token>          create tsth-* forms; returns the owner address for this token
 *   prime <owner>          re-enable mail capture and the owner setting (other suites may change them)
 *   outbox <to>            captured messages addressed to <to>
 *   stored <slug> <email>  the stored submission and its lead
 *   count <slug>           stored submission count
 *   teardown <token>       remove this token's rows and restore the owner setting
 *
 * Everything is scoped to the token (rows, forms and addresses), so runs do not touch other suites' data.
 * Shared options (ttlb_mail_capture, the owner setting) are set again before each mail check, never assumed.
 *
 * @package TTLB
 */

defined( 'ABSPATH' ) || exit;

$action = isset( $args[0] ) ? (string) $args[0] : '';

/**
 * Prints one line of JSON, prefixed so the caller can find it in wp-cli output.
 *
 * @param mixed $value Value.
 * @return void
 */
function ttlb_fx_out( $value ): void {
	echo 'FIXTURE ' . wp_json_encode( $value ) . PHP_EOL;
}

/**
 * Sets one key in the stored settings option, keeping the rest, and returns the previous value.
 *
 * @param string $key   Key.
 * @param mixed  $value Value.
 * @return mixed Previous value.
 */
function ttlb_fx_setting( string $key, $value ) {
	$stored = get_option( TTLB_Settings::option_name(), array() );
	$stored = is_array( $stored ) ? $stored : array();
	$prev   = $stored[ $key ] ?? null;
	$stored[ $key ] = $value;
	update_option( TTLB_Settings::option_name(), $stored, false );
	TTLB_Settings::flush_cache();
	return $prev;
}

/**
 * Removes this token's forms, submissions, leads and their timelines.
 *
 * @param string $token Run token.
 * @return void
 */
function ttlb_fx_clean( string $token ): void {
	global $wpdb;
	$forms = TTLB_Db::table( 'forms' );
	$subs  = TTLB_Db::table( 'form_submissions' );
	$leads = TTLB_Db::table( 'leads' );
	$evts  = TTLB_Db::table( 'lead_events' );
	$like  = '%' . $wpdb->esc_like( $token ) . '%';
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$subs} WHERE form_id IN (SELECT id FROM {$forms} WHERE slug LIKE %s)", 'tsth-%' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names from TTLB_Db::table().
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$forms} WHERE slug LIKE %s", 'tsth-%' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$evts} WHERE lead_id IN (SELECT id FROM {$leads} WHERE email_lower LIKE %s)", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names from TTLB_Db::table().
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$leads} WHERE email_lower LIKE %s", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
	// The forms limiter window for this client, so repeated runs start clean (local stack only).
	$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Db::table( 'rate' ) . ' WHERE bucket = %s', 'forms' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
}

/**
 * Raw rows of the named options: the value exactly as stored (base64) and the autoload flag. Absent is recorded as absent.
 *
 * @param array<int,string> $names Option names.
 * @return array<string,mixed>
 */
function ttlb_fx_snapshot( array $names ): array {
	global $wpdb;
	$out = array();
	foreach ( $names as $name ) {
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT option_value, autoload FROM {$wpdb->options} WHERE option_name = %s", $name ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- wpdb table name.
		$out[ $name ] = null === $row ? array( 'present' => false ) : array( 'present' => true, 'value' => base64_encode( (string) $row['option_value'] ), 'autoload' => (string) $row['autoload'] );
	}
	return $out;
}

/**
 * Puts the named options back exactly as ttlb_fx_snapshot() read them: an absent option stays absent, and a present one gets
 * its raw value and autoload flag back.
 *
 * @param array<string,mixed> $snap Snapshot.
 * @return void
 */
function ttlb_fx_restore( array $snap ): void {
	global $wpdb;
	foreach ( $snap as $name => $row ) {
		if ( ! is_array( $row ) ) {
			continue;
		}
		if ( empty( $row['present'] ) ) {
			$wpdb->delete( $wpdb->options, array( 'option_name' => (string) $name ), array( '%s' ) );
		} else {
			$wpdb->query( $wpdb->prepare( "REPLACE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, %s)", (string) $name, (string) base64_decode( (string) $row['value'] ), (string) $row['autoload'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- wpdb table name.
		}
		wp_cache_delete( (string) $name, 'options' );
	}
	wp_cache_delete( 'alloptions', 'options' );
	wp_cache_delete( 'notoptions', 'options' );
	TTLB_Settings::flush_cache();
}

switch ( $action ) {
	case 'setup':
		$token = isset( $args[1] ) ? preg_replace( '/[^a-z0-9]/', '', strtolower( (string) $args[1] ) ) : '';
		if ( '' === $token ) {
			echo 'FIXTURE {"error":"token required"}' . PHP_EOL;
			exit( 2 );
		}
		ttlb_fx_clean( $token );
		$owner = 'owner-' . $token . '@example.invalid';
		ttlb_fx_setting( 'owner_email', $owner );
		update_option( 'ttlb_mail_capture', 1, false );
		$fields = array(
			array( 'id' => 'name', 'type' => 'text', 'label' => 'Name', 'required' => true ),
			array( 'id' => 'email', 'type' => 'email', 'label' => 'Email', 'required' => true ),
			array( 'id' => 'message', 'type' => 'textarea', 'label' => 'Message', 'required' => false ),
		);
		$base   = array(
			'title'          => 'Contact us',
			'description'    => 'Tell us about your project.',
			'submitLabel'    => 'Send',
			'successMessage' => 'Thanks, we will reply soon.',
			'notifyOwner'    => true,
			'autoReply'      => array( 'enabled' => true, 'subject' => 'Thanks for getting in touch', 'body' => "We got your message.\nSpeak soon." ),
			'redirectUrl'    => '/thank-you/',
			'active'         => true,
			'fields'         => $fields,
		);
		TTLB_Forms::create( array_merge( $base, array( 'slug' => 'tsth-http' ) ) );
		TTLB_Forms::create( array_merge( $base, array( 'slug' => 'tsth-http-off', 'active' => false, 'autoReply' => array( 'enabled' => false ), 'fields' => array( array( 'id' => 'name', 'type' => 'text', 'label' => 'Name', 'required' => true ) ) ) ) );
		ttlb_fx_out( array( 'ok' => true, 'owner' => $owner ) );
		break;

	case 'prime':
		$owner = isset( $args[1] ) ? (string) $args[1] : '';
		update_option( 'ttlb_mail_capture', 1, false );
		ttlb_fx_setting( 'owner_email', $owner );
		ttlb_fx_out( array( 'ok' => true, 'capture' => (bool) get_option( 'ttlb_mail_capture', false ), 'owner' => TTLB_Settings::get( 'owner_email', '' ) ) );
		break;

	case 'outbox':
		$to  = isset( $args[1] ) ? (string) $args[1] : '';
		$box = get_option( 'ttlb_mail_outbox', array() );
		$box = is_array( $box ) ? $box : array();
		$hit = array();
		foreach ( $box as $m ) {
			if ( in_array( $to, (array) ( $m['to'] ?? array() ), true ) ) {
				$hit[] = $m;
			}
		}
		ttlb_fx_out( $hit );
		break;

	case 'stored':
		$slug  = isset( $args[1] ) ? (string) $args[1] : '';
		$email = isset( $args[2] ) ? (string) $args[2] : '';
		global $wpdb;
		$form = $wpdb->get_row( $wpdb->prepare( 'SELECT id FROM ' . TTLB_Db::table( 'forms' ) . ' WHERE slug = %s', $slug ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		$subs  = null === $form ? array() : TTLB_Forms::submissions( $form['id'], 0, 50 )['submissions'];
		$hit   = null;
		foreach ( $subs as $sub ) {
			if ( $email === $sub['email'] ) {
				$hit = $sub;
			}
		}
		$lead = null;
		if ( null !== $hit && null !== $hit['leadId'] ) {
			$lead = TTLB_Leads::get( $hit['leadId'] );
		}
		ttlb_fx_out( array( 'submission' => $hit, 'lead' => $lead, 'formId' => null === $form ? null : $form['id'] ) );
		break;

	case 'count':
		$slug = isset( $args[1] ) ? (string) $args[1] : '';
		global $wpdb;
		$form = $wpdb->get_row( $wpdb->prepare( 'SELECT id FROM ' . TTLB_Db::table( 'forms' ) . ' WHERE slug = %s', $slug ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		ttlb_fx_out( array( 'count' => null === $form ? 0 : TTLB_Forms::submissions( $form['id'], 0, 1 )['total'] ) );
		break;

	case 'diff':
		// The same definitions as node-diff-form.mjs, slugs tsth-diff and tsth-diff-off, for the differential checks.
		TTLB_Db::maybe_upgrade();
		global $wpdb;
		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Db::table( 'forms' ) . ' WHERE slug IN (%s, %s)', 'tsth-diff', 'tsth-diff-off' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		$full = array(
			'title'          => 'Diff contact',
			'description'    => 'Tell us about your project.',
			'submitLabel'    => 'Send',
			'successMessage' => 'Thanks, we will reply soon.',
			'notifyOwner'    => true,
			'autoReply'      => array( 'enabled' => true, 'subject' => 'Thanks for getting in touch', 'body' => "We got your message.\nSpeak soon." ),
			'redirectUrl'    => '/thank-you/',
			'active'         => true,
			'fields'         => array(
				array( 'id' => 'name', 'type' => 'text', 'label' => 'Name', 'required' => true ),
				array( 'id' => 'email', 'type' => 'email', 'label' => 'Email', 'required' => true ),
				array( 'id' => 'message', 'type' => 'textarea', 'label' => 'Message', 'required' => false ),
			),
		);
		TTLB_Forms::create( array_merge( $full, array( 'slug' => 'tsth-diff' ) ) );
		TTLB_Forms::create( array_merge( $full, array( 'slug' => 'tsth-diff-off', 'active' => false, 'notifyOwner' => false, 'autoReply' => array( 'enabled' => false, 'subject' => '', 'body' => '' ), 'fields' => array( $full['fields'][0] ) ) ) );
		ttlb_fx_out( array( 'ok' => true ) );
		break;

	case 'teardown':
		// Rows only. The live options are put back by the suite (snapshot/restore), not here.
		$token = isset( $args[1] ) ? preg_replace( '/[^a-z0-9]/', '', strtolower( (string) $args[1] ) ) : '';
		ttlb_fx_clean( $token );
		ttlb_fx_out( array( 'ok' => true ) );
		break;

	case 'snapshot':
		ttlb_fx_out( ttlb_fx_snapshot( array( TTLB_Settings::OPTION, 'ttlb_mail_capture' ) ) );
		break;

	case 'restore':
		$snap = json_decode( (string) base64_decode( (string) ( $args[1] ?? '' ), true ), true );
		if ( ! is_array( $snap ) ) {
			echo 'FIXTURE {"error":"snapshot required"}' . PHP_EOL;
			exit( 2 );
		}
		ttlb_fx_restore( $snap );
		ttlb_fx_out( array( 'ok' => true ) );
		break;

	default:
		echo 'FIXTURE {"error":"unknown action"}' . PHP_EOL;
		exit( 2 );
}
