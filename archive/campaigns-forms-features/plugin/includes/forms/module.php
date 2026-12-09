<?php
/**
 * Forms module: tables, the public routes GET /forms/definition and POST /forms/submit, admin screens and WP-CLI.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

require_once TTLB_DIR . 'includes/forms/class-form-model.php';
require_once TTLB_DIR . 'includes/forms/class-form-mail.php';
require_once TTLB_DIR . 'includes/forms/class-forms.php';
require_once TTLB_DIR . 'includes/admin/forms-pages.php';

add_filter(
	'ttlb_schemas',
	static function ( array $schemas ): array {
		global $wpdb;
		$charset = $wpdb->get_charset_collate();

		$schemas['forms'] = 'CREATE TABLE ' . TTLB_Db::table( 'forms' ) . " (
  id char(36) NOT NULL,
  slug varchar(60) NOT NULL,
  title varchar(120) NOT NULL DEFAULT '',
  description text NOT NULL,
  submit_label varchar(40) NOT NULL DEFAULT 'Send',
  success_message varchar(300) NOT NULL DEFAULT '',
  redirect_url varchar(500) NULL,
  fields longtext NOT NULL,
  notify_owner tinyint(1) unsigned NOT NULL DEFAULT 1,
  auto_reply longtext NOT NULL,
  active tinyint(1) unsigned NOT NULL DEFAULT 0,
  created_at datetime(3) NOT NULL,
  updated_at datetime(3) NOT NULL,
  PRIMARY KEY  (id),
  UNIQUE KEY slug (slug),
  KEY updated_at (updated_at)
) {$charset};";

		$schemas['form_submissions'] = 'CREATE TABLE ' . TTLB_Db::table( 'form_submissions' ) . " (
  seq bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  id char(36) NOT NULL,
  form_id char(36) NOT NULL,
  at datetime(3) NOT NULL,
  answers longtext NOT NULL,
  email varchar(254) NOT NULL DEFAULT '',
  source text NULL,
  lead_id char(36) NULL,
  PRIMARY KEY  (seq),
  UNIQUE KEY id (id),
  KEY form_seq (form_id,seq)
) {$charset};";

		return $schemas;
	}
);

add_action(
	'ttlb_register_routes',
	static function (): void {
		TTLB_Router::add(
			'GET',
			'/forms/definition',
			array( 'TTLB_Forms_Routes', 'definition' ),
			array(
				'limiter' => 'reads',
				'auth'    => 'public',
			)
		);
		TTLB_Router::add(
			'POST',
			'/forms/submit',
			array( 'TTLB_Forms_Routes', 'submit' ),
			array(
				'limiter' => 'forms',
				'captcha' => true,
				'auth'    => 'public',
			)
		);
	}
);

TTLB_Admin_Forms::init();

if ( defined( 'WP_CLI' ) && WP_CLI ) {
	require_once TTLB_DIR . 'cli/crm.php';
}

/**
 * Public route handlers. Each returns a TTLB_Response (the router sends it and exits).
 */
final class TTLB_Forms_Routes {

	/**
	 * GET /forms/definition?slug=... (active forms only).
	 *
	 * @param TTLB_Request $request Request.
	 * @return TTLB_Response
	 */
	public static function definition( TTLB_Request $request ): TTLB_Response {
		return TTLB_Http::json( array( 'form' => TTLB_Forms::definition( $request->query_value( 'slug' ) ) ) );
	}

	/**
	 * POST /forms/submit.
	 *
	 * @param TTLB_Request $request Request (JSON body).
	 * @return TTLB_Response 201 with {ok, message, redirectUrl}.
	 */
	public static function submit( TTLB_Request $request ): TTLB_Response {
		return TTLB_Http::json( TTLB_Forms::submit( $request->json(), $request ), 201 );
	}
}
