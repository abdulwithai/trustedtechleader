<?php
/**
 * Lead import engine tests: parsing (BOM, UTF-16, Windows-1252, delimiters, quoting, embedded line breaks), column mapping,
 * row checks and dropped-field warnings, duplicates (in the file, folded, and against existing leads), fill mode (never
 * overwrites, one note per job), limits, the cap, a dry run that equals a real run, the forms rule for the rejected-rows
 * file, batch resume after a failure in the middle of a batch, replays, atomicity (a failing lead or event insert rolls
 * back), the per-user lock (released after a failed batch), and no mail sent.
 * Run:  bash wordpress/bin/wp.sh eval-file /var/www/html/wp-content/plugins/ttl-booking/tests/lead-import.test.php
 *
 * Every address uses a per-run token on example.invalid. Cleanup removes only this run's leads and events. The
 * ttlb_mail_capture and ttlb_mail_outbox options are saved as raw rows and restored exactly. Ends with
 * "RESULT: N passed, M failed". Exit code 1 when any check fails.
 *
 * @package TTLB
 */

defined( 'ABSPATH' ) || exit;

final class TTLI {
	public static int $pass = 0;
	public static int $fail = 0;
}

/**
 * @param bool   $ok    Result.
 * @param string $label What is checked.
 * @return void
 */
function ttli_check( bool $ok, string $label ): void {
	if ( $ok ) {
		++TTLI::$pass;
		echo 'PASS ' . $label . PHP_EOL;
	} else {
		++TTLI::$fail;
		echo 'FAIL ' . $label . PHP_EOL;
	}
}

/**
 * Message of a TTLB_Api_Error (or any throwable) raised by $fn, or null when nothing was thrown.
 *
 * @param callable $fn Work.
 * @return array{code: string, message: string}|null
 */
function ttli_thrown( callable $fn ): ?array {
	try {
		$fn();
	} catch ( TTLB_Api_Error $e ) {
		return array( 'code' => (string) $e->error_code, 'message' => (string) $e->getMessage() );
	} catch ( Throwable $e ) {
		return array( 'code' => get_class( $e ), 'message' => $e->getMessage() );
	}
	return null;
}

// Constant, not a global: wp eval-file runs this file in a function scope.
define( 'LI_RUN', 'i' . bin2hex( random_bytes( 5 ) ) );

/**
 * Raw wp_options row, so it can be restored exactly (absent stays absent).
 *
 * @param string $name Option name.
 * @return array|null
 */
function ttli_raw_option( string $name ): ?array {
	global $wpdb;
	$row = $wpdb->get_row( $wpdb->prepare( "SELECT option_value, autoload FROM {$wpdb->options} WHERE option_name = %s", $name ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from $wpdb.
	return is_array( $row ) ? $row : null;
}

/**
 * Restores a raw option row saved by ttli_raw_option().
 *
 * @param string     $name Option name.
 * @param array|null $row  Saved row, or null when the option was absent.
 * @return void
 */
function ttli_restore_option( string $name, ?array $row ): void {
	global $wpdb;
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s", $name ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	if ( null !== $row ) {
		$wpdb->insert( $wpdb->options, array( 'option_name' => $name, 'option_value' => $row['option_value'], 'autoload' => $row['autoload'] ) );
	}
	wp_cache_delete( $name, 'options' );
	wp_cache_delete( 'alloptions', 'options' );
}

/**
 * Removes this run's leads and their events.
 *
 * @return void
 */
function ttli_cleanup(): void {
	global $wpdb;
	$like  = '%' . $wpdb->esc_like( LI_RUN ) . '%';
	$leads = TTLB_Db::table( 'leads' );
	$evts  = TTLB_Db::table( 'lead_events' );
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$evts} WHERE lead_id IN (SELECT id FROM {$leads} WHERE email_lower LIKE %s)", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$leads} WHERE email_lower LIKE %s", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
}

/**
 * Number of this run's leads in the table.
 *
 * @return int
 */
function ttli_count(): int {
	global $wpdb;
	$like = '%' . $wpdb->esc_like( LI_RUN ) . '%';
	return (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE email_lower LIKE %s', $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
}

/**
 * Lead (with timeline) for an address of this run, or null.
 *
 * @param string $email Address.
 * @return array|null
 */
function ttli_lead( string $email ): ?array {
	global $wpdb;
	$id = (string) $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE email_lower = %s', strtolower( $email ) ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	return '' === $id ? null : TTLB_Leads::get( $id );
}

/**
 * Writable wpdb that can refuse, for this run only, the INSERT of a lead (fail_insert) or of a timeline event (fail_events).
 */
final class TTLI_Insert_Fail_Wpdb extends wpdb {
	public bool $fail_insert = false;
	public bool $fail_events = false;

	public function query( $query ) { // phpcs:ignore WordPress.NamingConventions.ValidFunctionName.MethodNameInvalid -- wpdb signature.
		if ( is_string( $query ) && 0 === strpos( ltrim( $query ), 'INSERT INTO' ) ) {
			if ( $this->fail_insert && false !== strpos( $query, '.invalid' ) && false !== strpos( $query, LI_RUN ) && false !== strpos( $query, TTLB_Db::table( 'leads' ) ) ) {
				return false;
			}
			if ( $this->fail_events && false !== strpos( $query, TTLB_Db::table( 'lead_events' ) ) ) {
				return false;
			}
		}
		return parent::query( $query );
	}
}

/* ------------------------------------------------------------------ setup */

$cap_row    = ttli_raw_option( 'ttlb_mail_capture' );
$outbox_row = ttli_raw_option( 'ttlb_mail_outbox' );
ttli_cleanup();

$mail_calls = 0;
$count_mail = static function ( $args ) use ( &$mail_calls ) {
	++$mail_calls;
	return $args;
};
add_filter( 'pre_wp_mail', $count_mail, 1, 1 );
update_option( 'ttlb_mail_capture', 1, false );
delete_option( 'ttlb_mail_outbox' );

/* ------------------------------------------------------------------ parsing */

$bom_csv = "\xEF\xBB\xBF" . "Email,Name\r\nbom-" . LI_RUN . "@example.invalid,BOM Person\r\n";
$p       = TTLB_Lead_Import::parse( $bom_csv );
ttli_check( array( 'Email', 'Name' ) === $p['header'] && ',' === $p['delimiter'], 'parse: BOM stripped, comma detected, CRLF handled' );
ttli_check( 'BOM Person' === $p['rows'][0][1], 'parse: first data row read after BOM' );

$semi = TTLB_Lead_Import::parse( "E-mail;Full Name;Notes\nsemi-" . LI_RUN . "@example.invalid;\"Q, Name\";\"x\"\n" );
ttli_check( ';' === $semi['delimiter'] && 'Q, Name' === $semi['rows'][0][1], 'parse: semicolon delimiter, comma inside quotes kept' );

$tab = TTLB_Lead_Import::parse( "email\tname\ntab-" . LI_RUN . "@example.invalid\tTab Person\n" );
ttli_check( "\t" === $tab['delimiter'], 'parse: tab delimiter detected' );

$multi = TTLB_Lead_Import::parse( "email,note\nml-" . LI_RUN . "@example.invalid,\"first line\nsecond \"\"quoted\"\" line\"\n" );
ttli_check( "first line\nsecond \"quoted\" line" === $multi['rows'][0][1], 'parse: quoted embedded newline and doubled quotes' );

$threw = ttli_thrown( static fn() => TTLB_Lead_Import::parse( "email,note\nx@example.invalid,\"never closed\n" ) );
ttli_check( null !== $threw && 'invalid_input' === $threw['code'], 'parse: unclosed quote refused (invalid_input), comma file' );

$threw = ttli_thrown( static fn() => TTLB_Lead_Import::parse( "email\nx\xC3\n" ) );
ttli_check( null !== $threw && 'invalid_input' === $threw['code'], 'parse: non-UTF-8 refused' );

$threw = ttli_thrown( static fn() => TTLB_Lead_Import::parse( "  \n \n" ) );
ttli_check( null !== $threw, 'parse: empty file refused' );

$sep = TTLB_Lead_Import::parse( "sep=;\nemail;name\nsepx-" . LI_RUN . "@example.invalid;Ada, Lovelace\n" );
ttli_check( ';' === $sep['delimiter'] && array( 'email', 'name' ) === $sep['header'] && 'Ada, Lovelace' === $sep['rows'][0][1], 'parse: Excel sep=; first line honoured' );

$sp = TTLB_Lead_Import::parse( "email,name\nsp-" . LI_RUN . "@example.invalid,  \"Ada, Lovelace\"\n" );
ttli_check( 'Ada, Lovelace' === $sp['rows'][0][1], 'parse: blanks before a quote still open a quoted cell' );

$stray = TTLB_Lead_Import::parse( "Email;Name;Notes\nst1-" . LI_RUN . "@example.invalid;Ada;hello, there\nst2-" . LI_RUN . "@example.invalid;Bo;plain\n" );
ttli_check( ';' === $stray['delimiter'] && 3 === count( $stray['header'] ), 'parse: semicolon file with a comma in a plain cell keeps semicolons' );

$cp_bytes = "Email,Name\r\ncp-" . LI_RUN . "@example.invalid,Jos\xE9 Example\r\n";
$threw    = ttli_thrown( static fn() => TTLB_Lead_Import::parse( $cp_bytes ) );
ttli_check( null !== $threw && 'invalid_input' === $threw['code'] && false !== strpos( $threw['message'], 'Save As' ) && false !== strpos( $threw['message'], 'CSV UTF-8' ), 'encoding: Windows-1252 file refused with the Excel fix' );
$cp = TTLB_Lead_Import::parse( $cp_bytes, true );
ttli_check( "Jos\xC3\xA9 Example" === $cp['rows'][0][1], 'encoding: Windows-1252 file with the checkbox converted (accented name kept)' );

$u16 = "\xFF\xFE" . mb_convert_encoding( "Email,Name\r\nu16-" . LI_RUN . "@example.invalid,Ute One\r\n", 'UTF-16LE', 'UTF-8' );
$u16p = TTLB_Lead_Import::parse( $u16 );
ttli_check( array( 'Email', 'Name' ) === $u16p['header'] && 'Ute One' === $u16p['rows'][0][1], 'encoding: UTF-16 with byte order mark converted' );

/* ------------------------------------------------------------------ limits */

$lines = "email,name\n";
for ( $i = 0; $i < TTLB_Lead_Import::MAX_ROWS + 1; $i++ ) {
	$lines .= 'r' . $i . '@example.invalid,N' . "\n";
}
$threw = ttli_thrown( static fn() => TTLB_Lead_Import::parse( $lines ) );
ttli_check( null !== $threw && 'too_many_rows' === $threw['code'], 'limits: 5001 data rows refused (too_many_rows)' );

$threw = ttli_thrown( static fn() => TTLB_Lead_Import::parse( str_repeat( 'a', TTLB_Lead_Import::MAX_BYTES + 1 ) ) );
ttli_check( null !== $threw && 'invalid_input' === $threw['code'], 'limits: file over 5 MB refused' );

$threw = ttli_thrown( static fn() => TTLB_Lead_Import::read_file( '/no/such/file-' . LI_RUN . '.csv' ) );
ttli_check( null !== $threw && 'invalid_input' === $threw['code'], 'read_file: missing path refused' );

/* ------------------------------------------------------------------ mapping */

$auto = TTLB_Lead_Import::auto_map( array( 'E-Mail Address', 'Full Name', 'Organisation', 'Phone Number', 'Lead Status', 'Labels', 'Deal Value', 'Follow Up Date', 'Comments', 'Lead Source', 'UTM Source' ) );
ttli_check( 0 === $auto['email'] && 1 === $auto['name'] && 2 === $auto['company'], 'map: email, full name and organisation synonyms (case-insensitive)' );
ttli_check( 3 === $auto['phone'] && 4 === $auto['status'] && 5 === $auto['tags'] && 6 === $auto['value'], 'map: phone, status, tags, value synonyms' );
ttli_check( 7 === $auto['next_follow_up'] && 8 === $auto['note'] && 9 === $auto['source'] && 10 === $auto['utm_source'], 'map: follow-up, note, source, utm_source synonyms' );

$threw = ttli_thrown( static fn() => TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( array( 'Name' ) ), array(), array( 'Name' ) ) );
ttli_check( null !== $threw && 'invalid_input' === $threw['code'], 'map: email column required' );

$chosen = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( array( 'Mail', 'Name' ) ), array( 'name' => null, 'email' => 0 ), array( 'Mail', 'Name' ) );
ttli_check( null === $chosen['name'] && 0 === $chosen['email'], 'map: per-field override and ignore' );

/* ------------------------------------------------------------------ options */

$opt = TTLB_Lead_Import::options( array( 'duplicates' => 'skip', 'status' => '', 'tag' => ' spring ' ) );
ttli_check( 'new' === $opt['status'] && 'skip' === $opt['duplicates'] && 'spring' === $opt['tag'], 'options: status defaults to new, tag trimmed' );
$threw = ttli_thrown( static fn() => TTLB_Lead_Import::options( array( 'duplicates' => 'overwrite' ) ) );
ttli_check( null !== $threw, 'options: unknown duplicates mode refused' );

/* ------------------------------------------------------------------ values and dates */

ttli_check( 1200.0 === TTLB_Lead_Import::money( '$1,200' ) && 1500.0 === TTLB_Lead_Import::money( '1,500' ), 'money: $1,200 and 1,500 accepted (currency and thousands separators stripped)' );
ttli_check( 1200.5 === TTLB_Lead_Import::money( '1.200,50' ) && 1200.5 === TTLB_Lead_Import::money( '1200.5' ), 'money: 1.200,50 and 1200.5 accepted' );
ttli_check( null !== ttli_thrown( static fn() => TTLB_Lead_Import::money( 'abc' ) ), 'money: text refused' );
ttli_check( '2027-02-13' === TTLB_Lead_Import::follow_up( '13/02/2027' ) && '2027-12-31' === TTLB_Lead_Import::follow_up( '12/31/2027' ), 'dates: dd/mm and mm/dd accepted only when one part is above 12' );
ttli_check( null !== ttli_thrown( static fn() => TTLB_Lead_Import::follow_up( '02/03/2027' ) ), 'dates: ambiguous 02/03/2027 refused' );
ttli_check( '2027-02-01' === TTLB_Lead_Import::follow_up( '2027-02-01' ), 'dates: ISO yyyy-mm-dd accepted' );

/* ------------------------------------------------------------------ dry run equals real run */

$fixture = "Email;Full Name;Company;Tags;Deal value;Next follow up;Notes;Source\n"
	. 'ok1-' . LI_RUN . "@example.invalid;Ada Lovelace;Analytical;vip|warm;1200;2027-02-01;met at expo;webinar\n"
	. 'OK1-' . LI_RUN . "@EXAMPLE.invalid;Ada Again;;;;;;\n"
	. 'bad-' . LI_RUN . ";No At;;;;;;\n"
	. ";Missing Email;;;;;;\n"
	. 'badval-' . LI_RUN . "@example.invalid;Bad Value;;;abc;;;\n"
	. 'ok2-' . LI_RUN . "@example.invalid;;;;;;;\n"
	. 'ok3-' . LI_RUN . "@example.invalid;Grace Hopper;;;;;;\n"
	. ";;;;;;;\n";
$parsed  = TTLB_Lead_Import::parse( $fixture );
$map     = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $parsed['header'] ), array(), $parsed['header'] );
$opt     = TTLB_Lead_Import::options( array( 'tag' => 'batch-' . LI_RUN ) );

$seen_dry = array();
$dry      = TTLB_Lead_Import::run( $parsed, $map, $opt, $seen_dry, true, 0, count( $parsed['rows'] ) );
ttli_check( 0 === ttli_count(), 'dry run: no leads written' );

$seen_real = array();
$real      = TTLB_Lead_Import::run( $parsed, $map, $opt, $seen_real, false, 0, count( $parsed['rows'] ) );
$dc        = $dry['counts'];
$rc        = $real['counts'];
$same      = $dc['rows'] === $rc['rows'] && $dc['created'] === $rc['created'] && $dc['updated'] === $rc['updated']
	&& $dc['duplicate'] === $rc['duplicate'] && $dc['invalid'] === $rc['invalid'] && $dc['failed'] === $rc['failed']
	&& $dc['blank'] === $rc['blank'] && $dc['reasons'] === $rc['reasons'] && $dc['warnings'] === $rc['warnings'];
ttli_check( $same, 'dry run counts equal the real run counts' );
// The row with a bad value is imported (the value is dropped with a warning), so four leads are new.
ttli_check( 4 === $rc['created'] && 1 === $rc['duplicate'] && 1 === $rc['blank'], 'real run: 4 created (bad value row kept), in-file duplicate skipped, blank row ignored' );
ttli_check( 1 === ( $rc['reasons']['invalid_email'] ?? 0 ) && 1 === ( $rc['reasons']['missing_email'] ?? 0 ) && 2 === $rc['invalid'], 'reasons: invalid_email and missing_email each counted once' );
ttli_check( 1 === ( $rc['warnings']['invalid_value_dropped'] ?? 0 ), 'warnings: the bad value is counted as a dropped field, not a rejected row' );
ttli_check( 2 === count( $real['rejected'] ) && 'invalid_email' === end( $real['rejected'][0] ) && 'missing_email' === end( $real['rejected'][1] ), 'rejected rows: original cells plus reason' );
ttli_check( 4 === ttli_count(), 'real run: four leads stored' );
ttli_check( 'Ada Lovelace' === ( ttli_lead( 'ok1-' . LI_RUN . '@example.invalid' )['name'] ?? '' ), 'real run: name from column' );

$ada = ttli_lead( 'ok1-' . LI_RUN . '@example.invalid' );
ttli_check( in_array( 'batch-' . LI_RUN, $ada['tags'], true ) && in_array( 'vip', $ada['tags'], true ) && in_array( 'warm', $ada['tags'], true ), 'tags: split on | and tag option added' );
ttli_check( 'import' === ( $ada['firstSource']['from'] ?? '' ), 'source: firstSource stores from=import' );
ttli_check( 'Ada Lovelace' === $ada['name'] && 'Analytical' === $ada['company'] && '1200' === (string) $ada['value'], 'row: name, company and value stored' );
$ada_tag = TTLB_Lead_Import::job_tag( (string) $opt['marker'] );
ttli_check( 'created' === ( $ada['timeline'][0]['type'] ?? '' ) && 0 === strpos( (string) ( $ada['timeline'][0]['text'] ?? '' ), 'Imported from a CSV file' ) && false !== strpos( (string) $ada['timeline'][0]['text'], '(import ' . $ada_tag . ')' ), 'timeline: created entry with import text and the job marker' );

$grace = ttli_lead( 'ok3-' . LI_RUN . '@example.invalid' );
ttli_check( 'Grace Hopper' === $grace['name'] && 'new' === $grace['status'], 'name: from column; default status new' );
$ghost = ttli_lead( 'ok2-' . LI_RUN . '@example.invalid' );
ttli_check( is_array( $ghost ) && 'ok2-' . LI_RUN . '@example.invalid' === $ghost['name'], 'name: falls back to the email when blank' );
$badval = ttli_lead( 'badval-' . LI_RUN . '@example.invalid' );
ttli_check( is_array( $badval ) && null === $badval['value'] && 'Bad Value' === $badval['name'], 'row: bad value dropped, the lead itself is imported' );

/* ------------------------------------------------------------------ replay with the same job marker */

$seen_replay = array();
$replay      = TTLB_Lead_Import::run( $parsed, $map, $opt, $seen_replay, false, 0, count( $parsed['rows'] ) );
ttli_check( 4 === $replay['counts']['created'] && 0 === $replay['counts']['updated'] && 1 === $replay['counts']['duplicate'] && 4 === ttli_count(), 'replay with the same job: its own leads counted as created, nothing new written' );

/* ------------------------------------------------------------------ re-run with a new import: duplicates against existing leads */

$opt_new     = TTLB_Lead_Import::options( array() );
$seen_again  = array();
$again       = TTLB_Lead_Import::run( $parsed, $map, $opt_new, $seen_again, true, 0, count( $parsed['rows'] ) );
ttli_check( 5 === $again['counts']['duplicate'] && 0 === $again['counts']['created'] && 2 === $again['counts']['invalid'], 'dry run of a new import: existing and in-file addresses are duplicates, nothing new' );

$fill_fixture = "email,phone,company,status,note\n"
	. 'ok1-' . LI_RUN . "@example.invalid,+1 555 0199,Filled Co,won,follow-up note\n";
$fill_parsed  = TTLB_Lead_Import::parse( $fill_fixture );
$fill_map     = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $fill_parsed['header'] ), array(), $fill_parsed['header'] );
$fill_opt     = TTLB_Lead_Import::options( array( 'duplicates' => 'fill' ) );
$seen_fill    = array();
$filled       = TTLB_Lead_Import::run( $fill_parsed, $fill_map, $fill_opt, $seen_fill, false, 0, 1 );
$after        = ttli_lead( 'ok1-' . LI_RUN . '@example.invalid' );
$fill_tag     = TTLB_Lead_Import::job_tag( (string) $fill_opt['marker'] );
ttli_check( 1 === $filled['counts']['updated'], 'fill: existing lead counted as updated' );
ttli_check( '+1 555 0199' === $after['phone'], 'fill: empty field (phone) filled' );
ttli_check( 'Analytical' === $after['company'], 'fill: never overwrites a value that is already set' );
ttli_check( 'new' === $after['status'], 'fill: status never changed' );
$notes = array_filter( (array) $after['timeline'], static fn( $e ) => 'note' === ( $e['type'] ?? '' ) && false !== strpos( (string) ( $e['text'] ?? '' ), 'follow-up note' ) );
ttli_check( 1 === count( $notes ) && 'Import ' . $fill_tag . ': follow-up note' === array_values( $notes )[0]['text'], 'fill: one marked note added to the timeline' );

$seen_fill2 = array(); // a replayed batch starts with the same (empty) in-file state as the first attempt
$fill_again = TTLB_Lead_Import::run( $fill_parsed, $fill_map, $fill_opt, $seen_fill2, false, 0, 1 );
$after2     = ttli_lead( 'ok1-' . LI_RUN . '@example.invalid' );
$notes2     = array_filter( (array) $after2['timeline'], static fn( $e ) => 'note' === ( $e['type'] ?? '' ) && false !== strpos( (string) ( $e['text'] ?? '' ), 'follow-up note' ) );
ttli_check( 1 === $fill_again['counts']['updated'] && 1 === count( $notes2 ), 'fill replay: no second note for the same job' );

/* ------------------------------------------------------------------ folded duplicates: dry run equals real run */

$fold_csv = "email,name\njosé-" . LI_RUN . "@example.invalid,Accent One\njose-" . LI_RUN . "@example.invalid,Accent Two\n";
$fold_p   = TTLB_Lead_Import::parse( $fold_csv );
$fold_m   = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $fold_p['header'] ), array(), $fold_p['header'] );
$fold_o   = TTLB_Lead_Import::options( array() );
$seen_f1  = array();
$seen_f2  = array();
$fd       =TTLB_Lead_Import::run( $fold_p, $fold_m, $fold_o, $seen_f1, true, 0, 2 );
$fr       = TTLB_Lead_Import::run( $fold_p, $fold_m, $fold_o, $seen_f2, false, 0, 2 );
ttli_check( 1 === $fr['counts']['created'] && 1 === $fr['counts']['duplicate'] && $fd['counts']['created'] === $fr['counts']['created'] && $fd['counts']['duplicate'] === $fr['counts']['duplicate'], 'fold: josé and jose are one address, dry run equals real run' );

/* ------------------------------------------------------------------ warnings and clipping */

$long     = str_repeat( 'N', 250 );
$warn_csv = "email,name,value,next follow up,company\n"
	. 'wa-' . LI_RUN . "@example.invalid,{$long},\"\$1,200\",02/03/2027,Co\n"
	. 'wb-' . LI_RUN . "@example.invalid,Wb,abc,2027-02-01,\n";
$warn_p   = TTLB_Lead_Import::parse( $warn_csv );
$warn_m   = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $warn_p['header'] ), array(), $warn_p['header'] );
$seen_w   = array();
$warn_r   = TTLB_Lead_Import::run( $warn_p, $warn_m, TTLB_Lead_Import::options( array() ), $seen_w, false, 0, 2 );
ttli_check( 2 === $warn_r['counts']['created'] && 0 === $warn_r['counts']['invalid'], 'warnings: rows with dropped fields are still imported' );
ttli_check( 1 === ( $warn_r['counts']['warnings']['values_clipped'] ?? 0 ) && 1 === ( $warn_r['counts']['warnings']['invalid_follow_up_dropped'] ?? 0 ) && 1 === ( $warn_r['counts']['warnings']['invalid_value_dropped'] ?? 0 ), 'warnings: clipped name, ambiguous date and bad value each counted once' );
$wa = ttli_lead( 'wa-' . LI_RUN . '@example.invalid' );
ttli_check( is_array( $wa ) && 200 === mb_strlen( (string) $wa['name'] ) && 1200.0 === (float) $wa['value'] && null === $wa['nextFollowUp'], 'warnings: name shortened to 200, value 1,200 kept, ambiguous date dropped' );

/* ------------------------------------------------------------------ short and wide rows; rejected rows never wider than the header */

$wide_p = TTLB_Lead_Import::parse( "email,name\nnotmail-" . LI_RUN . ",Wide,extra1,extra2\n" );
$wide_m = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $wide_p['header'] ), array(), $wide_p['header'] );
$seen_wide = array();
$wide_r = TTLB_Lead_Import::run( $wide_p, $wide_m, TTLB_Lead_Import::options( array() ), $seen_wide, false, 0, 1 );
ttli_check( array( 'notmail-' . LI_RUN, 'Wide', 'invalid_email' ) === $wide_r['rejected'][0], 'rejected rows: cells wider than the header are cut to the header width' );

/* ------------------------------------------------------------------ forms rule for the rejected-rows file */

ttli_check( "'=x" === TTLB_Csv::cell( '=x', true ) && "'+x" === TTLB_Csv::cell( '+x', true ) && "'-x" === TTLB_Csv::cell( '-x', true ) && "'@x" === TTLB_Csv::cell( '@x', true ), 'forms rule: cells starting = + - @ are neutralised' );
ttli_check( "'\tx" === TTLB_Csv::cell( "\tx", true ) && "\"'\rx\"" === TTLB_Csv::cell( "\rx", true ), 'forms rule: cells starting with tab or carriage return are neutralised' );
ttli_check( "\tx" === TTLB_Csv::cell( "\tx" ) && '+1 555 0100' === TTLB_Csv::cell( '+1 555 0100', true ), 'forms rule: leads rule keeps tabs; phone numbers are left alone' );
$rej_body = TTLB_Admin_Crm_Import::rejected_body( array( 'header' => array( 'email', 'note' ), 'rejected' => array( array( '=1+1', '+2' ), array( '-3', '@x' ), array( "\tt", "\rr" ), array( '+1 555 0100', 'ok' ) ) ) );
ttli_check( "\xEF\xBB\xBF" === substr( $rej_body, 0, 3 ) && false !== strpos( $rej_body, "email,note,reason\r\n" ) && false !== strpos( $rej_body, "'=1+1,'+2" ), 'rejected file: BOM, reason column, and formula cells neutralised' );
ttli_check( false !== strpos( $rej_body, "\"'\rr\"" ) && false !== strpos( $rej_body, '+1 555 0100' ) && false === strpos( $rej_body, "'+1 555" ), 'rejected file: carriage-return cell neutralised, phone number untouched' );
ttli_check( "\xEF\xBB\xBF" === substr( TTLB_Admin_Crm_Import::template_body(), 0, 3 ), 'template: UTF-8 byte order mark present' );

/* ------------------------------------------------------------------ batch: failure midway, then resume (totals correct) */

$batch_n  = 120;
$batch_csv = "email,name\n";
for ( $i = 1; $i <= $batch_n; $i++ ) {
	$batch_csv .= 'rb' . $i . '-' . LI_RUN . '@example.invalid,Batch ' . $i . "\n";
}
$batch_p = TTLB_Lead_Import::parse( $batch_csv );
$batch_m = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $batch_p['header'] ), array(), $batch_p['header'] );
$batch_o = TTLB_Lead_Import::options( array() );
$base    = ttli_count();
$jid     = bin2hex( random_bytes( 16 ) );
$job     = array(
	'user'      => 0,
	'expires'   => time() + 600,
	'header'    => $batch_p['header'],
	'row_count' => $batch_n,
	'marker'    => (string) $batch_o['marker'],
	'map'       => $batch_m,
	'opt'       => $batch_o,
	'stage'     => 'running',
	'cursor'    => 0,
	'fails'     => 0,
	'totals'    => TTLB_Lead_Import::empty_counts(),
	'seen'      => array(),
	'rejected'  => array(),
	'preview'   => null,
);
$armed = true;
$boom  = static function ( int $number ) use ( &$armed ): void {
	if ( $armed && 70 === $number ) {
		throw new RuntimeException( 'injected failure mid-batch' );
	}
};
add_action( 'ttlb_lead_import_row', $boom, 10, 1 );
$mid_threw = false;
try {
	TTLB_Admin_Crm_Import::process( $job, $jid, $batch_p, 1000 ); // $job by reference: the saved cursor is what the caller sees.
} catch ( RuntimeException $e ) {
	$mid_threw = true;
}
$armed     = false;
remove_action( 'ttlb_lead_import_row', $boom, 10 );
ttli_check( $mid_threw && 50 === (int) $job['cursor'], 'batch: failure at row 70 stops the run; the saved cursor is the last whole chunk (50)' );
ttli_check( $base + 69 === ttli_count(), 'batch: rows written before the failure are in the table (69 leads, the chunk is not saved)' );
TTLB_Admin_Crm_Import::process( $job, $jid, $batch_p, 1000 );
ttli_check( $batch_n === (int) $job['cursor'], 'batch resume: the run reaches the end of the file' );
ttli_check( $batch_n === (int) $job['totals']['created'] && 0 === (int) $job['totals']['duplicate'] && 0 === (int) $job['totals']['failed'], 'batch resume: totals equal the file (120 created, no duplicate, no failure)' );
ttli_check( $base + $batch_n === ttli_count(), 'batch resume: exactly 120 leads, none written twice' );

$before_replay = ttli_count();
$totals_before = $job['totals'];
TTLB_Admin_Crm_Import::process( $job, $jid, $batch_p, 1000 );
ttli_check( $totals_before === $job['totals'] && $before_replay === ttli_count(), 'batch replay: a batch sent again after the end changes nothing' );
delete_transient( 'ttlb_imp_job_' . $jid );
delete_transient( 'ttlb_imp_rows_' . $jid );

/* ------------------------------------------------------------------ atomicity: a failing insert keeps nothing */

$count_before_atomic = ttli_count();
global $wpdb;
$orig_wpdb = $GLOBALS['wpdb'];
$failing   = new TTLI_Insert_Fail_Wpdb( DB_USER, DB_PASSWORD, DB_NAME, DB_HOST );
$failing->set_prefix( $orig_wpdb->prefix );
$GLOBALS['wpdb'] = $failing;
$atom_csv = "email,name\n" . 'atom-' . LI_RUN . "@example.invalid,Atom One\n";
$atom_p   = TTLB_Lead_Import::parse( $atom_csv );
$atom_m   = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $atom_p['header'] ), array(), $atom_p['header'] );
$failing->fail_insert = true;
$seen_atom = array();
$atom      = TTLB_Lead_Import::run( $atom_p, $atom_m, TTLB_Lead_Import::options( array() ), $seen_atom, false, 0, 1 );
$failing->fail_insert = false;
ttli_check( 1 === $atom['counts']['failed'] && 0 === $atom['counts']['created'], 'atomicity: failing lead insert counted as failed, not created' );
ttli_check( 1 === ( $atom['counts']['reasons']['write_failed'] ?? 0 ), 'atomicity: reason write_failed recorded' );
ttli_check( null === ttli_lead( 'atom-' . LI_RUN . '@example.invalid' ), 'atomicity: nothing kept for the failed lead insert' );

$evt_csv = "email,name\n" . 'evt-' . LI_RUN . "@example.invalid,Event One\n";
$evt_p   = TTLB_Lead_Import::parse( $evt_csv );
$evt_m   = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $evt_p['header'] ), array(), $evt_p['header'] );
$failing->fail_events = true;
$seen_evt = array();
$evt      = TTLB_Lead_Import::run( $evt_p, $evt_m, TTLB_Lead_Import::options( array() ), $seen_evt, false, 0, 1 );
$failing->fail_events = false;
$GLOBALS['wpdb'] = $orig_wpdb;
ttli_check( 1 === $evt['counts']['failed'] && 0 === $evt['counts']['created'], 'atomicity: failing created-event insert counted as failed' );
ttli_check( null === ttli_lead( 'evt-' . LI_RUN . '@example.invalid' ), 'atomicity: a lead whose created event failed is rolled back (no lead without its event)' );
ttli_check( $count_before_atomic === ttli_count(), 'atomicity: other leads unchanged by the failed runs' );

/* ------------------------------------------------------------------ cap and lock */

$cap_csv = "email\n";
for ( $i = 0; $i < 3; $i++ ) {
	$cap_csv .= 'cap' . $i . '-' . LI_RUN . "@example.invalid\n";
}
ttli_check( 3 === count( TTLB_Lead_Import::parse( $cap_csv )['rows'] ), 'cap: rows at or under the limit accepted' );

$lock_user = 987650 + random_int( 0, 9 );
TTLB_Lead_Import::release( $lock_user );
ttli_check( TTLB_Lead_Import::acquire( $lock_user ), 'lock: first acquire succeeds' );
ttli_check( ! TTLB_Lead_Import::acquire( $lock_user ), 'lock: second acquire refused while held' );
TTLB_Lead_Import::release( $lock_user );
ttli_check( TTLB_Lead_Import::acquire( $lock_user ), 'lock: available again after release' );
TTLB_Lead_Import::release( $lock_user );

$lock_fail = ttli_thrown( static function () use ( $lock_user ): void {
	TTLB_Lead_Import::locked( $lock_user, static function (): void {
		throw new RuntimeException( 'injected batch failure' );
	} );
} );
ttli_check( null !== $lock_fail && TTLB_Lead_Import::acquire( $lock_user ), 'lock: released when a batch fails inside the lock' );
TTLB_Lead_Import::release( $lock_user );

/* ------------------------------------------------------------------ no mail */

ttli_check( 0 === $mail_calls, 'no mail: wp_mail was not called during the imports (' . $mail_calls . ' calls)' );
remove_filter( 'pre_wp_mail', $count_mail, 1 );

$outbox_now = get_option( 'ttlb_mail_outbox', array() );
$leaked     = 0;
if ( is_array( $outbox_now ) ) {
	foreach ( $outbox_now as $item ) {
		if ( false !== strpos( wp_json_encode( $item ), LI_RUN ) ) {
			++$leaked;
		}
	}
}
ttli_check( 0 === $leaked, 'no mail: capture outbox holds no entry for this run' );

/* ------------------------------------------------------------------ cleanup and restore */

ttli_cleanup();
ttli_check( 0 === ttli_count(), 'cleanup: this run left no leads' );
ttli_restore_option( 'ttlb_mail_capture', $cap_row );
ttli_restore_option( 'ttlb_mail_outbox', $outbox_row );
ttli_check( ttli_raw_option( 'ttlb_mail_capture' ) === $cap_row && ttli_raw_option( 'ttlb_mail_outbox' ) === $outbox_row, 'restore: mail options exactly as found' );

echo PHP_EOL . 'RESULT: ' . TTLI::$pass . ' passed, ' . TTLI::$fail . ' failed' . PHP_EOL;
if ( TTLI::$fail > 0 ) {
	exit( 1 );
}
