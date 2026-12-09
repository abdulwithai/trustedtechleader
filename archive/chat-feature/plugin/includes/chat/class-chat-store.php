<?php
/**
 * Database access for the website chat: conversations, messages, the bot settings option and the named locks that
 * serialise turns. Prepared statements only. Replaces chat.json in the Node service.
 *
 * Locking: a visitor turn runs inside a transaction with SELECT ... FOR UPDATE on the conversation row, and under a
 * named lock per conversation (GET_LOCK), so two turns of one chat never interleave. Starts share one lock so the
 * open-conversation cap holds.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Storage for conversations and messages. A conversation is an array with the Node field names (see the core doc).
 */
final class TTLB_Chat_Store {

	const SETTINGS_OPTION = 'ttlb_chat_settings';
	const START_LOCK      = 'ttlb_chat_start';

	/** Columns of the conversation table, in the order they are written. */
	const CONVERSATION_COLUMNS = array(
		'visitor_token_hash',
		'name',
		'email',
		'status',
		'source',
		'lead_id',
		'lead_started_at',
		'last_visitor_at',
		'last_owner_read_at',
		'last_owner_reply_at',
		'last_activity_at',
		'last_notified_at',
		'offline_sent_at',
		'email_asked_at',
		'created_at',
		'closed_at',
		'ai_state',
		'summary_msg_id',
		'lead_pending',
	);

	/**
	 * Bot settings, with defaults for missing keys.
	 *
	 * @return array<string,mixed>
	 */
	public static function settings(): array {
		$stored = get_option( self::settings_option(), array() );
		return array_merge( TTLB_Chat_Model::default_settings(), is_array( $stored ) ? $stored : array() );
	}

	/**
	 * Saves bot settings that have already been checked by TTLB_Chat_Model::normalize_settings().
	 *
	 * @param array<string,mixed> $settings Settings.
	 * @return void
	 */
	public static function save_settings( array $settings ): void {
		update_option( self::settings_option(), $settings, false );
	}

	/**
	 * Option that holds the bot settings. The filter ttlb_chat_settings_option_name lets the import test write to a
	 * throwaway option instead of the live one (the same seam as TTLB_Settings::option_name()).
	 *
	 * @return string
	 */
	public static function settings_option(): string {
		$name = apply_filters( 'ttlb_chat_settings_option_name', self::SETTINGS_OPTION );
		return is_string( $name ) && '' !== $name ? $name : self::SETTINGS_OPTION;
	}

	/**
	 * Atomically claims the right to fire chat.started for a conversation: one conditional UPDATE sets lead_started_at only
	 * while it is NULL. Of several concurrent callers exactly one changes the row and gets true. Read-only callers never
	 * fire. The claim is taken before the CRM call and released by release_lead_start() when the save fails.
	 *
	 * @param string $conversation_id Conversation id.
	 * @return bool True when this call made the claim.
	 */
	public static function claim_lead_start( string $conversation_id ): bool {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_conversations' );
		$wpdb->query( $wpdb->prepare( "UPDATE {$table} SET lead_started_at = UTC_TIMESTAMP(3) WHERE id = %s AND lead_started_at IS NULL", $conversation_id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		return 1 === (int) $wpdb->rows_affected;
	}

	/**
	 * Releases a claim after a failed chat.started save, so a later reply or identify may try again. A claim whose lead id was
	 * already saved is never released.
	 *
	 * @param string $conversation_id Conversation id.
	 * @return void
	 */
	public static function release_lead_start( string $conversation_id ): void {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_conversations' );
		$wpdb->query( $wpdb->prepare( "UPDATE {$table} SET lead_started_at = NULL WHERE id = %s AND lead_id IS NULL", $conversation_id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
	}

	/**
	 * Opens a transaction.
	 *
	 * @return void
	 */
	public static function begin(): void {
		self::db()->query( 'START TRANSACTION' );
	}

	/**
	 * Commits the transaction.
	 *
	 * @return void
	 */
	public static function commit(): void {
		self::db()->query( 'COMMIT' );
	}

	/**
	 * Rolls back the transaction.
	 *
	 * @return void
	 */
	public static function rollback(): void {
		self::db()->query( 'ROLLBACK' );
	}

	/**
	 * Takes the named lock for one conversation's turn (waits up to 10 seconds).
	 *
	 * @param string $conversation_id Conversation id.
	 * @return bool
	 */
	public static function lock_turn( string $conversation_id ): bool {
		return self::get_lock( 'ttlb_chat_turn_' . substr( sha1( $conversation_id ), 0, 40 ) );
	}

	/**
	 * Releases the turn lock.
	 *
	 * @param string $conversation_id Conversation id.
	 * @return void
	 */
	public static function unlock_turn( string $conversation_id ): void {
		self::release_lock( 'ttlb_chat_turn_' . substr( sha1( $conversation_id ), 0, 40 ) );
	}

	/**
	 * Takes the lock that guards the open-conversation cap. Waits up to 10 seconds.
	 *
	 * @return bool
	 */
	public static function lock_start(): bool {
		return self::get_lock( self::START_LOCK );
	}

	/**
	 * Releases the start lock.
	 *
	 * @return void
	 */
	public static function unlock_start(): void {
		self::release_lock( self::START_LOCK );
	}

	/**
	 * One conversation with its messages, locked for update. Call inside a transaction. Null when it does not exist.
	 *
	 * @param string $id Conversation id.
	 * @return array<string,mixed>|null
	 */
	public static function find_for_update( string $id ): ?array {
		return self::find( $id, true );
	}

	/**
	 * One conversation with its messages. Null when it does not exist.
	 *
	 * @param string $id Conversation id.
	 * @return array<string,mixed>|null
	 */
	public static function find( string $id, bool $lock = false ): ?array {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_conversations' );
		$sql   = "SELECT * FROM {$table} WHERE id = %s" . ( $lock ? ' FOR UPDATE' : '' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$row   = $wpdb->get_row( $wpdb->prepare( $sql, $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
		if ( ! is_array( $row ) ) {
			return null;
		}
		return self::hydrate( $row, self::load_messages( $id ) );
	}

	/**
	 * Number of open conversations (the cap is checked against this).
	 *
	 * @return int
	 */
	public static function count_open(): int {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_conversations' );
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE status = %s", 'open' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}

	/**
	 * Visitor messages in one conversation at or after a time. Used for the per-conversation send limit.
	 *
	 * @param string $conversation_id Conversation id.
	 * @param string $since           Stored UTC time.
	 * @return int
	 */
	public static function visitor_messages_since( string $conversation_id, string $since ): int {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_messages' );
		return (int) $wpdb->get_var( // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			// The opening message (the first visitor message, written by start()) is not a send and does not count.
			$wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE conversation_id = %s AND sender = %s AND at >= %s AND seq > (SELECT MIN(f.seq) FROM {$table} f WHERE f.conversation_id = %s AND f.sender = %s)", $conversation_id, 'visitor', $since, $conversation_id, 'visitor' ) // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		);
	}

	/**
	 * Inserts a new conversation with its messages.
	 *
	 * @param array<string,mixed> $conv Conversation.
	 * @return void
	 */
	public static function insert( array &$conv ): void {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_conversations' );
		$now   = TTLB_Chat_Model::iso( TTLB_Chat_Model::now_ms() );
		$data  = self::row_for( $conv );
		$data['id']         = (string) $conv['id'];
		$data['updated_at'] = $now;
		$wpdb->insert( $table, $data ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		self::write_messages( $conv );
	}

	/**
	 * Saves a conversation: updates its row and appends the messages that are new (no seq yet). Keeps the newest 200.
	 *
	 * @param array<string,mixed> $conv Conversation (from find or insert).
	 * @return void
	 */
	public static function save( array &$conv ): void {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_conversations' );
		$data  = self::row_for( $conv );
		$data['updated_at'] = TTLB_Chat_Model::iso( TTLB_Chat_Model::now_ms() );
		$wpdb->update( $table, $data, array( 'id' => (string) $conv['id'] ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		self::write_messages( $conv );
	}

	/**
	 * Closes open conversations idle since $idle_before, and deletes closed ones last active before $expire_before.
	 *
	 * @param string $now           Stored UTC time used as closed_at.
	 * @param string $idle_before   Stored UTC cutoff for closing.
	 * @param string $expire_before Stored UTC cutoff for deleting.
	 * @return int Conversations deleted.
	 */
	public static function prune( string $now, string $idle_before, string $expire_before ): int {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_conversations' );
		$wpdb->query( // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			$wpdb->prepare( "UPDATE {$table} SET status = %s, closed_at = %s, updated_at = %s WHERE status = %s AND last_activity_at < %s", 'closed', $now, $now, 'open', $idle_before ) // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		);
		$ids = $wpdb->get_col( // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			$wpdb->prepare( "SELECT id FROM {$table} WHERE status = %s AND last_activity_at < %s", 'closed', $expire_before ) // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		);
		if ( ! is_array( $ids ) || array() === $ids ) {
			return 0;
		}
		self::delete_ids( (array) $ids );
		return count( $ids );
	}

	/**
	 * Ids of confirmed conversations whose lead has not been saved yet.
	 *
	 * @return string[]
	 */
	public static function pending_lead_ids(): array {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_conversations' );
		$ids   = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM {$table} WHERE lead_pending = %d ORDER BY last_activity_at", 1 ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared,WordPress.DB.PreparedSQL.NotPrepared
		return is_array( $ids ) ? array_map( 'strval', $ids ) : array();
	}

	/**
	 * Inbox rows, newest activity first, at most 200. Optional status (open, closed, all) and a search on name or email.
	 *
	 * @param string $status open, closed or all.
	 * @param string $q      Search text (at most 100 characters).
	 * @return array<int,array<string,mixed>>
	 */
	public static function inbox( string $status, string $q ): array {
		global $wpdb;
		$table  = TTLB_Db::table( 'chat_conversations' );
		$msgs   = TTLB_Db::table( 'chat_messages' );
		$where  = array( '1=1' );
		$args   = array();
		if ( 'all' !== $status ) {
			$where[] = 'c.status = %s';
			$args[]  = $status;
		}
		$needle = mb_substr( strtolower( trim( $q ) ), 0, 100, 'UTF-8' );
		if ( '' !== $needle ) {
			$like    = '%' . $wpdb->esc_like( $needle ) . '%';
			$where[] = '(LOWER(c.name) LIKE %s OR LOWER(c.email) LIKE %s)';
			$args[]  = $like;
			$args[]  = $like;
		}
		$sql = "SELECT c.id, c.name, c.email, c.status, c.lead_id, c.created_at, c.last_activity_at,
			(SELECT COUNT(*) FROM {$msgs} m WHERE m.conversation_id = c.id) AS message_count,
			(SELECT COUNT(*) FROM {$msgs} m WHERE m.conversation_id = c.id AND m.sender = 'visitor' AND (c.last_owner_read_at IS NULL OR m.at > c.last_owner_read_at)) AS unread,
			(SELECT m.sender FROM {$msgs} m WHERE m.conversation_id = c.id ORDER BY m.seq DESC LIMIT 1) AS last_from,
			(SELECT m.text FROM {$msgs} m WHERE m.conversation_id = c.id ORDER BY m.seq DESC LIMIT 1) AS last_text
			FROM {$table} c WHERE " . implode( ' AND ', $where ) . ' ORDER BY c.last_activity_at DESC LIMIT 200'; // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$rows = array() === $args ? $wpdb->get_results( $sql, ARRAY_A ) : $wpdb->get_results( $wpdb->prepare( $sql, $args ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * Messages of one conversation, oldest first (at most 200).
	 *
	 * @param string $conversation_id Conversation id.
	 * @return array<int,array<string,mixed>>
	 */
	public static function load_messages( string $conversation_id ): array {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_messages' );
		$rows  = $wpdb->get_results( // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			$wpdb->prepare( "SELECT seq, id, sender, text, at FROM {$table} WHERE conversation_id = %s ORDER BY seq ASC LIMIT 200", $conversation_id ), // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			ARRAY_A
		);
		$out = array();
		if ( is_array( $rows ) ) {
			foreach ( $rows as $row ) {
				$out[] = array(
					'seq'  => (int) $row['seq'],
					'id'   => (string) $row['id'],
					'from' => (string) $row['sender'],
					'text' => (string) $row['text'],
					'at'   => (string) $row['at'],
				);
			}
		}
		return $out;
	}

	/**
	 * Converts a row and its messages into the conversation array the core works with.
	 *
	 * @param array<string,mixed>                $row      Row from the conversation table.
	 * @param array<int,array<string,mixed>>     $messages Messages, oldest first.
	 * @return array<string,mixed>
	 */
	private static function hydrate( array $row, array $messages ): array {
		$ai = null;
		if ( isset( $row['ai_state'] ) && is_string( $row['ai_state'] ) && '' !== $row['ai_state'] ) {
			$decoded = json_decode( $row['ai_state'], true );
			$ai      = is_array( $decoded ) ? $decoded : null;
		}
		if ( null !== $ai ) {
			$ai['summaryMsgId'] = isset( $row['summary_msg_id'] ) && '' !== (string) $row['summary_msg_id'] ? (string) $row['summary_msg_id'] : null;
		}
		$source = null;
		if ( isset( $row['source'] ) && is_string( $row['source'] ) && '' !== $row['source'] ) {
			$decoded = json_decode( $row['source'], true );
			$source  = is_array( $decoded ) ? $decoded : null;
		}
		$opt = static function ( string $key ) use ( $row ): ?string {
			return isset( $row[ $key ] ) && '' !== (string) $row[ $key ] ? (string) $row[ $key ] : null;
		};
		return array(
			'id'                => (string) $row['id'],
			'visitorTokenHash'  => (string) $row['visitor_token_hash'],
			'name'              => (string) $row['name'],
			'email'             => (string) $row['email'],
			'status'            => (string) $row['status'],
			'messages'          => $messages,
			'leadId'            => $opt( 'lead_id' ),
			'leadStartedAt'     => $opt( 'lead_started_at' ),
			'source'            => $source,
			'lastVisitorAt'     => $opt( 'last_visitor_at' ),
			'lastOwnerReadAt'   => $opt( 'last_owner_read_at' ),
			'lastOwnerReplyAt'  => $opt( 'last_owner_reply_at' ),
			'lastActivityAt'    => (string) $row['last_activity_at'],
			'lastNotifiedAt'    => $opt( 'last_notified_at' ),
			'offlineSentAt'     => $opt( 'offline_sent_at' ),
			'emailAskedAt'      => $opt( 'email_asked_at' ),
			'createdAt'         => (string) $row['created_at'],
			'closedAt'          => $opt( 'closed_at' ),
			'ai'                => $ai,
		);
	}

	/**
	 * Column values for a conversation row.
	 *
	 * @param array<string,mixed> $conv Conversation.
	 * @return array<string,mixed>
	 */
	private static function row_for( array $conv ): array {
		$ai = is_array( $conv['ai'] ?? null ) ? $conv['ai'] : null;
		$summary_id = null !== $ai && isset( $ai['summaryMsgId'] ) && is_string( $ai['summaryMsgId'] ) ? $ai['summaryMsgId'] : null;
		$pending    = null !== $ai && 'confirmed' === ( $ai['stage'] ?? '' ) && empty( $ai['confirmedAt'] ) && is_array( $ai['summary'] ?? null );
		$ai_json    = null;
		if ( null !== $ai ) {
			unset( $ai['summaryMsgId'] );
			$ai_json = wp_json_encode( $ai, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
		}
		return array(
			'visitor_token_hash'  => (string) $conv['visitorTokenHash'],
			'name'                => (string) $conv['name'],
			'email'               => (string) $conv['email'],
			'status'              => (string) $conv['status'],
			'source'              => null === ( $conv['source'] ?? null ) ? null : wp_json_encode( $conv['source'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ),
			'lead_id'             => $conv['leadId'] ?? null,
			'lead_started_at'     => $conv['leadStartedAt'] ?? null,
			'last_visitor_at'     => $conv['lastVisitorAt'] ?? null,
			'last_owner_read_at'  => $conv['lastOwnerReadAt'] ?? null,
			'last_owner_reply_at' => $conv['lastOwnerReplyAt'] ?? null,
			'last_activity_at'    => (string) $conv['lastActivityAt'],
			'last_notified_at'    => $conv['lastNotifiedAt'] ?? null,
			'offline_sent_at'     => $conv['offlineSentAt'] ?? null,
			'email_asked_at'      => $conv['emailAskedAt'] ?? null,
			'created_at'          => (string) $conv['createdAt'],
			'closed_at'           => $conv['closedAt'] ?? null,
			'ai_state'            => $ai_json,
			'summary_msg_id'      => $summary_id,
			'lead_pending'        => $pending ? 1 : 0,
		);
	}

	/**
	 * Inserts the messages that have no seq yet, then keeps only the newest 200 of the conversation.
	 *
	 * @param array<string,mixed> $conv Conversation. New messages get their seq written back.
	 * @return void
	 */
	private static function write_messages( array &$conv ): void {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_messages' );
		$now   = TTLB_Chat_Model::iso( TTLB_Chat_Model::now_ms() );
		foreach ( $conv['messages'] as $index => $message ) {
			if ( isset( $message['seq'] ) ) {
				continue;
			}
			$wpdb->insert( // phpcs:ignore WordPress.DB.DirectDatabaseQuery
				$table,
				array(
					'id'              => (string) $message['id'],
					'conversation_id' => (string) $conv['id'],
					'sender'          => (string) $message['from'],
					'text'            => (string) $message['text'],
					'at'              => (string) $message['at'],
					'created_at'      => $now,
					'updated_at'      => $now,
				)
			);
			$conv['messages'][ $index ]['seq'] = (int) $wpdb->insert_id;
		}
		$cutoff = $wpdb->get_var( // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			$wpdb->prepare( "SELECT seq FROM {$table} WHERE conversation_id = %s ORDER BY seq DESC LIMIT 1 OFFSET %d", (string) $conv['id'], TTLB_Chat_Model::LIMITS['messages'] ) // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		);
		if ( null !== $cutoff ) {
			$wpdb->query( // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
				$wpdb->prepare( "DELETE FROM {$table} WHERE conversation_id = %s AND seq <= %d", (string) $conv['id'], (int) $cutoff ) // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			);
		}
	}

	/**
	 * Deletes conversations and their messages. Ids are passed as placeholders.
	 *
	 * @param string[] $ids Conversation ids.
	 * @return void
	 */
	private static function delete_ids( array $ids ): void {
		global $wpdb;
		$conv = TTLB_Db::table( 'chat_conversations' );
		$msgs = TTLB_Db::table( 'chat_messages' );
		foreach ( array_chunk( $ids, 200 ) as $chunk ) {
			$placeholders = implode( ',', array_fill( 0, count( $chunk ), '%s' ) );
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$msgs} WHERE conversation_id IN ({$placeholders})", $chunk ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared,WordPress.DB.PreparedSQL.NotPrepared
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$conv} WHERE id IN ({$placeholders})", $chunk ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared,WordPress.DB.PreparedSQL.NotPrepared
		}
	}

	/**
	 * GET_LOCK with a 10 second wait.
	 *
	 * @param string $name Lock name (at most 64 characters).
	 * @return bool
	 */
	private static function get_lock( string $name ): bool {
		global $wpdb;
		return '1' === (string) $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, %d)', $name, 10 ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	}

	/**
	 * RELEASE_LOCK.
	 *
	 * @param string $name Lock name.
	 * @return void
	 */
	private static function release_lock( string $name ): void {
		global $wpdb;
		$wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', $name ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	}

	/**
	 * The database handle.
	 *
	 * @return wpdb
	 */
	private static function db(): wpdb {
		global $wpdb;
		return $wpdb;
	}
}
