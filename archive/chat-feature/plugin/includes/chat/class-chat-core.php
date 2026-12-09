<?php
/**
 * The chat logic without HTTP: start, send, poll, identify, the owner inbox, replies, status, settings and pruning.
 * Ported from booking-server/src/features/chat/core.mjs. Routes (class-chat-routes.php) map requests onto these methods.
 *
 * Lead writes: the core fires the action `ttlb_lead_event` with ( $type, $payload ) exactly where core.mjs calls
 * leadStore.recordEvent, and never while lead writes are held for AI confirmation. See docs/ttlb-chat.md, "Lead events".
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Turns, AI handling and lead recording for the website chat.
 */
final class TTLB_Chat_Core {

	/** AI replies per conversation. Past it the rule bot answers. */
	const MAX_AI_REPLIES = 40;

	/** Model calls per conversation, failed ones included. */
	const MAX_AI_ATTEMPTS = 60;

	/** Process-wide cap on model calls per hour (shared across PHP requests here, see docs). */
	const AI_CALLS_PER_HOUR = 300;

	/** Context sent to the model: the last messages, capped in characters. */
	const AI_HISTORY_MESSAGES = 30;
	const AI_HISTORY_CHARS    = 12000;

	/** AI replies after which the server shows the summary even if the model has not said it is ready. */
	const MAX_GATHER_REPLIES = 8;

	/** Limiter bucket for model calls (DB fixed window). */
	const CALLS_BUCKET = 'chat_ai_calls';

	/**
	 * Extra options for the model client (tests set retry_delay_ms 0 and a short deadline).
	 *
	 * @var array<string,mixed>
	 */
	public static array $client_options = array();

	/** Yes words and their rules live in TTLB_Chat_Rules. */

	// ----- entry points ---------------------------------------------------------------------------------------------

	/**
	 * Starts a conversation with the first visitor message. Returns the id and token (the only time the token is shown).
	 * When $captcha is given it runs after validation and before any write. It throws on a failed check.
	 *
	 * @param array<string,mixed>  $input   name, email, text, source.
	 * @param callable|null        $captcha Runs the CAPTCHA check, or null when the check is off.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error
	 */
	public static function start( array $input, ?callable $captcha = null ): array {
		$t     = TTLB_Chat_Model::now_ms();
		$text  = TTLB_Chat_Model::clean_text( 'message', $input['text'] ?? null, TTLB_Chat_Model::LIMITS['message'] );
		$name  = TTLB_Chat_Model::clean_text( 'name', $input['name'] ?? null, TTLB_Chat_Model::LIMITS['name'], false, false );
		$raw_email = $input['email'] ?? null;
		$email = null === $raw_email || '' === $raw_email ? '' : TTLB_Chat_Model::clean_email( $raw_email );
		$source = TTLB_Chat_Model::cap_source( $input['source'] ?? null );
		if ( null !== $captcha ) {
			$captcha();
		}
		$token = TTLB_Util::token();
		$id    = TTLB_Util::id();
		$iso   = TTLB_Chat_Model::iso( $t );

		if ( ! TTLB_Chat_Store::lock_start() ) {
			throw self::chat_busy();
		}
		$plan = null;
		$held = false;
		try {
			TTLB_Chat_Store::begin();
			try {
				if ( TTLB_Chat_Store::count_open() >= TTLB_Chat_Model::MAX_OPEN ) {
					throw self::chat_busy();
				}
				$settings = TTLB_Chat_Store::settings();
				$conv     = array(
					'id'               => $id,
					'visitorTokenHash' => TTLB_Util::hash_token( $token ),
					'name'             => $name,
					'email'            => $email,
					'status'           => 'open',
					'messages'         => array(),
					'leadId'           => null,
					'source'           => $source,
					'lastVisitorAt'    => $iso,
					'lastOwnerReadAt'  => null,
					'lastOwnerReplyAt' => null,
					'lastActivityAt'   => $iso,
					'lastNotifiedAt'   => $iso,
					'offlineSentAt'    => null,
					'emailAskedAt'     => null,
					'createdAt'        => $iso,
					'closedAt'         => null,
					'ai'               => null,
				);
				if ( ! empty( $settings['enabled'] ) && '' !== (string) $settings['greeting'] ) {
					self::add_message( $conv, 'bot', (string) $settings['greeting'], $t );
				}
				self::add_message( $conv, 'visitor', $text, $t );
				$held = self::lead_writes_held( $conv, $settings );
				if ( self::ai_on( $conv, $settings ) ) {
					$plan = self::ai_plan( $conv );
				} else {
					self::run_bot( $conv, $settings, $text, $t );
				}
				TTLB_Chat_Store::insert( $conv );
				TTLB_Chat_Store::commit();
			} catch ( Throwable $e ) {
				TTLB_Chat_Store::rollback();
				throw $e;
			}
		} finally {
			TTLB_Chat_Store::unlock_start();
		}

		// Lead event and owner email run first; the model turn (if any) then finishes the reply.
		if ( '' !== $email && ! $held ) {
			self::link_lead( $id );
		}
		self::notify_owner( 'new', $name, $email, $text );
		if ( null !== $plan ) {
			self::complete_ai_turn( $id, $plan, $text );
		}

		$conv     = TTLB_Chat_Store::find( $id );
		$settings = TTLB_Chat_Store::settings();
		return array_merge(
			array(
				'id'       => $id,
				'token'    => $token,
				'messages' => array_map( array( 'TTLB_Chat_Model', 'public_message' ), $conv['messages'] ),
			),
			self::view_state( $conv, $settings )
		);
	}

	/**
	 * A visitor message. Reopens a closed conversation. A standalone yes to the server summary confirms with no model call.
	 * Every other turn asks the model (AI on) or runs the rule bot. Turns of one conversation are serialised.
	 *
	 * @param array<string,mixed> $input id, token, text.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error
	 */
	public static function send( array $input ): array {
		$text = TTLB_Chat_Model::clean_text( 'message', $input['text'] ?? null, TTLB_Chat_Model::LIMITS['message'] );
		$id   = is_string( $input['id'] ?? null ) ? $input['id'] : '';
		if ( '' === $id ) {
			throw self::forbidden();
		}
		if ( ! TTLB_Chat_Store::lock_turn( $id ) ) {
			throw self::chat_busy();
		}
		try {
			return self::send_locked( $id, $input['token'] ?? null, $text );
		} finally {
			// The turn lock is released first, so SMTP latency never holds the conversation.
			TTLB_Chat_Store::unlock_turn( $id );
			self::flush_owner_mail();
		}
	}

	/** @var array<int,array{kind:string,name:string,email:string,text:string}> Owner emails waiting for the turn lock to end. */
	private static array $mail_queue = array();

	/**
	 * Queues an owner email. It is sent by flush_owner_mail(), after the turn lock is released.
	 *
	 * @param string $kind  new or returned.
	 * @param string $name  Visitor name.
	 * @param string $email Visitor email.
	 * @param string $text  Visitor message.
	 * @return void
	 */
	private static function queue_owner_mail( string $kind, string $name, string $email, string $text ): void {
		self::$mail_queue[] = array(
			'kind'  => $kind,
			'name'  => $name,
			'email' => $email,
			'text'  => $text,
		);
	}

	/**
	 * Sends the queued owner emails and empties the queue.
	 *
	 * @return void
	 */
	private static function flush_owner_mail(): void {
		$queue            = self::$mail_queue;
		self::$mail_queue = array();
		foreach ( $queue as $mail ) {
			self::notify_owner( $mail['kind'], $mail['name'], $mail['email'], $mail['text'] );
		}
	}

	/**
	 * Body of send(), run under the turn lock.
	 *
	 * @param string $id    Conversation id.
	 * @param mixed  $token Visitor token.
	 * @param string $text  Checked text.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error
	 */
	private static function send_locked( string $id, $token, string $text ): array {
		$t        = TTLB_Chat_Model::now_ms();
		$notify   = null;
		$lead     = null;
		$held     = false;
		$plan     = null;
		$pending  = null;
		$reconfirm = null;
		$added    = array();

		TTLB_Chat_Store::begin();
		try {
			$conv = self::verified_locked( $id, $token );
			if ( ! self::take_send_slot( $conv['id'], $t ) ) {
				throw self::rate_limited();
			}
			$settings = TTLB_Chat_Store::settings();
			$quiet    = $t - TTLB_Chat_Model::ms( $conv['lastActivityAt'] ) >= TTLB_Chat_Model::SILENCE_MS;
			$gap_ok   = empty( $conv['lastNotifiedAt'] ) || $t - TTLB_Chat_Model::ms( $conv['lastNotifiedAt'] ) >= TTLB_Chat_Model::NOTIFY_GAP_MS;

			$added[]               = self::add_message( $conv, 'visitor', $text, $t );
			$conv['status']        = 'open';
			$conv['closedAt']      = null;
			$conv['lastVisitorAt'] = TTLB_Chat_Model::iso( $t );
			$conv['lastActivityAt'] = TTLB_Chat_Model::iso( $t );
			$held                  = self::lead_writes_held( $conv, $settings );

			$live = null !== TTLB_Chat_Ai_Settings::effective() && ! empty( $settings['enabled'] ) && empty( $conv['lastOwnerReplyAt'] );
			$last_bot = null;
			foreach ( array_reverse( $conv['messages'] ) as $m ) {
				if ( 'bot' === $m['from'] ) {
					$last_bot = $m;
					break;
				}
			}
			$on_summary = null !== $last_bot && isset( $conv['ai']['summaryMsgId'] ) && $last_bot['id'] === $conv['ai']['summaryMsgId'];
			$yes_to_summary = $live
				&& ( $conv['ai']['stage'] ?? '' ) === 'confirming'
				&& self::summary_complete( $conv['ai']['summary'] ?? null )
				&& $on_summary
				&& TTLB_Chat_Rules::is_standalone_yes( $text );

			if ( $yes_to_summary ) {
				$summary     = $conv['ai']['summary'];
				$was_recorded = ! empty( $conv['ai']['confirmedAt'] );
				self::confirm_summary( $conv );
				$added[] = self::add_message( $conv, 'bot', TTLB_Chat_Rules::thank_you( $summary['name'] ), $t );
				if ( $was_recorded ) {
					$reconfirm = array(
						'email' => $summary['email'],
						'name'  => $summary['name'],
						'text'  => 'Visitor confirmed details: ' . $summary['name'] . ', ' . $summary['email'] . ', ' . ( '' !== $summary['phone'] ? $summary['phone'] : 'no phone' ),
					);
				}
			} elseif ( self::ai_on( $conv, $settings ) ) {
				$plan = self::ai_plan( $conv );
			} else {
				foreach ( self::run_bot( $conv, $settings, $text, $t ) as $m ) {
					$added[] = $m;
				}
			}
			// A confirmed summary whose save failed earlier is retried on this turn.
			$pending = self::qualified_lead( $conv );

			if ( $quiet && $gap_ok ) {
				$conv['lastNotifiedAt'] = TTLB_Chat_Model::iso( $t );
				$notify                 = array(
					'name'  => $conv['name'],
					'email' => $conv['email'],
					'text'  => $text,
				);
			}
			$lead = array(
				'email' => $conv['email'],
				'name'  => $conv['name'],
			);
			TTLB_Chat_Store::save( $conv );
			TTLB_Chat_Store::commit();
		} catch ( Throwable $e ) {
			TTLB_Chat_Store::rollback();
			throw $e;
		}

		if ( null !== $notify ) {
			self::queue_owner_mail( 'returned', (string) $notify['name'], (string) $notify['email'], (string) $notify['text'] );
		}
		if ( null !== $pending ) {
			self::record_qualified_lead( $id, $pending );
		}
		if ( null !== $reconfirm ) {
			self::append_to_lead( $reconfirm['email'], $reconfirm['name'], $reconfirm['text'] );
		}
		if ( ! $held ) {
			self::append_to_lead( (string) $lead['email'], (string) $lead['name'], 'Visitor: ' . $text );
		}
		$bot = null !== $plan ? self::complete_ai_turn( $id, $plan, $text ) : array();

		$conv     = TTLB_Chat_Store::find( $id );
		$settings = TTLB_Chat_Store::settings();
		$all      = array_merge( $added, $bot );
		return array_merge(
			array(
				'messages' => array_map( array( 'TTLB_Chat_Model', 'public_message' ), $all ),
			),
			self::view_state( $conv, $settings )
		);
	}

	/**
	 * New messages after `after` (a message id). An unknown or missing `after` returns the whole transcript.
	 *
	 * @param array<string,mixed> $input id, token, after.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 403 when the id or token does not match.
	 */
	public static function poll( array $input ): array {
		$id = is_string( $input['id'] ?? null ) ? $input['id'] : '';
		$conv = '' !== $id ? TTLB_Chat_Store::find( $id ) : null;
		if ( null === $conv || ! TTLB_Chat_Model::token_matches( $conv['visitorTokenHash'], $input['token'] ?? null ) ) {
			throw self::forbidden();
		}
		$settings = TTLB_Chat_Store::settings();
		$after    = is_string( $input['after'] ?? null ) && TTLB_Chat_Model::js_len( $input['after'] ) <= TTLB_Chat_Model::LIMITS['after'] ? $input['after'] : '';
		$list     = $conv['messages'];
		if ( '' !== $after ) {
			foreach ( $list as $index => $m ) {
				if ( $m['id'] === $after ) {
					$list = array_slice( $list, $index + 1 );
					break;
				}
			}
		}
		return array_merge(
			array(
				'messages' => array_map( array( 'TTLB_Chat_Model', 'public_message' ), $list ),
			),
			self::view_state( $conv, $settings )
		);
	}

	/**
	 * Records the visitor's name and email. A new email updates the lead (chat.started with the transcript). While lead
	 * writes are held, only the conversation changes.
	 *
	 * @param array<string,mixed> $input id, token, name, email.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error
	 */
	public static function identify( array $input ): array {
		$email = TTLB_Chat_Model::clean_email( $input['email'] ?? null );
		$name  = TTLB_Chat_Model::clean_text( 'name', $input['name'] ?? null, TTLB_Chat_Model::LIMITS['name'], false, false );
		$id    = is_string( $input['id'] ?? null ) ? $input['id'] : '';
		$changed = false;
		$held    = false;

		TTLB_Chat_Store::begin();
		try {
			$conv = '' !== $id ? TTLB_Chat_Store::find_for_update( $id ) : null;
			if ( null === $conv || ! TTLB_Chat_Model::token_matches( $conv['visitorTokenHash'], $input['token'] ?? null ) ) {
				throw self::forbidden();
			}
			$settings = TTLB_Chat_Store::settings();
			if ( '' !== $name ) {
				$conv['name'] = $name;
			}
			$same = '' !== $conv['email'] && strtolower( $conv['email'] ) === strtolower( $email );
			if ( ! $same ) {
				$conv['email'] = $email;
			}
			$changed = ! $same;
			$held    = self::lead_writes_held( $conv, $settings );
			TTLB_Chat_Store::save( $conv );
			TTLB_Chat_Store::commit();
		} catch ( Throwable $e ) {
			TTLB_Chat_Store::rollback();
			throw $e;
		}
		// A new or changed address is linked. A conversation that still has no lead (for example after a failed save) is
		// retried on the next identify too. link_lead() itself fires chat.started at most once.
		if ( ! $held && ( $changed || '' === (string) ( $conv['leadId'] ?? '' ) ) ) {
			self::link_lead( $id );
		}
		$conv     = TTLB_Chat_Store::find( $id );
		$settings = TTLB_Chat_Store::settings();
		return array_merge( self::view_state( $conv, $settings ), array( 'emailKnown' => true, 'askEmail' => false ) );
	}

	/**
	 * Inbox rows for the admin, newest activity first.
	 *
	 * @param string $status open, closed or all.
	 * @param string $q      Search text.
	 * @return array<int,array<string,mixed>>
	 * @throws TTLB_Api_Error 400 invalid_input for an unknown status.
	 */
	public static function inbox( string $status = 'open', string $q = '' ): array {
		if ( ! in_array( $status, array( 'open', 'closed', 'all' ), true ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'status must be open, closed or all' );
		}
		$out = array();
		foreach ( TTLB_Chat_Store::inbox( $status, $q ) as $row ) {
			$preview = (string) ( $row['last_text'] ?? '' );
			$out[]   = array(
				'id'             => (string) $row['id'],
				'name'           => (string) $row['name'],
				'email'          => (string) $row['email'],
				'status'         => (string) $row['status'],
				'leadId'         => isset( $row['lead_id'] ) && '' !== (string) $row['lead_id'] ? (string) $row['lead_id'] : null,
				'createdAt'      => TTLB_Chat_Model::js_iso( TTLB_Chat_Model::ms( (string) $row['created_at'] ) ),
				'lastActivityAt' => TTLB_Chat_Model::js_iso( TTLB_Chat_Model::ms( (string) $row['last_activity_at'] ) ),
				'messageCount'   => (int) $row['message_count'],
				'unread'         => (int) $row['unread'],
				'lastFrom'       => isset( $row['last_from'] ) ? (string) $row['last_from'] : null,
				'preview'        => mb_substr( $preview, 0, 140, 'UTF-8' ),
			);
		}
		return $out;
	}

	/**
	 * Full transcript for the admin. Opening it marks the visitor messages as read.
	 *
	 * @param string $id Conversation id.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 404 not_found.
	 */
	public static function conversation( string $id ): array {
		$t    = TTLB_Chat_Model::now_ms();
		$conv = TTLB_Chat_Store::find( $id );
		if ( null === $conv ) {
			throw self::not_found();
		}
		$unread = self::unread_count( $conv );
		if ( $unread > 0 || ( empty( $conv['lastOwnerReadAt'] ) && array() !== $conv['messages'] ) ) {
			TTLB_Chat_Store::begin();
			try {
				$locked = TTLB_Chat_Store::find_for_update( $id );
				if ( null !== $locked ) {
					$locked['lastOwnerReadAt'] = TTLB_Chat_Model::iso( $t );
					TTLB_Chat_Store::save( $locked );
				}
				TTLB_Chat_Store::commit();
			} catch ( Throwable $e ) {
				TTLB_Chat_Store::rollback();
				throw $e;
			}
		}
		return array(
			'id'             => $conv['id'],
			'name'           => $conv['name'],
			'email'          => $conv['email'],
			'status'         => $conv['status'],
			'leadId'         => $conv['leadId'],
			'source'         => $conv['source'],
			'createdAt'      => TTLB_Chat_Model::js_iso( TTLB_Chat_Model::ms( $conv['createdAt'] ) ),
			'lastActivityAt' => TTLB_Chat_Model::js_iso( TTLB_Chat_Model::ms( $conv['lastActivityAt'] ) ),
			'closedAt'       => null === $conv['closedAt'] ? null : TTLB_Chat_Model::js_iso( TTLB_Chat_Model::ms( $conv['closedAt'] ) ),
			'unread'         => $unread,
			'messages'       => array_map( array( 'TTLB_Chat_Model', 'public_message' ), $conv['messages'] ),
		);
	}

	/**
	 * An owner reply. Needs an open conversation. Also appended to the lead timeline. A reply is a takeover: the model
	 * stops for this conversation.
	 *
	 * @param string $id   Conversation id.
	 * @param mixed  $text Reply text.
	 * @return array<string,mixed> The stored message.
	 * @throws TTLB_Api_Error
	 */
	public static function reply( string $id, $text ): array {
		$t    = TTLB_Chat_Model::now_ms();
		$text = TTLB_Chat_Model::clean_text( 'message', $text, TTLB_Chat_Model::LIMITS['message'] );
		TTLB_Chat_Store::begin();
		try {
			$conv = TTLB_Chat_Store::find_for_update( $id );
			if ( null === $conv ) {
				throw self::not_found();
			}
			if ( 'open' !== $conv['status'] ) {
				throw new TTLB_Api_Error( 409, 'conversation_closed', 'Reopen this conversation before replying.' );
			}
			$msg                       = self::add_message( $conv, 'owner', $text, $t );
			$conv['lastActivityAt']    = TTLB_Chat_Model::iso( $t );
			$conv['lastOwnerReplyAt']  = TTLB_Chat_Model::iso( $t );
			$conv['lastOwnerReadAt']   = TTLB_Chat_Model::iso( $t );
			TTLB_Chat_Store::save( $conv );
			TTLB_Chat_Store::commit();
		} catch ( Throwable $e ) {
			TTLB_Chat_Store::rollback();
			throw $e;
		}
		$after = TTLB_Chat_Store::find( $id );
		if ( null === $after ) {
			return TTLB_Chat_Model::public_message( $msg );
		}
		// link_lead() fires chat.started once per conversation (leadStartedAt), so a reply never repeats the transcript event.
		if ( empty( $after['leadId'] ) && '' !== $after['email'] ) {
			self::link_lead( $id );
		}
		self::append_to_lead( (string) $after['email'], (string) $after['name'], 'Reply from us: ' . $text );
		return TTLB_Chat_Model::public_message( $msg );
	}

	/**
	 * Closes or reopens a conversation. Closed conversations are pruned 180 days after their last activity.
	 *
	 * @param string $id     Conversation id.
	 * @param mixed  $status open or closed.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error
	 */
	public static function set_status( string $id, $status ): array {
		if ( ! is_string( $status ) || ! in_array( $status, TTLB_Chat_Model::STATUSES, true ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'status must be open or closed' );
		}
		$t = TTLB_Chat_Model::now_ms();
		TTLB_Chat_Store::begin();
		try {
			$conv = TTLB_Chat_Store::find_for_update( $id );
			if ( null === $conv ) {
				throw self::not_found();
			}
			$conv['status']   = $status;
			$conv['closedAt'] = 'closed' === $status ? TTLB_Chat_Model::iso( $t ) : null;
			TTLB_Chat_Store::save( $conv );
			TTLB_Chat_Store::commit();
		} catch ( Throwable $e ) {
			TTLB_Chat_Store::rollback();
			throw $e;
		}
		return array(
			'id'       => $id,
			'status'   => $status,
			'closedAt' => null === $conv['closedAt'] ? null : TTLB_Chat_Model::js_iso( TTLB_Chat_Model::ms( $conv['closedAt'] ) ),
		);
	}

	/**
	 * Saves bot settings after checking them.
	 *
	 * @param mixed $input Settings from the admin form.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function save_settings( $input ): array {
		$settings = TTLB_Chat_Model::normalize_settings( $input, TTLB_Chat_Store::settings() );
		TTLB_Chat_Store::save_settings( $settings );
		return $settings;
	}

	/**
	 * Retry sweep (cron ttlb_chat_retry): records every confirmed summary whose lead save failed. Each conversation runs under
	 * its turn lock. Returns the number of leads saved.
	 *
	 * @return int
	 */
	public static function retry_qualified_leads(): int {
		$saved = 0;
		foreach ( TTLB_Chat_Store::pending_lead_ids() as $id ) {
			if ( ! TTLB_Chat_Store::lock_turn( $id ) ) {
				continue;
			}
			try {
				$conv = TTLB_Chat_Store::find( $id );
				$q    = null !== $conv ? self::qualified_lead( $conv ) : null;
				if ( null !== $q && self::record_qualified_lead( $id, $q ) ) {
					++$saved;
				}
			} finally {
				TTLB_Chat_Store::unlock_turn( $id );
			}
		}
		return $saved;
	}

	/**
	 * Closes open conversations idle for 30 days, then deletes closed ones last active 180 days ago. Returns the number deleted.
	 *
	 * @return int
	 */
	public static function prune(): int {
		$t = TTLB_Chat_Model::now_ms();
		return TTLB_Chat_Store::prune(
			TTLB_Chat_Model::iso( $t ),
			TTLB_Chat_Model::iso( $t - TTLB_Chat_Model::IDLE_CLOSE_MS ),
			TTLB_Chat_Model::iso( $t - TTLB_Chat_Model::PRUNE_AFTER_MS )
		);
	}

	// ----- conversation state helpers --------------------------------------------------------------------------------

	/**
	 * The conversation when the id and token match, otherwise 403 (unknown ids get the same answer). Used under the lock.
	 *
	 * @param string $id    Conversation id.
	 * @param mixed  $token Token.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 403.
	 */
	private static function verified_locked( string $id, $token ): array {
		$conv = TTLB_Chat_Store::find_for_update( $id );
		if ( null === $conv || ! TTLB_Chat_Model::token_matches( $conv['visitorTokenHash'], $token ) ) {
			throw self::forbidden();
		}
		return $conv;
	}

	/**
	 * One visitor message slot: at most SENDS_PER_MINUTE visitor messages in the last minute. Counts stored messages.
	 *
	 * @param string $id Conversation id.
	 * @param int    $t  Now in ms.
	 * @return bool
	 */
	private static function take_send_slot( string $id, int $t ): bool {
		$since = TTLB_Chat_Model::iso( $t - TTLB_Chat_Model::MINUTE_MS );
		return TTLB_Chat_Store::visitor_messages_since( $id, $since ) < TTLB_Chat_Model::SENDS_PER_MINUTE;
	}

	/**
	 * AI mode for this conversation: a key is set, the bot is on, the owner has not taken over, and the caps are not reached.
	 *
	 * @param array<string,mixed> $conv     Conversation.
	 * @param array<string,mixed> $settings Bot settings.
	 * @return bool
	 */
	private static function ai_on( array $conv, array $settings ): bool {
		$ai = $conv['ai'] ?? null;
		return null !== TTLB_Chat_Ai_Settings::effective()
			&& ! empty( $settings['enabled'] )
			&& empty( $conv['lastOwnerReplyAt'] )
			&& (int) ( $ai['replies'] ?? 0 ) < self::MAX_AI_REPLIES
			&& (int) ( $ai['aiAttempts'] ?? 0 ) < self::MAX_AI_ATTEMPTS;
	}

	/**
	 * Lead writes are held while AI mode runs and the visitor has not confirmed.
	 *
	 * @param array<string,mixed> $conv     Conversation.
	 * @param array<string,mixed> $settings Bot settings.
	 * @return bool
	 */
	private static function lead_writes_held( array $conv, array $settings ): bool {
		return self::ai_on( $conv, $settings ) && empty( $conv['ai']['confirmedAt'] );
	}

	/**
	 * Status, emailKnown, askEmail and ai, as the widget reads them.
	 *
	 * @param array<string,mixed> $conv     Conversation.
	 * @param array<string,mixed> $settings Bot settings.
	 * @return array{status:string,emailKnown:bool,askEmail:bool,ai:bool}
	 */
	private static function view_state( array $conv, array $settings ): array {
		$ai = self::ai_on( $conv, $settings );
		return array(
			'status'     => (string) $conv['status'],
			'emailKnown' => '' !== (string) $conv['email'],
			'askEmail'   => ! $ai && self::ask_email_now( $conv, $settings ),
			'ai'         => $ai,
		);
	}

	/**
	 * The email prompt shows when the visitor has no address and has written enough messages.
	 *
	 * @param array<string,mixed> $conv     Conversation.
	 * @param array<string,mixed> $settings Bot settings.
	 * @return bool
	 */
	private static function ask_email_now( array $conv, array $settings ): bool {
		$visitor = 0;
		foreach ( $conv['messages'] as $m ) {
			if ( 'visitor' === $m['from'] ) {
				++$visitor;
			}
		}
		return '' === (string) $conv['email'] && (int) $settings['askEmailAfter'] > 0 && $visitor >= (int) $settings['askEmailAfter'];
	}

	/**
	 * Visitor messages the owner has not read yet.
	 *
	 * @param array<string,mixed> $conv Conversation.
	 * @return int
	 */
	private static function unread_count( array $conv ): int {
		$read  = TTLB_Chat_Model::ms( $conv['lastOwnerReadAt'] );
		$count = 0;
		foreach ( $conv['messages'] as $m ) {
			if ( 'visitor' === $m['from'] && TTLB_Chat_Model::ms( $m['at'] ) > $read ) {
				++$count;
			}
		}
		return $count;
	}

	/**
	 * Adds a message to the conversation and keeps only the newest 200 in memory (the store trims the rows too).
	 *
	 * @param array<string,mixed> $conv Conversation (by reference).
	 * @param string              $from visitor, bot or owner.
	 * @param string              $text Text.
	 * @param int                 $t    Time in ms.
	 * @return array<string,mixed>
	 */
	private static function add_message( array &$conv, string $from, string $text, int $t ): array {
		$msg = array(
			'id'   => TTLB_Util::id(),
			'at'   => TTLB_Chat_Model::iso( $t ),
			'from' => $from,
			'text' => $text,
		);
		$conv['messages'][] = $msg;
		$max                = TTLB_Chat_Model::LIMITS['messages'];
		if ( count( $conv['messages'] ) > $max ) {
			$conv['messages'] = array_slice( $conv['messages'], count( $conv['messages'] ) - $max );
		}
		return $msg;
	}

	/**
	 * Automatic replies to one visitor message (rule bot). Keyword rule, else the offline message (once, outside business
	 * hours, while the owner has not replied), then the email request (once).
	 *
	 * @param array<string,mixed> $conv     Conversation (by reference).
	 * @param array<string,mixed> $settings Bot settings.
	 * @param string              $text     Visitor text.
	 * @param int                 $t        Time in ms.
	 * @return array<int,array<string,mixed>> Messages added.
	 */
	private static function run_bot( array &$conv, array $settings, string $text, int $t ): array {
		$added = array();
		if ( empty( $settings['enabled'] ) ) {
			return $added;
		}
		$rule = TTLB_Chat_Model::match_rule( (array) $settings['rules'], $text );
		if ( null !== $rule ) {
			$added[] = self::add_message( $conv, 'bot', (string) $rule['answer'], $t );
		} else {
			$owner_replied = false;
			foreach ( $conv['messages'] as $m ) {
				if ( 'owner' === $m['from'] ) {
					$owner_replied = true;
					break;
				}
			}
			$offline = (string) $settings['offlineMessage'];
			if ( ! $owner_replied && empty( $conv['offlineSentAt'] ) && '' !== $offline && ! TTLB_Chat_Model::is_within_hours( self::hours( $settings ), $t, self::owner_timezone() ) ) {
				$conv['offlineSentAt'] = TTLB_Chat_Model::iso( $t );
				$added[]               = self::add_message( $conv, 'bot', $offline, $t );
			}
		}
		if ( '' === (string) $conv['email'] && empty( $conv['emailAskedAt'] ) && (int) $settings['askEmailAfter'] > 0 && self::ask_email_now( $conv, $settings ) ) {
			$conv['emailAskedAt'] = TTLB_Chat_Model::iso( $t );
			$added[]              = self::add_message( $conv, 'bot', TTLB_Chat_Model::ASK_EMAIL, $t );
		}
		return $added;
	}

	/**
	 * Business hours from the settings.
	 *
	 * @param array<string,mixed> $settings Bot settings.
	 * @return array{days:int[],start:string,end:string}|null
	 */
	private static function hours( array $settings ): ?array {
		return is_array( $settings['businessHours'] ?? null ) ? $settings['businessHours'] : null;
	}

	/**
	 * The owner's time zone (setting owner_timezone).
	 *
	 * @return string
	 */
	private static function owner_timezone(): string {
		return (string) TTLB_Settings::get( 'owner_timezone', 'America/New_York' );
	}

	// ----- AI turn -----------------------------------------------------------------------------------------------------

	/**
	 * The last messages for the model, newest kept, within 30 messages and 12000 characters.
	 *
	 * @param array<int,array<string,mixed>> $messages Messages, oldest first.
	 * @return array<int,array{from:string,text:string}>
	 */
	private static function ai_history( array $messages ): array {
		$picked = array();
		$chars  = 0;
		for ( $i = count( $messages ) - 1; $i >= 0 && count( $picked ) < self::AI_HISTORY_MESSAGES; $i-- ) {
			$m   = $messages[ $i ];
			$len = TTLB_Chat_Model::js_len( (string) $m['text'] );
			if ( $chars + $len > self::AI_HISTORY_CHARS ) {
				break;
			}
			array_unshift( $picked, array( 'from' => (string) $m['from'], 'text' => (string) $m['text'] ) );
			$chars += $len;
		}
		return $picked;
	}

	/**
	 * What one model turn needs. Counts the attempt on the conversation. The call itself happens outside the transaction.
	 *
	 * @param array<string,mixed> $conv Conversation (by reference).
	 * @return array{system:string,history:array<int,array{from:string,text:string}>}
	 */
	private static function ai_plan( array &$conv ): array {
		if ( ! isset( $conv['ai'] ) || ! is_array( $conv['ai'] ) ) {
			$conv['ai'] = self::empty_ai();
		}
		$conv['ai']['aiAttempts'] = (int) ( $conv['ai']['aiAttempts'] ?? 0 ) + 1;
		$state = $conv['ai'];
		// Visitor-typed name and email are hints only (unconfirmed), so the model does not ask for them again.
		$known = array(
			'name'         => self::nonempty( $state['name'] ?? '', (string) $conv['name'] ),
			'email'        => self::nonempty( $state['email'] ?? '', (string) $conv['email'] ),
			'phone'        => (string) ( $state['phone'] ?? '' ),
			'company'      => (string) ( $state['company'] ?? '' ),
			'requirements' => (string) ( $state['requirements'] ?? '' ),
		);
		return array(
			'system'  => TTLB_Chat_Prompt::build( $known, (string) ( $state['stage'] ?? 'gathering' ) ),
			'history' => self::ai_history( $conv['messages'] ),
		);
	}

	/**
	 * Model call. Never throws: a failure is logged by code only, and null means "use the rule-bot path".
	 *
	 * @param array{system:string,history:array<int,array{from:string,text:string}>} $plan Plan.
	 * @return array{reply:string,lead:array<string,string>,stage:string}|null
	 */
	private static function call_ai( array $plan ): ?array {
		$eff = TTLB_Chat_Ai_Settings::effective();
		if ( null === $eff ) {
			return null;
		}
		$hit = TTLB_RateLimit::hit( self::CALLS_BUCKET, 'global', self::AI_CALLS_PER_HOUR, 3600 );
		if ( ! $hit['allowed'] ) {
			error_log( 'TTLB chat: AI skipped (hourly limit)' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return null;
		}
		try {
			$client = TTLB_Chat_Ai::client( $eff['key'], $eff['model'], self::$client_options );
			return $client->reply( $plan );
		} catch ( TTLB_Chat_Ai_Error $err ) {
			error_log( 'TTLB chat: AI failed (' . $err->error_code . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return null;
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat: AI failed (' . get_class( $e ) . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return null;
		}
	}

	/**
	 * Second half of a model turn: calls the model, then writes the reply (or the rule-bot fallback) under a transaction.
	 * If the owner took over meanwhile, the result is discarded.
	 *
	 * @param string                                                                 $id   Conversation id.
	 * @param array{system:string,history:array<int,array{from:string,text:string}>} $plan Plan.
	 * @param string                                                                 $text Visitor text.
	 * @return array<int,array<string,mixed>> Bot messages added.
	 */
	private static function complete_ai_turn( string $id, array $plan, string $text ): array {
		$result = self::call_ai( $plan );
		$note   = null;
		$added  = array();

		TTLB_Chat_Store::begin();
		try {
			$conv = TTLB_Chat_Store::find_for_update( $id );
			if ( null !== $conv ) {
				$settings = TTLB_Chat_Store::settings();
				$t        = TTLB_Chat_Model::now_ms();
				// Takeover while the model was running: add nothing, apply nothing, save nothing.
				if ( empty( $conv['lastOwnerReplyAt'] ) && ! empty( $settings['enabled'] ) ) {
					if ( null !== $result ) {
						$applied = self::apply_ai( $conv, $result, $text );
						if ( '' !== $applied['note'] ) {
							$note = array(
								'email' => (string) ( $conv['ai']['summary']['email'] ?? '' ),
								'name'  => (string) $conv['name'],
								'text'  => $applied['note'],
							);
						}
						$msg = self::add_message( $conv, 'bot', $applied['reply'], $t );
						if ( $applied['posted'] ) {
							$conv['ai']['summaryMsgId'] = $msg['id'];
						}
						$added[] = $msg;
					} else {
						$added = self::run_bot( $conv, $settings, $text, $t );
						if ( array() === $added ) {
							$fallback = '' !== (string) $conv['email'] ? TTLB_Chat_Rules::AI_FALLBACK_MESSAGE : TTLB_Chat_Rules::AI_FALLBACK_ASK_EMAIL;
							$added[]  = self::add_message( $conv, 'bot', $fallback, $t );
						}
					}
					TTLB_Chat_Store::save( $conv );
				}
			}
			TTLB_Chat_Store::commit();
		} catch ( Throwable $e ) {
			TTLB_Chat_Store::rollback();
			throw $e;
		}
		if ( null !== $note ) {
			self::append_to_lead( $note['email'], $note['name'], $note['text'] );
		}
		return $added;
	}

	/**
	 * Merges one model answer into the conversation and decides the stage. The model is untrusted: it can set gathering or
	 * confirming. Its confirmed is ignored. The reply the visitor sees is the server summary whenever the stage becomes
	 * confirming, and never a claim of saving before confirmation.
	 *
	 * @param array<string,mixed>                                       $conv   Conversation (by reference).
	 * @param array{reply:string,lead:array<string,string>,stage:string} $result Model answer.
	 * @param string                                                    $visitor_text Visitor text.
	 * @return array{reply:string,note:string,posted:bool}
	 */
	private static function apply_ai( array &$conv, array $result, string $visitor_text ): array {
		if ( ! isset( $conv['ai'] ) || ! is_array( $conv['ai'] ) ) {
			$conv['ai'] = self::empty_ai();
		}
		$state      = $conv['ai'];
		$prev_stage = (string) $state['stage'];
		$was_confirmed = ! empty( $state['confirmedAt'] );
		$before        = self::pick_fields( $state );

		// Merge: only non-empty, validated values overwrite. The email stays in conv.ai until the visitor confirms.
		$lead     = $result['lead'];
		$incoming = array(
			'name'         => self::tidy( $lead['name'], TTLB_Chat_Model::LIMITS['name'] ),
			'email'        => TTLB_Chat_Model::safe_email( self::tidy( $lead['email'], TTLB_Chat_Model::LIMITS['email'] ) ),
			'phone'        => self::tidy( $lead['phone'], 50 ),
			'company'      => self::tidy( $lead['company'], 200 ),
			'requirements' => self::tidy( $lead['requirements'], 2000 ),
		);
		// Backstop for the lead fields the visitor sees on the summary: a field carrying code is never stored, and a name or
		// company with a line break would break the summary layout, so it is dropped too.
		foreach ( array( 'name', 'phone', 'company', 'requirements' ) as $key ) {
			if ( TTLB_Chat_Rules::looks_like_lead_code( $incoming[ $key ] ) ) {
				$incoming[ $key ] = '';
			}
		}
		foreach ( array( 'name', 'company' ) as $key ) {
			if ( 0 !== preg_match( '/[\r\n\x{2028}\x{2029}]/u', $incoming[ $key ] ) ) {
				$incoming[ $key ] = '';
			}
		}
		foreach ( array_keys( $incoming ) as $key ) {
			if ( '' !== $incoming[ $key ] ) {
				$state[ $key ] = $incoming[ $key ];
			}
		}
		$after = self::pick_fields( $state );

		$reply = TTLB_Chat_Rules::limit_reply( $result['reply'] );
		// Backstop for the prompt's scope rule: a reply that carries code never reaches the visitor.
		if ( TTLB_Chat_Rules::looks_like_code( $result['reply'] ) ) {
			$reply = TTLB_Chat_Rules::OFF_TOPIC_REPLY;
		}
		$posted = false;
		$stage  = 'gathering';
		// The summary starts when the model says it has everything, or after MAX_GATHER_REPLIES. Once past gathering, stay past it.
		$ready = 'gathering' !== $result['stage'] || 'gathering' !== $prev_stage || (int) $state['replies'] >= self::MAX_GATHER_REPLIES;
		if ( self::summary_complete( $after ) && $ready ) {
			$sum = $state['summary'];
			$yes = TTLB_Chat_Rules::looks_like_yes( $visitor_text );
			// Re-snapshot when the identity changed, or when other details changed on a turn that is not a yes.
			$resnap = null === $sum || ! self::same_identity( $after, $sum ) || ( ! self::same_other( $after, $sum ) && ! $yes );
			if ( 'confirmed' === $prev_stage && ! $resnap ) {
				$stage = 'confirmed';
			} else {
				$stage = 'confirming';
				if ( $resnap ) {
					$state['summary'] = self::pick_fields( $after );
				}
				if ( 'confirming' !== $prev_stage || $resnap ) {
					$reply  = TTLB_Chat_Rules::server_summary( $state['summary'] );
					$posted = true;
				} elseif ( ! $yes ) {
					// The visitor asked something while confirming: answer it, then show the summary again.
					$reply = 1 === preg_match( TTLB_Chat_Rules::SAVED_CLAIM_RE, $reply )
						? TTLB_Chat_Rules::server_summary( $state['summary'] )
						: $reply . "\n\n" . TTLB_Chat_Rules::server_summary( $state['summary'] );
					$posted = true;
				}
			}
		}
		if ( 'confirmed' !== $stage && 1 === preg_match( TTLB_Chat_Rules::SAVED_CLAIM_RE, $reply ) ) {
			if ( 'confirming' === $stage ) {
				$reply  = TTLB_Chat_Rules::server_summary( $state['summary'] );
				$posted = true;
			} else {
				$reply  = TTLB_Chat_Rules::AI_GATHER_REPLY;
				$posted = false;
			}
		}
		$state['stage']   = $stage;
		$state['replies'] = (int) $state['replies'] + 1;
		$conv['ai']       = $state;

		// After confirmation, a changed detail is noted on the lead timeline (validated values only).
		$note = '';
		if ( $was_confirmed ) {
			$changed = array();
			foreach ( array( 'name', 'email', 'phone', 'company', 'requirements' ) as $key ) {
				if ( '' !== $after[ $key ] && $after[ $key ] !== $before[ $key ] ) {
					$changed[] = $key . ' ' . mb_substr( $after[ $key ], 0, 200, 'UTF-8' );
				}
			}
			if ( array() !== $changed ) {
				$note = 'Visitor updated details: ' . implode( ', ', $changed );
			}
		}
		return array(
			'reply'  => $reply,
			'note'   => $note,
			'posted' => $posted,
		);
	}

	/**
	 * The yes to the server summary confirms from the snapshot, with no model call. Sets the conversation's email and name.
	 *
	 * @param array<string,mixed> $conv Conversation (by reference).
	 * @return void
	 */
	private static function confirm_summary( array &$conv ): void {
		$conv['ai']['stage'] = 'confirmed';
		$conv['email']       = (string) $conv['ai']['summary']['email'];
		$conv['name']        = (string) $conv['ai']['summary']['name'];
	}

	/**
	 * The lead to record, once: stage confirmed, a complete summary, not recorded before. Null otherwise.
	 *
	 * @param array<string,mixed> $conv Conversation.
	 * @return array<string,mixed>|null
	 */
	private static function qualified_lead( array $conv ): ?array {
		$state = $conv['ai'] ?? null;
		if ( ! is_array( $state ) || 'confirmed' !== ( $state['stage'] ?? '' ) || ! empty( $state['confirmedAt'] ) || ! self::summary_complete( $state['summary'] ?? null ) ) {
			return null;
		}
		$s = $state['summary'];
		return array(
			'email'        => $s['email'],
			'name'         => $s['name'],
			'phone'        => $s['phone'],
			'company'      => $s['company'],
			'requirements' => $s['requirements'],
			'source'       => $conv['source'],
			'text'         => "AI-qualified chat lead\nRequirements: " . $s['requirements'] . "\n\n" . TTLB_Chat_Model::transcript_text( $conv['messages'] ),
		);
	}

	/**
	 * Records the AI-qualified lead. confirmedAt is set only on success, so a failure is retried on a later turn.
	 *
	 * @param string              $id Conversation id.
	 * @param array<string,mixed> $q  Lead payload from qualified_lead().
	 * @return bool
	 */
	private static function record_qualified_lead( string $id, array $q ): bool {
		$lead_id = self::record_lead(
			'chat.started',
			array(
				'email'   => $q['email'],
				'name'    => '' !== $q['name'] ? $q['name'] : null,
				'phone'   => '' !== $q['phone'] ? $q['phone'] : null,
				'company' => '' !== $q['company'] ? $q['company'] : null,
				'text'    => $q['text'],
				'source'  => $q['source'],
				'data'    => array( 'qualifiedBy' => 'ai' ),
			)
		);
		if ( null === $lead_id ) {
			error_log( 'TTLB chat: AI lead save failed (no lead consumer or error)' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return false;
		}
		TTLB_Chat_Store::begin();
		try {
			$conv = TTLB_Chat_Store::find_for_update( $id );
			if ( null !== $conv && isset( $conv['ai'] ) && is_array( $conv['ai'] ) ) {
				$conv['leadId'] = $lead_id;
				if ( empty( $conv['leadStartedAt'] ) ) {
					$conv['leadStartedAt'] = TTLB_Chat_Model::iso( TTLB_Chat_Model::now_ms() );
				}
				$conv['ai']['confirmedAt'] = TTLB_Chat_Model::iso( TTLB_Chat_Model::now_ms() );
				TTLB_Chat_Store::save( $conv );
			}
			TTLB_Chat_Store::commit();
		} catch ( Throwable $e ) {
			TTLB_Chat_Store::rollback();
			throw $e;
		}
		return true;
	}

	// ----- lead events --------------------------------------------------------------------------------------------------

	/** @var bool Set once the "no CRM listener" notice has been logged in this request. */
	private static bool $no_crm_logged = false;

	/**
	 * Fires ttlb_lead_event with $payload['result'], a stdClass the listener fills: ->id (string lead id) on success, ->error
	 * true on failure. Returns the lead id, or null when the save did not happen: no listener is registered (logged once per
	 * request), the listener threw, set error, or reported no id. A null from a confirmed AI lead leaves lead_pending set, so
	 * retry_qualified_leads() tries again.
	 *
	 * @param string              $type    Event type, e.g. chat.started or chat.message.
	 * @param array<string,mixed> $payload Event data.
	 * @return string|null
	 */
	private static function record_lead( string $type, array $payload ): ?string {
		if ( ! has_action( 'ttlb_lead_event' ) ) {
			if ( ! self::$no_crm_logged ) {
				self::$no_crm_logged = true;
				error_log( 'TTLB chat: no ttlb_lead_event listener; chat leads are not saved to the CRM' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
			return null;
		}
		$result            = new stdClass();
		$result->id        = null;
		$result->error     = false;
		$payload['result'] = $result;
		try {
			do_action( 'ttlb_lead_event', $type, $payload );
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat: lead event failed (' . get_class( $e ) . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return null;
		}
		if ( true === $result->error ) {
			error_log( 'TTLB chat: lead event reported an error (' . $type . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return null;
		}
		if ( is_string( $result->id ) && '' !== $result->id ) {
			return $result->id;
		}
		// Only a creating event (chat.started) is an error without an id. A timeline line for an unknown address correctly has none.
		if ( 'chat.started' === $type ) {
			error_log( 'TTLB chat: lead event returned no lead id (' . $type . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
		return null;
	}

	/**
	 * Records the chat.started lead for a conversation that has an email, at most once per conversation. The leadStartedAt
	 * flag and the lead id are stored only when the listener saved the lead and reported its id; a failed save leaves the
	 * flag unset, so a later owner reply or identify may try again.
	 *
	 * @param string $id Conversation id.
	 * @return void
	 */
	private static function link_lead( string $id ): void {
		$conv = TTLB_Chat_Store::find( $id );
		if ( null === $conv || '' === $conv['email'] || ! empty( $conv['leadStartedAt'] ) ) {
			return;
		}
		// Atomic claim: a conditional UPDATE, so of several concurrent identify / reply calls only one fires chat.started.
		if ( ! TTLB_Chat_Store::claim_lead_start( $id ) ) {
			return;
		}
		$lead_id = self::record_lead(
			'chat.started',
			array(
				'email'  => $conv['email'],
				'name'   => '' !== $conv['name'] ? $conv['name'] : null,
				'text'   => TTLB_Chat_Model::transcript_text( $conv['messages'] ),
				'source' => $conv['source'],
			)
		);
		if ( null === $lead_id ) {
			TTLB_Chat_Store::release_lead_start( $id );
			return;
		}
		TTLB_Chat_Store::begin();
		try {
			$locked = TTLB_Chat_Store::find_for_update( $id );
			if ( null !== $locked ) {
				// leadStartedAt was set by the claim above; the save stores the lead id it returned.
				$locked['leadId'] = $lead_id;
				TTLB_Chat_Store::save( $locked );
			}
			TTLB_Chat_Store::commit();
		} catch ( Throwable $e ) {
			TTLB_Chat_Store::rollback();
			throw $e;
		}
	}

	/**
	 * Appends a line to the lead timeline when the visitor has an email. Never creates a lead.
	 *
	 * @param string $email Visitor email.
	 * @param string $name  Visitor name.
	 * @param string $text  Timeline line.
	 * @return void
	 */
	private static function append_to_lead( string $email, string $name, string $text ): void {
		if ( '' === $email ) {
			return;
		}
		self::record_lead(
			'chat.message',
			array(
				'email' => $email,
				'name'  => '' !== $name ? $name : null,
				'text'  => $text,
			)
		);
	}

	/**
	 * Owner email for a new chat or a returned visitor. Failures are logged by code only.
	 *
	 * @param string $kind  new or returned.
	 * @param string $name  Visitor name.
	 * @param string $email Visitor email.
	 * @param string $text  Visitor message.
	 * @return void
	 */
	private static function notify_owner( string $kind, string $name, string $email, string $text ): void {
		$to = self::owner_recipients();
		if ( array() === $to || ! TTLB_Mail::configured() ) {
			return;
		}
		$mail = TTLB_Chat_Notify::render( $kind, $name, $email, $text );
		if ( ! TTLB_Mail::send( $to, $mail['subject'], $mail['html'], $mail['text'] ) ) {
			error_log( 'TTLB chat: owner email failed (send)' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * Owner recipients: notify_emails when set, else owner_email.
	 *
	 * @return string[]
	 */
	private static function owner_recipients(): array {
		$notify = TTLB_Settings::get( 'notify_emails', array() );
		if ( is_array( $notify ) && array() !== $notify ) {
			return array_values( array_filter( array_map( 'strval', $notify ), 'strlen' ) );
		}
		$owner = (string) TTLB_Settings::get( 'owner_email', '' );
		return '' !== $owner ? array( $owner ) : array();
	}

	// ----- small helpers ------------------------------------------------------------------------------------------------

	/**
	 * Empty AI state for a conversation.
	 *
	 * @return array<string,mixed>
	 */
	private static function empty_ai(): array {
		return array(
			'name'         => '',
			'email'        => '',
			'phone'        => '',
			'company'      => '',
			'requirements' => '',
			'stage'        => 'gathering',
			'replies'      => 0,
			'aiAttempts'   => 0,
			'confirmedAt'  => null,
			'summaryMsgId' => null,
			'summary'      => null,
		);
	}

	/**
	 * The five summary fields of a state (or of a summary snapshot).
	 *
	 * @param array<string,mixed>|null $s State.
	 * @return array<string,string>
	 */
	private static function pick_fields( ?array $s ): array {
		return array(
			'name'         => (string) ( $s['name'] ?? '' ),
			'email'        => (string) ( $s['email'] ?? '' ),
			'phone'        => (string) ( $s['phone'] ?? '' ),
			'company'      => (string) ( $s['company'] ?? '' ),
			'requirements' => (string) ( $s['requirements'] ?? '' ),
		);
	}

	/**
	 * Summary is complete when name, email and requirements are present (non-empty).
	 *
	 * @param mixed $s Summary or null.
	 * @return bool
	 */
	private static function summary_complete( $s ): bool {
		return is_array( $s ) && '' !== (string) ( $s['name'] ?? '' ) && '' !== (string) ( $s['email'] ?? '' ) && '' !== (string) ( $s['requirements'] ?? '' );
	}

	/**
	 * Same name, email and phone (normalised).
	 *
	 * @param array<string,string> $a A.
	 * @param array<string,string> $b B.
	 * @return bool
	 */
	private static function same_identity( array $a, array $b ): bool {
		return self::norm_name( $a['name'] ) === self::norm_name( $b['name'] )
			&& strtolower( trim( $a['email'] ) ) === strtolower( trim( $b['email'] ) )
			&& self::norm_phone( $a['phone'] ) === self::norm_phone( $b['phone'] );
	}

	/**
	 * Same company and requirements (normalised). Drift here does not block a yes.
	 *
	 * @param array<string,string> $a A.
	 * @param array<string,string> $b B.
	 * @return bool
	 */
	private static function same_other( array $a, array $b ): bool {
		return self::norm_name( $a['company'] ) === self::norm_name( $b['company'] )
			&& self::norm_name( $a['requirements'] ) === self::norm_name( $b['requirements'] );
	}

	/**
	 * Trimmed, single-spaced, lower case text.
	 *
	 * @param string $value Text.
	 * @return string
	 */
	private static function norm_name( string $value ): string {
		return mb_strtolower( (string) preg_replace( '/\s+/u', ' ', trim( $value ) ), 'UTF-8' );
	}

	/**
	 * Digits only.
	 *
	 * @param string $value Text.
	 * @return string
	 */
	private static function norm_phone( string $value ): string {
		return (string) preg_replace( '/\D/', '', $value );
	}

	/**
	 * Removes control characters and caps the length (characters). Used for fields the model returned.
	 *
	 * @param mixed $value Value.
	 * @param int   $max   Cap.
	 * @return string
	 */
	private static function tidy( $value, int $max ): string {
		$text = (string) ( $value ?? '' );
		$text = (string) preg_replace( '/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', '', $text );
		return mb_substr( TTLB_Chat_Rules::trim_ws( $text ), 0, $max, 'UTF-8' );
	}

	/**
	 * First argument when it is non-empty, otherwise the second.
	 *
	 * @param mixed  $first  Preferred value.
	 * @param string $second Fallback.
	 * @return string
	 */
	private static function nonempty( $first, string $second ): string {
		$value = (string) ( $first ?? '' );
		return '' !== $value ? $value : $second;
	}

	/**
	 * 403 for a wrong or unknown id/token.
	 *
	 * @return TTLB_Api_Error
	 */
	public static function forbidden(): TTLB_Api_Error {
		return new TTLB_Api_Error( 403, 'forbidden', 'This chat could not be verified. Start a new chat to continue.' );
	}

	/**
	 * 404 for an unknown conversation.
	 *
	 * @return TTLB_Api_Error
	 */
	public static function not_found(): TTLB_Api_Error {
		return new TTLB_Api_Error( 404, 'not_found', 'That conversation was not found.' );
	}

	/**
	 * 429 for too many visitor messages.
	 *
	 * @return TTLB_Api_Error
	 */
	public static function rate_limited(): TTLB_Api_Error {
		return new TTLB_Api_Error( 429, 'rate_limited', 'Too many messages in a short time. Please wait a minute and try again.', array( 'Retry-After' => '60' ) );
	}

	/**
	 * 503 when the chat is at capacity or a lock could not be taken.
	 *
	 * @return TTLB_Api_Error
	 */
	public static function chat_busy(): TTLB_Api_Error {
		return new TTLB_Api_Error( 503, 'chat_busy', 'Chat is busy right now. Please use the contact form and we will reply as soon as we can.' );
	}
}
