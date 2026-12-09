<?php
/**
 * CRM contract tests: the ttlb_lead_event reporting contract (result->id / result->error), transaction rollback after an
 * unexpected error, and refused writes (500 internal_error, nothing kept).
 * Run:  bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/crm-contract.test.php
 *
 * Rows use a per-run token in their addresses and slugs; cleanup removes only those rows. Seams are restored at the end.
 * Ends with "RESULT: N passed, M failed". Exit code 1 when any check fails.
 *
 * @package TTLB
 */

defined( 'ABSPATH' ) || exit;

final class TTCC {
	public static int $pass = 0;
	public static int $fail = 0;
}

/**
 * @param bool   $ok    Result.
 * @param string $label What is checked.
 * @return void
 */
function ttcc_check( bool $ok, string $label ): void {
	if ( $ok ) {
		++TTCC::$pass;
		echo 'PASS ' . $label . PHP_EOL;
	} else {
		++TTCC::$fail;
		echo 'FAIL ' . $label . PHP_EOL;
	}
}

// Constant, not a global: wp eval-file runs this file in a function scope.
define( 'CC_RUN', 'c' . bin2hex( random_bytes( 5 ) ) );

/**
 * Removes this run's leads and timelines.
 *
 * @return void
 */
function ttcc_cleanup(): void {
	global $wpdb;
	$leads = TTLB_Db::table( 'leads' );
	$evts  = TTLB_Db::table( 'lead_events' );
	$like  = '%' . CC_RUN . '%';
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$evts} WHERE lead_id IN (SELECT id FROM {$leads} WHERE email_lower LIKE %s)", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names from TTLB_Db::table().
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$leads} WHERE email_lower LIKE %s", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
}

/**
 * True when a second connection can lock the row: no transaction of ours still holds it. The wp database user has no
 * PROCESS privilege, so information_schema.INNODB_TRX cannot be read; a leaked transaction that locked the row blocks
 * this query until the 1 s lock timeout.
 *
 * @param string $table Table name (from TTLB_Db::table()).
 * @param string $id    Row id.
 * @return bool
 */
function ttcc_row_lockable( string $table, string $id ): bool {
	list( $host, $port ) = array_pad( explode( ':', DB_HOST, 2 ), 2, null );
	$other = @new mysqli( $host, DB_USER, DB_PASSWORD, DB_NAME, null !== $port ? (int) $port : 3306 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
	if ( ! $other instanceof mysqli ) {
		throw new RuntimeException( 'second connection failed' );
	}
	$other->query( 'SET SESSION innodb_lock_wait_timeout = 1' );
	$stmt = $other->prepare( "SELECT id FROM {$table} WHERE id = ? FOR UPDATE" );
	$stmt->bind_param( 's', $id );
	$stmt->execute();
	$stmt->store_result();
	$errno = (int) $stmt->errno; // 1205 = lock wait timeout (held by a leaked transaction).
	$stmt->close();
	$other->rollback();
	$other->close();
	return 0 === $errno;
}

/**
 * Lead id by email for this run, or null.
 *
 * @param string $email Address.
 * @return string|null
 */
function ttcc_lead_id( string $email ): ?string {
	$rows = TTLB_Leads::list( array( 'q' => $email ) );
	return isset( $rows[0] ) ? (string) $rows[0]['id'] : null;
}

ttcc_cleanup();
TTLB_Db::maybe_upgrade();

$addr = static fn( string $local ): string => $local . '-' . CC_RUN . '@example.invalid';

echo '-- listener reporting contract (result->id / result->error)' . PHP_EOL;

$ok_result = new stdClass();
$ok_result->id = null;
do_action( 'ttlb_lead_event', 'contact.message', array( 'email' => $addr( 'ok' ), 'name' => 'Ok Lead', 'text' => 'Hello', 'result' => $ok_result ) );
$ok_id = ttcc_lead_id( $addr( 'ok' ) );
ttcc_check( null !== $ok_id && isset( $ok_result->id ) && $ok_result->id === $ok_id && is_string( $ok_result->id ), 'success: result->id is set to the lead id (string)' );
ttcc_check( ! isset( $ok_result->error ), 'success: result->error stays unset' );

$held_result = new stdClass();
$held_result->id = null;
do_action( 'ttlb_lead_event', 'chat.message', array( 'email' => $addr( 'held' ), 'text' => 'Only a message', 'result' => $held_result ) );
ttcc_check( null === ttcc_lead_id( $addr( 'held' ) ), 'held: a non-creating type for an unknown email creates no lead' );
ttcc_check( null === $held_result->id && ! isset( $held_result->error ), 'held: result->id stays null and error unset (not a failure)' );

$bad_result = new stdClass();
$bad_result->id = null;
do_action( 'ttlb_lead_event', 'contact.message', array( 'email' => 'not-an-email', 'text' => 'x', 'result' => $bad_result ) );
ttcc_check( true === ($bad_result->error ?? null), 'failure: result->error = true when the write fails' );
ttcc_check( null === $bad_result->id, 'failure: result->id stays unset (null)' );

$inj_result = new stdClass();
$inj_result->id = null;
TTLB_Leads::set_seams( static function (): int { throw new TypeError( 'injected' ); }, null );
do_action( 'ttlb_lead_event', 'contact.message', array( 'email' => $addr( 'inj' ), 'text' => 'Injected failure', 'result' => $inj_result ) );
TTLB_Leads::set_seams( null, null );
ttcc_check( true === ($inj_result->error ?? null) && null === $inj_result->id, 'injected failure (TypeError inside the write): error = true, id stays null' );
ttcc_check( null === ttcc_lead_id( $addr( 'inj' ) ), 'injected failure: no lead is left behind' );

$no_result = array( 'email' => $addr( 'plain' ), 'text' => 'no result object' );
do_action( 'ttlb_lead_event', 'contact.message', $no_result );
ttcc_check( null !== ttcc_lead_id( $addr( 'plain' ) ), 'without a result object the lead is still recorded' );

echo '-- rollback after an unexpected error inside a transaction' . PHP_EOL;

$lead = TTLB_Leads::create( array( 'name' => 'Rollback', 'email' => $addr( 'rb' ) ) );
$before = count( TTLB_Leads::get( $lead['id'] )['timeline'] );
$boom   = false;
TTLB_Leads::set_seams(
	static function () use ( &$boom ): int {
		if ( $boom ) {
			throw new TypeError( 'injected' );
		}
		return (int) floor( microtime( true ) * 1000 );
	},
	null
);
// Self-check of the probe: a lock held by an open transaction of this connection must be seen as not lockable.
global $wpdb;
$leads_t = TTLB_Db::table( 'leads' );
$wpdb->query( 'START TRANSACTION' );
$wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$leads_t} WHERE id = %s FOR UPDATE", $lead['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
ttcc_check( false === ttcc_row_lockable( $leads_t, $lead['id'] ), 'probe self-check: a row locked by an open transaction is not lockable' );
$wpdb->query( 'ROLLBACK' );
ttcc_check( true === ttcc_row_lockable( $leads_t, $lead['id'] ), 'probe self-check: after ROLLBACK the row is lockable again' );

$boom = true;
try {
	TTLB_Leads::add_note( $lead['id'], 'should not stay' );
	ttcc_check( false, 'the injected TypeError is raised inside the note transaction' );
} catch ( TypeError $e ) {
	ttcc_check( true, 'the injected TypeError is raised inside the note transaction' );
}
$boom = false;
TTLB_Leads::set_seams( null, null );
ttcc_check( true === ttcc_row_lockable( $leads_t, $lead['id'] ), 'no transaction is left holding the lead row after the TypeError' );
ttcc_check( $before === count( TTLB_Leads::get( $lead['id'] )['timeline'] ), 'the partial note was rolled back' );
$later = TTLB_Leads::add_note( $lead['id'], 'written after the failure' );
ttcc_check( $before + 1 === count( $later['timeline'] ), 'a later write on the same connection works' );

echo '-- refused writes are 500 internal_error and keep nothing' . PHP_EOL;

$tl       = TTLB_Leads::get( $lead['id'] )['timeline'];
$existing = $tl[0]['id'];
TTLB_Leads::set_seams( null, static fn() => $existing ); // the note's timeline id now collides with an existing row
try {
	TTLB_Leads::add_note( $lead['id'], 'collides' );
	ttcc_check( false, 'a refused timeline insert raises an error' );
} catch ( TTLB_Api_Error $e ) {
	ttcc_check( 500 === $e->status && 'internal_error' === $e->error_code, 'a refused timeline insert is a 500 internal_error' );
}
TTLB_Leads::set_seams( null, null );
ttcc_check( true === ttcc_row_lockable( $leads_t, $lead['id'] ), 'no transaction is left holding the lead row after the refused insert' );
ttcc_check( count( TTLB_Leads::get( $lead['id'] )['timeline'] ) === $before + 1, 'the refused note is not in the timeline' );

echo '-- transaction guards' . PHP_EOL;

// A nested begin is refused: a second START TRANSACTION would commit the first one implicitly.
$begin    = new ReflectionMethod( 'TTLB_Leads', 'begin' );
$commit   = new ReflectionMethod( 'TTLB_Leads', 'commit' );
$rollback = new ReflectionMethod( 'TTLB_Leads', 'rollback' );
$begin->invoke( null );
$nested = false;
try {
	$begin->invoke( null );
} catch ( RuntimeException $e ) {
	$nested = true;
}
ttcc_check( $nested, 'a nested begin is refused (it would commit the open transaction)' );
$rollback->invoke( null );
$reopened = true;
try {
	$begin->invoke( null );
	$commit->invoke( null );
} catch ( Throwable $e ) {
	$reopened = false;
}
ttcc_check( $reopened, 'after a rollback, begin and commit work again' );

// A COMMIT the server refuses is a failure: rolled back, 500, and the listener reports error with no id.
final class TTCC_Commit_Fail_Wpdb extends wpdb {
	public bool $fail_commit = false;

	public function query( $query ) { // phpcs:ignore WordPress.NamingConventions.ValidFunctionName.MethodNameInvalid -- wpdb signature.
		if ( $this->fail_commit && 'COMMIT' === $query ) {
			return false;
		}
		return parent::query( $query );
	}
}
$orig_wpdb = $GLOBALS['wpdb'];
$cf        = new TTCC_Commit_Fail_Wpdb( DB_USER, DB_PASSWORD, DB_NAME, DB_HOST );
$cf->set_prefix( $orig_wpdb->prefix );
$cf->fail_commit = true;
$GLOBALS['wpdb'] = $cf;
$commit_result   = new stdClass();
$commit_result->id = null;
$commit_addr     = $addr( 'commitfail' );
do_action( 'ttlb_lead_event', 'contact.message', array( 'email' => $commit_addr, 'text' => 'Refused commit', 'result' => $commit_result ) );
$cf->fail_commit = false;
$GLOBALS['wpdb'] = $orig_wpdb;
ttcc_check( true === ( $commit_result->error ?? null ) && null === $commit_result->id, 'a refused COMMIT: result->error = true and result->id stays unset' );
ttcc_check( null === ttcc_lead_id( $commit_addr ), 'a refused COMMIT leaves no lead behind' );
TTLB_Leads::set_seams( null, null );

ttcc_cleanup();
TTLB_Leads::set_seams( null, null );

echo PHP_EOL . 'RESULT: ' . TTCC::$pass . ' passed, ' . TTCC::$fail . ' failed' . PHP_EOL;
exit( TTCC::$fail > 0 ? 1 : 0 );
