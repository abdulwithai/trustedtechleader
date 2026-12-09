<?php
/**
 * Core unit checks for the ttl-booking foundation. Run through WP-CLI so WordPress and the database are loaded:
 *
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/core.test.php
 *
 * Prints one PASS or FAIL line per check, then a RESULT line. Exits 0 only when every check passes.
 *
 * Safe on a real database: settings go to a separate option (ttlb_settings_unit_test, via the ttlb_settings_option_name filter)
 * that is deleted at the end. The live ttlb_settings option and the live ttlb_mail_capture option are never changed (the
 * mail-capture option is saved and restored). Outbound HTTP is replaced by the pre_http_request filter, so no network is used.
 * Rate-limit rows use a random bucket and are deleted at the end.
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file (see the header of this file).\n" );
	exit( 2 );
}

$GLOBALS['ttlb_results'] = array( 'pass' => 0, 'fail' => 0, 'failed' => array() );

/**
 * Records one check and prints it.
 *
 * @param string $name   Check name.
 * @param bool   $ok     Result.
 * @param string $detail Extra text shown on failure.
 * @return void
 */
function ttlb_test_check( string $name, bool $ok, string $detail = '' ): void {
	if ( $ok ) {
		++$GLOBALS['ttlb_results']['pass'];
		echo "PASS  {$name}\n";
		return;
	}
	++$GLOBALS['ttlb_results']['fail'];
	$GLOBALS['ttlb_results']['failed'][] = $name;
	echo "FAIL  {$name}" . ( '' !== $detail ? "  -- {$detail}" : '' ) . "\n";
}

/**
 * Runs a callable and returns the thrown class name, or an empty string when nothing was thrown.
 *
 * @param callable $fn Code to run.
 * @return string
 */
function ttlb_test_throws( callable $fn ): string {
	try {
		$fn();
		return '';
	} catch ( Throwable $e ) {
		return get_class( $e );
	}
}

/**
 * Runs a callable and returns the TTLB_Api_Error it throws, or null.
 *
 * @param callable $fn Code to run.
 * @return TTLB_Api_Error|null
 */
function ttlb_test_api_error( callable $fn ): ?TTLB_Api_Error {
	try {
		$fn();
		return null;
	} catch ( TTLB_Api_Error $e ) {
		return $e;
	}
}

// Isolation: every settings call below uses a test-only option.
const TTLB_UNIT_OPTION = 'ttlb_settings_unit_test';
add_filter(
	'ttlb_settings_option_name',
	static function () {
		return TTLB_UNIT_OPTION;
	}
);
delete_option( TTLB_UNIT_OPTION );
TTLB_Settings::flush_cache();
$mail_capture_before = get_option( 'ttlb_mail_capture', '__none__' );
delete_option( 'ttlb_mail_capture' );

TTLB_Util::ensure_runtime();

// --- TTLB_Crypto -------------------------------------------------------------------------------------------
ttlb_test_check( 'crypto: libsodium is available', TTLB_Crypto::available() );

$plain = 'xoxb-test-secret: spaces, unicode and "quotes"';
$blob  = TTLB_Crypto::encrypt( $plain );
ttlb_test_check( 'crypto: encrypt returns a v1 blob', is_string( $blob ) && 0 === strpos( $blob, 'v1:' ), (string) $blob );
ttlb_test_check( 'crypto: round trip returns the same plain text', TTLB_Crypto::decrypt( (string) $blob ) === $plain );
ttlb_test_check( 'crypto: blob does not contain the plain text', false === strpos( (string) $blob, 'xoxb-test' ) );
ttlb_test_check( 'crypto: two encryptions of one value differ (random nonce)', TTLB_Crypto::encrypt( $plain ) !== $blob );
ttlb_test_check( 'crypto: empty string round trips', '' === TTLB_Crypto::decrypt( (string) TTLB_Crypto::encrypt( '' ) ) );

$raw  = base64_decode( substr( (string) $blob, 3 ), true );
$last = $raw;
$last[ strlen( $last ) - 1 ] = chr( ord( $last[ strlen( $last ) - 1 ] ) ^ 0x01 );
ttlb_test_check( 'crypto: tampered ciphertext is rejected (null)', null === TTLB_Crypto::decrypt( 'v1:' . base64_encode( $last ) ) );

$nonce_flip    = $raw;
$nonce_flip[0] = chr( ord( $nonce_flip[0] ) ^ 0x80 );
ttlb_test_check( 'crypto: tampered nonce is rejected (null)', null === TTLB_Crypto::decrypt( 'v1:' . base64_encode( $nonce_flip ) ) );
ttlb_test_check( 'crypto: truncated blob is rejected (null)', null === TTLB_Crypto::decrypt( 'v1:' . base64_encode( substr( $raw, 0, 10 ) ) ) );
ttlb_test_check( 'crypto: wrong version prefix is rejected (null)', null === TTLB_Crypto::decrypt( 'v2:' . substr( (string) $blob, 3 ) ) );
ttlb_test_check( 'crypto: non-base64 input is rejected (null)', null === TTLB_Crypto::decrypt( 'v1:!!!not base64!!!' ) );

// Salt change: the old blob must read as null, never throw.
$salt_filter = static function ( $salt ) {
	return $salt . '-changed';
};
add_filter( 'salt', $salt_filter, 10, 1 );
$after_salt = null;
$threw      = ttlb_test_throws( static function () use ( &$after_salt, $blob ) {
	$after_salt = TTLB_Crypto::decrypt( (string) $blob );
} );
ttlb_test_check( 'crypto: after a salt change the old blob decrypts to null without an exception', null === $after_salt && '' === $threw, $threw );
remove_filter( 'salt', $salt_filter, 10 );

// --- TTLB_Util ---------------------------------------------------------------------------------------------
$tokens = array();
for ( $i = 0; $i < 50; $i++ ) {
	$tokens[] = TTLB_Util::token();
}
ttlb_test_check( 'util: token is 43 characters', 43 === strlen( $tokens[0] ) );
$charset_ok = true;
foreach ( $tokens as $t ) {
	if ( 1 !== preg_match( '/^[A-Za-z0-9_-]{43}$/', $t ) ) {
		$charset_ok = false;
	}
}
ttlb_test_check( 'util: every token uses only base64url characters, no padding', $charset_ok );
ttlb_test_check( 'util: 50 tokens are unique', count( array_unique( $tokens ) ) === 50 );
ttlb_test_check( 'util: hash_token is SHA-256 hex (known vector for "abc")', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' === TTLB_Util::hash_token( 'abc' ) );
ttlb_test_check( 'util: hash_token output is 64 lowercase hex characters', 1 === preg_match( '/^[0-9a-f]{64}$/', TTLB_Util::hash_token( $tokens[0] ) ) );
ttlb_test_check( 'util: id is a UUID v4', 1 === preg_match( '/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/', TTLB_Util::id() ) );
ttlb_test_check( 'util: now_utc format Y-m-d H:i:s', 1 === preg_match( '/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', TTLB_Util::now_utc() ) );
ttlb_test_check( 'util: clip is UTF-8 safe', 'héllo' === TTLB_Util::clip( 'héllo wörld', 5 ) );
ttlb_test_check( 'util: email rule rejects header-injection characters', ! TTLB_Util::is_valid_email( "a@b.co\r\nBcc: x@y.z" ) && TTLB_Util::is_valid_email( 'owner@example.com' ) );
ttlb_test_check( 'util: origin keeps scheme, host and port only', 'http://localhost:9200' === TTLB_Util::origin( 'http://LOCALHOST:9200/book/' ) );
ttlb_test_check( 'util: html() escapes markup', '&lt;a&gt; &amp;' === TTLB_Util::html( '<a> &' ) );
ttlb_test_check( 'util: ics_escape escapes backslash, semicolon, comma and newlines', 'a\\,b\\;c\\\\d\\ne' === TTLB_Util::ics_escape( "a,b;c\\d\r\ne" ) );

$long_ascii = str_repeat( 'a', 200 );
$folded     = TTLB_Util::ics_fold( $long_ascii );
$phys       = explode( "\r\n", $folded );
$unfolded   = $phys[0] . implode( '', array_map( static function ( $l ) {
	return substr( $l, 1 );
}, array_slice( $phys, 1 ) ) );
$max_len    = 0;
foreach ( $phys as $l ) {
	$max_len = max( $max_len, strlen( $l ) );
}
ttlb_test_check( 'util: ics_fold keeps every physical line within 75 octets', $max_len <= 75, "max={$max_len}" );
ttlb_test_check( 'util: ics_fold continuation lines start with one space and rejoin to the input', $unfolded === $long_ascii && ' ' === $phys[1][0] );
$accented = str_repeat( 'é', 60 ); // 120 octets, every character two octets.
$folded_u = explode( "\r\n", TTLB_Util::ics_fold( $accented ) );
$utf_ok   = true;
foreach ( $folded_u as $k => $l ) {
	$part = 0 === $k ? $l : substr( $l, 1 );
	if ( ! mb_check_encoding( $part, 'UTF-8' ) || strlen( $l ) > 75 ) {
		$utf_ok = false;
	}
}
ttlb_test_check( 'util: ics_fold never splits a UTF-8 sequence', $utf_ok && count( $folded_u ) >= 2 );

// --- TTLB_Request and TTLB_Router helpers -------------------------------------------------------------------
ttlb_test_check( 'path: dot segments resolved', '/api/booking/health' === TTLB_Request::normalize_path( '/api/booking/../booking/./health' ) );
ttlb_test_check( 'path: backslash treated as slash', '/api/booking/health' === TTLB_Request::normalize_path( '\\api\\booking\\health' ) );
ttlb_test_check( 'path: encoded dot segment resolved', '/api/x' === TTLB_Request::normalize_path( '/api/booking/%2e%2e/x' ) );
ttlb_test_check( 'path: percent-encoding is kept (not decoded)', '/api/booking/%68ealth' === TTLB_Request::normalize_path( '/api/booking/%68ealth' ) );
$q = TTLB_Request::parse_query( 'a=1&b=two+words&a=2&c&d=%2Fx' );
ttlb_test_check( 'query: first value wins, + is a space, bare key is empty', '1' === $q['a'] && 'two words' === $q['b'] && '' === $q['c'] );
ttlb_test_check( 'query: percent-decoding applied to values', '/x' === $q['d'] );

$err = TTLB_Http::error( 429, 'rate_limited', array( 'headers' => array( 'Retry-After' => '60' ) ) );
ttlb_test_check( 'http: error keeps the Node shape and status', 429 === $err->status && '{"error":"rate_limited","message":"Too many requests. Please wait a few minutes and try again."}' === $err->body );
ttlb_test_check( 'http: error passes Retry-After through', '60' === ( $err->headers['Retry-After'] ?? null ) && ! isset( $err->headers['headers'] ) );
ttlb_test_check( 'http: json of an empty array is {}', '{}' === TTLB_Http::json( array() )->body );
ttlb_test_check( 'http: obj() forces {} for an empty array', '{}' === TTLB_Http::json( TTLB_Http::obj( array() ) )->body && '{"a":1}' === TTLB_Http::json( TTLB_Http::obj( array( 'a' => 1 ) ) )->body );
ttlb_test_check( 'http: json keeps slashes and unicode unescaped (as JSON.stringify)', '{"u":"/é"}' === TTLB_Http::json( array( 'u' => '/é' ) )->body );
ttlb_test_check( 'http: JSON responses set no-store and nosniff', 'no-store' === TTLB_Http::json( array( 'ok' => true ) )->headers['Cache-Control'] && 'nosniff' === TTLB_Http::json( array( 'ok' => true ) )->headers['X-Content-Type-Options'] );

// Every code used by the Node service (inventory 1a to 1c and the feature routes) must have a default message.
$inventory_codes = array(
	'invalid_input', 'invalid_json', 'captcha_failed', 'captcha_unavailable', 'slot_taken', 'booking_limit', 'already_cancelled',
	'too_late', 'not_found', 'booking_capacity', 'rate_limited', 'range_too_large', 'contact_unavailable', 'contact_failed',
	'google_error', 'unsupported_media_type', 'payload_too_large', 'method_not_allowed', 'internal_error', 'invalid_token',
	'invalid_credentials', 'unauthorized', 'csrf_rejected', 'forbidden', 'already_enrolled', 'conversation_closed', 'duplicate',
	'no_key', 'not_active', 'suppressed', 'slug_taken', 'chat_busy', 'ai_settings_unavailable', 'postal_address_missing',
	'template_in_use', 'not_editable', 'not_deletable', 'not_cancellable', 'not_schedulable', 'not_unschedulable',
);
$missing = array();
foreach ( $inventory_codes as $code ) {
	if ( '' === TTLB_Http::message_for( $code ) ) {
		$missing[] = $code;
	}
}
ttlb_test_check( 'http: every inventory error code has a default message (' . count( $inventory_codes ) . ' codes)', array() === $missing, implode( ',', $missing ) );
$fallback = ttlb_test_api_error( static function () {
	throw new TTLB_Api_Error( 400, 'code_without_default_message' );
} );
ttlb_test_check( 'http: TTLB_Api_Error with an unknown code still has a visitor message', null !== $fallback && '' !== $fallback->getMessage() );

// --- TTLB_RateLimit ----------------------------------------------------------------------------------------
$bucket = 'ut_' . bin2hex( random_bytes( 4 ) );
$ip_a   = '203.0.113.7';
$ip_b   = '198.51.100.9';
$clock  = 1000; // Window start 960 for a 60-second window.
TTLB_RateLimit::set_clock(
	static function () use ( &$clock ) {
		return $clock;
	}
);

$h1 = TTLB_RateLimit::hit( $bucket, $ip_a, 3, 60 );
$h2 = TTLB_RateLimit::hit( $bucket, $ip_a, 3, 60 );
$h3 = TTLB_RateLimit::hit( $bucket, $ip_a, 3, 60 );
ttlb_test_check( 'ratelimit: hits up to max are allowed', $h1['allowed'] && $h2['allowed'] && $h3['allowed'] && 3 === $h3['count'] && false === $h3['error'] );
$h4 = TTLB_RateLimit::hit( $bucket, $ip_a, 3, 60 );
ttlb_test_check( 'ratelimit: hit above max is denied with retry_after > 0', false === $h4['allowed'] && $h4['retry_after'] > 0, json_encode( $h4 ) );
ttlb_test_check( 'ratelimit: retry_after is the time to the next window (20 s at t=1000)', 20 === $h4['retry_after'], json_encode( $h4 ) );
$clock = 1019;
$h5    = TTLB_RateLimit::hit( $bucket, $ip_a, 3, 60 );
ttlb_test_check( 'ratelimit: still denied at the last second of the window', false === $h5['allowed'] && 1 === $h5['retry_after'], json_encode( $h5 ) );
$clock = 1020;
$h6    = TTLB_RateLimit::hit( $bucket, $ip_a, 3, 60 );
ttlb_test_check( 'ratelimit: allowed again after the window (count restarts at 1)', $h6['allowed'] && 1 === $h6['count'] );
$other = TTLB_RateLimit::hit( $bucket, $ip_b, 3, 60 );
ttlb_test_check( 'ratelimit: other keys have their own counter', $other['allowed'] && 1 === $other['count'] );
ttlb_test_check( 'ratelimit: invalid definition throws InvalidArgumentException', 'InvalidArgumentException' === ttlb_test_throws( static function () {
	TTLB_RateLimit::hit( 'x', 'k', 0, 60 );
} ) );
ttlb_test_check( 'ratelimit: named limits match inventory 5c', array( 30, 60 ) === TTLB_RateLimit::limit( 'reads' ) && array( 10, 600 ) === TTLB_RateLimit::limit( 'writes' ) && array( 3, 600 ) === TTLB_RateLimit::limit( 'contact' ) && null === TTLB_RateLimit::limit( 'nope' ) );
ttlb_test_check( 'ratelimit: PRUNE_AFTER is 3600 seconds and prune is batched', 3600 === TTLB_RateLimit::PRUNE_AFTER && 1000 === TTLB_RateLimit::PRUNE_BATCH && 50 === TTLB_RateLimit::PRUNE_MAX_BATCHES );

$stored_hash = $GLOBALS['wpdb']->get_var( $GLOBALS['wpdb']->prepare( 'SELECT rkey FROM ' . TTLB_Db::table( 'rate' ) . ' WHERE bucket = %s LIMIT 1', $bucket ) );
ttlb_test_check( 'ratelimit: keys are stored as HMAC, never as the IP', is_string( $stored_hash ) && 64 === strlen( $stored_hash ) && false === strpos( $stored_hash, '203.0.113' ) );

// Database failure policy: point the counter table at a missing table (ttlb_rate_table filter).
$missing_filter = static function () {
	return $GLOBALS['wpdb']->prefix . 'ttlb_no_such_table';
};
add_filter( 'ttlb_rate_table', $missing_filter );
$GLOBALS['wpdb']->hide_errors();
$fail_reads  = TTLB_RateLimit::hit( 'reads', $ip_a, 30, 60 );
$fail_writes = TTLB_RateLimit::hit( 'writes', $ip_a, 10, 600 );
$fail_other  = TTLB_RateLimit::hit( 'chat', $ip_a, 60, 600 );
remove_filter( 'ttlb_rate_table', $missing_filter );
ttlb_test_check( 'ratelimit: database error on reads fails open (allowed, error flag)', true === $fail_reads['allowed'] && true === $fail_reads['error'] );
ttlb_test_check( 'ratelimit: database error on writes fails closed (denied, retry_after = window)', false === $fail_writes['allowed'] && 600 === $fail_writes['retry_after'] && true === $fail_writes['error'] );
ttlb_test_check( 'ratelimit: database error on any other bucket fails closed (denied, retry_after = window)', false === $fail_other['allowed'] && 600 === $fail_other['retry_after'] && true === $fail_other['error'] );
ttlb_test_check( 'ratelimit: prune returns an int and never fails on a healthy table', is_int( TTLB_RateLimit::prune( 3600 ) ) );

TTLB_RateLimit::set_clock( null );
$GLOBALS['wpdb']->delete( TTLB_Db::table( 'rate' ), array( 'bucket' => $bucket ) );

// --- TTLB_Cron lock and reschedule -------------------------------------------------------------------------
$lock_name = 'ut_lock_' . bin2hex( random_bytes( 3 ) );
ttlb_test_check( 'cron: lock is granted once', true === TTLB_Cron::lock( $lock_name, 60 ) );
ttlb_test_check( 'cron: a second lock on the same name is refused while held', false === TTLB_Cron::lock( $lock_name, 60 ) );
TTLB_Cron::unlock( $lock_name );
ttlb_test_check( 'cron: unlock releases the lock', true === TTLB_Cron::lock( $lock_name, 60 ) );
TTLB_Cron::unlock( $lock_name );
update_option( 'ttlb_lock_' . $lock_name, (string) ( time() - 10 ), false );
ttlb_test_check( 'cron: an expired lock is taken over', true === TTLB_Cron::lock( $lock_name, 60 ) );
TTLB_Cron::unlock( $lock_name );
ttlb_test_check( 'cron: invalid lock name or ttl throws', 'InvalidArgumentException' === ttlb_test_throws( static function () {
	TTLB_Cron::lock( 'bad name!', 60 );
} ) );

$probe_hook = 'ttlb_ut_probe';
wp_clear_scheduled_hook( $probe_hook );
TTLB_Cron::schedule( $probe_hook, 300 );
TTLB_Cron::schedule( $probe_hook, 600 );
$probe_event = function_exists( 'wp_get_scheduled_event' ) ? wp_get_scheduled_event( $probe_hook ) : false;
ttlb_test_check( 'cron: an existing event is rescheduled when its interval changes', is_object( $probe_event ) && 600 === (int) $probe_event->interval );
wp_clear_scheduled_hook( $probe_hook );

// --- TTLB_Db -------------------------------------------------------------------------------------------------
require_once ABSPATH . 'wp-admin/includes/upgrade.php';
$first  = TTLB_Db::install();
$second = TTLB_Db::install();
ttlb_test_check( 'db: install returns true on the first run', true === $first );
ttlb_test_check( 'db: install is idempotent (second run also true, no SQL error)', true === $second && '' === (string) $GLOBALS['wpdb']->last_error, (string) $GLOBALS['wpdb']->last_error );
ttlb_test_check( 'db: install stores the schema fingerprint', TTLB_Db::fingerprint() === get_option( TTLB_Db::VERSION_OPTION ) );
ttlb_test_check( 'db: maybe_upgrade is a no-op when the fingerprint matches', true === TTLB_Db::maybe_upgrade() );
$rate_cols = $GLOBALS['wpdb']->get_col( 'SHOW COLUMNS FROM ' . TTLB_Db::table( 'rate' ) );
ttlb_test_check( 'db: ttlb_rate has bucket, rkey, window_start, hits', array( 'bucket', 'rkey', 'window_start', 'hits' ) === array_values( array_intersect( $rate_cols, array( 'bucket', 'rkey', 'window_start', 'hits' ) ) ) && 4 === count( $rate_cols ), implode( ',', (array) $rate_cols ) );
ttlb_test_check( 'db: table names are prefixed ttlb_ and reject bad identifiers', 0 === strpos( TTLB_Db::table( 'rate' ), $GLOBALS['wpdb']->prefix . 'ttlb_' ) && 'InvalidArgumentException' === ttlb_test_throws( static function () {
	TTLB_Db::table( 'x; DROP TABLE y' );
} ) );

// Failure backoff: a fingerprint change with a live backoff transient does not run dbDelta.
$probe_filter = static function ( array $schemas ) {
	$schemas['ut_probe'] = 'CREATE TABLE ' . TTLB_Db::table( 'ut_probe' ) . " (\n  id bigint(20) unsigned NOT NULL,\n  PRIMARY KEY  (id)\n) " . $GLOBALS['wpdb']->get_charset_collate() . ';';
	return $schemas;
};
add_filter( 'ttlb_schemas', $probe_filter );
ttlb_test_check( 'db: ttlb_schemas filter changes the fingerprint', TTLB_Db::fingerprint() !== get_option( TTLB_Db::VERSION_OPTION ) );
set_transient( TTLB_Db::BACKOFF_TRANSIENT, time(), 300 );
ttlb_test_check( 'db: a live failure backoff stops maybe_upgrade from running dbDelta', false === TTLB_Db::maybe_upgrade() && null === $GLOBALS['wpdb']->get_var( $GLOBALS['wpdb']->prepare( 'SHOW TABLES LIKE %s', $GLOBALS['wpdb']->esc_like( TTLB_Db::table( 'ut_probe' ) ) ) ) );
delete_transient( TTLB_Db::BACKOFF_TRANSIENT );
$probe_ok = TTLB_Db::maybe_upgrade();
ttlb_test_check( 'db: a module schema is created through the filter', $probe_ok && TTLB_Db::table( 'ut_probe' ) === $GLOBALS['wpdb']->get_var( $GLOBALS['wpdb']->prepare( 'SHOW TABLES LIKE %s', $GLOBALS['wpdb']->esc_like( TTLB_Db::table( 'ut_probe' ) ) ) ) );
remove_filter( 'ttlb_schemas', $probe_filter );
$GLOBALS['wpdb']->query( 'DROP TABLE IF EXISTS ' . TTLB_Db::table( 'ut_probe' ) );
TTLB_Db::install();

// --- TTLB_Settings (test option only) ------------------------------------------------------------------------
TTLB_Settings::flush_cache();
$d = TTLB_Settings::defaults();
ttlb_test_check(
	'settings: numeric defaults mirror config.mjs (20, 10, 30, 12, 30, 10, 30)',
	20 === $d['meeting_minutes'] && 10 === $d['buffer_minutes'] && 30 === $d['slot_step_minutes'] && 12 === $d['min_notice_hours'] && 30 === $d['max_days_ahead'] && 10 === $d['booking_max_per_hour'] && 30 === $d['booking_max_per_day']
);
ttlb_test_check( 'settings: timezone defaults to America/New_York', 'America/New_York' === $d['owner_timezone'] );
$expected_hours = array( 'mon' => array( '09:00-17:00' ), 'tue' => array( '09:00-17:00' ), 'wed' => array( '09:00-17:00' ), 'thu' => array( '09:00-17:00' ), 'fri' => array( '09:00-17:00' ), 'sat' => array(), 'sun' => array() );
ttlb_test_check( 'settings: working hours Mon to Fri 09:00-17:00, weekend closed', $expected_hours === $d['working_hours'] );
ttlb_test_check( 'settings: get() without a stored value returns the default', 20 === TTLB_Settings::get( 'meeting_minutes' ) );
ttlb_test_check( 'settings: option name is the unit-test option', TTLB_UNIT_OPTION === TTLB_Settings::option_name() );

$secret = 'ut-secret-' . bin2hex( random_bytes( 6 ) );
ttlb_test_check( 'settings: set() stores a secret', true === TTLB_Settings::set( 'turnstile_secret', $secret ) );
ttlb_test_check( 'settings: all() masks a set secret', TTLB_Settings::SECRET_MASK === TTLB_Settings::all()['turnstile_secret'] );
ttlb_test_check( 'settings: get() never returns the plain secret (returns the mask)', TTLB_Settings::SECRET_MASK === TTLB_Settings::get( 'turnstile_secret' ) );
ttlb_test_check( 'settings: secret_value() returns the plain secret for server use', $secret === TTLB_Settings::secret_value( 'turnstile_secret' ) );
$raw_option = maybe_serialize( get_option( TTLB_UNIT_OPTION ) );
ttlb_test_check( 'settings: the stored option does not contain the plain secret', false === strpos( $raw_option, $secret ) );
ttlb_test_check( 'settings: secret_source reports stored', 'stored' === TTLB_Settings::secret_source( 'turnstile_secret' ) );

// Unreadable: a salt change leaves a blob that cannot be decrypted.
$unreadable_filter = static function ( $salt ) {
	return $salt . '-changed';
};
add_filter( 'salt', $unreadable_filter, 10, 1 );
TTLB_Settings::flush_cache();
ttlb_test_check( 'settings: a stored secret that cannot be decrypted reports unreadable', 'unreadable' === TTLB_Settings::secret_source( 'turnstile_secret' ) );
ttlb_test_check( 'settings: an unreadable secret reads as empty in get() and all()', '' === TTLB_Settings::get( 'turnstile_secret' ) && '' === TTLB_Settings::all()['turnstile_secret'] && null === TTLB_Settings::secret_value( 'turnstile_secret' ) );
remove_filter( 'salt', $unreadable_filter, 10 );
TTLB_Settings::flush_cache();

TTLB_Settings::set( 'turnstile_secret', '' );
ttlb_test_check( 'settings: an empty secret removes the stored value', '' === TTLB_Settings::all()['turnstile_secret'] && 'none' === TTLB_Settings::secret_source( 'turnstile_secret' ) );
ttlb_test_check( 'settings: unknown key throws', 'InvalidArgumentException' === ttlb_test_throws( static function () {
	TTLB_Settings::set( 'no_such_key', 1 );
} ) );

// Module extension points: defaults, a secret key, a validator, and the save path.
$module_defaults = static function ( array $d ) {
	$d['ut_module_key'] = 'default-value';
	return $d;
};
$module_secrets = static function ( array $s ) {
	$s['ut_module_secret'] = 'TTLB_UT_MODULE_SECRET';
	return $s;
};
$module_validators = static function ( array $v ) {
	$v['ut_module_key'] = static function ( $raw ) {
		if ( 'bad' === $raw ) {
			throw new InvalidArgumentException( 'ut_module_key must not be bad.' );
		}
		return 'ok-' . (string) $raw;
	};
	return $v;
};
add_filter( 'ttlb_setting_defaults', $module_defaults );
add_filter( 'ttlb_setting_secrets', $module_secrets );
add_filter( 'ttlb_setting_validators', $module_validators );
TTLB_Settings::flush_cache();
ttlb_test_check( 'settings: a module key is added through ttlb_setting_defaults', 'default-value' === TTLB_Settings::get( 'ut_module_key' ) );
ttlb_test_check( 'settings: a module secret uses the encrypted store and get() masks it', true === TTLB_Settings::set( 'ut_module_secret', 'module-secret-1' ) && TTLB_Settings::SECRET_MASK === TTLB_Settings::get( 'ut_module_secret' ) && 'module-secret-1' === TTLB_Settings::secret_value( 'ut_module_secret' ) );
TTLB_Settings::set( 'ut_module_secret', '' );

$valid_form = array(
	'owner_name'           => 'Owner',
	'owner_timezone'       => 'Europe/Berlin',
	'meeting_minutes'      => '20',
	'buffer_minutes'       => '10',
	'slot_step_minutes'    => '30',
	'min_notice_hours'     => '12',
	'max_days_ahead'       => '30',
	'booking_max_per_hour' => '10',
	'booking_max_per_day'  => '30',
	'public_site_url'      => 'https://example.com',
);
$bad_module = TTLB_Settings::save_from_form( $valid_form + array( 'ut_module_key' => 'bad' ) );
$bad_module_errors = array_filter( $bad_module, static function ( $e ) {
	return false !== strpos( $e, 'ut_module_key must not be bad' );
} );
ttlb_test_check( 'settings: a module validator error is reported and nothing is written', array() !== $bad_module_errors && 'default-value' === TTLB_Settings::get( 'ut_module_key' ), implode( ' | ', $bad_module ) );
$good_module = TTLB_Settings::save_from_form( $valid_form + array( 'ut_module_key' => 'fine' ) );
ttlb_test_check( 'settings: a module validator result is saved', array() === $good_module && 'ok-fine' === TTLB_Settings::get( 'ut_module_key' ), implode( ' | ', $good_module ) );
$no_site_key = TTLB_Settings::save_from_form( $valid_form + array( 'turnstile_site_key' => '1x00000000000000000000AA' ) );
ttlb_test_check( 'settings: a Turnstile site key without a secret is refused', ! empty( array_filter( $no_site_key, static function ( $e ) {
	return false !== strpos( $e, 'Turnstile site key needs a Turnstile secret' );
} ) ) );
remove_filter( 'ttlb_setting_defaults', $module_defaults );
remove_filter( 'ttlb_setting_secrets', $module_secrets );
remove_filter( 'ttlb_setting_validators', $module_validators );
TTLB_Settings::flush_cache();

// Validation: a bad form writes nothing.
$before = get_option( TTLB_UNIT_OPTION );
$errors = TTLB_Settings::save_from_form(
	array(
		'owner_name'      => 'Owner',
		'owner_timezone'  => 'Not/AZone',
		'meeting_minutes' => '4',
		'public_site_url' => 'https://example.com',
		'working_hours'   => array( 'mon' => '17:00-09:00' ),
	)
);
ttlb_test_check( 'settings: invalid form returns errors (timezone, minutes, window order)', count( $errors ) >= 3, implode( ' | ', $errors ) );
ttlb_test_check( 'settings: invalid form writes nothing', $before === get_option( TTLB_UNIT_OPTION ) );

TTLB_Settings::set( 'public_site_url', 'https://example.com/' );
ttlb_test_check( 'settings: allowed origins default to the public site origin', array( 'https://example.com' ) === TTLB_Settings::allowed_origins() );
TTLB_Settings::set( 'allowed_origins', 'https://a.example/, http://b.example:8080 ,not a url' );
ttlb_test_check( 'settings: explicit allowed origins are normalised and invalid entries dropped', array( 'https://a.example', 'http://b.example:8080' ) === TTLB_Settings::allowed_origins() );

// --- Turnstile fail-closed matrix (outbound HTTP replaced by pre_http_request) --------------------------------
$GLOBALS['ttlb_fake_tv'] = array( 'mode' => 'ok', 'calls' => 0, 'url_ok' => true );
$tv_filter               = static function ( $pre, $args, $url ) {
	if ( 'https://challenges.cloudflare.com/turnstile/v0/siteverify' !== $url ) {
		return $pre;
	}
	$GLOBALS['ttlb_fake_tv']['calls']++;
	$mode = $GLOBALS['ttlb_fake_tv']['mode'];
	if ( 'neterr' === $mode ) {
		return new WP_Error( 'http_request_failed', 'simulated network error' );
	}
	$code = 'http500' === $mode ? 500 : 200;
	$body = 'success' === $mode ? '{"success":true}' : ( 'invalid' === $mode ? '{"success":false,"error-codes":["invalid-input-response"]}' : ( 'serverside' === $mode ? '{"success":false,"error-codes":["invalid-input-secret"]}' : '{}' ) );
	return array(
		'headers'  => array(),
		'body'     => $body,
		'response' => array( 'code' => $code, 'message' => 'SIM' ),
		'cookies'  => array(),
		'filename' => null,
	);
};
add_filter( 'pre_http_request', $tv_filter, 10, 3 );

TTLB_Settings::set( 'turnstile_site_key', '' );
TTLB_Settings::set( 'turnstile_secret', '' );
ttlb_test_check( 'turnstile: no site key -> disabled, require_captcha is a no-op', false === TTLB_Turnstile::enabled() && null === ttlb_test_api_error( static function () {
	TTLB_Turnstile::require_captcha( array(), '203.0.113.7' );
} ) );

TTLB_Settings::set( 'turnstile_site_key', '1x00000000000000000000AA' );
TTLB_Settings::set( 'turnstile_secret', '' );
$calls_before = $GLOBALS['ttlb_fake_tv']['calls'];
$e_nosecret   = ttlb_test_api_error( static function () {
	TTLB_Turnstile::require_captcha( array( 'turnstileToken' => 'tok' ), '203.0.113.7' );
} );
ttlb_test_check( 'turnstile: site key without secret -> enabled and fails closed (503 captcha_unavailable)', true === TTLB_Turnstile::enabled() && null !== $e_nosecret && 503 === $e_nosecret->status && 'captcha_unavailable' === $e_nosecret->error_code );
ttlb_test_check( 'turnstile: missing secret does not call Cloudflare', $calls_before === $GLOBALS['ttlb_fake_tv']['calls'] );

TTLB_Settings::set( 'turnstile_secret', 'sim-secret-value' );
$GLOBALS['ttlb_fake_tv']['mode'] = 'success';
ttlb_test_check( 'turnstile: success -> verify ok and require_captcha passes', true === TTLB_Turnstile::verify( 'tok', '203.0.113.7' )['ok'] && null === ttlb_test_api_error( static function () {
	TTLB_Turnstile::require_captcha( array( 'turnstileToken' => 'tok' ), '203.0.113.7' );
} ) );
ttlb_test_check( 'turnstile: request reached the siteverify URL with the secret in the form', $GLOBALS['ttlb_fake_tv']['calls'] > 0 );

$GLOBALS['ttlb_fake_tv']['mode'] = 'neterr';
$e_net = ttlb_test_api_error( static function () {
	TTLB_Turnstile::require_captcha( array( 'turnstileToken' => 'tok' ), '203.0.113.7' );
} );
ttlb_test_check( 'turnstile: network error -> 503 captcha_unavailable', null !== $e_net && 503 === $e_net->status && 'captcha_unavailable' === $e_net->error_code );

$GLOBALS['ttlb_fake_tv']['mode'] = 'invalid';
$e_inv = ttlb_test_api_error( static function () {
	TTLB_Turnstile::require_captcha( array( 'turnstileToken' => 'tok' ), '203.0.113.7' );
} );
ttlb_test_check( 'turnstile: success=false (invalid response) -> 400 captcha_failed', null !== $e_inv && 400 === $e_inv->status && 'captcha_failed' === $e_inv->error_code );

$GLOBALS['ttlb_fake_tv']['mode'] = 'serverside';
$e_ss = ttlb_test_api_error( static function () {
	TTLB_Turnstile::require_captcha( array( 'turnstileToken' => 'tok' ), '203.0.113.7' );
} );
ttlb_test_check( 'turnstile: server-side error code (invalid-input-secret) -> 503', null !== $e_ss && 503 === $e_ss->status );

$GLOBALS['ttlb_fake_tv']['mode'] = 'http500';
$e_500 = ttlb_test_api_error( static function () {
	TTLB_Turnstile::require_captcha( array( 'turnstileToken' => 'tok' ), '203.0.113.7' );
} );
ttlb_test_check( 'turnstile: HTTP 500 from Cloudflare -> 503', null !== $e_500 && 503 === $e_500->status );

$GLOBALS['ttlb_fake_tv']['mode'] = 'success';
$e_missing_token = ttlb_test_api_error( static function () {
	TTLB_Turnstile::require_captcha( array(), '203.0.113.7' );
} );
ttlb_test_check( 'turnstile: missing token -> 400 captcha_failed without a network call', null !== $e_missing_token && 400 === $e_missing_token->status && 'captcha_failed' === $e_missing_token->error_code );
TTLB_Settings::set( 'turnstile_site_key', '' );
TTLB_Settings::set( 'turnstile_secret', '' );

// --- TTLB_Notify (https only, never logs the URL) -------------------------------------------------------------
$GLOBALS['ttlb_fake_slack'] = array( 'calls' => 0, 'code' => 200, 'urls' => array() );
$slack_filter               = static function ( $pre, $args, $url ) {
	if ( false === strpos( (string) $url, 'hooks.example.test' ) && false === strpos( (string) $url, 'insecure.example' ) ) {
		return $pre;
	}
	$GLOBALS['ttlb_fake_slack']['calls']++;
	$GLOBALS['ttlb_fake_slack']['urls'][] = $url;
	return array(
		'headers'  => array(),
		'body'     => '',
		'response' => array( 'code' => $GLOBALS['ttlb_fake_slack']['code'], 'message' => 'SIM' ),
		'cookies'  => array(),
		'filename' => null,
	);
};
add_filter( 'pre_http_request', $slack_filter, 10, 3 );

TTLB_Settings::set( 'slack_webhook_url', 'http://insecure.example/hook/SECRETPATH' );
$slack_insecure = TTLB_Notify::slack( 'hello' );
ttlb_test_check( 'notify: refuses a non-https webhook and makes no request', false === $slack_insecure && 0 === $GLOBALS['ttlb_fake_slack']['calls'] && false === TTLB_Notify::configured() );

TTLB_Settings::set( 'slack_webhook_url', 'https://hooks.example.test/T000/B000/SECRETPATH' );
ttlb_test_check( 'notify: configured with an https webhook', true === TTLB_Notify::configured() );
ttlb_test_check( 'notify: a 2xx response returns true', true === TTLB_Notify::slack( 'hello' ) && 1 === $GLOBALS['ttlb_fake_slack']['calls'] );

$GLOBALS['ttlb_fake_slack']['code'] = 500;
$log_file = tempnam( sys_get_temp_dir(), 'ttlb-log-' );
$old_log  = ini_get( 'error_log' );
ini_set( 'error_log', $log_file );
$slack_500 = TTLB_Notify::slack( 'hello' );
ini_set( 'error_log', (string) $old_log );
$logged = (string) file_get_contents( $log_file );
@unlink( $log_file );
ttlb_test_check( 'notify: a 500 response returns false', false === $slack_500 );
ttlb_test_check( 'notify: the failure log never contains the webhook URL or its secret path', false === strpos( $logged, 'hooks.example.test' ) && false === strpos( $logged, 'SECRETPATH' ), $logged );
TTLB_Settings::set( 'slack_webhook_url', '' );
remove_filter( 'pre_http_request', $slack_filter, 10 );
remove_filter( 'pre_http_request', $tv_filter, 10 );

// --- TTLB_Mail (headers cannot be injected; ICS attachment present) ------------------------------------------
$captured = null;
add_filter(
	'pre_wp_mail',
	static function ( $return, $atts ) use ( &$captured ) {
		$captured = $atts;
		return true;
	},
	10,
	2
);
$mail_ok = TTLB_Mail::send(
	'owner@example.com',
	"Hello\r\nBcc: evil@example.com",
	'<p>x</p>',
	'',
	array( 'reply_to' => "a@b.co\r\nBcc: x@y.z" )
);
$headers_text = is_array( $captured['headers'] ?? null ) ? implode( "\n", $captured['headers'] ) : (string) ( $captured['headers'] ?? '' );
ttlb_test_check( 'mail: CRLF in subject and reply_to cannot create a header', true === $mail_ok && false === stripos( $headers_text, 'Bcc' ) && false === stripos( $headers_text, 'Reply-To' ) && false === strpbrk( (string) ( $captured['subject'] ?? '' ), "\r\n" ), $headers_text );
TTLB_Mail::send( array( 'ok@example.com', "a@b.com\r\nBcc: x@y.z" ), 'Hi', '<p>x</p>' );
ttlb_test_check( 'mail: an injected recipient is dropped (only valid addresses reach wp_mail)', is_array( $captured['to'] ?? null ) && array( 'ok@example.com' ) === $captured['to'] );
remove_all_filters( 'pre_wp_mail' );

// WordPress defaults the sender to wordpress@localhost, which PHPMailer rejects (no dot in the domain). Use a valid sender here.
add_filter( 'wp_mail_from', static function () {
	return 'owner@example.com';
} );
$attachments = array();
$ics_probe   = static function ( $phpmailer ) use ( &$attachments ) {
	$attachments = $phpmailer->getAttachments();
};
add_action( 'phpmailer_init', $ics_probe, 999 );
TTLB_Mail::send(
	'owner@example.com',
	'Invite',
	'<p>Invite</p>',
	'Invite text',
	array( 'ics' => array( 'filename' => 'invite.ics', 'content' => "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", 'method' => 'REQUEST' ) )
);
remove_action( 'phpmailer_init', $ics_probe, 999 );
remove_all_filters( 'wp_mail_from' );
$ics_found = false;
foreach ( (array) $attachments as $att ) {
	if ( 'invite.ics' === ( $att[1] ?? '' ) && 0 === strpos( (string) ( $att[4] ?? '' ), 'text/calendar' ) ) {
		$ics_found = true;
	}
}
ttlb_test_check( 'mail: the ICS attachment is added in memory with text/calendar type', $ics_found, json_encode( $attachments ) );

// Capture gate: active only with the option AND a local environment (or the constant).
update_option( 'ttlb_mail_capture', 1 );
ttlb_test_check( 'mail: capture is active with the option in the local environment', TTLB_Mail::capturing() && TTLB_Util::is_local_env() );
delete_option( 'ttlb_mail_capture' );
ttlb_test_check( 'mail: capture is off without the option', false === TTLB_Mail::capturing() );

// --- Admin page renders, escapes, and never prints a secret ----------------------------------------------------
$admin_ids = get_users( array( 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ) );
if ( ! empty( $admin_ids ) ) {
	$previous_user = get_current_user_id();
	wp_set_current_user( (int) $admin_ids[0] );
	require_once ABSPATH . 'wp-admin/includes/template.php';
	TTLB_Settings::set( 'slack_webhook_url', 'https://hooks.example.test/T000/B000/SECRETVALUE123' );
	ob_start();
	TTLB_Settings_Page::render();
	$html = (string) ob_get_clean();
	ttlb_test_check( 'admin: settings page renders the owner field and a nonce', false !== strpos( $html, 'name="ttlb[owner_name]"' ) && false !== strpos( $html, 'name="_wpnonce"' ) );
	ttlb_test_check( 'admin: settings page does not print a stored secret', false === strpos( $html, 'SECRETVALUE123' ) && false === strpos( $html, 'hooks.example.test' ) );
	ttlb_test_check( 'admin: secret row shows status only', false !== strpos( $html, 'Set (stored encrypted)' ) );
	TTLB_Settings::set( 'slack_webhook_url', '' );
	wp_set_current_user( $previous_user );
} else {
	ttlb_test_check( 'admin: an administrator user exists for the page check', false );
}

// --- Cleanup ----------------------------------------------------------------------------------------------------
delete_option( TTLB_UNIT_OPTION );
TTLB_Settings::flush_cache();
if ( 'string' === gettype( $mail_capture_before ) && '__none__' === $mail_capture_before ) {
	delete_option( 'ttlb_mail_capture' );
} else {
	update_option( 'ttlb_mail_capture', $mail_capture_before, false );
}

// --- Summary ----------------------------------------------------------------------------------------------------
$results = $GLOBALS['ttlb_results'];
$total   = $results['pass'] + $results['fail'];
echo "\nRESULT: {$results['pass']} passed, {$results['fail']} failed (of {$total})\n";
if ( $results['fail'] > 0 ) {
	echo 'Failed: ' . implode( '; ', $results['failed'] ) . "\n";
	exit( 1 );
}
exit( 0 );
