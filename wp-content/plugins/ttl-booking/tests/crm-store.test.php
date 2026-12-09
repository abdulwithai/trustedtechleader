<?php
/**
 * CRM leads: port of booking-server/test/crm-store.test.mjs and crm-wiring.test.mjs (lead side) to WordPress.
 * Run:  bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/crm-store.test.php
 *
 * Touches only rows whose email ends in @example.invalid (removed before and after the run). Exit code 0 when all pass.
 *
 * @package TTLB
 */

defined( 'ABSPATH' ) || exit;

/** Run token: every address this run creates carries it, so cleanup and reads touch only this run's rows. */
$t_run = 't' . bin2hex( random_bytes( 6 ) );
// Constant, not a global: wp eval-file runs this file in a function scope, so functions cannot see $t_run.
define( 'TT_RUN', $t_run );

global $wpdb;

final class TT {
	public static int $pass = 0;
	public static int $fail = 0;
}

/**
 * @param bool   $ok    Result.
 * @param string $label What is checked.
 * @return void
 */
function t_check( bool $ok, string $label ): void {
	if ( $ok ) {
		++TT::$pass;
		echo 'PASS ' . $label . PHP_EOL;
	} else {
		++TT::$fail;
		echo 'FAIL ' . $label . PHP_EOL;
	}
}

/**
 * Runs $fn and checks it throws a TTLB_Api_Error with the status and code.
 *
 * @param callable    $fn     Code.
 * @param int         $status Expected HTTP status.
 * @param string|null $code   Expected code, or null for any.
 * @param string      $label  Label.
 * @return void
 */
function t_throws( callable $fn, int $status, ?string $code, string $label ): void {
	try {
		$fn();
	} catch ( TTLB_Api_Error $e ) {
		t_check( $e->status === $status && ( null === $code || $e->error_code === $code ), $label . ' (' . $e->status . ' ' . $e->error_code . ')' );
		return;
	} catch ( Throwable $e ) {
		t_check( false, $label . ' (threw ' . get_class( $e ) . ')' );
		return;
	}
	t_check( false, $label . ' (did not throw)' );
}

/**
 * Removes the test rows (and their timelines).
 *
 * @return void
 */
function t_cleanup(): void {
	global $wpdb;
	$leads  = TTLB_Db::table( 'leads' );
	$events = TTLB_Db::table( 'lead_events' );
	$wpdb->query( "DELETE FROM {$events} WHERE lead_id IN (SELECT id FROM {$leads} WHERE email_lower LIKE '%" . TT_RUN . "%')" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names from TTLB_Db::table().
	$wpdb->query( "DELETE FROM {$leads} WHERE email_lower LIKE '%" . TT_RUN . "%'" ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
}

// Deterministic clock and ids: every call advances the clock by one second.
$t_seq   = 0;
$t_clock = strtotime( '2026-12-01T10:00:00Z' ) * 1000;
TTLB_Leads::set_seams(
	static function () use ( &$t_clock ): int {
		$t_clock += 1000;
		return $t_clock;
	},
	static function () use ( $t_run, &$t_seq ): string {
		++$t_seq;
		return sprintf( '%s-%06d', $t_run, $t_seq );
	}
);
TTLB_Db::maybe_upgrade();
t_cleanup();

/**
 * Merges overrides over a base (array_merge: the override wins).
 *
 * @param array $base     Base.
 * @param array $override Overrides.
 * @return array
 */
function t_with( array $base, array $override ): array {
	return array_merge( $base, $override );
}

$ana = array( 'name' => 'Ana Ruiz', 'email' => 'Ana' . $t_run . '@Example.invalid', 'company' => 'Acme Co', 'tags' => array( 'hvac', 'Priority' ) );

echo '-- manual CRUD' . PHP_EOL;

$lead = TTLB_Leads::create( t_with( $ana, array( 'value' => '1200.456', 'nextFollowUp' => '2026-12-10', 'tags' => 'a, b, a , , B' ) ) );
t_check( 'Ana' . $t_run . '@Example.invalid' === $lead['email'] && 'ana' . $t_run . '@example.invalid' === $lead['emailLower'], 'create keeps the email case and stores the lower-case key' );
t_check( 'new' === $lead['status'] && 1200.46 === $lead['value'] && '2026-12-10' === $lead['nextFollowUp'], 'create: status new, value rounded to cents, date kept' );
t_check( array( 'a', 'b' ) === $lead['tags'], 'create: tags split on commas, duplicates dropped (case-insensitive)' );
t_check( 'created' === $lead['timeline'][0]['type'] && null === $lead['firstSource'], 'create writes a created entry and no source' );

t_throws( static fn() => TTLB_Leads::create( t_with( $ana, array( 'email' => 'ANA' . $t_run . '@example.invalid' ) ) ), 409, 'duplicate', 'create rejects a duplicate email (case-insensitive) with 409 duplicate' );
t_throws( static fn() => TTLB_Leads::create( array( 'email' => 'x' . $t_run . '@example.invalid' ) ), 400, 'invalid_input', 'create requires a name' );
t_throws( static fn() => TTLB_Leads::create( array( 'name' => 'X', 'email' => 'not-an-email' ) ), 400, 'invalid_input', 'create rejects a bad email' );
t_throws( static fn() => TTLB_Leads::create( t_with( $ana, array( 'email' => 'n1' . $t_run . '@example.invalid', 'status' => 'maybe' ) ) ), 400, 'invalid_input', 'create rejects an unknown status' );
t_throws( static fn() => TTLB_Leads::create( t_with( $ana, array( 'email' => 'n2' . $t_run . '@example.invalid', 'value' => -5 ) ) ), 400, 'invalid_input', 'create rejects a negative value' );
t_throws( static fn() => TTLB_Leads::create( t_with( $ana, array( 'email' => 'n3' . $t_run . '@example.invalid', 'nextFollowUp' => '2026-02-30' ) ) ), 400, 'invalid_input', 'create rejects an impossible date' );

$long = TTLB_Leads::create( array( 'name' => str_repeat( 'N', 500 ) . "\x07", 'email' => 'long' . $t_run . '@example.invalid', 'company' => str_repeat( 'C', 500 ) ) );
t_check( 200 === mb_strlen( $long['name'] ) && 200 === mb_strlen( $long['company'] ) && ! str_contains( $long['name'], "\x07" ), 'clamps name and company to 200 and strips control characters' );

$got = TTLB_Leads::get( $lead['id'] );
t_check( 1 === count( $got['timeline'] ), 'get returns the timeline' );
$got['name'] = 'mutated outside';
t_check( 'Ana Ruiz' === TTLB_Leads::get( $lead['id'] )['name'], 'get returns a copy (no shared state)' );
t_throws( static fn() => TTLB_Leads::get( 'missing-id' ), 404, 'not_found', 'get of an unknown id is 404' );

$up = TTLB_Leads::update( $lead['id'], array( 'status' => 'contacted', 'phone' => '555-0100', 'id' => 'hacked', 'timeline' => array(), 'emailLower' => 'evil' . $t_run . '@example.invalid' ) );
t_check( $up['id'] === $lead['id'] && 'contacted' === $up['status'] && '555-0100' === $up['phone'] && 'ana' . $t_run . '@example.invalid' === $up['emailLower'], 'update changes whitelisted fields only' );
t_check( array( 'created', 'status', 'edit' ) === array_column( $up['timeline'], 'type' ), 'update records status and edit entries' );
t_check( false !== strpos( $up['timeline'][1]['text'], 'from new to contacted' ), 'status entry says from and to' );
$same = TTLB_Leads::update( $lead['id'], array( 'status' => 'contacted', 'phone' => '555-0100' ) );
t_check( 3 === count( $same['timeline'] ), 'an unchanged patch adds nothing' );

$other = TTLB_Leads::create( array( 'name' => 'Bo', 'email' => 'bo' . $t_run . '@example.invalid' ) );
t_throws( static fn() => TTLB_Leads::update( $other['id'], array( 'email' => 'ana' . $t_run . '@example.invalid' ) ), 409, 'duplicate', 'update rejects an email used by another lead' );

$noted = TTLB_Leads::add_note( $lead['id'], "  Called, wants a demo.  " );
t_check( 'note' === $noted['timeline'][ count( $noted['timeline'] ) - 1 ]['type'] && 'Called, wants a demo.' === $noted['timeline'][ count( $noted['timeline'] ) - 1 ]['text'], 'addNote appends a trimmed note' );
t_throws( static fn() => TTLB_Leads::add_note( $lead['id'], '   ' ), 400, 'invalid_input', 'empty note is refused' );

TTLB_Leads::remove( $other['id'] );
t_throws( static fn() => TTLB_Leads::remove( $other['id'] ), 404, 'not_found', 'second remove is 404' );

$cap = TTLB_Leads::create( array( 'name' => 'Cap', 'email' => 'cap' . $t_run . '@example.invalid' ) );
for ( $i = 0; $i < TTLB_Leads::TIMELINE_MAX + 2; $i++ ) {
	TTLB_Leads::add_note( $cap['id'], 'note ' . $i );
}
$capped = TTLB_Leads::get( $cap['id'] );
t_check( TTLB_Leads::TIMELINE_MAX === count( $capped['timeline'] ), 'timeline is capped at 500 entries' );
t_check( 'note ' . ( TTLB_Leads::TIMELINE_MAX + 1 ) === $capped['timeline'][ count( $capped['timeline'] ) - 1 ]['text'], 'the newest entry is kept' );
t_check( ! in_array( 'created', array_column( $capped['timeline'], 'type' ), true ), 'the oldest entries (created) are dropped first' );

echo '-- list, filters and counts' . PHP_EOL;
TTLB_Leads::remove( $cap['id'] );
$a = TTLB_Leads::create( array( 'name' => 'Alpha Corp', 'email' => 'a' . $t_run . '@example.invalid', 'company' => 'Alpha', 'tags' => array( 'vip' ) ) );
$b = TTLB_Leads::create( array( 'name' => 'Beta', 'email' => 'b' . $t_run . '@example.invalid', 'company' => 'Gamma Ltd' ) );
TTLB_Leads::update( $a['id'], array( 'status' => 'won' ) );
$all = array_values( array_filter( TTLB_Leads::list(), static fn( $l ) => str_ends_with( $l['emailLower'], '' . $t_run . '@example.invalid' ) ) );
t_check( $all[0]['id'] === $a['id'], 'list: most recently updated first' );
t_check( ! array_key_exists( 'timeline', $all[0] ) && isset( $all[0]['lastActivityAt'] ), 'list: summaries have no timeline and have lastActivityAt' );
$ids = static fn( array $rows ) => array_map( static fn( $l ) => $l['id'], $rows );
t_check( array( $b['id'] ) === $ids( TTLB_Leads::list( array( 'q' => 'GAMMA' ) ) ), 'list: q matches company case-insensitively' );
t_check( array( $a['id'] ) === $ids( TTLB_Leads::list( array( 'q' => 'vip' ) ) ), 'list: q matches tags' );
t_check( array( $a['id'] ) === $ids( TTLB_Leads::list( array( 'status' => 'won' ) ) ), 'list: status filter' );
t_check( array( $a['id'] ) === $ids( TTLB_Leads::list( array( 'tag' => 'VIP' ) ) ), 'list: tag filter is case-insensitive' );
t_check( array( $a['id'], $b['id'] ) === $ids( array_values( array_filter( TTLB_Leads::list( array( 'sort' => 'name' ) ), static fn( $l ) => in_array( $l['id'], array( $a['id'], $b['id'] ), true ) ) ) ), 'list: sort by name (Alpha before Beta)' );
t_throws( static fn() => TTLB_Leads::list( array( 'status' => 'nope' ) ), 400, 'invalid_input', 'list: unknown status is refused' );
t_throws( static fn() => TTLB_Leads::list( array( 'sort' => 'nope' ) ), 400, 'invalid_input', 'list: unknown sort is refused' );
$counts = TTLB_Leads::counts();
t_check( $counts['won'] >= 1 && $counts['total'] === array_sum( array_intersect_key( $counts, array_flip( TTLB_Leads::STATUSES ) ) ), 'counts: total equals the sum of the statuses' );

echo '-- recordEvent and the listeners' . PHP_EOL;
$source = array( 'landing' => '/services/seo/', 'utm' => array( 'source' => 'newsletter' ), 'pages' => array( '/a/', '/b/' ) );
$new    = TTLB_Leads::record_event( array( 'email' => 'New' . $t_run . '@Example.invalid', 'name' => 'New Person', 'company' => 'Co', 'source' => $source, 'type' => 'booking.booked', 'text' => 'Booked discovery call' ) );
t_check( 'new' === $new['status'] && $source['landing'] === $new['firstSource']['landing'] && $source['landing'] === $new['lastSource']['landing'], 'recordEvent creates a lead with first and last source' );
t_check( array( 'created', 'booking.booked' ) === array_column( $new['timeline'], 'type' ), 'recordEvent: created then the event' );

$first = TTLB_Leads::record_event( array( 'email' => 'x' . $t_run . '@example.invalid', 'name' => 'Xavier', 'type' => 'contact.message', 'text' => 'hi', 'source' => $source ) );
TTLB_Leads::update( $first['id'], array( 'status' => 'won', 'company' => '' ) );
$second = TTLB_Leads::record_event( array( 'email' => 'X' . $t_run . '@example.invalid', 'name' => 'Other Name', 'company' => 'Filled Co', 'phone' => '555', 'type' => 'booking.rescheduled', 'text' => 'moved', 'source' => array( 'utm' => array( 'source' => 'later' ) ) ) );
t_check( $second['id'] === $first['id'], 'recordEvent upserts by email (same lead)' );
t_check( 'Xavier' === $second['name'] && 'Filled Co' === $second['company'] && '555' === $second['phone'], 'recordEvent fills only empty fields' );
t_check( 'won' === $second['status'], 'recordEvent never changes the status' );
t_check( $source['landing'] === $second['firstSource']['landing'] && 'later' === $second['lastSource']['utm']['source'], 'firstSource kept, lastSource updated' );
t_check( 'booking.rescheduled' === $second['timeline'][ count( $second['timeline'] ) - 1 ]['type'], 'recordEvent appends the event' );

$big = TTLB_Leads::record_event( array( 'email' => 'big' . $t_run . '@example.invalid', 'source' => array( 'blob' => str_repeat( 'x', 3000 ) ), 'type' => 'contact.message', 'text' => 'n' ) );
t_check( null === $big['firstSource'] && null === $big['lastSource'], 'a source over 2 KB is dropped without failing' );

t_throws( static fn() => TTLB_Leads::record_event( array( 'email' => 'a' . $t_run . '@example.invalid', 'type' => 'bogus' ) ), 400, 'invalid_input', 'unknown timeline type is refused' );
t_throws( static fn() => TTLB_Leads::record_event( array( 'email' => 'nope', 'type' => 'note' ) ), 400, 'invalid_input', 'invalid email is refused' );

$small = TTLB_Leads::record_event( array( 'email' => 'd' . $t_run . '@example.invalid', 'type' => 'booking.booked', 'text' => 't', 'data' => array( 'startMs' => 1, 'timezone' => 'Europe/London' ) ) );
t_check( array( 'startMs' => 1, 'timezone' => 'Europe/London' ) === $small['timeline'][ count( $small['timeline'] ) - 1 ]['data'], 'small event data is kept' );
$huge = TTLB_Leads::record_event( array( 'email' => 'd' . $t_run . '@example.invalid', 'type' => 'note', 'text' => 't', 'data' => array( 'blob' => str_repeat( 'y', 4000 ) ) ) );
t_check( ! array_key_exists( 'data', $huge['timeline'][ count( $huge['timeline'] ) - 1 ] ), 'event data over 2 KB is dropped' );

t_check( null === TTLB_Leads::record_event( array( 'email' => 'gone' . $t_run . '@example.invalid', 'type' => 'booking.cancelled', 'text' => 'Cancelled' ) ), 'cancelled for an unknown email records nothing (null)' );
t_check( null === TTLB_Leads::record_event( array( 'email' => 'gone' . $t_run . '@example.invalid', 'type' => 'booking.rescheduled', 'text' => 'Moved' ) ), 'rescheduled for an unknown email records nothing (null)' );
t_check( null === TTLB_Leads::record_event( array( 'email' => 'gone' . $t_run . '@example.invalid', 'type' => 'note', 'text' => 'n' ) ), 'a note for an unknown email records nothing (null)' );
$del = TTLB_Leads::record_event( array( 'email' => 'del' . $t_run . '@example.invalid', 'type' => 'booking.booked', 'text' => 'Booked' ) );
TTLB_Leads::remove( $del['id'] );
t_check( null === TTLB_Leads::record_event( array( 'email' => 'del' . $t_run . '@example.invalid', 'type' => 'booking.cancelled', 'text' => 'Cancelled' ) ), 'a deleted lead stays deleted when its booking is cancelled' );
t_check( 'created' === TTLB_Leads::record_event( array( 'email' => 'nb' . $t_run . '@example.invalid', 'type' => 'booking.booked', 'text' => 'Booked' ) )['timeline'][0]['type'], 'booking.booked creates a lead for a new email' );
t_check( 'created' === TTLB_Leads::record_event( array( 'email' => 'nc' . $t_run . '@example.invalid', 'type' => 'contact.message', 'text' => 'Hi' ) )['timeline'][0]['type'], 'contact.message creates a lead for a new email' );
t_check( 'booking.cancelled' === TTLB_Leads::record_event( array( 'email' => 'nb' . $t_run . '@example.invalid', 'type' => 'booking.cancelled', 'text' => 'Cancelled' ) )['timeline'][2]['type'], 'cancelled appends to an existing lead' );

// Listeners: the actions other modules fire.
do_action( 'ttlb_lead_event', 'chat.started', array( 'email' => 'act' . $t_run . '@example.invalid', 'name' => 'Act Ion', 'text' => 'Hello there' ) );
$via_action = TTLB_Leads::list( array( 'q' => 'act' . $t_run . '@example.invalid' ) );
t_check( 1 === count( $via_action ) && 'Act Ion' === $via_action[0]['name'], 'ttlb_lead_event creates a lead through the listener' );

echo '-- CSV' . PHP_EOL;
TTLB_Leads::create( array( 'name' => '=HYPERLINK("http://x")', 'email' => 'csv' . $t_run . '@example.invalid', 'company' => "Acme, \"Quoted\"\nLine", 'tags' => array( '+1', 'ok' ), 'value' => 10 ) );
TTLB_Leads::create( array( 'name' => '@cmd', 'email' => 'at' . $t_run . '@example.invalid', 'website' => '-2+3' ) );
$csv   = TTLB_Leads::to_csv();
$lines = explode( "\r\n", $csv );
t_check( 'id,name,email,phone,company,website,status,tags,value,nextFollowUp,firstSource,lastSource,createdAt,updatedAt,lastActivityAt' === $lines[0], 'CSV header is the Node header' );
t_check( false !== strpos( $csv, '"\'=HYPERLINK(""http://x"")"' ), 'formula name is quoted and prefixed with an apostrophe' );
t_check( false !== strpos( $csv, '"Acme, ""Quoted"" Line"' ), 'commas and quotes are quoted; the company line break is collapsed' );
t_check( false !== strpos( $csv, "'+1; ok" ), 'tags starting with a formula sign are neutralised' );
t_check( false !== strpos( $csv, ",'@cmd," ), '@ at the start is neutralised' );
t_check( false !== strpos( $csv, ",'-2+3," ), '- at the start is neutralised' );
t_check( str_ends_with( $csv, "\r\n" ), 'CSV ends with CRLF' );
$phone = TTLB_Leads::create( array( 'name' => '=1+1', 'email' => 'phone' . $t_run . '@example.invalid', 'phone' => '+1 555 0100', 'company' => '(555) 010-0100' ) );
$prow  = explode( "\r\n", TTLB_Leads::to_csv() );
$hit   = null;
foreach ( $prow as $line ) {
	if ( false !== strpos( $line, 'phone' . $t_run . '@example.invalid' ) ) {
		$hit = $line;
	}
}
t_check( null !== $hit && false !== strpos( $hit, ',+1 555 0100,' ) && false !== strpos( $hit, ',(555) 010-0100,' ), 'phone-style numbers are not prefixed' );
t_check( null !== $hit && 1 === preg_match( "/^[^,]*,'=1\\+1,/", $hit ), 'formula name in the same row is still prefixed' );

echo '-- attribution and source rules' . PHP_EOL;
t_check( null === TTLB_Leads::normalize_source( array() ), 'an empty source is null' );
$norm = TTLB_Leads::normalize_source( array( 'landing' => " /x/\n  y ", 'clickId' => 'nope', 'utm' => array( 'source' => 'g' ), 'pages' => array_fill( 0, 12, '/p/' ) ) );
t_check( '/x/ y' === $norm['landing'] && '' === $norm['clickId'] && 10 === count( $norm['pages'] ) && 'g' === $norm['utm']['source'], 'source: text collapsed, unknown click id dropped, pages capped at 10' );

// Clean up the test rows.
t_cleanup();

echo PHP_EOL . "crm-store: " . TT::$pass . " passed, " . TT::$fail . " failed" . PHP_EOL;
echo 'RESULT: ' . TT::$pass . ' passed, ' . TT::$fail . ' failed' . PHP_EOL;
exit( TT::$fail > 0 ? 1 : 0 );
