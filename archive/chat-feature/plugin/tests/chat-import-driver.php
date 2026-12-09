<?php
/**
 * Driver for tests/chat-import.test.mjs. Runs the legacy chat import through the real `ttlb import-legacy chat` command,
 * in this process, without touching live data:
 *  - the conversation and message ids and the emails of the valid fixture are replaced by unique synthetic values (a copy
 *    is written to a temporary directory, the fixture files are never changed);
 *  - the bot settings go to a throwaway option (filter ttlb_chat_settings_option_name), so ttlb_chat_settings is never read
 *    or written;
 *  - the only rows touched are the ones this run inserted, and they are deleted again in a finally block.
 * The result is printed as one line: TTLB_IMPORT_JSON {...}. The Node test asserts on it.
 *
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat-import-driver.php <run-id>
 *
 * @package TTLB
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit( 1 );
}

$run_id = isset( $args[0] ) && is_string( $args[0] ) && 1 === preg_match( '/^[a-f0-9]{8,16}$/', $args[0] ) ? $args[0] : bin2hex( random_bytes( 6 ) );

$fixture_dir = __DIR__ . '/fixtures/chat';
$invalid_dir = __DIR__ . '/fixtures/chat-invalid';
$tmp_dir     = sys_get_temp_dir() . '/ttlb-import-' . $run_id;
$throwaway   = 'ttlb_chat_settings_import_' . $run_id;
$live        = 'ttlb_chat_settings';

/**
 * Runs the import command in this process and returns stdout, stderr and the return code.
 *
 * @param string $args Command arguments after `ttlb import-legacy chat`.
 * @return array{stdout:string,stderr:string,return_code:int}
 */
function ttlb_import_probe_run( string $args ): array {
	$out = WP_CLI::runcommand( 'ttlb import-legacy ' . $args, array( 'return' => 'all', 'launch' => false, 'exit_error' => false ) );
	return array(
		'stdout'      => (string) ( $out->stdout ?? '' ),
		'stderr'      => (string) ( $out->stderr ?? '' ),
		'return_code' => (int) ( $out->return_code ?? 1 ),
	);
}

/**
 * Number of rows with the given ids in a table.
 *
 * @param string   $table Table name (from TTLB_Db::table).
 * @param string[] $ids   Ids.
 * @return int
 */
function ttlb_import_probe_count( string $table, array $ids ): int {
	global $wpdb;
	if ( array() === $ids ) {
		return 0;
	}
	$marks = implode( ',', array_fill( 0, count( $ids ), '%s' ) );
	$sql   = $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE id IN ({$marks})", ...$ids ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table(), placeholders built above.
	return (int) $wpdb->get_var( $sql ); // phpcs:ignore WordPress.DB.PreparedSQL.PreparedSQL
}

/**
 * Hash of an option value, or 'absent'. Used to show the live option is unchanged.
 *
 * @param string $name Option name.
 * @return string
 */
function ttlb_import_probe_option( string $name ): string {
	$sentinel = new stdClass();
	$value    = get_option( $name, $sentinel );
	return $value === $sentinel ? 'absent' : md5( serialize( $value ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialize_serialize -- hash for comparison only.
}

$conv_table = TTLB_Db::table( 'chat_conversations' );
$msg_table  = TTLB_Db::table( 'chat_messages' );

$result = array( 'run' => $run_id, 'error' => null );
$own_conv_ids = array();
$own_msg_ids  = array();

$result['live_option_before'] = ttlb_import_probe_option( $live );
$result['throwaway_before']   = ttlb_import_probe_option( $throwaway );

try {
	// Unique synthetic copy of the valid fixture.
	$data = json_decode( (string) file_get_contents( $fixture_dir . '/chat.json' ), true );
	if ( ! is_array( $data ) || ! isset( $data['conversations'] ) || ! is_array( $data['conversations'] ) ) {
		throw new RuntimeException( 'fixture unreadable' );
	}
	$id_map    = array();
	$mail_map  = array();
	$map_id    = static function ( string $old ) use ( &$id_map ): string {
		if ( ! isset( $id_map[ $old ] ) ) {
			$id_map[ $old ] = wp_generate_uuid4();
		}
		return $id_map[ $old ];
	};
	$map_email = static function ( string $old ) use ( &$mail_map ): string {
		if ( ! isset( $mail_map[ $old ] ) ) {
			$mail_map[ $old ] = 'imp-' . bin2hex( random_bytes( 6 ) ) . '@example.test';
		}
		return $mail_map[ $old ];
	};
	foreach ( $data['conversations'] as $i => $conv ) {
		if ( ! is_array( $conv ) ) {
			continue;
		}
		if ( isset( $conv['id'] ) && is_string( $conv['id'] ) ) {
			$data['conversations'][ $i ]['id'] = $map_id( $conv['id'] );
		}
		if ( isset( $conv['email'] ) && is_string( $conv['email'] ) && '' !== $conv['email'] ) {
			$data['conversations'][ $i ]['email'] = $map_email( $conv['email'] );
		}
		if ( isset( $conv['messages'] ) && is_array( $conv['messages'] ) ) {
			foreach ( $conv['messages'] as $j => $msg ) {
				if ( is_array( $msg ) && isset( $msg['id'] ) && is_string( $msg['id'] ) ) {
					$data['conversations'][ $i ]['messages'][ $j ]['id'] = $map_id( $msg['id'] );
				}
			}
		}
	}
	foreach ( $data['conversations'] as $conv ) {
		if ( is_array( $conv ) && isset( $conv['id'] ) ) {
			$own_conv_ids[] = (string) $conv['id'];
		}
		foreach ( (array) ( $conv['messages'] ?? array() ) as $msg ) {
			if ( is_array( $msg ) && isset( $msg['id'] ) ) {
				$own_msg_ids[] = (string) $msg['id'];
			}
		}
	}

	// Invalid fixture ids: none may appear as rows after the refusal.
	$invalid_data = json_decode( (string) file_get_contents( $invalid_dir . '/chat.json' ), true );
	$invalid_ids  = array();
	foreach ( (array) ( $invalid_data['conversations'] ?? array() ) as $conv ) {
		if ( is_array( $conv ) && isset( $conv['id'] ) && is_string( $conv['id'] ) ) {
			$invalid_ids[] = $conv['id'];
		}
	}

	if ( ! is_dir( $tmp_dir ) && ! mkdir( $tmp_dir, 0700, true ) ) {
		throw new RuntimeException( 'temp dir' );
	}
	copy( $fixture_dir . '/ai-settings.json', $tmp_dir . '/ai-settings.json' );
	file_put_contents( $tmp_dir . '/chat.json', wp_json_encode( $data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );

	$result['own_conversations'] = count( $own_conv_ids );
	$result['own_messages']      = count( $own_msg_ids );

	add_filter(
		'ttlb_chat_settings_option_name',
		static function () use ( $throwaway ) {
			return $throwaway;
		}
	);
	// Filter is per process; the throwaway option must be absent before the run.
	delete_option( $throwaway );

	$result['own_rows_before'] = ttlb_import_probe_count( $conv_table, $own_conv_ids );
	$result['invalid_rows_before'] = ttlb_import_probe_count( $conv_table, $invalid_ids );

	$result['dry']   = ttlb_import_probe_run( 'chat ' . $tmp_dir . ' --dry-run' );
	$result['own_rows_after_dry'] = ttlb_import_probe_count( $conv_table, $own_conv_ids );

	$result['real']  = ttlb_import_probe_run( 'chat ' . $tmp_dir );
	$result['own_rows_after_real'] = ttlb_import_probe_count( $conv_table, $own_conv_ids );
	$result['own_messages_after_real'] = ttlb_import_probe_count( $msg_table, $own_msg_ids );
	$result['throwaway_after_real'] = ttlb_import_probe_option( $throwaway );

	$result['again'] = ttlb_import_probe_run( 'chat ' . $tmp_dir );
	$result['own_rows_after_again'] = ttlb_import_probe_count( $conv_table, $own_conv_ids );

	$result['invalid'] = ttlb_import_probe_run( 'chat ' . $invalid_dir );
	$result['invalid_rows_after'] = ttlb_import_probe_count( $conv_table, $invalid_ids );

	$result['unknown'] = ttlb_import_probe_run( 'nope ' . $fixture_dir . ' --dry-run' );

	// The live option was never a target of the run.
	$result['live_option_after_import'] = ttlb_import_probe_option( $live );
} catch ( Throwable $e ) {
	$result['error'] = get_class( $e );
} finally {
	// Delete only the rows this run inserted, then the throwaway option and the temporary copy.
	if ( array() !== $own_msg_ids ) {
		$marks = implode( ',', array_fill( 0, count( $own_msg_ids ), '%s' ) );
		global $wpdb;
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$msg_table} WHERE id IN ({$marks})", ...$own_msg_ids ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
	}
	if ( array() !== $own_conv_ids ) {
		$marks = implode( ',', array_fill( 0, count( $own_conv_ids ), '%s' ) );
		global $wpdb;
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$conv_table} WHERE id IN ({$marks})", ...$own_conv_ids ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
	}
	delete_option( $throwaway );
	foreach ( array( 'chat.json', 'ai-settings.json' ) as $file ) {
		if ( is_file( $tmp_dir . '/' . $file ) ) {
			unlink( $tmp_dir . '/' . $file );
		}
	}
	if ( is_dir( $tmp_dir ) ) {
		rmdir( $tmp_dir );
	}
	$result['own_rows_after_cleanup']    = ttlb_import_probe_count( $conv_table, $own_conv_ids );
	$result['own_messages_after_cleanup'] = ttlb_import_probe_count( $msg_table, $own_msg_ids );
	$result['throwaway_after_cleanup']   = ttlb_import_probe_option( $throwaway );
	$result['live_option_after']         = ttlb_import_probe_option( $live );
}

// The output holds the command output and counts only. No synthetic id or address is printed.
echo "\nTTLB_IMPORT_JSON " . wp_json_encode( $result, JSON_UNESCAPED_SLASHES ) . "\n";
