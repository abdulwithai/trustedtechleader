<?php
/**
 * Import leads screens (sub-views of the Leads page): upload, column mapping, preview (a cached dry run), import in one
 * request or in batches of 200 rows, the report, cancel, and the rejected-rows CSV. All writes go through TTLB_Lead_Import.
 *
 * A job has a stage: uploaded, mapped, running, done, failed. Each handler checks the capability first, then the nonce,
 * then the stage; a replayed or out-of-order request is refused with a notice and changes nothing. Parsed rows live in
 * their own transient (deleted when the import is done or cancelled); the job holds the bookkeeping (cursor, totals,
 * folded addresses, rejected rows, cached preview). Progress is saved after every chunk of TTLB_Lead_Import::CHUNK rows.
 * No email is sent by an import.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Admin screens and admin-post handlers for the lead import.
 */
final class TTLB_Admin_Crm_Import {

	const PAGE       = 'ttlb-leads';
	const JOB_PREFIX = 'ttlb_imp_job_';
	const ROWS_PREFIX = 'ttlb_imp_rows_';
	const NOTICE     = 'ttlb_imp_notice_';
	const JOB_TTL    = 1800;
	const MAX_FAILS  = 3;

	/**
	 * Hooks. Called once from includes/crm/module.php.
	 *
	 * @return void
	 */
	public static function init(): void {
		add_action( 'admin_post_ttlb_crm_import_template', array( __CLASS__, 'handle_template' ) );
		add_action( 'admin_post_ttlb_crm_import_upload', array( __CLASS__, 'handle_upload' ) );
		add_action( 'admin_post_ttlb_crm_import_map', array( __CLASS__, 'handle_map' ) );
		add_action( 'admin_post_ttlb_crm_import_start', array( __CLASS__, 'handle_start' ) );
		add_action( 'admin_post_ttlb_crm_import_batch', array( __CLASS__, 'handle_batch' ) );
		add_action( 'admin_post_ttlb_crm_import_cancel', array( __CLASS__, 'handle_cancel' ) );
		add_action( 'admin_post_ttlb_crm_import_rejected', array( __CLASS__, 'handle_rejected' ) );
		add_action( 'admin_init', array( __CLASS__, 'check_job_early' ) );
	}

	/**
	 * A job page for a missing, expired or another user's job is a 404. The check runs on admin_init, before the admin
	 * header is printed: once output has started, wp_die cannot change the HTTP status, so the check cannot wait for
	 * render(). Other pages are left to render().
	 *
	 * @return void
	 */
	public static function check_job_early(): void {
		if ( self::PAGE !== self::query_text( 'page' ) || ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$action = self::query_text( 'action' );
		if ( ! in_array( $action, array( 'import_map', 'import_preview', 'import_progress', 'import_report' ), true ) ) {
			return;
		}
		if ( null === self::load_job( self::query_text( 'job' ) ) ) {
			self::not_found();
		}
	}

	/* ------------------------------------------------------------------ screens */

	/**
	 * Renders one import step. Called by the Leads router for actions that start with "import". Runs before any output,
	 * so a refused step can redirect.
	 *
	 * @param string $action import, import_map, import_preview, import_progress or import_report.
	 * @return void
	 */
	public static function render( string $action ): void {
		self::guard();
		$job_id = self::query_text( 'job' );
		if ( 'import' === $action ) {
			self::page_start();
			self::flash();
			self::view_upload();
			self::page_end();
			return;
		}
		$want = array(
			'import_map'      => array( 'uploaded', 'mapped' ),
			'import_preview'  => array( 'mapped' ),
			'import_progress' => array( 'running' ),
			'import_report'   => array( 'done', 'failed' ),
		);
		if ( ! isset( $want[ $action ] ) ) {
			wp_safe_redirect( self::leads_url( array() ) );
			exit;
		}
		$job = self::require_job( $job_id );
		if ( 'import_preview' === $action && ! is_array( $job['preview'] ) ) {
			self::go( $job_id, 'uploaded' );
		}
		if ( ! in_array( $job['stage'], $want[ $action ], true ) ) {
			self::go( $job_id, (string) $job['stage'] );
		}
		self::page_start();
		$had_notice = self::flash();
		if ( 'import_map' === $action ) {
			self::view_map( $job_id, $job );
		} elseif ( 'import_preview' === $action ) {
			self::view_preview( $job_id, $job );
		} elseif ( 'import_progress' === $action ) {
			self::view_progress( $job_id, $job, $had_notice );
		} else {
			self::view_report( $job_id, $job );
		}
		self::page_end();
	}

	/**
	 * Page wrapper start.
	 *
	 * @return void
	 */
	private static function page_start(): void {
		echo '<div class="wrap"><h1>' . esc_html__( 'Import leads', 'ttl-booking' ) . '</h1>';
	}

	/**
	 * Page wrapper end, with the way back to the leads list.
	 *
	 * @return void
	 */
	private static function page_end(): void {
		echo '<p><a href="' . esc_url( self::leads_url( array() ) ) . '">' . esc_html__( 'Back to leads', 'ttl-booking' ) . '</a></p></div>';
	}

	/**
	 * Upload step, with the Windows-1252 option and the template link.
	 *
	 * @return void
	 */
	private static function view_upload(): void {
		$template = wp_nonce_url( admin_url( 'admin-post.php?action=ttlb_crm_import_template' ), 'ttlb_crm_import_template' );
		echo '<p>' . esc_html__( 'Upload a CSV file of contacts. Each row becomes one lead. No email is sent by the import.', 'ttl-booking' ) . '</p>';
		echo '<ul class="ul-disc">';
		echo '<li>' . esc_html__( 'UTF-8 text (a byte order mark is fine), or UTF-16 with a byte order mark. Separated by commas, semicolons or tabs; the first row holds the column names.', 'ttl-booking' ) . '</li>';
		echo '<li>' . esc_html__( 'One column must hold the email address. Name, company, phone, website, status, tags, value, next follow-up date, note and source are optional.', 'ttl-booking' ) . '</li>';
		echo '<li>' . esc_html__( 'Dates: yyyy-mm-dd (dd/mm/yyyy only when the day is above 12). Values: 1200, 1,200 or $1,200.', 'ttl-booking' ) . '</li>';
		echo '<li>' . esc_html( sprintf(
			/* translators: 1: maximum megabytes, 2: maximum data rows. */
			__( 'At most %1$d MB and %2$d data rows per file.', 'ttl-booking' ),
			TTLB_Lead_Import::MAX_BYTES / 1048576,
			TTLB_Lead_Import::MAX_ROWS
		) ) . '</li>';
		echo '</ul>';
		echo '<p><a class="button" href="' . esc_url( $template ) . '">' . esc_html__( 'Download the CSV template', 'ttl-booking' ) . '</a></p>';
		echo '<form method="post" enctype="multipart/form-data" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="ttlb_crm_import_upload" />';
		wp_nonce_field( 'ttlb_crm_import_upload' );
		echo '<p><input type="file" name="csv" accept=".csv,.txt,text/csv" required /></p>';
		echo '<p><label><input type="checkbox" name="cp1252" value="1" /> ' . esc_html__( 'My file is Windows-1252 (Excel CSV). Only tick this if the file is not UTF-8 and was saved by an older Excel.', 'ttl-booking' ) . '</label></p>';
		echo '<p><button type="submit" class="button button-primary">' . esc_html__( 'Upload and continue', 'ttl-booking' ) . '</button></p>';
		echo '</form>';
	}

	/**
	 * Column mapping step: one dropdown per field, pre-set by the header names.
	 *
	 * @param string $job_id Job id.
	 * @param array  $job    Job.
	 * @return void
	 */
	private static function view_map( string $job_id, array $job ): void {
		$map = is_array( $job['map'] ) ? $job['map'] : TTLB_Lead_Import::auto_map( $job['header'] );
		$opt = is_array( $job['opt'] ) ? $job['opt'] : array( 'duplicates' => 'skip', 'status' => 'new', 'tag' => '' );
		echo '<p>' . esc_html( sprintf(
			/* translators: %d: number of data rows in the file. */
			__( 'The file has %d data rows. Check which column holds each field.', 'ttl-booking' ),
			(int) $job['row_count']
		) ) . '</p>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="ttlb_crm_import_map" />';
		echo '<input type="hidden" name="job" value="' . esc_attr( $job_id ) . '" />';
		wp_nonce_field( 'ttlb_crm_import_map_' . $job_id );
		echo '<table class="widefat striped" style="max-width:760px"><thead><tr><th>' . esc_html__( 'Field', 'ttl-booking' ) . '</th><th>' . esc_html__( 'Column in the file', 'ttl-booking' ) . '</th></tr></thead><tbody>';
		foreach ( TTLB_Lead_Import::FIELDS as $field ) {
			$name = 'map[' . $field . ']';
			echo '<tr><td><label for="map-' . esc_attr( $field ) . '">' . esc_html( self::field_label( $field ) ) . ( 'email' === $field ? ' <strong>*</strong>' : '' ) . '</label></td><td>';
			echo '<select id="map-' . esc_attr( $field ) . '" name="' . esc_attr( $name ) . '">';
			echo '<option value="">' . esc_html__( 'Ignore', 'ttl-booking' ) . '</option>';
			foreach ( $job['header'] as $index => $label ) {
				$text = '' !== (string) $label ? (string) $label : __( '(no name)', 'ttl-booking' );
				echo '<option value="' . esc_attr( (string) $index ) . '"' . selected( $map[ $field ] ?? null, $index, false ) . '>' . esc_html( $text ) . ' (' . esc_html( (string) ( $index + 1 ) ) . ')</option>';
			}
			echo '</select></td></tr>';
		}
		echo '</tbody></table>';
		echo '<h2>' . esc_html__( 'Options', 'ttl-booking' ) . '</h2>';
		echo '<p><label><input type="radio" name="duplicates" value="skip"' . checked( $opt['duplicates'], 'skip', false ) . ' /> ' . esc_html__( 'Skip rows whose email is already in the CRM (default)', 'ttl-booking' ) . '</label><br />';
		echo '<label><input type="radio" name="duplicates" value="fill"' . checked( $opt['duplicates'], 'fill', false ) . ' /> ' . esc_html__( 'Fill empty fields on the existing lead (never overwrites a value and never changes the status)', 'ttl-booking' ) . '</label></p>';
		echo '<p><label for="import-status">' . esc_html__( 'Status for rows without one', 'ttl-booking' ) . '</label> <select id="import-status" name="status">';
		foreach ( TTLB_Leads::STATUSES as $status ) {
			echo '<option value="' . esc_attr( $status ) . '"' . selected( $opt['status'], $status, false ) . '>' . esc_html( $status ) . '</option>';
		}
		echo '</select></p>';
		echo '<p><label for="import-tag">' . esc_html__( 'Tag to add to every new lead (optional, e.g. import-2026-12)', 'ttl-booking' ) . '</label> <input type="text" id="import-tag" name="tag" maxlength="40" value="' . esc_attr( (string) $opt['tag'] ) . '" /></p>';
		echo '<p><button type="submit" class="button button-primary">' . esc_html__( 'Preview import', 'ttl-booking' ) . '</button></p>';
		echo '</form>';
	}

	/**
	 * Preview: the cached dry run. Counts, reason codes, dropped-field warnings, the first invalid rows (row number and
	 * reason only) and a few valid rows.
	 *
	 * @param string $job_id Job id.
	 * @param array  $job    Job.
	 * @return void
	 */
	private static function view_preview( string $job_id, array $job ): void {
		$preview = is_array( $job['preview'] ) ? $job['preview'] : null;
		if ( null === $preview ) {
			self::go( $job_id, 'uploaded' );
		}
		$c      = $preview['counts'];
		$to_add = (int) $c['created'] + (int) $c['updated'];
		echo '<h2>' . esc_html__( 'Preview (nothing has been written yet)', 'ttl-booking' ) . '</h2>';
		self::counts_table( $c );
		if ( array() !== $preview['invalid_preview'] ) {
			echo '<h3>' . esc_html__( 'Rows that will not be imported (first 20)', 'ttl-booking' ) . '</h3>';
			echo '<table class="widefat striped" style="max-width:520px"><thead><tr><th>' . esc_html__( 'Row', 'ttl-booking' ) . '</th><th>' . esc_html__( 'Reason', 'ttl-booking' ) . '</th></tr></thead><tbody>';
			foreach ( $preview['invalid_preview'] as $item ) {
				echo '<tr><td>' . esc_html( (string) $item['row'] ) . '</td><td><code>' . esc_html( (string) $item['reason'] ) . '</code></td></tr>';
			}
			echo '</tbody></table>';
		}
		if ( array() !== $preview['valid_preview'] ) {
			echo '<h3>' . esc_html__( 'First rows that will be imported', 'ttl-booking' ) . '</h3><ul>';
			foreach ( $preview['valid_preview'] as $item ) {
				echo '<li>' . esc_html( $item['name'] . ' <' . $item['email'] . '>' ) . '</li>';
			}
			echo '</ul>';
		}
		echo '<p>' . esc_html__( 'Importing writes the leads shown above. No email is sent to anyone.', 'ttl-booking' ) . '</p>';
		if ( $to_add > 0 ) {
			echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
			echo '<input type="hidden" name="action" value="ttlb_crm_import_start" />';
			echo '<input type="hidden" name="job" value="' . esc_attr( $job_id ) . '" />';
			wp_nonce_field( 'ttlb_crm_import_start_' . $job_id );
			echo '<button type="submit" class="button button-primary">' . esc_html( sprintf(
				/* translators: %d: number of leads to add or update. */
				__( 'Import %d leads', 'ttl-booking' ),
				$to_add
			) ) . '</button></form>';
		} else {
			echo '<p>' . esc_html__( 'Nothing new to import in this file.', 'ttl-booking' ) . '</p>';
		}
		echo '<p><a href="' . esc_url( self::import_url( 'import_map', $job_id ) ) . '">' . esc_html__( 'Change the columns or options', 'ttl-booking' ) . '</a></p>';
	}

	/**
	 * Progress page for a batched import. Continues by itself after one second, unless the last batch failed or a notice
	 * is showing; then the admin presses Continue (retry), or Cancel.
	 *
	 * @param string $job_id    Job id.
	 * @param array  $job       Job.
	 * @param bool   $had_notice A notice was shown on this page.
	 * @return void
	 */
	private static function view_progress( string $job_id, array $job, bool $had_notice ): void {
		$total = (int) $job['row_count'];
		$done  = min( $total, (int) $job['cursor'] );
		$fails = (int) $job['fails'];
		echo '<p>' . esc_html( sprintf(
			/* translators: 1: rows handled so far, 2: rows in the file. */
			__( 'Importing: %1$d of %2$d rows handled. Keep this page open until the report appears.', 'ttl-booking' ),
			$done,
			$total
		) ) . '</p>';
		if ( $fails >= self::MAX_FAILS ) {
			echo '<div class="notice notice-error inline"><p>' . esc_html__( 'The last batches failed 3 times in a row. Press Retry to try again, or Cancel. Leads already written are kept and are not counted twice.', 'ttl-booking' ) . '</p></div>';
		}
		echo '<form id="ttlb-import-batch" method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="ttlb_crm_import_batch" />';
		echo '<input type="hidden" name="job" value="' . esc_attr( $job_id ) . '" />';
		echo '<input type="hidden" name="at" value="' . esc_attr( (string) $job['cursor'] ) . '" />';
		wp_nonce_field( 'ttlb_crm_import_batch_' . $job_id );
		echo '<button type="submit" class="button button-primary">' . esc_html( $fails > 0 ? __( 'Retry', 'ttl-booking' ) : __( 'Continue', 'ttl-booking' ) ) . '</button></form>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="margin-top:8px">';
		echo '<input type="hidden" name="action" value="ttlb_crm_import_cancel" />';
		echo '<input type="hidden" name="job" value="' . esc_attr( $job_id ) . '" />';
		wp_nonce_field( 'ttlb_crm_import_cancel_' . $job_id );
		echo '<button type="submit" class="button">' . esc_html__( 'Cancel the import', 'ttl-booking' ) . '</button></form>';
		if ( 0 === $fails && ! $had_notice ) {
			echo '<script>setTimeout(function(){document.getElementById("ttlb-import-batch").submit();},1000);</script>';
		}
	}

	/**
	 * Final report, with the rejected-rows download.
	 *
	 * @param string $job_id Job id.
	 * @param array  $job    Job.
	 * @return void
	 */
	private static function view_report( string $job_id, array $job ): void {
		echo '<h2>' . esc_html__( 'Import report', 'ttl-booking' ) . '</h2>';
		if ( 'failed' === $job['stage'] ) {
			echo '<div class="notice notice-error inline"><p>' . esc_html__( 'The import stopped before the end. The counts below are what was written. Upload the file again to finish: rows already imported are then counted as duplicates.', 'ttl-booking' ) . '</p></div>';
		}
		self::counts_table( $job['totals'] );
		echo '<p>' . esc_html__( 'No email was sent by this import.', 'ttl-booking' ) . '</p>';
		if ( array() !== $job['rejected'] ) {
			$url = wp_nonce_url( admin_url( 'admin-post.php?action=ttlb_crm_import_rejected&job=' . rawurlencode( $job_id ) ), 'ttlb_crm_import_rejected_' . $job_id );
			echo '<p><a class="button" href="' . esc_url( $url ) . '">' . esc_html__( 'Download the rejected rows (CSV)', 'ttl-booking' ) . '</a></p>';
		}
		echo '<p><a href="' . esc_url( self::leads_url( array() ) ) . '">' . esc_html__( 'View the leads', 'ttl-booking' ) . '</a> | <a href="' . esc_url( self::leads_url( array( 'action' => 'import' ) ) ) . '">' . esc_html__( 'Import another file', 'ttl-booking' ) . '</a></p>';
	}

	/**
	 * Count table with reason codes and warnings (fields dropped or clipped; the row was still imported).
	 *
	 * @param array $c Counts.
	 * @return void
	 */
	private static function counts_table( array $c ): void {
		$rows = array(
			'rows'      => __( 'Data rows', 'ttl-booking' ),
			'created'   => __( 'New leads', 'ttl-booking' ),
			'updated'   => __( 'Existing leads updated (fill mode)', 'ttl-booking' ),
			'duplicate' => __( 'Skipped as duplicates', 'ttl-booking' ),
			'invalid'   => __( 'Invalid rows (not imported)', 'ttl-booking' ),
			'failed'    => __( 'Failed to save (not imported)', 'ttl-booking' ),
			'blank'     => __( 'Empty rows (ignored)', 'ttl-booking' ),
		);
		echo '<table class="widefat striped" style="max-width:520px"><tbody>';
		foreach ( $rows as $key => $label ) {
			echo '<tr><th>' . esc_html( $label ) . '</th><td>' . esc_html( (string) (int) ( $c[ $key ] ?? 0 ) ) . '</td></tr>';
		}
		echo '</tbody></table>';
		if ( ! empty( $c['reasons'] ) && is_array( $c['reasons'] ) ) {
			echo '<p>' . esc_html__( 'Reason codes:', 'ttl-booking' ) . ' ';
			$parts = array();
			foreach ( $c['reasons'] as $code => $n ) {
				$parts[] = '<code>' . esc_html( (string) $code ) . '</code> ' . esc_html( (string) (int) $n );
			}
			echo implode( ', ', $parts ) . '</p>';
		}
		if ( ! empty( $c['warnings'] ) && is_array( $c['warnings'] ) ) {
			echo '<p>' . esc_html__( 'Warnings (the row was imported; only the field named here was dropped or shortened):', 'ttl-booking' ) . ' ';
			$parts = array();
			foreach ( $c['warnings'] as $code => $n ) {
				$parts[] = '<code>' . esc_html( (string) $code ) . '</code> ' . esc_html( (string) (int) $n );
			}
			echo implode( ', ', $parts ) . '</p>';
		}
	}

	/* ------------------------------------------------------------------ handlers */

	/**
	 * admin-post: the CSV template (UTF-8 BOM, header row and one example row).
	 *
	 * @return void
	 */
	public static function handle_template(): void {
		self::guard();
		check_admin_referer( 'ttlb_crm_import_template' );
		self::send_csv( self::template_body(), 'ttl-crm-leads-template.csv' );
	}

	/**
	 * The template file body, with a UTF-8 byte order mark so Excel shows accents correctly.
	 *
	 * @return string
	 */
	public static function template_body(): string {
		$header  = array( 'email', 'name', 'phone', 'company', 'website', 'status', 'tags', 'value', 'next_follow_up', 'note', 'source' );
		$example = array( 'jane@example.invalid', 'Jane Example', '+1 555 0100', 'Example Ltd', 'https://example.invalid', 'new', 'vip;newsletter', '2500', '2027-01-15', 'Met at the conference', 'webinar' );
		return "\xEF\xBB\xBF" . TTLB_Csv::document( $header, array( $example ) );
	}

	/**
	 * admin-post: receives the upload, validates it, parses it, and opens a job at stage "uploaded".
	 *
	 * @return void
	 */
	public static function handle_upload(): void {
		self::guard();
		check_admin_referer( 'ttlb_crm_import_upload' );
		$file = isset( $_FILES['csv'] ) && is_array( $_FILES['csv'] ) ? $_FILES['csv'] : null; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked by check_admin_referer above.
		if ( null === $file || UPLOAD_ERR_OK !== (int) ( $file['error'] ?? UPLOAD_ERR_NO_FILE ) ) {
			self::fail_upload( __( 'Choose a CSV file to upload. The file could not be received.', 'ttl-booking' ) );
		}
		$tmp = (string) ( $file['tmp_name'] ?? '' );
		if ( '' === $tmp || ! is_uploaded_file( $tmp ) ) {
			self::fail_upload( __( 'The upload is not a file sent by the browser.', 'ttl-booking' ) );
		}
		if ( (int) ( $file['size'] ?? 0 ) > TTLB_Lead_Import::MAX_BYTES ) {
			@unlink( $tmp ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			self::fail_upload( __( 'The file is larger than 5 MB.', 'ttl-booking' ) );
		}
		if ( 1 !== preg_match( '/\.(csv|txt)$/i', (string) ( $file['name'] ?? '' ) ) ) {
			@unlink( $tmp ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			self::fail_upload( __( 'The file must be a .csv file.', 'ttl-booking' ) );
		}
		$bytes = file_get_contents( $tmp ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- uploaded file, read as text only, never executed.
		@unlink( $tmp ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- the temporary copy is removed after reading.
		if ( false === $bytes ) {
			self::fail_upload( __( 'The file could not be read.', 'ttl-booking' ) );
		}
		try {
			$parsed = TTLB_Lead_Import::parse( $bytes, self::post_text( 'cp1252' ) === '1' );
		} catch ( TTLB_Api_Error $e ) {
			self::fail_upload( $e->getMessage() );
		}
		unset( $bytes );
		$id      = bin2hex( random_bytes( 16 ) );
		$expires = time() + self::JOB_TTL;
		$job     = array(
			'user'     => get_current_user_id(),
			'expires'  => $expires,
			'header'   => $parsed['header'],
			'row_count' => count( $parsed['rows'] ),
			'marker'   => bin2hex( random_bytes( 6 ) ),
			'map'      => null,
			'opt'      => null,
			'stage'    => 'uploaded',
			'cursor'   => 0,
			'fails'    => 0,
			'totals'   => TTLB_Lead_Import::empty_counts(),
			'seen'     => array(),
			'rejected' => array(),
			'preview'  => null,
		);
		try {
			self::save_rows( $id, $parsed['rows'], $expires );
			self::save_job( $id, $job );
		} catch ( RuntimeException $e ) {
			self::delete_all( $id );
			self::fail_upload( __( 'The import could not be saved. Nothing was imported. Try again.', 'ttl-booking' ) );
		}
		wp_safe_redirect( self::import_url( 'import_map', $id ) );
		exit;
	}

	/**
	 * admin-post: saves the column choices and options, computes the preview once, and moves to stage "mapped". Allowed
	 * only before the import starts, so a replayed form cannot double a running import.
	 *
	 * @return void
	 */
	public static function handle_map(): void {
		self::guard();
		$id = self::post_text( 'job' );
		check_admin_referer( 'ttlb_crm_import_map_' . $id );
		$job = self::require_job( $id );
		if ( ! in_array( $job['stage'], array( 'uploaded', 'mapped' ), true ) ) {
			self::refuse( $id, (string) $job['stage'] );
		}
		$parsed = self::parsed_or_null( $id, $job );
		if ( null === $parsed ) {
			self::not_found();
		}
		try {
			$choices = array();
			$posted  = isset( $_POST['map'] ) && is_array( $_POST['map'] ) ? wp_unslash( $_POST['map'] ) : array(); // phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked above.
			foreach ( TTLB_Lead_Import::FIELDS as $field ) {
				$value             = isset( $posted[ $field ] ) && is_string( $posted[ $field ] ) ? $posted[ $field ] : '';
				$choices[ $field ] = '' === $value ? null : $value;
			}
			$map = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $job['header'] ), $choices, $job['header'] );
			$opt = TTLB_Lead_Import::options(
				array(
					'duplicates' => self::post_text( 'duplicates' ),
					'status'     => self::post_text( 'status' ),
					'tag'        => self::post_text( 'tag' ),
					'marker'     => (string) $job['marker'],
				)
			);
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'error', $e->getMessage() );
			wp_safe_redirect( self::import_url( 'import_map', $id ) );
			exit;
		}
		$job['map']      = $map;
		$job['opt']      = $opt;
		$job['cursor']   = 0;
		$job['fails']    = 0;
		$job['totals']   = TTLB_Lead_Import::empty_counts();
		$job['seen']     = array();
		$job['rejected'] = array();
		$job['preview']  = self::preview( $job, $parsed );
		$job['stage']    = 'mapped';
		try {
			self::save_job( $id, $job );
		} catch ( RuntimeException $e ) {
			self::set_notice( 'error', __( 'The import could not be saved. Try again.', 'ttl-booking' ) );
			wp_safe_redirect( self::import_url( 'import_map', $id ) );
			exit;
		}
		wp_safe_redirect( self::import_url( 'import_preview', $id ) );
		exit;
	}

	/**
	 * admin-post: starts the import under the user's lock. Up to SINGLE_MAX rows are written in this request; more go to
	 * the progress page. Stage is checked again after the lock is taken.
	 *
	 * @return void
	 */
	public static function handle_start(): void {
		self::guard();
		$id = self::post_text( 'job' );
		check_admin_referer( 'ttlb_crm_import_start_' . $id );
		$job = self::require_job( $id );
		if ( 'mapped' !== $job['stage'] ) {
			self::refuse( $id, (string) $job['stage'] );
		}
		try {
			$stage = TTLB_Lead_Import::locked( get_current_user_id(), static fn(): string => self::start_locked( $id ) );
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'error', $e->getMessage() );
			wp_safe_redirect( self::import_url( 'import_preview', $id ) );
			exit;
		} catch ( Throwable $e ) {
			self::set_notice( 'error', __( 'The import could not be saved. Nothing more was imported. Upload the file again to continue.', 'ttl-booking' ) );
			wp_safe_redirect( self::import_url( 'import_report', $id ) );
			exit;
		}
		if ( 'missing' === $stage ) {
			self::not_found();
		}
		if ( 'failed' === $stage ) {
			self::set_notice( 'error', __( 'The import stopped before the end. Rows already written are kept and are counted in the report.', 'ttl-booking' ) );
		}
		wp_safe_redirect( self::stage_url( $id, $stage ) );
		exit;
	}

	/**
	 * Start work, run while the lock is held. Returns the new stage. Never exits (the lock must be released).
	 *
	 * @param string $id Job id.
	 * @return string done, failed, running, or missing.
	 */
	private static function start_locked( string $id ): string {
		$job = self::load_job( $id );
		if ( null === $job ) {
			return 'missing';
		}
		if ( 'mapped' !== $job['stage'] ) {
			return (string) $job['stage'];
		}
		$parsed = self::parsed_or_null( $id, $job );
		if ( null === $parsed ) {
			return 'missing';
		}
		$total = count( $parsed['rows'] );
		if ( $total <= TTLB_Lead_Import::SINGLE_MAX ) {
			try {
				self::process( $job, $id, $parsed, $total );
				self::finish( $job, $id );
				return 'done';
			} catch ( Throwable $e ) {
				$job['stage'] = 'failed';
				self::save_quietly( $id, $job );
				return 'failed';
			}
		}
		$job['stage']  = 'running';
		$job['cursor'] = 0;
		$job['fails']  = 0;
		self::save_job( $id, $job );
		return 'running';
	}

	/**
	 * admin-post: one batch of BATCH rows, under the lock. The batch carries the cursor it expects ("at"); a replayed batch
	 * whose cursor is already past it changes nothing.
	 *
	 * @return void
	 */
	public static function handle_batch(): void {
		self::guard();
		$id = self::post_text( 'job' );
		check_admin_referer( 'ttlb_crm_import_batch_' . $id );
		self::require_job( $id );
		$at = (int) self::post_text( 'at' );
		try {
			$result = TTLB_Lead_Import::locked( get_current_user_id(), static fn(): array => self::batch_locked( $id, $at ) );
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'error', $e->getMessage() );
			wp_safe_redirect( self::import_url( 'import_progress', $id ) );
			exit;
		} catch ( Throwable $e ) {
			self::set_notice( 'error', __( 'The batch could not be saved. Press Retry.', 'ttl-booking' ) );
			wp_safe_redirect( self::import_url( 'import_progress', $id ) );
			exit;
		}
		switch ( $result['outcome'] ) {
			case 'missing':
				self::not_found();
				break;
			case 'failed':
				self::set_notice( 'error', (int) $result['fails'] >= self::MAX_FAILS
					? __( 'The batch failed 3 times in a row. Press Retry, or Cancel the import.', 'ttl-booking' )
					: __( 'The batch stopped part-way. Rows already written are kept and will not be counted twice. Press Retry.', 'ttl-booking' ) );
				break;
			case 'stale':
				self::set_notice( 'error', __( 'This batch was already handled or no longer matches the import, so nothing was changed. The page now shows the current state.', 'ttl-booking' ) );
				break;
			default:
				break;
		}
		wp_safe_redirect( self::stage_url( $id, $result['stage'] ) );
		exit;
	}

	/**
	 * One batch, run while the lock is held. Returns an outcome and the stage. Never exits.
	 *
	 * @param string $id Job id.
	 * @param int    $at Cursor the batch expects.
	 * @return array{outcome: string, stage: string, fails?: int}
	 */
	private static function batch_locked( string $id, int $at ): array {
		$job = self::load_job( $id );
		if ( null === $job ) {
			return array( 'outcome' => 'missing', 'stage' => '' );
		}
		if ( 'running' !== $job['stage'] ) {
			return array( 'outcome' => 'stale', 'stage' => (string) $job['stage'] );
		}
		if ( (int) $job['cursor'] !== $at ) {
			return array( 'outcome' => 'stale', 'stage' => 'running' );
		}
		$parsed = self::parsed_or_null( $id, $job );
		if ( null === $parsed ) {
			return array( 'outcome' => 'missing', 'stage' => '' );
		}
		try {
			self::process( $job, $id, $parsed, TTLB_Lead_Import::BATCH );
			if ( (int) $job['cursor'] >= count( $parsed['rows'] ) ) {
				self::finish( $job, $id );
				return array( 'outcome' => 'done', 'stage' => 'done' );
			}
			$job['fails'] = 0;
			self::save_job( $id, $job );
			return array( 'outcome' => 'ok', 'stage' => 'running' );
		} catch ( Throwable $e ) {
			$job['fails'] = (int) $job['fails'] + 1;
			self::save_quietly( $id, $job );
			return array( 'outcome' => 'failed', 'stage' => 'running', 'fails' => (int) $job['fails'] );
		}
	}

	/**
	 * Processes rows from the job's cursor, up to $limit rows, in chunks. After each chunk the bookkeeping is saved, so a
	 * failure loses at most the rows of the chunk in progress (their writes are recognised on resume, see TTLB_Lead_Import).
	 *
	 * @param array $job    Job (by reference).
	 * @param string $id    Job id.
	 * @param array $parsed Header and rows.
	 * @param int   $limit  Rows to process in this call.
	 * @return void
	 * @throws RuntimeException When the progress cannot be saved, or a row fails with a throwable.
	 */
	public static function process( array &$job, string $id, array $parsed, int $limit ): void {
		$total = count( $parsed['rows'] );
		$end   = min( $total, (int) $job['cursor'] + $limit );
		while ( (int) $job['cursor'] < $end ) {
			$start = (int) $job['cursor'];
			$len   = min( TTLB_Lead_Import::CHUNK, $end - $start );
			do_action( 'ttlb_lead_import_chunk', $start );
			$seen   = is_array( $job['seen'] ) ? $job['seen'] : array();
			$result = TTLB_Lead_Import::run( $parsed, $job['map'], $job['opt'], $seen, false, $start, $len );
			$job['seen'] = $seen;
			TTLB_Lead_Import::add_counts( $job['totals'], $result['counts'] );
			foreach ( $result['rejected'] as $row ) {
				$job['rejected'][] = $row;
			}
			$job['cursor'] = $start + $len;
			self::save_job( $id, $job );
		}
	}

	/**
	 * Marks the import done and deletes the parsed rows. The totals, the rejected rows and the preview stay (for the report
	 * and the download) until the job expires.
	 *
	 * @param array  $job Job (by reference).
	 * @param string $id  Job id.
	 * @return void
	 */
	private static function finish( array &$job, string $id ): void {
		$job['stage'] = 'done';
		self::save_job( $id, $job );
		delete_transient( self::ROWS_PREFIX . $id );
	}

	/**
	 * admin-post: cancels the import. Deletes the job and its rows under the lock. Leads already written stay.
	 *
	 * @return void
	 */
	public static function handle_cancel(): void {
		self::guard();
		$id = self::post_text( 'job' );
		check_admin_referer( 'ttlb_crm_import_cancel_' . $id );
		self::require_job( $id );
		try {
			TTLB_Lead_Import::locked(
				get_current_user_id(),
				static function () use ( $id ): bool {
					self::delete_all( $id );
					return true;
				}
			);
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'error', $e->getMessage() );
			wp_safe_redirect( self::import_url( 'import_progress', $id ) );
			exit;
		}
		self::set_notice( 'success', __( 'Import cancelled. Leads already imported stay in the CRM.', 'ttl-booking' ) );
		wp_safe_redirect( self::leads_url( array( 'action' => 'import' ) ) );
		exit;
	}

	/**
	 * admin-post: the rejected rows (original cells, then a reason column), with the BOM and the forms formula rule. Only
	 * after the import has finished or failed.
	 *
	 * @return void
	 */
	public static function handle_rejected(): void {
		self::guard();
		$id = self::query_text( 'job' );
		check_admin_referer( 'ttlb_crm_import_rejected_' . $id );
		$job = self::require_job( $id );
		if ( ! in_array( $job['stage'], array( 'done', 'failed' ), true ) ) {
			self::refuse( $id, (string) $job['stage'], __( 'The rejected rows are ready when the import has finished.', 'ttl-booking' ) );
		}
		self::send_csv( self::rejected_body( $job ), 'ttl-crm-import-rejected.csv' );
	}

	/**
	 * The rejected-rows file body: BOM, header plus "reason", and each rejected row. Every cell uses the stricter forms rule.
	 *
	 * @param array $job Job.
	 * @return string
	 */
	public static function rejected_body( array $job ): string {
		$header = array_merge( $job['header'], array( 'reason' ) );
		return "\xEF\xBB\xBF" . TTLB_Csv::document( $header, $job['rejected'], true );
	}

	/**
	 * Preview of the whole file as a dry run (no writes). Counts, warnings, first invalid rows and first valid rows.
	 *
	 * @param array $job    Job with map and opt.
	 * @param array $parsed Header and rows.
	 * @return array{counts: array<string,mixed>, invalid_preview: array<int,array<string,mixed>>, valid_preview: array<int,array<string,string>>}
	 */
	private static function preview( array $job, array $parsed ): array {
		$seen    = array();
		$counts  = TTLB_Lead_Import::empty_counts();
		$invalid = array();
		$valid   = array();
		$total   = count( $parsed['rows'] );
		for ( $start = 0; $start < $total; $start += TTLB_Lead_Import::CHUNK ) {
			$result = TTLB_Lead_Import::run( $parsed, $job['map'], $job['opt'], $seen, true, $start, min( TTLB_Lead_Import::CHUNK, $total - $start ) );
			TTLB_Lead_Import::add_counts( $counts, $result['counts'] );
			foreach ( $result['invalid_preview'] as $item ) {
				if ( count( $invalid ) < TTLB_Lead_Import::PREVIEW_INVALID ) {
					$invalid[] = $item;
				}
			}
			foreach ( $result['valid_preview'] as $item ) {
				if ( count( $valid ) < TTLB_Lead_Import::PREVIEW_VALID ) {
					$valid[] = $item;
				}
			}
		}
		return array(
			'counts'          => $counts,
			'invalid_preview' => $invalid,
			'valid_preview'   => $valid,
		);
	}

	/* ------------------------------------------------------------------ job storage */

	/**
	 * The job for this user, or a 404 page.
	 *
	 * @param string $id Job id.
	 * @return array
	 */
	private static function require_job( string $id ): array {
		$job = self::load_job( $id );
		if ( null === $job ) {
			self::not_found();
		}
		return $job;
	}

	/**
	 * Loads a job: the id must have the right shape, belong to this user, and not have expired.
	 *
	 * @param string $id Job id.
	 * @return array|null
	 */
	private static function load_job( string $id ): ?array {
		if ( 1 !== preg_match( '/^[a-f0-9]{32}$/', $id ) ) {
			return null;
		}
		$job = get_transient( self::JOB_PREFIX . $id );
		if ( ! is_array( $job ) || (int) ( $job['user'] ?? 0 ) !== get_current_user_id() || (int) ( $job['expires'] ?? 0 ) <= time() ) {
			return null;
		}
		return $job;
	}

	/**
	 * Header and rows of a job, or null when the rows have expired or were deleted.
	 *
	 * @param string $id  Job id.
	 * @param array  $job Job.
	 * @return array|null
	 */
	private static function parsed_or_null( string $id, array $job ): ?array {
		$rows = get_transient( self::ROWS_PREFIX . $id );
		if ( ! is_array( $rows ) ) {
			return null;
		}
		return array(
			'header' => $job['header'],
			'rows'   => $rows,
		);
	}

	/**
	 * Stores the parsed rows. Throws when the store refuses.
	 *
	 * @param string $id      Job id.
	 * @param array  $rows    Rows.
	 * @param int    $expires Expiry timestamp.
	 * @return void
	 * @throws RuntimeException
	 */
	private static function save_rows( string $id, array $rows, int $expires ): void {
		$key = self::ROWS_PREFIX . $id;
		if ( ! set_transient( $key, $rows, max( 1, $expires - time() ) ) && get_transient( $key ) !== $rows ) {
			throw new RuntimeException( 'save_failed' );
		}
	}

	/**
	 * Stores a job until its own expiry. Checks the result: a refused write throws (set_transient returns false also when
	 * the value is unchanged, so the stored value is compared).
	 *
	 * @param string $id  Job id.
	 * @param array  $job Job.
	 * @return void
	 * @throws RuntimeException
	 */
	private static function save_job( string $id, array $job ): void {
		$key = self::JOB_PREFIX . $id;
		if ( ! set_transient( $key, $job, max( 1, (int) $job['expires'] - time() ) ) && get_transient( $key ) !== $job ) {
			throw new RuntimeException( 'save_failed' );
		}
	}

	/**
	 * Saves a job on a failure path, ignoring a second failure.
	 *
	 * @param string $id  Job id.
	 * @param array  $job Job.
	 * @return void
	 */
	private static function save_quietly( string $id, array $job ): void {
		try {
			self::save_job( $id, $job );
		} catch ( Throwable $e ) {
			unset( $e );
		}
	}

	/**
	 * Deletes a job and its rows.
	 *
	 * @param string $id Job id.
	 * @return void
	 */
	private static function delete_all( string $id ): void {
		delete_transient( self::JOB_PREFIX . $id );
		delete_transient( self::ROWS_PREFIX . $id );
	}

	/* ------------------------------------------------------------------ helpers */

	/**
	 * Admin page for the step a job is at.
	 *
	 * @param string $id    Job id.
	 * @param string $stage Stage.
	 * @return string URL.
	 */
	private static function stage_url( string $id, string $stage ): string {
		switch ( $stage ) {
			case 'uploaded':
				return self::import_url( 'import_map', $id );
			case 'mapped':
				return self::import_url( 'import_preview', $id );
			case 'running':
				return self::import_url( 'import_progress', $id );
			case 'done':
			case 'failed':
				return self::import_url( 'import_report', $id );
			default:
				return self::leads_url( array( 'action' => 'import' ) );
		}
	}

	/**
	 * Redirects to the page for the job's stage (used for out-of-order GET requests). Exits.
	 *
	 * @param string $id    Job id.
	 * @param string $stage Stage.
	 * @return void
	 */
	private static function go( string $id, string $stage ): void {
		wp_safe_redirect( self::stage_url( $id, $stage ) );
		exit;
	}

	/**
	 * A POST or download that the job's stage does not allow: a notice, then the page for the stage. Exits.
	 *
	 * @param string $id      Job id.
	 * @param string $stage   Stage.
	 * @param string $message Optional message (defaults by stage).
	 * @return void
	 */
	private static function refuse( string $id, string $stage, string $message = '' ): void {
		if ( '' === $message ) {
			$message = 'running' === $stage
				? __( 'This import is running. Its mapping cannot be changed now. Wait for the report.', 'ttl-booking' )
				: __( 'This import has already finished. Upload the file again to import it again.', 'ttl-booking' );
		}
		self::set_notice( 'error', $message );
		wp_safe_redirect( self::stage_url( $id, $stage ) );
		exit;
	}

	/**
	 * 404 for a missing, expired, or another user's import. Exits.
	 *
	 * @return void
	 */
	private static function not_found(): void {
		wp_die(
			'<p>' . esc_html__( 'This import was not found, has expired, or belongs to another account.', 'ttl-booking' ) . '</p>'
			. '<p><a href="' . esc_url( self::leads_url( array( 'action' => 'import' ) ) ) . '">' . esc_html__( 'Upload the file again', 'ttl-booking' ) . '</a></p>',
			esc_html__( 'Import not found', 'ttl-booking' ),
			array( 'response' => 404 )
		);
	}

	/**
	 * Upload failure: a notice on the upload screen. Exits.
	 *
	 * @param string $message Text.
	 * @return void
	 */
	private static function fail_upload( string $message ): void {
		self::set_notice( 'error', $message );
		wp_safe_redirect( self::leads_url( array( 'action' => 'import' ) ) );
		exit;
	}

	/**
	 * Sends a CSV download and stops.
	 *
	 * @param string $csv      Body.
	 * @param string $filename File name.
	 * @return void
	 */
	private static function send_csv( string $csv, string $filename ): void {
		nocache_headers();
		header( 'Content-Type: text/csv; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename="' . $filename . '"' );
		header( 'Content-Length: ' . strlen( $csv ) );
		echo $csv; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- CSV body, sent as a download.
		exit;
	}

	/**
	 * Stops anyone without manage_options.
	 *
	 * @return void
	 */
	private static function guard(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to manage leads.', 'ttl-booking' ), 403 );
		}
	}

	/**
	 * @param string $field Field name.
	 * @return string
	 */
	private static function field_label( string $field ): string {
		$labels = array(
			'email'          => __( 'Email (required)', 'ttl-booking' ),
			'name'           => __( 'Name', 'ttl-booking' ),
			'first_name'     => __( 'First name (used when there is no name column)', 'ttl-booking' ),
			'last_name'      => __( 'Last name (used when there is no name column)', 'ttl-booking' ),
			'company'        => __( 'Company', 'ttl-booking' ),
			'website'        => __( 'Website', 'ttl-booking' ),
			'phone'          => __( 'Phone', 'ttl-booking' ),
			'status'         => __( 'Status', 'ttl-booking' ),
			'tags'           => __( 'Tags (separated by comma, semicolon or |)', 'ttl-booking' ),
			'value'          => __( 'Deal value', 'ttl-booking' ),
			'next_follow_up' => __( 'Next follow-up date', 'ttl-booking' ),
			'note'           => __( 'Note (added to the timeline)', 'ttl-booking' ),
			'source'         => __( 'Lead source (shown as "Ref tag")', 'ttl-booking' ),
			'utm_source'     => __( 'utm_source', 'ttl-booking' ),
			'utm_medium'     => __( 'utm_medium', 'ttl-booking' ),
			'utm_campaign'   => __( 'utm_campaign', 'ttl-booking' ),
			'utm_term'       => __( 'utm_term', 'ttl-booking' ),
			'utm_content'    => __( 'utm_content', 'ttl-booking' ),
		);
		return $labels[ $field ] ?? $field;
	}

	/**
	 * URL of an import step.
	 *
	 * @param string $step import_map, import_preview, import_progress or import_report.
	 * @param string $id   Job id.
	 * @return string
	 */
	private static function import_url( string $step, string $id ): string {
		return self::leads_url( array( 'action' => $step, 'job' => $id ) );
	}

	/**
	 * @param array<string,string> $args Query arguments.
	 * @return string
	 */
	private static function leads_url( array $args ): string {
		return add_query_arg( array_merge( array( 'page' => self::PAGE ), $args ), admin_url( 'admin.php' ) );
	}

	/**
	 * Stores a notice for the next import screen.
	 *
	 * @param string $type    success or error.
	 * @param string $message Text.
	 * @return void
	 */
	private static function set_notice( string $type, string $message ): void {
		set_transient( self::NOTICE . get_current_user_id(), array( 'type' => $type, 'text' => $message ), 120 );
	}

	/**
	 * Shows and clears the notice for this user.
	 *
	 * @return bool True when a notice was shown.
	 */
	private static function flash(): bool {
		$key    = self::NOTICE . get_current_user_id();
		$notice = get_transient( $key );
		if ( ! is_array( $notice ) || ! isset( $notice['type'], $notice['text'] ) ) {
			return false;
		}
		delete_transient( $key );
		self::notice_html( (string) $notice['type'], (string) $notice['text'] );
		return true;
	}

	/**
	 * @param string $type success or error.
	 * @param string $text Text (escaped here).
	 * @return void
	 */
	private static function notice_html( string $type, string $text ): void {
		$class = 'error' === $type ? 'notice-error' : 'notice-success';
		echo '<div class="notice ' . esc_attr( $class ) . ' is-dismissible"><p>' . esc_html( $text ) . '</p></div>';
	}

	/**
	 * Single query-string value, unslashed, as text.
	 *
	 * @param string $key Parameter name.
	 * @return string
	 */
	private static function query_text( string $key ): string {
		return isset( $_GET[ $key ] ) && is_string( $_GET[ $key ] ) ? trim( wp_unslash( $_GET[ $key ] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only filters.
	}

	/**
	 * Single POST value, unslashed, as text.
	 *
	 * @param string $key Field name.
	 * @return string
	 */
	private static function post_text( string $key ): string {
		return isset( $_POST[ $key ] ) && is_string( $_POST[ $key ] ) ? trim( wp_unslash( $_POST[ $key ] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked by check_admin_referer in each handler.
	}
}
