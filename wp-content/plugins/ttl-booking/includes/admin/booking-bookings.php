<?php
/**
 * TTL Booking > Bookings. Searchable list of bookings in the owner time zone, with owner cancel and move actions. Both
 * actions call the same service code as the visitor routes (same locks, same checks, same notifications). Every form has
 * a nonce and a manage_options check. Every value is escaped.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Page and admin-post handler.
 */
final class TTLB_Admin_Bookings {

	/** Submenu slug. */
	const SLUG = 'ttlb-bookings';

	/** Rows per page. */
	const PER_PAGE = 25;

	/**
	 * Registers the admin-post handler. Called from the booking admin file on load.
	 *
	 * @return void
	 */
	public static function init(): void {
		add_action( 'admin_post_ttlb_booking_action', array( __CLASS__, 'handle' ) );
	}

	/**
	 * Adds the Bookings submenu.
	 *
	 * @param string $parent Parent slug.
	 * @return void
	 */
	public static function menu( string $parent ): void {
		add_submenu_page(
			$parent,
			__( 'Bookings', 'ttl-booking' ),
			__( 'Bookings', 'ttl-booking' ),
			'manage_options',
			self::SLUG,
			array( __CLASS__, 'render' )
		);
	}

	/**
	 * admin-post: cancel or move one booking (op = cancel | move).
	 *
	 * @return void
	 */
	public static function handle(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'ttl-booking' ), 403 );
		}
		$op = isset( $_POST['op'] ) && is_string( $_POST['op'] ) ? sanitize_key( wp_unslash( $_POST['op'] ) ) : '';
		$id = isset( $_POST['booking_id'] ) && is_string( $_POST['booking_id'] ) ? sanitize_text_field( wp_unslash( $_POST['booking_id'] ) ) : '';
		if ( ! in_array( $op, array( 'cancel', 'move' ), true ) || 1 !== preg_match( '/^[0-9a-f-]{36}$/i', $id ) ) {
			TTLB_Admin_Calendar::set_notice( 'booking_invalid' );
			self::back();
		}
		check_admin_referer( 'ttlb_booking_' . $op . '_' . $id );

		try {
			if ( 'cancel' === $op ) {
				$reason = isset( $_POST['reason'] ) && is_string( $_POST['reason'] ) ? wp_unslash( $_POST['reason'] ) : '';
				TTLB_Booking_Service::admin_cancel( $id, $reason );
				TTLB_Admin_Calendar::set_notice( 'booking_cancelled' );
			} else {
				$start = TTLB_Admin_Calendar::parse_local( wp_unslash( $_POST['new_start'] ?? '' ) );
				if ( null === $start ) {
					TTLB_Admin_Calendar::set_notice( 'booking_invalid' );
					self::back();
				}
				TTLB_Booking_Service::admin_reschedule( $id, $start );
				TTLB_Admin_Calendar::set_notice( 'booking_rescheduled' );
			}
		} catch ( TTLB_Api_Error $e ) {
			TTLB_Admin_Calendar::set_notice( 'error', self::admin_message( (string) $e->error_code ) );
		}
		self::back();
	}

	/**
	 * Owner-facing text for a service error. The visitor sentences from the service are not used here.
	 *
	 * @param string $code Error code.
	 * @return string
	 */
	public static function admin_message( string $code ): string {
		$messages = array(
			'slot_taken'        => 'That time is taken or outside working hours. Choose another time.',
			'too_late'          => 'This booking has already started or passed, so it cannot be changed.',
			'already_cancelled' => 'This booking is already cancelled.',
			'not_found'         => 'That booking no longer exists.',
			'booking_busy'      => 'Bookings are busy right now. Try again in a moment.',
			'booking_limit'     => 'The visitor already has the maximum number of upcoming calls.',
		);
		return $messages[ $code ] ?? 'The change could not be saved (' . $code . '). Check the booking and try again.';
	}

	/**
	 * Redirects back to the list and exits.
	 *
	 * @return void
	 */
	private static function back(): void {
		wp_safe_redirect( admin_url( 'admin.php?page=' . self::SLUG ) );
		exit;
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
		// Read-only list filters, no state change: a nonce is not needed here.
		$q      = isset( $_GET['q'] ) && is_string( $_GET['q'] ) ? sanitize_text_field( wp_unslash( $_GET['q'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recovery
		$status = isset( $_GET['status'] ) && is_string( $_GET['status'] ) ? sanitize_key( wp_unslash( $_GET['status'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recovery
		$page   = isset( $_GET['paged'] ) ? max( 1, (int) $_GET['paged'] ) : 1; // phpcs:ignore WordPress.Security.NonceVerification.Recovery
		$result = TTLB_Booking_Store::search( mb_substr( $q, 0, 100 ), $status, $page, self::PER_PAGE );
		$now    = TTLB_Booking_Service::now_ms();
		$zone   = TTLB_Booking_Service::owner_timezone();
		$pages  = max( 1, (int) ceil( $result['total'] / self::PER_PAGE ) );
		$base   = admin_url( 'admin.php?page=' . self::SLUG );
		$notice = TTLB_Admin_Calendar::take_notice();
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Bookings', 'ttl-booking' ); ?></h1>
			<?php if ( null !== $notice ) : ?>
				<div class="notice notice-success is-dismissible"><p><?php echo esc_html( $notice ); ?></p></div>
			<?php endif; ?>
			<form method="get">
				<input type="hidden" name="page" value="<?php echo esc_attr( self::SLUG ); ?>">
				<label for="ttlb-bk-q" class="screen-reader-text"><?php esc_html_e( 'Search', 'ttl-booking' ); ?></label>
				<input id="ttlb-bk-q" type="search" name="q" value="<?php echo esc_attr( $q ); ?>" placeholder="<?php esc_attr_e( 'Name, email or company', 'ttl-booking' ); ?>">
				<select name="status">
					<option value=""><?php esc_html_e( 'Any status', 'ttl-booking' ); ?></option>
					<option value="confirmed" <?php selected( $status, 'confirmed' ); ?>><?php esc_html_e( 'Confirmed', 'ttl-booking' ); ?></option>
					<option value="cancelled" <?php selected( $status, 'cancelled' ); ?>><?php esc_html_e( 'Cancelled', 'ttl-booking' ); ?></option>
				</select>
				<?php submit_button( __( 'Filter', 'ttl-booking' ), 'secondary', '', false ); ?>
			</form>
			<p><?php echo esc_html( sprintf( /* translators: %d: number of bookings */ __( '%d bookings', 'ttl-booking' ), $result['total'] ) ); ?></p>

			<?php if ( array() === $result['rows'] ) : ?>
				<p><?php esc_html_e( 'No bookings match.', 'ttl-booking' ); ?></p>
			<?php else : ?>
				<table class="widefat striped">
					<thead><tr>
						<th scope="col"><?php esc_html_e( 'Start (owner time)', 'ttl-booking' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Visitor', 'ttl-booking' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Need', 'ttl-booking' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Status', 'ttl-booking' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Actions', 'ttl-booking' ); ?></th>
					</tr></thead>
					<tbody>
					<?php foreach ( $result['rows'] as $b ) : ?>
						<?php $upcoming = 'confirmed' === $b['status'] && $b['start_ms'] > $now; ?>
						<tr>
							<td><?php echo esc_html( TTLB_Timezones::at( (int) $b['start_ms'], $zone )->format( 'Y-m-d H:i' ) ); ?></td>
							<td>
								<?php echo esc_html( $b['name'] ); ?><br>
								<a href="<?php echo esc_url( 'mailto:' . rawurlencode( $b['email'] ) ); ?>"><?php echo esc_html( $b['email'] ); ?></a>
								<?php if ( '' !== $b['company'] ) : ?>
									<br><small><?php echo esc_html( $b['company'] ); ?></small>
								<?php endif; ?>
							</td>
							<td><?php echo esc_html( wp_trim_words( $b['need'], 30, '...' ) ); ?></td>
							<td><?php echo esc_html( 'cancelled' === $b['status'] ? __( 'Cancelled', 'ttl-booking' ) : __( 'Confirmed', 'ttl-booking' ) ); ?></td>
							<td>
								<?php if ( $upcoming ) : ?>
									<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" style="margin-bottom:6px;">
										<input type="hidden" name="action" value="ttlb_booking_action">
										<input type="hidden" name="op" value="cancel">
										<input type="hidden" name="booking_id" value="<?php echo esc_attr( $b['id'] ); ?>">
										<?php wp_nonce_field( 'ttlb_booking_cancel_' . $b['id'] ); ?>
										<input type="text" name="reason" maxlength="500" placeholder="<?php esc_attr_e( 'Reason (optional)', 'ttl-booking' ); ?>">
										<?php submit_button( __( 'Cancel call', 'ttl-booking' ), 'delete small', 'submit', false ); ?>
									</form>
									<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
										<input type="hidden" name="action" value="ttlb_booking_action">
										<input type="hidden" name="op" value="move">
										<input type="hidden" name="booking_id" value="<?php echo esc_attr( $b['id'] ); ?>">
										<?php wp_nonce_field( 'ttlb_booking_move_' . $b['id'] ); ?>
										<input type="datetime-local" name="new_start" required value="<?php echo esc_attr( TTLB_Admin_Calendar::local_input( (int) $b['start_ms'] ) ); ?>">
										<?php submit_button( __( 'Move', 'ttl-booking' ), 'secondary small', 'submit', false ); ?>
									</form>
								<?php else : ?>
									<em><?php esc_html_e( 'No actions', 'ttl-booking' ); ?></em>
								<?php endif; ?>
							</td>
						</tr>
					<?php endforeach; ?>
					</tbody>
				</table>
				<p>
					<?php if ( $page > 1 ) : ?>
						<a href="<?php echo esc_url( add_query_arg( array( 'paged' => $page - 1, 'q' => $q, 'status' => $status ), $base ) ); ?>">&laquo; <?php esc_html_e( 'Previous', 'ttl-booking' ); ?></a>
					<?php endif; ?>
					<span><?php echo esc_html( sprintf( /* translators: 1: page, 2: total pages */ __( 'Page %1$d of %2$d', 'ttl-booking' ), $page, $pages ) ); ?></span>
					<?php if ( $page < $pages ) : ?>
						<a href="<?php echo esc_url( add_query_arg( array( 'paged' => $page + 1, 'q' => $q, 'status' => $status ), $base ) ); ?>"><?php esc_html_e( 'Next', 'ttl-booking' ); ?> &raquo;</a>
					<?php endif; ?>
				</p>
			<?php endif; ?>
		</div>
		<?php
	}
}

TTLB_Admin_Bookings::init();
