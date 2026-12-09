<?php
/**
 * CRM module (leads): tables, event listeners, admin screens and WP-CLI importer.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

require_once TTLB_DIR . 'includes/crm/class-csv.php';
require_once TTLB_DIR . 'includes/crm/class-leads.php';
require_once TTLB_DIR . 'includes/crm/class-lead-events.php';
require_once TTLB_DIR . 'includes/crm/class-lead-import.php';
require_once TTLB_DIR . 'includes/admin/crm-pages.php';
require_once TTLB_DIR . 'includes/admin/crm-import-pages.php';

add_filter(
	'ttlb_schemas',
	static function ( array $schemas ): array {
		global $wpdb;
		$charset = $wpdb->get_charset_collate();

		$schemas['leads'] = 'CREATE TABLE ' . TTLB_Db::table( 'leads' ) . " (
  id char(36) NOT NULL,
  name varchar(200) NOT NULL DEFAULT '',
  email varchar(254) NOT NULL DEFAULT '',
  email_lower varchar(254) NOT NULL DEFAULT '',
  phone varchar(50) NOT NULL DEFAULT '',
  company varchar(200) NOT NULL DEFAULT '',
  website varchar(300) NOT NULL DEFAULT '',
  status varchar(12) NOT NULL DEFAULT 'new',
  tags text NOT NULL,
  value decimal(15,2) NULL,
  next_follow_up varchar(40) NULL,
  first_source text NULL,
  last_source text NULL,
  created_at datetime(3) NOT NULL,
  updated_at datetime(3) NOT NULL,
  PRIMARY KEY  (id),
  UNIQUE KEY email_lower (email_lower),
  KEY updated_at (updated_at),
  KEY status (status)
) {$charset};";

		$schemas['lead_events'] = 'CREATE TABLE ' . TTLB_Db::table( 'lead_events' ) . " (
  seq bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  id char(36) NOT NULL,
  lead_id char(36) NOT NULL,
  at datetime(3) NOT NULL,
  type varchar(40) NOT NULL,
  text text NOT NULL,
  data text NULL,
  PRIMARY KEY  (seq),
  UNIQUE KEY id (id),
  KEY lead_seq (lead_id,seq)
) {$charset};";

		return $schemas;
	}
);

TTLB_Lead_Events::init();
TTLB_Admin_Crm::init();
TTLB_Admin_Crm_Import::init();

if ( defined( 'WP_CLI' ) && WP_CLI ) {
	require_once TTLB_DIR . 'cli/crm.php';
	require_once TTLB_DIR . 'cli/leads.php';
}
