<?php
/**
 * Campaigns admin screens (TTL Booking > Campaigns). Server-rendered, no JavaScript. Every form posts to admin-post.php
 * (action ttlb_campaigns): the handler checks the capability first, then the nonce, then calls TTLB_Camp_Service.
 * Every value shown is escaped. A preview is rendered on the server and shown in a sandboxed iframe (srcdoc).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class TTLB_Camp_Admin {

	/** Nonce action for every campaigns form. */
	const NONCE = 'ttlb_campaigns';

	/** Menu slug. */
	const SLUG = 'ttlb-campaigns';

	/** Tabs, in menu order. */
	const TABS = array( 'overview', 'templates', 'broadcasts', 'sequences', 'reviews', 'suppression', 'settings' );

	/**
	 * Adds the Campaigns submenu under TTL Booking.
	 *
	 * @param string $parent Parent slug.
	 * @return void
	 */
	public static function register_menu( string $parent ): void {
		add_submenu_page(
			$parent,
			__( 'Campaigns', 'ttl-booking' ),
			__( 'Campaigns', 'ttl-booking' ),
			'manage_options',
			self::SLUG,
			array( __CLASS__, 'render' )
		);
	}

	/**
	 * Current tab from the query string (allow-listed).
	 *
	 * @return string
	 */
	private static function current_tab(): string {
		$tab = isset( $_GET['tab'] ) && is_string( $_GET['tab'] ) ? sanitize_key( wp_unslash( $_GET['tab'] ) ) : 'overview'; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only view.
		return in_array( $tab, self::TABS, true ) ? $tab : 'overview';
	}

	/**
	 * An id from the query string, or '' when it is not id-shaped.
	 *
	 * @param string $key Query key.
	 * @return string
	 */
	private static function query_id( string $key ): string {
		$value = isset( $_GET[ $key ] ) && is_string( $_GET[ $key ] ) ? wp_unslash( $_GET[ $key ] ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only view.
		return 1 === preg_match( '/^[A-Za-z0-9-]{1,40}$/', $value ) ? $value : '';
	}

	/**
	 * Renders the page.
	 *
	 * @return void
	 */
	public static function render(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to view this page.', 'ttl-booking' ), 403 );
		}
		$tab    = self::current_tab();
		$notice = self::take_notice();
		$base   = admin_url( 'admin.php?page=' . self::SLUG );
		$labels = array(
			'overview'    => __( 'Overview', 'ttl-booking' ),
			'templates'   => __( 'Templates', 'ttl-booking' ),
			'broadcasts'  => __( 'Broadcasts', 'ttl-booking' ),
			'sequences'   => __( 'Sequences', 'ttl-booking' ),
			'reviews'     => __( 'Review requests', 'ttl-booking' ),
			'suppression' => __( 'Suppression', 'ttl-booking' ),
			'settings'    => __( 'Settings', 'ttl-booking' ),
		);
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Campaigns', 'ttl-booking' ); ?></h1>
			<?php self::render_notice( $notice ); ?>
			<nav class="nav-tab-wrapper">
				<?php foreach ( self::TABS as $name ) : ?>
					<a class="nav-tab<?php echo $name === $tab ? ' nav-tab-active' : ''; ?>" href="<?php echo esc_url( $base . '&tab=' . $name ); ?>"<?php echo $name === $tab ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $labels[ $name ] ); ?></a>
				<?php endforeach; ?>
			</nav>
			<?php
			switch ( $tab ) {
				case 'templates':
					self::render_templates();
					break;
				case 'broadcasts':
					self::render_broadcasts();
					break;
				case 'sequences':
					self::render_sequences();
					break;
				case 'reviews':
					self::render_reviews();
					break;
				case 'suppression':
					self::render_suppression();
					break;
				case 'settings':
					self::render_settings();
					break;
				default:
					self::render_overview();
			}
			?>
		</div>
		<?php
	}

	// ---- Notices and redirects -----------------------------------------------------------------

	/**
	 * Stores a one-time notice for the current user (60 seconds).
	 *
	 * @param string   $type     success or error.
	 * @param string[] $messages Text lines.
	 * @return void
	 */
	private static function set_notice( string $type, array $messages ): void {
		set_transient( 'ttlb_camp_notice_' . get_current_user_id(), array( 'type' => $type, 'messages' => $messages ), 60 );
	}

	/**
	 * Reads and removes the notice.
	 *
	 * @return array{type:string,messages:string[]}|null
	 */
	private static function take_notice(): ?array {
		$key    = 'ttlb_camp_notice_' . get_current_user_id();
		$notice = get_transient( $key );
		delete_transient( $key );
		return is_array( $notice ) && isset( $notice['type'], $notice['messages'] ) ? $notice : null;
	}

	/**
	 * Prints a notice.
	 *
	 * @param array{type:string,messages:string[]}|null $notice Notice.
	 * @return void
	 */
	private static function render_notice( ?array $notice ): void {
		if ( null === $notice ) {
			return;
		}
		$class = 'success' === $notice['type'] ? 'notice-success' : 'notice-error';
		?>
		<div class="notice <?php echo esc_attr( $class ); ?> is-dismissible">
			<?php foreach ( $notice['messages'] as $message ) : ?>
				<p><?php echo esc_html( (string) $message ); ?></p>
			<?php endforeach; ?>
		</div>
		<?php
	}

	/**
	 * Redirect back to a tab.
	 *
	 * @param string $tab     Tab.
	 * @param array<string,string> $extra Extra query arguments.
	 * @return void
	 */
	private static function back( string $tab, array $extra = array() ): void {
		$args = array_merge( array( 'page' => self::SLUG, 'tab' => $tab ), $extra );
		wp_safe_redirect( add_query_arg( $args, admin_url( 'admin.php' ) ) );
		exit;
	}

	/**
	 * Opening tag of a form that posts to the single admin-post action.
	 *
	 * @param string $op  Operation name.
	 * @param string $tab Tab to return to.
	 * @return void
	 */
	private static function form_open( string $op, string $tab ): void {
		?>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" class="ttlb-camp-form">
			<input type="hidden" name="action" value="ttlb_campaigns">
			<input type="hidden" name="op" value="<?php echo esc_attr( $op ); ?>">
			<input type="hidden" name="tab" value="<?php echo esc_attr( $tab ); ?>">
			<?php wp_nonce_field( self::NONCE ); ?>
		<?php
	}

	// ---- Handler -------------------------------------------------------------------------------

	/**
	 * admin-post entry point for every campaigns form. Capability first, then nonce.
	 *
	 * @return void
	 */
	public static function handle_post(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'ttl-booking' ), 403 );
		}
		check_admin_referer( self::NONCE );
		$op  = isset( $_POST['op'] ) && is_string( $_POST['op'] ) ? sanitize_key( wp_unslash( $_POST['op'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- verified above.
		$tab = isset( $_POST['tab'] ) && is_string( $_POST['tab'] ) ? sanitize_key( wp_unslash( $_POST['tab'] ) ) : 'overview'; // phpcs:ignore WordPress.Security.NonceVerification.Missing
		$tab = in_array( $tab, self::TABS, true ) ? $tab : 'overview';
		$in  = isset( $_POST['camp'] ) && is_array( $_POST['camp'] ) ? wp_unslash( $_POST['camp'] ) : array(); // phpcs:ignore WordPress.Security.NonceVerification.Missing
		$in  = is_array( $in ) ? $in : array();
		$extra = array();
		try {
			$message = self::dispatch( $op, $in, $tab, $extra );
			if ( '' !== $message ) {
				self::set_notice( 'success', array( $message ) );
			}
		} catch ( TTLB_Camp_Error $e ) {
			self::set_notice( 'error', array( $e->getMessage() ) );
		} catch ( Throwable $e ) {
			error_log( 'TTLB campaigns admin: ' . $op . ' failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			self::set_notice( 'error', array( __( 'Something went wrong. Nothing was changed by this step.', 'ttl-booking' ) ) );
		}
		self::back( $tab, $extra );
	}

	/**
	 * Runs one operation. Returns the success message ('' for none).
	 *
	 * @param string              $op    Operation.
	 * @param array<string,mixed> $in    Form values.
	 * @param string              $tab   Return tab (may be changed for previews).
	 * @param array<string,string> $extra Query arguments added to the redirect.
	 * @return string
	 * @throws TTLB_Camp_Error
	 */
	private static function dispatch( string $op, array $in, string &$tab, array &$extra ): string {
		$id = isset( $in['id'] ) && is_string( $in['id'] ) ? $in['id'] : '';
		switch ( $op ) {
			case 'settings_save':
				$errors = TTLB_Camp_Settings::save( $in );
				if ( array() !== $errors ) {
					throw TTLB_Camp_Validate::invalid( implode( ' ', $errors ) );
				}
				return __( 'Campaign settings saved.', 'ttl-booking' );

			case 'template_save':
				TTLB_Camp_Service::save_template( '' === $id ? null : $id, $in );
				return __( 'Template saved.', 'ttl-booking' );

			case 'template_delete':
				TTLB_Camp_Service::delete_template( $id );
				return __( 'Template deleted.', 'ttl-booking' );

			case 'template_preview':
				$preview = TTLB_Camp_Service::preview( (string) ( $in['subject'] ?? '' ), (string) ( $in['body'] ?? '' ) );
				set_transient( 'ttlb_camp_preview_' . get_current_user_id(), $preview, 300 );
				$tab     = 'templates';
				$extra   = array( 'preview' => '1' );
				return '';

			case 'segment_count':
				$count = TTLB_Camp_Service::segment_count( self::segment_input( $in ) );
				return sprintf(
					/* translators: 1: matching leads, 2: emailable count, 3: suppressed, 4: no email. */
					__( 'Segment: %1$d matching, %2$d can be emailed, %3$d suppressed, %4$d without an email address.', 'ttl-booking' ),
					(int) $count['matched'],
					(int) $count['eligible'],
					(int) $count['suppressed'],
					(int) $count['no_email']
				);

			case 'broadcast_save':
				if ( '' === $id ) {
					TTLB_Camp_Service::create_broadcast( self::broadcast_input( $in ) );
					return __( 'Draft broadcast created.', 'ttl-booking' );
				}
				TTLB_Camp_Service::update_broadcast( $id, self::broadcast_input( $in ) );
				return __( 'Draft broadcast saved.', 'ttl-booking' );

			case 'broadcast_delete':
				TTLB_Camp_Service::delete_broadcast( $id );
				return __( 'Draft deleted.', 'ttl-booking' );

			case 'broadcast_schedule':
				$result = TTLB_Camp_Service::schedule_broadcast( $id, isset( $in['send_now'] ), $in['when'] ?? null );
				return sprintf(
					/* translators: %d: number of recipients. */
					__( 'Broadcast scheduled for %d recipients.', 'ttl-booking' ),
					(int) $result['eligible']
				) . ( array() !== $result['warnings'] ? ' ' . implode( ' ', $result['warnings'] ) : '' );

			case 'broadcast_unschedule':
				TTLB_Camp_Service::unschedule_broadcast( $id );
				return __( 'Broadcast moved back to draft.', 'ttl-booking' );

			case 'broadcast_cancel':
				TTLB_Camp_Service::cancel_broadcast( $id );
				return __( 'Broadcast cancelled. Queued emails for it were cancelled; sent emails stay sent.', 'ttl-booking' );

			case 'broadcast_retry_failed':
				$retry = TTLB_Camp_Service::retry_failed( $id );
				return sprintf(
					/* translators: 1: emails put back in the queue, 2: emails whose outcome is unknown and were not resent. */
					__( 'Requeued %1$d failed emails. %2$d emails with an unknown outcome were not resent (by design).', 'ttl-booking' ),
					(int) $retry['requeued'],
					(int) $retry['left_unknown']
				);

			case 'sequence_save':
				$steps = array();
				foreach ( isset( $in['steps'] ) && is_array( $in['steps'] ) ? $in['steps'] : array() as $row ) {
					if ( is_array( $row ) && isset( $row['templateId'] ) && '' !== (string) $row['templateId'] ) {
						$steps[] = array(
							'delayDays'  => (string) ( $row['delayDays'] ?? '0' ),
							'templateId' => (string) $row['templateId'],
						);
					}
				}
				TTLB_Camp_Service::create_sequence( array(
					'name'        => $in['name'] ?? '',
					'trigger'     => $in['trigger'] ?? '',
					'trigger_tag' => $in['trigger_tag'] ?? '',
					'steps'       => $steps,
				) );
				return __( 'Sequence created. It is off until you activate it.', 'ttl-booking' );

			case 'sequence_toggle':
				TTLB_Camp_Service::update_sequence( $id, array( 'active' => '1' === (string) ( $in['active'] ?? '' ) ) );
				return __( 'Sequence updated.', 'ttl-booking' );

			case 'sequence_enroll':
				TTLB_Camp_Service::enroll( $id, $in['email'] ?? '' );
				return __( 'Lead enrolled.', 'ttl-booking' );

			case 'suppression_add':
				TTLB_Camp_Service::add_suppression( $in['email'] ?? '' );
				return __( 'Address suppressed. Its queued emails and drips were cancelled.', 'ttl-booking' );

			case 'suppression_remove':
				$removed = TTLB_Camp_Service::remove_suppression( $in['email'] ?? '' );
				return $removed ? __( 'Address removed from the suppression list.', 'ttl-booking' ) : __( 'That address was not on the list.', 'ttl-booking' );

			default:
				throw TTLB_Camp_Validate::invalid( __( 'Unknown action.', 'ttl-booking' ) );
		}
	}

	/**
	 * Segment fields from a form (statuses, tags, created_after).
	 *
	 * @param array<string,mixed> $in Form values.
	 * @return array<string,mixed>
	 */
	private static function segment_input( array $in ): array {
		$seg = isset( $in['segment'] ) && is_array( $in['segment'] ) ? $in['segment'] : array();
		$statuses = isset( $seg['statuses'] ) && is_array( $seg['statuses'] ) ? array_map( 'strval', $seg['statuses'] ) : array();
		return array(
			'statuses'     => $statuses,
			'tags'         => isset( $seg['tags'] ) && is_string( $seg['tags'] ) ? array_map( 'trim', explode( ',', $seg['tags'] ) ) : array(),
			'createdAfter' => isset( $seg['created_after'] ) && is_string( $seg['created_after'] ) ? $seg['created_after'] : '',
		);
	}

	/**
	 * Broadcast fields from a form.
	 *
	 * @param array<string,mixed> $in Form values.
	 * @return array<string,mixed>
	 */
	private static function broadcast_input( array $in ): array {
		return array(
			'name'        => $in['name'] ?? '',
			'template_id' => $in['template_id'] ?? '',
			'segment'     => self::segment_input( $in ),
		);
	}

	// ---- Pages ---------------------------------------------------------------------------------

	/**
	 * Overview: settings state, counts and warnings.
	 *
	 * @return void
	 */
	private static function render_overview(): void {
		$o = TTLB_Camp_Service::overview();
		?>
		<h2><?php esc_html_e( 'Status', 'ttl-booking' ); ?></h2>
		<table class="widefat striped" style="max-width:720px">
			<tbody>
				<tr><th scope="row"><?php esc_html_e( 'Postal address', 'ttl-booking' ); ?></th><td><?php echo esc_html( $o['settings']['postal_address_set'] ? __( 'Set', 'ttl-booking' ) : __( 'Not set: sending is refused', 'ttl-booking' ) ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Email transport', 'ttl-booking' ); ?></th><td><?php echo esc_html( $o['settings']['email_configured'] ? __( 'Configured', 'ttl-booking' ) : __( 'Not configured', 'ttl-booking' ) ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Emails per hour', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $o['settings']['max_per_hour'] ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Review requests', 'ttl-booking' ); ?></th><td><?php echo esc_html( $o['settings']['review_enabled'] ? sprintf( /* translators: %d: hours. */ __( 'On, %d hours after the call', 'ttl-booking' ), (int) $o['settings']['review_delay_hours'] ) : __( 'Off (no review link set)', 'ttl-booking' ) ); ?></td></tr>
			</tbody>
		</table>
		<?php foreach ( $o['warnings'] as $warning ) : ?>
			<div class="notice notice-warning inline"><p><?php echo esc_html( $warning ); ?></p></div>
		<?php endforeach; ?>
		<h2><?php esc_html_e( 'Queue', 'ttl-booking' ); ?></h2>
		<table class="widefat striped" style="max-width:720px">
			<tbody>
				<tr><th scope="row"><?php esc_html_e( 'Templates', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $o['counts']['templates'] ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Active broadcasts', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $o['counts']['broadcasts_active'] ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Active sequences', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $o['counts']['sequences_active'] ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Queued or sending', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $o['counts']['queued'] ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Sent in the last hour', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $o['counts']['sent_last_hour'] ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Failed', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $o['counts']['failed'] ); ?></td></tr>
				<tr><th scope="row"><?php esc_html_e( 'Suppressed addresses', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $o['counts']['suppressed'] ); ?></td></tr>
			</tbody>
		</table>
		<?php
	}

	/**
	 * Templates: list, create or edit form, and the server-side preview.
	 *
	 * @return void
	 */
	private static function render_templates(): void {
		$edit_id = self::query_id( 'edit' );
		$editing = null;
		if ( '' !== $edit_id ) {
			try {
				$editing = TTLB_Camp_Service::template( $edit_id );
			} catch ( TTLB_Camp_Error $e ) {
				$editing = null;
			}
		}
		$preview = get_transient( 'ttlb_camp_preview_' . get_current_user_id() );
		if ( is_array( $preview ) && isset( $_GET['preview'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only view.
			self::render_preview( $preview );
		}
		delete_transient( 'ttlb_camp_preview_' . get_current_user_id() );
		$rows = TTLB_Camp_Service::templates();
		?>
		<h2><?php esc_html_e( 'Templates', 'ttl-booking' ); ?></h2>
		<p class="description"><?php esc_html_e( 'Merge fields: {{name}}, {{firstName}}, {{company}}. Every email gets an unsubscribe link and the postal address from settings.', 'ttl-booking' ); ?></p>
		<?php if ( array() === $rows ) : ?>
			<p><?php esc_html_e( 'No templates yet.', 'ttl-booking' ); ?></p>
		<?php else : ?>
			<table class="widefat striped">
				<thead><tr><th><?php esc_html_e( 'Name', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Subject', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Updated', 'ttl-booking' ); ?></th><th></th></tr></thead>
				<tbody>
				<?php foreach ( $rows as $row ) : ?>
					<tr>
						<td><?php echo esc_html( $row['name'] ); ?></td>
						<td><?php echo esc_html( $row['subject'] ); ?></td>
						<td><?php echo esc_html( $row['updated_at'] ); ?></td>
						<td>
							<a href="<?php echo esc_url( admin_url( 'admin.php?page=' . self::SLUG . '&tab=templates&edit=' . rawurlencode( $row['id'] ) ) ); ?>"><?php esc_html_e( 'Edit', 'ttl-booking' ); ?></a>
							<?php self::form_open( 'template_delete', 'templates' ); ?>
								<input type="hidden" name="camp[id]" value="<?php echo esc_attr( $row['id'] ); ?>">
								<button type="submit" class="button-link-delete"><?php esc_html_e( 'Delete', 'ttl-booking' ); ?></button>
							</form>
						</td>
					</tr>
				<?php endforeach; ?>
				</tbody>
			</table>
		<?php endif; ?>

		<h2><?php echo esc_html( null === $editing ? __( 'New template', 'ttl-booking' ) : __( 'Edit template', 'ttl-booking' ) ); ?></h2>
		<?php self::form_open( 'template_save', 'templates' ); ?>
			<?php if ( null !== $editing ) : ?>
				<input type="hidden" name="camp[id]" value="<?php echo esc_attr( $editing['id'] ); ?>">
			<?php endif; ?>
			<table class="form-table" role="presentation">
				<tr><th scope="row"><label for="camp-name"><?php esc_html_e( 'Name', 'ttl-booking' ); ?></label></th>
					<td><input type="text" id="camp-name" name="camp[name]" class="regular-text" maxlength="120" required value="<?php echo esc_attr( $editing['name'] ?? '' ); ?>"></td></tr>
				<tr><th scope="row"><label for="camp-subject"><?php esc_html_e( 'Subject', 'ttl-booking' ); ?></label></th>
					<td><input type="text" id="camp-subject" name="camp[subject]" class="large-text" maxlength="300" required value="<?php echo esc_attr( $editing['subject'] ?? '' ); ?>"></td></tr>
				<tr><th scope="row"><label for="camp-body"><?php esc_html_e( 'Body (plain text)', 'ttl-booking' ); ?></label></th>
					<td><textarea id="camp-body" name="camp[body]" rows="12" class="large-text code" required><?php echo esc_textarea( $editing['body'] ?? '' ); ?></textarea>
						<p class="description"><?php esc_html_e( 'Blank line starts a new paragraph. Up to 10,000 characters.', 'ttl-booking' ); ?></p></td></tr>
			</table>
			<p class="submit"><button type="submit" class="button button-primary"><?php esc_html_e( 'Save template', 'ttl-booking' ); ?></button></p>
		</form>

		<h2><?php esc_html_e( 'Preview', 'ttl-booking' ); ?></h2>
		<p class="description"><?php esc_html_e( 'Preview uses a sample lead (Jane Example, Example Co). Nothing is sent.', 'ttl-booking' ); ?></p>
		<?php self::form_open( 'template_preview', 'templates' ); ?>
			<p><input type="text" name="camp[subject]" class="large-text" maxlength="300" placeholder="<?php echo esc_attr__( 'Subject', 'ttl-booking' ); ?>" value="<?php echo esc_attr( $editing['subject'] ?? '' ); ?>"></p>
			<p><textarea name="camp[body]" rows="8" class="large-text code"><?php echo esc_textarea( $editing['body'] ?? '' ); ?></textarea></p>
			<p class="submit"><button type="submit" class="button"><?php esc_html_e( 'Preview', 'ttl-booking' ); ?></button></p>
		</form>
		<?php
	}

	/**
	 * Preview output: the subject, the HTML in a sandboxed frame, the plain text, and any problems.
	 *
	 * @param array<string,mixed> $preview Preview from TTLB_Camp_Service::preview().
	 * @return void
	 */
	private static function render_preview( array $preview ): void {
		?>
		<h3><?php esc_html_e( 'Preview result', 'ttl-booking' ); ?></h3>
		<?php foreach ( (array) ( $preview['problems'] ?? array() ) as $problem ) : ?>
			<div class="notice notice-warning inline"><p><?php echo esc_html( (string) $problem ); ?></p></div>
		<?php endforeach; ?>
		<p><strong><?php esc_html_e( 'Subject:', 'ttl-booking' ); ?></strong> <?php echo esc_html( (string) ( $preview['subject'] ?? '' ) ); ?></p>
		<iframe title="<?php echo esc_attr__( 'Email preview', 'ttl-booking' ); ?>" sandbox="" style="width:100%;max-width:700px;height:420px;border:1px solid #ccd0d4;background:#fff" srcdoc="<?php echo esc_attr( (string) ( $preview['html'] ?? '' ) ); ?>"></iframe>
		<h4><?php esc_html_e( 'Plain text part', 'ttl-booking' ); ?></h4>
		<pre style="white-space:pre-wrap;max-width:700px"><?php echo esc_html( (string) ( $preview['text'] ?? '' ) ); ?></pre>
		<?php
	}

	/**
	 * Broadcasts: list with actions, create or edit draft, segment check.
	 *
	 * @return void
	 */
	private static function render_broadcasts(): void {
		$edit_id = self::query_id( 'edit' );
		$editing = null;
		if ( '' !== $edit_id ) {
			try {
				$editing = TTLB_Camp_Service::broadcast( $edit_id );
			} catch ( TTLB_Camp_Error $e ) {
				$editing = null;
			}
		}
		$rows      = TTLB_Camp_Service::broadcasts();
		$templates = TTLB_Camp_Service::templates();
		$seg       = null === $editing ? array() : TTLB_Camp_Engine::normal_segment( TTLB_Camp_Engine::decode( (string) $editing['segment'] ) );
		?>
		<h2><?php esc_html_e( 'Broadcasts', 'ttl-booking' ); ?></h2>
		<p class="description"><?php echo esc_html( sprintf( /* translators: %d: maximum recipients. */ __( 'A broadcast goes to at most %d recipients, at the hourly cap set in Settings. Suppressed addresses are skipped.', 'ttl-booking' ), TTLB_Camp_Engine::MAX_RECIPIENTS ) ); ?></p>
		<?php if ( array() === $rows ) : ?>
			<p><?php esc_html_e( 'No broadcasts yet.', 'ttl-booking' ); ?></p>
		<?php else : ?>
			<table class="widefat striped">
				<thead><tr><th><?php esc_html_e( 'Name', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Status', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Scheduled (UTC)', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Queued / sent / failed / skipped', 'ttl-booking' ); ?></th><th></th></tr></thead>
				<tbody>
				<?php foreach ( $rows as $row ) : ?>
					<tr>
						<td><?php echo esc_html( $row['name'] ); ?></td>
						<td><?php echo esc_html( $row['status'] . ( '' !== (string) $row['cancel_reason'] ? ' (' . $row['cancel_reason'] . ')' : '' ) ); ?></td>
						<td><?php echo esc_html( (string) ( $row['scheduled_at'] ?? '' ) ); ?></td>
						<td><?php echo esc_html( sprintf( '%d / %d / %d / %d', (int) $row['stats_queued'], (int) $row['stats_sent'], (int) $row['stats_failed'], (int) $row['stats_skipped'] ) ); ?></td>
						<td>
							<?php if ( 'draft' === $row['status'] ) : ?>
								<a href="<?php echo esc_url( admin_url( 'admin.php?page=' . self::SLUG . '&tab=broadcasts&edit=' . rawurlencode( $row['id'] ) ) ); ?>"><?php esc_html_e( 'Edit', 'ttl-booking' ); ?></a>
								<?php self::action_button( 'broadcast_delete', 'broadcasts', $row['id'], __( 'Delete', 'ttl-booking' ) ); ?>
							<?php endif; ?>
							<?php if ( 'scheduled' === $row['status'] ) : ?>
								<?php self::action_button( 'broadcast_unschedule', 'broadcasts', $row['id'], __( 'Unschedule', 'ttl-booking' ) ); ?>
							<?php endif; ?>
							<?php if ( in_array( $row['status'], array( 'draft', 'scheduled', 'sending' ), true ) ) : ?>
								<?php self::action_button( 'broadcast_cancel', 'broadcasts', $row['id'], __( 'Cancel', 'ttl-booking' ) ); ?>
							<?php endif; ?>
							<?php if ( in_array( $row['status'], array( 'done', 'sending' ), true ) && (int) $row['stats_failed'] > 0 ) : ?>
								<?php self::action_button( 'broadcast_retry_failed', 'broadcasts', $row['id'], __( 'Retry failed', 'ttl-booking' ) ); ?>
							<?php endif; ?>
						</td>
					</tr>
				<?php endforeach; ?>
				</tbody>
			</table>
		<?php endif; ?>

		<?php if ( array() !== $templates ) : ?>
		<h2><?php echo esc_html( null === $editing ? __( 'New draft broadcast', 'ttl-booking' ) : __( 'Edit draft', 'ttl-booking' ) ); ?></h2>
		<?php self::form_open( 'broadcast_save', 'broadcasts' ); ?>
			<?php if ( null !== $editing ) : ?>
				<input type="hidden" name="camp[id]" value="<?php echo esc_attr( $editing['id'] ); ?>">
			<?php endif; ?>
			<?php self::segment_fields( $seg, $editing ); ?>
			<p class="submit"><button type="submit" class="button button-primary"><?php esc_html_e( 'Save draft', 'ttl-booking' ); ?></button></p>
		</form>
		<?php self::form_open( 'segment_count', 'broadcasts' ); ?>
			<?php self::segment_fields( $seg, $editing, false ); ?>
			<p class="submit"><button type="submit" class="button"><?php esc_html_e( 'Count recipients', 'ttl-booking' ); ?></button></p>
		</form>
		<?php else : ?>
			<p><?php esc_html_e( 'Create a template first.', 'ttl-booking' ); ?></p>
		<?php endif; ?>

		<?php
		$scheduling = null;
		foreach ( $rows as $row ) {
			if ( in_array( $row['status'], array( 'draft', 'scheduled' ), true ) ) {
				$scheduling = $row;
				break;
			}
		}
		?>
		<h2><?php esc_html_e( 'Schedule a draft', 'ttl-booking' ); ?></h2>
		<?php if ( null === $scheduling ) : ?>
			<p><?php esc_html_e( 'Save a draft first.', 'ttl-booking' ); ?></p>
		<?php else : ?>
			<p class="description"><?php esc_html_e( 'Pick a draft, then choose a time (in the owner timezone) or send now. Sending needs a postal address in Settings.', 'ttl-booking' ); ?></p>
			<?php foreach ( $rows as $row ) : ?>
				<?php if ( 'draft' !== $row['status'] ) { continue; } ?>
				<?php self::form_open( 'broadcast_schedule', 'broadcasts' ); ?>
					<input type="hidden" name="camp[id]" value="<?php echo esc_attr( $row['id'] ); ?>">
					<p><strong><?php echo esc_html( $row['name'] ); ?></strong>
						<label><input type="checkbox" name="camp[send_now]" value="1"> <?php esc_html_e( 'Send now', 'ttl-booking' ); ?></label>
						<label><?php esc_html_e( 'or at', 'ttl-booking' ); ?> <input type="datetime-local" name="camp[when]"></label>
						<button type="submit" class="button"><?php esc_html_e( 'Schedule', 'ttl-booking' ); ?></button></p>
				</form>
			<?php endforeach; ?>
		<?php endif; ?>
		<?php
	}

	/**
	 * A small form with one submit button that carries a broadcast id.
	 *
	 * @param string $op    Operation.
	 * @param string $tab   Return tab.
	 * @param string $id    Id.
	 * @param string $label Button label.
	 * @return void
	 */
	private static function action_button( string $op, string $tab, string $id, string $label ): void {
		self::form_open( $op, $tab );
		?>
			<input type="hidden" name="camp[id]" value="<?php echo esc_attr( $id ); ?>">
			<button type="submit" class="button-link"><?php echo esc_html( $label ); ?></button>
		</form>
		<?php
	}

	/**
	 * Segment and template fields for the broadcast forms.
	 *
	 * @param array<string,mixed>  $seg       Current segment.
	 * @param array<string,string>|null $editing Broadcast being edited.
	 * @param bool                 $with_name Whether to show the name and template fields.
	 * @return void
	 */
	private static function segment_fields( array $seg, ?array $editing, bool $with_name = true ): void {
		$statuses = isset( $seg['statuses'] ) && is_array( $seg['statuses'] ) ? $seg['statuses'] : array();
		$tags     = isset( $seg['tags'] ) && is_array( $seg['tags'] ) ? implode( ', ', $seg['tags'] ) : '';
		$after    = isset( $seg['created_after'] ) && is_string( $seg['created_after'] ) ? substr( $seg['created_after'], 0, 10 ) : '';
		?>
		<table class="form-table" role="presentation">
			<?php if ( $with_name ) : ?>
			<tr><th scope="row"><label for="camp-bc-name"><?php esc_html_e( 'Name', 'ttl-booking' ); ?></label></th>
				<td><input type="text" id="camp-bc-name" name="camp[name]" class="regular-text" maxlength="120" required value="<?php echo esc_attr( $editing['name'] ?? '' ); ?>"></td></tr>
			<tr><th scope="row"><label for="camp-bc-tpl"><?php esc_html_e( 'Template', 'ttl-booking' ); ?></label></th>
				<td><select id="camp-bc-tpl" name="camp[template_id]" required>
					<?php foreach ( TTLB_Camp_Service::templates() as $tpl ) : ?>
						<option value="<?php echo esc_attr( $tpl['id'] ); ?>"<?php selected( $editing['template_id'] ?? '', $tpl['id'] ); ?>><?php echo esc_html( $tpl['name'] ); ?></option>
					<?php endforeach; ?>
				</select></td></tr>
			<?php endif; ?>
			<tr><th scope="row"><?php esc_html_e( 'Lead status', 'ttl-booking' ); ?></th>
				<td><?php foreach ( TTLB_Camp_Validate::STATUSES as $status ) : ?>
					<label style="margin-right:12px"><input type="checkbox" name="camp[segment][statuses][]" value="<?php echo esc_attr( $status ); ?>"<?php checked( in_array( $status, $statuses, true ) ); ?>> <?php echo esc_html( $status ); ?></label>
				<?php endforeach; ?>
				<p class="description"><?php esc_html_e( 'None ticked means any status.', 'ttl-booking' ); ?></p></td></tr>
			<tr><th scope="row"><label for="camp-seg-tags"><?php esc_html_e( 'Tags (any of)', 'ttl-booking' ); ?></label></th>
				<td><input type="text" id="camp-seg-tags" name="camp[segment][tags]" class="regular-text" value="<?php echo esc_attr( $tags ); ?>" placeholder="vip, webinar"></td></tr>
			<tr><th scope="row"><label for="camp-seg-after"><?php esc_html_e( 'Created on or after', 'ttl-booking' ); ?></label></th>
				<td><input type="date" id="camp-seg-after" name="camp[segment][created_after]" value="<?php echo esc_attr( $after ); ?>"></td></tr>
		</table>
		<?php
	}

	/**
	 * Sequences: list with activation, create form, and enrolment.
	 *
	 * @return void
	 */
	private static function render_sequences(): void {
		$rows      = TTLB_Camp_Service::sequences();
		$templates = TTLB_Camp_Service::templates();
		?>
		<h2><?php esc_html_e( 'Sequences', 'ttl-booking' ); ?></h2>
		<p class="description"><?php esc_html_e( 'A trigger enrols a lead whose first booking, form, chat or contact event (or a tag) happens after the sequence is activated. Step delays are in whole days.', 'ttl-booking' ); ?></p>
		<?php if ( array() === $rows ) : ?>
			<p><?php esc_html_e( 'No sequences yet.', 'ttl-booking' ); ?></p>
		<?php else : ?>
			<table class="widefat striped">
				<thead><tr><th><?php esc_html_e( 'Name', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Trigger', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Steps', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Enrolled / in progress', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Active', 'ttl-booking' ); ?></th></tr></thead>
				<tbody>
				<?php foreach ( $rows as $row ) : ?>
					<tr>
						<td><?php echo esc_html( $row['name'] ); ?></td>
						<td><?php echo esc_html( 'tag' === $row['trigger_type'] ? 'tag: ' . (string) $row['trigger_tag'] : (string) $row['trigger_type'] ); ?></td>
						<td><?php echo esc_html( (string) count( TTLB_Camp_Engine::decode( (string) $row['steps'] ) ) ); ?></td>
						<td><?php echo esc_html( sprintf( '%d / %d', (int) $row['enrolled'], (int) $row['in_progress'] ) ); ?></td>
						<td>
							<?php self::form_open( 'sequence_toggle', 'sequences' ); ?>
								<input type="hidden" name="camp[id]" value="<?php echo esc_attr( $row['id'] ); ?>">
								<input type="hidden" name="camp[active]" value="<?php echo esc_attr( 1 === (int) $row['active'] ? '0' : '1' ); ?>">
								<button type="submit" class="button-link"><?php echo esc_html( 1 === (int) $row['active'] ? __( 'Deactivate', 'ttl-booking' ) : __( 'Activate', 'ttl-booking' ) ); ?></button>
							</form>
							<?php if ( 1 === (int) $row['active'] ) : ?>
								<?php self::form_open( 'sequence_enroll', 'sequences' ); ?>
									<input type="hidden" name="camp[id]" value="<?php echo esc_attr( $row['id'] ); ?>">
									<label class="screen-reader-text" for="camp-enroll-<?php echo esc_attr( $row['id'] ); ?>"><?php esc_html_e( 'Lead email', 'ttl-booking' ); ?></label>
									<input type="email" id="camp-enroll-<?php echo esc_attr( $row['id'] ); ?>" name="camp[email]" placeholder="<?php echo esc_attr__( 'lead email', 'ttl-booking' ); ?>" required>
									<button type="submit" class="button"><?php esc_html_e( 'Enrol', 'ttl-booking' ); ?></button>
								</form>
							<?php endif; ?>
						</td>
					</tr>
				<?php endforeach; ?>
				</tbody>
			</table>
		<?php endif; ?>

		<?php if ( array() !== $templates ) : ?>
		<h2><?php esc_html_e( 'New sequence', 'ttl-booking' ); ?></h2>
		<?php self::form_open( 'sequence_save', 'sequences' ); ?>
			<table class="form-table" role="presentation">
				<tr><th scope="row"><label for="camp-seq-name"><?php esc_html_e( 'Name', 'ttl-booking' ); ?></label></th>
					<td><input type="text" id="camp-seq-name" name="camp[name]" class="regular-text" maxlength="120" required></td></tr>
				<tr><th scope="row"><label for="camp-seq-trigger"><?php esc_html_e( 'Trigger', 'ttl-booking' ); ?></label></th>
					<td><select id="camp-seq-trigger" name="camp[trigger]">
						<?php foreach ( TTLB_Camp_Validate::TRIGGERS as $trigger ) : ?>
							<option value="<?php echo esc_attr( $trigger ); ?>"><?php echo esc_html( $trigger ); ?></option>
						<?php endforeach; ?>
					</select>
					<label style="margin-left:8px"><?php esc_html_e( 'Tag (for a tag trigger)', 'ttl-booking' ); ?> <input type="text" name="camp[trigger_tag]" class="regular-text"></label></td></tr>
				<?php for ( $i = 0; $i < TTLB_Camp_Validate::MAX_STEPS; $i++ ) : ?>
				<tr><th scope="row"><?php echo esc_html( sprintf( /* translators: %d: step number. */ __( 'Step %d', 'ttl-booking' ), $i + 1 ) ); ?></th>
					<td><label><?php esc_html_e( 'Wait (days)', 'ttl-booking' ); ?> <input type="number" min="0" max="365" step="1" name="camp[steps][<?php echo esc_attr( (string) $i ); ?>][delayDays]" value="<?php echo esc_attr( 0 === $i ? '0' : '1' ); ?>" style="width:6em"></label>
						<label style="margin-left:8px"><?php esc_html_e( 'Template', 'ttl-booking' ); ?>
							<select name="camp[steps][<?php echo esc_attr( (string) $i ); ?>][templateId]">
								<option value=""><?php esc_html_e( '(none)', 'ttl-booking' ); ?></option>
								<?php foreach ( $templates as $tpl ) : ?>
									<option value="<?php echo esc_attr( $tpl['id'] ); ?>"><?php echo esc_html( $tpl['name'] ); ?></option>
								<?php endforeach; ?>
							</select></label></td></tr>
				<?php endfor; ?>
			</table>
			<p class="submit"><button type="submit" class="button button-primary"><?php esc_html_e( 'Create sequence', 'ttl-booking' ); ?></button></p>
		</form>
		<?php else : ?>
			<p><?php esc_html_e( 'Create a template first.', 'ttl-booking' ); ?></p>
		<?php endif; ?>
		<?php
	}

	/**
	 * Review requests: upcoming and recent.
	 *
	 * @return void
	 */
	private static function render_reviews(): void {
		$r = TTLB_Camp_Service::reviews();
		?>
		<h2><?php esc_html_e( 'Review requests', 'ttl-booking' ); ?></h2>
		<p><?php echo esc_html( $r['enabled'] ? sprintf( /* translators: %d: hours. */ __( 'On. Sent %d hours after the call ends.', 'ttl-booking' ), (int) $r['delay_hours'] ) : __( 'Off. Set a review link in Settings to turn this on.', 'ttl-booking' ) ); ?></p>
		<h3><?php esc_html_e( 'Upcoming', 'ttl-booking' ); ?></h3>
		<?php self::review_table( $r['upcoming'], array( 'name', 'email_lower', 'due_at' ), array( __( 'Name', 'ttl-booking' ), __( 'Email', 'ttl-booking' ), __( 'Due (UTC)', 'ttl-booking' ) ) ); ?>
		<h3><?php esc_html_e( 'Recent', 'ttl-booking' ); ?></h3>
		<?php self::review_table( $r['recent'], array( 'name', 'email_lower', 'status', 'reason', 'updated_at' ), array( __( 'Name', 'ttl-booking' ), __( 'Email', 'ttl-booking' ), __( 'Status', 'ttl-booking' ), __( 'Reason', 'ttl-booking' ), __( 'Updated (UTC)', 'ttl-booking' ) ) ); ?>
		<?php
	}

	/**
	 * A plain table of review rows.
	 *
	 * @param array<int,array<string,string>> $rows    Rows.
	 * @param string[]                        $keys    Keys to show.
	 * @param string[]                        $headers Column headers.
	 * @return void
	 */
	private static function review_table( array $rows, array $keys, array $headers ): void {
		if ( array() === $rows ) {
			echo '<p>' . esc_html__( 'None.', 'ttl-booking' ) . '</p>';
			return;
		}
		echo '<table class="widefat striped"><thead><tr>';
		foreach ( $headers as $header ) {
			echo '<th>' . esc_html( $header ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		foreach ( $rows as $row ) {
			echo '<tr>';
			foreach ( $keys as $key ) {
				echo '<td>' . esc_html( (string) ( $row[ $key ] ?? '' ) ) . '</td>';
			}
			echo '</tr>';
		}
		echo '</tbody></table>';
	}

	/**
	 * Suppression: add an address and remove one.
	 *
	 * @return void
	 */
	private static function render_suppression(): void {
		$rows = TTLB_Camp_Service::suppression();
		?>
		<h2><?php esc_html_e( 'Suppression list', 'ttl-booking' ); ?></h2>
		<p class="description"><?php esc_html_e( 'These addresses never receive campaign or review email. Adding one cancels its queued emails, drips and review requests.', 'ttl-booking' ); ?></p>
		<?php self::form_open( 'suppression_add', 'suppression' ); ?>
			<label for="camp-sup-email" class="screen-reader-text"><?php esc_html_e( 'Email address', 'ttl-booking' ); ?></label>
			<input type="email" id="camp-sup-email" name="camp[email]" class="regular-text" required placeholder="<?php echo esc_attr__( 'name@example.com', 'ttl-booking' ); ?>">
			<button type="submit" class="button"><?php esc_html_e( 'Suppress address', 'ttl-booking' ); ?></button>
		</form>
		<?php if ( array() === $rows ) : ?>
			<p><?php esc_html_e( 'The list is empty.', 'ttl-booking' ); ?></p>
		<?php else : ?>
			<table class="widefat striped" style="margin-top:16px">
				<thead><tr><th><?php esc_html_e( 'Email', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Reason', 'ttl-booking' ); ?></th><th><?php esc_html_e( 'Added (UTC)', 'ttl-booking' ); ?></th><th></th></tr></thead>
				<tbody>
				<?php foreach ( $rows as $row ) : ?>
					<tr>
						<td><?php echo esc_html( $row['email_lower'] ); ?></td>
						<td><?php echo esc_html( $row['reason'] ); ?></td>
						<td><?php echo esc_html( $row['created_at'] ); ?></td>
						<td>
							<?php self::form_open( 'suppression_remove', 'suppression' ); ?>
								<input type="hidden" name="camp[email]" value="<?php echo esc_attr( $row['email_lower'] ); ?>">
								<button type="submit" class="button-link-delete"><?php esc_html_e( 'Remove', 'ttl-booking' ); ?></button>
							</form>
						</td>
					</tr>
				<?php endforeach; ?>
				</tbody>
			</table>
		<?php endif; ?>
		<?php
	}

	/**
	 * Campaign settings: sending rate, postal address and review request.
	 *
	 * @return void
	 */
	private static function render_settings(): void {
		$s = TTLB_Camp_Settings::get();
		self::form_open( 'settings_save', 'settings' );
		?>
			<table class="form-table" role="presentation">
				<tr><th scope="row"><label for="camp-max"><?php esc_html_e( 'Emails per hour', 'ttl-booking' ); ?></label></th>
					<td><input type="number" id="camp-max" name="camp[max_per_hour]" min="1" max="300" step="1" value="<?php echo esc_attr( (string) $s['max_per_hour'] ); ?>" required>
						<p class="description"><?php esc_html_e( 'Rolling hour, 1 to 300. Default 30.', 'ttl-booking' ); ?></p></td></tr>
				<tr><th scope="row"><label for="camp-addr"><?php esc_html_e( 'Postal address (footer)', 'ttl-booking' ); ?></label></th>
					<td><input type="text" id="camp-addr" name="camp[sender_address]" class="large-text" maxlength="300" value="<?php echo esc_attr( $s['sender_address'] ); ?>">
						<p class="description"><?php esc_html_e( 'Required by CAN-SPAM. Without it, campaign and review emails are held and scheduling is refused.', 'ttl-booking' ); ?></p></td></tr>
				<tr><th scope="row"><label for="camp-review"><?php esc_html_e( 'Review link (https)', 'ttl-booking' ); ?></label></th>
					<td><input type="url" id="camp-review" name="camp[review_url]" class="large-text" maxlength="500" value="<?php echo esc_attr( $s['review_url'] ); ?>">
						<p class="description"><?php esc_html_e( 'Leave empty to turn review requests off.', 'ttl-booking' ); ?></p></td></tr>
				<tr><th scope="row"><label for="camp-delay"><?php esc_html_e( 'Review delay (hours after the call)', 'ttl-booking' ); ?></label></th>
					<td><input type="number" id="camp-delay" name="camp[review_delay_hours]" min="0" max="720" step="1" value="<?php echo esc_attr( (string) $s['review_delay_hours'] ); ?>" required></td></tr>
			</table>
			<p class="submit"><button type="submit" class="button button-primary"><?php esc_html_e( 'Save settings', 'ttl-booking' ); ?></button></p>
		</form>
		<?php
	}
}
