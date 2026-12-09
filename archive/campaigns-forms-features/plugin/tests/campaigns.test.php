<?php
/**
 * Campaigns checks: port of booking-server/test/campaigns-{render,engine,routes}.test.mjs plus the PHP-only parts (importer,
 * CRM integration, lock, time travel). Run through WP-CLI so WordPress and the database are loaded:
 *
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/campaigns.test.php
 *
 * Safety: no real email is sent. The transport is replaced by a recording fake (filter ttlb_campaign_transport). Only the
 * campaign tables are truncated, and CRM rows created here use @example.invalid addresses and are deleted at the end.
 * Prints one PASS or FAIL line per check, then a RESULT line. Exits 0 only when every check passes.
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file (see the header of this file).\n" );
	exit( 2 );
}

global $wpdb;
$GLOBALS['camp_t'] = array( 'pass' => 0, 'fail' => 0, 'failed' => array() );

// ---- Safety. This suite writes campaign tables and a few options. It runs only on a local stack, refuses to start when a
// campaign table holds rows, saves every live option it touches and restores it on exit (also when the script ends early),
// and sends settings to a throwaway option through the ttlb_settings_option_name seam. The live ttlb_settings option is
// never written.
if ( ! TTLB_Util::is_local_env() ) {
	fwrite( STDERR, "Refused: this suite runs only when WP_ENVIRONMENT_TYPE is local or development.\n" );
	exit( 2 );
}
foreach ( array( 'camp_templates', 'camp_broadcasts', 'camp_sequences', 'camp_enrollments', 'camp_outbox', 'camp_suppression', 'camp_reviews', 'camp_ids' ) as $camp_table ) {
	if ( (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( $camp_table ) ) > 0 ) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		fwrite( STDERR, "Refused: campaign table {$camp_table} holds rows. Run this suite on a stack without campaign data.\n" );
		exit( 2 );
	}
}
const CAMP_TEST_SETTINGS_OPTION = 'ttlb_settings_campaigns_test';
$GLOBALS['camp_saved'] = array();
// The live ttlb_settings option is deliberately not in this list: the suite never writes it (the settings seam covers it),
// and restoring it through update_option could clobber a live change or alter its autoload setting.
foreach ( array( TTLB_Camp_Store::SECRET_OPTION, TTLB_Camp_Store::PAUSE_OPTION, TTLB_Camp_Store::SETTINGS_OPTION, TTLB_Camp_Engine::START_FAILURE_OPTION, 'ttlb_mail_capture', 'ttlb_mail_outbox' ) as $camp_opt ) {
	$GLOBALS['camp_saved'][ $camp_opt ] = get_option( $camp_opt, '__ttlb_absent__' );
}
/**
 * Puts every saved live option back to its original value (or removes it when it was absent). Also removes the throwaway
 * settings option. Runs at the end of the suite and on shutdown.
 *
 * @return void
 */
function camp_restore_all(): void {
	foreach ( $GLOBALS['camp_saved'] as $name => $value ) {
		if ( '__ttlb_absent__' === $value ) {
			delete_option( $name );
		} else {
			update_option( $name, $value, false );
		}
	}
	delete_option( CAMP_TEST_SETTINGS_OPTION );
	TTLB_Settings::flush_cache();
}
add_filter( 'ttlb_settings_option_name', static function () {
	return CAMP_TEST_SETTINGS_OPTION;
} );
TTLB_Settings::flush_cache();
register_shutdown_function( 'camp_restore_all' );

/**
 * Records and prints one check.
 *
 * @param string $name   Check name.
 * @param bool   $ok     Result.
 * @param string $detail Detail shown on failure.
 * @return void
 */
function camp_check( string $name, bool $ok, string $detail = '' ): void {
	if ( $ok ) {
		++$GLOBALS['camp_t']['pass'];
		echo "PASS  {$name}\n";
		return;
	}
	++$GLOBALS['camp_t']['fail'];
	$GLOBALS['camp_t']['failed'][] = $name;
	echo "FAIL  {$name}" . ( '' !== $detail ? "  -- {$detail}" : '' ) . "\n";
}

/**
 * Runs $fn and returns the exception it threw (or null).
 *
 * @param callable $fn Work.
 * @return Throwable|null
 */
function camp_catch( callable $fn ): ?Throwable {
	try {
		$fn();
		return null;
	} catch ( Throwable $e ) {
		return $e;
	}
}

/**
 * Recording fake transport. $errors are thrown, in order, before any send succeeds.
 */
final class CampTestTransport {
	/** @var bool */
	public $configured = true;
	/** @var array<int,array<string,string>> */
	public $sent = array();
	/** @var Throwable[] */
	public $errors = array();

	/** @return bool */
	public function configured(): bool {
		return $this->configured;
	}

	/**
	 * @param array<string,string> $message Message.
	 * @return void
	 * @throws Throwable Scripted error.
	 */
	public function send( array $message ): void {
		if ( array() !== $this->errors ) {
			throw array_shift( $this->errors );
		}
		$this->sent[] = $message;
	}
}

$GLOBALS['camp_transport'] = null;
$GLOBALS['camp_leads']     = null; // null = real CRM tables; array = synthetic rows.
$GLOBALS['camp_events']    = array( 'email' => 0, 'unsub' => 0 );

add_filter( 'ttlb_campaign_transport', static function ( $t ) {
	return $GLOBALS['camp_transport'] ?? $t;
} );
add_filter( 'ttlb_campaign_audience_leads', static function ( $rows ) {
	return null === $GLOBALS['camp_leads'] ? $rows : $GLOBALS['camp_leads'];
} );
add_action( 'ttlb_lead_event', static function ( $type ) {
	if ( 'campaign.email' === $type ) {
		++$GLOBALS['camp_events']['email'];
	}
}, 10, 1 );
add_action( 'ttlb_unsubscribed', static function () {
	++$GLOBALS['camp_events']['unsub'];
}, 10, 1 );

// Test epoch: just after the real now, so send-now broadcasts (stamped with real time) are due at every tick below.
define( 'CAMP_T0', time() + 60 );
const CAMP_HOUR     = 3600;
const CAMP_DAY      = 86400;
const CAMP_ADDRESS  = '1 Test Street, Testville, CA 90000';
const CAMP_SITE     = 'https://site.test';

/**
 * Clears campaign state for one test: tables, options, fakes.
 *
 * @return void
 */
function camp_reset(): void {
	global $wpdb;
	foreach ( array( 'camp_templates', 'camp_broadcasts', 'camp_sequences', 'camp_enrollments', 'camp_outbox', 'camp_suppression', 'camp_reviews', 'camp_ids' ) as $t ) {
		$wpdb->query( 'TRUNCATE TABLE ' . TTLB_Db::table( $t ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}
	delete_option( TTLB_Camp_Store::SECRET_OPTION );
	delete_option( TTLB_Camp_Store::PAUSE_OPTION );
	delete_option( TTLB_Camp_Engine::START_FAILURE_OPTION );
	camp_settings( array() );
	$GLOBALS['camp_transport'] = new CampTestTransport();
	$GLOBALS['camp_leads']     = array();
	$GLOBALS['camp_events']    = array( 'email' => 0, 'unsub' => 0 );
	TTLB_Camp_Engine::set_clock( null );
	// Goes to the throwaway option (ttlb_settings_option_name seam). The live ttlb_settings option is not touched.
	TTLB_Settings::set( 'public_site_url', CAMP_SITE );
	TTLB_Settings::flush_cache();
}

/**
 * Writes campaign settings for a test.
 *
 * @param array<string,mixed> $over Overrides.
 * @return void
 */
function camp_settings( array $over ): void {
	update_option(
		TTLB_Camp_Store::SETTINGS_OPTION,
		array_merge(
			array(
				'max_per_hour'       => 30,
				'sender_address'     => CAMP_ADDRESS,
				'review_url'         => '',
				'review_delay_hours' => 2,
			),
			$over
		),
		false
	);
}

/**
 * A synthetic lead row as the audience adapter returns it.
 *
 * @param string      $email   Address.
 * @param string      $name    Name.
 * @param string      $status  Status.
 * @param string[]    $tags    Tags.
 * @param string|null $origin  Origin event type.
 * @param int|null    $origin_at Origin time (Unix).
 * @param int         $active  Last activity (Unix).
 * @return array<string,mixed>
 */
function camp_lead( string $email, string $name, string $status = 'new', array $tags = array(), ?string $origin = null, ?int $origin_at = null, ?int $active = null ): array {
	$active = $active ?? CAMP_T0 - CAMP_DAY;
	return array(
		'id'               => 'lead-' . md5( $email ),
		'email'            => $email,
		'email_lower'      => strtolower( $email ),
		'name'             => $name,
		'company'          => 'Example Co',
		'status'           => $status,
		'tags'             => array_map( 'strtolower', $tags ),
		'created_at'       => TTLB_Camp_Store::dt( CAMP_T0 - 3 * CAMP_DAY ),
		'last_activity_at' => TTLB_Camp_Store::dt( $active ),
		'origin_type'      => $origin,
		'origin_at'        => null === $origin_at ? null : TTLB_Camp_Store::dt( $origin_at ),
	);
}

/**
 * Creates a template and returns its id.
 *
 * @param string $subject Subject.
 * @param string $body    Body.
 * @return string
 */
function camp_template( string $subject = 'Hi {{firstName}}', string $body = 'Hello {{name}}.' ): string {
	return TTLB_Camp_Service::save_template( null, array( 'name' => 'T', 'subject' => $subject, 'body' => $body ) );
}

/**
 * Creates a draft broadcast with an empty segment and returns its id.
 *
 * @param string $template_id Template.
 * @param array<string,mixed> $segment Segment.
 * @return string
 */
function camp_broadcast( string $template_id, array $segment = array() ): string {
	return TTLB_Camp_Service::create_broadcast( array( 'name' => 'B', 'template_id' => $template_id, 'segment' => $segment ) );
}

/**
 * Reads one outbox row by recipient.
 *
 * @param string $email Recipient (lower case).
 * @return array<string,mixed>|null
 */
function camp_item( string $email ): ?array {
	global $wpdb;
	$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE email_lower = %s ORDER BY created_at, id LIMIT 1', $email ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	return is_array( $row ) ? $row : null;
}

/**
 * Reads one row from a campaign table by id.
 *
 * @param string $table Short name.
 * @param string $id    Id.
 * @return array<string,mixed>|null
 */
function camp_row( string $table, string $id ): ?array {
	global $wpdb;
	$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( $table ) . ' WHERE id = %s', $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	return is_array( $row ) ? $row : null;
}

/**
 * Pulls the unsubscribe token from a rendered text part.
 *
 * @param string $text Text part.
 * @return string
 */
function camp_token_of( string $text ): string {
	preg_match( '/t=([A-Za-z0-9_.-]+)/', $text, $m );
	return $m[1] ?? '';
}

/**
 * Counts rows in a table with a condition.
 *
 * @param string $sql Full SQL with %s placeholders for args.
 * @param array  $args Arguments.
 * @return int
 */
function camp_count( string $sql, array $args = array() ): int {
	global $wpdb;
	return (int) $wpdb->get_var( array() === $args ? $sql : $wpdb->prepare( $sql, $args ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
}

$log_file = sys_get_temp_dir() . '/ttlb-camp-test-' . getmypid() . '.log';
ini_set( 'error_log', $log_file ); // phpcs:ignore WordPress.PHP.IniSet.Risky -- test only: capture logs to check for addresses.

// =============================================================================================
// 1. Render, merge fields, escaping, footer (campaigns-render.test.mjs)
// =============================================================================================
$v = TTLB_Camp_Render::merge_values( '<img src=x onerror=alert(1)> Jo', 'A & B "Co"' );
$h = TTLB_Camp_Render::inline( 'Hi {{name}} at {{company}}', $v, true );
camp_check( 'merge values are HTML-escaped (no markup from a lead name)', false === strpos( $h, '<img' ) && false !== strpos( $h, '&lt;img src=x onerror=alert(1)&gt; Jo' ) && false !== strpos( $h, 'A &amp; B &quot;Co&quot;' ), $h );
$h2 = TTLB_Camp_Render::inline( '<script>x</script> {{firstName}}', array( 'firstName' => 'Jo' ), true );
camp_check( 'template text itself is escaped in HTML', false === strpos( $h2, '<script>' ) && false !== strpos( $h2, '&lt;script&gt;x&lt;/script&gt; Jo' ), $h2 );
camp_check( 'plain text keeps values unescaped', 'Hi Ann & Bo' === TTLB_Camp_Render::inline( 'Hi {{name}}', array( 'name' => 'Ann & Bo' ) ) );
camp_check( 'firstName is the first word, or "there" when empty', 'Jane' === TTLB_Camp_Render::merge_values( 'Jane Example', '' )['firstName'] && 'there' === TTLB_Camp_Render::merge_values( '', '' )['firstName'] );
camp_check( 'escape covers the five characters', '&amp;&lt;&gt;&quot;&#39;' === TTLB_Camp_Render::escape( '&<>"\'' ) );
camp_check( 'unknown merge fields are reported, known ones are not', array( 'email', 'phone' ) === TTLB_Camp_Render::unknown_merge_fields( 'Hi {{name}} {{ firstName }} {{ email }} {{phone}}' ) && array() === TTLB_Camp_Render::unknown_merge_fields( '{{company}}' ) );
camp_check( 'template problems: clean template has none', array() === TTLB_Camp_Render::template_problems( 'Hi {{name}}', 'Body {{name}}' ) );
$p = TTLB_Camp_Render::template_problems( 'Hi {{email}}', 'x {{secret}}' );
camp_check( 'template problems name the unknown fields (one message)', 1 === count( $p ) && false !== strpos( $p[0], '{{email}}' ) && false !== strpos( $p[0], '{{secret}}' ), implode( '|', $p ) );
camp_check( 'template problems: subject over 200 characters', false !== strpos( implode( '|', TTLB_Camp_Render::template_problems( str_repeat( 'x', 201 ), 'ok' ) ), 'Subject must be 200' ) );

$url = 'https://site.test/unsubscribe/?t=abc';
$out = TTLB_Camp_Render::email( "Hi {{firstName}},\n\nLine one\nLine two\n\nThanks", 'News for {{name}}', TTLB_Camp_Render::merge_values( 'Jane Example', '' ), $url, CAMP_ADDRESS );
camp_check( 'renderEmail: subject', 'News for Jane Example' === $out['subject'] );
camp_check( 'renderEmail: paragraphs and line breaks', false !== strpos( $out['html'], '<p>Hi Jane,</p>' ) && false !== strpos( $out['html'], '<p>Line one<br>Line two</p>' ) );
camp_check( 'renderEmail: footer has the unsubscribe href and the postal address', false !== strpos( $out['html'], 'href="' . $url . '"' ) && false !== strpos( $out['html'], CAMP_ADDRESS ) );
camp_check( 'renderEmail: text part has the URL and the address', false !== strpos( $out['text'], $url ) && false !== strpos( $out['text'], CAMP_ADDRESS ) );
camp_check( 'renderEmail: footer texts exactly as the Node service', false !== strpos( $out['html'], 'You are receiving this because you contacted TrustedTechLeader. ' ) && false !== strpos( $out['text'], "--\nYou are receiving this because you contacted TrustedTechLeader.\nTo stop receiving these emails, unsubscribe here: {$url}" ) );
$e = camp_catch( static function () { TTLB_Camp_Render::email( 'x', 'y', array(), 'https://site.test/u', '' ); } );
camp_check( 'postal address guard: nothing is rendered without an address', $e instanceof RuntimeException && false !== strpos( $e->getMessage(), 'postal address' ) );
camp_check( 'the subject is one line even with line breaks in the values', 'Hi A B' === TTLB_Camp_Render::email( 'x', "Hi\r\n{{name}}", TTLB_Camp_Render::merge_values( "A\nB", '' ), $url, CAMP_ADDRESS )['subject'] );

// Settings rules (readCampaignSettings equivalents).
camp_reset();
camp_settings( array( 'sender_address' => '' ) );
camp_check( 'settings: postal address empty by default is detected', '' === TTLB_Camp_Settings::get()['sender_address'] );
$err = TTLB_Camp_Settings::save( array( 'max_per_hour' => '999', 'sender_address' => CAMP_ADDRESS, 'review_url' => '', 'review_delay_hours' => '2' ) );
camp_check( 'settings: emails per hour above 300 is refused', array() !== $err && false !== strpos( implode( ' ', $err ), '1 to 300' ) );
$err = TTLB_Camp_Settings::save( array( 'max_per_hour' => '30', 'sender_address' => CAMP_ADDRESS, 'review_url' => 'http://insecure.example.invalid/r', 'review_delay_hours' => '2' ) );
camp_check( 'settings: review link must be https', array() !== $err );
$err = TTLB_Camp_Settings::save( array( 'max_per_hour' => '120', 'sender_address' => "  1 Main St\n\tSuite 2  ", 'review_url' => 'https://g.page/r/x', 'review_delay_hours' => '6' ) );
$s   = TTLB_Camp_Settings::get();
camp_check( 'settings: valid values saved; address is one line', array() === $err && '1 Main St Suite 2' === $s['sender_address'] && 120 === $s['max_per_hour'] && 6 === $s['review_delay_hours'], implode( '|', $err ) );
camp_settings( array() );

// =============================================================================================
// 2. Unsubscribe tokens (campaigns-render.test.mjs, signed unsubscribe)
// =============================================================================================
camp_reset();
$key = TTLB_Camp_Store::secret( true );
$id  = TTLB_Camp_Tokens::new_id();
$tok = TTLB_Camp_Tokens::sign( $key, $id );
camp_check( 'a signed id verifies; the token carries no address', TTLB_Camp_Tokens::verify( $key, $tok ) === $id && false === strpos( $tok, '@' ) );
camp_check( 'token shape: 16-character id, dot, 43-character signature', 1 === preg_match( '/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/', $tok ) );
$sig     = substr( $tok, 17 );
$flipped = ( 'A' === $sig[0] ? 'B' : 'A' ) . substr( $sig, 1 );
camp_check( 'tampered signature is rejected', null === TTLB_Camp_Tokens::verify( $key, $id . '.' . $flipped ) );
camp_check( 'changed id is rejected', null === TTLB_Camp_Tokens::verify( $key, TTLB_Camp_Tokens::new_id() . '.' . $sig ) );
camp_check( 'a token from another secret is rejected', null === TTLB_Camp_Tokens::verify( random_bytes( 32 ), $tok ) );
$junk_ok = true;
foreach ( array( '', 'abc', $id . '.', $tok . '.x', 42, null, str_repeat( 'a', 200 ) ) as $junk ) {
	if ( null !== TTLB_Camp_Tokens::verify( $key, $junk ) ) {
		$junk_ok = false;
	}
}
camp_check( 'junk, non-string and over-long tokens are rejected', $junk_ok );
camp_check( 'token ids are unique', TTLB_Camp_Tokens::new_id() !== TTLB_Camp_Tokens::new_id() );

// =============================================================================================
// 3. Secret: created once, encrypted, never regenerated (inventory 5f; store.mjs)
// =============================================================================================
camp_reset();
$first = TTLB_Camp_Store::secret( true );
$stored = (string) get_option( TTLB_Camp_Store::SECRET_OPTION, '' );
camp_check( 'secret: 32 random bytes on first use', 32 === strlen( $first ) );
camp_check( 'secret: stored encrypted (v1 blob), not as plain text', 0 === strpos( $stored, 'v1:' ) && false === strpos( $stored, base64_encode( $first ) ) );
camp_check( 'secret: the same secret is returned on later calls', $first === TTLB_Camp_Store::secret( true ) && $first === TTLB_Camp_Store::secret( false ) );
delete_option( TTLB_Camp_Store::SECRET_OPTION );
$e = camp_catch( static function () { TTLB_Camp_Store::secret( false ); } );
camp_check( 'secret: a missing secret is an error when not creating one', $e instanceof Throwable );
update_option( TTLB_Camp_Store::SECRET_OPTION, $stored, false );
update_option( TTLB_Camp_Store::SECRET_OPTION, 'v1:garbage', false );
$e = camp_catch( static function () { TTLB_Camp_Store::secret( true ); } );
camp_check( 'secret: an unreadable secret is never silently replaced', $e instanceof TTLB_Camp_Error && 'secret_unreadable' === $e->error_code && 'v1:garbage' === get_option( TTLB_Camp_Store::SECRET_OPTION ) );
update_option( TTLB_Camp_Store::SECRET_OPTION, $stored, false );

// =============================================================================================
// 4. Segments, suppression, dedupe (campaigns-engine.test.mjs: planRecipients)
// =============================================================================================
camp_reset();
$leads = array(
	camp_lead( 'a@x.example.invalid', 'A', 'new', array( 'vip' ) ),
	camp_lead( 'b@x.example.invalid', 'B', 'won' ),
	camp_lead( 'c@x.example.invalid', 'C', 'new' ),
	camp_lead( 'd@x.example.invalid', 'D', 'new' ),
);
$sup  = array( 'd@x.example.invalid' => true );
$news = TTLB_Camp_Engine::plan_recipients( TTLB_Camp_Engine::normal_segment( array( 'statuses' => array( 'new' ) ) ), $leads, $sup );
camp_check( 'segment by status leaves out suppressed addresses', array( 'a@x.example.invalid', 'c@x.example.invalid' ) === array_map( static function ( $l ) { return $l['email_lower']; }, $news['eligible'] ) && 1 === $news['suppressed'] );
$vip = TTLB_Camp_Engine::plan_recipients( TTLB_Camp_Engine::normal_segment( array( 'tags' => array( 'VIP' ) ) ), $leads, $sup );
camp_check( 'segment by tag is case-insensitive', 1 === count( $vip['eligible'] ) );
camp_check( 'empty segment means everyone (minus suppressed)', 3 === count( TTLB_Camp_Engine::plan_recipients( TTLB_Camp_Engine::normal_segment( array() ), $leads, $sup )['eligible'] ) );
$dup = array(
	camp_lead( 'x@y.example.invalid', 'X' ),
	camp_lead( 'x@y.example.invalid', 'X2' ),
	array_merge( camp_lead( 'z@y.example.invalid', 'Z' ), array( 'email_lower' => '' ) ),
);
$plan = TTLB_Camp_Engine::plan_recipients( TTLB_Camp_Engine::normal_segment( array() ), $dup, array() );
camp_check( 'one email per address: duplicates counted, no-email counted', 1 === count( $plan['eligible'] ) && 1 === $plan['duplicates'] && 1 === $plan['no_email'] && 2 === $plan['skipped'] );
$after = TTLB_Camp_Engine::plan_recipients( TTLB_Camp_Engine::normal_segment( array( 'created_after' => TTLB_Camp_Store::dt( CAMP_T0 ) ) ), array( camp_lead( 'old@y.example.invalid', 'O' ) ), array() );
camp_check( 'createdAfter keeps only newer leads', 0 === count( $after['eligible'] ) );
camp_check( 'per-tick cap: 30 gives 1, 120 gives 2, 300 gives 5, 1 gives 1', 1 === TTLB_Camp_Engine::per_tick_cap( 30 ) && 2 === TTLB_Camp_Engine::per_tick_cap( 120 ) && 5 === TTLB_Camp_Engine::per_tick_cap( 300 ) && 1 === TTLB_Camp_Engine::per_tick_cap( 1 ) );

// =============================================================================================
// 5. Broadcasts and the engine (campaigns-engine.test.mjs: broadcasts)
// =============================================================================================
camp_reset();
$GLOBALS['camp_leads'] = array(
	camp_lead( 'a@x.example.invalid', 'Ann Lee', 'new' ),
	camp_lead( 'b@x.example.invalid', 'Bo', 'new' ),
	camp_lead( 'c@x.example.invalid', 'Cy', 'won' ),
	camp_lead( 'd@x.example.invalid', 'Di', 'new' ),
);
TTLB_Camp_Engine::insert_suppression( 'd@x.example.invalid', 'manual', CAMP_T0 );
$tpl = camp_template( 'Hi {{firstName}}', "Hello {{name}}\n\nUpdate." );
$bc  = camp_broadcast( $tpl, array( 'statuses' => array( 'new' ) ) );
$sch = TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
camp_check( 'send-now broadcast counts the eligible recipients', 2 === (int) $sch['eligible'] );
TTLB_Camp_Engine::tick( CAMP_T0 );
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
$sent_to = array_map( static function ( $m ) { return $m['to']; }, $GLOBALS['camp_transport']->sent );
sort( $sent_to );
camp_check( 'each recipient in the segment gets one email (none to the suppressed address)', array( 'a@x.example.invalid', 'b@x.example.invalid' ) === $sent_to, implode( ',', $sent_to ) );
$first = null;
foreach ( $GLOBALS['camp_transport']->sent as $m ) {
	if ( 'a@x.example.invalid' === $m['to'] ) {
		$first = $m;
	}
}
camp_check( 'subject and body merged (firstName, name)', null !== $first && 'Hi Ann' === $first['subject'] && false !== strpos( $first['html'], '<p>Hello Ann Lee</p>' ) );
camp_check( 'postal address in the html and the text part', null !== $first && false !== strpos( $first['html'], CAMP_ADDRESS ) && false !== strpos( $first['text'], CAMP_ADDRESS ) );
camp_check( 'unsubscribe link points at the public site', null !== $first && 1 === preg_match( '#' . preg_quote( CAMP_SITE, '#' ) . '/unsubscribe/\?t=#', $first['text'] ) );
$b = camp_row( 'camp_broadcasts', $bc );
camp_check( 'broadcast ends done with stats queued 2, sent 2, failed 0, skipped 1', 'done' === $b['status'] && 2 === (int) $b['stats_queued'] && 2 === (int) $b['stats_sent'] && 0 === (int) $b['stats_failed'] && 1 === (int) $b['stats_skipped'], json_encode( $b ) );
camp_check( 'each send is recorded on the lead timeline (ttlb_lead_event)', 2 === $GLOBALS['camp_events']['email'], (string) $GLOBALS['camp_events']['email'] );

camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'a@x.example.invalid', 'Ann' ) );
$tpl = camp_template();
$bc  = camp_broadcast( $tpl );
camp_settings( array( 'sender_address' => '' ) );
$e = camp_catch( static function () use ( $bc ) { TTLB_Camp_Service::schedule_broadcast( $bc, true, null ); } );
camp_check( 'scheduling refused when the address is cleared', $e instanceof TTLB_Camp_Error && 'postal_address_missing' === $e->error_code );
camp_settings( array() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
camp_settings( array( 'sender_address' => '' ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'with no address the job sends nothing and leaves the broadcast scheduled', 0 === count( $GLOBALS['camp_transport']->sent ) && 'scheduled' === camp_row( 'camp_broadcasts', $bc )['status'] && 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) ) );
camp_settings( array() );

camp_reset();
camp_settings( array( 'max_per_hour' => 2 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'p0@x.example.invalid', 'A' ), camp_lead( 'p1@x.example.invalid', 'B' ), camp_lead( 'p2@x.example.invalid', 'C' ), camp_lead( 'p3@x.example.invalid', 'D' ), camp_lead( 'p4@x.example.invalid', 'E' ) );
$tpl = camp_template();
$bc  = camp_broadcast( $tpl );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$sent = static function () { return count( $GLOBALS['camp_transport']->sent ); };
$expect = array(
	array( CAMP_T0, 1, 'first tick: one email (per-tick cap)' ),
	array( CAMP_T0 + 60, 2, 'second tick: the hourly cap of 2 is reached' ),
	array( CAMP_T0 + 120, 2, 'the cap holds within the hour' ),
	array( CAMP_T0 + 30 * 60, 2, 'half an hour later the cap still holds' ),
	array( CAMP_T0 + 61 * 60, 3, 'after the first hour rolls off, one per tick' ),
	array( CAMP_T0 + 62 * 60, 4, 'the next tick' ),
	array( CAMP_T0 + 63 * 60, 4, 'two in the last hour: the cap holds again' ),
	array( CAMP_T0 + 122 * 60, 5, 'the last email goes out once both earlier sends have rolled off' ),
);
foreach ( $expect as $step ) {
	TTLB_Camp_Engine::tick( $step[0] );
	camp_check( 'rolling hourly cap: ' . $step[2], $sent() === $step[1], 'got ' . $sent() . ' want ' . $step[1] );
}

camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'retry@x.example.invalid', 'Ree' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$http400 = static function () { return new TTLB_Camp_Send_Error( 'HTTP 400', 400 ); };
$GLOBALS['camp_transport']->errors = array( $http400(), $http400(), $http400() );
TTLB_Camp_Engine::tick( CAMP_T0 );
$item = camp_item( 'retry@x.example.invalid' );
camp_check( 'definite refusal: attempt 1, queued, first retry after 5 minutes', 1 === (int) $item['attempts'] && 'queued' === $item['status'] && TTLB_Camp_Store::ts( $item['not_before'] ) === CAMP_T0 + 300 );
TTLB_Camp_Engine::tick( CAMP_T0 + 240 );
camp_check( 'not due yet at 4 minutes', 1 === (int) camp_item( 'retry@x.example.invalid' )['attempts'] );
TTLB_Camp_Engine::tick( CAMP_T0 + 300 );
$item = camp_item( 'retry@x.example.invalid' );
camp_check( 'second retry after 10 minutes more', 2 === (int) $item['attempts'] && TTLB_Camp_Store::ts( $item['not_before'] ) === CAMP_T0 + 900 );
TTLB_Camp_Engine::tick( CAMP_T0 + 900 );
$item = camp_item( 'retry@x.example.invalid' );
camp_check( 'failed after three attempts, last_error is the HTTP code, broadcast done with 1 failed', 'failed' === $item['status'] && '400' === $item['last_error'] && 3 === (int) $item['attempts'] && 1 === (int) camp_row( 'camp_broadcasts', $bc )['stats_failed'] && 'done' === camp_row( 'camp_broadcasts', $bc )['status'] );
camp_check( 'logs never contain an address', 0 === substr_count( (string) @file_get_contents( $log_file ), 'retry@x.example.invalid' ) );

camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'a@x.example.invalid', 'Ann' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->configured = false;
TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'unconfigured transport holds the queue', 'queued' === camp_item( 'a@x.example.invalid' )['status'] && 0 === count( $GLOBALS['camp_transport']->sent ) );
$GLOBALS['camp_transport']->configured = true;
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'the queue is sent once the transport is configured', 1 === count( $GLOBALS['camp_transport']->sent ) );

// =============================================================================================
// 6. Unsubscribe and suppression (campaigns-engine.test.mjs; campaigns-routes.test.mjs)
// =============================================================================================
camp_reset();
camp_settings( array( 'max_per_hour' => 1 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'u0@x.example.invalid', 'A' ), camp_lead( 'u1@x.example.invalid', 'B' ), camp_lead( 'u2@x.example.invalid', 'C' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
TTLB_Camp_Engine::tick( CAMP_T0 );
$queued = camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE status = 'queued'" );
camp_check( 'one goes out, two stay queued', 2 === $queued );
$pending = camp_item( 'u1@x.example.invalid' );
$target  = null !== $pending && 'queued' === $pending['status'] ? 'u1@x.example.invalid' : 'u2@x.example.invalid';
$target_row = camp_item( $target );
$token      = camp_token_of( (string) $target_row['body_text'] );
camp_check( 'queued email carries a signed unsubscribe token', '' !== $token );
$forged = substr( $token, 0, -1 ) . ( 'A' === substr( $token, -1 ) ? 'B' : 'A' );
camp_check( 'forged token is refused', false === TTLB_Camp_Engine::unsubscribe( $forged ) );
camp_check( 'junk token is refused', false === TTLB_Camp_Engine::unsubscribe( 'not-a-token' ) && false === TTLB_Camp_Engine::unsubscribe( null ) );
camp_check( 'valid token: unsubscribed', true === TTLB_Camp_Engine::unsubscribe( $token ) );
camp_check( 'repeat of a valid token gets the same answer', true === TTLB_Camp_Engine::unsubscribe( $token ) );
camp_check( 'suppression written once; queued email cancelled', 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) . ' WHERE email_lower = %s', array( $target ) ) && 'cancelled' === camp_item( $target )['status'] );
camp_check( 'the unsubscribe action fired once (CRM writes the timeline entry)', 1 === $GLOBALS['camp_events']['unsub'], (string) $GLOBALS['camp_events']['unsub'] );
for ( $h = 1; $h <= 3; $h++ ) {
	TTLB_Camp_Engine::tick( CAMP_T0 + $h * CAMP_HOUR + 1 );
}
$to_target = 0;
foreach ( $GLOBALS['camp_transport']->sent as $m ) {
	if ( $m['to'] === $target ) {
		++$to_target;
	}
}
camp_check( 'no mail to the unsubscribed address after that', 0 === $to_target && 2 === count( $GLOBALS['camp_transport']->sent ) );

camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'x1@x.example.invalid', 'X1' ), camp_lead( 'x2@x.example.invalid', 'X2' ) );
camp_settings( array( 'max_per_hour' => 1 ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
TTLB_Camp_Engine::tick( CAMP_T0 );
$still_queued = (string) $GLOBALS['wpdb']->get_var( "SELECT email_lower FROM " . TTLB_Db::table( 'camp_outbox' ) . " WHERE status = 'queued' LIMIT 1" ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
TTLB_Camp_Service::add_suppression( $still_queued );
TTLB_Camp_Engine::tick( CAMP_T0 + 2 * CAMP_HOUR );
camp_check( 'suppressing from the admin stops the queued email', 1 === count( $GLOBALS['camp_transport']->sent ) && '' !== $still_queued && 'cancelled' === camp_item( $still_queued )['status'] );

// =============================================================================================
// 7. Drip sequences and triggers
// =============================================================================================
camp_reset();
$t1  = camp_template( 'Step 1 {{firstName}}', 'First.' );
$t2  = camp_template( 'Step 2 {{firstName}}', 'Second.' );
$seq = TTLB_Camp_Service::create_sequence( array( 'name' => 'Booked nurture', 'trigger' => 'booking', 'steps' => array( array( 'delayDays' => '0', 'templateId' => $t1 ), array( 'delayDays' => '2', 'templateId' => $t2 ) ) ) );
TTLB_Camp_Service::update_sequence( $seq, array( 'active' => true ) );
$GLOBALS['camp_leads'] = array(
	camp_lead( 'old@x.example.invalid', 'Old Oz', 'new', array(), 'booking.booked', CAMP_T0 - CAMP_DAY, CAMP_T0 + 600 ),
	camp_lead( 'pat@x.example.invalid', 'Pat Lee', 'new', array(), 'booking.booked', CAMP_T0 + 600, CAMP_T0 + 600 ),
	camp_lead( 'quiet@x.example.invalid', 'Quinn', 'new', array(), 'contact.message', CAMP_T0 + 600, CAMP_T0 + 600 ),
);
// The first booking of "old" predates activation, so it is never enrolled.
TTLB_Camp_Engine::tick( CAMP_T0 + 600 );
$subjects = array_map( static function ( $m ) { return $m['subject']; }, $GLOBALS['camp_transport']->sent );
camp_check( 'booking trigger enrols only leads whose booking is after activation', array( 'Step 1 Pat' ) === $subjects, implode( '|', $subjects ) );
$enr = camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_enrollments' ) );
camp_check( 'one enrolment, moved to step 1', 1 === $enr && 1 === (int) $GLOBALS['wpdb']->get_var( 'SELECT step FROM ' . TTLB_Db::table( 'camp_enrollments' ) ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 600 + CAMP_DAY );
camp_check( 'step 2 waits two days', 1 === count( $GLOBALS['camp_transport']->sent ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 600 + 2 * CAMP_DAY + 60 );
$subjects = array_map( static function ( $m ) { return $m['subject']; }, $GLOBALS['camp_transport']->sent );
camp_check( 'step 2 goes out and the enrolment completes', array( 'Step 1 Pat', 'Step 2 Pat' ) === $subjects && 'completed' === $GLOBALS['wpdb']->get_var( 'SELECT done_reason FROM ' . TTLB_Db::table( 'camp_enrollments' ) ) );

camp_reset();
$t1  = camp_template( 'One', 'First.' );
$t2  = camp_template( 'Two', 'Second.' );
$seq = TTLB_Camp_Service::create_sequence( array( 'name' => 'Chat', 'trigger' => 'chat', 'steps' => array( array( 'delayDays' => '0', 'templateId' => $t1 ), array( 'delayDays' => '1', 'templateId' => $t2 ) ) ) );
TTLB_Camp_Service::update_sequence( $seq, array( 'active' => true ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'chat@x.example.invalid', 'Cat', 'new', array(), 'chat.started', CAMP_T0 + 60, CAMP_T0 + 60 ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'chat trigger sends step 1', 1 === count( $GLOBALS['camp_transport']->sent ) );
$tok = camp_token_of( (string) $GLOBALS['camp_transport']->sent[0]['text'] );
TTLB_Camp_Engine::unsubscribe( $tok );
TTLB_Camp_Engine::tick( CAMP_T0 + 60 + 2 * CAMP_DAY );
camp_check( 'unsubscribing part way through ends the remaining steps', 1 === count( $GLOBALS['camp_transport']->sent ) && 'unsubscribed' === $GLOBALS['wpdb']->get_var( 'SELECT done_reason FROM ' . TTLB_Db::table( 'camp_enrollments' ) ) );

camp_reset();
$t1  = camp_template( 'Webinar {{firstName}}', 'Thanks.' );
$seq = TTLB_Camp_Service::create_sequence( array( 'name' => 'Webinar', 'trigger' => 'tag', 'trigger_tag' => 'Webinar', 'steps' => array( array( 'delayDays' => '0', 'templateId' => $t1 ) ) ) );
TTLB_Camp_Service::update_sequence( $seq, array( 'active' => true ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'tag@x.example.invalid', 'Tia', 'new', array( 'webinar' ) ) );
TTLB_Camp_Engine::tick( CAMP_T0 );
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'tag trigger enrols each tagged lead once', 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_enrollments' ) ) && 1 === count( $GLOBALS['camp_transport']->sent ) && 'Webinar Tia' === $GLOBALS['camp_transport']->sent[0]['subject'] );

// =============================================================================================
// 8. Review requests (booking hook)
// =============================================================================================
camp_reset();
camp_settings( array( 'review_url' => 'https://g.page/r/abc', 'review_delay_hours' => 2 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'rita@x.example.invalid', 'Rita Ng' ), camp_lead( 'cancel@x.example.invalid', 'Cal' ) );
TTLB_Camp_Engine::schedule_review( 'b1', 'rita@x.example.invalid', 'Rita Ng', CAMP_T0 + CAMP_HOUR );
TTLB_Camp_Engine::schedule_review( 'b2', 'cancel@x.example.invalid', 'Cal', CAMP_T0 + CAMP_HOUR );
$rev = TTLB_Camp_Service::reviews();
camp_check( 'review scheduled after the call, due at end + delay', true === $rev['enabled'] && 2 === count( $rev['upcoming'] ) && TTLB_Camp_Store::ts( $rev['upcoming'][0]['due_at'] ) === CAMP_T0 + 3 * CAMP_HOUR );
TTLB_Camp_Engine::schedule_review( 'b1', 'rita@x.example.invalid', 'Rita Ng', CAMP_T0 + 5 * CAMP_HOUR );
TTLB_Camp_Engine::cancel_review( 'b2' );
$rev = TTLB_Camp_Service::reviews();
camp_check( 'reschedule moves the due time; cancel removes the other', 1 === count( $rev['upcoming'] ) && TTLB_Camp_Store::ts( $rev['upcoming'][0]['due_at'] ) === CAMP_T0 + 7 * CAMP_HOUR );
TTLB_Camp_Engine::tick( CAMP_T0 + 6 * CAMP_HOUR );
camp_check( 'not sent before it is due', 0 === count( $GLOBALS['camp_transport']->sent ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 7 * CAMP_HOUR );
$rm = $GLOBALS['camp_transport']->sent[0] ?? array( 'to' => '', 'subject' => '', 'text' => '' );
camp_check( 'sent once when due, to the visitor, with the review link and the subject', 1 === count( $GLOBALS['camp_transport']->sent ) && 'rita@x.example.invalid' === $rm['to'] && 'Thank you for speaking with us, Rita' === $rm['subject'] && false !== strpos( $rm['text'], 'https://g.page/r/abc' ) );
TTLB_Camp_Engine::schedule_review( 'b1', 'rita@x.example.invalid', 'Rita Ng', CAMP_T0 + 20 * CAMP_HOUR );
TTLB_Camp_Engine::tick( CAMP_T0 + 9 * CAMP_HOUR );
camp_check( 'a request already sent is never repeated by a reschedule', 1 === count( $GLOBALS['camp_transport']->sent ) );

camp_reset();
camp_settings( array( 'review_url' => '' ) );
TTLB_Camp_Engine::schedule_review( 'b1', 'rita@x.example.invalid', 'Rita', CAMP_T0 + CAMP_HOUR );
camp_check( 'nothing is scheduled while the review link is empty', 0 === count( TTLB_Camp_Service::reviews()['upcoming'] ) && false === TTLB_Camp_Service::reviews()['enabled'] );

camp_reset();
camp_settings( array( 'review_url' => 'https://g.page/r/abc', 'review_delay_hours' => 2 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'rev@x.example.invalid', 'Rev' ) );
TTLB_Camp_Engine::schedule_review( 'b9', 'rev@x.example.invalid', 'Rev', CAMP_T0 + CAMP_HOUR );
$GLOBALS['camp_transport']->configured = false;
TTLB_Camp_Engine::tick( CAMP_T0 + 3 * CAMP_HOUR );
camp_check( 'review queued, then cancelled with its booking', 'queued' === camp_row( 'camp_reviews', (string) $GLOBALS['wpdb']->get_var( 'SELECT id FROM ' . TTLB_Db::table( 'camp_reviews' ) ) )['status'] );
TTLB_Camp_Engine::cancel_review( 'b9' );
$GLOBALS['camp_transport']->configured = true;
TTLB_Camp_Engine::tick( CAMP_T0 + 3 * CAMP_HOUR + 60 );
camp_check( 'cancelled review: outbox item cancelled and nothing sent', 0 === count( $GLOBALS['camp_transport']->sent ) && 'cancelled' === camp_item( 'rev@x.example.invalid' )['status'] );

// =============================================================================================
// 9. Limits
// =============================================================================================
camp_reset();
$big = array();
for ( $i = 0; $i < 501; $i++ ) {
	$big[] = camp_lead( "m{$i}@x.example.invalid", 'M' );
}
$GLOBALS['camp_leads'] = $big;
$bc = camp_broadcast( camp_template() );
$e  = camp_catch( static function () use ( $bc ) { TTLB_Camp_Service::schedule_broadcast( $bc, true, null ); } );
camp_check( 'a broadcast over 500 recipients is refused at scheduling (invalid_input)', $e instanceof TTLB_Camp_Error && 'invalid_input' === $e->error_code );
camp_check( 'MAX_RECIPIENTS is 500', 500 === TTLB_Camp_Engine::MAX_RECIPIENTS );
$GLOBALS['wpdb']->update( TTLB_Db::table( 'camp_broadcasts' ), array( 'status' => 'scheduled', 'scheduled_at' => TTLB_Camp_Store::dt( CAMP_T0 ) ), array( 'id' => $bc ) );
TTLB_Camp_Engine::tick( CAMP_T0 );
$b = camp_row( 'camp_broadcasts', $bc );
camp_check( 'the job cancels a scheduled broadcast that grew past the limit', 'cancelled' === $b['status'] && false !== strpos( (string) $b['cancel_reason'], '500' ) && 0 === count( $GLOBALS['camp_transport']->sent ) );

// =============================================================================================
// 10. Send safety (campaigns-engine.test.mjs: send safety)
// =============================================================================================
camp_reset();
camp_settings( array( 'max_per_hour' => 1 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'one@x.example.invalid', 'One' ), camp_lead( 'two@x.example.invalid', 'Two' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->configured = false;
TTLB_Camp_Engine::tick( CAMP_T0 ); // Enqueues both recipients; nothing is sent while the transport is unconfigured.
$GLOBALS['camp_transport']->configured = true;
$GLOBALS['wpdb']->query( $GLOBALS['wpdb']->prepare( "UPDATE " . TTLB_Db::table( 'camp_outbox' ) . " SET status = 'sending', sending_at = %s WHERE email_lower = %s", TTLB_Camp_Store::dt( CAMP_T0 ), 'one@x.example.invalid' ) ); // Simulates a process that died mid-send.
TTLB_Camp_Engine::tick( CAMP_T0 + 5 * 60 );
camp_check( 'a stuck send holds its place: nothing else goes out for 10 minutes', 0 === count( $GLOBALS['camp_transport']->sent ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 11 * 60 );
$stuck = camp_item( 'one@x.example.invalid' );
camp_check( 'after 10 minutes the stuck email is failed (interrupted), and the other one is sent', 'failed' === $stuck['status'] && 'interrupted' === $stuck['last_error'] && 1 === count( $GLOBALS['camp_transport']->sent ) && 'two@x.example.invalid' === $GLOBALS['camp_transport']->sent[0]['to'] );
TTLB_Camp_Engine::tick( CAMP_T0 + 40 * 60 );
camp_check( 'the interrupted email is never resent', 1 === count( $GLOBALS['camp_transport']->sent ) );

camp_reset();
camp_settings( array( 'max_per_hour' => 120 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'amb@x.example.invalid', 'Amb' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->errors = array( new RuntimeException( 'network timeout' ) );
TTLB_Camp_Engine::tick( CAMP_T0 );
$item = camp_item( 'amb@x.example.invalid' );
camp_check( 'ambiguous failure (no HTTP status): failed as uncertain, one attempt', 'failed' === $item['status'] && 'uncertain' === $item['last_error'] && 1 === (int) $item['attempts'] );
TTLB_Camp_Engine::tick( CAMP_T0 + 20 * 60 );
camp_check( 'an uncertain email is never resent', 'failed' === camp_item( 'amb@x.example.invalid' )['status'] && 0 === count( $GLOBALS['camp_transport']->sent ) );

camp_reset();
camp_settings( array( 'max_per_hour' => 120 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'p1@x.example.invalid', 'P1' ), camp_lead( 'p2@x.example.invalid', 'P2' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->errors = array( new TTLB_Camp_Send_Error( 'HTTP 429', 429 ) );
TTLB_Camp_Engine::tick( CAMP_T0 );
$items = $GLOBALS['wpdb']->get_results( 'SELECT status, attempts, last_error FROM ' . TTLB_Db::table( 'camp_outbox' ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
camp_check( '429 pauses for 15 minutes: both stay queued, no attempt used, the run stops', 2 === count( $items ) && 'queued' === $items[0]['status'] && 'queued' === $items[1]['status'] && 0 === (int) $items[0]['attempts'] && '429' === $items[0]['last_error'] && 0 === count( $GLOBALS['camp_transport']->sent ) );
camp_check( 'the pause ends at exactly 15 minutes', CAMP_T0 + 900 === TTLB_Camp_Store::pause_until() );
TTLB_Camp_Engine::tick( CAMP_T0 + 5 * 60 );
camp_check( 'still paused after 5 minutes', 0 === count( $GLOBALS['camp_transport']->sent ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 900 );
camp_check( 'sending resumes after the pause', 2 === count( $GLOBALS['camp_transport']->sent ) );

camp_reset();
camp_settings( array( 'max_per_hour' => 120 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'b1@x.example.invalid', 'B1' ), camp_lead( 'b2@x.example.invalid', 'B2' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$pre = new TTLB_Camp_Send_Error( 'token request failed', null, true );
$GLOBALS['camp_transport']->errors = array( $pre );
TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'a pre-send error pauses like a 429: queued, no attempt used', 0 === (int) camp_item( 'b1@x.example.invalid' )['attempts'] && 'queued' === camp_item( 'b1@x.example.invalid' )['status'] && CAMP_T0 + 900 === TTLB_Camp_Store::pause_until() );
TTLB_Camp_Engine::tick( CAMP_T0 + 900 );
camp_check( 'and sending resumes after 15 minutes', 2 === count( $GLOBALS['camp_transport']->sent ) );

camp_reset();
camp_settings( array( 'max_per_hour' => 120 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'u1@x.example.invalid', 'U1' ), camp_lead( 'u2@x.example.invalid', 'U2' ), camp_lead( 'u3@x.example.invalid', 'U3' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->errors = array( new RuntimeException( 'connection reset' ) );
TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'uncertain failure: pauses 5 minutes, stops the run, the rest wait', 0 === count( $GLOBALS['camp_transport']->sent ) && CAMP_T0 + 300 === TTLB_Camp_Store::pause_until() );
TTLB_Camp_Engine::tick( CAMP_T0 + 299 );
camp_check( 'still paused at 4 minutes 59 seconds', 0 === count( $GLOBALS['camp_transport']->sent ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 300 );
camp_check( 'resumes at 5 minutes; the failed one is never resent', 2 === count( $GLOBALS['camp_transport']->sent ) && 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE status = 'failed' AND last_error = 'uncertain'" ) );

camp_reset();
camp_settings( array( 'max_per_hour' => 2 ) );
$GLOBALS['camp_leads'] = array( camp_lead( 'v1@x.example.invalid', 'V1' ), camp_lead( 'v2@x.example.invalid', 'V2' ), camp_lead( 'v3@x.example.invalid', 'V3' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->errors = array( new RuntimeException( 'sendmail timed out' ) );
TTLB_Camp_Engine::tick( CAMP_T0 );
TTLB_Camp_Engine::tick( CAMP_T0 + 5 * 60 + 60 );
camp_check( 'an uncertain failure counts toward the rolling hourly budget', 1 === count( $GLOBALS['camp_transport']->sent ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 5 * 60 + 120 );
camp_check( 'a second email this hour is refused (cap of 2 counts the uncertain one)', 1 === count( $GLOBALS['camp_transport']->sent ) && 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE status = 'queued'" ) );
TTLB_Camp_Engine::tick( CAMP_T0 + CAMP_HOUR + 5 * 60 + 60 );
camp_check( 'once the uncertain one leaves the rolling hour, the next goes out', 2 === count( $GLOBALS['camp_transport']->sent ) );

camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'late@x.example.invalid', 'Late' ) );
$GLOBALS['camp_transport']->configured = false;
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
TTLB_Camp_Engine::tick( CAMP_T0 );
TTLB_Camp_Engine::insert_suppression( 'late@x.example.invalid', 'unsubscribed', CAMP_T0 );
$GLOBALS['camp_transport']->configured = true;
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'suppression is re-checked before a send: a suppressed queued email is skipped', 'skipped' === camp_item( 'late@x.example.invalid' )['status'] && 'suppressed' === camp_item( 'late@x.example.invalid' )['last_error'] && 0 === count( $GLOBALS['camp_transport']->sent ) );

// Time travel: the stored send time is the time given to the tick.
camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'tt@x.example.invalid', 'Tt' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
TTLB_Camp_Engine::tick( CAMP_T0 + 3 * CAMP_DAY + 4321 );
camp_check( 'tick at a given time records that time as sent_at (time travel)', TTLB_Camp_Store::ts( camp_item( 'tt@x.example.invalid' )['sent_at'] ) === CAMP_T0 + 3 * CAMP_DAY + 4321 );
camp_check( 'the clock is restored after a tick at a given time', TTLB_Camp_Engine::now() >= time() - 5 );

// Classification (classifySendError equivalents).
camp_check( 'classify: 429 and 5xx pause, other 4xx are definite, no status is uncertain', 'pause' === TTLB_Camp_Engine::classify( new TTLB_Camp_Send_Error( 'x', 429 ) ) && 'pause' === TTLB_Camp_Engine::classify( new TTLB_Camp_Send_Error( 'x', 503 ) ) && 'definite' === TTLB_Camp_Engine::classify( new TTLB_Camp_Send_Error( 'x', 422 ) ) && 'uncertain' === TTLB_Camp_Engine::classify( new RuntimeException( 'timeout' ) ) );
camp_check( 'classify: a pre-send error pauses whatever its text', 'pause' === TTLB_Camp_Engine::classify( new TTLB_Camp_Send_Error( 'token', null, true ) ) );

// Lock: a second connection holding the tick lock makes the tick refuse to run.
camp_reset();
$other = new wpdb( DB_USER, DB_PASSWORD, DB_NAME, DB_HOST );
$lock_name = TTLB_Camp_Engine::lock_name();
$got   = $other->get_var( $other->prepare( 'SELECT GET_LOCK(%s, 0)', $lock_name ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- prepared.
$r     = TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'two ticks never overlap: a held lock makes the tick report locked', '1' === (string) $got && true === $r['locked'] );
$other->get_var( $other->prepare( 'SELECT RELEASE_LOCK(%s)', $lock_name ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- prepared.
camp_check( 'lock name carries the table prefix (staging and production do not share a lock)', $lock_name === 'ttlb_campaigns_tick:' . $wpdb->prefix && false !== strpos( $lock_name, (string) $wpdb->prefix ) );
$r = TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'after the lock is released the tick runs', false === $r['locked'] );

// Pruning: finished items older than 7 days go, queued and recent ones stay.
camp_reset();
$GLOBALS['wpdb']->insert( TTLB_Db::table( 'camp_outbox' ), array( 'id' => TTLB_Util::id(), 'to_email' => 'old@x.example.invalid', 'email_lower' => 'old@x.example.invalid', 'kind' => 'drip', 'ref_id' => TTLB_Util::id(), 'subject' => 's', 'body_html' => '', 'body_text' => '', 'attempts' => 1, 'not_before' => TTLB_Camp_Store::dt( CAMP_T0 ), 'status' => 'sent', 'created_at' => TTLB_Camp_Store::dt( CAMP_T0 - 9 * CAMP_DAY ), 'sent_at' => TTLB_Camp_Store::dt( CAMP_T0 - 8 * CAMP_DAY ) ) );
$GLOBALS['wpdb']->insert( TTLB_Db::table( 'camp_outbox' ), array( 'id' => TTLB_Util::id(), 'to_email' => 'keep@x.example.invalid', 'email_lower' => 'keep@x.example.invalid', 'kind' => 'drip', 'ref_id' => TTLB_Util::id(), 'subject' => 's', 'body_html' => '', 'body_text' => '', 'attempts' => 0, 'not_before' => TTLB_Camp_Store::dt( CAMP_T0 - 9 * CAMP_DAY ), 'status' => 'queued', 'created_at' => TTLB_Camp_Store::dt( CAMP_T0 - 9 * CAMP_DAY ) ) );
TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'prune removes finished items older than 7 days and keeps queued ones', 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE email_lower = 'old@x.example.invalid'" ) && 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE email_lower = 'keep@x.example.invalid'" ) );

// =============================================================================================
// 11. Real CRM tables: the audience adapter reads ttlb_leads / ttlb_lead_events (no fake rows)
// =============================================================================================
camp_reset();
$GLOBALS['camp_leads'] = null; // Use the real tables.
$crm_email = 'crm.lead@example.invalid';
$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Db::table( 'lead_events' ) . ' WHERE lead_id IN (SELECT id FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE email_lower = %s)', $crm_email ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE email_lower = %s', $crm_email ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
$seq_real = TTLB_Camp_Service::create_sequence( array( 'name' => 'Real', 'trigger' => 'booking', 'steps' => array( array( 'delayDays' => '0', 'templateId' => camp_template( 'Real {{firstName}}', 'Hi.' ) ) ) ) );
TTLB_Camp_Service::update_sequence( $seq_real, array( 'active' => true ) );
TTLB_Leads::record_event( array( 'email' => $crm_email, 'name' => 'Rae Crm', 'type' => 'booking.booked', 'text' => 'Booked (synthetic)' ) );
$rows   = TTLB_Campaign_Audience::leads();
// Only this suite's synthetic lead may be ticked: other real CRM leads must never be enrolled or written to by the tests.
$GLOBALS['camp_leads'] = array_values( array_filter( $rows, static function ( $r ) use ( $crm_email ) {
	return $r['email_lower'] === $crm_email;
} ) );
$found  = null;
foreach ( $rows as $row ) {
	if ( $row['email_lower'] === $crm_email ) {
		$found = $row;
	}
}
camp_check( 'audience reads the real CRM tables: lead and origin event found', null !== $found && 'booking.booked' === $found['origin_type'], null === $found ? 'lead not found' : json_encode( $found ) );
TTLB_Camp_Engine::tick( time() + 60 );
$enrolled = camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_enrollments' ) . ' WHERE email_lower = %s', array( $crm_email ) );
camp_check( 'trigger enrols the CRM lead through the real tables', 1 === $enrolled, 'enrolled=' . $enrolled );
$timeline_sent = camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'lead_events' ) . ' e JOIN ' . TTLB_Db::table( 'leads' ) . " l ON l.id = e.lead_id WHERE l.email_lower = %s AND e.type = 'campaign.email'", array( $crm_email ) );
camp_check( 'a sent email is written to the CRM timeline (campaign.email)', 1 === $timeline_sent, 'rows=' . $timeline_sent );
$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Db::table( 'lead_events' ) . ' WHERE lead_id IN (SELECT id FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE email_lower = %s)', $crm_email ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE email_lower = %s', $crm_email ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared

// =============================================================================================
// 12. Legacy import (idempotent, validated, secret imported encrypted)
// =============================================================================================
camp_reset();
$fixture_dir = __DIR__ . '/fixtures/legacy-campaigns';
$before      = camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_templates' ) ) + camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) );
$dry         = TTLB_Camp_Import::run( $fixture_dir, true );
$after       = camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_templates' ) ) + camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) );
camp_check( 'import dry run writes nothing and reports counts', $before === $after && 2 === $dry['templates']['imported'] && 'would_store' === $dry['secret'] && 1 === $dry['outbox_not_imported'] );
camp_check( 'import dry run does not store the secret', false === TTLB_Camp_Store::has_secret() );
$real = TTLB_Camp_Import::run( $fixture_dir, false );
camp_check( 'import stores the legacy secret (encrypted)', 'stored' === $real['secret'] && TTLB_Camp_Store::has_secret() && 0 === strpos( (string) get_option( TTLB_Camp_Store::SECRET_OPTION ), 'v1:' ) );
camp_check( 'import: templates, sequences, enrolments, suppression, reviews, draft broadcasts', 2 === $real['templates']['imported'] && 1 === $real['sequences']['imported'] && 1 === $real['enrollments']['imported'] && 1 === $real['suppression']['imported'] && 1 === $real['reviews']['imported'] && 1 === $real['broadcasts']['draft_imported'] && 1 === $real['broadcasts']['not_draft_skipped'], json_encode( $real ) );
$legacy_secret = base64_decode( (string) json_decode( (string) file_get_contents( $fixture_dir . '/campaigns.json' ), true )['secret'] ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
camp_check( 'the imported secret is the legacy one (old unsubscribe links keep verifying)', $legacy_secret === TTLB_Camp_Store::secret( false ) );
$legacy_token = TTLB_Camp_Tokens::sign( $legacy_secret, 'BBBBBBBBBBBBBBBB' );
camp_check( 'a token signed with the legacy secret unsubscribes the imported address', true === TTLB_Camp_Engine::unsubscribe( $legacy_token ) && 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) . " WHERE email_lower = 'reader.legacy@example.invalid'" ) );
$counts_before = array( camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_templates' ) ), camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) ), camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_enrollments' ) ) );
$again         = TTLB_Camp_Import::run( $fixture_dir, false );
$counts_after  = array( camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_templates' ) ), camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) ), camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_enrollments' ) ) );
camp_check( 'import is idempotent: a second run adds nothing and keeps the same secret', $counts_before === $counts_after && 'already_stored_same' === $again['secret'] );
$saved_secret = get_option( TTLB_Camp_Store::SECRET_OPTION );
update_option( TTLB_Camp_Store::SECRET_OPTION, TTLB_Crypto::encrypt( base64_encode( random_bytes( 32 ) ) ), false );
$e = camp_catch( static function () use ( $fixture_dir ) { TTLB_Camp_Import::run( $fixture_dir, false ); } );
camp_check( 'a different secret already stored is refused (secret_conflict), nothing is written', $e instanceof TTLB_Camp_Error && 'secret_conflict' === $e->error_code );
update_option( TTLB_Camp_Store::SECRET_OPTION, $saved_secret, false );
$e = camp_catch( static function () { TTLB_Camp_Import::run( '/nonexistent/ttlb-dir', true ); } );
camp_check( 'a missing directory is refused', $e instanceof TTLB_Camp_Error && 'dir_missing' === $e->error_code );

// =============================================================================================
// 13. Revision checks: row locks and guarded writes, cancel and send guard, plain-mail failure classes, retry, folding,
//     prune by finished time, insert failure and rollback, multi-field merges.
// Mail failures go through the real TTLB_Mail / wp_mail path. A pre_wp_mail filter returns before any transport, so no mail
// is sent: in 'ok' mode it reports success, in 'fail:<text>' mode it fires wp_mail_failed with that text and reports failure.
// =============================================================================================
$GLOBALS['camp_mail_mode'] = 'block';
add_filter( 'pre_wp_mail', static function ( $pre ) {
	unset( $pre );
	$mode = (string) $GLOBALS['camp_mail_mode'];
	if ( 'ok' === $mode ) {
		return true;
	}
	if ( 0 === strpos( $mode, 'fail:' ) ) {
		do_action( 'wp_mail_failed', new WP_Error( 'wp_mail_failed', substr( $mode, 5 ) ) );
	}
	return false;
}, 10, 1 );

/**
 * Queues one email through the real wp_mail path with a given mail mode, and ticks once.
 *
 * @param string $mode Mail mode.
 * @param string $addr Recipient.
 * @return array<string,mixed>|null Outbox row.
 */
function camp_real_mail_tick( string $mode, string $addr ): ?array {
	camp_reset();
	// Capture mode would record the message and report success without calling wp_mail. Turn it off for this path; the
	// suite restores the live option when it exits.
	delete_option( 'ttlb_mail_capture' );
	$GLOBALS['camp_transport'] = null; // Real path: TTLB_Mail::send -> wp_mail (intercepted by pre_wp_mail above).
	$GLOBALS['camp_leads']     = array( camp_lead( $addr, 'Mail Test' ) );
	$bc                        = camp_broadcast( camp_template() );
	TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
	$GLOBALS['camp_mail_mode'] = $mode;
	TTLB_Camp_Engine::tick( CAMP_T0 );
	return camp_item( $addr );
}

// M3: wp_mail failures before submission hold the email (queued, no attempt used, 15-minute pause).
$before_send_cases = array(
	'authentication failure'       => 'fail:SMTP Error: Could not authenticate.',
	'no mail function'             => 'fail:Could not instantiate mail function.',
	'SMTP connect() failed'        => 'fail:SMTP connect() failed.',
	'connection refused'           => 'fail:Could not connect to SMTP host.',
	'DNS failure'                  => 'fail:Could not resolve host: smtp.example.invalid.',
	'timeout before the message'   => 'fail:Connection timed out.',
);
foreach ( $before_send_cases as $label => $mode ) {
	$addr = 'mail.' . md5( $label ) . '@x.example.invalid';
	$item = camp_real_mail_tick( $mode, $addr );
	camp_check( "M3 before-send ({$label}): stays queued, no attempt used, not_submitted",
		null !== $item && 'queued' === $item['status'] && 0 === (int) $item['attempts'] && 'not_submitted' === $item['last_error'],
		null === $item ? 'no row' : json_encode( array( $item['status'], $item['attempts'], $item['last_error'] ) ) );
	camp_check( "M3 before-send ({$label}): 15-minute pause", CAMP_T0 + 900 === TTLB_Camp_Store::pause_until(), (string) TTLB_Camp_Store::pause_until() );
	$GLOBALS['camp_mail_mode'] = 'ok';
	TTLB_Camp_Engine::tick( CAMP_T0 + 900 );
	camp_check( "M3 before-send ({$label}): sent after the pause", 'sent' === (string) ( camp_item( $addr )['status'] ?? '' ) );
}

// M3: a failure that may follow acceptance stays ambiguous: failed as uncertain, never resent.
$item = camp_real_mail_tick( 'fail:SMTP Error: data not accepted.', 'mail.uncertain@x.example.invalid' );
camp_check( 'M3 after-accept failure: failed as uncertain, one attempt', null !== $item && 'failed' === $item['status'] && 'uncertain' === $item['last_error'] && 1 === (int) $item['attempts'] );
camp_check( 'M3 after-accept failure: 5-minute pause', CAMP_T0 + 300 === TTLB_Camp_Store::pause_until() );
$GLOBALS['camp_mail_mode'] = 'ok';
TTLB_Camp_Engine::tick( CAMP_T0 + 900 );
camp_check( 'M3 after-accept failure: never resent', 'failed' === camp_item( 'mail.uncertain@x.example.invalid' )['status'] );

// M3 classification is by message text: a DATA-stage refusal is not treated as before-send.
camp_check( 'M3 classify: DATA refusal is not before-send', false === TTLB_Camp_Transport::failed_before_send( 'SMTP Error: data not accepted.' ) && true === TTLB_Camp_Transport::failed_before_send( 'Could not instantiate mail function.' ) );

// M2: cancel after the tick queued the items: nothing sent afterwards, items and broadcast cancelled.
camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'can1@x.example.invalid', 'C1' ), camp_lead( 'can2@x.example.invalid', 'C2' ) );
camp_settings( array( 'max_per_hour' => 120 ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->configured = false;
TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'M2 cancel after queueing: two items queued first', 2 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE status = 'queued'" ) );
TTLB_Camp_Service::cancel_broadcast( $bc );
$GLOBALS['camp_transport']->configured = true;
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'M2 cancel after queueing: queued items cancelled and nothing sent', 2 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE status = 'cancelled' AND ref_id = %s", array( $bc ) ) && 0 === count( $GLOBALS['camp_transport']->sent ) && 'cancelled' === camp_row( 'camp_broadcasts', $bc )['status'] );

// M2: cancel before the tick: the tick queues nothing for it.
camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'can3@x.example.invalid', 'C3' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
TTLB_Camp_Service::cancel_broadcast( $bc );
TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'M2 cancel before the tick: nothing queued, nothing sent', 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) ) && 0 === count( $GLOBALS['camp_transport']->sent ) );

// M2 send guard: a queued item whose broadcast is no longer 'sending' is cancelled by the send loop, never sent.
camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'guard@x.example.invalid', 'G' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->configured = false;
TTLB_Camp_Engine::tick( CAMP_T0 );
$GLOBALS['wpdb']->update( TTLB_Db::table( 'camp_broadcasts' ), array( 'status' => 'cancelled' ), array( 'id' => $bc ) ); // Simulates a cancel that committed without its item update.
$GLOBALS['camp_transport']->configured = true;
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'M2 send guard: item of a non-sending broadcast is cancelled and not sent', 'cancelled' === camp_item( 'guard@x.example.invalid' )['status'] && 0 === count( $GLOBALS['camp_transport']->sent ) );

// M1: a second schedule of the same broadcast is refused; recipients are queued once.
camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'once1@x.example.invalid', 'O1' ), camp_lead( 'once2@x.example.invalid', 'O2' ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$e = camp_catch( static function () use ( $bc ) { TTLB_Camp_Service::schedule_broadcast( $bc, true, null ); } );
camp_check( 'M1 second schedule refused (not_schedulable)', $e instanceof TTLB_Camp_Error && 'not_schedulable' === $e->error_code );
TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'M1 recipients queued once', 2 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE ref_id = %s', array( $bc ) ) );
$e = camp_catch( static function () use ( $bc ) { TTLB_Camp_Service::update_broadcast( $bc, array( 'name' => 'Late' ) ); } );
camp_check( 'M1 edit of a sending broadcast refused (not_editable)', $e instanceof TTLB_Camp_Error && 'not_editable' === $e->error_code );

// M1 concurrency seam (in-process): a failed write inside the schedule transaction leaves the draft untouched.
camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'seam@x.example.invalid', 'S' ) );
$bc = camp_broadcast( camp_template() );
add_action( 'ttlb_camp_pause', static function ( $point ) {
	if ( 'schedule' === $point ) {
		throw new RuntimeException( 'simulated failure inside the schedule transaction' );
	}
}, 10, 1 );
$e = camp_catch( static function () use ( $bc ) { TTLB_Camp_Service::schedule_broadcast( $bc, true, null ); } );
remove_all_actions( 'ttlb_camp_pause' );
camp_check( 'M1 failure inside the schedule transaction rolls back: still a draft', null !== $e && 'draft' === camp_row( 'camp_broadcasts', $bc )['status'] );

// m4: a failing insert inside the broadcast transaction rolls everything back; the next tick queues all of them once.
camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'ins1@x.example.invalid', 'I1' ), camp_lead( 'ins2@x.example.invalid', 'I2' ) );
camp_settings( array( 'max_per_hour' => 120 ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->configured = false;
$seen = 0;
add_filter( 'ttlb_camp_outbox_insert', static function ( $ok ) use ( &$seen ) {
	++$seen;
	return 2 === $seen ? false : $ok;
}, 10, 1 );
$r = TTLB_Camp_Engine::tick( CAMP_T0 );
remove_all_filters( 'ttlb_camp_outbox_insert' );
camp_check( 'm4 failing insert: the failing broadcast is isolated (no step failure escapes the tick)', ! in_array( 'broadcasts', $r['steps_failed'], true ), implode(',', $r['steps_failed']) );
camp_check( 'm4 failing insert: transaction rolled back (no partial queue, broadcast still scheduled)', 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE ref_id = %s', array( $bc ) ) && 'scheduled' === camp_row( 'camp_broadcasts', $bc )['status'] );
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'm4 failing insert: next tick queues each recipient exactly once', 2 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE ref_id = %s', array( $bc ) ) );

// m2: multibyte folding matches the CRM (email_lower = mb_strtolower) and suppression/plan use the same fold.
$folded = TTLB_Camp_Store::fold( 'JOSÉ.Ñandú@Example.invalid' );
camp_check( 'm2 fold: non-ASCII addresses fold with mb_strtolower', 'josé.ñandú@example.invalid' === $folded );
camp_reset();
TTLB_Camp_Engine::insert_suppression( $folded, 'manual', CAMP_T0 );
camp_check( 'm2 suppression matches a differently cased non-ASCII address', TTLB_Camp_Engine::is_suppressed( TTLB_Camp_Store::fold( 'josé.ÑANDÚ@EXAMPLE.invalid' ) ) );
$nonascii_lead = array_merge( camp_lead( 'JOSÉ.Ñandú@Example.invalid', 'Jo' ), array( 'email_lower' => $folded ) );
$plan_open     = TTLB_Camp_Engine::plan_recipients( TTLB_Camp_Engine::normal_segment( array() ), array( $nonascii_lead ), array() );
camp_check( 'm2 non-ASCII lead is eligible when not suppressed (valid address, folded form used)', 1 === count( $plan_open['eligible'] ) && 'josé.ñandú@example.invalid' === $plan_open['eligible'][0]['email_lower'] );
$plan_sup = TTLB_Camp_Engine::plan_recipients( TTLB_Camp_Engine::normal_segment( array() ), array( $nonascii_lead ), TTLB_Camp_Engine::suppressed_set() );
camp_check( 'm2 non-ASCII lead is excluded when suppressed under the same fold', 0 === count( $plan_sup['eligible'] ) && 1 === $plan_sup['suppressed'] );

// m3: prune by finished time. A failure from a minute ago stays; one finished eight days ago goes.
camp_reset();
$row_base = array( 'kind' => 'drip', 'ref_id' => 'prune-ref', 'subject' => 's', 'body_html' => '', 'body_text' => '', 'attempts' => 3, 'not_before' => TTLB_Camp_Store::dt( CAMP_T0 ), 'status' => 'failed', 'last_error' => 'uncertain' );
$GLOBALS['wpdb']->insert( TTLB_Db::table( 'camp_outbox' ), $row_base + array( 'id' => TTLB_Util::id(), 'to_email' => 'pr1@x.example.invalid', 'email_lower' => 'pr1@x.example.invalid', 'created_at' => TTLB_Camp_Store::dt( CAMP_T0 - 9 * CAMP_DAY ), 'failed_at' => TTLB_Camp_Store::dt( CAMP_T0 - 60 ) ) );
$GLOBALS['wpdb']->insert( TTLB_Db::table( 'camp_outbox' ), $row_base + array( 'id' => TTLB_Util::id(), 'to_email' => 'pr2@x.example.invalid', 'email_lower' => 'pr2@x.example.invalid', 'created_at' => TTLB_Camp_Store::dt( CAMP_T0 - 9 * CAMP_DAY ), 'failed_at' => TTLB_Camp_Store::dt( CAMP_T0 - 8 * CAMP_DAY ) ) );
TTLB_Camp_Engine::tick( CAMP_T0 );
camp_check( 'm3 prune: a failure from a minute ago is kept although created nine days ago', 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE email_lower = 'pr1@x.example.invalid'" ) );
camp_check( 'm3 prune: a failure finished eight days ago is removed', 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE email_lower = 'pr2@x.example.invalid'" ) );

// Retry failed: definite and before-send failures are requeued; uncertain and interrupted ones are never resent.
camp_reset();
$GLOBALS['camp_leads'] = array( camp_lead( 'rt1@x.example.invalid', 'R1' ), camp_lead( 'rt2@x.example.invalid', 'R2' ) );
camp_settings( array( 'max_per_hour' => 120 ) );
$bc = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc, true, null );
$GLOBALS['camp_transport']->configured = false;
TTLB_Camp_Engine::tick( CAMP_T0 );
$GLOBALS['wpdb']->query( $GLOBALS['wpdb']->prepare( "UPDATE " . TTLB_Db::table( 'camp_outbox' ) . " SET status = 'failed', attempts = 3, last_error = '400', failed_at = %s WHERE email_lower = 'rt1@x.example.invalid'", TTLB_Camp_Store::dt( CAMP_T0 ) ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
$GLOBALS['wpdb']->query( $GLOBALS['wpdb']->prepare( "UPDATE " . TTLB_Db::table( 'camp_outbox' ) . " SET status = 'failed', attempts = 1, last_error = 'uncertain', failed_at = %s WHERE email_lower = 'rt2@x.example.invalid'", TTLB_Camp_Store::dt( CAMP_T0 ) ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
$GLOBALS['wpdb']->update( TTLB_Db::table( 'camp_broadcasts' ), array( 'status' => 'done', 'stats_failed' => 2 ), array( 'id' => $bc ) );
$retry = TTLB_Camp_Service::retry_failed( $bc );
camp_check( 'retry: one definite failure requeued, one uncertain left alone', 1 === $retry['requeued'] && 1 === $retry['left_unknown'], json_encode( $retry ) );
camp_check( 'retry: a finished broadcast reopens for sending', 'sending' === camp_row( 'camp_broadcasts', $bc )['status'] );
$GLOBALS['camp_transport']->configured = true;
TTLB_Camp_Engine::tick( CAMP_T0 + 60 );
camp_check( 'retry: only the requeued email is sent; the uncertain one stays failed', 1 === count( $GLOBALS['camp_transport']->sent ) && 'failed' === camp_item( 'rt2@x.example.invalid' )['status'] && 'rt1@x.example.invalid' === $GLOBALS['camp_transport']->sent[0]['to'] );
$GLOBALS['wpdb']->update( TTLB_Db::table( 'camp_broadcasts' ), array( 'status' => 'draft' ), array( 'id' => $bc ) );
$e = camp_catch( static function () use ( $bc ) { TTLB_Camp_Service::retry_failed( $bc ); } );
camp_check( 'retry: a draft cannot be retried (not_retryable)', $e instanceof TTLB_Camp_Error && 'not_retryable' === $e->error_code );

// Merge fields: three or more fields and a repeated field in one template.
$v = TTLB_Camp_Render::merge_values( 'Jo Lee', 'Acme' );
camp_check( 'merge: three fields and a repeat are all replaced', 'Jo Jo Lee Acme Jo' === TTLB_Camp_Render::inline( '{{firstName}} {{name}} {{company}} {{firstName}}', $v ) );
camp_check( 'merge: an HTML render escapes every replaced field', false !== strpos( TTLB_Camp_Render::inline( '{{name}} {{company}} {{name}}', TTLB_Camp_Render::merge_values( '<b>Jo</b>', '<i>Co</i>' ), true ), '&lt;b&gt;Jo&lt;/b&gt; &lt;i&gt;Co&lt;/i&gt; &lt;b&gt;Jo&lt;/b&gt;' ) );
camp_check( 'merge: unknown fields reported once each, repeats included', array( 'phone' ) === TTLB_Camp_Render::unknown_merge_fields( '{{name}} {{company}} {{firstName}} {{name}} {{ phone }} {{phone}}' ) );

// =============================================================================================
// 14. Importer atomicity and seams (round 2): a failing write rolls the whole import back for every helper (suppression
//     included); dry run equals the real run; a rerun imports nothing and counts existing rows; one failing due broadcast
//     does not starve the next; the test seams are gated.
// =============================================================================================
$import_tables = array( 'camp_templates', 'camp_sequences', 'camp_enrollments', 'camp_reviews', 'camp_broadcasts', 'camp_suppression', 'camp_ids' );
$import_rows   = static function () use ( $import_tables ): int {
	$n = 0;
	foreach ( $import_tables as $t ) {
		$n += camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( $t ) );
	}
	return $n;
};
$import_counts = static function ( array $report ): array {
	unset( $report['dry_run'], $report['secret'], $report['warnings'] );
	return $report;
};

foreach ( array( 'secret', 'template', 'suppression', 'unsubscribe_id', 'sequence', 'enrollment', 'review', 'broadcast' ) as $kind ) {
	camp_reset();
	$seam = static function ( $ok, $k ) use ( $kind ) {
		return $kind === $k ? false : $ok;
	};
	add_filter( 'ttlb_camp_import_write', $seam, 10, 2 );
	$e = camp_catch( static function () use ( $fixture_dir ) { TTLB_Camp_Import::run( $fixture_dir, false ); } );
	remove_filter( 'ttlb_camp_import_write', $seam, 10 );
	camp_check( "import: a failing {$kind} write fails the run (write_failed)", $e instanceof TTLB_Camp_Error && 'write_failed' === $e->error_code, null === $e ? 'no error raised' : (string) $e->error_code );
	camp_check( "import: a failing {$kind} write rolls back everything (no rows, no secret)", 0 === $import_rows() && false === TTLB_Camp_Store::has_secret(), (string) $import_rows() );
}

camp_reset();
$suppression_seam = static function ( $ok, $k ) {
	return 'suppression' === $k ? false : $ok;
};
add_filter( 'ttlb_camp_import_write', $suppression_seam, 10, 2 );
$e = camp_catch( static function () use ( $fixture_dir ) { TTLB_Camp_Import::run( $fixture_dir, true ); } );
remove_filter( 'ttlb_camp_import_write', $suppression_seam, 10 );
camp_check( 'import dry run also fails on a failing suppression write (no silent drop of an unsubscribe)', $e instanceof TTLB_Camp_Error && 'write_failed' === $e->error_code );

camp_reset();
$dry_report  = TTLB_Camp_Import::run( $fixture_dir, true );
$dry_rows    = $import_rows();
$dry_secret  = TTLB_Camp_Store::has_secret();
$real_report = TTLB_Camp_Import::run( $fixture_dir, false );
camp_check( 'import: dry run writes nothing (0 rows and no secret right after the dry run)', 0 === $dry_rows && false === $dry_secret && 'would_store' === $dry_report['secret'] );
camp_check( 'import: dry run and real run report the same counts', $import_counts( $dry_report ) === $import_counts( $real_report ), json_encode( array( $import_counts( $dry_report ), $import_counts( $real_report ) ) ) );
camp_check( 'import: a successful run reports no failed writes anywhere', 0 === (int) $real_report['templates']['failed'] + (int) $real_report['suppression']['failed'] + (int) $real_report['unsubscribe_ids']['failed'] + (int) $real_report['sequences']['failed'] + (int) $real_report['enrollments']['failed'] + (int) $real_report['reviews']['failed'] + (int) $real_report['broadcasts']['failed'] );

$again = TTLB_Camp_Import::run( $fixture_dir, false );
$rerun_ok = 'already_stored_same' === $again['secret'];
foreach ( array( 'templates', 'sequences', 'enrollments', 'suppression', 'reviews', 'unsubscribe_ids' ) as $section ) {
	$rerun_ok = $rerun_ok && 0 === (int) $again[ $section ]['imported'] && (int) $again[ $section ]['existing'] === (int) $real_report[ $section ]['imported'] && 0 === (int) $again[ $section ]['failed'];
}
$rerun_ok = $rerun_ok && 1 === (int) $again['broadcasts']['existing'] && 0 === (int) $again['broadcasts']['draft_imported'];
camp_check( 'import rerun: nothing imported, every row counted as existing, no failures', $rerun_ok, json_encode( $again ) );

$written_row = TTLB_Camp_Engine::write_suppression( 'ws-outcome@x.example.invalid', 'manual', CAMP_T0 );
$again_row   = TTLB_Camp_Engine::write_suppression( 'ws-outcome@x.example.invalid', 'manual', CAMP_T0 );
camp_check( 'write_suppression: a new address is written, then reported as existing', 'written' === $written_row && 'existing' === $again_row );

// One failing due broadcast does not starve the next. The first broadcast's recipient throws inside its queueing
// transaction; that broadcast rolls back and stays scheduled, and the second broadcast still starts in the same tick.
camp_reset();
$GLOBALS['camp_leads'] = array(
	camp_lead( 'boom@x.example.invalid', 'Boom', 'new', array( 'alpha' ) ),
	camp_lead( 'fine@x.example.invalid', 'Fine', 'new', array( 'beta' ) ),
);
$bad_bc  = camp_broadcast( camp_template(), array( 'tags' => array( 'alpha' ) ) );
$good_bc = camp_broadcast( camp_template(), array( 'tags' => array( 'beta' ) ) );
TTLB_Camp_Service::schedule_broadcast( $bad_bc, true, null );
TTLB_Camp_Service::schedule_broadcast( $good_bc, true, null );
$boom_seam = static function ( $ok, $lower ) {
	if ( 'boom@x.example.invalid' === $lower ) {
		throw new RuntimeException( 'simulated failure while queueing' );
	}
	return $ok;
};
add_filter( 'ttlb_camp_outbox_insert', $boom_seam, 10, 2 );
TTLB_Camp_Engine::tick( CAMP_T0 );
remove_filter( 'ttlb_camp_outbox_insert', $boom_seam, 10 );
camp_check( 'due broadcasts: the failing broadcast stays scheduled (rolled back) and queues nothing', 'scheduled' === camp_row( 'camp_broadcasts', $bad_bc )['status'] && 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE ref_id = %s', array( $bad_bc ) ) );
camp_check( 'due broadcasts: the next broadcast in the same tick still starts and queues its recipient', in_array( camp_row( 'camp_broadcasts', $good_bc )['status'], array( 'sending', 'done' ), true ) && 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE ref_id = %s', array( $good_bc ) ) );

// Test seams: honoured locally or with TTLB_ALLOW_TEST_SEAMS; ignored on a non-local site without the constant.
camp_check( 'seam gate: honoured in a local environment', TTLB_Camp_Store::seams_allowed( true, false ) );
camp_check( 'seam gate: honoured when TTLB_ALLOW_TEST_SEAMS is true', TTLB_Camp_Store::seams_allowed( false, true ) );
camp_check( 'seam gate: ignored on a non-local site without the constant', false === TTLB_Camp_Store::seams_allowed( false, false ) );
camp_check( 'seam gate: this environment is local, so the suite can use the seams', TTLB_Util::is_local_env() === TTLB_Camp_Store::seams_enabled() && TTLB_Camp_Store::seams_enabled() );

// =============================================================================================
// 15. Round 3: a failed suppression write is an error everywhere (unsubscribe route and engine, admin add), an already
//     listed address still succeeds, START TRANSACTION failure stops the work, a broadcast that keeps failing to start is
//     marked failed after 5 attempts, and the import counts skipped reviews and unsubscribe-id conflicts.
// =============================================================================================
camp_reset();
$GLOBALS['camp_transport']->configured = false; // Queued mail stays queued, so a cancel can be seen.
$addr_u = 'unsub.fail@x.example.invalid';
$GLOBALS['camp_leads'] = array( camp_lead( $addr_u, 'Unsub Fail' ) );
$bc15 = camp_broadcast( camp_template() );
TTLB_Camp_Service::schedule_broadcast( $bc15, true, null );
TTLB_Camp_Engine::tick( CAMP_T0 );
$unsub_token = TTLB_Camp_Tokens::sign( TTLB_Camp_Store::secret( false ), TTLB_Camp_Store::unsubscribe_id( $addr_u ) );
$fail_addr = static function ( $ok, $lower ) use ( $addr_u ) {
	return $addr_u === $lower ? false : $ok;
};
add_filter( 'ttlb_camp_suppression_write', $fail_addr, 10, 2 );
$e_unsub = camp_catch( static function () use ( $unsub_token ) { TTLB_Camp_Engine::unsubscribe( $unsub_token ); } );
$route_fail = TTLB_Camp_Routes::unsubscribe( new TTLB_Request( 'POST', '/campaigns/unsubscribe', array(), array(), '127.0.0.1', array( 't' => $unsub_token ) ) );
remove_filter( 'ttlb_camp_suppression_write', $fail_addr, 10 );
camp_check( 'unsubscribe with a failing suppression write throws write_failed (not a success)', $e_unsub instanceof TTLB_Camp_Error && 'write_failed' === $e_unsub->error_code );
camp_check( 'unsubscribe route answers 500 and never the success text', 500 === (int) $route_fail->status && false === strpos( (string) wp_json_encode( $route_fail->body ), 'You have been unsubscribed' ), 'status ' . $route_fail->status );
camp_check( 'failed unsubscribe: no suppression row was written', 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) . ' WHERE email_lower = %s', array( $addr_u ) ) );
camp_check( 'failed unsubscribe: queued mail was not cancelled', 'queued' === ( camp_item( $addr_u )['status'] ?? '' ) );

TTLB_Camp_Engine::write_suppression( $addr_u, 'manual', CAMP_T0 ); // Already listed.
$route_existing = TTLB_Camp_Routes::unsubscribe( new TTLB_Request( 'POST', '/campaigns/unsubscribe', array(), array(), '127.0.0.1', array( 't' => $unsub_token ) ) );
camp_check( 'already-listed address: unsubscribe is still a success (ok, not an error)', is_array( $route_existing ) && true === $route_existing['ok'] );
camp_check( 'already-listed address: queued mail is cancelled', 'cancelled' === ( camp_item( $addr_u )['status'] ?? '' ) );

camp_reset();
$adm_addr = 'admin.fail@x.example.invalid';
$fail_adm = static function ( $ok, $lower ) use ( $adm_addr ) {
	return $adm_addr === $lower ? false : $ok;
};
add_filter( 'ttlb_camp_suppression_write', $fail_adm, 10, 2 );
$e_adm = camp_catch( static function () use ( $adm_addr ) { TTLB_Camp_Service::add_suppression( $adm_addr ); } );
remove_filter( 'ttlb_camp_suppression_write', $fail_adm, 10 );
camp_check( 'admin suppression add with a failing write throws write_failed', $e_adm instanceof TTLB_Camp_Error && 'write_failed' === $e_adm->error_code );
camp_check( 'admin suppression add: no row written on failure', 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) . ' WHERE email_lower = %s', array( $adm_addr ) ) );
TTLB_Camp_Service::add_suppression( $adm_addr );
camp_check( 'admin suppression add succeeds and writes the row', 1 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) . ' WHERE email_lower = %s', array( $adm_addr ) ) );
$e_adm_again = camp_catch( static function () use ( $adm_addr ) { TTLB_Camp_Service::add_suppression( $adm_addr ); } );
camp_check( 'admin suppression add of an already-listed address succeeds', null === $e_adm_again );

// START TRANSACTION that fails: the work must not run (writes would otherwise autocommit one by one).
class CampTestNoTxWpdb extends wpdb {
	public function query( $query ) {
		if ( 0 === stripos( ltrim( (string) $query ), 'START TRANSACTION' ) ) {
			return false;
		}
		return parent::query( $query );
	}
}
$real_wpdb = $GLOBALS['wpdb'];
$fake_wpdb = ( new ReflectionClass( 'CampTestNoTxWpdb' ) )->newInstanceWithoutConstructor();
foreach ( ( new ReflectionClass( 'wpdb' ) )->getProperties() as $prop ) {
	if ( ! $prop->isStatic() ) {
		$prop->setAccessible( true );
		$prop->setValue( $fake_wpdb, $prop->getValue( $real_wpdb ) );
	}
}
$tx_ran = false;
$GLOBALS['wpdb'] = $fake_wpdb;
$e_tx = camp_catch( static function () use ( &$tx_ran ) {
	TTLB_Camp_Store::tx( static function () use ( &$tx_ran ) { $tx_ran = true; } );
} );
$GLOBALS['wpdb'] = $real_wpdb;
camp_check( 'START TRANSACTION failure: tx throws and the work never runs', $e_tx instanceof RuntimeException && false === $tx_ran, null === $e_tx ? 'no error' : get_class( $e_tx ) );

// A broadcast that keeps failing to start: stays scheduled for 4 attempts, then is marked failed with a reason code.
camp_reset();
$lim_addr = 'limit.boom@x.example.invalid';
$GLOBALS['camp_leads'] = array( camp_lead( $lim_addr, 'Limit', 'new', array( 'alpha' ) ) );
$lim_bc = camp_broadcast( camp_template(), array( 'tags' => array( 'alpha' ) ) );
TTLB_Camp_Service::schedule_broadcast( $lim_bc, true, null );
$lim_seam = static function ( $ok, $lower ) use ( $lim_addr ) {
	if ( $lim_addr === $lower ) {
		throw new RuntimeException( 'simulated failure while queueing' );
	}
	return $ok;
};
add_filter( 'ttlb_camp_outbox_insert', $lim_seam, 10, 2 );
for ( $i = 1; $i <= 4; $i++ ) {
	TTLB_Camp_Engine::tick( CAMP_T0 + $i );
}
camp_check( 'a broadcast failing 4 times in a row stays scheduled', 'scheduled' === camp_row( 'camp_broadcasts', $lim_bc )['status'] );
TTLB_Camp_Engine::tick( CAMP_T0 + 5 );
remove_filter( 'ttlb_camp_outbox_insert', $lim_seam, 10 );
$lim_row = camp_row( 'camp_broadcasts', $lim_bc );
camp_check( 'after 5 consecutive failures the broadcast is marked failed with a reason code', 'failed' === $lim_row['status'] && 'start_failed:RuntimeException' === $lim_row['cancel_reason'], json_encode( $lim_row['status'] ) );
TTLB_Camp_Engine::tick( CAMP_T0 + 6 );
camp_check( 'a failed broadcast is not retried after it is marked failed', 'failed' === camp_row( 'camp_broadcasts', $lim_bc )['status'] && 0 === camp_count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . ' WHERE ref_id = %s', array( $lim_bc ) ) );

// Import report: skipped (not scheduled) reviews and unsubscribe-id conflicts are counted, and carry no values.
camp_reset();
$imp_data = json_decode( (string) file_get_contents( $fixture_dir . '/campaigns.json' ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
$imp_data['reviews'][0]['status'] = 'sent';
$imp_dir = sys_get_temp_dir() . '/ttlb-import-' . bin2hex( random_bytes( 4 ) );
mkdir( $imp_dir, 0700, true );
file_put_contents( $imp_dir . '/campaigns.json', (string) wp_json_encode( $imp_data ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
$GLOBALS['wpdb']->insert( TTLB_Db::table( 'camp_ids' ), array( 'email_lower' => 'other.owner@x.example.invalid', 'token_id' => 'BBBBBBBBBBBBBBBB', 'created_at' => TTLB_Camp_Store::dt( CAMP_T0 ) ) );
$imp_report = TTLB_Camp_Import::run( $imp_dir, false );
camp_check( 'import report counts a skipped non-scheduled review', 1 === (int) $imp_report['reviews']['not_scheduled_skipped'] && 0 === (int) $imp_report['reviews']['imported'], json_encode( $imp_report['reviews'] ) );
camp_check( 'import report counts an unsubscribe-id conflict', 1 === (int) $imp_report['unsubscribe_ids']['conflict'], json_encode( $imp_report['unsubscribe_ids'] ) );
camp_check( 'import report carries counts only (no address or token in the report)', false === strpos( (string) wp_json_encode( $imp_report ), 'reader.legacy@' ) && false === strpos( (string) wp_json_encode( $imp_report ), 'BBBBBBBBBBBBBBBB' ) );
unlink( $imp_dir . '/campaigns.json' ); // phpcs:ignore WordPress.WP.AlternativeFunctions.unlink_unlink
rmdir( $imp_dir ); // phpcs:ignore WordPress.WP.AlternativeFunctions.rmdir_rmdir

// Cleanup of the importer state (campaign tables only).
camp_reset();

// =============================================================================================
// Summary
// =============================================================================================
@unlink( $log_file ); // phpcs:ignore WordPress.WP.AlternativeFunctions.unlink_unlink -- temporary test log.
$r = $GLOBALS['camp_t'];
echo "\nRESULT  pass={$r['pass']}  fail={$r['fail']}  total=" . ( $r['pass'] + $r['fail'] ) . "\n";
if ( $r['fail'] > 0 ) {
	echo 'FAILED: ' . implode( ' | ', $r['failed'] ) . "\n";
	exit( 1 );
}
exit( 0 );
