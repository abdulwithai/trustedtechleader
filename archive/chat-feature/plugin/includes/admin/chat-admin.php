<?php
/**
 * Chat admin (TTL Booking > Chat): inbox, transcript, bot settings and AI settings. Entry file, loaded by
 * includes/chat/module.php.
 *
 * Every screen is server-rendered and escaped. Forms POST to admin-post.php with a nonce and the manage_options check.
 * After a save, the redirect carries a fixed code in ttlb_notice. Any text to show (a core error message, a connection
 * test result) is kept in a short-lived record for the current user (see flash_set()), never in the URL.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/chat-bot.php';
require_once __DIR__ . '/chat-ai.php';

/**
 * The Chat submenu, the inbox and transcript screens, the reply and status handlers, and the shared helpers used by the
 * bot and AI screens.
 */
final class TTLB_Chat_Admin {

	/** Submenu slug. */
	const SLUG = 'ttlb-chat';

	/** Query arg that names the fixed notice to show after a redirect. */
	const NOTICE_ARG = 'ttlb_notice';

	/** Seconds a flash record lives. It is removed when shown. */
	const FLASH_TTL = 120;

	/** Notice codes and their fixed texts. Any other code in the URL is ignored. */
	const NOTICES = array(
		'replied'     => 'Reply sent.',
		'closed'      => 'Conversation closed.',
		'reopened'    => 'Conversation reopened.',
		'bot_saved'   => 'Bot settings saved.',
		'ai_saved'    => 'AI settings saved.',
		'key_removed' => 'The saved Gemini key was removed.',
		'ai_ok'       => 'The connection test passed. The model answered.',
		'ai_failed'   => 'The connection test failed.',
		'error'       => 'The request could not be completed.',
	);

	/**
	 * Adds the Chat submenu under the parent menu. Called from the ttlb_admin_menu action.
	 *
	 * @param string $parent_slug Parent menu slug (ttlb).
	 * @return void
	 */
	public static function register( string $parent_slug ): void {
		add_submenu_page(
			$parent_slug,
			__( 'Chat', 'ttl-booking' ),
			__( 'Chat', 'ttl-booking' ),
			'manage_options',
			self::SLUG,
			array( __CLASS__, 'render' )
		);
	}

	/**
	 * Renders the page: the tabs, the notice, then the view named by the view arg (inbox by default).
	 *
	 * @return void
	 */
	public static function render(): void {
		self::guard();
		$view    = self::get_text( 'view' );
		$current = in_array( $view, array( 'bot', 'ai' ), true ) ? $view : 'inbox';
		$flash   = self::flash_take();
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Chat', 'ttl-booking' ); ?></h1>
			<nav class="nav-tab-wrapper" aria-label="<?php esc_attr_e( 'Chat sections', 'ttl-booking' ); ?>">
				<?php self::tab( 'inbox', __( 'Inbox', 'ttl-booking' ), $current ); ?>
				<?php self::tab( 'bot', __( 'Bot settings', 'ttl-booking' ), $current ); ?>
				<?php self::tab( 'ai', __( 'AI settings', 'ttl-booking' ), $current ); ?>
			</nav>
			<?php self::show_notice( $flash ); ?>
			<?php
			if ( 'bot' === $view ) {
				TTLB_Chat_Admin_Bot::render( $flash );
			} elseif ( 'ai' === $view ) {
				TTLB_Chat_Admin_Ai::render();
			} elseif ( 'conversation' === $view ) {
				self::render_conversation();
			} else {
				self::render_inbox();
			}
			?>
		</div>
		<?php
	}

	/**
	 * Handles the owner reply form (admin-post.php, action ttlb_chat_reply).
	 *
	 * @return void
	 */
	public static function handle_reply(): void {
		self::begin_post( 'ttlb_chat_reply' );
		$id     = self::post_text( 'id' );
		$notice = 'error';
		if ( self::valid_id( $id ) ) {
			try {
				TTLB_Chat_Core::reply( $id, self::post_text( 'text' ) );
				$notice = 'replied';
			} catch ( TTLB_Api_Error $e ) {
				self::flash_set( 'error', $e->getMessage() );
			} catch ( Throwable $e ) {
				error_log( 'TTLB chat admin: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				self::flash_set( 'error', __( 'The reply could not be saved. Try again.', 'ttl-booking' ) );
			}
			self::redirect( array( 'view' => 'conversation', 'id' => $id, self::NOTICE_ARG => $notice ) );
		}
		self::flash_set( 'error', __( 'That conversation was not found.', 'ttl-booking' ) );
		self::redirect( array( 'view' => 'inbox', self::NOTICE_ARG => $notice ) );
	}

	/**
	 * Handles the close or reopen form (admin-post.php, action ttlb_chat_status).
	 *
	 * @return void
	 */
	public static function handle_status(): void {
		self::begin_post( 'ttlb_chat_status' );
		$id     = self::post_text( 'id' );
		$status = self::post_text( 'status' );
		$notice = 'error';
		if ( self::valid_id( $id ) ) {
			try {
				TTLB_Chat_Core::set_status( $id, $status );
				$notice = 'closed' === $status ? 'closed' : 'reopened';
			} catch ( TTLB_Api_Error $e ) {
				self::flash_set( 'error', $e->getMessage() );
			} catch ( Throwable $e ) {
				error_log( 'TTLB chat admin: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				self::flash_set( 'error', __( 'The status could not be changed. Try again.', 'ttl-booking' ) );
			}
			self::redirect( array( 'view' => 'conversation', 'id' => $id, self::NOTICE_ARG => $notice ) );
		}
		self::flash_set( 'error', __( 'That conversation was not found.', 'ttl-booking' ) );
		self::redirect( array( 'view' => 'inbox', self::NOTICE_ARG => $notice ) );
	}

	/**
	 * Inline CSS for the message text (pre-wrap), added to the WordPress admin stylesheet on this page only.
	 *
	 * @return void
	 */
	public static function styles(): void {
		if ( self::SLUG === self::get_text( 'page' ) ) {
			wp_add_inline_style( 'wp-admin', '.ttlb-chat-text{white-space:pre-wrap;word-wrap:break-word;margin:0}' );
		}
	}

	/**
	 * Stops anyone without manage_options. Used by the page and by every handler.
	 *
	 * @return void
	 */
	public static function guard(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to manage the chat.', 'ttl-booking' ), 403 );
		}
	}

	/**
	 * Start of every POST handler: the nonce first, then the capability.
	 *
	 * @param string $action Nonce action.
	 * @return void
	 */
	public static function begin_post( string $action ): void {
		check_admin_referer( $action );
		self::guard();
	}

	/**
	 * Reads a text field of the POST body, unslashed. Anything that is not a string becomes ''.
	 *
	 * @param string $key Field name.
	 * @return string
	 */
	public static function post_text( string $key ): string {
		$value = isset( $_POST[ $key ] ) ? wp_unslash( $_POST[ $key ] ) : '';
		return is_string( $value ) ? $value : '';
	}

	/**
	 * Reads an array field of the POST body, unslashed. Anything else becomes an empty array.
	 *
	 * @param string $key Field name.
	 * @return array<int|string,mixed>
	 */
	public static function post_rows( string $key ): array {
		$value = isset( $_POST[ $key ] ) ? wp_unslash( $_POST[ $key ] ) : array();
		return is_array( $value ) ? $value : array();
	}

	/**
	 * Reads a text field of the query string, unslashed. Anything that is not a string becomes ''.
	 *
	 * @param string $key Field name.
	 * @return string
	 */
	public static function get_text( string $key ): string {
		$value = isset( $_GET[ $key ] ) ? wp_unslash( $_GET[ $key ] ) : '';
		return is_string( $value ) ? $value : '';
	}

	/**
	 * True for a conversation id as the core issues it (36 characters, lower-case hex and dashes).
	 *
	 * @param string $id Candidate id.
	 * @return bool
	 */
	public static function valid_id( string $id ): bool {
		return 1 === preg_match( '/^[0-9a-f-]{36}$/', $id );
	}

	/**
	 * URL of a Chat screen with the given query args.
	 *
	 * @param array<string,string> $args Query args (view, id, ttlb_notice).
	 * @return string
	 */
	public static function url( array $args ): string {
		return add_query_arg( array_merge( array( 'page' => self::SLUG ), $args ), admin_url( 'admin.php' ) );
	}

	/**
	 * Redirects to a Chat screen and ends the request.
	 *
	 * @param array<string,string> $args Query args.
	 * @return void
	 */
	public static function redirect( array $args ): void {
		wp_safe_redirect( self::url( $args ) );
		exit;
	}

	/**
	 * Formats an ISO 8601 instant in the site's date and time format. A bad value shows a dash.
	 *
	 * @param string $iso Instant.
	 * @return string
	 */
	public static function when( string $iso ): string {
		$ts = strtotime( $iso );
		if ( false === $ts ) {
			return '-';
		}
		return wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), $ts );
	}

	/**
	 * Keeps a short-lived message (and optional form values or test result) for the current user's next page view.
	 *
	 * @param string               $type    success or error.
	 * @param string               $message Text. Shown as-is, escaped on output.
	 * @param array<string,mixed>  $extra   Optional extra data: form (bot values) or test (AI test result).
	 * @return void
	 */
	public static function flash_set( string $type, string $message, array $extra = array() ): void {
		set_transient( self::flash_key(), array_merge( array( 'type' => $type, 'message' => $message ), $extra ), self::FLASH_TTL );
	}

	/**
	 * Reads and deletes the current user's flash record.
	 *
	 * @return array<string,mixed>|null
	 */
	public static function flash_take(): ?array {
		$data = get_transient( self::flash_key() );
		delete_transient( self::flash_key() );
		return is_array( $data ) ? $data : null;
	}

	/**
	 * Transient key of the current user's flash record.
	 *
	 * @return string
	 */
	private static function flash_key(): string {
		return 'ttlb_chat_flash_' . get_current_user_id();
	}

	/**
	 * Prints one tab link of the Chat page.
	 *
	 * @param string $view    Tab key.
	 * @param string $label   Tab label.
	 * @param string $current Active tab key.
	 * @return void
	 */
	private static function tab( string $view, string $label, string $current ): void {
		?>
		<a href="<?php echo esc_url( self::url( array( 'view' => $view ) ) ); ?>" class="nav-tab<?php echo $current === $view ? ' nav-tab-active' : ''; ?>"><?php echo esc_html( $label ); ?></a>
		<?php
	}

	/**
	 * Prints the notice named by ttlb_notice. Only the codes in NOTICES are shown. The error code shows the flash message.
	 *
	 * @param array<string,mixed>|null $flash The flash record, or null.
	 * @return void
	 */
	private static function show_notice( ?array $flash ): void {
		$code = self::get_text( self::NOTICE_ARG );
		if ( '' === $code || ! isset( self::NOTICES[ $code ] ) ) {
			return;
		}
		$is_error = in_array( $code, array( 'error', 'ai_failed' ), true );
		$message  = self::NOTICES[ $code ];
		if ( 'error' === $code && null !== $flash && '' !== (string) ( $flash['message'] ?? '' ) ) {
			$message = (string) $flash['message'];
		}
		$test = null !== $flash && isset( $flash['test'] ) && is_array( $flash['test'] ) ? $flash['test'] : array();
		?>
		<div class="notice notice-<?php echo $is_error ? 'error' : 'success'; ?> is-dismissible">
			<p><?php echo esc_html( $message ); ?></p>
			<?php
			$labels = array(
				'code'   => __( 'Code', 'ttl-booking' ),
				'reason' => __( 'Reason', 'ttl-booking' ),
				'detail' => __( 'Detail', 'ttl-booking' ),
			);
			foreach ( $labels as $key => $label ) {
				if ( isset( $test[ $key ] ) && '' !== (string) $test[ $key ] ) {
					?>
					<p><?php echo esc_html( $label . ': ' . (string) $test[ $key ] ); ?></p>
					<?php
				}
			}
			?>
		</div>
		<?php
	}

	/**
	 * The inbox: a status filter and a search box (GET), then the table of conversations.
	 *
	 * @return void
	 */
	private static function render_inbox(): void {
		$status = self::get_text( 'status' );
		if ( ! in_array( $status, array( 'open', 'closed', 'all' ), true ) ) {
			$status = 'open';
		}
		$q     = mb_substr( sanitize_text_field( self::get_text( 'q' ) ), 0, 100, 'UTF-8' );
		$rows  = array();
		$error = '';
		try {
			$rows = TTLB_Chat_Core::inbox( $status, $q );
		} catch ( TTLB_Api_Error $e ) {
			$error = $e->getMessage();
		} catch ( Throwable $e ) {
			error_log( 'TTLB chat admin: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			$error = __( 'The inbox could not be loaded.', 'ttl-booking' );
		}
		$options = array(
			'open'   => __( 'Open', 'ttl-booking' ),
			'closed' => __( 'Closed', 'ttl-booking' ),
			'all'    => __( 'All', 'ttl-booking' ),
		);
		?>
		<form method="get" action="<?php echo esc_url( admin_url( 'admin.php' ) ); ?>">
			<input type="hidden" name="page" value="<?php echo esc_attr( self::SLUG ); ?>">
			<input type="hidden" name="view" value="inbox">
			<p>
				<label for="ttlb-chat-status"><?php esc_html_e( 'Status', 'ttl-booking' ); ?></label>
				<select id="ttlb-chat-status" name="status">
					<?php foreach ( $options as $value => $label ) : ?>
						<option value="<?php echo esc_attr( $value ); ?>" <?php selected( $status, $value ); ?>><?php echo esc_html( $label ); ?></option>
					<?php endforeach; ?>
				</select>
				<label for="ttlb-chat-q"><?php esc_html_e( 'Search', 'ttl-booking' ); ?></label>
				<input type="search" id="ttlb-chat-q" name="q" maxlength="100" class="regular-text" value="<?php echo esc_attr( $q ); ?>">
				<button type="submit" class="button"><?php esc_html_e( 'Filter', 'ttl-booking' ); ?></button>
			</p>
		</form>

		<?php if ( '' !== $error ) : ?>
			<div class="notice notice-error"><p><?php echo esc_html( $error ); ?></p></div>
		<?php endif; ?>

		<table class="widefat striped">
			<thead>
				<tr>
					<th scope="col"><?php esc_html_e( 'Name', 'ttl-booking' ); ?></th>
					<th scope="col"><?php esc_html_e( 'Email', 'ttl-booking' ); ?></th>
					<th scope="col"><?php esc_html_e( 'Status', 'ttl-booking' ); ?></th>
					<th scope="col"><?php esc_html_e( 'Unread', 'ttl-booking' ); ?></th>
					<th scope="col"><?php esc_html_e( 'Last activity', 'ttl-booking' ); ?></th>
					<th scope="col"><?php esc_html_e( 'Messages', 'ttl-booking' ); ?></th>
					<th scope="col"><?php esc_html_e( 'Preview', 'ttl-booking' ); ?></th>
				</tr>
			</thead>
			<tbody>
				<?php if ( array() === $rows ) : ?>
					<tr><td colspan="7"><?php esc_html_e( 'No conversations match.', 'ttl-booking' ); ?></td></tr>
				<?php endif; ?>
				<?php foreach ( $rows as $row ) : ?>
					<tr>
						<td>
							<a href="<?php echo esc_url( self::url( array( 'view' => 'conversation', 'id' => (string) $row['id'] ) ) ); ?>"><?php echo esc_html( '' !== (string) $row['name'] ? (string) $row['name'] : __( '(no name)', 'ttl-booking' ) ); ?></a>
						</td>
						<td><?php echo esc_html( '' !== (string) $row['email'] ? (string) $row['email'] : '-' ); ?></td>
						<td><?php echo esc_html( (string) $row['status'] ); ?></td>
						<td><?php echo esc_html( (string) (int) $row['unread'] ); ?></td>
						<td><?php echo esc_html( self::when( (string) $row['lastActivityAt'] ) ); ?></td>
						<td><?php echo esc_html( (string) (int) $row['messageCount'] ); ?></td>
						<td><?php echo esc_html( (string) $row['preview'] ); ?></td>
					</tr>
				<?php endforeach; ?>
			</tbody>
		</table>
		<?php
	}

	/**
	 * One transcript: the details, the messages, the reply form and the close or reopen form.
	 *
	 * @return void
	 */
	private static function render_conversation(): void {
		$id    = self::get_text( 'id' );
		$conv  = null;
		$error = '';
		if ( ! self::valid_id( $id ) ) {
			$error = __( 'That conversation was not found.', 'ttl-booking' );
		} else {
			try {
				$conv = TTLB_Chat_Core::conversation( $id );
			} catch ( TTLB_Api_Error $e ) {
				$error = $e->getMessage();
			} catch ( Throwable $e ) {
				error_log( 'TTLB chat admin: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				$error = __( 'The conversation could not be loaded.', 'ttl-booking' );
			}
		}
		?>
		<p><a href="<?php echo esc_url( self::url( array( 'view' => 'inbox' ) ) ); ?>">&larr; <?php esc_html_e( 'Back to the inbox', 'ttl-booking' ); ?></a></p>
		<?php
		if ( null === $conv ) {
			?>
			<div class="notice notice-error"><p><?php echo esc_html( $error ); ?></p></div>
			<?php
			return;
		}
		$source = null === $conv['source'] ? '' : (string) ( wp_json_encode( $conv['source'], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) ?: '' );
		$is_open = 'open' === $conv['status'];
		?>
		<h2><?php esc_html_e( 'Conversation', 'ttl-booking' ); ?></h2>
		<table class="form-table" role="presentation">
			<tr><th scope="row"><?php esc_html_e( 'Status', 'ttl-booking' ); ?></th><td><?php echo esc_html( (string) $conv['status'] ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Name', 'ttl-booking' ); ?></th><td><?php echo esc_html( '' !== (string) $conv['name'] ? (string) $conv['name'] : '-' ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Email', 'ttl-booking' ); ?></th><td><?php echo esc_html( '' !== (string) $conv['email'] ? (string) $conv['email'] : '-' ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Lead', 'ttl-booking' ); ?></th><td><?php echo esc_html( null !== $conv['leadId'] && '' !== (string) $conv['leadId'] ? (string) $conv['leadId'] : 'none' ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Created', 'ttl-booking' ); ?></th><td><?php echo esc_html( self::when( (string) $conv['createdAt'] ) ); ?></td></tr>
			<tr><th scope="row"><?php esc_html_e( 'Last activity', 'ttl-booking' ); ?></th><td><?php echo esc_html( self::when( (string) $conv['lastActivityAt'] ) ); ?></td></tr>
			<?php if ( null !== $conv['closedAt'] ) : ?>
				<tr><th scope="row"><?php esc_html_e( 'Closed', 'ttl-booking' ); ?></th><td><?php echo esc_html( self::when( (string) $conv['closedAt'] ) ); ?></td></tr>
			<?php endif; ?>
			<?php if ( '' !== $source ) : ?>
				<tr><th scope="row"><?php esc_html_e( 'Source', 'ttl-booking' ); ?></th><td><pre class="ttlb-chat-text"><?php echo esc_html( $source ); ?></pre></td></tr>
			<?php endif; ?>
		</table>

		<h2><?php esc_html_e( 'Messages', 'ttl-booking' ); ?></h2>
		<table class="widefat striped">
			<thead>
				<tr>
					<th scope="col"><?php esc_html_e( 'Sender', 'ttl-booking' ); ?></th>
					<th scope="col"><?php esc_html_e( 'Time', 'ttl-booking' ); ?></th>
					<th scope="col"><?php esc_html_e( 'Message', 'ttl-booking' ); ?></th>
				</tr>
			</thead>
			<tbody>
				<?php if ( array() === $conv['messages'] ) : ?>
					<tr><td colspan="3"><?php esc_html_e( 'No messages.', 'ttl-booking' ); ?></td></tr>
				<?php endif; ?>
				<?php foreach ( $conv['messages'] as $message ) : ?>
					<tr>
						<td><?php echo esc_html( self::sender_label( (string) $message['from'] ) ); ?></td>
						<td><?php echo esc_html( self::when( (string) $message['at'] ) ); ?></td>
						<td><div class="ttlb-chat-text"><?php echo esc_html( (string) $message['text'] ); ?></div></td>
					</tr>
				<?php endforeach; ?>
			</tbody>
		</table>

		<h2><?php esc_html_e( 'Reply', 'ttl-booking' ); ?></h2>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
			<input type="hidden" name="action" value="ttlb_chat_reply">
			<input type="hidden" name="id" value="<?php echo esc_attr( (string) $conv['id'] ); ?>">
			<?php wp_nonce_field( 'ttlb_chat_reply' ); ?>
			<p>
				<label for="ttlb-chat-reply-text"><?php esc_html_e( 'Your reply', 'ttl-booking' ); ?></label><br>
				<textarea id="ttlb-chat-reply-text" name="text" rows="4" class="large-text" maxlength="2000" required></textarea>
			</p>
			<p><button type="submit" class="button button-primary"><?php esc_html_e( 'Send reply', 'ttl-booking' ); ?></button></p>
		</form>

		<h2><?php esc_html_e( 'Status', 'ttl-booking' ); ?></h2>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
			<input type="hidden" name="action" value="ttlb_chat_status">
			<input type="hidden" name="id" value="<?php echo esc_attr( (string) $conv['id'] ); ?>">
			<input type="hidden" name="status" value="<?php echo esc_attr( $is_open ? 'closed' : 'open' ); ?>">
			<?php wp_nonce_field( 'ttlb_chat_status' ); ?>
			<p>
				<button type="submit" class="button"><?php echo esc_html( $is_open ? __( 'Close conversation', 'ttl-booking' ) : __( 'Reopen conversation', 'ttl-booking' ) ); ?></button>
			</p>
		</form>
		<?php
	}

	/**
	 * Label for a message sender.
	 *
	 * @param string $from visitor, bot or owner.
	 * @return string
	 */
	private static function sender_label( string $from ): string {
		switch ( $from ) {
			case 'visitor':
				return __( 'Visitor', 'ttl-booking' );
			case 'bot':
				return __( 'Automatic reply', 'ttl-booking' );
			case 'owner':
				return __( 'Reply from us', 'ttl-booking' );
			default:
				return __( 'Unknown', 'ttl-booking' );
		}
	}
}

if ( ! has_action( 'ttlb_admin_menu', array( 'TTLB_Chat_Admin', 'register' ) ) ) {
	add_action( 'ttlb_admin_menu', array( 'TTLB_Chat_Admin', 'register' ) );
	add_action( 'admin_post_ttlb_chat_reply', array( 'TTLB_Chat_Admin', 'handle_reply' ) );
	add_action( 'admin_post_ttlb_chat_status', array( 'TTLB_Chat_Admin', 'handle_status' ) );
	add_action( 'admin_post_ttlb_chat_bot_save', array( 'TTLB_Chat_Admin_Bot', 'handle_save' ) );
	add_action( 'admin_post_ttlb_chat_ai_save', array( 'TTLB_Chat_Admin_Ai', 'handle_save' ) );
	add_action( 'admin_post_ttlb_chat_ai_remove_key', array( 'TTLB_Chat_Admin_Ai', 'handle_remove_key' ) );
	add_action( 'admin_post_ttlb_chat_ai_test', array( 'TTLB_Chat_Admin_Ai', 'handle_test' ) );
	add_action( 'admin_enqueue_scripts', array( 'TTLB_Chat_Admin', 'styles' ) );
}
