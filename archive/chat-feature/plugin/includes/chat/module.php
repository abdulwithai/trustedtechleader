<?php
/**
 * Website chat module: loader. Loaded by ttl-booking.php for every includes/<module>/module.php file.
 *
 * Adds the tables (ttlb_schemas), the public routes (ttlb_register_routes), the maintenance cron jobs, the admin screens
 * (ttlb_admin_menu) and, under WP-CLI, the legacy importer. See docs/ttlb-chat.md.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/class-chat-model.php';
require_once __DIR__ . '/class-chat-rules.php';
require_once __DIR__ . '/class-chat-prompt.php';
require_once __DIR__ . '/class-chat-ai.php';
require_once __DIR__ . '/class-chat-ai-settings.php';
require_once __DIR__ . '/class-chat-store.php';
require_once __DIR__ . '/class-chat-notify.php';
require_once __DIR__ . '/class-chat-core.php';
require_once __DIR__ . '/class-chat-routes.php';
require_once __DIR__ . '/class-chat-cron.php';
if ( is_readable( __DIR__ . '/class-chat-import.php' ) ) {
	require_once __DIR__ . '/class-chat-import.php';
}

add_filter(
	'ttlb_schemas',
	static function ( $schemas ) {
		global $wpdb;
		$charset = $wpdb->get_charset_collate();
		if ( ! is_array( $schemas ) ) {
			$schemas = array();
		}
		$schemas['chat_conversations'] = 'CREATE TABLE ' . TTLB_Db::table( 'chat_conversations' ) . " (
  id char(36) NOT NULL,
  visitor_token_hash char(64) NOT NULL,
  name varchar(100) NOT NULL DEFAULT '',
  email varchar(254) NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'open',
  source longtext NULL,
  lead_id char(36) NULL,
  lead_started_at datetime(3) NULL,
  last_visitor_at datetime(3) NULL,
  last_owner_read_at datetime(3) NULL,
  last_owner_reply_at datetime(3) NULL,
  last_activity_at datetime(3) NOT NULL,
  last_notified_at datetime(3) NULL,
  offline_sent_at datetime(3) NULL,
  email_asked_at datetime(3) NULL,
  created_at datetime(3) NOT NULL,
  closed_at datetime(3) NULL,
  ai_state longtext NULL,
  summary_msg_id char(36) NULL,
  lead_pending tinyint(1) NOT NULL DEFAULT 0,
  updated_at datetime(3) NULL,
  PRIMARY KEY  (id),
  KEY status_activity (status, last_activity_at),
  KEY lead_pending (lead_pending)
) {$charset};";
		$schemas['chat_messages']      = 'CREATE TABLE ' . TTLB_Db::table( 'chat_messages' ) . " (
  seq bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  id char(36) NOT NULL,
  conversation_id char(36) NOT NULL,
  sender varchar(8) NOT NULL,
  text text NOT NULL,
  at datetime(3) NOT NULL,
  created_at datetime(3) NOT NULL,
  updated_at datetime(3) NULL,
  PRIMARY KEY  (seq),
  UNIQUE KEY message_id (id),
  KEY conversation_seq (conversation_id, seq)
) {$charset};";
		return $schemas;
	}
);

add_action( 'ttlb_register_routes', array( 'TTLB_Chat_Routes', 'register' ) );

TTLB_Chat_Cron::hook();
add_action(
	'plugins_loaded',
	static function (): void {
		TTLB_Chat_Cron::schedule();
	},
	10
);

$ttlb_chat_admin = TTLB_DIR . 'includes/admin/chat-admin.php';
if ( is_readable( $ttlb_chat_admin ) ) {
	require_once $ttlb_chat_admin;
}

if ( defined( 'WP_CLI' ) && WP_CLI && is_readable( TTLB_DIR . 'cli/chat.php' ) ) {
	require_once TTLB_DIR . 'cli/chat.php';
}
