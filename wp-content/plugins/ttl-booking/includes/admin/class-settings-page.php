<?php
/**
 * Settings page (TTL Booking > Settings). Server-rendered, nonce and capability checked, every value escaped.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Secrets are never printed. A secret field is blank on load, a blank submit keeps the stored value, and a ticked
 * "remove" box clears it.
 */
final class TTLB_Settings_Page {

	/** Nonce action for the save form. */
	const NONCE = 'ttlb_save_settings';

	/**
	 * Renders the page.
	 *
	 * @return void
	 */
	public static function render(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to view this page.', 'ttl-booking' ), 403 );
		}
		$all    = TTLB_Settings::all();
		$notice = self::take_notice();
		$days   = array(
			'mon' => 'Monday',
			'tue' => 'Tuesday',
			'wed' => 'Wednesday',
			'thu' => 'Thursday',
			'fri' => 'Friday',
			'sat' => 'Saturday',
			'sun' => 'Sunday',
		);
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'TTL Booking settings', 'ttl-booking' ); ?></h1>
			<?php if ( $notice ) : ?>
				<div class="notice notice-<?php echo esc_attr( $notice['type'] ); ?> is-dismissible">
					<?php foreach ( $notice['messages'] as $message ) : ?>
						<p><?php echo esc_html( $message ); ?></p>
					<?php endforeach; ?>
				</div>
			<?php endif; ?>
			<?php foreach ( self::health_notices() as $health ) : ?>
				<div class="notice notice-<?php echo esc_attr( $health['type'] ); ?>">
					<p><?php echo esc_html( $health['message'] ); ?></p>
				</div>
			<?php endforeach; ?>

			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="ttlb_save_settings">
				<?php wp_nonce_field( self::NONCE ); ?>

				<h2><?php esc_html_e( 'Owner', 'ttl-booking' ); ?></h2>
				<table class="form-table" role="presentation">
					<?php self::text_row( 'owner_name', __( 'Owner name', 'ttl-booking' ), $all['owner_name'], 100, true ); ?>
					<?php self::text_row( 'owner_email', __( 'Owner email', 'ttl-booking' ), $all['owner_email'], 254, false, 'email' ); ?>
					<tr>
						<th scope="row"><label for="ttlb-notify_emails"><?php esc_html_e( 'Notify emails', 'ttl-booking' ); ?></label></th>
						<td>
							<input type="text" id="ttlb-notify_emails" name="ttlb[notify_emails]" class="regular-text" value="<?php echo esc_attr( implode( ', ', (array) $all['notify_emails'] ) ); ?>">
							<p class="description"><?php esc_html_e( 'Comma-separated. Lead notifications go to the owner email and these addresses.', 'ttl-booking' ); ?></p>
						</td>
					</tr>
					<?php self::text_row( 'owner_timezone', __( 'Owner timezone', 'ttl-booking' ), $all['owner_timezone'], 64, true ); ?>
					<?php self::text_row( 'owner_local_timezone', __( 'Second timezone (optional)', 'ttl-booking' ), $all['owner_local_timezone'], 64, false ); ?>
				</table>

				<h2><?php esc_html_e( 'Working hours', 'ttl-booking' ); ?></h2>
				<p class="description"><?php esc_html_e( 'Windows in the owner timezone, as 09:00-17:00. Separate several windows with commas. Leave empty for a day off.', 'ttl-booking' ); ?></p>
				<table class="form-table" role="presentation">
					<?php foreach ( $days as $key => $label ) : ?>
						<tr>
							<th scope="row"><label for="ttlb-hours-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></label></th>
							<td>
								<input type="text" id="ttlb-hours-<?php echo esc_attr( $key ); ?>" name="ttlb[working_hours][<?php echo esc_attr( $key ); ?>]" class="regular-text" value="<?php echo esc_attr( implode( ', ', (array) $all['working_hours'][ $key ] ) ); ?>">
							</td>
						</tr>
					<?php endforeach; ?>
				</table>

				<h2><?php esc_html_e( 'Meetings and booking limits', 'ttl-booking' ); ?></h2>
				<table class="form-table" role="presentation">
					<?php self::int_row( 'meeting_minutes', __( 'Meeting length (minutes)', 'ttl-booking' ), $all['meeting_minutes'], 5, 480 ); ?>
					<?php self::int_row( 'buffer_minutes', __( 'Buffer around meetings (minutes)', 'ttl-booking' ), $all['buffer_minutes'], 0, 240 ); ?>
					<?php self::int_row( 'slot_step_minutes', __( 'Slot step (minutes)', 'ttl-booking' ), $all['slot_step_minutes'], 5, 480 ); ?>
					<?php self::int_row( 'min_notice_hours', __( 'Minimum notice (hours)', 'ttl-booking' ), $all['min_notice_hours'], 0, 8760 ); ?>
					<?php self::int_row( 'max_days_ahead', __( 'Booking window (days ahead)', 'ttl-booking' ), $all['max_days_ahead'], 1, 365 ); ?>
					<?php self::int_row( 'booking_max_per_hour', __( 'Max new bookings per hour (all visitors)', 'ttl-booking' ), $all['booking_max_per_hour'], 1, 1000 ); ?>
					<?php self::int_row( 'booking_max_per_day', __( 'Max new bookings per day (all visitors)', 'ttl-booking' ), $all['booking_max_per_day'], 1, 10000 ); ?>
					<?php self::text_row( 'meeting_link', __( 'Meeting link', 'ttl-booking' ), $all['meeting_link'], 500, false, 'url' ); ?>
				</table>

				<h2><?php esc_html_e( 'Web and origins', 'ttl-booking' ); ?></h2>
				<table class="form-table" role="presentation">
					<?php self::text_row( 'public_site_url', __( 'Public site URL', 'ttl-booking' ), $all['public_site_url'], 500, true, 'url' ); ?>
					<?php self::text_row( 'allowed_origins', __( 'Allowed origins (CORS)', 'ttl-booking' ), $all['allowed_origins'], 1000, false ); ?>
					<?php self::text_row( 'turnstile_site_key', __( 'Turnstile site key', 'ttl-booking' ), $all['turnstile_site_key'], 200, false ); ?>
				</table>
				<p class="description"><?php esc_html_e( 'Allowed origins: comma-separated, for example https://example.com. Leave empty to allow the public site origin only.', 'ttl-booking' ); ?></p>

				<h2><?php esc_html_e( 'Secrets', 'ttl-booking' ); ?></h2>
				<p class="description"><?php esc_html_e( 'Stored encrypted. Leave a field blank to keep the current value. Values are never shown again.', 'ttl-booking' ); ?></p>
				<table class="form-table" role="presentation">
					<?php self::secret_row( 'turnstile_secret', __( 'Turnstile secret key', 'ttl-booking' ) ); ?>
					<?php self::secret_row( 'slack_webhook_url', __( 'Slack webhook URL', 'ttl-booking' ) ); ?>
				</table>

				<?php
				// Module sections (ttlb_settings_sections): modules print their own rows inside this table-less area.
				// Their fields use the name ttlb[<key>] and must be declared with the ttlb_setting_defaults filter.
				do_action( 'ttlb_settings_sections' );
				?>

				<?php submit_button( __( 'Save settings', 'ttl-booking' ) ); ?>
			</form>
		</div>
		<?php
	}

	/**
	 * Handles the save form (admin-post.php). Checks the capability and the nonce, then saves or reports the errors.
	 *
	 * @return void
	 */
	public static function handle_save(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'ttl-booking' ), 403 );
		}
		check_admin_referer( self::NONCE );

		// Secret values arrive under ttlb[secrets][key]; ticked "remove" boxes under clear_secret[key].
		$input = isset( $_POST['ttlb'] ) && is_array( $_POST['ttlb'] ) ? wp_unslash( $_POST['ttlb'] ) : array();
		$clear = isset( $_POST['clear_secret'] ) && is_array( $_POST['clear_secret'] ) ? wp_unslash( $_POST['clear_secret'] ) : array();

		// Module save hook (ttlb_settings_save). Runs after the capability and nonce checks. Modules validate their own fields.
		do_action( 'ttlb_settings_save', wp_unslash( $_POST ) );

		$errors = TTLB_Settings::save_from_form( $input, $clear );
		if ( $errors ) {
			self::put_notice( 'error', $errors );
		} else {
			self::put_notice( 'success', array( __( 'Settings saved.', 'ttl-booking' ) ) );
		}
		wp_safe_redirect( add_query_arg( array( 'page' => TTLB_Admin_Menu::SLUG ), admin_url( 'admin.php' ) ) );
		exit;
	}

	/**
	 * Standing warnings shown on every visit: an unreadable Turnstile secret, or a site key without a secret.
	 *
	 * @return array<int,array{type:string,message:string}>
	 */
	private static function health_notices(): array {
		$out    = array();
		$source = TTLB_Settings::secret_source( 'turnstile_secret' );
		if ( 'unreadable' === $source ) {
			$out[] = array(
				'type'    => 'error',
				'message' => __( 'The Turnstile secret cannot be read (the salt or TTLB_KEY changed). The security check fails closed until you enter the secret again.', 'ttl-booking' ),
			);
		} elseif ( TTLB_Turnstile::enabled() && 'none' === $source ) {
			$out[] = array(
				'type'    => 'error',
				'message' => __( 'A Turnstile site key is set without a secret. Booking requests fail closed (503) until the secret is entered.', 'ttl-booking' ),
			);
		}
		return $out;
	}

	/**
	 * Stores a one-time notice for the current user.
	 *
	 * @param string   $type     success or error.
	 * @param string[] $messages Messages.
	 * @return void
	 */
	private static function put_notice( string $type, array $messages ): void {
		set_transient( self::notice_key(), array( 'type' => $type, 'messages' => $messages ), 60 );
	}

	/**
	 * Reads and deletes the notice for the current user.
	 *
	 * @return array{type:string,messages:string[]}|null
	 */
	private static function take_notice(): ?array {
		$notice = get_transient( self::notice_key() );
		delete_transient( self::notice_key() );
		return is_array( $notice ) ? $notice : null;
	}

	/**
	 * Transient key for the current user's notice.
	 *
	 * @return string
	 */
	private static function notice_key(): string {
		return 'ttlb_notice_' . get_current_user_id();
	}

	/**
	 * Text input row.
	 *
	 * @param string $key      Setting key.
	 * @param string $label    Label.
	 * @param mixed  $value    Current value.
	 * @param int    $max      maxlength.
	 * @param bool   $required Required flag.
	 * @param string $type     Input type.
	 * @return void
	 */
	private static function text_row( string $key, string $label, $value, int $max, bool $required, string $type = 'text' ): void {
		?>
		<tr>
			<th scope="row"><label for="ttlb-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></label></th>
			<td>
				<input type="<?php echo esc_attr( $type ); ?>" id="ttlb-<?php echo esc_attr( $key ); ?>" name="ttlb[<?php echo esc_attr( $key ); ?>]" class="regular-text" maxlength="<?php echo esc_attr( (string) $max ); ?>" value="<?php echo esc_attr( (string) $value ); ?>" <?php echo $required ? 'required' : ''; ?>>
			</td>
		</tr>
		<?php
	}

	/**
	 * Whole-number input row.
	 *
	 * @param string $key   Setting key.
	 * @param string $label Label.
	 * @param mixed  $value Current value.
	 * @param int    $min   Minimum.
	 * @param int    $max   Maximum.
	 * @return void
	 */
	private static function int_row( string $key, string $label, $value, int $min, int $max ): void {
		?>
		<tr>
			<th scope="row"><label for="ttlb-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></label></th>
			<td>
				<input type="number" min="<?php echo esc_attr( (string) $min ); ?>" max="<?php echo esc_attr( (string) $max ); ?>" step="1" id="ttlb-<?php echo esc_attr( $key ); ?>" name="ttlb[<?php echo esc_attr( $key ); ?>]" value="<?php echo esc_attr( (string) $value ); ?>" required>
			</td>
		</tr>
		<?php
	}

	/**
	 * Secret row: status only, a blank password box, and a remove box.
	 *
	 * @param string $key   Secret key.
	 * @param string $label Label.
	 * @return void
	 */
	private static function secret_row( string $key, string $label ): void {
		$source = TTLB_Settings::secret_source( $key );
		$status = array(
			'constant'   => __( 'Set in wp-config.php (overrides the field below)', 'ttl-booking' ),
			'stored'     => __( 'Set (stored encrypted)', 'ttl-booking' ),
			'unreadable' => __( 'Stored value cannot be read (the salt or TTLB_KEY changed). Enter it again.', 'ttl-booking' ),
			'none'       => __( 'Not set', 'ttl-booking' ),
		);
		?>
		<tr>
			<th scope="row"><label for="ttlb-secret-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></label></th>
			<td>
				<p><strong><?php echo esc_html( $status[ $source ] ?? $status['none'] ); ?></strong></p>
				<input type="password" autocomplete="new-password" id="ttlb-secret-<?php echo esc_attr( $key ); ?>" name="ttlb[secrets][<?php echo esc_attr( $key ); ?>]" class="regular-text" value="" placeholder="<?php echo esc_attr( TTLB_Settings::SECRET_MASK ); ?>">
				<label><input type="checkbox" name="clear_secret[<?php echo esc_attr( $key ); ?>]" value="1"> <?php esc_html_e( 'Remove the stored value', 'ttl-booking' ); ?></label>
			</td>
		</tr>
		<?php
	}
}
