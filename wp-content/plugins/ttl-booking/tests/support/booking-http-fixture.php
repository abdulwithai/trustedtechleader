<?php
/**
 * Fixture for the booking HTTP suites (booking-admin, booking-feed, booking.test.mjs). Called through
 * `wp eval-file <this file> <op> [args...]`; prints one line of JSON (or a plain value) on stdout.
 *
 * Shared options are only touched through snapshot/restore, which keeps an unset option unset. Rows are limited to
 * example.invalid addresses and to blocks whose reason starts with the TTLHTTP tag.
 *
 * @package TTLB
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file.\n" );
	exit( 2 );
}

global $wpdb;
$op = isset( $args[0] ) ? (string) $args[0] : '';

/** Options this suite may change. */
$shared = array( 'ttlb_mail_capture', 'ttlb_mail_outbox', 'ttlb_feed_key', 'ttlb_cap_tripped' ); // ttlb_settings is never written by these suites, so it is not touched at all.
$tag    = 'TTLBHTTP';

switch ( $op ) {
	case 'snapshot':
		$out = array();
		foreach ( $shared as $k ) {
			$v           = get_option( $k, '__unset__' );
			$out[ $k ] = '__unset__' === $v ? '__unset__' : base64_encode( serialize( $v ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialization_serialize
		}
		echo json_encode( $out ), "\n";
		break;

	case 'restore':
		// The snapshot is read from a file in this folder (named by the caller), then deleted. Passing it on the command
		// line would need shell quoting of JSON.
		$file  = __DIR__ . '/' . basename( (string) ( $args[1] ?? '' ) );
		$saved = is_file( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : null; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		if ( is_file( $file ) ) {
			unlink( $file ); // phpcs:ignore WordPress.WP.AlternativeFunctions.unlink_unlink
		}
		foreach ( $shared as $k ) {
			if ( ! is_array( $saved ) || ! array_key_exists( $k, $saved ) ) {
				continue;
			}
			if ( '__unset__' === $saved[ $k ] ) {
				delete_option( $k );
			} else {
				update_option( $k, unserialize( base64_decode( (string) $saved[ $k ] ) ), false ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			}
		}
		echo "restored\n";
		break;

	case 'set_capture':
		update_option( 'ttlb_mail_capture', '1' === (string) ( $args[1] ?? '0' ) ? 1 : 0, false );
		echo "ok\n";
		break;

	case 'slack_configured':
		echo TTLB_Notify::configured() ? "1\n" : "0\n";
		break;

	case 'user_create':
		$id = wp_insert_user(
			array(
				'user_login' => (string) $args[1],
				'user_email' => (string) $args[2],
				'role'       => (string) $args[3],
				'user_pass'  => (string) $args[4],
			)
		);
		echo is_wp_error( $id ) ? 'error' : (string) $id, "\n";
		break;

	case 'user_delete':
		require_once ABSPATH . 'wp-admin/includes/user.php';
		echo wp_delete_user( (int) $args[1] ) ? "deleted\n" : "not-deleted\n";
		break;

	case 'insert_booking':
		// args: start_ms email sequence status
		$start = (int) $args[1];
		$id    = TTLB_Util::id();
		$ok    = TTLB_Booking_Store::insert(
			array(
				'id'            => $id,
				'token_hash'    => TTLB_Util::hash_token( TTLB_Util::token() ),
				'start_ms'      => $start,
				'end_ms'        => $start + 1200000,
				'status'        => (string) $args[4],
				'name'          => 'HTTP Row',
				'email'         => (string) $args[2],
				'email_lower'   => strtolower( (string) $args[2] ),
				'company'       => 'Example Co',
				'website'       => '',
				'need'          => 'Synthetic.',
				'timezone'      => 'America/New_York',
				'meet_link'     => null,
				'sequence'      => (int) $args[3],
				'cancel_reason' => '',
				'source'        => null,
				'flags'         => array( 'ttlReminder24' => '0', 'ttlReminder1' => '0', 'ttlSlack1' => '0', 'ttlOwnerEmail1' => '0', 'ttlFail24' => '0', 'ttlFail1' => '0' ),
				'created_at'    => TTLB_Booking_Store::ms_to_sql( TTLB_Booking_Service::now_ms() ),
			)
		);
		echo $ok ? $id . "\n" : "insert-failed\n";
		break;

	case 'booking_row':
		$row = TTLB_Booking_Store::find_by_id( (string) $args[1] );
		echo null === $row ? "null\n" : json_encode(
			array(
				'status'        => $row['status'],
				'start_ms'      => (int) $row['start_ms'],
				'sequence'      => (int) $row['sequence'],
				'cancel_reason' => (string) $row['cancel_reason'],
			)
		) . "\n";
		break;

	case 'outbox':
		// args: email -> list of {subject, method} for messages addressed to that email.
		$box = get_option( 'ttlb_mail_outbox', array() );
		$out = array();
		foreach ( is_array( $box ) ? $box : array() as $e ) {
			if ( in_array( (string) $args[1], array_map( 'strtolower', (array) ( $e['to'] ?? array() ) ), true ) ) {
				$out[] = array(
					'subject' => (string) $e['subject'],
					'method'  => isset( $e['ics']['method'] ) ? (string) $e['ics']['method'] : null,
				);
			}
		}
		echo json_encode( $out ), "\n";
		break;

	case 'outbox_clean':
		// Removes only messages addressed to example.invalid, the same rule the PHP harness uses.
		$box  = get_option( 'ttlb_mail_outbox', array() );
		$kept = array_values(
			array_filter(
				is_array( $box ) ? $box : array(),
				static function ( $e ): bool {
					foreach ( (array) ( $e['to'] ?? array() ) as $addr ) {
						if ( is_string( $addr ) && str_ends_with( strtolower( $addr ), '@example.invalid' ) ) {
							return false;
						}
					}
					return true;
				}
			)
		);
		update_option( 'ttlb_mail_outbox', $kept, false );
		echo "cleaned\n";
		break;

	case 'feed_key':
		echo (string) ( TTLB_Calendar::feed_key() ?? '' ), "\n";
		break;

	case 'feed_rotate':
		echo TTLB_Calendar::rotate_feed_key(), "\n";
		break;

	case 'block_add':
		// args: start_ms end_ms reason -> block id (weekly none). The reason carries the TTLBHTTP tag for cleanup.
		echo TTLB_Calendar::add_block( (int) $args[1], (int) $args[2], (string) $args[3], 'none' ), "\n";
		break;

	case 'block_id':
		$id = $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . TTLB_Calendar::table() . ' WHERE reason = %s ORDER BY created_at DESC LIMIT 1', (string) $args[1] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		echo (string) ( $id ?? '' ), "\n";
		break;

	case 'cleanup':
		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Booking_Store::table() . ' WHERE email_lower LIKE %s', '%@example.invalid' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Calendar::table() . ' WHERE reason LIKE %s', $tag . '%' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Db::table( 'rate' ) . ' WHERE bucket IN (%s, %s, %s, %s)', 'reads', 'writes', 'manage', 'contact' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table(); booking buckets only.
		echo "cleaned\n";
		break;

	default:
		fwrite( STDERR, "unknown op\n" );
		exit( 2 );
}
