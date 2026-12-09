<?php
/**
 * TTL Booking > Calendar. Month and agenda views of bookings and blocks in the owner time zone, block add and delete
 * (one-off or weekly), and the private ICS feed key. Server-rendered, no JavaScript. Every form has a nonce and a
 * manage_options check. Every value is escaped.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Page, admin-post handlers and the one-time notice shared with the Bookings page.
 */
final class TTLB_Admin_Calendar {

	/** Submenu slug. */
	const SLUG = 'ttlb-calendar';

	/** Notice messages by code (visitor-safe text, shown escaped). */
	const NOTICES = array(
		'block_added'        => 'Block added.',
		'block_deleted'      => 'Block deleted.',
		'block_invalid'      => 'The block times are not valid. The end must be after the start.',
		'feed_rotated'       => 'A new feed key was created. Replace the subscription URL in your calendar app; the old URL no longer works.',
		'booking_cancelled'  => 'Booking cancelled. The visitor and the owner were notified.',
		'booking_rescheduled' => 'Booking moved. The visitor and the owner were notified.',
		'booking_invalid'    => 'The new time is not valid.',
	);

	/**
	 * Registers the submenu and the admin-post handlers. Called from the booking module loader.
	 *
	 * @return void
	 */
	public static function init(): void {
		add_action( 'admin_post_ttlb_block_add', array( __CLASS__, 'handle_block_add' ) );
		add_action( 'admin_post_ttlb_block_delete', array( __CLASS__, 'handle_block_delete' ) );
		add_action( 'admin_post_ttlb_feed_rotate', array( __CLASS__, 'handle_feed_rotate' ) );
	}

	/**
	 * Adds the Calendar submenu under the TTL Booking menu.
	 *
	 * @param string $parent Parent slug.
	 * @return void
	 */
	public static function menu( string $parent ): void {
		add_submenu_page(
			$parent,
			__( 'Calendar', 'ttl-booking' ),
			__( 'Calendar', 'ttl-booking' ),
			'manage_options',
			self::SLUG,
			array( __CLASS__, 'render' )
		);
	}

	/**
	 * Stores a one-time notice for the current user.
	 *
	 * @param string $code Key of NOTICES, or 'error' with a text.
	 * @param string $text Text for 'error'.
	 * @return void
	 */
	public static function set_notice( string $code, string $text = '' ): void {
		set_transient( 'ttlb_notice_' . get_current_user_id(), array( 'code' => $code, 'text' => $text ), 60 );
	}

	/**
	 * Takes (and deletes) the current user's notice.
	 *
	 * @return string|null Visitor-safe text.
	 */
	public static function take_notice(): ?string {
		$key    = 'ttlb_notice_' . get_current_user_id();
		$notice = get_transient( $key );
		delete_transient( $key );
		if ( ! is_array( $notice ) ) {
			return null;
		}
		if ( 'error' === $notice['code'] ) {
			return (string) $notice['text'];
		}
		return self::NOTICES[ (string) $notice['code'] ] ?? null;
	}

	/**
	 * Redirects back to the Calendar page and exits.
	 *
	 * @return void
	 */
	private static function back(): void {
		wp_safe_redirect( admin_url( 'admin.php?page=' . self::SLUG ) );
		exit;
	}

	/**
	 * Local (owner zone) time of an instant as the value of a datetime-local field.
	 *
	 * @param int $ms Epoch milliseconds.
	 * @return string Y-m-d\TH:i
	 */
	public static function local_input( int $ms ): string {
		return TTLB_Timezones::at( $ms, TTLB_Booking_Service::owner_timezone() )->format( 'Y-m-d\TH:i' );
	}

	/**
	 * Parses a datetime-local value in the owner zone.
	 *
	 * @param mixed $value Field value.
	 * @return int|null Epoch milliseconds, or null when invalid.
	 */
	public static function parse_local( $value ): ?int {
		if ( ! is_string( $value ) || 1 !== preg_match( '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/', $value ) ) {
			return null;
		}
		$dt     = DateTimeImmutable::createFromFormat( 'Y-m-d\TH:i', $value, new DateTimeZone( TTLB_Booking_Service::owner_timezone() ) );
		$errors = DateTimeImmutable::getLastErrors();
		// A date that does not exist (2026-02-30) is accepted by createFromFormat with a warning and then rolls over. Refuse it.
		if ( false === $dt || ( is_array( $errors ) && ( $errors['warning_count'] > 0 || $errors['error_count'] > 0 ) ) ) {
			return null;
		}
		// Belt and braces: the parsed value must print back exactly as typed.
		if ( $dt->format( 'Y-m-d\TH:i' ) !== $value ) {
			return null;
		}
		return $dt->getTimestamp() * 1000;
	}

	/**
	 * Capability and nonce check for an admin-post handler.
	 *
	 * @param string $action Nonce action.
	 * @return void
	 */
	private static function guard( string $action ): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'ttl-booking' ), 403 );
		}
		check_admin_referer( $action );
	}

	/**
	 * admin-post: add a block.
	 *
	 * @return void
	 */
	public static function handle_block_add(): void {
		self::guard( 'ttlb_block_add' );
		$start = self::parse_local( wp_unslash( $_POST['block_start'] ?? '' ) );
		$end   = self::parse_local( wp_unslash( $_POST['block_end'] ?? '' ) );
		$reason = isset( $_POST['reason'] ) && is_string( $_POST['reason'] ) ? wp_unslash( $_POST['reason'] ) : '';
		$rec    = isset( $_POST['recurrence'] ) && 'weekly' === $_POST['recurrence'] ? 'weekly' : 'none';
		if ( null === $start || null === $end ) {
			self::set_notice( 'block_invalid' );
			self::back();
		}
		try {
			TTLB_Calendar::add_block( $start, $end, $reason, $rec );
			self::set_notice( 'block_added' );
		} catch ( TTLB_Api_Error $e ) {
			self::set_notice( 'block_invalid' );
		}
		self::back();
	}

	/**
	 * admin-post: delete a block. The nonce is per block.
	 *
	 * @return void
	 */
	public static function handle_block_delete(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'ttl-booking' ), 403 );
		}
		$id = isset( $_POST['block_id'] ) && is_string( $_POST['block_id'] ) ? sanitize_text_field( wp_unslash( $_POST['block_id'] ) ) : '';
		check_admin_referer( 'ttlb_block_delete_' . $id );
		if ( 1 === preg_match( '/^[0-9a-f-]{36}$/i', $id ) ) {
			TTLB_Calendar::delete_block( $id );
		}
		self::set_notice( 'block_deleted' );
		self::back();
	}

	/**
	 * admin-post: create a new feed key (the old subscription URL stops working).
	 *
	 * @return void
	 */
	public static function handle_feed_rotate(): void {
		self::guard( 'ttlb_feed_rotate' );
		try {
			TTLB_Calendar::rotate_feed_key();
			self::set_notice( 'feed_rotated' );
		} catch ( RuntimeException $e ) {
			self::set_notice( 'error', 'The feed key could not be created. Check that the encryption key is available.' );
		}
		self::back();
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
		$zone   = new DateTimeZone( TTLB_Booking_Service::owner_timezone() );
		$view   = isset( $_GET['view'] ) && 'agenda' === $_GET['view'] ? 'agenda' : 'month'; // phpcs:ignore WordPress.Security.NonceVerification.Recovery
		$ym_raw = isset( $_GET['ym'] ) && is_string( $_GET['ym'] ) ? sanitize_text_field( wp_unslash( $_GET['ym'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recovery
		$first  = 1 === preg_match( '/^\d{4}-\d{2}$/', $ym_raw )
			? DateTimeImmutable::createFromFormat( '!Y-m-d', $ym_raw . '-01', $zone )
			: false;
		if ( false === $first ) {
			$first = ( new DateTimeImmutable( 'now', $zone ) )->modify( 'first day of this month' )->setTime( 0, 0 );
		}
		$first = $first->setTime( 0, 0 );
		$last  = $first->modify( 'last day of this month' )->setTime( 0, 0 );

		$from_ms = $first->getTimestamp() * 1000;
		$to_ms   = $last->modify( '+1 day' )->getTimestamp() * 1000;
		if ( 'agenda' === $view ) {
			$from_ms = TTLB_Booking_Service::now_ms();
			$to_ms   = $from_ms + 60 * TTLB_Slots::DAY_MS;
		}
		$events = self::events_by_day( $from_ms, $to_ms, $zone );

		$notice  = self::take_notice();
		$prev    = $first->modify( '-1 month' )->format( 'Y-m' );
		$next    = $first->modify( '+1 month' )->format( 'Y-m' );
		$base    = admin_url( 'admin.php?page=' . self::SLUG );
		$feed    = TTLB_Calendar::feed_key();
		$feed_url = null === $feed ? null : TTLB_Booking_Service::public_site_url() . '/api/booking/calendar.ics?k=' . $feed;
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Calendar', 'ttl-booking' ); ?></h1>
			<?php if ( null !== $notice ) : ?>
				<div class="notice notice-success is-dismissible"><p><?php echo esc_html( $notice ); ?></p></div>
			<?php endif; ?>
			<p>
				<?php
				printf(
					/* translators: %s: owner time zone name */
					esc_html__( 'All times are in the owner time zone: %s.', 'ttl-booking' ),
					esc_html( $zone->getName() )
				);
				?>
			</p>
			<p class="ttlb-views">
				<a class="button<?php echo 'month' === $view ? ' button-primary' : ''; ?>" href="<?php echo esc_url( $base . '&view=month&ym=' . $first->format( 'Y-m' ) ); ?>"><?php esc_html_e( 'Month', 'ttl-booking' ); ?></a>
				<a class="button<?php echo 'agenda' === $view ? ' button-primary' : ''; ?>" href="<?php echo esc_url( $base . '&view=agenda' ); ?>"><?php esc_html_e( 'Agenda (next 60 days)', 'ttl-booking' ); ?></a>
			</p>

			<?php if ( 'month' === $view ) : ?>
				<h2><?php echo esc_html( $first->format( 'F Y' ) ); ?></h2>
				<p>
					<a href="<?php echo esc_url( $base . '&view=month&ym=' . $prev ); ?>">&laquo; <?php esc_html_e( 'Previous', 'ttl-booking' ); ?></a>
					&nbsp;|&nbsp;
					<a href="<?php echo esc_url( $base . '&view=month&ym=' . $next ); ?>"><?php esc_html_e( 'Next', 'ttl-booking' ); ?> &raquo;</a>
				</p>
				<?php self::render_month( $first, $last, $events ); ?>
			<?php else : ?>
				<h2><?php esc_html_e( 'Next 60 days', 'ttl-booking' ); ?></h2>
				<?php self::render_agenda( $events ); ?>
			<?php endif; ?>

			<h2><?php esc_html_e( 'Blocked time', 'ttl-booking' ); ?></h2>
			<p><?php esc_html_e( 'Blocked time is not offered to visitors. A weekly block repeats at the same local time every week.', 'ttl-booking' ); ?></p>
			<?php self::render_blocks(); ?>
			<?php self::render_block_form(); ?>

			<h2><?php esc_html_e( 'Calendar subscription', 'ttl-booking' ); ?></h2>
			<p><?php esc_html_e( 'Subscribe to this URL in Google Calendar, Apple Calendar or Outlook to see booked calls and blocked time. It shows no visitor names or details. Anyone with the URL can read it, so rotate the key if it leaks.', 'ttl-booking' ); ?></p>
			<?php if ( null !== $feed_url ) : ?>
				<p><code><?php echo esc_html( $feed_url ); ?></code></p>
			<?php else : ?>
				<p><em><?php esc_html_e( 'No feed key yet.', 'ttl-booking' ); ?></em></p>
			<?php endif; ?>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="ttlb_feed_rotate">
				<?php wp_nonce_field( 'ttlb_feed_rotate' ); ?>
				<?php submit_button( null === $feed_url ? __( 'Create feed key', 'ttl-booking' ) : __( 'Rotate feed key', 'ttl-booking' ), 'secondary', 'submit', false ); ?>
			</form>
		</div>
		<?php
	}

	/**
	 * Groups bookings and block occurrences by owner-local date.
	 *
	 * @param int          $from_ms Range start.
	 * @param int          $to_ms   Range end.
	 * @param DateTimeZone $zone    Owner zone.
	 * @return array<string,array<int,array{time:string,end:string,label:string,kind:string,id:string}>>
	 */
	private static function events_by_day( int $from_ms, int $to_ms, DateTimeZone $zone ): array {
		$days = array();
		foreach ( TTLB_Booking_Store::in_range( $from_ms, $to_ms ) as $b ) {
			$day            = TTLB_Timezones::at( (int) $b['start_ms'], $zone->getName() )->format( 'Y-m-d' );
			$days[ $day ][] = array(
				'time'  => TTLB_Timezones::at( (int) $b['start_ms'], $zone->getName() )->format( 'H:i' ),
				'end'   => TTLB_Timezones::at( (int) $b['end_ms'], $zone->getName() )->format( 'H:i' ),
				'label' => __( 'Call', 'ttl-booking' ) . ': ' . ( '' !== $b['name'] ? $b['name'] : __( 'visitor', 'ttl-booking' ) ) . ( '' !== $b['company'] ? ' (' . $b['company'] . ')' : '' ),
				'kind'  => 'booking',
				'id'    => (string) $b['id'],
			);
		}
		foreach ( TTLB_Calendar::occurrences( $from_ms, $to_ms ) as $o ) {
			$day            = TTLB_Timezones::at( (int) $o['start'], $zone->getName() )->format( 'Y-m-d' );
			$days[ $day ][] = array(
				'time'  => TTLB_Timezones::at( (int) $o['start'], $zone->getName() )->format( 'H:i' ),
				'end'   => TTLB_Timezones::at( (int) $o['end'], $zone->getName() )->format( 'H:i' ),
				'label' => __( 'Blocked', 'ttl-booking' ) . ( '' !== $o['reason'] ? ': ' . $o['reason'] : '' ),
				'kind'  => 'block',
				'id'    => (string) $o['id'],
			);
		}
		foreach ( $days as &$list ) {
			usort( $list, static function ( array $a, array $b ): int {
				return strcmp( $a['time'], $b['time'] );
			} );
		}
		unset( $list );
		ksort( $days );
		return $days;
	}

	/**
	 * Month grid, weeks start on Monday.
	 *
	 * @param DateTimeImmutable $first  First day of the month (owner zone).
	 * @param DateTimeImmutable $last   Last day of the month.
	 * @param array             $events Output of events_by_day.
	 * @return void
	 */
	private static function render_month( DateTimeImmutable $first, DateTimeImmutable $last, array $events ): void {
		$names = array( 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday' );
		$lead  = (int) $first->format( 'N' ) - 1;
		$cells = array_fill( 0, $lead, null );
		for ( $d = $first; $d <= $last; $d = $d->modify( '+1 day' ) ) {
			$cells[] = $d;
		}
		while ( count( $cells ) % 7 !== 0 ) {
			$cells[] = null;
		}
		?>
		<table class="widefat ttlb-month" style="table-layout:fixed;">
			<thead><tr>
				<?php foreach ( $names as $name ) : ?>
					<th scope="col"><?php echo esc_html( $name ); ?></th>
				<?php endforeach; ?>
			</tr></thead>
			<tbody>
			<?php foreach ( array_chunk( $cells, 7 ) as $week ) : ?>
				<tr>
					<?php foreach ( $week as $day ) : ?>
						<td style="vertical-align:top;height:90px;">
							<?php if ( $day instanceof DateTimeImmutable ) : ?>
								<?php $key = $day->format( 'Y-m-d' ); ?>
								<strong><?php echo esc_html( $day->format( 'j' ) ); ?></strong>
								<?php foreach ( $events[ $key ] ?? array() as $event ) : ?>
									<div class="ttlb-event ttlb-<?php echo esc_attr( $event['kind'] ); ?>" style="font-size:12px;margin-top:3px;">
										<?php echo esc_html( $event['time'] . '-' . $event['end'] . ' ' . $event['label'] ); ?>
									</div>
								<?php endforeach; ?>
							<?php endif; ?>
						</td>
					<?php endforeach; ?>
				</tr>
			<?php endforeach; ?>
			</tbody>
		</table>
		<?php
	}

	/**
	 * Agenda list grouped by day.
	 *
	 * @param array $events Output of events_by_day.
	 * @return void
	 */
	private static function render_agenda( array $events ): void {
		if ( array() === $events ) {
			echo '<p>' . esc_html__( 'Nothing booked or blocked in this period.', 'ttl-booking' ) . '</p>';
			return;
		}
		foreach ( $events as $day => $list ) {
			$date = DateTimeImmutable::createFromFormat( '!Y-m-d', (string) $day );
			echo '<h3>' . esc_html( $date instanceof DateTimeImmutable ? $date->format( 'l, F j, Y' ) : (string) $day ) . '</h3><ul>';
			foreach ( $list as $event ) {
				echo '<li>' . esc_html( $event['time'] . '-' . $event['end'] . ' ' . $event['label'] ) . '</li>';
			}
			echo '</ul>';
		}
	}

	/**
	 * Block list with a delete form per row.
	 *
	 * @return void
	 */
	private static function render_blocks(): void {
		$blocks = TTLB_Calendar::list_blocks();
		if ( array() === $blocks ) {
			echo '<p>' . esc_html__( 'No blocks yet.', 'ttl-booking' ) . '</p>';
			return;
		}
		?>
		<table class="widefat striped">
			<thead><tr>
				<th scope="col"><?php esc_html_e( 'From', 'ttl-booking' ); ?></th>
				<th scope="col"><?php esc_html_e( 'To', 'ttl-booking' ); ?></th>
				<th scope="col"><?php esc_html_e( 'Repeat', 'ttl-booking' ); ?></th>
				<th scope="col"><?php esc_html_e( 'Reason', 'ttl-booking' ); ?></th>
				<th scope="col"><?php esc_html_e( 'Action', 'ttl-booking' ); ?></th>
			</tr></thead>
			<tbody>
			<?php foreach ( $blocks as $block ) : ?>
				<tr>
					<td><?php echo esc_html( TTLB_Timezones::at( (int) $block['start_ms'], TTLB_Booking_Service::owner_timezone() )->format( 'Y-m-d H:i' ) ); ?></td>
					<td><?php echo esc_html( TTLB_Timezones::at( (int) $block['end_ms'], TTLB_Booking_Service::owner_timezone() )->format( 'Y-m-d H:i' ) ); ?></td>
					<td><?php echo esc_html( 'weekly' === $block['recurrence'] ? __( 'Weekly', 'ttl-booking' ) : __( 'Once', 'ttl-booking' ) ); ?></td>
					<td><?php echo esc_html( $block['reason'] ); ?></td>
					<td>
						<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
							<input type="hidden" name="action" value="ttlb_block_delete">
							<input type="hidden" name="block_id" value="<?php echo esc_attr( $block['id'] ); ?>">
							<?php wp_nonce_field( 'ttlb_block_delete_' . $block['id'] ); ?>
							<?php submit_button( __( 'Delete', 'ttl-booking' ), 'delete small', 'submit', false ); ?>
						</form>
					</td>
				</tr>
			<?php endforeach; ?>
			</tbody>
		</table>
		<?php
	}

	/**
	 * Form to add a block (one-off or weekly).
	 *
	 * @return void
	 */
	private static function render_block_form(): void {
		?>
		<h3><?php esc_html_e( 'Add a block', 'ttl-booking' ); ?></h3>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
			<input type="hidden" name="action" value="ttlb_block_add">
			<?php wp_nonce_field( 'ttlb_block_add' ); ?>
			<table class="form-table" role="presentation">
				<tr><th scope="row"><label for="ttlb-block-start"><?php esc_html_e( 'Start (owner time)', 'ttl-booking' ); ?></label></th>
					<td><input id="ttlb-block-start" type="datetime-local" name="block_start" required></td></tr>
				<tr><th scope="row"><label for="ttlb-block-end"><?php esc_html_e( 'End (owner time)', 'ttl-booking' ); ?></label></th>
					<td><input id="ttlb-block-end" type="datetime-local" name="block_end" required></td></tr>
				<tr><th scope="row"><label for="ttlb-block-recurrence"><?php esc_html_e( 'Repeat', 'ttl-booking' ); ?></label></th>
					<td><select id="ttlb-block-recurrence" name="recurrence">
						<option value="none"><?php esc_html_e( 'Once', 'ttl-booking' ); ?></option>
						<option value="weekly"><?php esc_html_e( 'Every week', 'ttl-booking' ); ?></option>
					</select></td></tr>
				<tr><th scope="row"><label for="ttlb-block-reason"><?php esc_html_e( 'Reason (optional)', 'ttl-booking' ); ?></label></th>
					<td><input id="ttlb-block-reason" type="text" name="reason" maxlength="200" class="regular-text"></td></tr>
			</table>
			<?php submit_button( __( 'Add block', 'ttl-booking' ), 'primary', 'submit', false ); ?>
		</form>
		<?php
	}
}

TTLB_Admin_Calendar::init();
