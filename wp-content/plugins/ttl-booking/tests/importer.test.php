<?php
/**
 * Legacy importer tests: wp ttlb import-legacy leads against tests/fixtures/legacy.
 * Run:  bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/importer.test.php
 *
 * Covers: dry run equals real run; a second run imports nothing; invalid records are reported by reason (never by
 * value); email_taken; a refused lead write is counted as failed and keeps nothing.
 * The fixture ids and addresses are fixed, so cleanup removes exactly those rows.
 * Ends with "RESULT: N passed, M failed". Exit code 1 when any check fails.
 *
 * @package TTLB
 */

defined( 'ABSPATH' ) || exit;

final class TTIM {
	public static int $pass = 0;
	public static int $fail = 0;
}

/**
 * @param bool   $ok    Result.
 * @param string $label What is checked.
 * @return void
 */
function ttim_check( bool $ok, string $label ): void {
	if ( $ok ) {
		++TTIM::$pass;
		echo 'PASS ' . $label . PHP_EOL;
	} else {
		++TTIM::$fail;
		echo 'FAIL ' . $label . PHP_EOL;
	}
}

// Constants, not globals: wp eval-file runs this file in a function scope.
define( 'IM_RUN', 'i' . bin2hex( random_bytes( 4 ) ) );
define( 'IM_DIR', WP_PLUGIN_DIR . '/ttl-booking/tests/fixtures/legacy' );
define( 'IM_LEAD_PREFIX', '7d1c2a10-0000-4000-8000-' );

/**
 * wpdb that refuses inserts into one table (by name fragment). Used only to inject a refused write.
 */
final class TTIM_Fail_Wpdb extends wpdb {
	public string $fail_table = '';

	public function insert( $table, $data, $format = null ) { // phpcs:ignore WordPress.NamingConventions.ValidFunctionName.MethodNameInvalid -- wpdb signature.
		if ( '' !== $this->fail_table && false !== strpos( (string) $table, $this->fail_table ) ) {
			return false;
		}
		return parent::insert( $table, $data, $format );
	}
}

/**
 * Removes the fixture lead rows.
 *
 * @return void
 */
function ttim_cleanup(): void {
	global $wpdb;
	$leads = TTLB_Db::table( 'leads' );
	$evts  = TTLB_Db::table( 'lead_events' );
	$lp    = IM_LEAD_PREFIX . '%';
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$evts} WHERE lead_id LIKE %s", $lp ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names from TTLB_Db::table().
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$leads} WHERE id LIKE %s OR email_lower IN (%s, %s)", $lp, 'import-one@example.invalid', 'import-four@example.invalid' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
}

/**
 * Count of rows matching a SQL condition on a table.
 *
 * @param string $table Table name from TTLB_Db::table().
 * @param string $where Condition with one %s placeholder.
 * @param string $value Value.
 * @return int
 */
function ttim_count( string $table, string $where, string $value ): int {
	global $wpdb;
	return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE {$where}", $value ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table(), fixed condition.
}

/**
 * Number of rows in a table.
 *
 * @param string $table Table name from TTLB_Db::table().
 * @return int
 */
function ttim_total( string $table ): int {
	global $wpdb;
	return (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$table}" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
}

/**
 * Compares the counts of two runs (every key except reasons).
 *
 * @param array<string,mixed> $a Run A.
 * @param array<string,mixed> $b Run B.
 * @return bool
 */
function ttim_same_counts( array $a, array $b ): bool {
	unset( $a['reasons'], $b['reasons'] );
	return $a === $b;
}

global $wpdb;
TTLB_Db::maybe_upgrade();
ttim_cleanup();

echo '-- leads' . PHP_EOL;
$dry_leads  = TTLB_Cli_Import_Leads::run( IM_DIR, true );
$real_leads = TTLB_Cli_Import_Leads::run( IM_DIR, false );
ttim_check( ttim_same_counts( $dry_leads, $real_leads ), 'dry run counts equal the real run counts' );
ttim_check( 1 === $real_leads['imported'] && 2 === $real_leads['invalid'] && 1 === $real_leads['email_taken'] && 2 === $real_leads['events'] && 0 === $real_leads['failed'], 'leads: imported 1, invalid 2, email_taken 1, events 2, failed 0 (' . wp_json_encode( $real_leads ) . ')' );
ttim_check( 2 === array_sum( $real_leads['reasons'] ) && isset( $real_leads['reasons']['field_rule'] ), 'invalid records carry reason codes (field_rule x2: bad email, bad status)' );
ttim_check( false === strpos( wp_json_encode( $real_leads ), 'not-an-email' ) && false === strpos( wp_json_encode( $real_leads ), 'maybe' ), 'the report contains no record values' );
ttim_check( 1 === ttim_count( TTLB_Db::table( 'leads' ), 'id = %s', IM_LEAD_PREFIX . '000000000001' ), 'record 0 is stored once' );
$second_leads = TTLB_Cli_Import_Leads::run( IM_DIR, false );
ttim_check( 0 === $second_leads['imported'] && 1 === $second_leads['existing'] && 0 === $second_leads['events'], 'a second run imports nothing (existing 1, events 0)' );

echo '-- a refused write is counted as failed and keeps nothing' . PHP_EOL;
ttim_cleanup();
$orig = $wpdb;
$fake = new TTIM_Fail_Wpdb( DB_USER, DB_PASSWORD, DB_NAME, DB_HOST );
$fake->set_prefix( $orig->prefix );

$fake->fail_table = 'ttlb_leads';
$GLOBALS['wpdb']  = $fake;
$f_leads          = TTLB_Cli_Import_Leads::run( IM_DIR, false );
$GLOBALS['wpdb']  = $orig;
ttim_check( 1 === $f_leads['failed'] && 0 === $f_leads['imported'], 'a refused lead insert is counted as failed, not imported' );
ttim_check( 0 === ttim_count( TTLB_Db::table( 'leads' ), 'id LIKE %s', IM_LEAD_PREFIX . '%' ) && 0 === ttim_count( TTLB_Db::table( 'lead_events' ), 'lead_id LIKE %s', IM_LEAD_PREFIX . '%' ), 'a refused lead keeps no lead row and no timeline rows' );

ttim_cleanup();
$fake = null;
$GLOBALS['wpdb'] = $orig;

echo PHP_EOL . 'RESULT: ' . TTIM::$pass . ' passed, ' . TTIM::$fail . ' failed' . PHP_EOL;
exit( TTIM::$fail > 0 ? 1 : 0 );
