<?php
/**
 * Chat AI settings screen (TTL Booking > Chat > AI settings): key status, model, switch, a save form, key removal and a
 * connection test. Loaded by chat-admin.php.
 *
 * The key never leaves the server: the page shows its source and its last four characters only. The key field is
 * always blank, and nothing about the key goes to the flash record, a log or a notice.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Renders the AI screen and handles its three forms (save, remove key, test).
 */
final class TTLB_Chat_Admin_Ai {

	/** Nonce action and admin-post action of the save form. */
	const SAVE = 'ttlb_chat_ai_save';

	/** Nonce action and admin-post action of the remove-key form. */
	const REMOVE = 'ttlb_chat_ai_remove_key';

	/** Nonce action and admin-post action of the connection test form. */
	const TEST = 'ttlb_chat_ai_test';

	/**
	 * Prints the AI settings page content.
	 *
	 * @return void
	 */
	public static function render(): void {
		$status   = TTLB_Chat_Ai_Settings::status();
		$stored   = TTLB_Chat_Ai_Settings::stored();
		$constant = self::key_from_constant();
		$source   = array(
			'constant' => __( 'Set in wp-config.php (TTLB_GEMINI_KEY)', 'ttl-booking' ),
			'stored'   => __( 'Stored encrypted in the plugin settings', 'ttl-booking' ),
			'none'     => __( 'Not set', 'ttl-booking' ),
		);
		$yes = __( 'Yes', 'ttl-booking' );
		$no  = __( 'No', 'ttl-booking' );
		?>
		<h2><?php esc_html_e( 'AI settings', 'ttl-booking' ); ?></h2>
		<p class="description"><?php esc_html_e( 'The Gemini model that answers visitors when the bot rules do not match. The key itself is never shown again.', 'ttl-booking' ); ?></p>

		<?php if ( $status['needsReentry'] ) : ?>
			<div class="notice notice-warning"><p><?php esc_html_e( 'The saved key cannot be read on this server. Enter it again.', 'ttl-booking' ); ?></p></div>
		<?php endif; ?>
		<?php if ( $constant ) : ?>
			<div class="notice notice-info"><p><?php esc_html_e( 'The key is set in wp-config.php (TTLB_GEMINI_KEY). The key fields below are disabled.', 'ttl-booking' ); ?></p></div>
		<?php endif; ?>

		<table class="form-table" role="presentation">
			<tr><th scope="row"><?php esc_html_e( 'Key configured', 'ttl-booking' ); ?></th><td><?php echo esc_html( $status['configured'] ? $yes : $no ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Key source', 'ttl-booking' ); ?></th><td><?php echo esc_html( $source[ $status['source'] ] ?? $source['none'] ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Last 4 characters of the key', 'ttl-booking' ); ?></th><td><?php echo esc_html( null !== $status['last4'] ? $status['last4'] : '-' ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Model in use', 'ttl-booking' ); ?></th><td><code><?php echo esc_html( $status['model'] ); ?></code></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Switch on', 'ttl-booking' ); ?></th><td><?php echo esc_html( $status['enabled'] ? $yes : $no ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'AI replies active', 'ttl-booking' ); ?></th><td><?php echo esc_html( $status['active'] ? $yes : $no ); ?></td></tr>
		</table>

		<h3><?php esc_html_e( 'Key and model', 'ttl-booking' ); ?></h3>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
			<input type="hidden" name="action" value="<?php echo esc_attr( self::SAVE ); ?>">
			<?php wp_nonce_field( self::SAVE ); ?>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="ttlb-chat-ai-key"><?php esc_html_e( 'Gemini API key', 'ttl-booking' ); ?></label></th>
					<td>
						<input type="password" id="ttlb-chat-ai-key" name="apiKey" value="" class="regular-text" maxlength="200" autocomplete="off" <?php disabled( $constant ); ?> placeholder="<?php echo esc_attr( $status['configured'] ? __( 'Leave empty to keep the saved key', 'ttl-booking' ) : __( 'Paste the key', 'ttl-booking' ) ); ?>">
						<p class="description"><?php esc_html_e( 'Paste a new key to replace the saved one. Leave empty to keep it.', 'ttl-booking' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="ttlb-chat-ai-model"><?php esc_html_e( 'Model', 'ttl-booking' ); ?></label></th>
					<td>
						<input type="text" id="ttlb-chat-ai-model" name="model" value="<?php echo esc_attr( $stored['model'] ?? '' ); ?>" class="regular-text" maxlength="100" placeholder="<?php echo esc_attr( TTLB_Chat_Ai::DEFAULT_MODEL ); ?>">
						<p class="description"><?php esc_html_e( 'Leave empty to use the default model.', 'ttl-booking' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Switch', 'ttl-booking' ); ?></th>
					<td><label><input type="checkbox" name="enabled" value="1" <?php checked( $status['enabled'] ); ?>> <?php esc_html_e( 'Let the chat use the AI model', 'ttl-booking' ); ?></label></td>
				</tr>
			</table>
			<?php submit_button( __( 'Save AI settings', 'ttl-booking' ) ); ?>
		</form>

		<h3><?php esc_html_e( 'Remove the saved key', 'ttl-booking' ); ?></h3>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
			<input type="hidden" name="action" value="<?php echo esc_attr( self::REMOVE ); ?>">
			<?php wp_nonce_field( self::REMOVE ); ?>
			<p class="description"><?php esc_html_e( 'Deletes the key saved here. A key set in wp-config.php keeps working.', 'ttl-booking' ); ?></p>
			<p><button type="submit" class="button" <?php disabled( $constant ); ?>><?php esc_html_e( 'Remove saved key', 'ttl-booking' ); ?></button></p>
		</form>

		<h3><?php esc_html_e( 'Connection test', 'ttl-booking' ); ?></h3>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
			<input type="hidden" name="action" value="<?php echo esc_attr( self::TEST ); ?>">
			<?php wp_nonce_field( self::TEST ); ?>
			<p class="description"><?php esc_html_e( 'Sends one short message to the model with the key in use. Limited to 5 tests a minute.', 'ttl-booking' ); ?></p>
			<p><button type="submit" class="button" <?php disabled( ! $status['configured'] ); ?>><?php esc_html_e( 'Test the connection', 'ttl-booking' ); ?></button></p>
		</form>
		<?php
	}

	/**
	 * Save handler (admin-post.php, action ttlb_chat_ai_save). The key is read into the core call only and is not kept
	 * anywhere else. Without a key in the form the saved key is kept.
	 *
	 * @return void
	 */
	public static function handle_save(): void {
		TTLB_Chat_Admin::begin_post( self::SAVE );
		$input = array(
			'enabled' => isset( $_POST['enabled'] ),
			'model'   => trim( TTLB_Chat_Admin::post_text( 'model' ) ),
		);
		if ( ! self::key_from_constant() ) {
			$key = trim( TTLB_Chat_Admin::post_text( 'apiKey' ) );
			if ( '' !== $key ) {
				$input['apiKey'] = $key;
			}
		}
		$notice = 'error';
		try {
			TTLB_Chat_Ai_Settings::save( $input );
			$notice = 'ai_saved';
		} catch ( TTLB_Api_Error $e ) {
			TTLB_Chat_Admin::flash_set( 'error', $e->getMessage() );
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat admin: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			TTLB_Chat_Admin::flash_set( 'error', __( 'The AI settings could not be saved. Try again.', 'ttl-booking' ) );
		}
		TTLB_Chat_Admin::redirect( array( 'view' => 'ai', TTLB_Chat_Admin::NOTICE_ARG => $notice ) );
	}

	/**
	 * Remove-key handler (admin-post.php, action ttlb_chat_ai_remove_key).
	 *
	 * @return void
	 */
	public static function handle_remove_key(): void {
		TTLB_Chat_Admin::begin_post( self::REMOVE );
		$notice = 'error';
		try {
			TTLB_Chat_Ai_Settings::remove_key();
			$notice = 'key_removed';
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat admin: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			TTLB_Chat_Admin::flash_set( 'error', __( 'The saved key could not be removed. Try again.', 'ttl-booking' ) );
		}
		TTLB_Chat_Admin::redirect( array( 'view' => 'ai', TTLB_Chat_Admin::NOTICE_ARG => $notice ) );
	}

	/**
	 * Connection-test handler (admin-post.php, action ttlb_chat_ai_test). Shows ok, or the code, reason and detail the core
	 * returns. The core does not return the key.
	 *
	 * @return void
	 */
	public static function handle_test(): void {
		TTLB_Chat_Admin::begin_post( self::TEST );
		$notice = 'error';
		try {
			$result = TTLB_Chat_Ai_Settings::test_connection();
			if ( ! empty( $result['ok'] ) ) {
				TTLB_Chat_Admin::flash_set( 'success', '', array( 'test' => array() ) );
				$notice = 'ai_ok';
			} else {
				TTLB_Chat_Admin::flash_set(
					'error',
					'',
					array(
						'test' => array(
							'code'   => (string) ( $result['code'] ?? '' ),
							'reason' => (string) ( $result['reason'] ?? '' ),
							'detail' => (string) ( $result['detail'] ?? '' ),
						),
					)
				);
				$notice = 'ai_failed';
			}
		} catch ( TTLB_Api_Error $e ) {
			TTLB_Chat_Admin::flash_set( 'error', $e->getMessage() );
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat admin: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			TTLB_Chat_Admin::flash_set( 'error', __( 'The connection test could not be run. Try again.', 'ttl-booking' ) );
		}
		TTLB_Chat_Admin::redirect( array( 'view' => 'ai', TTLB_Chat_Admin::NOTICE_ARG => $notice ) );
	}

	/**
	 * True when the key comes from wp-config.php (TTLB_GEMINI_KEY). Then the key form is disabled.
	 *
	 * @return bool
	 */
	private static function key_from_constant(): bool {
		return 'constant' === TTLB_Chat_Ai_Settings::status()['source'];
	}
}
