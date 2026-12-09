<?php
/**
 * Forms screens in wp-admin: list (activate, duplicate, delete), create and edit with the field editor, submissions with
 * CSV export. Every action checks manage_options and a nonce. Output is escaped.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Forms admin pages and their admin-post handlers.
 */
final class TTLB_Admin_Forms {

	/** Page slug of the Forms screen. */
	const PAGE = 'ttlb-forms';

	/** Rows per page on the submissions screen. */
	const PER_PAGE = 50;

	/** Transient prefix for one-time notices (per user). */
	const NOTICE = 'ttlb_forms_notice_';

	/** Transient prefix for the submitted (rejected) form, shown again after a validation error. */
	const DRAFT = 'ttlb_forms_draft_';

	/** Script for the field editor. */
	const EDITOR_JS = 'assets/admin/forms-editor.js';

	/**
	 * Hooks. Called once from includes/forms/module.php.
	 *
	 * @return void
	 */
	public static function init(): void {
		add_action( 'ttlb_admin_menu', array( __CLASS__, 'register_menu' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'enqueue' ) );
		add_action( 'admin_post_ttlb_forms_save', array( __CLASS__, 'handle_save' ) );
		add_action( 'admin_post_ttlb_forms_duplicate', array( __CLASS__, 'handle_duplicate' ) );
		add_action( 'admin_post_ttlb_forms_delete', array( __CLASS__, 'handle_delete' ) );
		add_action( 'admin_post_ttlb_forms_toggle', array( __CLASS__, 'handle_toggle' ) );
		add_action( 'admin_post_ttlb_forms_export', array( __CLASS__, 'handle_export' ) );
	}

	/**
	 * Adds the Forms submenu under TTL Booking.
	 *
	 * @param string $parent Parent slug.
	 * @return void
	 */
	public static function register_menu( string $parent ): void {
		add_submenu_page(
			$parent,
			__( 'Forms', 'ttl-booking' ),
			__( 'Forms', 'ttl-booking' ),
			'manage_options',
			self::PAGE,
			array( __CLASS__, 'render' )
		);
	}

	/**
	 * Loads the field editor script on the form editor screen only.
	 *
	 * @param string $hook Admin page hook (unused).
	 * @return void
	 */
	public static function enqueue( string $hook ): void {
		unset( $hook );
		if ( self::query_text( 'page' ) !== self::PAGE || ! in_array( self::query_text( 'action' ), array( 'new', 'edit' ), true ) ) {
			return;
		}
		wp_enqueue_script( 'ttlb-forms-editor', plugins_url( self::EDITOR_JS, TTLB_FILE ), array(), TTLB_VERSION, true );
	}

	/**
	 * Router for the Forms page: list, new, edit or submissions.
	 *
	 * @return void
	 */
	public static function render(): void {
		self::guard();
		$action = self::query_text( 'action' );
		$id     = self::query_text( 'id' );
		try {
			if ( 'new' === $action ) {
				self::render_form( null );
			} elseif ( 'edit' === $action && '' !== $id ) {
				self::render_form( TTLB_Forms::get( $id ) );
			} elseif ( 'submissions' === $action && '' !== $id ) {
				self::render_submissions( $id );
			} else {
				self::render_list();
			}
		} catch ( TTLB_Api_Error $e ) {
			echo '<div class="wrap"><h1>' . esc_html__( 'Forms', 'ttl-booking' ) . '</h1>';
			self::notice_html( 'error', $e->getMessage() );
			echo '<p><a href="' . esc_url( self::url( array() ) ) . '">' . esc_html__( 'Back to forms', 'ttl-booking' ) . '</a></p></div>';
		}
	}

	/**
	 * Form list.
	 *
	 * @return void
	 */
	private static function render_list(): void {
		$forms = TTLB_Forms::list();
		echo '<div class="wrap"><h1 class="wp-heading-inline">' . esc_html__( 'Forms', 'ttl-booking' ) . '</h1>';
		echo ' <a class="page-title-action" href="' . esc_url( self::url( array( 'action' => 'new' ) ) ) . '">' . esc_html__( 'Add form', 'ttl-booking' ) . '</a>';
		echo '<hr class="wp-header-end">';
		echo '<p>' . esc_html__( 'Forms are shown on the website at /f/ followed by the link name (slug).', 'ttl-booking' ) . '</p>';
		self::flash();
		echo '<table class="widefat striped"><thead><tr>';
		foreach ( array( 'Title', 'Link name', 'Status', 'Fields', 'Submissions', 'Last submission', 'Updated', 'Actions' ) as $head ) {
			echo '<th scope="col">' . esc_html__( $head, 'ttl-booking' ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		if ( array() === $forms ) {
			echo '<tr><td colspan="8">' . esc_html__( 'No forms yet.', 'ttl-booking' ) . '</td></tr>';
		}
		foreach ( $forms as $form ) {
			$id = (string) $form['id'];
			echo '<tr>';
			echo '<td><a href="' . esc_url( self::url( array( 'action' => 'edit', 'id' => $id ) ) ) . '">' . esc_html( (string) $form['title'] ) . '</a></td>';
			echo '<td><code>' . esc_html( (string) $form['slug'] ) . '</code></td>';
			echo '<td>' . esc_html( $form['active'] ? __( 'Active', 'ttl-booking' ) : __( 'Inactive', 'ttl-booking' ) ) . '</td>';
			echo '<td>' . (int) count( $form['fields'] ) . '</td>';
			echo '<td>' . (int) $form['submissionCount'] . '</td>';
			echo '<td>' . esc_html( null === $form['lastSubmissionAt'] ? '' : str_replace( array( 'T', 'Z' ), array( ' ', ' UTC' ), substr( (string) $form['lastSubmissionAt'], 0, 19 ) ) ) . '</td>';
			echo '<td>' . esc_html( str_replace( array( 'T', 'Z' ), array( ' ', ' UTC' ), substr( (string) $form['updatedAt'], 0, 19 ) ) ) . '</td>';
			echo '<td>';
			echo '<a href="' . esc_url( self::url( array( 'action' => 'submissions', 'id' => $id ) ) ) . '">' . esc_html__( 'Submissions', 'ttl-booking' ) . '</a> | ';
			echo '<a href="' . esc_url( self::url( array( 'action' => 'edit', 'id' => $id ) ) ) . '">' . esc_html__( 'Edit', 'ttl-booking' ) . '</a>';
			self::row_button( 'ttlb_forms_toggle', $id, $form['active'] ? __( 'Deactivate', 'ttl-booking' ) : __( 'Activate', 'ttl-booking' ), 'ttlb_forms_toggle_' . $id );
			self::row_button( 'ttlb_forms_duplicate', $id, __( 'Duplicate', 'ttl-booking' ), 'ttlb_forms_duplicate_' . $id );
			self::row_button( 'ttlb_forms_delete', $id, __( 'Delete', 'ttl-booking' ), 'ttlb_forms_delete_' . $id );
			echo '</td></tr>';
		}
		echo '</tbody></table></div>';
	}

	/**
	 * A small POST form with one button, for an action on one form.
	 *
	 * @param string $action Admin-post action.
	 * @param string $id     Form id.
	 * @param string $label  Button text.
	 * @param string $nonce  Nonce action.
	 * @return void
	 */
	private static function row_button( string $action, string $id, string $label, string $nonce ): void {
		echo ' <form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline">';
		echo '<input type="hidden" name="action" value="' . esc_attr( $action ) . '">';
		echo '<input type="hidden" name="form_id" value="' . esc_attr( $id ) . '">';
		wp_nonce_field( $nonce );
		echo '<button type="submit" class="button-link">' . esc_html( $label ) . '</button></form>';
	}

	/**
	 * Create or edit form, with the field editor.
	 *
	 * @param array<string,mixed>|null $form Stored form, or null to add one.
	 * @return void
	 */
	private static function render_form( ?array $form ): void {
		$is_new = null === $form;
		$draft  = self::take_draft();
		$data   = null !== $draft ? $draft : self::shape_form( $form );
		echo '<div class="wrap"><h1>' . esc_html( $is_new ? __( 'Add form', 'ttl-booking' ) : __( 'Edit form', 'ttl-booking' ) ) . '</h1>';
		self::flash();
		if ( ! $is_new ) {
			echo '<p>' . esc_html__( 'Public link:', 'ttl-booking' ) . ' <code>/f/' . esc_html( (string) $form['slug'] ) . '/</code></p>';
		}
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" class="ttlb-form-editor">';
		echo '<input type="hidden" name="action" value="ttlb_forms_save">';
		echo '<input type="hidden" name="form_id" value="' . esc_attr( $is_new ? '' : (string) $form['id'] ) . '">';
		wp_nonce_field( 'ttlb_forms_save' );
		echo '<table class="form-table" role="presentation"><tbody>';
		if ( $is_new ) {
			self::text_row( 'slug', __( 'Link name (slug)', 'ttl-booking' ), (string) $data['slug'], 60, 'lowercase letters, numbers and hyphens. Cannot be changed later.' );
		} else {
			echo '<tr><th scope="row">' . esc_html__( 'Link name (slug)', 'ttl-booking' ) . '</th><td><code>' . esc_html( (string) $data['slug'] ) . '</code> <span class="description">' . esc_html__( 'Cannot be changed after the form is created.', 'ttl-booking' ) . '</span></td></tr>';
		}
		self::text_row( 'title', __( 'Title', 'ttl-booking' ), (string) $data['title'], 120, '' );
		self::textarea_row( 'description', __( 'Description (shown above the form)', 'ttl-booking' ), (string) $data['description'], 500 );
		self::text_row( 'submitLabel', __( 'Button label', 'ttl-booking' ), (string) $data['submitLabel'], 40, '' );
		self::text_row( 'successMessage', __( 'Success message', 'ttl-booking' ), (string) $data['successMessage'], 300, '' );
		self::text_row( 'redirectUrl', __( 'Redirect after submit (optional)', 'ttl-booking' ), (string) $data['redirectUrl'], 500, 'An https address, or a path on this site such as /thank-you/.' );
		self::check_row( 'notifyOwner', __( 'Email the owner for each submission', 'ttl-booking' ), (bool) $data['notifyOwner'] );
		self::check_row( 'active', __( 'Active (visitors can submit)', 'ttl-booking' ), (bool) $data['active'] );
		self::check_row( 'autoReply', __( 'Send an auto-reply to the visitor (needs an email field)', 'ttl-booking' ), (bool) $data['autoReply']['enabled'] );
		self::text_row( 'autoReplySubject', __( 'Auto-reply subject', 'ttl-booking' ), (string) $data['autoReply']['subject'], 150, '' );
		self::textarea_row( 'autoReplyBody', __( 'Auto-reply message (plain text)', 'ttl-booking' ), (string) $data['autoReply']['body'], 5000 );
		echo '</tbody></table>';

		echo '<h2>' . esc_html__( 'Fields', 'ttl-booking' ) . '</h2>';
		echo '<p class="description">' . esc_html__( 'Up to 20 fields. Exactly one email field when the form is active. Field order is the order shown on the form.', 'ttl-booking' ) . '</p>';
		echo '<div id="ttlb-fields" data-max="' . (int) TTLB_Form_Model::MAX_FIELDS . '">';
		$index = 0;
		foreach ( $data['fields'] as $field ) {
			self::field_row_html( $index, $field );
			++$index;
		}
		echo '</div>';
		echo '<p><button type="button" class="button" id="ttlb-add-field">' . esc_html__( 'Add field', 'ttl-booking' ) . '</button></p>';
		echo '<template id="ttlb-field-template">';
		self::field_row_html( 0, array( 'id' => '', 'type' => 'text', 'label' => '', 'required' => false, 'placeholder' => '', 'options' => '', 'maxLength' => '' ), '__INDEX__' );
		echo '</template>';

		submit_button( $is_new ? __( 'Add form', 'ttl-booking' ) : __( 'Save form', 'ttl-booking' ) );
		echo '</form>';
		echo '<p><a href="' . esc_url( self::url( array() ) ) . '">' . esc_html__( 'Back to forms', 'ttl-booking' ) . '</a></p></div>';
	}

	/**
	 * One field row. $index is the array index in the form (or __INDEX__ in the template).
	 *
	 * @param int|string           $index Index.
	 * @param array<string,mixed>  $field Field values (options as a list or a newline string).
	 * @param string|null          $token Replaces the index in the template.
	 * @return void
	 */
	private static function field_row_html( $index, array $field, ?string $token = null ): void {
		$p = 'fields[' . ( null === $token ? (string) $index : $token ) . ']';
		$options = is_array( $field['options'] ?? null ) ? implode( "\n", $field['options'] ) : (string) ( $field['options'] ?? '' );
		echo '<div class="ttlb-field-row card" style="padding:8px 12px;margin:8px 0;max-width:760px;">';
		echo '<input type="hidden" name="' . esc_attr( $p ) . '[id]" value="' . esc_attr( (string) ( $field['id'] ?? '' ) ) . '">';
		echo '<p><label>' . esc_html__( 'Type', 'ttl-booking' ) . ' <select name="' . esc_attr( $p ) . '[type]">';
		$labels = array(
			'text'     => __( 'Text', 'ttl-booking' ),
			'email'    => __( 'Email', 'ttl-booking' ),
			'phone'    => __( 'Phone', 'ttl-booking' ),
			'textarea' => __( 'Long text', 'ttl-booking' ),
			'select'   => __( 'Dropdown', 'ttl-booking' ),
			'checkbox' => __( 'Checkbox', 'ttl-booking' ),
			'number'   => __( 'Number', 'ttl-booking' ),
			'date'     => __( 'Date', 'ttl-booking' ),
		);
		foreach ( TTLB_Form_Model::FIELD_TYPES as $type ) {
			echo '<option value="' . esc_attr( $type ) . '"' . selected( (string) ( $field['type'] ?? 'text' ), $type, false ) . '>' . esc_html( $labels[ $type ] ) . '</option>';
		}
		echo '</select></label> ';
		echo '<label>' . esc_html__( 'Label', 'ttl-booking' ) . ' <input type="text" name="' . esc_attr( $p ) . '[label]" value="' . esc_attr( (string) ( $field['label'] ?? '' ) ) . '" maxlength="120" class="regular-text"></label> ';
		echo '<label><input type="checkbox" name="' . esc_attr( $p ) . '[required]" value="1"' . checked( ! empty( $field['required'] ), true, false ) . '> ' . esc_html__( 'Required', 'ttl-booking' ) . '</label></p>';
		echo '<p><label>' . esc_html__( 'Placeholder', 'ttl-booking' ) . ' <input type="text" name="' . esc_attr( $p ) . '[placeholder]" value="' . esc_attr( (string) ( $field['placeholder'] ?? '' ) ) . '" maxlength="120"></label> ';
		echo '<label>' . esc_html__( 'Maximum length', 'ttl-booking' ) . ' <input type="number" name="' . esc_attr( $p ) . '[maxLength]" value="' . esc_attr( (string) ( $field['maxLength'] ?? '' ) ) . '" min="1" max="2000" style="width:6em"></label></p>';
		echo '<p><label>' . esc_html__( 'Dropdown options (one per line)', 'ttl-booking' ) . '<br><textarea name="' . esc_attr( $p ) . '[options]" rows="3" class="large-text">' . esc_textarea( $options ) . '</textarea></label></p>';
		echo '<p><button type="button" class="button ttlb-field-up">' . esc_html__( 'Move up', 'ttl-booking' ) . '</button> ';
		echo '<button type="button" class="button ttlb-field-down">' . esc_html__( 'Move down', 'ttl-booking' ) . '</button> ';
		echo '<button type="button" class="button-link-delete ttlb-field-remove">' . esc_html__( 'Remove field', 'ttl-booking' ) . '</button></p>';
		echo '</div>';
	}

	/**
	 * Submissions of a form, paged, with the CSV link.
	 *
	 * @param string $id Form id.
	 * @return void
	 */
	private static function render_submissions( string $id ): void {
		$paged  = max( 1, (int) self::query_text( 'paged' ) );
		$offset = ( $paged - 1 ) * self::PER_PAGE;
		$result = TTLB_Forms::submissions( $id, $offset, self::PER_PAGE );
		$form   = $result['form'];
		echo '<div class="wrap"><h1>' . esc_html( (string) $form['title'] ) . ' &mdash; ' . esc_html__( 'Submissions', 'ttl-booking' ) . '</h1>';
		self::flash();
		echo '<p>' . esc_html__( 'Total', 'ttl-booking' ) . ': <strong>' . (int) $result['total'] . '</strong> ';
		echo '<a class="button" href="' . esc_url( self::export_url( $id ) ) . '">' . esc_html__( 'Export CSV', 'ttl-booking' ) . '</a> ';
		echo '<a href="' . esc_url( self::url( array() ) ) . '">' . esc_html__( 'Back to forms', 'ttl-booking' ) . '</a></p>';
		echo '<table class="widefat striped"><thead><tr><th scope="col">' . esc_html__( 'Submitted', 'ttl-booking' ) . '</th><th scope="col">' . esc_html__( 'Answers', 'ttl-booking' ) . '</th><th scope="col">' . esc_html__( 'Lead', 'ttl-booking' ) . '</th></tr></thead><tbody>';
		if ( array() === $result['submissions'] ) {
			echo '<tr><td colspan="3">' . esc_html__( 'No submissions yet.', 'ttl-booking' ) . '</td></tr>';
		}
		foreach ( $result['submissions'] as $sub ) {
			echo '<tr><td>' . esc_html( str_replace( array( 'T', 'Z' ), array( ' ', ' UTC' ), substr( (string) $sub['at'], 0, 19 ) ) ) . '</td><td>';
			foreach ( $form['fields'] as $field ) {
				$shown = TTLB_Form_Model::display_value( $field, $sub['values'][ $field['id'] ] ?? null );
				if ( '' !== $shown ) {
					echo '<div><strong>' . esc_html( (string) $field['label'] ) . ':</strong> ' . esc_html( $shown ) . '</div>';
				}
			}
			echo '</td><td>';
			if ( null !== $sub['leadId'] ) {
				echo '<a href="' . esc_url( add_query_arg( array( 'page' => TTLB_Admin_Crm::PAGE, 'action' => 'view', 'id' => $sub['leadId'] ), admin_url( 'admin.php' ) ) ) . '">' . esc_html__( 'Open lead', 'ttl-booking' ) . '</a>';
			}
			echo '</td></tr>';
		}
		echo '</tbody></table>';
		$last = (int) ceil( max( 1, (int) $result['total'] ) / self::PER_PAGE );
		if ( $last > 1 ) {
			echo '<p>';
			if ( $paged > 1 ) {
				echo '<a href="' . esc_url( self::url( array( 'action' => 'submissions', 'id' => $id, 'paged' => (string) ( $paged - 1 ) ) ) ) . '">' . esc_html__( 'Newer', 'ttl-booking' ) . '</a> ';
			}
			echo esc_html( sprintf( /* translators: 1: page, 2: total pages */ __( 'Page %1$d of %2$d', 'ttl-booking' ), $paged, $last ) );
			if ( $paged < $last ) {
				echo ' <a href="' . esc_url( self::url( array( 'action' => 'submissions', 'id' => $id, 'paged' => (string) ( $paged + 1 ) ) ) ) . '">' . esc_html__( 'Older', 'ttl-booking' ) . '</a>';
			}
			echo '</p>';
		}
		echo '</div>';
	}

	/* ------------------------------------------------------------------ actions */

	/**
	 * admin-post: create (no form_id) or update a form from the editor.
	 *
	 * @return void
	 */
	public static function handle_save(): void {
		self::guard();
		check_admin_referer( 'ttlb_forms_save' );
		$id    = self::post_text( 'form_id' );
		$input = self::input_from_post( '' === $id );
		try {
			$form = '' === $id ? TTLB_Forms::create( $input ) : TTLB_Forms::update( $id, $input );
			self::set_notice( 'success', '' === $id ? __( 'Form added.', 'ttl-booking' ) : __( 'Form saved.', 'ttl-booking' ) );
			wp_safe_redirect( self::url( array( 'action' => 'edit', 'id' => $form['id'] ) ) );
			exit;
		} catch ( TTLB_Api_Error $e ) {
			set_transient( self::DRAFT . get_current_user_id(), self::draft_from_post(), 300 );
			self::set_notice( 'error', $e->getMessage() );
			$target = '' === $id ? array( 'action' => 'new' ) : array( 'action' => 'edit', 'id' => $id );
			wp_safe_redirect( self::url( $target ) );
			exit;
		}
	}

	/**
	 * admin-post: duplicate (inactive copy, no submissions).
	 *
	 * @return void
	 */
	public static function handle_duplicate(): void {
		self::guard();
		$id = self::post_text( 'form_id' );
		check_admin_referer( 'ttlb_forms_duplicate_' . $id );
		try {
			$copy = TTLB_Forms::duplicate( $id );
			self::set_notice( 'success', __( 'Copy made (inactive). Edit it, then activate it.', 'ttl-booking' ) );
			wp_safe_redirect( self::url( array( 'action' => 'edit', 'id' => $copy['id'] ) ) );
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'error', $e->getMessage() );
			wp_safe_redirect( self::url( array() ) );
		}
		exit;
	}

	/**
	 * admin-post: delete a form and its submissions (leads stay).
	 *
	 * @return void
	 */
	public static function handle_delete(): void {
		self::guard();
		$id = self::post_text( 'form_id' );
		check_admin_referer( 'ttlb_forms_delete_' . $id );
		try {
			TTLB_Forms::delete( $id );
			self::set_notice( 'success', __( 'Form deleted. Its submissions are gone; the leads stay in the CRM.', 'ttl-booking' ) );
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'error', $e->getMessage() );
		}
		wp_safe_redirect( self::url( array() ) );
		exit;
	}

	/**
	 * admin-post: activate or deactivate. Activation runs the full rules (one email field), as a save does.
	 *
	 * @return void
	 */
	public static function handle_toggle(): void {
		self::guard();
		$id = self::post_text( 'form_id' );
		check_admin_referer( 'ttlb_forms_toggle_' . $id );
		try {
			$form  = TTLB_Forms::get( $id );
			$input = self::shape_to_input( $form );
			$input['active'] = ! $form['active'];
			TTLB_Forms::update( $id, $input );
			self::set_notice( 'success', $input['active'] ? __( 'Form is active.', 'ttl-booking' ) : __( 'Form is inactive.', 'ttl-booking' ) );
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'error', $e->getMessage() );
		}
		wp_safe_redirect( self::url( array() ) );
		exit;
	}

	/**
	 * admin-post: CSV of a form's submissions. Nonce in the link.
	 *
	 * @return void
	 */
	public static function handle_export(): void {
		self::guard();
		$id = self::query_text( 'form_id' );
		check_admin_referer( 'ttlb_forms_export_' . $id );
		try {
			$export = TTLB_Forms::submissions_csv( $id );
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'error', $e->getMessage() );
			wp_safe_redirect( self::url( array() ) );
			exit;
		}
		nocache_headers();
		header( 'Content-Type: text/csv; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename="' . sanitize_file_name( $export['filename'] ) . '"' );
		header( 'Content-Length: ' . strlen( $export['csv'] ) );
		echo $export['csv']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- CSV body, sent as a download.
		exit;
	}

	/* ------------------------------------------------------------------ input mapping */

	/**
	 * Definition input from the editor post. Blank field rows (nothing typed, no id) are dropped.
	 *
	 * @param bool $with_slug Read the slug (new forms only).
	 * @return array<string,mixed>
	 */
	private static function input_from_post( bool $with_slug ): array {
		$fields = array();
		$posted = isset( $_POST['fields'] ) && is_array( $_POST['fields'] ) ? wp_unslash( $_POST['fields'] ) : array(); // phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked by check_admin_referer.
		foreach ( $posted as $row ) {
			if ( ! is_array( $row ) ) {
				continue;
			}
			$row = array_map( static fn( $v ) => is_string( $v ) ? $v : '', $row );
			if ( '' === trim( $row['label'] ?? '' ) && '' === trim( $row['id'] ?? '' ) && '' === trim( $row['options'] ?? '' ) && '' === trim( $row['placeholder'] ?? '' ) ) {
				continue;
			}
			$fields[] = array(
				'id'          => $row['id'] ?? '',
				'type'        => $row['type'] ?? '',
				'label'       => $row['label'] ?? '',
				'required'    => isset( $row['required'] ) && '1' === $row['required'],
				'placeholder' => $row['placeholder'] ?? '',
				'options'     => $row['options'] ?? '',
				'maxLength'   => $row['maxLength'] ?? '',
			);
		}
		$input = array(
			'title'          => self::post_text( 'title' ),
			'description'    => self::post_text( 'description' ),
			'submitLabel'    => self::post_text( 'submitLabel' ),
			'successMessage' => self::post_text( 'successMessage' ),
			'redirectUrl'    => self::post_text( 'redirectUrl' ),
			'notifyOwner'    => self::post_flag( 'notifyOwner' ),
			'active'         => self::post_flag( 'active' ),
			'autoReply'      => array(
				'enabled' => self::post_flag( 'autoReply' ),
				'subject' => self::post_text( 'autoReplySubject' ),
				'body'    => self::post_text( 'autoReplyBody' ),
			),
			'fields'         => $fields,
		);
		if ( $with_slug ) {
			$input['slug'] = self::post_text( 'slug' );
		}
		return $input;
	}

	/**
	 * Stored form to editor values.
	 *
	 * @param array<string,mixed>|null $form Stored form.
	 * @return array<string,mixed>
	 */
	private static function shape_form( ?array $form ): array {
		if ( null === $form ) {
			return array(
				'slug'           => '',
				'title'          => '',
				'description'    => '',
				'submitLabel'    => TTLB_Form_Model::DEFAULT_SUBMIT,
				'successMessage' => TTLB_Form_Model::DEFAULT_SUCCESS,
				'redirectUrl'    => '',
				'notifyOwner'    => true,
				'active'         => true,
				'autoReply'      => array( 'enabled' => false, 'subject' => '', 'body' => '' ),
				'fields'         => array(
					array( 'id' => '', 'type' => 'text', 'label' => '', 'required' => false, 'placeholder' => '', 'options' => array(), 'maxLength' => '' ),
					array( 'id' => '', 'type' => 'email', 'label' => 'Email', 'required' => true, 'placeholder' => '', 'options' => array(), 'maxLength' => '' ),
				),
			);
		}
		return array(
			'slug'           => $form['slug'],
			'title'          => $form['title'],
			'description'    => $form['description'],
			'submitLabel'    => $form['submitLabel'],
			'successMessage' => $form['successMessage'],
			'redirectUrl'    => $form['redirectUrl'] ?? '',
			'notifyOwner'    => $form['notifyOwner'],
			'active'         => $form['active'],
			'autoReply'      => $form['autoReply'],
			'fields'         => $form['fields'],
		);
	}

	/**
	 * Stored form to a definition input (for activate and deactivate).
	 *
	 * @param array<string,mixed> $form Stored form.
	 * @return array<string,mixed>
	 */
	private static function shape_to_input( array $form ): array {
		return array(
			'title'          => $form['title'],
			'description'    => $form['description'],
			'submitLabel'    => $form['submitLabel'],
			'successMessage' => $form['successMessage'],
			'redirectUrl'    => (string) ( $form['redirectUrl'] ?? '' ),
			'notifyOwner'    => $form['notifyOwner'],
			'active'         => $form['active'],
			'autoReply'      => $form['autoReply'],
			'fields'         => $form['fields'],
		);
	}

	/**
	 * The posted editor values, kept for one visit so a rejected form can be shown again.
	 *
	 * @return array<string,mixed>
	 */
	private static function draft_from_post(): array {
		return self::input_from_post( true );
	}

	/**
	 * Returns and clears the draft of this user, shaped for the editor, or null.
	 *
	 * @return array<string,mixed>|null
	 */
	private static function take_draft(): ?array {
		$key   = self::DRAFT . get_current_user_id();
		$draft = get_transient( $key );
		if ( ! is_array( $draft ) ) {
			return null;
		}
		delete_transient( $key );
		return array(
			'slug'           => (string) ( $draft['slug'] ?? '' ),
			'title'          => (string) ( $draft['title'] ?? '' ),
			'description'    => (string) ( $draft['description'] ?? '' ),
			'submitLabel'    => (string) ( $draft['submitLabel'] ?? '' ),
			'successMessage' => (string) ( $draft['successMessage'] ?? '' ),
			'redirectUrl'    => (string) ( $draft['redirectUrl'] ?? '' ),
			'notifyOwner'    => (bool) ( $draft['notifyOwner'] ?? false ),
			'active'         => (bool) ( $draft['active'] ?? false ),
			'autoReply'      => array(
				'enabled' => (bool) ( $draft['autoReply']['enabled'] ?? false ),
				'subject' => (string) ( $draft['autoReply']['subject'] ?? '' ),
				'body'    => (string) ( $draft['autoReply']['body'] ?? '' ),
			),
			'fields'         => array_values( is_array( $draft['fields'] ?? null ) ? $draft['fields'] : array() ),
		);
	}

	/* ------------------------------------------------------------------ helpers */

	/**
	 * Stops anyone without manage_options.
	 *
	 * @return void
	 */
	private static function guard(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to manage forms.', 'ttl-booking' ), 403 );
		}
	}

	/**
	 * @param string $key Field name.
	 * @param string $label Label.
	 * @param string $value Value.
	 * @param int    $max   maxlength.
	 * @param string $help  Help text (may be empty).
	 * @return void
	 */
	private static function text_row( string $key, string $label, string $value, int $max, string $help ): void {
		$id = 'ttlb-form-' . strtolower( $key );
		echo '<tr><th scope="row"><label for="' . esc_attr( $id ) . '">' . esc_html( $label ) . '</label></th><td>';
		echo '<input type="text" class="regular-text" id="' . esc_attr( $id ) . '" name="' . esc_attr( $key ) . '" value="' . esc_attr( $value ) . '" maxlength="' . (int) $max . '">';
		if ( '' !== $help ) {
			echo ' <span class="description">' . esc_html( $help ) . '</span>';
		}
		echo '</td></tr>';
	}

	/**
	 * @param string $key   Field name.
	 * @param string $label Label.
	 * @param string $value Value.
	 * @param int    $max   maxlength.
	 * @return void
	 */
	private static function textarea_row( string $key, string $label, string $value, int $max ): void {
		$id = 'ttlb-form-' . strtolower( $key );
		echo '<tr><th scope="row"><label for="' . esc_attr( $id ) . '">' . esc_html( $label ) . '</label></th><td>';
		echo '<textarea class="large-text" rows="3" id="' . esc_attr( $id ) . '" name="' . esc_attr( $key ) . '" maxlength="' . (int) $max . '">' . esc_textarea( $value ) . '</textarea></td></tr>';
	}

	/**
	 * @param string $key     Field name.
	 * @param string $label   Label.
	 * @param bool   $checked Checked state.
	 * @return void
	 */
	private static function check_row( string $key, string $label, bool $checked ): void {
		echo '<tr><th scope="row">' . esc_html( $label ) . '</th><td><label><input type="checkbox" name="' . esc_attr( $key ) . '" value="1"' . checked( $checked, true, false ) . '> ' . esc_html__( 'Yes', 'ttl-booking' ) . '</label></td></tr>';
	}

	/**
	 * @param string $type success or error.
	 * @param string $message Text.
	 * @return void
	 */
	private static function set_notice( string $type, string $message ): void {
		set_transient( self::NOTICE . get_current_user_id(), array( 'type' => $type, 'text' => $message ), 120 );
	}

	/**
	 * Shows and clears the notice for this user.
	 *
	 * @return void
	 */
	private static function flash(): void {
		$key    = self::NOTICE . get_current_user_id();
		$notice = get_transient( $key );
		if ( ! is_array( $notice ) || ! isset( $notice['type'], $notice['text'] ) ) {
			return;
		}
		delete_transient( $key );
		self::notice_html( (string) $notice['type'], (string) $notice['text'] );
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
	 * @param array<string,string> $args Query arguments.
	 * @return string
	 */
	private static function url( array $args ): string {
		return add_query_arg( array_merge( array( 'page' => self::PAGE ), $args ), admin_url( 'admin.php' ) );
	}

	/**
	 * @param string $id Form id.
	 * @return string
	 */
	private static function export_url( string $id ): string {
		return wp_nonce_url( admin_url( 'admin-post.php?action=ttlb_forms_export&form_id=' . rawurlencode( $id ) ), 'ttlb_forms_export_' . $id );
	}

	/**
	 * @param string $key Query parameter.
	 * @return string
	 */
	private static function query_text( string $key ): string {
		return isset( $_GET[ $key ] ) && is_string( $_GET[ $key ] ) ? trim( wp_unslash( $_GET[ $key ] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only screens.
	}

	/**
	 * @param string $key POST field.
	 * @return string
	 */
	private static function post_text( string $key ): string {
		return isset( $_POST[ $key ] ) && is_string( $_POST[ $key ] ) ? trim( wp_unslash( $_POST[ $key ] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked by check_admin_referer in each handler.
	}

	/**
	 * @param string $key POST checkbox.
	 * @return bool
	 */
	private static function post_flag( string $key ): bool {
		return isset( $_POST[ $key ] ) && '1' === $_POST[ $key ]; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked by check_admin_referer in each handler.
	}
}
