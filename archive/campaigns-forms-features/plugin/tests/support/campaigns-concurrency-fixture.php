<?php
/**
 * Fixture for tests/campaigns-concurrency.mjs. Each mode runs in its own wp process, so the processes really race on the
 * database. Run: wp eval-file <this file> <mode> [args]
 *
 * Modes:
 *   snapshot        Saves the live campaign options and requires empty campaign tables. Writes .campaigns-concurrency-snapshot.json
 *                   next to this file (restore removes it).
 *   setup           Sets the sender address and creates a draft broadcast. Prints {"broadcast":id,"eligible":n}.
 *   schedule        Schedules now. Prints {"ok":true,...} or {"error":code}.
 *   schedule-slow   As schedule, but holds the broadcast row lock for 2 seconds first (test seam ttlb_camp_pause).
 *   tick            One engine tick. Prints the number of emails sent.
 *   tick-slow       One engine tick that pauses 3 seconds after the broadcast step committed and before the send step.
 *   cancel          Cancels the broadcast. Prints {"ok":true} or {"error":code}.
 *   count           Prints the outbox status counts and the broadcast status.
 *   restore         Empties the campaign tables, puts the saved options back, removes the snapshot.
 *
 * Synthetic data only (@example.invalid). The transport is a fake that reports success: nothing is sent. Refuses unless
 * WP_ENVIRONMENT_TYPE is local or development.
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
$mode    = isset( $args[0] ) ? (string) $args[0] : '';
$arg     = isset( $args[1] ) ? (string) $args[1] : '';
$snap    = __DIR__ . '/.campaigns-concurrency-snapshot.json';
$tables  = array( 'camp_templates', 'camp_broadcasts', 'camp_sequences', 'camp_enrollments', 'camp_outbox', 'camp_suppression', 'camp_reviews', 'camp_ids' );
// ttlb_conc_hold / ttlb_conc_paused are this fixture's own flags (absent by default; the snapshot records them as absent).
$options = array( TTLB_Camp_Store::SETTINGS_OPTION, TTLB_Camp_Store::SECRET_OPTION, TTLB_Camp_Store::PAUSE_OPTION, 'ttlb_conc_hold', 'ttlb_conc_paused' );

// Same synthetic leads and fake transport in every mode (the fake reports success and sends nothing).
add_filter( 'ttlb_campaign_audience_leads', static function () {
	$rows = array();
	foreach ( array( 'conc1', 'conc2', 'conc3' ) as $n ) {
		$addr   = $n . '@example.invalid';
		$rows[] = array(
			'id'               => 'conc-' . $n,
			'email'            => $addr,
			'email_lower'      => $addr,
			'name'             => 'Concurrency ' . $n,
			'company'          => 'Example Co',
			'status'           => 'new',
			'tags'             => array(),
			'created_at'       => TTLB_Camp_Store::dt( time() - 86400 ),
			'last_activity_at' => TTLB_Camp_Store::dt( time() - 86400 ),
			'origin_type'      => null,
			'origin_at'        => null,
		);
	}
	return $rows;
} );
add_filter( 'ttlb_campaign_transport', static function () {
	return new class() {
		public function configured(): bool {
			return true;
		}
		public function send( array $message ): void {
			unset( $message );
		}
	};
} );

/**
 * Prints one JSON line.
 *
 * @param array<string,mixed> $data Data.
 * @return void
 */
$out = static function ( array $data ): void {
	echo wp_json_encode( $data ) . "\n";
};

switch ( $mode ) {
	case 'snapshot':
		foreach ( $tables as $t ) {
			if ( (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( $t ) ) > 0 ) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				fwrite( STDERR, "Refused: campaign table {$t} holds rows. Run on a stack without campaign data.\n" );
				exit( 2 );
			}
		}
		$saved = array();
		foreach ( $options as $name ) {
			$saved[ $name ] = get_option( $name, '__ttlb_absent__' );
		}
		file_put_contents( $snap, (string) wp_json_encode( $saved ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents -- snapshot next to this fixture.
		echo "snapshot saved\n";
		break;

	case 'setup':
		TTLB_Camp_Settings::save( array(
			'max_per_hour'       => '120',
			'sender_address'     => '1 Concurrency Street, Testville, CA 90000',
			'review_url'         => '',
			'review_delay_hours' => '2',
		) );
		$tpl = TTLB_Camp_Service::save_template( null, array( 'name' => 'Concurrency', 'subject' => 'Hi {{firstName}}', 'body' => 'Hello {{name}}.' ) );
		$bc  = TTLB_Camp_Service::create_broadcast( array( 'name' => 'Concurrency', 'template_id' => $tpl, 'segment' => array() ) );
		$out( array( 'broadcast' => $bc, 'eligible' => 3 ) );
		break;

	case 'schedule':
	case 'schedule-slow':
		if ( 'schedule-slow' === $mode ) {
			add_action( 'ttlb_camp_pause', static function ( $point ) {
				if ( 'schedule' === $point ) {
					sleep( 2 ); // Holds the broadcast row lock; a second schedule must wait for it.
				}
			}, 10, 1 );
		}
		try {
			$r = TTLB_Camp_Service::schedule_broadcast( $arg, true, null );
			$out( array( 'ok' => true, 'eligible' => (int) $r['eligible'] ) );
		} catch ( TTLB_Camp_Error $e ) {
			$out( array( 'error' => $e->error_code ) );
		}
		break;

	case 'tick':
		$r = TTLB_Camp_Engine::tick();
		$out( array( 'locked' => (bool) $r['locked'], 'sent' => (int) $r['sent'] ) );
		break;

	case 'hold-on':
		update_option( 'ttlb_conc_hold', 1, false );
		echo "hold on\n";
		break;

	case 'hold-off':
		delete_option( 'ttlb_conc_hold' );
		echo "hold off\n";
		break;

	case 'tick-slow':
		// Between queueing and sending: marks itself paused and waits while ttlb_conc_hold is set (30 s at most), so the
		// cancel is guaranteed to land inside the window instead of racing the process start-up time.
		add_action( 'ttlb_camp_pause', static function ( $point ) {
			if ( 'before_send' === $point ) {
				update_option( 'ttlb_conc_paused', 1, false );
				$deadline = microtime( true ) + 30;
				while ( get_option( 'ttlb_conc_hold' ) && microtime( true ) < $deadline ) {
					usleep( 100000 );
				}
				delete_option( 'ttlb_conc_paused' );
			}
		}, 10, 1 );
		$r = TTLB_Camp_Engine::tick();
		$out( array( 'locked' => (bool) $r['locked'], 'sent' => (int) $r['sent'] ) );
		break;

	case 'cancel':
		try {
			TTLB_Camp_Service::cancel_broadcast( $arg );
			$out( array( 'ok' => true ) );
		} catch ( TTLB_Camp_Error $e ) {
			$out( array( 'error' => $e->error_code ) );
		}
		break;

	case 'count':
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT status, COUNT(*) AS n FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE ref_id = %s GROUP BY status', $arg ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$by   = array();
		foreach ( is_array( $rows ) ? $rows : array() as $row ) {
			$by[ (string) $row['status'] ] = (int) $row['n'];
		}
		$status = (string) $wpdb->get_var( $wpdb->prepare( 'SELECT status FROM ' . TTLB_Db::table( 'camp_broadcasts' ) . ' WHERE id = %s', $arg ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$out( array( 'outbox' => $by, 'broadcast_status' => $status, 'paused' => (int) get_option( 'ttlb_conc_paused', 0 ) ) );
		break;

	case 'restore':
		$raw   = is_file( $snap ) ? file_get_contents( $snap ) : false; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- snapshot written by this fixture.
		$saved = is_string( $raw ) ? json_decode( $raw, true ) : null;
		if ( ! is_array( $saved ) ) {
			fwrite( STDERR, "No snapshot: nothing was changed.\n" );
			exit( 2 );
		}
		foreach ( $tables as $t ) {
			$wpdb->query( 'DELETE FROM ' . TTLB_Db::table( $t ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name only; empty at snapshot.
		}
		foreach ( $saved as $name => $value ) {
			if ( '__ttlb_absent__' === $value ) {
				delete_option( $name );
			} else {
				update_option( $name, $value, false );
			}
		}
		unlink( $snap ); // phpcs:ignore WordPress.WP.AlternativeFunctions.unlink_unlink -- snapshot written by this fixture.
		echo "restored\n";
		break;

	default:
		fwrite( STDERR, "Unknown mode.\n" );
		exit( 2 );
}
