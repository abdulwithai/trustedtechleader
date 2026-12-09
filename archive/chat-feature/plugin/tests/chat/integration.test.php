<?php
/**
 * Integration of the AI lead hand-off with the REAL CRM listener (TTLB_Lead_Events::on_lead_event) and real rows in ttlb_leads
 * and ttlb_lead_events. The recording listener of the other chat files is not installed here, and no listener is removed:
 * the failing-CRM case adds a throwing callback at priority 1 and removes only that callback.
 *
 * Checked: a confirmed AI lead produces a lead row and conversation.leadId; an owner reply does not repeat the chat.started
 * timeline event; a failing CRM leaves lead_pending set and retry_qualified_leads() saves the lead later.
 *
 * All data is synthetic: example.com addresses with a random local part, removed at the end.
 *
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/integration.test.php
 *
 * @package TTLB
 */

require_once TTLB_DIR . 'tests/chat/harness.php';

$ttlb_i_snap   = ttlb_t_snap( TTLB_T_OPTIONS );
$ttlb_i_client = TTLB_Chat_Core::$client_options;
$ttlb_i_emails = array();

ttlb_t_clock_stop();
ttlb_t_ai_reset( ttlb_t_ai_no_handler() );
TTLB_Chat_Core::$client_options = array(
	'retry_delay_ms' => 0,
	'deadline_ms'    => 25000,
	'timeout_ms'     => 10000,
);
ttlb_t_owner_setup();
ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
$GLOBALS['ttlb_t_mail_mode'] = 'block';

// The real CRM listener must be attached. Re-add it if something removed it; never remove the hook's listeners here.
if ( false === has_action( 'ttlb_lead_event', array( 'TTLB_Lead_Events', 'on_lead_event' ) ) ) {
	add_action( 'ttlb_lead_event', array( 'TTLB_Lead_Events', 'on_lead_event' ), 10, 2 );
}

/**
 * A fresh synthetic visitor address for this run.
 *
 * @param array<int,string> $emails Collects the address for cleanup (by reference).
 * @return string
 */
function ttlb_i_email( array &$emails ): string {
	$email    = 'int-' . bin2hex( random_bytes( 6 ) ) . '@example.com';
	$emails[] = $email;
	return $email;
}

/**
 * A visitor turn through the core, as the widget sends it.
 *
 * @param array<string,mixed> $started Start answer (id, token).
 * @param string              $text    Visitor text.
 * @return array<string,mixed>
 */
function ttlb_i_send( array $started, string $text ): array {
	return TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => $text ) );
}

/**
 * The CRM lead row for an address, or null.
 *
 * @param string $email Address.
 * @return array<string,mixed>|null
 */
function ttlb_i_lead_row( string $email ): ?array {
	global $wpdb;
	$table = TTLB_Db::table( 'leads' );
	$row   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE email = %s", $email ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
	return is_array( $row ) ? $row : null;
}

/**
 * How many timeline events of one type a CRM lead has in ttlb_lead_events.
 *
 * @param string $lead_id Lead id.
 * @param string $type    Timeline type.
 * @return int
 */
function ttlb_i_event_count( string $lead_id, string $type ): int {
	global $wpdb;
	$table = TTLB_Db::table( 'lead_events' );
	return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE lead_id = %s AND type = %s", $lead_id, $type ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
}

/**
 * Deletes the CRM rows of the given addresses (leads and their events).
 *
 * @param array<int,string> $emails Addresses.
 * @return void
 */
function ttlb_i_crm_cleanup( array $emails ): void {
	global $wpdb;
	$leads  = TTLB_Db::table( 'leads' );
	$events = TTLB_Db::table( 'lead_events' );
	foreach ( $emails as $email ) {
		$row = ttlb_i_lead_row( $email );
		if ( null !== $row ) {
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$events} WHERE lead_id = %s", (string) $row['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		}
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$leads} WHERE email = %s", $email ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
	}
}

/**
 * A listener that fails the save: it throws for chat.started. Added at priority 1, so the CRM listener does not run.
 *
 * @param string $type    Event type.
 * @param mixed  $payload Event data.
 * @return void
 * @throws RuntimeException Always, for chat.started.
 */
function ttlb_i_crm_down( $type, $payload = array() ): void {
	unset( $payload );
	if ( 'chat.started' === $type ) {
		throw new RuntimeException( 'simulated CRM outage' );
	}
}

/**
 * Model handler: the confirming reply for a complete lead.
 *
 * @param array<string,string> $lead Lead fields.
 * @return callable
 */
function ttlb_i_confirming( array $lead ): callable {
	return static function () use ( $lead ): array {
		return ttlb_t_reply( 'Confirm?', $lead, 'confirming' );
	};
}

// ----- 1. confirmed AI lead with the real CRM ----------------------------------------------------------------------------

ttlb_t_test(
	'integration: a confirmed AI lead writes a real ttlb_leads row and stores conversation.leadId',
	static function () use ( &$ttlb_i_emails ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		$email = ttlb_i_email( $ttlb_i_emails );
		$lead  = array(
			'name'         => 'Ana Silva',
			'email'        => $email,
			'phone'        => '+1 555 0100',
			'company'      => 'Ana Bakery',
			'requirements' => 'Instagram ads',
		);
		ttlb_t_ai_reset( ttlb_i_confirming( $lead ) );
		$started = ttlb_t_start( array( 'text' => 'Hi' ) );
		ttlb_i_send( $started, 'Hi' );
		ttlb_i_send( $started, 'Yes' );
		$conv = ttlb_t_find( (string) $started['id'] );
		$row  = ttlb_i_lead_row( $email );
		ttlb_t_check( 'lead row exists in ttlb_leads', null !== $row );
		ttlb_t_check( 'confirmedAt is set', ! empty( $conv['ai']['confirmedAt'] ) );
		ttlb_t_check( 'lead_pending cleared', 0 === (int) ( ttlb_t_row( (string) $started['id'] )['lead_pending'] ?? -1 ) );
		if ( null !== $row ) {
			ttlb_t_eq( 'conversation.leadId is the CRM lead id', (string) $row['id'], (string) ( $conv['leadId'] ?? '' ) );
			ttlb_t_eq( 'one chat.started on the lead', 1, ttlb_i_event_count( (string) $row['id'], 'chat.started' ) );
		}
	}
);

ttlb_t_test(
	'integration: an owner reply does not duplicate the chat.started timeline event',
	static function () use ( &$ttlb_i_emails ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		$email = ttlb_i_email( $ttlb_i_emails );
		$lead  = array(
			'name'         => 'Ben Ortiz',
			'email'        => $email,
			'phone'        => '+1 555 0111',
			'company'      => 'Ben Repairs',
			'requirements' => 'Website refresh',
		);
		ttlb_t_ai_reset( ttlb_i_confirming( $lead ) );
		$started = ttlb_t_start( array( 'text' => 'Hi' ) );
		ttlb_i_send( $started, 'Hi' );
		ttlb_i_send( $started, 'Yes' );
		$row = ttlb_i_lead_row( $email );
		if ( null === $row ) {
			ttlb_t_check( 'lead row exists before the owner reply', false );
			return;
		}
		$lead_id = (string) $row['id'];
		$before  = ttlb_i_event_count( $lead_id, 'chat.started' );
		$msg_before = ttlb_i_event_count( $lead_id, 'chat.message' );
		TTLB_Chat_Core::reply( (string) $started['id'], 'Thanks, we will call you tomorrow.' );
		TTLB_Chat_Core::reply( (string) $started['id'], 'Second note from us.' );
		ttlb_t_eq( 'chat.started count unchanged by two owner replies', $before, ttlb_i_event_count( $lead_id, 'chat.started' ) );
		ttlb_t_eq( 'each owner reply adds one chat.message on the lead', $msg_before + 2, ttlb_i_event_count( $lead_id, 'chat.message' ) );
	}
);

// ----- 2. failing CRM: lead_pending kept, retry saves it later ----------------------------------------------------------

ttlb_t_test(
	'integration: a CRM that throws keeps lead_pending set; the retry saves the lead once the CRM works',
	static function () use ( &$ttlb_i_emails ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		$email = ttlb_i_email( $ttlb_i_emails );
		$lead  = array(
			'name'         => 'Cara Lind',
			'email'        => $email,
			'phone'        => '+1 555 0122',
			'company'      => 'Cara Studio',
			'requirements' => 'Brand photos',
		);
		ttlb_t_ai_reset( ttlb_i_confirming( $lead ) );
		add_action( 'ttlb_lead_event', 'ttlb_i_crm_down', 1, 2 );
		try {
			$started = ttlb_t_start( array( 'text' => 'Hi' ) );
			ttlb_i_send( $started, 'Hi' );
			ttlb_i_send( $started, 'Yes' );
		} finally {
			remove_action( 'ttlb_lead_event', 'ttlb_i_crm_down', 1 );
		}
		$conv = ttlb_t_find( (string) $started['id'] );
		ttlb_t_eq( 'lead_pending stays set after the failed save', 1, (int) ttlb_t_row( (string) $started['id'] )['lead_pending'] );
		ttlb_t_check( 'confirmedAt stays unset after the failed save', empty( $conv['ai']['confirmedAt'] ) );
		ttlb_t_check( 'no lead row after the failed save', null === ttlb_i_lead_row( $email ) );

		$saved = TTLB_Chat_Core::retry_qualified_leads();
		ttlb_t_check( 'retry saves at least this lead', $saved >= 1, 'saved: ' . $saved );
		$conv = ttlb_t_find( (string) $started['id'] );
		$row  = ttlb_i_lead_row( $email );
		ttlb_t_check( 'lead row exists after the retry', null !== $row );
		ttlb_t_check( 'confirmedAt set after the retry', ! empty( $conv['ai']['confirmedAt'] ) );
		ttlb_t_eq( 'lead_pending cleared after the retry', 0, (int) ttlb_t_row( (string) $started['id'] )['lead_pending'] );
		if ( null !== $row ) {
			ttlb_t_eq( 'conversation.leadId stored by the retry', (string) $row['id'], (string) ( $conv['leadId'] ?? '' ) );
		}
	}
);

ttlb_t_test(
	'integration: a CRM that reports error=true is a failed save (lead_pending kept)',
	static function () use ( &$ttlb_i_emails ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		$email = ttlb_i_email( $ttlb_i_emails );
		$lead  = array(
			'name'         => 'Dee Park',
			'email'        => $email,
			'phone'        => '+1 555 0133',
			'company'      => 'Dee Cafe',
			'requirements' => 'Menu design',
		);
		ttlb_t_ai_reset( ttlb_i_confirming( $lead ) );
		$flag = static function ( $type, $payload = array() ): void {
			if ( 'chat.started' === $type && is_array( $payload ) && isset( $payload['result'] ) && $payload['result'] instanceof stdClass ) {
				$payload['result']->error = true;
			}
		};
		// Priority 11 runs after the real CRM listener has saved: the hand-off must still count the save as failed.
		add_action( 'ttlb_lead_event', $flag, 11, 2 );
		try {
			$started = ttlb_t_start( array( 'text' => 'Hi' ) );
			ttlb_i_send( $started, 'Hi' );
			ttlb_i_send( $started, 'Yes' );
		} finally {
			remove_action( 'ttlb_lead_event', $flag, 11 );
		}
		$conv = ttlb_t_find( (string) $started['id'] );
		ttlb_t_eq( 'lead_pending stays set when the listener reports an error', 1, (int) ttlb_t_row( (string) $started['id'] )['lead_pending'] );
		ttlb_t_check( 'confirmedAt stays unset when the listener reports an error', empty( $conv['ai']['confirmedAt'] ) );
	}
);

// ----- 3. owner email is sent after the turn lock is released (m5) -----------------------------------------------------

ttlb_t_test(
	'm5: the owner email on a returned visitor is sent after the conversation turn lock is released',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_ai_setup( null, false, null );
		$started = ttlb_t_start( array( 'text' => 'Hi' ) );
		ttlb_t_clock_advance( 11 * 60 * 1000 );
		$free_when_mailed = null;
		$name             = 'ttlb_chat_turn_' . substr( sha1( (string) $started['id'] ), 0, 40 );
		$probe            = static function ( $pre ) use ( &$free_when_mailed, $name ) {
			global $wpdb;
			$free_when_mailed = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT IS_FREE_LOCK(%s)', $name ) );
			return $pre;
		};
		// Capture mode writes to the outbox without calling wp_mail, so it is switched off for this test only (restored below).
		update_option( 'ttlb_mail_capture', 0, false );
		add_filter( 'pre_wp_mail', $probe, 0, 2 );
		try {
			ttlb_i_send( $started, 'Are you still there?' );
		} finally {
			remove_filter( 'pre_wp_mail', $probe, 0 );
			update_option( 'ttlb_mail_capture', 1, false );
		}
		ttlb_t_check( 'an owner email was attempted', null !== $free_when_mailed );
		ttlb_t_eq( 'the turn lock is free while the owner email is sent', 1, $free_when_mailed );
	}
);

// ----- 4. atomic chat.started claim (item 2) -----------------------------------------------------------------------------

ttlb_t_test(
	'item 2: the lead-start claim is a conditional UPDATE: of two claims only the first succeeds, a release lets one more',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		$started = ttlb_t_start( array( 'text' => 'claim test' ) );
		$id      = (string) $started['id'];
		ttlb_t_check( 'first claim succeeds', TTLB_Chat_Store::claim_lead_start( $id ) );
		ttlb_t_check( 'second claim is refused while the first holds', ! TTLB_Chat_Store::claim_lead_start( $id ) );
		TTLB_Chat_Store::release_lead_start( $id );
		ttlb_t_check( 'after a release the claim is available again', TTLB_Chat_Store::claim_lead_start( $id ) );
		TTLB_Chat_Store::release_lead_start( $id );
	}
);

ttlb_t_test(
	'item 2: a caller that loses the claim fires no chat.started; identify after the claim is released fires exactly one',
	static function () use ( &$ttlb_i_emails ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_ai_setup( null, false, null );
		$email   = ttlb_i_email( $ttlb_i_emails );
		$started = ttlb_t_start( array( 'text' => 'Hi' ) );
		$id      = (string) $started['id'];
		// Another request holds the claim (it is mid-CRM-call). This identify must fire nothing.
		ttlb_t_check( 'winner holds the claim', TTLB_Chat_Store::claim_lead_start( $id ) );
		TTLB_Chat_Core::identify( array( 'id' => $id, 'token' => $started['token'], 'name' => 'Lia Park', 'email' => $email ) );
		ttlb_t_check( 'no lead row while another request holds the claim', null === ttlb_i_lead_row( $email ) );
		// The winner finishes with a failure: the claim is released, and the next identify saves once.
		TTLB_Chat_Store::release_lead_start( $id );
		TTLB_Chat_Core::identify( array( 'id' => $id, 'token' => $started['token'], 'name' => 'Lia Park', 'email' => $email ) );
		$row = ttlb_i_lead_row( $email );
		ttlb_t_check( 'lead row written by the identify after the release', null !== $row );
		if ( null !== $row ) {
			ttlb_t_eq( 'exactly one chat.started on the lead', 1, ttlb_i_event_count( (string) $row['id'], 'chat.started' ) );
		}
		// A third identify after success fires nothing more.
		TTLB_Chat_Core::identify( array( 'id' => $id, 'token' => $started['token'], 'name' => 'Lia Park', 'email' => $email ) );
		if ( null !== $row ) {
			ttlb_t_eq( 'still one chat.started after a repeat identify', 1, ttlb_i_event_count( (string) $row['id'], 'chat.started' ) );
		}
	}
);

ttlb_t_test(
	'item 2: a failing CRM during identify releases the claim, so the lead is saved on a later call',
	static function () use ( &$ttlb_i_emails ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_ai_setup( null, false, null );
		$email   = ttlb_i_email( $ttlb_i_emails );
		$started = ttlb_t_start( array( 'text' => 'Hi' ) );
		$id      = (string) $started['id'];
		add_action( 'ttlb_lead_event', 'ttlb_i_crm_down', 1, 2 );
		try {
			TTLB_Chat_Core::identify( array( 'id' => $id, 'token' => $started['token'], 'name' => 'Ivo Ruiz', 'email' => $email ) );
		} finally {
			remove_action( 'ttlb_lead_event', 'ttlb_i_crm_down', 1 );
		}
		$conv = ttlb_t_find( $id );
		ttlb_t_check( 'claim released after the failed save (leadStartedAt empty)', empty( $conv['leadStartedAt'] ) );
		ttlb_t_check( 'no lead row after the failed save', null === ttlb_i_lead_row( $email ) );
		TTLB_Chat_Core::identify( array( 'id' => $id, 'token' => $started['token'], 'name' => 'Ivo Ruiz', 'email' => $email ) );
		$row = ttlb_i_lead_row( $email );
		ttlb_t_check( 'lead saved on the next identify', null !== $row );
		if ( null !== $row ) {
			ttlb_t_eq( 'conversation.leadId stored', (string) $row['id'], (string) ( ttlb_t_find( $id )['leadId'] ?? '' ) );
		}
	}
);

// ----- cleanup -----------------------------------------------------------------------------------------------------------

ttlb_t_cleanup();
ttlb_i_crm_cleanup( $ttlb_i_emails );
ttlb_t_clock_stop();
ttlb_t_ai_reset( ttlb_t_ai_no_handler() );
TTLB_Chat_Core::$client_options = $ttlb_i_client;
TTLB_Chat_Ai::$thinking_rejected = array();
ttlb_t_restore( $ttlb_i_snap );

exit( ttlb_t_finish() > 0 ? 1 : 0 );
