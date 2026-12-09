<?php
/**
 * End-to-end checks for the website chat core on the real database, with the fake transport only.
 * Ported from booking-server/test/chat-core.test.mjs and the lead-hold part of chat-ai.test.mjs.
 *
 *   MSYS_NO_PATHCONV=1 bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/chat/core.test.php
 *
 * Conversations are created with the run marker in their name and removed at the end. The lead hook is replaced by a
 * recording listener for this file only. Mail is captured. Prune and the open-cap test touch only this run's rows: prune
 * is skipped (with a SKIP line) when any other row would be affected.
 *
 * @package TTLB
 */

require_once TTLB_DIR . 'tests/chat/harness.php';

$ttlb_t_state = ttlb_t_file_begin();

const TTLB_T_MIN   = 60000;
const TTLB_T_MSG_FORBIDDEN = 'This chat could not be verified. Start a new chat to continue.';

$ttlb_t_details = array(
	'name'         => 'Ana Silva',
	'email'        => 'ana@example.com',
	'phone'        => '+1 555 0100',
	'company'      => 'Ana Bakery',
	'requirements' => 'Instagram ads for the bakery',
);
$ttlb_t_details_new = array_merge( $ttlb_t_details, array( 'phone' => '+1 555 0199' ) );

/**
 * Bot texts of a message list.
 *
 * @param array<int,array<string,mixed>> $messages Messages.
 * @return string[]
 */
function ttlb_t_bot_texts( array $messages ): array {
	$out = array();
	foreach ( $messages as $m ) {
		if ( 'bot' === $m['from'] ) {
			$out[] = (string) $m['text'];
		}
	}
	return $out;
}

/**
 * Runs a send and returns the answer, or the exception it threw.
 *
 * @param array<string,mixed> $input Send input.
 * @return array{ok:array<string,mixed>|null,err:?Throwable}
 */
function ttlb_t_send_try( array $input ): array {
	$ok  = null;
	$err = ttlb_t_throws(
		static function () use ( $input, &$ok ): void {
			$ok = TTLB_Chat_Core::send( $input );
		}
	);
	return array(
		'ok'  => $ok,
		'err' => $err,
	);
}

/**
 * A unique synthetic address for one prune test conversation. The harness recording listener takes it, so no CRM row is written.
 *
 * @return string
 */
function ttlb_t_prune_email(): string {
	return 'prune-' . bin2hex( random_bytes( 6 ) ) . '@example.com';
}

/**
 * Prune with a safety check: runs only when no row outside this run would be closed or deleted. Returns null when skipped.
 *
 * @param int      $now Fake time in ms.
 * @param string[] $ids This run's conversation ids.
 * @return int|null Rows deleted, or null when skipped.
 */
function ttlb_t_prune_safe( int $now, array $ids ): ?int {
	$idle   = TTLB_Chat_Model::iso( $now - TTLB_Chat_Model::IDLE_CLOSE_MS );
	$expire = TTLB_Chat_Model::iso( $now - TTLB_Chat_Model::PRUNE_AFTER_MS );
	if ( ttlb_t_prune_collateral( $idle, $expire, $ids ) > 0 ) {
		return null;
	}
	ttlb_t_clock_set( $now );
	return TTLB_Chat_Core::prune();
}

// ----- bot replies (AI off) -------------------------------------------------------------------------------------------

ttlb_t_test(
	'bot: keyword rule answers a whole word, case-insensitive; a longer word does not match',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings(
			array(
				'rules'         => array(
					array(
						'keywords' => array( 'pricing', 'price' ),
						'answer'   => 'Plans start at a fixed monthly fee.',
						'active'   => true,
					),
				),
				'askEmailAfter' => 0,
			)
		);
		$started = ttlb_t_start( array( 'text' => 'Hi, what is the PRICE?' ) );
		ttlb_t_check( 'rule answer appears for PRICE', in_array( 'bot:Plans start at a fixed monthly fee.', ttlb_t_texts( $started['messages'] ), true ) );
		$later = TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'a pricey mistake' ) );
		ttlb_t_check( 'rule does not fire for pricey', ! str_contains( (string) wp_json_encode( $later['messages'] ), 'fixed monthly' ) );
	}
);

ttlb_t_test(
	'bot: an inactive rule never answers',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings(
			array(
				'rules'         => array(
					array(
						'keywords' => array( 'hours' ),
						'answer'   => 'We are open 9 to 5.',
						'active'   => false,
					),
				),
				'askEmailAfter' => 0,
			)
		);
		$out = ttlb_t_start( array( 'text' => 'what hours do you keep?' ) );
		ttlb_t_check( 'inactive rule text absent', ! str_contains( (string) wp_json_encode( $out['messages'] ), '9 to 5' ) );
	}
);

ttlb_t_test(
	'bot: the offline message is sent once per conversation while the owner has not replied',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'Is anyone there?' ) );
		$count   = static function ( array $msgs ): int {
			return count( array_filter( ttlb_t_bot_texts( $msgs ), static function ( string $t ): bool {
				return TTLB_Chat_Model::DEFAULT_OFFLINE === $t;
			} ) );
		};
		ttlb_t_eq( 'offline message once on start', 1, $count( $started['messages'] ) );
		$second = TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Hello again' ) );
		ttlb_t_eq( 'no second offline message on send', 0, $count( $second['messages'] ) );
		$poll = TTLB_Chat_Core::poll( array( 'id' => $started['id'], 'token' => $started['token'] ) );
		ttlb_t_eq( 'poll shows exactly one offline message', 1, $count( $poll['messages'] ) );
	}
);

ttlb_t_test(
	'bot: no offline message once the owner has replied',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'first question' ) );
		TTLB_Chat_Core::reply( (string) $started['id'], 'Sure, happy to help.' );
		$after = TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'thanks, one more thing' ) );
		ttlb_t_eq( 'no bot messages after an owner reply', array(), ttlb_t_bot_texts( $after['messages'] ) );
	}
);

ttlb_t_test(
	'bot: no offline message while inside business hours, and one outside them',
	static function (): void {
		$start = ttlb_t_start_ms();
		ttlb_t_clock_set( $start );
		TTLB_Settings::set( 'owner_timezone', 'UTC' );
		TTLB_Settings::flush_cache();
		$day = (int) gmdate( 'w', intdiv( $start, 1000 ) );
		ttlb_t_settings(
			array(
				'askEmailAfter' => 0,
				'businessHours' => array(
					'days'  => array( $day ),
					'start' => '09:00',
					'end'   => '17:00',
				),
			)
		);
		$inside = ttlb_t_start( array( 'text' => 'hello' ) );
		ttlb_t_eq( 'inside hours: only the greeting', 1, count( ttlb_t_bot_texts( $inside['messages'] ) ) );

		ttlb_t_settings(
			array(
				'askEmailAfter' => 0,
				'businessHours' => array(
					'days'  => array( ( $day + 1 ) % 7 ),
					'start' => '09:00',
					'end'   => '17:00',
				),
			)
		);
		$outside = ttlb_t_start( array( 'text' => 'hello again' ) );
		ttlb_t_eq( 'outside hours: greeting and the offline message', 2, count( ttlb_t_bot_texts( $outside['messages'] ) ) );
	}
);

ttlb_t_test(
	'bot: the email request is sent once, after the configured number of visitor messages',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 2 ) );
		$started = ttlb_t_start( array( 'text' => 'one' ) );
		ttlb_t_eq( 'no email prompt after one message', false, $started['askEmail'] );
		$second = TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'two' ) );
		ttlb_t_eq( 'email prompt after two messages', true, $second['askEmail'] );
		$count2 = count( array_filter( ttlb_t_bot_texts( $second['messages'] ), static function ( string $t ): bool {
			return TTLB_Chat_Model::ASK_EMAIL === $t;
		} ) );
		ttlb_t_eq( 'email request text sent once', 1, $count2 );
		$third = TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'three' ) );
		ttlb_t_eq( 'email request not repeated', 0, count( array_filter( ttlb_t_bot_texts( $third['messages'] ), static function ( string $t ): bool {
			return TTLB_Chat_Model::ASK_EMAIL === $t;
		} ) ) );
	}
);

ttlb_t_test(
	'bot: a disabled bot sends nothing automatic',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings(
			array(
				'enabled'       => false,
				'askEmailAfter' => 1,
				'rules'         => array(
					array(
						'keywords' => array( 'price' ),
						'answer'   => 'X',
						'active'   => true,
					),
				),
			)
		);
		$out = ttlb_t_start( array( 'text' => 'price?' ) );
		ttlb_t_eq( 'only the visitor message', array( 'visitor' ), array_values( array_map( static function ( array $m ): string {
			return $m['from'];
		}, $out['messages'] ) ) );
	}
);

// ----- lead capture (AI off) ------------------------------------------------------------------------------------------

ttlb_t_test(
	'lead: giving an email fires ttlb_lead_event chat.started once, with the transcript so far',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'Can you help with a migration?' ) );
		ttlb_t_eq( 'no chat.started before an email', 0, count( ttlb_t_lead_events( 'chat.started' ) ) );
		$out = TTLB_Chat_Core::identify( array( 'id' => $started['id'], 'token' => $started['token'], 'name' => 'Jane', 'email' => 'jane@example.com' ) );
		ttlb_t_eq( 'identify: emailKnown true', true, $out['emailKnown'] );
		ttlb_t_eq( 'identify: askEmail false', false, $out['askEmail'] );
		$events = ttlb_t_lead_events( 'chat.started' );
		ttlb_t_eq( 'chat.started fired exactly once', 1, count( $events ) );
		$p = $events[0]['payload'] ?? array();
		ttlb_t_eq( 'lead name from the identify call', 'Jane', $p['name'] ?? null );
		ttlb_t_check( 'transcript has the visitor line', str_contains( (string) ( $p['text'] ?? '' ), 'Visitor: Can you help with a migration?' ) );
		$conv = TTLB_Chat_Core::conversation( (string) $started['id'] );
		ttlb_t_check( 'conversation linked to the lead id the listener reported', is_string( $conv['leadId'] ) && '' !== $conv['leadId'] );
	}
);

ttlb_t_test(
	'lead: visitor messages and owner replies after identify are appended to the lead timeline',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'hello' ) );
		TTLB_Chat_Core::identify( array( 'id' => $started['id'], 'token' => $started['token'], 'email' => 'sam@example.com' ) );
		ttlb_t_clock_advance( TTLB_T_MIN );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'a follow-up' ) );
		TTLB_Chat_Core::reply( (string) $started['id'], 'Thanks, we will call you.' );
		$lines = array_map( static function ( array $e ): string {
			return (string) ( $e['payload']['text'] ?? '' );
		}, ttlb_t_lead_events( 'chat.message' ) );
		ttlb_t_check( 'visitor follow-up on the timeline', in_array( 'Visitor: a follow-up', $lines, true ) );
		ttlb_t_check( 'owner reply on the timeline', in_array( 'Reply from us: Thanks, we will call you.', $lines, true ) );
	}
);

ttlb_t_test(
	'lead: a start with an email fires chat.started straight away',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'hi', 'email' => 'kim@example.com', 'name' => 'Kim' ) );
		$events  = ttlb_t_lead_events( 'chat.started' );
		ttlb_t_eq( 'one chat.started on start', 1, count( $events ) );
		ttlb_t_eq( 'emailKnown on start', true, $started['emailKnown'] );
		ttlb_t_eq( 'lead email from the start call', 'kim@example.com', $events[0]['payload']['email'] ?? null );
		$conv = TTLB_Chat_Core::conversation( (string) $started['id'] );
		ttlb_t_check( 'conversation linked to a lead', is_string( $conv['leadId'] ) && '' !== $conv['leadId'] );
	}
);

// ----- owner replies and polling --------------------------------------------------------------------------------------

ttlb_t_test(
	'poll: an owner reply is visible on the next poll, after the last id the visitor saw',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'question' ) );
		$seen    = end( $started['messages'] )['id'];
		$reply   = TTLB_Chat_Core::reply( (string) $started['id'], 'Here is the answer.' );
		$poll    = TTLB_Chat_Core::poll( array( 'id' => $started['id'], 'token' => $started['token'], 'after' => $seen ) );
		ttlb_t_eq( 'one new message after the last seen id', 1, count( $poll['messages'] ) );
		ttlb_t_eq( 'it is the owner reply', $reply['id'], $poll['messages'][0]['id'] ?? '' );
		ttlb_t_eq( 'owner text', 'Here is the answer.', $poll['messages'][0]['text'] ?? '' );
		ttlb_t_eq( 'from owner', 'owner', $poll['messages'][0]['from'] ?? '' );
	}
);

ttlb_t_test(
	'poll: an unknown after id returns the whole transcript',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'question' ) );
		$poll    = TTLB_Chat_Core::poll( array( 'id' => $started['id'], 'token' => $started['token'], 'after' => 'not-a-real-id' ) );
		ttlb_t_eq( 'whole transcript returned', count( $started['messages'] ), count( $poll['messages'] ) );
	}
);

// ----- tokens ---------------------------------------------------------------------------------------------------------

ttlb_t_test(
	'token: the raw token is in no column of the conversation row; only its SHA-256 hash is stored',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'secret check' ) );
		$row     = ttlb_t_row( (string) $started['id'] );
		ttlb_t_check( 'conversation row exists', is_array( $row ) );
		$leak = false;
		foreach ( (array) $row as $value ) {
			if ( is_string( $value ) && str_contains( $value, (string) $started['token'] ) ) {
				$leak = true;
			}
		}
		ttlb_t_check( 'raw token absent from every column', ! $leak );
		ttlb_t_check( 'visitor_token_hash equals TTLB_Util::hash_token(token)', is_array( $row ) && $row['visitor_token_hash'] === TTLB_Util::hash_token( (string) $started['token'] ) );
	}
);

ttlb_t_test(
	'token: a wrong token, an unknown id or a missing token gives 403 forbidden for send, poll and identify',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'hi' ) );
		$wrong   = str_repeat( 'x', 43 );
		$unknown = '00000000-0000-4000-8000-000000000000';
		$cases   = array(
			'send with wrong token'     => ttlb_t_throws( static function () use ( $started, $wrong ): void {
				TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $wrong, 'text' => 'hey' ) );
			} ),
			'identify with wrong token' => ttlb_t_throws( static function () use ( $started, $wrong ): void {
				TTLB_Chat_Core::identify( array( 'id' => $started['id'], 'token' => $wrong, 'email' => 'a@example.com' ) );
			} ),
			'poll with wrong token'     => ttlb_t_throws( static function () use ( $started, $wrong ): void {
				TTLB_Chat_Core::poll( array( 'id' => $started['id'], 'token' => $wrong ) );
			} ),
			'poll with unknown id'      => ttlb_t_throws( static function () use ( $started ): void {
				TTLB_Chat_Core::poll( array( 'id' => '00000000-0000-4000-8000-000000000000', 'token' => $started['token'] ) );
			} ),
			'poll with no token'        => ttlb_t_throws( static function () use ( $started ): void {
				TTLB_Chat_Core::poll( array( 'id' => $started['id'] ) );
			} ),
			'send with unknown id'      => ttlb_t_throws( static function () use ( $unknown, $wrong ): void {
				TTLB_Chat_Core::send( array( 'id' => $unknown, 'token' => $wrong, 'text' => 'hey' ) );
			} ),
		);
		foreach ( $cases as $label => $e ) {
			ttlb_t_check( $label . ': 403 forbidden', ttlb_t_is_api_error( $e, 403, 'forbidden' ) );
			ttlb_t_check( $label . ': exact message', $e instanceof TTLB_Api_Error && TTLB_T_MSG_FORBIDDEN === $e->getMessage() );
		}
	}
);

// ----- owner email ----------------------------------------------------------------------------------------------------

ttlb_t_test(
	'owner email: a new chat emails the owner once; a burst of messages sends no more',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'first' ) );
		ttlb_t_eq( 'one owner email for the new chat', 1, count( ttlb_t_outbox() ) );
		for ( $i = 0; $i < 5; $i++ ) {
			ttlb_t_clock_advance( 30000 );
			TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'burst ' . $i ) );
		}
		ttlb_t_eq( 'burst sends no more email', 1, count( ttlb_t_outbox() ) );
		$box = ttlb_t_outbox();
		ttlb_t_check( 'owner email subject is about a new chat', isset( $box[0] ) && str_starts_with( (string) $box[0]['subject'], 'New website chat from ' ), (string) ( $box[0]['subject'] ?? '' ) );
	}
);

ttlb_t_test(
	'owner email: a visitor who writes after 10+ minutes of silence triggers one more email, then the debounce holds',
	static function (): void {
		$t0 = ttlb_t_start_ms();
		ttlb_t_clock_set( $t0 );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'first' ) );
		ttlb_t_clock_advance( TTLB_Chat_Model::SILENCE_MS + TTLB_T_MIN );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'I am back' ) );
		$box = ttlb_t_outbox();
		ttlb_t_eq( 'second email after the silence', 2, count( $box ) );
		ttlb_t_check( 'second email is the resumed notice', isset( $box[1] ) && str_contains( (string) $box[1]['subject'], 'resumed' ), (string) ( $box[1]['subject'] ?? '' ) );
		ttlb_t_clock_advance( TTLB_T_MIN );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'still here' ) );
		ttlb_t_eq( 'no email inside the 10-minute gap', 2, count( ttlb_t_outbox() ) );
	}
);

ttlb_t_test(
	'owner email: visitor text is escaped, the visitor address is a mailto link, the subject is one line',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		ttlb_t_start( array( 'text' => '<img src=x onerror=alert(1)>', 'name' => '<b>Eve</b>', 'email' => 'eve@example.com' ) );
		$box = ttlb_t_outbox();
		$mail = $box[0] ?? array();
		$html = (string) ( $mail['html'] ?? '' );
		ttlb_t_check( 'owner email exists', '' !== $html );
		ttlb_t_check( 'no raw tag from the visitor', ! str_contains( $html, '<img' ) );
		ttlb_t_check( 'tag text is escaped', str_contains( $html, '&lt;img' ) );
		ttlb_t_check( 'no raw name tag', ! str_contains( $html, '<b>Eve</b>' ) );
		ttlb_t_check( 'mailto link for the visitor address', str_contains( $html, 'href="mailto:eve@example.com"' ) );
		ttlb_t_check( 'subject is one line', ! preg_match( '/[\r\n]/', (string) ( $mail['subject'] ?? '' ) ) );
	}
);

ttlb_t_test(
	'owner email: a failing mailer is logged and does not fail the visitor request',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		update_option( 'ttlb_mail_capture', 0, false );
		$GLOBALS['ttlb_t_mail_mode'] = 'fail';
		$log = ttlb_t_log_begin();
		try {
			$out = ttlb_t_start( array( 'text' => 'hello there' ) );
		} finally {
			$GLOBALS['ttlb_t_mail_mode'] = 'block';
			update_option( 'ttlb_mail_capture', 1, false );
			$text = ttlb_t_log_end( $log );
		}
		ttlb_t_check( 'request still succeeds with an id', ! empty( $out['id'] ) );
		ttlb_t_check( 'failure is logged as an owner email failure', str_contains( $text, 'owner email failed' ), 'log lines: ' . substr_count( $text, "\n" ) );
	}
);

// ----- limits and lifecycle -------------------------------------------------------------------------------------------

ttlb_t_test(
	'limits: 20 visitor messages a minute after the start, then 429 rate_limited with Retry-After 60, and it recovers after a minute',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'start' ) );
		$sent    = 0;
		for ( $i = 1; $i <= TTLB_Chat_Model::SENDS_PER_MINUTE; $i++ ) {
			$r = ttlb_t_send_try( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'm' . $i ) );
			if ( null !== $r['err'] ) {
				break;
			}
			++$sent;
		}
		ttlb_t_eq( 'sends accepted in the minute after the start', TTLB_Chat_Model::SENDS_PER_MINUTE, $sent );
		$r = ttlb_t_send_try( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'one too many' ) );
		ttlb_t_check( 'next send is 429 rate_limited', ttlb_t_is_api_error( $r['err'], 429, 'rate_limited' ) );
		ttlb_t_eq( 'Retry-After header is 60', '60', ( $r['err'] instanceof TTLB_Api_Error ) ? ( $r['err']->headers['Retry-After'] ?? '' ) : '' );
		ttlb_t_clock_advance( 61000 );
		$after = ttlb_t_send_try( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'after the minute' ) );
		ttlb_t_check( 'sends work again after 61 seconds', null === $after['err'] );
	}
);

ttlb_t_test(
	'limits: visitor text over 2000 characters is refused (not cut); exactly 2000 is kept',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$e = ttlb_t_throws( static function (): void {
			ttlb_t_start( array( 'text' => str_repeat( 'a', 2001 ) ) );
		} );
		ttlb_t_check( '2001 characters: 400 invalid_input', ttlb_t_is_api_error( $e, 400, 'invalid_input' ) );
		$ok = ttlb_t_start( array( 'text' => str_repeat( 'a', 2000 ) ) );
		$visitor = array_values( array_filter( $ok['messages'], static function ( array $m ): bool {
			return 'visitor' === $m['from'];
		} ) );
		ttlb_t_eq( '2000 characters kept whole', 2000, mb_strlen( (string) $visitor[0]['text'], 'UTF-8' ) );
	}
);

ttlb_t_test(
	'limits: a conversation keeps at most 200 messages; the oldest go first',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'm0' ) );
		for ( $i = 1; $i < 205; $i++ ) {
			if ( 0 === $i % 15 ) {
				ttlb_t_clock_advance( TTLB_T_MIN + 1 );
			}
			TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'm' . $i ) );
		}
		$all = TTLB_Chat_Core::poll( array( 'id' => $started['id'], 'token' => $started['token'] ) );
		ttlb_t_eq( 'poll returns 200 messages', 200, count( $all['messages'] ) );
		ttlb_t_eq( 'newest message is m204', 'm204', end( $all['messages'] )['text'] ?? '' );
	}
);

ttlb_t_test(
	'limits: a closed conversation reopens when the visitor writes; an owner reply to a closed one is 409',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'hi' ) );
		TTLB_Chat_Core::set_status( (string) $started['id'], 'closed' );
		$e = ttlb_t_throws( static function () use ( $started ): void {
			TTLB_Chat_Core::reply( (string) $started['id'], 'hello?' );
		} );
		ttlb_t_check( 'owner reply to closed: 409 conversation_closed', ttlb_t_is_api_error( $e, 409, 'conversation_closed' ) );
		ttlb_t_clock_advance( TTLB_T_MIN );
		$out = TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'back again' ) );
		ttlb_t_eq( 'visitor message reopens the conversation', 'open', $out['status'] );
	}
);

ttlb_t_test(
	'prune: open conversations idle over 30 days are closed; closed ones are deleted after 180 days',
	static function (): void {
		$base    = (int) strtotime( '2000-01-01T00:00:00Z' ) * 1000;
		ttlb_t_clock_set( $base );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'left open', 'email' => ttlb_t_prune_email() ) );
		$ids     = array( (string) $started['id'] );
		$t1      = $base + TTLB_Chat_Model::IDLE_CLOSE_MS + TTLB_T_MIN;
		$first   = ttlb_t_prune_safe( $t1, $ids );
		if ( null === $first ) {
			ttlb_t_skip( 'prune: idle close', 'other conversations older than the prune cut-off exist; not run on shared rows' );
			return;
		}
		ttlb_t_eq( 'first prune deletes nothing yet', 0, $first );
		$row = ttlb_t_row( (string) $started['id'] );
		ttlb_t_eq( 'idle open conversation is now closed', 'closed', $row['status'] ?? '' );
		$t2     = $base + TTLB_Chat_Model::PRUNE_AFTER_MS + 2 * TTLB_T_MIN;
		$second = ttlb_t_prune_safe( $t2, $ids );
		if ( null === $second ) {
			ttlb_t_skip( 'prune: 180-day delete', 'other conversations older than the prune cut-off exist; not run on shared rows' );
			return;
		}
		ttlb_t_eq( 'closed conversation pruned after 180 days', 1, $second );
		ttlb_t_check( 'pruned conversation is gone', null === ttlb_t_row( (string) $started['id'] ) );
	}
);

ttlb_t_test(
	'prune: closed conversations older than 180 days are deleted; open ones are kept',
	static function (): void {
		$base = (int) strtotime( '2000-01-01T00:00:00Z' ) * 1000;
		ttlb_t_clock_set( $base );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$old = ttlb_t_start( array( 'text' => 'old and closed', 'email' => ttlb_t_prune_email() ) );
		TTLB_Chat_Core::set_status( (string) $old['id'], 'closed' );
		$t = $base + TTLB_Chat_Model::PRUNE_AFTER_MS + TTLB_T_MIN;
		ttlb_t_clock_set( $t );
		$new = ttlb_t_start( array( 'text' => 'still open', 'email' => ttlb_t_prune_email() ) );
		$ids = array( (string) $old['id'], (string) $new['id'] );
		$n   = ttlb_t_prune_safe( $t, $ids );
		if ( null === $n ) {
			ttlb_t_skip( 'prune: closed 180-day and open kept', 'other conversations older than the prune cut-off exist; not run on shared rows' );
			return;
		}
		ttlb_t_eq( 'one old closed conversation deleted', 1, $n );
		ttlb_t_check( 'old closed conversation gone', null === ttlb_t_row( (string) $old['id'] ) );
		ttlb_t_eq( 'open conversation kept', 'open', ttlb_t_row( (string) $new['id'] )['status'] ?? '' );
	}
);

ttlb_t_test(
	'cap: with 2000 open conversations, start is refused with 503 chat_busy and no owner email is sent',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$inserted = ttlb_t_insert_open_bulk( TTLB_Chat_Model::MAX_OPEN, TTLB_Chat_Model::iso( (int) floor( microtime( true ) * 1000 ) ) );
		ttlb_t_eq( 'bulk insert wrote 2000 open rows', TTLB_Chat_Model::MAX_OPEN, $inserted );
		update_option( 'ttlb_mail_outbox', array(), false );
		$e = ttlb_t_throws( static function (): void {
			ttlb_t_start( array( 'text' => 'three' ) );
		} );
		ttlb_t_check( 'start refused: 503 chat_busy', ttlb_t_is_api_error( $e, 503, 'chat_busy' ) );
		ttlb_t_check( 'busy message is the spec text', $e instanceof TTLB_Api_Error && str_starts_with( $e->getMessage(), 'Chat is busy right now.' ) );
		ttlb_t_eq( 'no owner email when refused', 0, count( ttlb_t_outbox() ) );
		ttlb_t_cleanup();
		ttlb_t_check( 'bulk rows removed', 0 === (int) ( function () {
			global $wpdb;
			return $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'chat_conversations' ) . ' WHERE name LIKE %s', $wpdb->esc_like( 'TTLB-TEST ' . $GLOBALS['ttlb_t_run'] ) . '%' ) ); // phpcs:ignore WordPress.DB.PreparedSQL
		} )() );
	}
);

// ----- CRM inbox ------------------------------------------------------------------------------------------------------

ttlb_t_test(
	'inbox: opening a conversation marks visitor messages read; a new visitor message makes it unread again',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$started = ttlb_t_start( array( 'text' => 'one' ) );
		$q       = strtolower( 'TTLB-TEST ' . $GLOBALS['ttlb_t_run'] );
		$row     = static function () use ( $q, $started ): ?array {
			foreach ( TTLB_Chat_Core::inbox( 'all', $q ) as $r ) {
				if ( $r['id'] === $started['id'] ) {
					return $r;
				}
			}
			return null;
		};
		ttlb_t_eq( 'inbox: unread 1 after start', 1, $row()['unread'] ?? -1 );
		TTLB_Chat_Core::conversation( (string) $started['id'] );
		ttlb_t_eq( 'inbox: unread 0 after opening', 0, $row()['unread'] ?? -1 );
		ttlb_t_clock_advance( TTLB_T_MIN );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'two' ) );
		ttlb_t_eq( 'inbox: unread 1 after a new visitor message', 1, $row()['unread'] ?? -1 );
	}
);

ttlb_t_test(
	'settings: bad input is a 400 and leaves the saved settings alone; good input saves',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'greeting' => 'Keep me', 'askEmailAfter' => 0 ) );
		$bad = array(
			'askEmailAfter 99'            => array( 'askEmailAfter' => 99 ),
			'rule with no keywords'       => array( 'rules' => array( array( 'keywords' => array(), 'answer' => 'x' ) ) ),
			'end before start'            => array( 'businessHours' => array( 'days' => array( 1 ), 'start' => '17:00', 'end' => '09:00' ) ),
			'bad hour format'             => array( 'businessHours' => array( 'days' => array( 1 ), 'start' => '9:00', 'end' => '17:00' ) ),
			'keyword longer than 40'      => array( 'rules' => array( array( 'keywords' => array( str_repeat( 'x', 41 ) ), 'answer' => 'a' ) ) ),
			'more than 10 keywords'       => array( 'rules' => array( array( 'keywords' => array_fill( 0, 11, 'k' ), 'answer' => 'a' ) ) ),
			'more than 50 rules'          => array( 'rules' => array_fill( 0, 51, array( 'keywords' => array( 'k' ), 'answer' => 'a' ) ) ),
		);
		foreach ( $bad as $label => $input ) {
			$e = ttlb_t_throws( static function () use ( $input ): void {
				TTLB_Chat_Core::save_settings( $input );
			} );
			ttlb_t_check( 'bad settings refused (' . $label . '): 400', $e instanceof TTLB_Api_Error && 400 === $e->status );
		}
		ttlb_t_eq( 'saved greeting untouched after the refusals', 'Keep me', TTLB_Chat_Store::settings()['greeting'] ?? '' );
		$saved = TTLB_Chat_Core::save_settings(
			array(
				'greeting' => 'Hello!',
				'rules'    => array(
					array(
						'keywords' => array( 'Refund' ),
						'answer'   => 'Refunds take 5 days.',
						'active'   => true,
					),
				),
			)
		);
		ttlb_t_eq( 'good settings: greeting saved', 'Hello!', $saved['greeting'] ?? '' );
		ttlb_t_eq( 'good settings: keyword kept as typed', 'Refund', $saved['rules'][0]['keywords'][0] ?? '' );
		ttlb_t_check( 'good settings: rule id matches the id pattern', 1 === preg_match( '/^[a-z0-9-]{1,40}$/', (string) ( $saved['rules'][0]['id'] ?? '' ) ) );
		ttlb_t_eq( 'good settings: one rule stored', 1, count( TTLB_Chat_Store::settings()['rules'] ?? array() ) );
	}
);

ttlb_t_test(
	'inbox: a status filter outside open, closed or all is refused with 400 invalid_input',
	static function (): void {
		$e = ttlb_t_throws( static function (): void {
			TTLB_Chat_Core::inbox( 'deleted', '' );
		} );
		ttlb_t_check( '400 invalid_input', ttlb_t_is_api_error( $e, 400, 'invalid_input' ) );
		ttlb_t_check( 'exact message', $e instanceof TTLB_Api_Error && 'status must be open, closed or all' === $e->getMessage() );
	}
);

// ----- CAPTCHA on start -----------------------------------------------------------------------------------------------

ttlb_t_test(
	'captcha: a failed check rejects the start and stores nothing: no conversation, no lead, no owner email',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$failed = new TTLB_Api_Error( 400, 'captcha_failed', 'The CAPTCHA check failed. Please try again.' );
		$e      = ttlb_t_throws( static function () use ( $failed ): void {
			TTLB_Chat_Core::start(
				array(
					'text'  => 'hello',
					'email' => 'cap@example.com',
					'name'  => 'TTLB-TEST ' . $GLOBALS['ttlb_t_run'],
				),
				static function () use ( $failed ): void {
					throw $failed;
				}
			);
		} );
		ttlb_t_check( 'the same captcha error comes back', $e === $failed );
		ttlb_t_check( 'status 400 captcha_failed', ttlb_t_is_api_error( $e, 400, 'captcha_failed' ) );
		ttlb_t_eq( 'no conversation stored', 0, ttlb_t_marked_count() );
		ttlb_t_eq( 'no lead event', 0, count( ttlb_t_lead_events( 'chat.started' ) ) );
		ttlb_t_eq( 'no owner email', 0, count( ttlb_t_outbox() ) );
	}
);

ttlb_t_test(
	'captcha: a passing check lets the start succeed, and the check runs once',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$calls = 0;
		$out   = ttlb_t_start(
			array( 'text' => 'hello there' ),
			static function () use ( &$calls ): void {
				++$calls;
			}
		);
		ttlb_t_eq( 'check ran once', 1, $calls );
		ttlb_t_check( 'start returned id and token', ! empty( $out['id'] ) && ! empty( $out['token'] ) );
		ttlb_t_eq( 'one conversation stored', 1, ttlb_t_marked_count() );
		ttlb_t_eq( 'one owner email', 1, count( ttlb_t_outbox() ) );
	}
);

ttlb_t_test(
	'captcha: invalid input is refused before the check runs (empty text)',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$calls = 0;
		$e     = ttlb_t_throws(
			static function () use ( &$calls ): void {
				TTLB_Chat_Core::start(
					array( 'text' => '   ' ),
					static function () use ( &$calls ): void {
						++$calls;
					}
				);
			}
		);
		ttlb_t_check( 'empty text: 400', $e instanceof TTLB_Api_Error && 400 === $e->status );
		ttlb_t_eq( 'check never called for invalid input', 0, $calls );
	}
);

ttlb_t_test(
	'captcha: with no check given (CAPTCHA off), start works',
	static function (): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		$out = ttlb_t_start( array( 'text' => 'no captcha here' ) );
		ttlb_t_check( 'start returned id and token', ! empty( $out['id'] ) && ! empty( $out['token'] ) );
	}
);

// ----- lead hold with AI on -------------------------------------------------------------------------------------------

ttlb_t_test(
	'lead hold (AI on): no lead event while the visitor has not confirmed',
	static function () use ( $ttlb_t_details ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		ttlb_t_ai_reset(
			static function (): array {
				return ttlb_t_reply( 'Thanks. Tell me more about the project.', array( 'name' => 'Ana Silva', 'email' => 'ana@example.com', 'phone' => '+1 555 0100' ), 'gathering' );
			}
		);
		$started = ttlb_t_start( array( 'text' => 'Hi', 'email' => 'ana@example.com' ) );
		ttlb_t_eq( 'no chat.started on start with an email', 0, count( ttlb_t_lead_events( 'chat.started' ) ) );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Ana Silva, +1 555 0100' ) );
		ttlb_t_eq( 'no lead event after a gathering turn', 0, count( ttlb_t_lead_events( 'chat.started' ) ) + count( ttlb_t_lead_events( 'chat.message' ) ) );
		ttlb_t_eq( 'no lead created', 0, ttlb_t_lead_count() );
		ttlb_t_ai_setup( null, true, null );
	}
);

ttlb_t_test(
	'lead hold (AI on): a confirmed visitor creates exactly one lead event with phone, company, requirements and the transcript; later turns do not duplicate it',
	static function () use ( $ttlb_t_details ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		$d = $ttlb_t_details;
		ttlb_t_ai_reset(
			static function ( int $n ) use ( $d ): array {
				if ( 1 === $n ) {
					return ttlb_t_reply( 'Thanks. What is your email?', array( 'name' => 'Ana Silva' ), 'gathering' );
				}
				if ( 2 === $n ) {
					return ttlb_t_reply( 'Please confirm the details.', $d, 'confirming' );
				}
				return ttlb_t_reply( 'Great, Abdul will follow up.', $d, 'confirmed' );
			}
		);
		$started = ttlb_t_start( array( 'text' => 'Hi, I want Instagram ads' ) );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Ana Silva, ana@example.com' ) );
		ttlb_t_eq( 'no lead while only the summary is shown', 0, count( ttlb_t_lead_events( 'chat.started' ) ) );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Yes, that is right' ) );
		$events = ttlb_t_lead_events( 'chat.started' );
		ttlb_t_eq( 'one chat.started after the yes', 1, count( $events ) );
		$p = $events[0]['payload'] ?? array();
		ttlb_t_eq( 'lead phone', '+1 555 0100', $p['phone'] ?? null );
		ttlb_t_eq( 'lead company', 'Ana Bakery', $p['company'] ?? null );
		ttlb_t_check( 'lead text starts with the qualified header and requirements', str_starts_with( (string) ( $p['text'] ?? '' ), "AI-qualified chat lead\nRequirements: Instagram ads for the bakery" ) );
		ttlb_t_check( 'lead text has the transcript', str_contains( (string) ( $p['text'] ?? '' ), 'Visitor: Hi, I want Instagram ads' ) );
		ttlb_t_eq( 'lead data says qualified by ai', array( 'qualifiedBy' => 'ai' ), $p['data'] ?? null );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Thanks!' ) );
		ttlb_t_eq( 'a later turn does not duplicate the lead', 1, count( ttlb_t_lead_events( 'chat.started' ) ) );
		$conv = TTLB_Chat_Core::conversation( (string) $started['id'] );
		ttlb_t_check( 'conversation linked to the lead', is_string( $conv['leadId'] ) && '' !== $conv['leadId'] );
		ttlb_t_ai_setup( null, true, null );
	}
);

ttlb_t_test(
	'lead hold (AI on): a changed detail after confirmation appends a timeline line',
	static function () use ( $ttlb_t_details, $ttlb_t_details_new ): void {
		ttlb_t_clock_set( ttlb_t_start_ms() );
		ttlb_t_settings( array( 'askEmailAfter' => 0 ) );
		ttlb_t_ai_setup( TTLB_T_KEY, true, null );
		$d = $ttlb_t_details;
		$n2 = $ttlb_t_details_new;
		ttlb_t_ai_reset(
			static function ( int $n ) use ( $d, $n2 ): array {
				if ( 1 === $n ) {
					return ttlb_t_reply( 'Confirm?', $d, 'confirming' );
				}
				return ttlb_t_reply( 'Noted the new number.', $n2, 'confirming' );
			}
		);
		$started = ttlb_t_start( array( 'text' => 'Hi' ) );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Yes, correct' ) );
		TTLB_Chat_Core::send( array( 'id' => $started['id'], 'token' => $started['token'], 'text' => 'Actually my number is different now' ) );
		$lines = array_map( static function ( array $e ): string {
			return (string) ( $e['payload']['text'] ?? '' );
		}, ttlb_t_lead_events( 'chat.message' ) );
		ttlb_t_check( 'timeline line for the changed phone', in_array( 'Visitor updated details: phone +1 555 0199', $lines, true ), implode( ' | ', array_slice( $lines, 0, 5 ) ) );
		ttlb_t_ai_setup( null, true, null );
	}
);

ttlb_t_file_end( $ttlb_t_state );
exit( ttlb_t_finish() > 0 ? 1 : 0 );
