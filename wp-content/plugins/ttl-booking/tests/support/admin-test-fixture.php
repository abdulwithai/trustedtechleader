<?php
/**
 * Fixture for the authenticated admin tests (tests/admin-pages.test.mjs, tests/import-admin.test.mjs). Run only through
 * wp eval-file:
 *   users <token>                 create a temporary administrator, a second administrator and a subscriber (random
 *                                 passwords, printed as JSON for the test runner only; the runner does not log them)
 *   teardown <token>              delete those three users and any lead rows this token created
 *   expire <token> <job id>       make an import job expired (test of the expiry rule)
 *   deljob <token> <job id>       delete one import job and its parsed rows (cleanup of this run's jobs)
 *   jobfield <token> <job> <stage|fails> <value>   set a job's stage or failure count (refusal and retry-cap tests)
 *   mailstate <token>             read-only: capture outbox count and hash, capture flag (no mail is sent)
 *   lockprobe <token> <user> <s>  take the import lock for a user, hold it for <s> seconds, release it; prints the result
 *
 * @package TTLB
 */

defined( 'ABSPATH' ) || exit;

$action = isset( $args[0] ) ? (string) $args[0] : '';
$token  = isset( $args[1] ) ? preg_replace( '/[^a-z0-9]/', '', strtolower( (string) $args[1] ) ) : '';

/**
 * Prints one line of JSON, prefixed so the caller can find it.
 *
 * @param mixed $value Value.
 * @return void
 */
function ttlb_adm_out( $value ): void {
	echo 'FIXTURE ' . wp_json_encode( $value ) . PHP_EOL;
}

if ( '' === $token ) {
	echo 'FIXTURE {"error":"token required"}' . PHP_EOL;
	exit( 2 );
}

$admin_login  = 'ttlb-adm-' . $token;
$admin2_login = 'ttlb-adm2-' . $token;
$sub_login    = 'ttlb-sub-' . $token;

switch ( $action ) {
	case 'users':
		$admin_pass  = wp_generate_password( 24, true, true );
		$admin2_pass = wp_generate_password( 24, true, true );
		$sub_pass    = wp_generate_password( 24, true, true );
		$admin_id    = wp_create_user( $admin_login, $admin_pass, $admin_login . '@example.invalid' );
		$admin2_id   = wp_create_user( $admin2_login, $admin2_pass, $admin2_login . '@example.invalid' );
		$sub_id      = wp_create_user( $sub_login, $sub_pass, $sub_login . '@example.invalid' );
		if ( is_wp_error( $admin_id ) || is_wp_error( $admin2_id ) || is_wp_error( $sub_id ) ) {
			ttlb_adm_out( array( 'error' => 'create failed' ) );
			exit( 2 );
		}
		wp_update_user( array( 'ID' => $admin_id, 'role' => 'administrator' ) );
		wp_update_user( array( 'ID' => $admin2_id, 'role' => 'administrator' ) );
		wp_update_user( array( 'ID' => $sub_id, 'role' => 'subscriber' ) );
		ttlb_adm_out(
			array(
				'adminLogin'  => $admin_login,
				'adminPass'   => $admin_pass,
				'admin2Login' => $admin2_login,
				'admin2Pass'  => $admin2_pass,
				'subLogin'    => $sub_login,
				'subPass'     => $sub_pass,
			)
		);
		break;

	case 'teardown':
		global $wpdb;
		foreach ( array( $admin_login, $admin2_login, $sub_login ) as $login ) {
			$user = get_user_by( 'login', $login );
			if ( $user ) {
				require_once ABSPATH . 'wp-admin/includes/user.php';
				wp_delete_user( $user->ID );
			}
		}
		$like  = '%' . $wpdb->esc_like( $token ) . '%';
		$leads = TTLB_Db::table( 'leads' );
		$evts  = TTLB_Db::table( 'lead_events' );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$evts} WHERE lead_id IN (SELECT id FROM {$leads} WHERE email_lower LIKE %s)", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$leads} WHERE email_lower LIKE %s", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		$left = (int) ( get_user_by( 'login', $admin_login ) ? 1 : 0 ) + (int) ( get_user_by( 'login', $admin2_login ) ? 1 : 0 ) + (int) ( get_user_by( 'login', $sub_login ) ? 1 : 0 );
		ttlb_adm_out( array( 'ok' => true, 'usersLeft' => $left ) );
		break;

	case 'expire':
		$job_id = isset( $args[2] ) ? (string) $args[2] : '';
		if ( 1 !== preg_match( '/^[a-f0-9]{32}$/', $job_id ) ) {
			ttlb_adm_out( array( 'ok' => false, 'error' => 'bad job id' ) );
			exit( 2 );
		}
		$job = get_transient( 'ttlb_imp_job_' . $job_id );
		if ( ! is_array( $job ) ) {
			ttlb_adm_out( array( 'ok' => false, 'error' => 'no job' ) );
			exit( 2 );
		}
		$job['expires'] = time() - 1;
		set_transient( 'ttlb_imp_job_' . $job_id, $job, 60 );
		ttlb_adm_out( array( 'ok' => true ) );
		break;

	case 'deljob':
		// Cleanup: removes one import job and its parsed rows (ids of jobs this run created).
		$job_id = isset( $args[2] ) ? (string) $args[2] : '';
		if ( 1 !== preg_match( '/^[a-f0-9]{32}$/', $job_id ) ) {
			ttlb_adm_out( array( 'ok' => false, 'error' => 'bad job id' ) );
			exit( 2 );
		}
		delete_transient( 'ttlb_imp_job_' . $job_id );
		delete_transient( 'ttlb_imp_rows_' . $job_id );
		ttlb_adm_out( array( 'ok' => true ) );
		break;

	case 'jobfield':
		// Test seam: sets the stage or the failure count of a job (the two states a refusal test needs).
		$job_id = isset( $args[2] ) ? (string) $args[2] : '';
		$key    = isset( $args[3] ) ? (string) $args[3] : '';
		$value  = isset( $args[4] ) ? (string) $args[4] : '';
		$allowed = array(
			'stage' => array( 'uploaded', 'mapped', 'running', 'done', 'failed' ),
			'fails' => array( '0', '1', '2', '3' ),
		);
		if ( 1 !== preg_match( '/^[a-f0-9]{32}$/', $job_id ) || ! isset( $allowed[ $key ] ) || ! in_array( $value, $allowed[ $key ], true ) ) {
			ttlb_adm_out( array( 'ok' => false, 'error' => 'bad job id, key or value' ) );
			exit( 2 );
		}
		$job = get_transient( 'ttlb_imp_job_' . $job_id );
		if ( ! is_array( $job ) ) {
			ttlb_adm_out( array( 'ok' => false, 'error' => 'no job' ) );
			exit( 2 );
		}
		$job[ $key ] = 'fails' === $key ? (int) $value : $value;
		set_transient( 'ttlb_imp_job_' . $job_id, $job, 600 );
		ttlb_adm_out( array( 'ok' => true ) );
		break;

	case 'mailstate':
		// Read-only: the capture outbox and capture flag, as a count and a hash (never the content).
		$outbox = get_option( 'ttlb_mail_outbox', array() );
		ttlb_adm_out(
			array(
				'outbox' => is_array( $outbox ) ? count( $outbox ) : -1,
				'hash'   => md5( (string) wp_json_encode( $outbox ) ),
				'capture' => (string) get_option( 'ttlb_mail_capture', '' ),
			)
		);
		break;

	case 'lockprobe':
		$user = isset( $args[2] ) ? (int) $args[2] : 0;
		$hold = isset( $args[3] ) ? max( 0, min( 30, (int) $args[3] ) ) : 0;
		if ( $user <= 0 ) {
			ttlb_adm_out( array( 'ok' => false, 'error' => 'bad user' ) );
			exit( 2 );
		}
		if ( TTLB_Lead_Import::acquire( $user ) ) {
			sleep( $hold );
			TTLB_Lead_Import::release( $user );
			ttlb_adm_out( array( 'lock' => 'ACQUIRED' ) );
		} else {
			ttlb_adm_out( array( 'lock' => 'BUSY' ) );
		}
		break;

	default:
		echo 'FIXTURE {"error":"unknown action"}' . PHP_EOL;
		exit( 2 );
}
