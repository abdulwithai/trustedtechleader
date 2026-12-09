<?php
/**
 * Forms: storage (ttlb_forms, ttlb_form_submissions) and the public flows, as booking-server/src/features/forms/index.mjs.
 * Every statement is prepared. Errors are TTLB_Api_Error with the Node codes.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Form records, submissions, the public definition and submit, and the admin operations.
 */
final class TTLB_Forms {

	/**
	 * Opens a transaction. A START the server refuses is a failure: it throws before any write, so no statement can run
	 * outside a transaction that is later rolled back (MySQL would otherwise autocommit).
	 *
	 * @return void
	 * @throws TTLB_Api_Error 500 internal_error when the server refuses the START.
	 */
	private static function start_transaction(): void {
		global $wpdb;
		if ( false === $wpdb->query( 'START TRANSACTION' ) ) {
			throw TTLB_Leads::write_failed();
		}
	}

	/** Submissions per page when the caller gives no limit. */
	const SUBMISSIONS_DEFAULT_LIMIT = 50;

	/** Largest page of submissions. */
	const SUBMISSIONS_MAX_LIMIT = 200;

	/**
	 * Public definition for a slug (active forms only). Anything else is 404 not_found.
	 *
	 * @param mixed $slug Slug from the query string.
	 * @return array<string,mixed> Public form (see TTLB_Form_Model::public_form).
	 * @throws TTLB_Api_Error 404.
	 */
	public static function definition( $slug ): array {
		$form = self::find_active( self::parse_slug( $slug ) );
		return TTLB_Form_Model::public_form( $form );
	}

	/**
	 * POST /forms/submit. Honeypot first (fake success, nothing stored). Then the form is found and the values are
	 * checked, the CAPTCHA is checked when on, the submission is stored and recorded as a lead (form.submitted), and the
	 * owner and auto-reply emails are sent. Email and lead failures are logged by class and never fail the submission.
	 *
	 * @param array<string,mixed> $body    Request body.
	 * @param TTLB_Request        $request Request (for the CAPTCHA check).
	 * @return array<string,mixed> Response body (201).
	 * @throws TTLB_Api_Error 400, 404, 503.
	 */
	public static function submit( array $body, TTLB_Request $request ): array {
		if ( self::honeypot_tripped( $body ) ) {
			return array( 'ok' => true, 'message' => TTLB_Form_Model::DEFAULT_SUCCESS, 'redirectUrl' => null );
		}
		$form    = self::find_active( self::parse_slug( $body['slug'] ?? null ) );
		$values  = TTLB_Form_Model::normalize_values( $form, $body['values'] ?? null );
		$details = TTLB_Form_Model::lead_fields( $form, $values );
		$source  = TTLB_Form_Model::fit_source( TTLB_Leads::normalize_source( $body['source'] ?? null ) );
		$request->require_captcha();

		$id = TTLB_Leads::new_id();
		$at = TTLB_Leads::now_ms();
		global $wpdb;
		$subs = TTLB_Db::table( 'form_submissions' );
		self::start_transaction();
		try {
			$locked = $wpdb->get_var( $wpdb->prepare( 'SELECT active FROM ' . TTLB_Db::table( 'forms' ) . ' WHERE id = %s FOR UPDATE', $form['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
			if ( '1' !== (string) $locked ) {
				throw self::not_found();
			}
			if ( false === $wpdb->insert(
				$subs,
				array(
					'id'       => $id,
					'form_id'  => $form['id'],
					'at'       => TTLB_Leads::db_time( $at ),
					'answers'  => self::json( $values ),
					'email'    => $details['email'],
					'source'   => null === $source ? null : self::json( $source ),
					'lead_id'  => null,
				)
			) ) {
				throw TTLB_Leads::write_failed();
			}
			self::prune_submissions( $form['id'] );
			if ( false === $wpdb->query( 'COMMIT' ) ) {
				throw TTLB_Leads::write_failed();
			}
		} catch ( Throwable $e ) {
			$wpdb->query( 'ROLLBACK' );
			throw $e;
		}

		$lead_id = null;
		try {
			$lead = TTLB_Leads::record_event(
				array(
					'email'   => $details['email'],
					'name'    => '' !== $details['name'] ? $details['name'] : null,
					'company' => '' !== $details['company'] ? $details['company'] : null,
					'phone'   => '' !== $details['phone'] ? $details['phone'] : null,
					'source'  => $source,
					'type'    => 'form.submitted',
					'text'    => TTLB_Form_Model::lead_text( $form, $values ),
					'data'    => array( 'formId' => $form['id'], 'formTitle' => $form['title'], 'submissionId' => $id ),
				)
			);
			$lead_id = null === $lead ? null : $lead['id'];
		} catch ( Throwable $e ) {
			self::log( 'Form lead not recorded', $e );
		}
		if ( null !== $lead_id ) {
			if ( false === $wpdb->update( $subs, array( 'lead_id' => $lead_id ), array( 'id' => $id ) ) ) {
				// The submission is already stored and the lead recorded; only the link failed. Logged, not fatal.
				self::log( 'Form submission lead link not saved', new RuntimeException( 'lead link update failed' ) );
			}
		}

		self::send_emails( $form, $values, $details['email'], TTLB_Leads::iso( $at ) );

		return array(
			'ok'          => true,
			'message'     => $form['successMessage'],
			'redirectUrl' => $form['redirectUrl'],
		);
	}

	/**
	 * Owner notification and auto-reply. Each send is independent and never fails the submission.
	 *
	 * @param array<string,mixed> $form    Stored form.
	 * @param array<string,mixed> $values  Normalized values.
	 * @param string              $email   Visitor email ('' when none).
	 * @param string              $at      ISO time of the submission.
	 * @return void
	 */
	private static function send_emails( array $form, array $values, string $email, string $at ): void {
		if ( ! TTLB_Mail::configured() ) {
			return;
		}
		$recipients = TTLB_Form_Mail::owner_recipients();
		if ( $form['notifyOwner'] && array() !== $recipients ) {
			try {
				$msg = TTLB_Form_Mail::owner_email( $form, $values, $email, $at );
				TTLB_Mail::send( $recipients, $msg['subject'], $msg['html'], $msg['text'] );
			} catch ( Throwable $e ) {
				self::log( 'Form owner email failed', $e );
			}
		}
		if ( $form['autoReply']['enabled'] && '' !== $email ) {
			try {
				$msg = TTLB_Form_Mail::auto_reply( $form );
				TTLB_Mail::send( $email, $msg['subject'], $msg['html'], $msg['text'] );
			} catch ( Throwable $e ) {
				self::log( 'Form auto-reply failed', $e );
			}
		}
	}

	/* ------------------------------------------------------------------ admin operations */

	/**
	 * Every form with its submission count and last submission time, newest update first.
	 *
	 * @return array<int,array<string,mixed>>
	 */
	public static function list(): array {
		global $wpdb;
		$forms = TTLB_Db::table( 'forms' );
		$subs  = TTLB_Db::table( 'form_submissions' );
		$rows  = $wpdb->get_results( "SELECT f.*, (SELECT COUNT(*) FROM {$subs} s WHERE s.form_id = f.id) AS sub_count, (SELECT s.at FROM {$subs} s WHERE s.form_id = f.id ORDER BY s.seq DESC LIMIT 1) AS last_at FROM {$forms} f ORDER BY f.updated_at DESC", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table names from TTLB_Db::table().
		return array_map( array( __CLASS__, 'with_stats' ), is_array( $rows ) ? $rows : array() );
	}

	/**
	 * One form by id, with stats.
	 *
	 * @param string $id Form id.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 404.
	 */
	public static function get( string $id ): array {
		global $wpdb;
		$forms = TTLB_Db::table( 'forms' );
		$subs  = TTLB_Db::table( 'form_submissions' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT f.*, (SELECT COUNT(*) FROM {$subs} s WHERE s.form_id = f.id) AS sub_count, (SELECT s.at FROM {$subs} s WHERE s.form_id = f.id ORDER BY s.seq DESC LIMIT 1) AS last_at FROM {$forms} f WHERE f.id = %s", $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table names from TTLB_Db::table().
		if ( ! is_array( $row ) ) {
			throw self::not_found();
		}
		return self::with_stats( $row );
	}

	/**
	 * Creates a form. The slug is fixed from now on.
	 *
	 * @param array<string,mixed> $input Slug and definition fields.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400, 409.
	 */
	public static function create( array $input ): array {
		$slug       = TTLB_Form_Model::normalize_slug( $input['slug'] ?? null );
		$definition = TTLB_Form_Model::normalize_form( $input, array( __CLASS__, 'random_hex' ) );
		global $wpdb;
		$table = TTLB_Db::table( 'forms' );
		self::start_transaction();
		try {
			self::assert_capacity();
			if ( self::slug_taken( $slug ) ) {
				throw self::slug_taken_error();
			}
			$id  = TTLB_Leads::new_id();
			$now = TTLB_Leads::db_time( TTLB_Leads::now_ms() );
			if ( false === $wpdb->insert( $table, self::row_from_definition( $id, $slug, $definition, $now, $now ) ) ) {
				throw TTLB_Leads::write_failed();
			}
			if ( false === $wpdb->query( 'COMMIT' ) ) {
				throw TTLB_Leads::write_failed();
			}
		} catch ( Throwable $e ) {
			$wpdb->query( 'ROLLBACK' );
			throw $e;
		}
		return self::get( $id );
	}

	/**
	 * Replaces a form's definition. The slug cannot change.
	 *
	 * @param string              $id    Form id.
	 * @param array<string,mixed> $input Definition (a slug is accepted only when it is the same).
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400, 404.
	 */
	public static function update( string $id, array $input ): array {
		$existing = self::get( $id );
		if ( isset( $input['slug'] ) && TTLB_Form_Model::normalize_slug( $input['slug'] ) !== $existing['slug'] ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The link name (slug) cannot change after a form is created, because embeds use it. Duplicate the form to make a new one.' );
		}
		$definition = TTLB_Form_Model::normalize_form( $input, array( __CLASS__, 'random_hex' ) );
		global $wpdb;
		if ( false === $wpdb->update(
			TTLB_Db::table( 'forms' ),
			self::definition_columns( $definition, TTLB_Leads::db_time( TTLB_Leads::now_ms() ) ),
			array( 'id' => $id )
		) ) {
			throw TTLB_Leads::write_failed();
		}
		return self::get( $id );
	}

	/**
	 * Deletes a form and its submissions. The leads stay.
	 *
	 * @param string $id Form id.
	 * @return void
	 * @throws TTLB_Api_Error 404.
	 */
	public static function delete( string $id ): void {
		global $wpdb;
		self::get( $id );
		self::start_transaction();
		try {
			if ( false === $wpdb->delete( TTLB_Db::table( 'form_submissions' ), array( 'form_id' => $id ) ) || false === $wpdb->delete( TTLB_Db::table( 'forms' ), array( 'id' => $id ) ) ) {
				throw TTLB_Leads::write_failed();
			}
			if ( false === $wpdb->query( 'COMMIT' ) ) {
				throw TTLB_Leads::write_failed();
			}
		} catch ( Throwable $e ) {
			$wpdb->query( 'ROLLBACK' );
			throw $e;
		}
	}

	/**
	 * Inactive copy with a new id and slug ("<slug>-copy", then "-copy-2", ...). Submissions are not copied.
	 *
	 * @param string $id Source form id.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400, 404.
	 */
	public static function duplicate( string $id ): array {
		global $wpdb;
		$table = TTLB_Db::table( 'forms' );
		self::start_transaction();
		try {
			self::assert_capacity();
			$source = self::get( $id );
			$base   = rtrim( substr( $source['slug'], 0, TTLB_Form_Model::SLUG_MAX ), '-' );
			$slug   = self::copy_slug( $base, 1 );
			for ( $n = 2; self::slug_taken( $slug ); ++$n ) {
				if ( $n > 100 ) {
					throw new TTLB_Api_Error( 400, 'invalid_input', 'Could not find a free link name for the copy' );
				}
				$slug = self::copy_slug( $base, $n );
			}
			$copy_id = TTLB_Leads::new_id();
			$now     = TTLB_Leads::db_time( TTLB_Leads::now_ms() );
			$copy    = $source;
			unset( $copy['id'], $copy['createdAt'], $copy['updatedAt'], $copy['submissionCount'], $copy['lastSubmissionAt'] );
			$copy['title']  = mb_substr( $source['title'] . ' (copy)', 0, 120, 'UTF-8' );
			$copy['active'] = false;
			if ( false === $wpdb->insert( $table, self::row_from_definition( $copy_id, $slug, $copy, $now, $now ) ) ) {
				throw TTLB_Leads::write_failed();
			}
			if ( false === $wpdb->query( 'COMMIT' ) ) {
				throw TTLB_Leads::write_failed();
			}
		} catch ( Throwable $e ) {
			$wpdb->query( 'ROLLBACK' );
			throw $e;
		}
		return self::get( $copy_id );
	}

	/**
	 * Submissions of a form, newest first, paged.
	 *
	 * @param string $id     Form id.
	 * @param int    $offset Rows to skip.
	 * @param int    $limit  Rows to return (1 to 200).
	 * @return array{form:array<string,mixed>,total:int,offset:int,limit:int,submissions:array<int,array<string,mixed>>}
	 * @throws TTLB_Api_Error 404.
	 */
	public static function submissions( string $id, int $offset, int $limit ): array {
		global $wpdb;
		$form  = self::get( $id );
		$table = TTLB_Db::table( 'form_submissions' );
		$total = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE form_id = %s", $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, at, answers, email, source, lead_id FROM {$table} WHERE form_id = %s ORDER BY seq DESC LIMIT %d OFFSET %d", $id, $limit, $offset ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		$out   = array();
		foreach ( is_array( $rows ) ? $rows : array() as $row ) {
			$out[] = self::submission_view( $row );
		}
		return array(
			'form'        => array(
				'id'     => $form['id'],
				'title'  => $form['title'],
				'slug'   => $form['slug'],
				'fields' => $form['fields'],
			),
			'total'       => $total,
			'offset'      => $offset,
			'limit'       => $limit,
			'submissions' => $out,
		);
	}

	/**
	 * CSV of every submission of a form, in arrival order (oldest first). Formula-safe, CRLF.
	 *
	 * @param string $id Form id.
	 * @return array{filename:string,csv:string}
	 * @throws TTLB_Api_Error 404.
	 */
	public static function submissions_csv( string $id ): array {
		global $wpdb;
		$form  = self::get( $id );
		$table = TTLB_Db::table( 'form_submissions' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, at, answers, email, source, lead_id FROM {$table} WHERE form_id = %s ORDER BY seq ASC", $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		$header = array_merge( array( 'Submitted at' ), array_map( static fn( $f ) => $f['label'], $form['fields'] ), array( 'Lead ID', 'Landing page' ) );
		$data   = array();
		foreach ( is_array( $rows ) ? $rows : array() as $row ) {
			$view   = self::submission_view( $row );
			$cells  = array( $view['at'] );
			foreach ( $form['fields'] as $field ) {
				$cells[] = TTLB_Form_Model::display_value( $field, $view['values'][ $field['id'] ] ?? null );
			}
			$cells[] = $view['leadId'] ?? '';
			$cells[] = $view['source']['landing'] ?? '';
			$data[]  = $cells;
		}
		return array(
			'filename' => $form['slug'] . '-submissions-' . gmdate( 'Y-m-d' ) . '.csv',
			'csv'      => TTLB_Csv::document( $header, $data, true ),
		);
	}

	/**
	 * Random bytes as hex (field ids).
	 *
	 * @param int $bytes Byte count.
	 * @return string
	 */
	public static function random_hex( int $bytes ): string {
		return bin2hex( random_bytes( $bytes ) );
	}

	/* ------------------------------------------------------------------ helpers */

	/**
	 * Form row with the stats fields, in the Node shape.
	 *
	 * @param array<string,mixed> $row Raw row with sub_count and last_at.
	 * @return array<string,mixed>
	 */
	private static function with_stats( array $row ): array {
		$form = self::form_from_row( $row );
		return $form + array(
			'submissionCount'   => (int) ( $row['sub_count'] ?? 0 ),
			'lastSubmissionAt'  => isset( $row['last_at'] ) && null !== $row['last_at'] ? TTLB_Leads::from_db( (string) $row['last_at'] ) : null,
		);
	}

	/**
	 * Form record from a raw row (no stats).
	 *
	 * @param array<string,mixed> $row Raw row.
	 * @return array<string,mixed>
	 */
	public static function form_from_row( array $row ): array {
		$auto = json_decode( (string) $row['auto_reply'], true );
		$auto = is_array( $auto ) ? $auto : array();
		$list = json_decode( (string) $row['fields'], true );
		return array(
			'id'             => (string) $row['id'],
			'slug'           => (string) $row['slug'],
			'title'          => (string) $row['title'],
			'description'    => (string) $row['description'],
			'submitLabel'    => (string) $row['submit_label'],
			'successMessage' => (string) $row['success_message'],
			'redirectUrl'    => null === $row['redirect_url'] ? null : (string) $row['redirect_url'],
			'fields'         => is_array( $list ) ? array_values( $list ) : array(),
			'notifyOwner'    => (int) $row['notify_owner'] === 1,
			'autoReply'      => array(
				'enabled' => ( $auto['enabled'] ?? false ) === true,
				'subject' => (string) ( $auto['subject'] ?? '' ),
				'body'    => (string) ( $auto['body'] ?? '' ),
			),
			'active'         => (int) $row['active'] === 1,
			'createdAt'      => TTLB_Leads::from_db( (string) $row['created_at'] ),
			'updatedAt'      => TTLB_Leads::from_db( (string) $row['updated_at'] ),
		);
	}

	/**
	 * Submission row to the API shape (values decoded).
	 *
	 * @param array<string,mixed> $row Raw row.
	 * @return array<string,mixed>
	 */
	private static function submission_view( array $row ): array {
		$values = json_decode( (string) $row['answers'], true );
		$source = null === $row['source'] || '' === $row['source'] ? null : json_decode( (string) $row['source'], true );
		return array(
			'id'     => (string) $row['id'],
			'at'     => TTLB_Leads::from_db( (string) $row['at'] ),
			'values' => is_array( $values ) ? $values : array(),
			'email'  => (string) $row['email'],
			'leadId' => null === $row['lead_id'] ? null : (string) $row['lead_id'],
			'source' => is_array( $source ) ? $source : null,
		);
	}

	/**
	 * Column values for a stored definition.
	 *
	 * @param array<string,mixed> $definition Normalized definition.
	 * @param string              $now        DATETIME(3) text.
	 * @return array<string,mixed>
	 */
	private static function definition_columns( array $definition, string $now ): array {
		return array(
			'title'           => $definition['title'],
			'description'     => $definition['description'],
			'submit_label'    => $definition['submitLabel'],
			'success_message' => $definition['successMessage'],
			'redirect_url'    => $definition['redirectUrl'],
			'fields'          => self::json( $definition['fields'] ),
			'notify_owner'    => $definition['notifyOwner'] ? 1 : 0,
			'auto_reply'      => self::json( $definition['autoReply'] ),
			'active'          => $definition['active'] ? 1 : 0,
			'updated_at'      => $now,
		);
	}

	/**
	 * Full row for an insert.
	 *
	 * @param string              $id         Form id.
	 * @param string              $slug       Slug.
	 * @param array<string,mixed> $definition Definition.
	 * @param string              $created    DATETIME(3).
	 * @param string              $updated    DATETIME(3).
	 * @return array<string,mixed>
	 */
	private static function row_from_definition( string $id, string $slug, array $definition, string $created, string $updated ): array {
		return array_merge(
			array( 'id' => $id, 'slug' => $slug, 'created_at' => $created ),
			self::definition_columns( $definition, $updated )
		);
	}

	/**
	 * Keeps the newest SUBMISSIONS_PER_FORM rows of a form.
	 *
	 * @param string $form_id Form id.
	 * @return void
	 */
	private static function prune_submissions( string $form_id ): void {
		global $wpdb;
		$table     = TTLB_Db::table( 'form_submissions' );
		$threshold = $wpdb->get_var( $wpdb->prepare( "SELECT seq FROM {$table} WHERE form_id = %s ORDER BY seq DESC LIMIT 1 OFFSET %d", $form_id, TTLB_Form_Model::SUBMISSIONS_PER_FORM - 1 ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		if ( null !== $threshold ) {
			if ( false === $wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE form_id = %s AND seq < %d", $form_id, (int) $threshold ) ) ) {
				throw TTLB_Leads::write_failed();
			} // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		}
	}

	/**
	 * Active form by slug, or 404.
	 *
	 * @param string $slug Parsed slug.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 404.
	 */
	private static function find_active( string $slug ): array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT f.*, 0 AS sub_count, NULL AS last_at FROM ' . TTLB_Db::table( 'forms' ) . ' f WHERE f.slug = %s AND f.active = 1', $slug ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
		if ( ! is_array( $row ) ) {
			throw self::not_found();
		}
		return self::form_from_row( $row );
	}

	/**
	 * Slug from a request value: trimmed, lower-cased, checked against the rule. Anything else is 404.
	 *
	 * @param mixed $value Raw value.
	 * @return string
	 * @throws TTLB_Api_Error 404.
	 */
	private static function parse_slug( $value ): string {
		if ( ! is_string( $value ) ) {
			throw self::not_found();
		}
		$slug = strtolower( trim( $value ) );
		if ( 1 !== preg_match( TTLB_Form_Model::SLUG_RE, $slug ) ) {
			throw self::not_found();
		}
		return $slug;
	}

	/**
	 * Honeypot: any non-blank hp, as the Node isHoneypotTripped. Booleans always count as filled in (String(false) is text).
	 *
	 * @param array<string,mixed> $body Body.
	 * @return bool
	 */
	private static function honeypot_tripped( array $body ): bool {
		if ( ! isset( $body['hp'] ) ) {
			return false;
		}
		$hp = $body['hp'];
		if ( is_bool( $hp ) ) {
			return true;
		}
		if ( is_array( $hp ) ) {
			return array() !== $hp;
		}
		return '' !== trim( (string) $hp );
	}

	/**
	 * Copy slug: "<base>-copy" or "<base>-copy-<n>", within SLUG_MAX.
	 *
	 * @param string $base Base slug.
	 * @param int    $n    Copy number (1 is the first copy).
	 * @return string
	 */
	private static function copy_slug( string $base, int $n ): string {
		$suffix = 1 === $n ? '-copy' : '-copy-' . $n;
		return rtrim( substr( $base, 0, TTLB_Form_Model::SLUG_MAX - strlen( $suffix ) ), '-' ) . $suffix;
	}

	/**
	 * @param string $slug Slug.
	 * @return bool
	 */
	private static function slug_taken( string $slug ): bool {
		global $wpdb;
		return null !== $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . TTLB_Db::table( 'forms' ) . ' WHERE slug = %s LIMIT 1', $slug ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
	}

	/**
	 * @return void
	 * @throws TTLB_Api_Error 400 when the site already holds MAX_FORMS forms.
	 */
	private static function assert_capacity(): void {
		global $wpdb;
		$count = (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'forms' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- table name from TTLB_Db::table().
		if ( $count >= TTLB_Form_Model::MAX_FORMS ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The CRM holds at most ' . TTLB_Form_Model::MAX_FORMS . ' forms' );
		}
	}

	/**
	 * @return TTLB_Api_Error
	 */
	public static function slug_taken_error(): TTLB_Api_Error {
		return new TTLB_Api_Error( 409, 'slug_taken', 'Another form already uses this link name (slug). Choose a different one.' );
	}

	/**
	 * @return TTLB_Api_Error
	 */
	public static function not_found(): TTLB_Api_Error {
		return new TTLB_Api_Error( 404, 'not_found', 'Form not found.' );
	}

	/**
	 * JSON for storage: no slash or unicode escaping.
	 *
	 * @param mixed $value Value.
	 * @return string
	 */
	private static function json( $value ): string {
		return (string) json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	}

	/**
	 * Logs the exception class only.
	 *
	 * @param string    $what Short description.
	 * @param Throwable $e    Exception.
	 * @return void
	 */
	private static function log( string $what, Throwable $e ): void {
		error_log( 'TTLB forms: ' . $what . ' (' . get_class( $e ) . ')' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
	}
}
