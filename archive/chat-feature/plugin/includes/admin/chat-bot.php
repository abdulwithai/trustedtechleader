<?php
/**
 * Chat bot settings screen (TTL Booking > Chat > Bot settings): greeting, offline message, email ask, business hours and
 * keyword rules. Loaded by chat-admin.php.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Renders the bot form and saves it through TTLB_Chat_Core::save_settings(). A rejected save keeps the submitted values
 * on screen.
 */
final class TTLB_Chat_Admin_Bot {

	/** Action and nonce of the save form. */
	const ACTION = 'ttlb_chat_bot_save';

	/** Blank rule rows added under the existing rules. */
	const BLANK_ROWS = 3;

	/**
	 * Prints the bot settings form. After a rejected save, the submitted values are shown instead of the stored ones.
	 *
	 * @param array<string,mixed>|null $flash Flash record from TTLB_Chat_Admin::flash_take(), or null.
	 * @return void
	 */
	public static function render( ?array $flash ): void {
		$form = null !== $flash && isset( $flash['form'] ) && is_array( $flash['form'] )
			? $flash['form']
			: self::form_from_settings( TTLB_Chat_Store::settings() );
		$rules = $form['rules'];
		for ( $i = 0; $i < self::BLANK_ROWS; $i++ ) {
			$rules[] = array(
				'id'       => '',
				'keywords' => '',
				'answer'   => '',
				'active'   => true,
			);
		}
		$days = array(
			0 => __( 'Sunday', 'ttl-booking' ),
			1 => __( 'Monday', 'ttl-booking' ),
			2 => __( 'Tuesday', 'ttl-booking' ),
			3 => __( 'Wednesday', 'ttl-booking' ),
			4 => __( 'Thursday', 'ttl-booking' ),
			5 => __( 'Friday', 'ttl-booking' ),
			6 => __( 'Saturday', 'ttl-booking' ),
		);
		?>
		<h2><?php esc_html_e( 'Bot settings', 'ttl-booking' ); ?></h2>
		<p class="description"><?php esc_html_e( 'The automatic replies visitors get. Rules are checked in order; the first rule whose keyword appears in the visitor message answers it.', 'ttl-booking' ); ?></p>

		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
			<input type="hidden" name="action" value="<?php echo esc_attr( self::ACTION ); ?>">
			<?php wp_nonce_field( self::ACTION ); ?>

			<h3><?php esc_html_e( 'Messages', 'ttl-booking' ); ?></h3>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><?php esc_html_e( 'Bot', 'ttl-booking' ); ?></th>
					<td>
						<label><input type="checkbox" name="enabled" value="1" <?php checked( $form['enabled'] ); ?>> <?php esc_html_e( 'The bot answers visitors', 'ttl-booking' ); ?></label>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="ttlb-chat-greeting"><?php esc_html_e( 'Greeting', 'ttl-booking' ); ?></label></th>
					<td><textarea id="ttlb-chat-greeting" name="greeting" rows="3" class="large-text" maxlength="500"><?php echo esc_textarea( (string) $form['greeting'] ); ?></textarea></td>
				</tr>
				<tr>
					<th scope="row"><label for="ttlb-chat-offline"><?php esc_html_e( 'Offline message', 'ttl-booking' ); ?></label></th>
					<td>
						<textarea id="ttlb-chat-offline" name="offlineMessage" rows="3" class="large-text" maxlength="500"><?php echo esc_textarea( (string) $form['offlineMessage'] ); ?></textarea>
						<p class="description"><?php esc_html_e( 'Shown outside business hours, or when we have not replied in time.', 'ttl-booking' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="ttlb-chat-ask-email"><?php esc_html_e( 'Ask for an email after', 'ttl-booking' ); ?></label></th>
					<td>
						<input type="number" id="ttlb-chat-ask-email" name="askEmailAfter" min="0" max="20" step="1" value="<?php echo esc_attr( (string) $form['askEmailAfter'] ); ?>" required>
						<p class="description"><?php esc_html_e( 'Visitor messages before the bot asks for an email address. 0 means never.', 'ttl-booking' ); ?></p>
					</td>
				</tr>
			</table>

			<h3><?php esc_html_e( 'Business hours', 'ttl-booking' ); ?></h3>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><?php esc_html_e( 'Hours', 'ttl-booking' ); ?></th>
					<td>
						<label><input type="checkbox" name="hours_enabled" value="1" <?php checked( $form['hours_enabled'] ); ?>> <?php esc_html_e( 'Use business hours (owner time zone)', 'ttl-booking' ); ?></label>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Days', 'ttl-booking' ); ?></th>
					<td>
						<?php foreach ( $days as $number => $label ) : ?>
							<label><input type="checkbox" name="days[]" value="<?php echo esc_attr( (string) $number ); ?>" <?php checked( in_array( (string) $number, $form['days'], true ) ); ?>> <?php echo esc_html( $label ); ?></label><br>
						<?php endforeach; ?>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="ttlb-chat-start"><?php esc_html_e( 'Start', 'ttl-booking' ); ?></label></th>
					<td><input type="text" id="ttlb-chat-start" name="start" class="small-text" maxlength="5" placeholder="09:00" value="<?php echo esc_attr( (string) $form['start'] ); ?>"></td>
				</tr>
				<tr>
					<th scope="row"><label for="ttlb-chat-end"><?php esc_html_e( 'End', 'ttl-booking' ); ?></label></th>
					<td><input type="text" id="ttlb-chat-end" name="end" class="small-text" maxlength="5" placeholder="17:00" value="<?php echo esc_attr( (string) $form['end'] ); ?>"></td>
				</tr>
			</table>

			<h3><?php esc_html_e( 'Keyword rules', 'ttl-booking' ); ?></h3>
			<p class="description"><?php esc_html_e( 'Up to 50 rules, each with up to 10 keywords separated by commas. A row with no keywords and no answer is ignored.', 'ttl-booking' ); ?></p>
			<table class="widefat striped">
				<thead>
					<tr>
						<th scope="col"><?php esc_html_e( 'Active', 'ttl-booking' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Keywords', 'ttl-booking' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Answer', 'ttl-booking' ); ?></th>
					</tr>
				</thead>
				<tbody>
					<?php foreach ( $rules as $index => $rule ) : ?>
						<?php $n = (int) $index; ?>
						<tr>
							<td>
								<input type="hidden" name="rules[<?php echo esc_attr( (string) $n ); ?>][id]" value="<?php echo esc_attr( (string) $rule['id'] ); ?>">
								<label><input type="checkbox" name="rules[<?php echo esc_attr( (string) $n ); ?>][active]" value="1" <?php checked( (bool) $rule['active'] ); ?>> <span class="screen-reader-text"><?php esc_html_e( 'Active', 'ttl-booking' ); ?></span></label>
							</td>
							<td>
								<input type="text" class="regular-text" name="rules[<?php echo esc_attr( (string) $n ); ?>][keywords]" value="<?php echo esc_attr( (string) $rule['keywords'] ); ?>" aria-label="<?php esc_attr_e( 'Keywords', 'ttl-booking' ); ?>">
							</td>
							<td>
								<textarea name="rules[<?php echo esc_attr( (string) $n ); ?>][answer]" rows="2" class="large-text" maxlength="1000" aria-label="<?php esc_attr_e( 'Answer', 'ttl-booking' ); ?>"><?php echo esc_textarea( (string) $rule['answer'] ); ?></textarea>
							</td>
						</tr>
					<?php endforeach; ?>
				</tbody>
			</table>

			<?php submit_button( __( 'Save bot settings', 'ttl-booking' ) ); ?>
		</form>
		<?php
	}

	/**
	 * Save handler (admin-post.php, action ttlb_chat_bot_save). Reads the form, saves it through the core, and redirects.
	 * On a rejected save, the submitted values are kept in the flash record and shown again.
	 *
	 * @return void
	 */
	public static function handle_save(): void {
		TTLB_Chat_Admin::begin_post( self::ACTION );
		$parsed = self::read_post();
		$notice = 'error';
		try {
			TTLB_Chat_Core::save_settings( $parsed['input'] );
			$notice = 'bot_saved';
		} catch ( TTLB_Api_Error $e ) {
			TTLB_Chat_Admin::flash_set( 'error', $e->getMessage(), array( 'form' => $parsed['form'] ) );
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat admin: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			TTLB_Chat_Admin::flash_set(
				'error',
				__( 'The bot settings could not be saved. Try again.', 'ttl-booking' ),
				array( 'form' => $parsed['form'] )
			);
		}
		TTLB_Chat_Admin::redirect( array( 'view' => 'bot', TTLB_Chat_Admin::NOTICE_ARG => $notice ) );
	}

	/**
	 * Builds the core input from the POST body, and the form values to show again. Blank rule rows are dropped from the
	 * input only. Count and length limits are left to the core, so an over-long keyword list is reported, not cut.
	 *
	 * @return array{input:array<string,mixed>,form:array<string,mixed>}
	 */
	private static function read_post(): array {
		$hours_on = isset( $_POST['hours_enabled'] );

		$days_text = array();
		foreach ( TTLB_Chat_Admin::post_rows( 'days' ) as $day ) {
			$days_text[] = is_string( $day ) ? $day : '';
		}
		$days = array_map(
			static function ( string $day ): int {
				return 1 === preg_match( '/^[0-9]$/D', $day ) ? (int) $day : -1;
			},
			$days_text
		);

		$ask_text = TTLB_Chat_Admin::post_text( 'askEmailAfter' );
		$ask      = 1 === preg_match( '/^[0-9]{1,2}$/D', $ask_text ) ? (int) $ask_text : -1;
		$start    = TTLB_Chat_Admin::post_text( 'start' );
		$end      = TTLB_Chat_Admin::post_text( 'end' );

		$rules_input = array();
		$rules_form  = array();
		foreach ( TTLB_Chat_Admin::post_rows( 'rules' ) as $row ) {
			if ( ! is_array( $row ) ) {
				continue;
			}
			$id       = self::text( $row, 'id' );
			$keywords = self::text( $row, 'keywords' );
			$answer   = self::text( $row, 'answer' );
			$active   = isset( $row['active'] );

			$rules_form[] = array(
				'id'       => $id,
				'keywords' => $keywords,
				'answer'   => $answer,
				'active'   => $active,
			);

			$pieces = array_values(
				array_filter(
					array_map( 'trim', explode( ',', $keywords ) ),
					static function ( string $piece ): bool {
						return '' !== $piece;
					}
				)
			);
			if ( array() === $pieces && '' === trim( $answer ) ) {
				continue;
			}
			$rules_input[] = array(
				'id'       => $id,
				'keywords' => $pieces,
				'answer'   => $answer,
				'active'   => $active,
			);
		}

		$input = array(
			'enabled'        => isset( $_POST['enabled'] ),
			'greeting'       => TTLB_Chat_Admin::post_text( 'greeting' ),
			'offlineMessage' => TTLB_Chat_Admin::post_text( 'offlineMessage' ),
			'askEmailAfter'  => $ask,
			'rules'          => $rules_input,
			'businessHours'  => $hours_on ? array(
				'days'  => $days,
				'start' => $start,
				'end'   => $end,
			) : null,
		);

		$form = array(
			'enabled'        => $input['enabled'],
			'greeting'       => $input['greeting'],
			'offlineMessage' => $input['offlineMessage'],
			'askEmailAfter'  => $ask_text,
			'hours_enabled'  => $hours_on,
			'days'           => array_map(
				'strval',
				array_values(
					array_filter(
						$days,
						static function ( int $day ): bool {
							return $day >= 0 && $day <= 6;
						}
					)
				)
			),
			'start'          => $start,
			'end'            => $end,
			'rules'          => $rules_form,
		);

		return array(
			'input' => $input,
			'form'  => $form,
		);
	}

	/**
	 * The form values for the stored settings.
	 *
	 * @param array<string,mixed> $settings Stored settings (normalised by the core).
	 * @return array<string,mixed>
	 */
	private static function form_from_settings( array $settings ): array {
		$hours = isset( $settings['businessHours'] ) && is_array( $settings['businessHours'] ) ? $settings['businessHours'] : null;
		$rules = array();
		foreach ( isset( $settings['rules'] ) && is_array( $settings['rules'] ) ? $settings['rules'] : array() as $rule ) {
			if ( ! is_array( $rule ) ) {
				continue;
			}
			$keywords = isset( $rule['keywords'] ) && is_array( $rule['keywords'] ) ? $rule['keywords'] : array();
			$rules[]  = array(
				'id'       => (string) ( $rule['id'] ?? '' ),
				'keywords' => implode( ', ', array_map( 'strval', $keywords ) ),
				'answer'   => (string) ( $rule['answer'] ?? '' ),
				'active'   => (bool) ( $rule['active'] ?? true ),
			);
		}
		return array(
			'enabled'        => (bool) ( $settings['enabled'] ?? true ),
			'greeting'       => (string) ( $settings['greeting'] ?? '' ),
			'offlineMessage' => (string) ( $settings['offlineMessage'] ?? '' ),
			'askEmailAfter'  => (string) ( $settings['askEmailAfter'] ?? 3 ),
			'hours_enabled'  => null !== $hours,
			'days'           => null !== $hours && isset( $hours['days'] ) && is_array( $hours['days'] ) ? array_map( 'strval', $hours['days'] ) : array( '1', '2', '3', '4', '5' ),
			'start'          => null !== $hours ? (string) ( $hours['start'] ?? '09:00' ) : '09:00',
			'end'            => null !== $hours ? (string) ( $hours['end'] ?? '17:00' ) : '17:00',
			'rules'          => $rules,
		);
	}

	/**
	 * A text value of an array, or ''.
	 *
	 * @param array<mixed,mixed> $row Array to read.
	 * @param string             $key Key.
	 * @return string
	 */
	private static function text( array $row, string $key ): string {
		return isset( $row[ $key ] ) && is_string( $row[ $key ] ) ? $row[ $key ] : '';
	}
}
