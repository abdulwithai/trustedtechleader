<?php
/**
 * Leads screens in wp-admin: list (search, status and tag filters, sort, counts, CSV export), create and edit, detail
 * (notes, timeline, attribution cards), delete. Every action checks manage_options and a nonce. Output is escaped.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Leads admin pages and their admin-post handlers.
 */
final class TTLB_Admin_Crm {

	/** Page slug of the Leads screen. */
	const PAGE = 'ttlb-leads';

	/** Transient prefix for one-time notices (per user). */
	const NOTICE = 'ttlb_crm_notice_';

	/** Sort keys offered in the list, with labels. */
	const SORT_LABELS = array(
		'updated'      => 'Recently updated',
		'created'      => 'Recently added',
		'name'         => 'Name',
		'nextFollowUp' => 'Next follow-up',
		'value'        => 'Value',
	);

	/**
	 * Hooks. Called once from includes/crm/module.php.
	 *
	 * @return void
	 */
	public static function init(): void {
		add_action( 'ttlb_admin_menu', array( __CLASS__, 'register_menu' ) );
		add_action( 'admin_post_ttlb_crm_save', array( __CLASS__, 'handle_save' ) );
		add_action( 'admin_post_ttlb_crm_note', array( __CLASS__, 'handle_note' ) );
		add_action( 'admin_post_ttlb_crm_delete', array( __CLASS__, 'handle_delete' ) );
		add_action( 'admin_post_ttlb_crm_export', array( __CLASS__, 'handle_export' ) );
	}

	/**
	 * Adds the Leads submenu under TTL Booking.
	 *
	 * @param string $parent Parent slug.
	 * @return void
	 */
	public static function register_menu( string $parent ): void {
		add_submenu_page(
			$parent,
			__( 'Leads', 'ttl-booking' ),
			__( 'Leads', 'ttl-booking' ),
			'manage_options',
			self::PAGE,
			array( __CLASS__, 'render' )
		);
	}

	/* ------------------------------------------------------------------ pages */

	/**
	 * Router for the Leads page: list, new, edit or view.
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
				self::render_form( TTLB_Leads::get( $id ) );
			} elseif ( 'view' === $action && '' !== $id ) {
				self::render_detail( TTLB_Leads::get( $id ) );
			} elseif ( 0 === strpos( $action, 'import' ) ) {
				TTLB_Admin_Crm_Import::render( $action );
			} else {
				self::render_list();
			}
		} catch ( TTLB_Api_Error $e ) {
			echo '<div class="wrap"><h1>' . esc_html__( 'Leads', 'ttl-booking' ) . '</h1>';
			self::notice_html( 'error', $e->getMessage() );
			echo '<p><a href="' . esc_url( self::url( array() ) ) . '">' . esc_html__( 'Back to leads', 'ttl-booking' ) . '</a></p></div>';
		}
	}

	/**
	 * Lead list: counts, filters, sort, the table, and links to add and export.
	 *
	 * @return void
	 */
	private static function render_list(): void {
		$q      = self::query_text( 'q' );
		$status = self::query_text( 'status' );
		$tag    = self::query_text( 'tag' );
		$sort   = self::query_text( 'sort' );
		$sort   = isset( self::SORT_LABELS[ $sort ] ) ? $sort : 'updated';
		$status = in_array( $status, TTLB_Leads::STATUSES, true ) ? $status : '';

		$counts = TTLB_Leads::counts();
		$leads  = TTLB_Leads::list(
			array(
				'q'      => $q,
				'status' => $status,
				'tag'    => $tag,
				'sort'   => $sort,
			)
		);
		echo '<div class="wrap"><h1 class="wp-heading-inline">' . esc_html__( 'Leads', 'ttl-booking' ) . '</h1>';
		echo ' <a class="page-title-action" href="' . esc_url( self::url( array( 'action' => 'new' ) ) ) . '">' . esc_html__( 'Add lead', 'ttl-booking' ) . '</a>';
		echo ' <a class="page-title-action" href="' . esc_url( self::export_url() ) . '">' . esc_html__( 'Export CSV', 'ttl-booking' ) . '</a>';
		echo ' <a class="page-title-action" href="' . esc_url( self::url( array( 'action' => 'import' ) ) ) . '">' . esc_html__( 'Import leads', 'ttl-booking' ) . '</a>';
		echo '<hr class="wp-header-end">';
		self::flash();

		echo '<p class="ttlb-counts">' . esc_html__( 'Total', 'ttl-booking' ) . ': <strong>' . (int) $counts['total'] . '</strong>';
		foreach ( TTLB_Leads::STATUSES as $s ) {
			$link = self::url( array( 'status' => $s ) );
			echo ' | <a href="' . esc_url( $link ) . '">' . esc_html( ucfirst( $s ) ) . '</a> ' . (int) $counts[ $s ];
		}
		echo '</p>';

		echo '<form method="get" action="' . esc_url( admin_url( 'admin.php' ) ) . '">';
		echo '<input type="hidden" name="page" value="' . esc_attr( self::PAGE ) . '">';
		echo '<p class="search-box">';
		echo '<label class="screen-reader-text" for="ttlb-q">' . esc_html__( 'Search leads', 'ttl-booking' ) . '</label>';
		echo '<input type="search" id="ttlb-q" name="q" value="' . esc_attr( $q ) . '" maxlength="200"> ';
		echo '<label for="ttlb-status">' . esc_html__( 'Status', 'ttl-booking' ) . '</label> ';
		echo '<select id="ttlb-status" name="status"><option value="">' . esc_html__( 'All statuses', 'ttl-booking' ) . '</option>';
		foreach ( TTLB_Leads::STATUSES as $s ) {
			echo '<option value="' . esc_attr( $s ) . '"' . selected( $status, $s, false ) . '>' . esc_html( ucfirst( $s ) ) . '</option>';
		}
		echo '</select> ';
		echo '<label for="ttlb-tag">' . esc_html__( 'Tag', 'ttl-booking' ) . '</label> ';
		echo '<input type="text" id="ttlb-tag" name="tag" value="' . esc_attr( $tag ) . '" maxlength="40"> ';
		echo '<label for="ttlb-sort">' . esc_html__( 'Sort', 'ttl-booking' ) . '</label> ';
		echo '<select id="ttlb-sort" name="sort">';
		foreach ( self::SORT_LABELS as $key => $label ) {
			echo '<option value="' . esc_attr( $key ) . '"' . selected( $sort, $key, false ) . '>' . esc_html( $label ) . '</option>';
		}
		echo '</select> ';
		submit_button( __( 'Filter', 'ttl-booking' ), 'secondary', '', false );
		echo '</p></form>';

		echo '<table class="widefat striped"><thead><tr>';
		foreach ( array( 'Name', 'Email', 'Company', 'Status', 'Tags', 'Value', 'Next follow-up', 'Updated', 'Last activity' ) as $head ) {
			echo '<th scope="col">' . esc_html__( $head, 'ttl-booking' ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		if ( array() === $leads ) {
			echo '<tr><td colspan="9">' . esc_html__( 'No leads match these filters.', 'ttl-booking' ) . '</td></tr>';
		}
		foreach ( $leads as $lead ) {
			echo '<tr>';
			echo '<td><a href="' . esc_url( self::url( array( 'action' => 'view', 'id' => $lead['id'] ) ) ) . '">' . esc_html( $lead['name'] ) . '</a></td>';
			echo '<td>' . esc_html( $lead['email'] ) . '</td>';
			echo '<td>' . esc_html( $lead['company'] ) . '</td>';
			echo '<td>' . esc_html( $lead['status'] ) . '</td>';
			echo '<td>' . esc_html( implode( ', ', $lead['tags'] ) ) . '</td>';
			echo '<td>' . esc_html( null === $lead['value'] ? '' : number_format_i18n( (float) $lead['value'], 2 ) ) . '</td>';
			echo '<td>' . esc_html( (string) $lead['nextFollowUp'] ) . '</td>';
			echo '<td>' . esc_html( self::date_label( $lead['updatedAt'] ) ) . '</td>';
			echo '<td>' . esc_html( self::date_label( $lead['lastActivityAt'] ) ) . '</td>';
			echo '</tr>';
		}
		echo '</tbody></table></div>';
	}

	/**
	 * Create or edit form.
	 *
	 * @param array<string,mixed>|null $lead Lead to edit, or null to add one.
	 * @return void
	 */
	private static function render_form( ?array $lead ): void {
		$is_new = null === $lead;
		$lead   = $lead ?? array(
			'id'           => '',
			'name'         => '',
			'email'        => '',
			'phone'        => '',
			'company'      => '',
			'website'      => '',
			'status'       => 'new',
			'tags'         => array(),
			'value'        => null,
			'nextFollowUp' => null,
		);
		echo '<div class="wrap"><h1>' . esc_html( $is_new ? __( 'Add lead', 'ttl-booking' ) : __( 'Edit lead', 'ttl-booking' ) ) . '</h1>';
		self::flash();
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="ttlb_crm_save">';
		echo '<input type="hidden" name="lead_id" value="' . esc_attr( (string) $lead['id'] ) . '">';
		wp_nonce_field( 'ttlb_crm_save' );
		echo '<table class="form-table" role="presentation"><tbody>';
		self::field_row( 'name', __( 'Name', 'ttl-booking' ), 'text', (string) $lead['name'], true, 200 );
		self::field_row( 'email', __( 'Email', 'ttl-booking' ), 'email', (string) $lead['email'], true, 254 );
		self::field_row( 'phone', __( 'Phone', 'ttl-booking' ), 'text', (string) $lead['phone'], false, 50 );
		self::field_row( 'company', __( 'Company', 'ttl-booking' ), 'text', (string) $lead['company'], false, 200 );
		self::field_row( 'website', __( 'Website', 'ttl-booking' ), 'text', (string) $lead['website'], false, 300 );

		echo '<tr><th scope="row"><label for="ttlb-lead-status">' . esc_html__( 'Status', 'ttl-booking' ) . '</label></th><td><select id="ttlb-lead-status" name="status">';
		foreach ( TTLB_Leads::STATUSES as $s ) {
			echo '<option value="' . esc_attr( $s ) . '"' . selected( (string) $lead['status'], $s, false ) . '>' . esc_html( ucfirst( $s ) ) . '</option>';
		}
		echo '</select></td></tr>';

		$tags = is_array( $lead['tags'] ) ? implode( ', ', $lead['tags'] ) : '';
		self::field_row( 'tags', __( 'Tags (comma separated, up to 20)', 'ttl-booking' ), 'text', $tags, false, 1000 );
		self::field_row( 'value', __( 'Value', 'ttl-booking' ), 'text', null === $lead['value'] ? '' : (string) $lead['value'], false, 30 );
		self::field_row( 'nextFollowUp', __( 'Next follow-up (YYYY-MM-DD or a date and time)', 'ttl-booking' ), 'text', (string) ( $lead['nextFollowUp'] ?? '' ), false, 40 );
		echo '</tbody></table>';
		submit_button( $is_new ? __( 'Add lead', 'ttl-booking' ) : __( 'Save lead', 'ttl-booking' ) );
		echo '</form>';
		echo '<p><a href="' . esc_url( self::url( array() ) ) . '">' . esc_html__( 'Back to leads', 'ttl-booking' ) . '</a></p></div>';
	}

	/**
	 * Lead detail: fields, attribution cards, notes form, timeline, and the edit and delete actions.
	 *
	 * @param array<string,mixed> $lead Lead with timeline.
	 * @return void
	 */
	private static function render_detail( array $lead ): void {
		echo '<div class="wrap"><h1>' . esc_html( (string) $lead['name'] ) . '</h1>';
		self::flash();
		echo '<p><a class="button" href="' . esc_url( self::url( array( 'action' => 'edit', 'id' => $lead['id'] ) ) ) . '">' . esc_html__( 'Edit', 'ttl-booking' ) . '</a> ';
		echo '<a href="' . esc_url( self::url( array() ) ) . '">' . esc_html__( 'Back to leads', 'ttl-booking' ) . '</a></p>';

		echo '<table class="form-table" role="presentation"><tbody>';
		$rows = array(
			__( 'Email', 'ttl-booking' )            => (string) $lead['email'],
			__( 'Phone', 'ttl-booking' )            => (string) $lead['phone'],
			__( 'Company', 'ttl-booking' )          => (string) $lead['company'],
			__( 'Website', 'ttl-booking' )          => (string) $lead['website'],
			__( 'Status', 'ttl-booking' )           => (string) $lead['status'],
			__( 'Tags', 'ttl-booking' )             => implode( ', ', $lead['tags'] ),
			__( 'Value', 'ttl-booking' )            => null === $lead['value'] ? '' : number_format_i18n( (float) $lead['value'], 2 ),
			__( 'Next follow-up', 'ttl-booking' )   => (string) ( $lead['nextFollowUp'] ?? '' ),
			__( 'Created', 'ttl-booking' )          => self::date_label( (string) $lead['createdAt'] ),
			__( 'Last updated', 'ttl-booking' )     => self::date_label( (string) $lead['updatedAt'] ),
		);
		foreach ( $rows as $label => $value ) {
			echo '<tr><th scope="row">' . esc_html( $label ) . '</th><td>' . esc_html( $value ) . '</td></tr>';
		}
		echo '</tbody></table>';

		echo '<h2>' . esc_html__( 'Attribution', 'ttl-booking' ) . '</h2><div class="ttlb-cards">';
		self::source_card( __( 'First seen from', 'ttl-booking' ), $lead['firstSource'] ?? null );
		self::source_card( __( 'Last seen from', 'ttl-booking' ), $lead['lastSource'] ?? null );
		echo '</div>';

		echo '<h2>' . esc_html__( 'Notes', 'ttl-booking' ) . '</h2>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="ttlb_crm_note">';
		echo '<input type="hidden" name="lead_id" value="' . esc_attr( (string) $lead['id'] ) . '">';
		wp_nonce_field( 'ttlb_crm_note_' . $lead['id'] );
		echo '<p><label for="ttlb-note" class="screen-reader-text">' . esc_html__( 'Note', 'ttl-booking' ) . '</label>';
		echo '<textarea id="ttlb-note" name="text" rows="4" class="large-text" maxlength="5000"></textarea></p>';
		submit_button( __( 'Add note', 'ttl-booking' ), 'secondary', '', false );
		echo '</form>';

		echo '<h2>' . esc_html__( 'Timeline', 'ttl-booking' ) . '</h2>';
		$timeline = array_reverse( $lead['timeline'] ?? array() );
		if ( array() === $timeline ) {
			echo '<p>' . esc_html__( 'No activity yet.', 'ttl-booking' ) . '</p>';
		}
		echo '<ol class="ttlb-timeline">';
		foreach ( $timeline as $item ) {
			echo '<li><strong>' . esc_html( self::date_label( (string) $item['at'] ) ) . '</strong> ';
			echo '<code>' . esc_html( (string) $item['type'] ) . '</code><br>';
			echo '<span>' . nl2br( esc_html( (string) $item['text'] ) ) . '</span></li>';
		}
		echo '</ol>';

		echo '<h2>' . esc_html__( 'Delete', 'ttl-booking' ) . '</h2>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="ttlb_crm_delete">';
		echo '<input type="hidden" name="lead_id" value="' . esc_attr( (string) $lead['id'] ) . '">';
		wp_nonce_field( 'ttlb_crm_delete_' . $lead['id'] );
		submit_button( __( 'Delete lead', 'ttl-booking' ), 'delete', '', false );
		echo '</form></div>';
	}

	/**
	 * Attribution card: the stored source fields, escaped. Empty fields are left out.
	 *
	 * @param string              $title  Card heading.
	 * @param array<string,mixed>|null $source Stored source object.
	 * @return void
	 */
	private static function source_card( string $title, ?array $source ): void {
		echo '<div class="card ttlb-card"><h3>' . esc_html( $title ) . '</h3>';
		if ( null === $source ) {
			echo '<p>' . esc_html__( 'Nothing recorded.', 'ttl-booking' ) . '</p></div>';
			return;
		}
		echo '<dl>';
		$labels = array(
			'landing'  => __( 'Landing page', 'ttl-booking' ),
			'referrer' => __( 'Referrer', 'ttl-booking' ),
			'bookFrom' => __( 'Booking from', 'ttl-booking' ),
			'from'     => __( 'From tag', 'ttl-booking' ),
			'ref'      => __( 'Ref tag', 'ttl-booking' ),
			'clickId'  => __( 'Click id (name only)', 'ttl-booking' ),
		);
		foreach ( $labels as $key => $label ) {
			$value = isset( $source[ $key ] ) && is_string( $source[ $key ] ) ? $source[ $key ] : '';
			if ( '' !== $value ) {
				echo '<dt>' . esc_html( $label ) . '</dt><dd>' . esc_html( $value ) . '</dd>';
			}
		}
		if ( isset( $source['utm'] ) && is_array( $source['utm'] ) ) {
			foreach ( $source['utm'] as $key => $value ) {
				if ( is_string( $value ) && '' !== $value ) {
					echo '<dt>utm_' . esc_html( (string) $key ) . '</dt><dd>' . esc_html( $value ) . '</dd>';
				}
			}
		}
		if ( isset( $source['pages'] ) && is_array( $source['pages'] ) && array() !== $source['pages'] ) {
			echo '<dt>' . esc_html__( 'Pages', 'ttl-booking' ) . '</dt><dd>';
			foreach ( $source['pages'] as $page ) {
				echo esc_html( (string) $page ) . '<br>';
			}
			echo '</dd>';
		}
		echo '</dl></div>';
	}

	/**
	 * One labelled input row of the lead form.
	 *
	 * @param string $name     Field name.
	 * @param string $label    Visible label.
	 * @param string $type     Input type.
	 * @param string $value    Current value.
	 * @param bool   $required Mark as required.
	 * @param int    $max      maxlength.
	 * @return void
	 */
	private static function field_row( string $name, string $label, string $type, string $value, bool $required, int $max ): void {
		$id = 'ttlb-lead-' . strtolower( $name );
		echo '<tr><th scope="row"><label for="' . esc_attr( $id ) . '">' . esc_html( $label ) . '</label></th><td>';
		echo '<input type="' . esc_attr( $type ) . '" class="regular-text" id="' . esc_attr( $id ) . '" name="' . esc_attr( $name ) . '"';
		echo ' value="' . esc_attr( $value ) . '" maxlength="' . (int) $max . '"' . ( $required ? ' required' : '' ) . '>';
		echo '</td></tr>';
	}

	/* ------------------------------------------------------------------ actions */

	/**
	 * admin-post: create (no lead_id) or update a lead from the form.
	 *
	 * @return void
	 */
	public static function handle_save(): void {
		self::guard();
		check_admin_referer( 'ttlb_crm_save' );
		$id    = self::post_text( 'lead_id' );
		$input = array(
			'name'         => self::post_text( 'name' ),
			'email'        => self::post_text( 'email' ),
			'phone'        => self::post_text( 'phone' ),
			'company'      => self::post_text( 'company' ),
			'website'      => self::post_text( 'website' ),
			'status'       => self::post_text( 'status' ),
			'tags'         => self::post_text( 'tags' ),
			'value'        => self::post_text( 'value' ),
			'nextFollowUp' => self::post_text( 'nextFollowUp' ),
		);
		try {
			if ( '' === $id ) {
				$lead = TTLB_Leads::create( $input );
				self::finish( 'success', __( 'Lead added.', 'ttl-booking' ), $lead['id'] );
			}
			$lead = TTLB_Leads::update( $id, $input );
			self::finish( 'success', __( 'Lead saved.', 'ttl-booking' ), $lead['id'] );
		} catch ( TTLB_Api_Error $e ) {
			self::finish( 'error', $e->getMessage(), $id );
		}
	}

	/**
	 * admin-post: add a note to a lead.
	 *
	 * @return void
	 */
	public static function handle_note(): void {
		self::guard();
		$id = self::post_text( 'lead_id' );
		check_admin_referer( 'ttlb_crm_note_' . $id );
		try {
			TTLB_Leads::add_note( $id, self::post_text( 'text' ) );
			self::finish( 'success', __( 'Note added.', 'ttl-booking' ), $id );
		} catch ( TTLB_Api_Error $e ) {
			self::finish( 'error', $e->getMessage(), $id );
		}
	}

	/**
	 * admin-post: delete a lead and its timeline.
	 *
	 * @return void
	 */
	public static function handle_delete(): void {
		self::guard();
		$id = self::post_text( 'lead_id' );
		check_admin_referer( 'ttlb_crm_delete_' . $id );
		try {
			TTLB_Leads::remove( $id );
			self::set_notice( 'success', __( 'Lead deleted.', 'ttl-booking' ) );
			wp_safe_redirect( self::url( array() ) );
			exit;
		} catch ( TTLB_Api_Error $e ) {
			self::finish( 'error', $e->getMessage(), $id );
		}
	}

	/**
	 * admin-post: CSV download of every lead, newest first. Nonce in the link.
	 *
	 * @return void
	 */
	public static function handle_export(): void {
		self::guard();
		check_admin_referer( 'ttlb_crm_export' );
		$csv = TTLB_Leads::to_csv();
		nocache_headers();
		header( 'Content-Type: text/csv; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename="ttl-crm-leads-' . gmdate( 'Y-m-d' ) . '.csv"' );
		header( 'Content-Length: ' . strlen( $csv ) );
		echo $csv; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- CSV body, sent as a download.
		exit;
	}

	/* ------------------------------------------------------------------ helpers */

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
	 * Stores a notice for the next page and redirects to the lead (or the list when none).
	 *
	 * @param string $type    success or error.
	 * @param string $message Text.
	 * @param string $id      Lead id or empty.
	 * @return void
	 */
	private static function finish( string $type, string $message, string $id ): void {
		self::set_notice( $type, $message );
		$args = '' !== $id ? array( 'action' => 'view', 'id' => $id ) : array();
		wp_safe_redirect( self::url( $args ) );
		exit;
	}

	/**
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
	 * URL of a Leads screen with extra query arguments.
	 *
	 * @param array<string,string> $args Query arguments (action, id, status, ...).
	 * @return string
	 */
	private static function url( array $args ): string {
		return add_query_arg( array_merge( array( 'page' => self::PAGE ), $args ), admin_url( 'admin.php' ) );
	}

	/**
	 * Signed link to the CSV export.
	 *
	 * @return string
	 */
	private static function export_url(): string {
		return wp_nonce_url( admin_url( 'admin-post.php?action=ttlb_crm_export' ), 'ttlb_crm_export' );
	}

	/**
	 * Date for display, from an ISO string (UTC shown as is).
	 *
	 * @param string $iso ISO timestamp or date.
	 * @return string
	 */
	private static function date_label( string $iso ): string {
		return str_replace( 'T', ' ', substr( $iso, 0, 19 ) ) . ' UTC';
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
		return isset( $_POST[ $key ] ) && is_string( $_POST[ $key ] ) ? wp_unslash( $_POST[ $key ] ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked by check_admin_referer in each handler.
	}
}
