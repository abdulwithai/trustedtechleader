<?php
/**
 * Shared helpers for the website chat acceptance tests (tests/chat/*.test.php). No framework.
 *
 * Every test file requires this file, then runs its checks through ttlb_t_test(), which catches an unexpected exception and
 * records it as a FAIL so the rest of the file still runs. Output: one "PASS  name" or "FAIL  name -- detail" line per check,
 * "SKIP  name -- reason" for a check that cannot run here, and a final "RESULT: N passed, M failed" line.
 *
 * Run one file with:
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/<file>.test.php
 *
 * Isolation rules used here:
 *  - the fake Gemini transport is the filter ttlb_chat_ai_http; no test reaches the network;
 *  - mail is captured (option ttlb_mail_capture, outbox ttlb_mail_outbox) and a pre_wp_mail guard blocks any other send;
 *  - the lead hook ttlb_lead_event is replaced by a recording listener for the file, then restored;
 *  - conversations are created with a run marker in their name and deleted at the end;
 *  - options and rate-limit rows the tests change are snapshotted and restored.
 *
 * @package TTLB
 */



if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file (see the header of tests/chat/harness.php).\n" );
	exit( 2 );
}

if ( ! isset( $GLOBALS['ttlb_t'] ) ) {
	$GLOBALS['ttlb_t']     = array( 'pass' => 0, 'fail' => 0, 'skip' => 0 );
	$GLOBALS['ttlb_t_run'] = 'R' . bin2hex( random_bytes( 4 ) );
	$GLOBALS['ttlb_t_ai']  = array( 'calls' => array(), 'handler' => null );
	$GLOBALS['ttlb_t_convs'] = array();
	$GLOBALS['ttlb_t_clock'] = 0;
	TTLB_Util::ensure_runtime();

	// Blocks every real mail send from the tests. Mode 'block' pretends success, 'fail' reports a failed send.
	$GLOBALS['ttlb_t_mail_mode'] = 'block';
	add_filter( 'pre_wp_mail', 'ttlb_t_mail_guard', 1, 2 );
	// Fake Gemini transport. Active for the whole run; each test sets the handler it needs.
	add_filter( 'ttlb_chat_ai_http', 'ttlb_t_ai_factory', 10, 1 );
	// Settings seam: every TTLB_Settings read and write in the tests goes to a test option, never the live ttlb_settings.
	add_filter( 'ttlb_settings_option_name', 'ttlb_t_settings_option', 1, 1 );
}

/** Test settings option (the ttlb_settings_option_name seam). The live ttlb_settings option is never written by the tests. */
const TTLB_T_SETTINGS_OPTION = 'ttlb_settings_test';

/**
 * Filter callback for ttlb_settings_option_name: the tests use TTLB_T_SETTINGS_OPTION.
 *
 * @param mixed $name Option name from earlier filters.
 * @return string
 */
function ttlb_t_settings_option( $name ): string {
	unset( $name );
	return TTLB_T_SETTINGS_OPTION;
}

/** Options every chat test file may change. Snapshot and restore them around each file. The live settings option is listed to prove it is untouched. */
const TTLB_T_OPTIONS = array( 'ttlb_chat_settings', 'ttlb_chat_ai', 'ttlb_settings', TTLB_T_SETTINGS_OPTION, 'ttlb_mail_capture', 'ttlb_mail_outbox' );

/** Test-only key values. They have the right shape and are not real keys. */
const TTLB_T_KEY  = 'AIza-TEST-FAKE-KEY-0000000001';
const TTLB_T_KEY2 = 'AIza-TEST-FAKE-KEY-0000000002';

/** Test-only owner address for mail capture. */
const TTLB_T_OWNER = 'owner.test@example.com';

/**
 * Clock origin used by the Node specs: 2026-12-07T12:00:00Z, in milliseconds.
 *
 * @return int
 */
function ttlb_t_start_ms(): int {
	return (int) strtotime( '2026-12-07T12:00:00Z' ) * 1000;
}

/**
 * Records a passing or failing check and prints it.
 *
 * @param string $name   Check name (fixed text, never a key, token or address).
 * @param bool   $ok     Result.
 * @param string $detail Extra text on failure.
 * @return bool The result.
 */
function ttlb_t_check( string $name, bool $ok, string $detail = '' ): bool {
	if ( $ok ) {
		++$GLOBALS['ttlb_t']['pass'];
		echo "PASS  {$name}\n";
		return true;
	}
	++$GLOBALS['ttlb_t']['fail'];
	echo "FAIL  {$name}" . ( '' !== $detail ? "  -- {$detail}" : '' ) . "\n";
	return false;
}

/**
 * Compares two values with === and prints the expected and actual JSON on failure.
 *
 * @param string $name     Check name.
 * @param mixed  $expected Expected value.
 * @param mixed  $actual   Actual value.
 * @return bool
 */
function ttlb_t_eq( string $name, $expected, $actual ): bool {
	$ok     = $expected === $actual;
	$detail = $ok ? '' : 'expected ' . ttlb_t_show( $expected ) . ', got ' . ttlb_t_show( $actual );
	return ttlb_t_check( $name, $ok, $detail );
}

/**
 * Short printable form of a value for failure details.
 *
 * @param mixed $value Value.
 * @return string
 */
function ttlb_t_show( $value ): string {
	$json = wp_json_encode( $value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
	$json = false === $json ? '(unprintable)' : $json;
	return mb_strlen( $json, 'UTF-8' ) > 300 ? mb_substr( $json, 0, 300, 'UTF-8' ) . '...' : $json;
}

/**
 * Records a check that cannot run in this environment. Counted apart from passes.
 *
 * @param string $name   Check name.
 * @param string $reason Why it cannot run.
 * @return void
 */
function ttlb_t_skip( string $name, string $reason ): void {
	++$GLOBALS['ttlb_t']['skip'];
	echo "SKIP  {$name} -- {$reason}\n";
}

/**
 * Runs one test body with a clean slate: this run's conversations removed, the clock stopped, the lead events and the mail
 * outbox emptied, no AI key, the fake transport without a handler, default bot settings. An exception that escapes the body
 * is a FAIL for that test, and the file goes on.
 *
 * @param string   $name Test name.
 * @param callable $body Test body (uses ttlb_t_check).
 * @return void
 */
function ttlb_t_test( string $name, callable $body ): void {
	ttlb_t_reset_between();
	try {
		$body();
	} catch ( Throwable $e ) {
		ttlb_t_check( $name . ' (unexpected exception)', false, get_class( $e ) . ': ' . $e->getMessage() );
	} finally {
		ttlb_t_clock_stop();
	}
}

/**
 * Runs one pure test body (no database state). An escaping exception is a FAIL for that test.
 *
 * @param string   $name Test name.
 * @param callable $body Test body.
 * @return void
 */
function ttlb_t_pure( string $name, callable $body ): void {
	try {
		$body();
	} catch ( Throwable $e ) {
		ttlb_t_check( $name . ' (unexpected exception)', false, get_class( $e ) . ': ' . $e->getMessage() );
	}
}

/**
 * The per-test reset used by ttlb_t_test(). Only this run's rows are touched.
 *
 * @return void
 */
function ttlb_t_reset_between(): void {
	ttlb_t_cleanup();
	ttlb_t_clock_stop();
	// Per-test budgets. The settings file restores its own saved rows at the end of the run.
	ttlb_t_rate_clear( TTLB_Chat_Ai_Settings::TEST_BUCKET );
	ttlb_t_rate_clear( TTLB_Chat_Core::CALLS_BUCKET );
	ttlb_t_lead_reset();
	ttlb_t_ai_setup( null, true, null );
	ttlb_t_ai_reset( ttlb_t_ai_no_handler() );
	update_option( 'ttlb_mail_capture', 1, false );
	update_option( 'ttlb_mail_outbox', array(), false );
	$GLOBALS['ttlb_t_mail_mode'] = 'block';
	ttlb_t_owner_setup();
	ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
}

/**
 * Empties the recording lead store (the listener stays installed).
 *
 * @return void
 */
function ttlb_t_lead_reset(): void {
	$GLOBALS['ttlb_t_leads'] = array(
		'leads'    => array(),
		'by_email' => array(),
		'events'   => array(),
		'inject'   => null,
		'noid'     => false,
		'seq'      => 0,
	);
}

/**
 * Prints the RESULT line and returns the number of failed checks.
 *
 * @return int
 */
function ttlb_t_finish(): int {
	$r = $GLOBALS['ttlb_t'];
	echo "RESULT: {$r['pass']} passed, {$r['fail']} failed\n";
	if ( $r['skip'] > 0 ) {
		echo "NOTE: {$r['skip']} check(s) skipped (see SKIP lines), not counted above.\n";
	}
	return (int) $r['fail'];
}

/**
 * Runs the callable and returns the exception it throws, or null.
 *
 * @param callable $fn Code.
 * @return Throwable|null
 */
function ttlb_t_throws( callable $fn ): ?Throwable {
	try {
		$fn();
		return null;
	} catch ( Throwable $e ) {
		return $e;
	}
}

/**
 * True when the exception is a TTLB_Api_Error with this status and code.
 *
 * @param Throwable|null $e      Exception.
 * @param int            $status Status.
 * @param string         $code   Code.
 * @return bool
 */
function ttlb_t_is_api_error( ?Throwable $e, int $status, string $code ): bool {
	return $e instanceof TTLB_Api_Error && $e->status === $status && $e->error_code === $code;
}

/**
 * Snapshots options. Missing options are remembered as missing.
 *
 * @param string[] $names Option names.
 * @return array<string,array{e:bool,v:mixed}>
 */
function ttlb_t_snap( array $names ): array {
	$out = array();
	foreach ( $names as $name ) {
		$sentinel = new stdClass();
		$value    = get_option( $name, $sentinel );
		$out[ $name ] = array(
			'e' => $value !== $sentinel,
			'v' => $value === $sentinel ? null : $value,
		);
	}
	return $out;
}

/**
 * Restores options from a snapshot and clears the TTLB_Settings cache.
 *
 * @param array<string,array{e:bool,v:mixed}> $snap Snapshot.
 * @return void
 */
function ttlb_t_restore( array $snap ): void {
	foreach ( $snap as $name => $row ) {
		if ( $row['e'] ) {
			update_option( $name, $row['v'], false );
		} else {
			delete_option( $name );
		}
	}
	TTLB_Settings::flush_cache();
}

/**
 * Copy of one action or filter hook, for later restore.
 *
 * @param string $tag Hook name.
 * @return object|null
 */
function ttlb_t_hook_snap( string $tag ) {
	$hook = $GLOBALS['wp_filter'][ $tag ] ?? null;
	return is_object( $hook ) ? clone $hook : null;
}

/**
 * Puts a hook back from ttlb_t_hook_snap().
 *
 * @param string      $tag  Hook name.
 * @param object|null $snap Copy, or null when the hook had no callbacks.
 * @return void
 */
function ttlb_t_hook_restore( string $tag, $snap ): void {
	if ( null === $snap ) {
		unset( $GLOBALS['wp_filter'][ $tag ] );
		return;
	}
	$GLOBALS['wp_filter'][ $tag ] = $snap;
}

/**
 * Starts capturing PHP error_log output into a temp file under sys_get_temp_dir().
 *
 * @return array{file:string,old:string}
 */
function ttlb_t_log_begin(): array {
	$file = rtrim( sys_get_temp_dir(), '/\\' ) . '/ttlb-chat-test-' . $GLOBALS['ttlb_t_run'] . '-' . bin2hex( random_bytes( 3 ) ) . '.log';
	file_put_contents( $file, '' );
	$old = (string) ini_get( 'error_log' );
	ini_set( 'error_log', $file ); // phpcs:ignore WordPress.PHP.IniSet.Risky
	return array(
		'file' => $file,
		'old'  => $old,
	);
}

/**
 * Stops the capture and returns what was written. Deletes the temp file.
 *
 * @param array{file:string,old:string} $state From ttlb_t_log_begin().
 * @return string
 */
function ttlb_t_log_end( array $state ): string {
	ini_set( 'error_log', $state['old'] ); // phpcs:ignore WordPress.PHP.IniSet.Risky
	$text = is_file( $state['file'] ) ? (string) file_get_contents( $state['file'] ) : '';
	if ( is_file( $state['file'] ) ) {
		unlink( $state['file'] );
	}
	return $text;
}

/**
 * Sets the fake clock (milliseconds). The chat model reads it through TTLB_Chat_Model::now_ms().
 *
 * @param int $ms Milliseconds since the epoch.
 * @return void
 */
function ttlb_t_clock_set( int $ms ): void {
	$GLOBALS['ttlb_t_clock'] = $ms;
	TTLB_Chat_Model::set_clock(
		static function () {
			return (int) $GLOBALS['ttlb_t_clock'];
		}
	);
}

/**
 * Moves the fake clock forward.
 *
 * @param int $ms Milliseconds.
 * @return void
 */
function ttlb_t_clock_advance( int $ms ): void {
	$GLOBALS['ttlb_t_clock'] += $ms;
}

/**
 * Returns the chat model to the real clock.
 *
 * @return void
 */
function ttlb_t_clock_stop(): void {
	TTLB_Chat_Model::set_clock( null );
}

/**
 * Saves bot settings through the checked path. Anything not given takes the default.
 *
 * @param array<string,mixed> $overrides Settings keys (enabled, greeting, askEmailAfter, rules, businessHours, ...).
 * @return array<string,mixed> The saved settings.
 */
function ttlb_t_settings( array $overrides = array() ): array {
	$clean = TTLB_Chat_Model::normalize_settings( $overrides, TTLB_Chat_Model::default_settings() );
	TTLB_Chat_Store::save_settings( $clean );
	return $clean;
}

/**
 * Sets the AI key, switch and model for the file. A null key removes the stored key.
 *
 * @param string|null $key     Key or null.
 * @param bool        $enabled Switch.
 * @param string|null $model   Model id or null for the default.
 * @return bool False when the key could not be encrypted (no libsodium).
 */
function ttlb_t_ai_setup( ?string $key, bool $enabled = true, ?string $model = null ): bool {
	$ok = TTLB_Settings::set( 'gemini_key', null === $key ? '' : $key );
	update_option( TTLB_Chat_Ai_Settings::OPTION, array( 'model' => $model, 'enabled' => $enabled ), false );
	TTLB_Settings::flush_cache();
	return $ok;
}

/**
 * Makes the owner mail go to a test address, in capture mode. Snapshot first; restore with ttlb_t_restore.
 *
 * @return void
 */
function ttlb_t_owner_setup(): void {
	TTLB_Settings::set( 'owner_email', TTLB_T_OWNER );
	TTLB_Settings::set( 'notify_emails', array() );
	update_option( 'ttlb_mail_capture', 1, false );
	update_option( 'ttlb_mail_outbox', array(), false );
	TTLB_Settings::flush_cache();
}

/**
 * Outbox entries addressed to the test owner.
 *
 * @return array<int,array<string,mixed>>
 */
function ttlb_t_outbox(): array {
	$box = get_option( 'ttlb_mail_outbox', array() );
	$out = array();
	foreach ( is_array( $box ) ? $box : array() as $m ) {
		if ( is_array( $m['to'] ?? null ) && in_array( TTLB_T_OWNER, $m['to'], true ) ) {
			$out[] = $m;
		}
	}
	return $out;
}

/**
 * Guard for pre_wp_mail: blocks real sends. Mode 'block' returns true, 'fail' returns false.
 *
 * @param mixed $pre  Value from earlier filters.
 * @param mixed $args Mail arguments (unused).
 * @return bool
 */
function ttlb_t_mail_guard( $pre, $args ): bool {
	unset( $pre, $args );
	return 'fail' !== $GLOBALS['ttlb_t_mail_mode'];
}

/**
 * Filter callback: returns the fake transport for the chat client.
 *
 * @param mixed $current Value from earlier filters.
 * @return string Callable name.
 */
function ttlb_t_ai_factory( $current ): string {
	unset( $current );
	return 'ttlb_t_ai_dispatch';
}

/**
 * The fake transport. Records the request and returns what the handler gives, or throws.
 *
 * @param array<string,mixed> $req Request: url, headers, body, timeout_ms.
 * @return array{status:int,body:string}
 */
function ttlb_t_ai_dispatch( array $req ): array {
	$GLOBALS['ttlb_t_ai']['calls'][] = $req;
	$n                               = count( $GLOBALS['ttlb_t_ai']['calls'] );
	return call_user_func( $GLOBALS['ttlb_t_ai']['handler'], $n, $req );
}

/**
 * Sets the fake transport handler and clears the recorded calls. The handler gets (call number, request) and returns
 * array{status:int, body:string} or throws TTLB_Chat_Ai_Error.
 *
 * @param callable $handler Handler.
 * @return void
 */
function ttlb_t_ai_reset( callable $handler ): void {
	$GLOBALS['ttlb_t_ai'] = array(
		'calls'   => array(),
		'handler' => $handler,
	);
}

/**
 * Requests the fake transport has seen since the last reset.
 *
 * @return array<int,array<string,mixed>>
 */
function ttlb_t_ai_calls(): array {
	return $GLOBALS['ttlb_t_ai']['calls'];
}

/**
 * The default handler: a call with no handler set fails, so an unexpected model call is visible.
 *
 * @return callable
 */
function ttlb_t_ai_no_handler(): callable {
	return static function (): array {
		throw new TTLB_Chat_Ai_Error( 'ai_network', 'no fake handler set' );
	};
}

/**
 * A model answer in the Gemini envelope, with the JSON text the model would produce.
 *
 * @param string               $reply Reply text.
 * @param array<string,string> $lead  Lead fields (any missing ones are "").
 * @param string               $stage gathering, confirming or confirmed.
 * @return array{status:int,body:string}
 */
function ttlb_t_reply( string $reply, array $lead = array(), string $stage = 'gathering' ): array {
	return ttlb_t_gem( wp_json_encode( ttlb_t_answer( $reply, $lead, $stage ), JSON_UNESCAPED_UNICODE ) );
}

/**
 * The answer object the model returns (before the envelope).
 *
 * @param string               $reply Reply text.
 * @param array<string,string> $lead  Lead fields.
 * @param string               $stage Stage.
 * @return array<string,mixed>
 */
function ttlb_t_answer( string $reply, array $lead = array(), string $stage = 'gathering' ): array {
	return array(
		'reply' => $reply,
		'lead'  => array_merge(
			array(
				'name'         => '',
				'email'        => '',
				'phone'        => '',
				'company'      => '',
				'requirements' => '',
			),
			$lead
		),
		'stage' => $stage,
	);
}

/**
 * A Gemini envelope around arbitrary model text, status 200.
 *
 * @param string $text Model text.
 * @param string $finish Finish reason.
 * @return array{status:int,body:string}
 */
function ttlb_t_gem( string $text, string $finish = 'STOP' ): array {
	return array(
		'status' => 200,
		'body'   => (string) wp_json_encode(
			array(
				'candidates' => array(
					array(
						'content'      => array( 'parts' => array( array( 'text' => $text ) ) ),
						'finishReason' => $finish,
					),
				),
			)
		),
	);
}

/**
 * An HTTP error answer from the fake transport.
 *
 * @param int    $status HTTP status.
 * @param string $body   Body.
 * @return array{status:int,body:string}
 */
function ttlb_t_http( int $status, string $body = '{}' ): array {
	return array(
		'status' => $status,
		'body'   => $body,
	);
}

/**
 * Installs the recording lead listener in place of every other ttlb_lead_event listener (the CRM listener included).
 * Call ttlb_t_lead_uninstall() before the file ends.
 *
 * @return void
 */
function ttlb_t_lead_install(): void {
	$GLOBALS['ttlb_t_lead_hook_snap'] = ttlb_t_hook_snap( 'ttlb_lead_event' );
	remove_all_actions( 'ttlb_lead_event' );
	add_action( 'ttlb_lead_event', 'ttlb_t_lead_listener', 10, 2 );
	$GLOBALS['ttlb_t_leads'] = array(
		'leads'    => array(),
		'by_email' => array(),
		'events'   => array(),
		'inject'   => null,
		'noid'     => false,
		'seq'      => 0,
	);
}

/**
 * Puts the original ttlb_lead_event listeners back.
 *
 * @return void
 */
function ttlb_t_lead_uninstall(): void {
	ttlb_t_hook_restore( 'ttlb_lead_event', $GLOBALS['ttlb_t_lead_hook_snap'] ?? null );
}

/**
 * The recording listener. Mimics the lead store: chat.started creates the lead for an email; other event types only add to an
 * existing lead. Reports the lead id through $payload['result']->id unless the test turns that off.
 *
 * @param string $type    Event type.
 * @param mixed  $payload Event data (array with a 'result' stdClass).
 * @return void
 */
function ttlb_t_lead_listener( $type, $payload = array() ): void {
	$L = &$GLOBALS['ttlb_t_leads'];
	$L['events'][] = array(
		'type'    => (string) $type,
		'payload' => is_array( $payload ) ? $payload : array(),
	);
	if ( null !== $L['inject'] ) {
		call_user_func( $L['inject'], (string) $type, is_array( $payload ) ? $payload : array() );
	}
	if ( ! is_array( $payload ) ) {
		return;
	}
	$email = strtolower( (string) ( $payload['email'] ?? '' ) );
	if ( '' === $email ) {
		return;
	}
	if ( ! isset( $L['by_email'][ $email ] ) ) {
		if ( 'chat.started' !== $type ) {
			return;
		}
		++$L['seq'];
		$id                     = 'lead-test-' . $L['seq'];
		$L['by_email'][ $email ] = $id;
		$L['leads'][ $id ]      = array(
			'id'       => $id,
			'email'    => $email,
			'name'     => '',
			'phone'    => '',
			'company'  => '',
			'timeline' => array(),
		);
	}
	$id   = $L['by_email'][ $email ];
	$lead = &$L['leads'][ $id ];
	foreach ( array( 'name', 'phone', 'company' ) as $field ) {
		if ( isset( $payload[ $field ] ) && is_string( $payload[ $field ] ) && '' !== $payload[ $field ] ) {
			$lead[ $field ] = $payload[ $field ];
		}
	}
	$lead['timeline'][] = array(
		'type' => (string) $type,
		'text' => (string) ( $payload['text'] ?? '' ),
		'data' => $payload['data'] ?? null,
	);
	if ( ! $L['noid'] && isset( $payload['result'] ) && $payload['result'] instanceof stdClass ) {
		$payload['result']->id = $id;
	}
}

/**
 * Number of leads the recording store holds.
 *
 * @return int
 */
function ttlb_t_lead_count(): int {
	return count( $GLOBALS['ttlb_t_leads']['leads'] );
}

/**
 * One lead by id, or null.
 *
 * @param string $id Lead id.
 * @return array<string,mixed>|null
 */
function ttlb_t_lead( string $id ): ?array {
	return $GLOBALS['ttlb_t_leads']['leads'][ $id ] ?? null;
}

/**
 * Events fired so far with this type (all payloads).
 *
 * @param string $type Event type.
 * @return array<int,array{type:string,payload:array<string,mixed>}>
 */
function ttlb_t_lead_events( string $type ): array {
	return array_values( array_filter( $GLOBALS['ttlb_t_leads']['events'], static function ( array $e ) use ( $type ): bool {
		return $e['type'] === $type;
	} ) );
}

/**
 * Creates a conversation through the core and remembers its id for cleanup. The name carries the run marker.
 *
 * @param array<string,mixed> $input Input for TTLB_Chat_Core::start (text, name, email, source).
 * @param callable|null       $captcha Optional captcha callable.
 * @return array<string,mixed> The start answer.
 */
function ttlb_t_start( array $input, ?callable $captcha = null ): array {
	if ( ! isset( $input['name'] ) ) {
		$input['name'] = 'TTLB-TEST ' . $GLOBALS['ttlb_t_run'];
	}
	$out = TTLB_Chat_Core::start( $input, $captcha );
	$GLOBALS['ttlb_t_convs'][] = (string) $out['id'];
	return $out;
}

/**
 * Deletes the conversations and messages this run created, and any row whose name carries the run marker.
 *
 * @return void
 */
function ttlb_t_cleanup(): void {
	global $wpdb;
	$conv = TTLB_Db::table( 'chat_conversations' );
	$msgs = TTLB_Db::table( 'chat_messages' );
	$ids  = array_values( array_unique( $GLOBALS['ttlb_t_convs'] ) );
	foreach ( array_chunk( $ids, 200 ) as $chunk ) {
		$in = implode( ',', array_fill( 0, count( $chunk ), '%s' ) );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$msgs} WHERE conversation_id IN ({$in})", $chunk ) ); // phpcs:ignore WordPress.DB.PreparedSQL
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$conv} WHERE id IN ({$in})", $chunk ) ); // phpcs:ignore WordPress.DB.PreparedSQL
	}
	$marker = 'TTLB-TEST ' . $GLOBALS['ttlb_t_run'];
	$like   = $wpdb->esc_like( $marker ) . '%';
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$msgs} WHERE conversation_id IN (SELECT id FROM (SELECT id FROM {$conv} WHERE name LIKE %s) AS t)", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$conv} WHERE name LIKE %s", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL
	$GLOBALS['ttlb_t_convs'] = array();
}

/**
 * Number of conversation rows whose name carries this run's marker.
 *
 * @return int
 */
function ttlb_t_marked_count(): int {
	global $wpdb;
	$conv = TTLB_Db::table( 'chat_conversations' );
	$like = $wpdb->esc_like( 'TTLB-TEST ' . $GLOBALS['ttlb_t_run'] ) . '%';
	return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$conv} WHERE name LIKE %s", $like ) ); // phpcs:ignore WordPress.DB.PreparedSQL
}

/**
 * Stored row of one conversation (raw columns), or null.
 *
 * @param string $id Conversation id.
 * @return array<string,mixed>|null
 */
function ttlb_t_row( string $id ): ?array {
	global $wpdb;
	$conv = TTLB_Db::table( 'chat_conversations' );
	$row  = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$conv} WHERE id = %s", $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL
	return is_array( $row ) ? $row : null;
}

/**
 * Saves and clears one rate-limit bucket (rows in the ttlb_rate table). Restore with ttlb_t_rate_restore().
 *
 * @param string $bucket Bucket name.
 * @return array<int,array<string,mixed>> Rows that were there.
 */
function ttlb_t_rate_clear( string $bucket ): array {
	global $wpdb;
	$table = TTLB_Db::table( 'rate' );
	$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT bucket, rkey, window_start, hits FROM {$table} WHERE bucket = %s", $bucket ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE bucket = %s", $bucket ) ); // phpcs:ignore WordPress.DB.PreparedSQL
	return is_array( $rows ) ? $rows : array();
}

/**
 * Removes the bucket rows the test made and puts back the saved ones.
 *
 * @param string                              $bucket Bucket name.
 * @param array<int,array<string,mixed>>      $saved  Rows from ttlb_t_rate_clear().
 * @return void
 */
function ttlb_t_rate_restore( string $bucket, array $saved ): void {
	global $wpdb;
	$table = TTLB_Db::table( 'rate' );
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE bucket = %s", $bucket ) ); // phpcs:ignore WordPress.DB.PreparedSQL
	foreach ( $saved as $row ) {
		$wpdb->insert( $table, $row ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
	}
}

/**
 * Inserts $n open conversations in one multi-row INSERT. Used for the open cap test only. Remove them with
 * ttlb_t_cleanup() (they carry the run marker).
 *
 * @param int    $n  Count.
 * @param string $at Stored UTC time for last_activity_at and created_at.
 * @return int Rows inserted, as reported by the database.
 */
function ttlb_t_insert_open_bulk( int $n, string $at ): int {
	global $wpdb;
	$table  = TTLB_Db::table( 'chat_conversations' );
	$name   = 'TTLB-TEST ' . $GLOBALS['ttlb_t_run'] . ' bulk';
	$rows   = array();
	for ( $i = 0; $i < $n; $i++ ) {
		$rows[] = $wpdb->prepare(
			'(%s, %s, %s, %s, %s, %s, %s, %d, %s)',
			TTLB_Util::id(),
			TTLB_Util::hash_token( TTLB_Util::token() ),
			$name,
			'',
			'open',
			$at,
			$at,
			0,
			$at
		); // phpcs:ignore WordPress.DB.PreparedSQL
	}
	$sql = "INSERT INTO {$table} (id, visitor_token_hash, name, email, status, last_activity_at, created_at, lead_pending, updated_at) VALUES " . implode( ',', $rows ); // phpcs:ignore WordPress.DB.PreparedSQL
	$wpdb->query( $sql ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	return (int) $wpdb->rows_affected;
}

/**
 * Number of conversations in the whole table that are not one of the given ids and match a status and age test. Used to
 * check that a prune run touches nothing except this run's rows.
 *
 * @param string   $idle_before   Open rows with last_activity before this are closed by prune.
 * @param string   $expire_before Closed rows with last_activity before this are deleted by prune.
 * @param string[] $exclude       Ids of this run.
 * @return int
 */
function ttlb_t_prune_collateral( string $idle_before, string $expire_before, array $exclude ): int {
	global $wpdb;
	$table = TTLB_Db::table( 'chat_conversations' );
	$where = "((status = 'open' AND last_activity_at < %s) OR (status = 'closed' AND last_activity_at < %s))";
	$args  = array( $idle_before, $expire_before );
	if ( array() !== $exclude ) {
		$in    = implode( ',', array_fill( 0, count( $exclude ), '%s' ) );
		$where .= " AND id NOT IN ({$in})";
		$args   = array_merge( $args, $exclude );
	}
	return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE {$where}", $args ) ); // phpcs:ignore WordPress.DB.PreparedSQL
}

/**
 * Every visitor-facing message text of a transcript, as "from:text" strings.
 *
 * @param array<int,array<string,mixed>> $messages Messages.
 * @return string[]
 */
function ttlb_t_texts( array $messages ): array {
	return array_map(
		static function ( array $m ): string {
			return $m['from'] . ':' . $m['text'];
		},
		$messages
	);
}

/**
 * Conversation as the core returns it from find(), with its messages (used to read AI state).
 *
 * @param string $id Conversation id.
 * @return array<string,mixed>|null
 */
function ttlb_t_find( string $id ): ?array {
	return TTLB_Chat_Store::find( $id );
}

/**
 * Standard setup for one file: snapshot options, clock stopped, lead listener installed, client tuned for tests, fake
 * transport with no handler, owner mail set to a test address.
 *
 * @return array{snap:array,client:array,hooks:array}
 */
function ttlb_t_file_begin(): array {
	$state = array(
		'snap'   => ttlb_t_snap( TTLB_T_OPTIONS ),
		'client' => TTLB_Chat_Core::$client_options,
		'hooks'  => array(),
	);
	ttlb_t_clock_stop();
	ttlb_t_lead_install();
	ttlb_t_ai_reset( ttlb_t_ai_no_handler() );
	TTLB_Chat_Core::$client_options = array(
		'retry_delay_ms' => 0,
		'deadline_ms'    => 25000,
		'timeout_ms'     => 10000,
	);
	ttlb_t_ai_setup( null, true, null );
	ttlb_t_owner_setup();
	ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
	$GLOBALS['ttlb_t_mail_mode'] = 'block';
	return $state;
}

/**
 * Undoes ttlb_t_file_begin(): cleanup of conversations, lead listener, clock, options, fake transport.
 *
 * @param array{snap:array,client:array,hooks:array} $state From ttlb_t_file_begin().
 * @return void
 */
function ttlb_t_file_end( array $state ): void {
	ttlb_t_cleanup();
	ttlb_t_clock_stop();
	ttlb_t_lead_uninstall();
	ttlb_t_ai_reset( ttlb_t_ai_no_handler() );
	TTLB_Chat_Core::$client_options = $state['client'];
	TTLB_Chat_Ai::$thinking_rejected = array();
	$GLOBALS['ttlb_t_mail_mode'] = 'block';
	ttlb_t_restore( $state['snap'] );
}
