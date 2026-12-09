<?php
/**
 * Outgoing email through wp_mail. Never throws. Attachments stay in memory: nothing is written to disk.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Sends HTML mail with an optional text part and an optional in-memory ICS attachment.
 */
final class TTLB_Mail {

	/** SMTP timeout in seconds, set through the phpmailer_init hook. */
	const TIMEOUT = 10;

	/** @var array<string,mixed>|null Extra parts for the mail being sent (text part, attachment). */
	private static $pending = null;

	/** @var bool Whether the phpmailer_init hook is attached. */
	private static $hooked = false;

	/**
	 * Whether email is likely to work: a valid admin address and wp_mail present. WordPress does not expose the transport,
	 * so this is a configuration check, not a delivery test. Set TTLB_MAIL_DISABLED to true to report false.
	 *
	 * @return bool
	 */
	public static function configured(): bool {
		TTLB_Util::ensure_runtime();
		if ( defined( 'TTLB_MAIL_DISABLED' ) && TTLB_MAIL_DISABLED === true ) {
			return false;
		}
		return function_exists( 'wp_mail' ) && TTLB_Util::is_valid_email( (string) get_option( 'admin_email', '' ) );
	}

	/**
	 * Sends one message.
	 *
	 * @param string|string[] $to      Recipient address(es). Invalid addresses are dropped.
	 * @param string          $subject Subject. Line breaks are replaced by spaces.
	 * @param string          $html    HTML body.
	 * @param string          $text    Plain-text part (optional).
	 * @param array<string,mixed> $opts Keys: reply_to (email), ics (array with filename, content, method).
	 * @return bool True when wp_mail accepted the message.
	 */
	public static function send( $to, string $subject, string $html, string $text = '', array $opts = array() ): bool {
		try {
			TTLB_Util::ensure_runtime();
			$list = array_values( array_filter( array_map( 'trim', (array) $to ), array( 'TTLB_Util', 'is_valid_email' ) ) );
			if ( array() === $list ) {
				return false;
			}
			$subject = TTLB_Util::clip( trim( (string) preg_replace( '/[\r\n\t]+/', ' ', $subject ) ), 300 );

			$headers = array( 'Content-Type: text/html; charset=UTF-8' );
			$from    = self::from_address();
			if ( '' !== $from ) {
				$headers[] = 'From: ' . self::from_name() . ' <' . $from . '>';
			}
			if ( isset( $opts['reply_to'] ) && TTLB_Util::is_valid_email( $opts['reply_to'] ) ) {
				$headers[] = 'Reply-To: ' . $opts['reply_to'];
			}

			self::$pending = array(
				'text'   => $text,
				'sender' => $from,
				'ics'    => isset( $opts['ics'] ) && is_array( $opts['ics'] ) ? $opts['ics'] : null,
			);
			if ( ! self::$hooked ) {
				add_action( 'phpmailer_init', array( __CLASS__, 'on_phpmailer_init' ) );
				self::$hooked = true;
			}
			if ( self::capturing() ) {
				self::capture( $list, $subject, $html, $text, $opts );
				self::$pending = null;
				return true;
			}
			$ok = wp_mail( $list, $subject, $html, $headers );
			self::$pending = null;
			return (bool) $ok;
		} catch ( Throwable $e ) {
			self::$pending = null;
			error_log( 'TTLB mail: send failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return false;
		}
	}

	/**
	 * Address mail is sent from, and the envelope sender: booking@<host of public_site_url>, as the Node service did.
	 * The filter ttlb_mail_from can replace it. An empty or invalid result means WordPress defaults apply.
	 *
	 * @return string
	 */
	public static function from_address(): string {
		$host = wp_parse_url( (string) TTLB_Settings::get( 'public_site_url' ), PHP_URL_HOST );
		$addr = is_string( $host ) && '' !== $host ? 'booking@' . strtolower( $host ) : '';
		$addr = apply_filters( 'ttlb_mail_from', $addr );
		return is_string( $addr ) && TTLB_Util::is_valid_email( $addr ) ? $addr : '';
	}

	/**
	 * Display name for the From header: the owner name, without characters that would break the header.
	 *
	 * @return string
	 */
	public static function from_name(): string {
		$name = trim( (string) preg_replace( '/[\r\n\t<>",]+/', ' ', (string) TTLB_Settings::get( 'owner_name' ) ) );
		return '' === $name ? 'Trusted Tech Leader' : $name;
	}

	/**
	 * Test hook: messages go to the option ttlb_mail_outbox (newest last, max 50, addresses and bodies as sent) instead of
	 * wp_mail. Active only when BOTH hold:
	 *  - the option ttlb_mail_capture is truthy (wp option update ttlb_mail_capture 1), and
	 *  - the constant TTLB_ALLOW_CAPTURE is true, OR the environment type is local or development.
	 * The local Docker stack sets WP_ENVIRONMENT_TYPE=local, so the local tests work. On production (environment type
	 * production, no constant) the option is ignored and mail is always sent.
	 *
	 * @return bool
	 */
	public static function capturing(): bool {
		if ( ! get_option( 'ttlb_mail_capture', false ) ) {
			return false;
		}
		return ( defined( 'TTLB_ALLOW_CAPTURE' ) && true === constant( 'TTLB_ALLOW_CAPTURE' ) ) || TTLB_Util::is_local_env();
	}

	/**
	 * Stores one message in the capture outbox (see capturing()).
	 *
	 * @param string[]            $to      Recipients.
	 * @param string              $subject Subject.
	 * @param string              $html    HTML body.
	 * @param string              $text    Text body.
	 * @param array<string,mixed> $opts    Send options (reply_to, ics).
	 * @return void
	 */
	private static function capture( array $to, string $subject, string $html, string $text, array $opts ): void {
		$box = get_option( 'ttlb_mail_outbox', array() );
		$box = is_array( $box ) ? $box : array();
		$ics = isset( $opts['ics'] ) && is_array( $opts['ics'] ) ? $opts['ics'] : null;
		$box[] = array(
			'at'       => gmdate( 'c' ),
			'to'       => $to,
			'subject'  => $subject,
			'html'     => $html,
			'text'     => $text,
			'reply_to' => isset( $opts['reply_to'] ) ? (string) $opts['reply_to'] : '',
			'ics'      => null === $ics ? null : array(
				'method'   => (string) ( $ics['method'] ?? 'REQUEST' ),
				'filename' => (string) ( $ics['filename'] ?? '' ),
				'content'  => (string) ( $ics['content'] ?? '' ),
			),
		);
		update_option( 'ttlb_mail_outbox', array_slice( $box, -50 ), false );
	}

	/**
	 * phpmailer_init callback. Adds the text part, the in-memory attachment and the SMTP timeout for the current send only.
	 *
	 * @param object $phpmailer PHPMailer instance.
	 * @return void
	 */
	public static function on_phpmailer_init( $phpmailer ): void {
		if ( ! is_array( self::$pending ) || ! is_object( $phpmailer ) ) {
			return;
		}
		if ( ! empty( self::$pending['sender'] ) ) {
			$phpmailer->Sender = (string) self::$pending['sender']; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.PropertyNotSnakeCase
		}
		$phpmailer->Timeout = self::TIMEOUT; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.PropertyNotSnakeCase
		if ( '' !== self::$pending['text'] ) {
			$phpmailer->AltBody = self::$pending['text']; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.PropertyNotSnakeCase
		}
		$ics = self::$pending['ics'];
		if ( is_array( $ics ) && isset( $ics['filename'], $ics['content'] ) ) {
			$method = isset( $ics['method'] ) && preg_match( '/^[A-Z]+$/', (string) $ics['method'] ) ? (string) $ics['method'] : 'REQUEST';
			$phpmailer->addStringAttachment( (string) $ics['content'], (string) $ics['filename'], 'base64', 'text/calendar; charset=utf-8; method=' . $method );
		}
	}
}
