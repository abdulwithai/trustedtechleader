<?php
/**
 * Fixture for tests/campaigns-http.test.mjs. Run: wp eval-file <this file> <mode>
 *
 * Modes:
 *   snapshot   Saves the live state this test touches (campaign options, the contact rows of the rate table) and requires
 *              every campaign table to be empty. Writes .campaigns-http-snapshot.json next to this file (restore removes it).
 *   clear-rate Removes the contact-limiter rows so the next group of POSTs starts with a fresh budget.
 *   setup      Creates one synthetic queued email (through the real service and tick, with an unconfigured transport so
 *              nothing is sent) and prints its signed unsubscribe token as JSON.
 *   check      Prints the suppression and outbox state of the synthetic address as JSON.
 *   restore    Empties the campaign tables (they were empty at snapshot), puts the saved options and rate rows back, and
 *              removes the snapshot.
 *
 * Refuses to run unless WP_ENVIRONMENT_TYPE is local or development. Synthetic data only (@example.invalid).
 *
 * @package TTLB
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit( 2 );
}

if ( ! TTLB_Util::is_local_env() ) {
	fwrite( STDERR, "Refused: not a local environment.\n" );
	exit( 2 );
}

global $wpdb;
$mode      = isset( $args[0] ) ? (string) $args[0] : '';
// Each wp call runs in a new container, so the snapshot lives in the mounted plugin folder (removed by restore).
$snap      = __DIR__ . '/.campaigns-http-snapshot.json';
$addr      = 'http.signed@example.invalid';
$rate      = TTLB_Db::table( 'rate' );
$tables    = array( 'camp_templates', 'camp_broadcasts', 'camp_sequences', 'camp_enrollments', 'camp_outbox', 'camp_suppression', 'camp_reviews', 'camp_ids' );
$options   = array( TTLB_Camp_Store::SETTINGS_OPTION, TTLB_Camp_Store::SECRET_OPTION, TTLB_Camp_Store::PAUSE_OPTION );

/**
 * Reads the snapshot or stops.
 *
 * @param string $file Snapshot path.
 * @return array<string,mixed>
 */
$read_snapshot = static function ( string $file ): array {
	$raw  = is_file( $file ) ? file_get_contents( $file ) : false; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- temp snapshot written by this fixture.
	$data = is_string( $raw ) ? json_decode( $raw, true ) : null;
	if ( ! is_array( $data ) ) {
		fwrite( STDERR, "No snapshot: run the snapshot mode first. Nothing was changed.\n" );
		exit( 2 );
	}
	return $data;
};

switch ( $mode ) {
	case 'snapshot':
		foreach ( $tables as $t ) {
			if ( (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( $t ) ) > 0 ) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				fwrite( STDERR, "Refused: campaign table {$t} holds rows. Run on a stack without campaign data.\n" );
				exit( 2 );
			}
		}
		$saved = array( 'options' => array(), 'rate' => $wpdb->get_results( "SELECT bucket, rkey, window_start, hits FROM {$rate} WHERE bucket = 'contact'", ARRAY_A ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		foreach ( $options as $name ) {
			$saved['options'][ $name ] = get_option( $name, '__ttlb_absent__' );
		}
		file_put_contents( $snap, (string) wp_json_encode( $saved ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents -- temp snapshot.
		echo "snapshot saved\n";
		break;

	case 'clear-rate':
		$wpdb->query( "DELETE FROM {$rate} WHERE bucket = 'contact'" ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name only.
		echo "contact rate rows cleared\n";
		break;

	case 'setup':
		$read_snapshot( $snap );
		TTLB_Camp_Settings::save( array(
			'max_per_hour'       => '30',
			'sender_address'     => '1 Http Test Street, Testville, CA 90000',
			'review_url'         => '',
			'review_delay_hours' => '2',
		) );
		add_filter( 'ttlb_campaign_transport', static function () {
			return new class() {
				public function configured(): bool {
					return false; // Nothing is sent: the email stays queued.
				}
				public function send( array $message ): void {
					unset( $message );
				}
			};
		} );
		add_filter( 'ttlb_campaign_audience_leads', static function () use ( $addr ) {
			return array( array(
				'id'               => 'http-fixture-lead',
				'email'            => $addr,
				'email_lower'      => $addr,
				'name'             => 'Http Fixture',
				'company'          => 'Example Co',
				'status'           => 'new',
				'tags'             => array(),
				'created_at'       => TTLB_Camp_Store::dt( time() - 86400 ),
				'last_activity_at' => TTLB_Camp_Store::dt( time() - 86400 ),
				'origin_type'      => null,
				'origin_at'        => null,
			) );
		} );
		$tpl = TTLB_Camp_Service::save_template( null, array( 'name' => 'HTTP fixture', 'subject' => 'Hi {{firstName}}', 'body' => 'Hello {{name}}.' ) );
		$bc  = TTLB_Camp_Service::create_broadcast( array( 'name' => 'HTTP fixture', 'template_id' => $tpl, 'segment' => array() ) );
		TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
		TTLB_Camp_Engine::tick();
		$body  = (string) $wpdb->get_var( $wpdb->prepare( 'SELECT body_text FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE email_lower = %s', $addr ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$token = '';
		if ( 1 === preg_match( '/t=([A-Za-z0-9_.-]+)/', $body, $m ) ) {
			$token = $m[1];
		}
		$status = (string) $wpdb->get_var( $wpdb->prepare( 'SELECT status FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE email_lower = %s', $addr ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		echo wp_json_encode( array( 'token' => $token, 'status' => $status ) ) . "\n";
		break;

	case 'check':
		$suppressed = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) . ' WHERE email_lower = %s', $addr ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$status     = (string) $wpdb->get_var( $wpdb->prepare( 'SELECT status FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE email_lower = %s', $addr ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		echo wp_json_encode( array( 'suppressed' => $suppressed, 'outbox_status' => $status ) ) . "\n";
		break;

	case 'restore':
		$saved = $read_snapshot( $snap );
		foreach ( $tables as $t ) {
			$wpdb->query( 'DELETE FROM ' . TTLB_Db::table( $t ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name only; the tables were empty at snapshot.
		}
		foreach ( $saved['options'] as $name => $value ) {
			if ( '__ttlb_absent__' === $value ) {
				delete_option( $name );
			} else {
				update_option( $name, $value, false );
			}
		}
		$wpdb->query( "DELETE FROM {$rate} WHERE bucket = 'contact'" ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		foreach ( $saved['rate'] as $row ) {
			$wpdb->query( $wpdb->prepare( "INSERT INTO {$rate} (bucket, rkey, window_start, hits) VALUES (%s, %s, %d, %d)", $row['bucket'], $row['rkey'], (int) $row['window_start'], (int) $row['hits'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		}
		unlink( $snap ); // phpcs:ignore WordPress.WP.AlternativeFunctions.unlink_unlink -- temp snapshot written by this fixture.
		echo "restored\n";
		break;

	default:
		fwrite( STDERR, "Unknown mode.\n" );
		exit( 2 );
}
