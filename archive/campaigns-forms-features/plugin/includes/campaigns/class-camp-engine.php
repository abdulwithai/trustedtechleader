<?php
/**
 * Campaign engine. Port of booking-server/src/features/campaigns/engine.mjs onto MariaDB tables.
 *
 * The tick (WP-cron every minute, or `wp ttlb campaigns tick [--now=<ISO>]`) runs under a MySQL GET_LOCK, so two ticks never
 * overlap. Steps, in order: recover stuck sends, enrol triggers, then (only with a postal address) broadcasts, drips, review
 * requests, the send loop and broadcast completion, then prune.
 *
 * Send rules (same as the Node service): at most CAMPAIGN_MAX_PER_HOUR emails in a rolling hour, and a 60th of that per tick.
 * A 429, 5xx or pre-send error pauses sending for 15 minutes with no attempt used. An ambiguous failure (no HTTP status) marks the
 * email failed, never resends it, and pauses sending for 5 minutes. Suppression is checked before every send.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Raised by the transport. http_status is set when the provider answered; before_send is true when nothing was submitted.
 */
final class TTLB_Camp_Send_Error extends RuntimeException {

	/** @var int|null */
	public $http_status;

	/** @var bool */
	public $before_send;

	/** @var string Short code for the outbox row (for example not_submitted); empty for the default. */
	public $code;

	/**
	 * @param string   $message     Message without addresses or bodies.
	 * @param int|null $http_status HTTP status when known.
	 * @param bool     $before_send True when the message was never submitted.
	 * @param string   $code        Optional short code for the outbox row.
	 */
	public function __construct( string $message, ?int $http_status = null, bool $before_send = false, string $code = '' ) {
		parent::__construct( $message );
		$this->http_status = $http_status;
		$this->before_send = $before_send;
		$this->code        = $code;
	}
}

/**
 * Transport seam. The default is wp_mail through TTLB_Mail. The filter `ttlb_campaign_transport` may return an object with
 * configured(): bool and send(array): void (used by tests and by any future provider).
 */
final class TTLB_Camp_Transport {

	/** @var string|null Message of the wp_mail_failed action during the current send (null when none). */
	private static $mail_error = null;

	/**
	 * The override object or null.
	 *
	 * @return object|null
	 */
	private static function custom(): ?object {
		$custom = apply_filters( 'ttlb_campaign_transport', null );
		return is_object( $custom ) && method_exists( $custom, 'send' ) && method_exists( $custom, 'configured' ) ? $custom : null;
	}

	/**
	 * Whether email can be sent.
	 *
	 * @return bool
	 */
	public static function configured(): bool {
		$custom = self::custom();
		return null !== $custom ? (bool) $custom->configured() : TTLB_Mail::configured();
	}

	/**
	 * Sends one message. Throws TTLB_Camp_Send_Error when the message was not accepted.
	 *
	 * @param array{to:string,subject:string,html:string,text:string} $message Message.
	 * @return void
	 * @throws TTLB_Camp_Send_Error
	 */
	public static function send( array $message ): void {
		$custom = self::custom();
		if ( null !== $custom ) {
			$ok = $custom->send( $message );
			if ( false === $ok ) {
				throw new TTLB_Camp_Send_Error( 'transport returned false' );
			}
			return;
		}
		self::$mail_error = null;
		add_action( 'wp_mail_failed', array( __CLASS__, 'capture_mail_error' ), 10, 1 );
		try {
			$ok = TTLB_Mail::send( $message['to'], $message['subject'], $message['html'], $message['text'] );
		} finally {
			remove_action( 'wp_mail_failed', array( __CLASS__, 'capture_mail_error' ), 10 );
		}
		$error             = self::$mail_error;
		self::$mail_error  = null;
		if ( $ok ) {
			return;
		}
		if ( null !== $error && self::failed_before_send( $error ) ) {
			// Connect, authentication, DNS or timeout before the message was handed over: nothing was submitted, so the
			// email stays queued and the run pauses, as for a 429.
			throw new TTLB_Camp_Send_Error( 'mail not submitted', null, true, 'not_submitted' );
		}
		// Anything else: wp_mail gives no status, so the message may have been accepted. Treated as ambiguous, never resent.
		throw new TTLB_Camp_Send_Error( 'wp_mail returned false' );
	}

	/**
	 * Records the message of a wp_mail_failed action during one send.
	 *
	 * @param mixed $error WP_Error from wp_mail (or anything else).
	 * @return void
	 */
	public static function capture_mail_error( $error ): void {
		self::$mail_error = $error instanceof WP_Error ? $error->get_error_message() : '';
	}

	/**
	 * True when a wp_mail failure message says the message was never handed to a server: no mail function, connection or
	 * authentication failed, DNS failed, or the connection timed out. Anything else (including a refusal after DATA) is
	 * treated as ambiguous by the caller. The matching is on PHPMailer's standard messages, so it is conservative.
	 *
	 * @param string $message Failure message.
	 * @return bool
	 */
	public static function failed_before_send( string $message ): bool {
		$lower = strtolower( $message );
		$needles = array(
			'could not instantiate mail function',
			'could not execute',
			'smtp connect() failed',
			'connect() failed',
			'could not connect',
			'connection refused',
			'connection timed out',
			'could not resolve',
			'getaddrinfo',
			'could not authenticate',
			'authentication failed',
		);
		foreach ( $needles as $needle ) {
			if ( false !== strpos( $lower, $needle ) ) {
				return true;
			}
		}
		return false;
	}
}

final class TTLB_Camp_Engine {

	const HOUR            = 3600;
	const DAY             = 86400;
	const RETRY_BASE      = 300;
	const MAX_ATTEMPTS    = 3;
	const MAX_RECIPIENTS  = 500;
	const STUCK_AFTER     = 600;
	const PAUSE           = 900;
	const UNCERTAIN_PAUSE = 300;
	const TICKS_PER_HOUR  = 60;
	const KEEP_DONE       = 604800;
	const LOCK_NAME       = 'ttlb_campaigns_tick';

	/** Consecutive failed starts of one due broadcast before it is marked failed. */
	const START_FAILURE_LIMIT = 5;

	/** Option holding broadcast id => consecutive failed starts (no schema change). */
	const START_FAILURE_OPTION = 'ttlb_camp_start_failures';
	const REVIEW_SUBJECT  = 'Thank you for speaking with us, {{firstName}}';

	/** @var callable|null Clock for tests and time travel. Returns Unix time. */
	private static $clock = null;

	/** @var array<int,array<string,mixed>>|null Lead rows, read once per tick. */
	private static $leads = null;

	/** @var int Emails marked sent in the current process (reported by tick). */
	private static $sent_now = 0;

	/** @var bool Whether the "transport not configured" warning was logged in this process. */
	private static $warned_transport = false;

	/**
	 * Sets or clears the clock.
	 *
	 * @param callable|null $clock Returns Unix time.
	 * @return void
	 */
	public static function set_clock( ?callable $clock ): void {
		self::$clock = $clock;
	}

	/**
	 * Current Unix time from the clock.
	 *
	 * @return int
	 */
	public static function now(): int {
		return null !== self::$clock ? (int) call_user_func( self::$clock ) : time();
	}

	/**
	 * Per-tick send cap: a 60th of the hourly cap, at least 1.
	 *
	 * @param int $max_per_hour Hourly cap.
	 * @return int
	 */
	public static function per_tick_cap( int $max_per_hour ): int {
		return max( 1, (int) ceil( $max_per_hour / self::TICKS_PER_HOUR ) );
	}

	/**
	 * Runs one tick. Returns ['locked' => bool, 'sent' => int, 'steps_failed' => string[]].
	 *
	 * @param int|null $now Time to run at (time travel), or null for the real clock.
	 * @return array{locked:bool,sent:int,steps_failed:string[]}
	 */
	public static function tick( ?int $now = null ): array {
		global $wpdb;
		$got = $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, 0)', self::lock_name() ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( '1' !== (string) $got ) {
			return array(
				'locked'       => true,
				'sent'         => 0,
				'steps_failed' => array(),
			);
		}
		// Create the campaign secret before any transaction starts. The option is written with the database, so a secret
		// created inside a transaction that later rolls back would vanish while the object cache still holds it.
		try {
			TTLB_Camp_Store::secret( true );
		} catch ( Throwable $e ) {
			$wpdb->query( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', self::lock_name() ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			throw $e;
		}
		$previous          = self::$clock;
		self::$clock       = null === $now ? null : static function () use ( $now ): int {
			return $now;
		};
		self::$leads       = null;
		self::$sent_now    = 0;
		$failed            = array();
		try {
			$failed = self::run( self::now() );
		} finally {
			self::$clock = $previous;
			self::$leads = null;
			$wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', self::lock_name() ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		}
		return array(
			'locked'       => false,
			'sent'         => self::$sent_now,
			'steps_failed' => $failed,
		);
	}

	/**
	 * The steps of one tick. A failing step is logged by name and class only, and the other steps still run.
	 *
	 * @param int $t Unix time.
	 * @return string[] Names of steps that failed.
	 */
	private static function run( int $t ): array {
		$failed = array();
		$steps  = array( 'recover' => 'recover_stuck', 'triggers' => 'enroll_triggers' );
		$after  = array( 'broadcasts' => 'start_due_broadcasts', 'drips' => 'advance_enrollments', 'reviews' => 'queue_due_reviews', 'send' => 'send_outbox', 'broadcast-finish' => 'finish_broadcasts' );
		$ran    = array();
		foreach ( $steps as $name => $method ) {
			$ran[] = array( $name, $method );
		}
		$settings = TTLB_Camp_Settings::get();
		if ( '' !== $settings['sender_address'] ) {
			foreach ( $after as $name => $method ) {
				$ran[] = array( $name, $method );
			}
		}
		foreach ( $ran as $pair ) {
			list( $name, $method ) = $pair;
			try {
				if ( 'send' === $name ) {
					TTLB_Camp_Store::seam_action( 'ttlb_camp_pause', 'before_send' ); // Test seam, honoured only in local/test environments.
				}
				call_user_func( array( __CLASS__, $method ), $t );
			} catch ( Throwable $e ) {
				$failed[] = $name;
				error_log( 'TTLB campaigns: step ' . $name . ' failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
		try {
			self::prune( $t );
		} catch ( Throwable $e ) {
			$failed[] = 'prune';
			error_log( 'TTLB campaigns: step prune failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
		return $failed;
	}

	// ---- Helpers -------------------------------------------------------------------------------

	/**
	 * Table name for a campaign table.
	 *
	 * @param string $name Short name without prefix (for example outbox).
	 * @return string
	 */
	private static function t( string $name ): string {
		return TTLB_Db::table( 'camp_' . $name );
	}

	/**
	 * Lead rows for this tick (read once).
	 *
	 * @return array<int,array<string,mixed>>
	 */
	public static function leads(): array {
		if ( null === self::$leads ) {
			self::$leads = TTLB_Campaign_Audience::leads();
		}
		return self::$leads;
	}

	/**
	 * Lower-case addresses on the suppression list, as a set.
	 *
	 * @return array<string,bool>
	 */
	public static function suppressed_set(): array {
		global $wpdb;
		$rows = $wpdb->get_col( 'SELECT email_lower FROM ' . self::t( 'suppression' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name only.
		$set  = array();
		foreach ( is_array( $rows ) ? $rows : array() as $email ) {
			$set[ (string) $email ] = true;
		}
		return $set;
	}

	/**
	 * True when the address is suppressed.
	 *
	 * @param string $email_lower Lower-case address.
	 * @return bool
	 */
	public static function is_suppressed( string $email_lower ): bool {
		global $wpdb;
		return (bool) $wpdb->get_var( $wpdb->prepare( 'SELECT 1 FROM ' . self::t( 'suppression' ) . ' WHERE email_lower = %s LIMIT 1', $email_lower ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}

	/**
	 * Runs $fn inside a transaction.
	 *
	 * @param callable $fn Work.
	 * @return mixed What $fn returns.
	 * @throws Throwable After a rollback.
	 */
	private static function tx( callable $fn ) {
		return TTLB_Camp_Store::tx( $fn );
	}

	/**
	 * Tick lock name. Includes the table prefix, so staging and production on one MariaDB do not block each other.
	 *
	 * @return string
	 */
	public static function lock_name(): string {
		global $wpdb;
		return self::LOCK_NAME . ':' . (string) $wpdb->prefix;
	}

	/**
	 * Adds one count to a broadcast's stats. The field is one of a fixed list.
	 *
	 * @param string $broadcast_id Broadcast id.
	 * @param string $field        queued, sent, failed or skipped.
	 * @return void
	 */
	private static function bump( string $broadcast_id, string $field ): void {
		global $wpdb;
		if ( ! in_array( $field, array( 'sent', 'failed', 'skipped' ), true ) ) {
			return;
		}
		$column = 'stats_' . $field;
		$wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'broadcasts' ) . " SET {$column} = {$column} + 1 WHERE id = %s", $broadcast_id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- column from a fixed list.
	}

	/**
	 * A short code for logs: the HTTP status when known, else the exception class.
	 *
	 * @param Throwable $e Error.
	 * @return string
	 */
	public static function error_code( Throwable $e ): string {
		if ( $e instanceof TTLB_Camp_Send_Error && '' !== $e->code ) {
			return $e->code;
		}
		if ( $e instanceof TTLB_Camp_Send_Error && null !== $e->http_status ) {
			return (string) $e->http_status;
		}
		if ( $e instanceof TTLB_Camp_Send_Error ) {
			return 'send_error';
		}
		return substr( (string) preg_replace( '/[^A-Za-z0-9_]/', '', get_class( $e ) ), 0, 24 );
	}

	/**
	 * How a failed send is treated: 'pause' (429, 5xx, pre-send), 'definite' (other 4xx), or 'uncertain' (no status).
	 *
	 * @param Throwable $e Error from the transport.
	 * @return string
	 */
	public static function classify( Throwable $e ): string {
		if ( ! $e instanceof TTLB_Camp_Send_Error ) {
			return 'uncertain';
		}
		$status = $e->http_status;
		if ( null !== $status && ( 429 === $status || ( $status >= 500 && $status <= 599 ) ) ) {
			return 'pause';
		}
		if ( $e->before_send ) {
			return 'pause';
		}
		if ( null !== $status && $status >= 400 && $status <= 499 ) {
			return 'definite';
		}
		return 'uncertain';
	}

	/**
	 * Segment match for one lead row (empty statuses or tags mean any).
	 *
	 * @param array<string,mixed>                                                          $lead    Lead row.
	 * @param array{statuses:string[],tags:string[],created_after:?string}                 $segment Segment.
	 * @return bool
	 */
	public static function matches( array $lead, array $segment ): bool {
		if ( array() !== $segment['statuses'] && ! in_array( (string) $lead['status'], $segment['statuses'], true ) ) {
			return false;
		}
		if ( array() !== $segment['tags'] ) {
			$wanted = array_map( 'strtolower', $segment['tags'] );
			if ( array() === array_intersect( $wanted, (array) $lead['tags'] ) ) {
				return false;
			}
		}
		if ( null !== $segment['created_after'] && ! ( TTLB_Camp_Store::ts( (string) $lead['created_at'] ) >= TTLB_Camp_Store::ts( $segment['created_after'] ) ) ) {
			return false;
		}
		return true;
	}

	/**
	 * Resolves a segment to recipients: one per address, minus suppressed addresses.
	 *
	 * @param array{statuses:string[],tags:string[],created_after:?string} $segment    Segment.
	 * @param array<int,array<string,mixed>>                               $leads      Lead rows.
	 * @param array<string,bool>                                           $suppressed Suppressed set.
	 * @return array{matched:int,eligible:array<int,array<string,mixed>>,suppressed:int,duplicates:int,no_email:int,skipped:int}
	 */
	public static function plan_recipients( array $segment, array $leads, array $suppressed ): array {
		$seen       = array();
		$eligible   = array();
		$matched    = 0;
		$suppressed_count = 0;
		$duplicates = 0;
		$no_email   = 0;
		foreach ( $leads as $lead ) {
			if ( ! self::matches( $lead, $segment ) ) {
				continue;
			}
			++$matched;
			$email = (string) $lead['email_lower'];
			// No usable address: empty, or one that fails the shared address check. Counted, never queued.
			if ( '' === $email || ! TTLB_Util::is_valid_email( $email ) ) {
				++$no_email;
				continue;
			}
			if ( isset( $seen[ $email ] ) ) {
				++$duplicates;
				continue;
			}
			$seen[ $email ] = true;
			if ( isset( $suppressed[ $email ] ) ) {
				++$suppressed_count;
				continue;
			}
			$eligible[] = $lead;
		}
		return array(
			'matched'    => $matched,
			'eligible'   => $eligible,
			'suppressed' => $suppressed_count,
			'duplicates' => $duplicates,
			'no_email'   => $no_email,
			'skipped'    => $suppressed_count + $duplicates + $no_email,
		);
	}

	/**
	 * Decodes the segment or steps JSON column.
	 *
	 * @param string $json Stored JSON.
	 * @return array<string,mixed>
	 */
	public static function decode( string $json ): array {
		$value = json_decode( $json, true );
		return is_array( $value ) ? $value : array();
	}

	/**
	 * Unsubscribe base URL (public site URL without a trailing slash).
	 *
	 * @return string
	 */
	public static function unsubscribe_base(): string {
		return untrailingslashit( (string) TTLB_Settings::get( 'public_site_url', home_url() ) );
	}

	/**
	 * Adds one email to the outbox. The unsubscribe link is signed for the recipient. Rendering needs a postal address.
	 *
	 * @param int                  $t        Unix time (queued at).
	 * @param string               $to       Recipient (original case).
	 * @param string|null          $lead_id  Lead id.
	 * @param string               $kind     broadcast, drip or review.
	 * @param string               $ref_id   Broadcast, enrolment or review id.
	 * @param string               $subject  Template subject.
	 * @param string               $body     Template body.
	 * @param array<string,string> $values   Merge values.
	 * @return void
	 * @throws RuntimeException When rendering is refused.
	 */
	private static function queue_email( int $t, string $to, ?string $lead_id, string $kind, string $ref_id, string $subject, string $body, array $values ): void {
		global $wpdb;
		$address = TTLB_Camp_Settings::get()['sender_address'];
		$lower   = TTLB_Camp_Store::fold( $to );
		$id      = TTLB_Camp_Store::unsubscribe_id( $lower );
		$token   = TTLB_Camp_Tokens::sign( TTLB_Camp_Store::secret( true ), $id );
		$url     = self::unsubscribe_base() . '/unsubscribe/?t=' . $token;
		$out     = TTLB_Camp_Render::email( $body, $subject, $values, $url, $address );
		// Test seam: return false to simulate a failed insert (the surrounding transaction must then roll back).
		$allowed = TTLB_Camp_Store::seam_filter( 'ttlb_camp_outbox_insert', true, $lower ); // Test seam, honoured only in local/test environments.
		$written = false === $allowed ? false : $wpdb->insert(
			self::t( 'outbox' ),
			array(
				'id'          => TTLB_Util::id(),
				'to_email'    => $to,
				'email_lower' => $lower,
				'lead_id'     => $lead_id,
				'kind'        => $kind,
				'ref_id'      => $ref_id,
				'subject'     => $out['subject'],
				'body_html'   => $out['html'],
				'body_text'   => $out['text'],
				'attempts'    => 0,
				'not_before'  => TTLB_Camp_Store::dt( $t ),
				'status'      => 'queued',
				'created_at'  => TTLB_Camp_Store::dt( $t ),
			)
		);
		TTLB_Camp_Store::must( $written, 'outbox insert' );
	}

	// ---- Steps ---------------------------------------------------------------------------------

	/**
	 * Enrols leads whose first origin event (or tag) matches an active sequence, from its activation on.
	 *
	 * @param int $t Unix time.
	 * @return void
	 */
	private static function enroll_triggers( int $t ): void {
		global $wpdb;
		$sequences = $wpdb->get_results( 'SELECT * FROM ' . self::t( 'sequences' ) . " WHERE active = 1 AND activated_at IS NOT NULL AND trigger_type <> 'manual'", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_array( $sequences ) || array() === $sequences ) {
			return;
		}
		$leads = self::leads();
		foreach ( $sequences as $seq ) {
			$activated = TTLB_Camp_Store::ts( (string) $seq['activated_at'] );
			$enrolled  = array_flip( $wpdb->get_col( $wpdb->prepare( 'SELECT lead_id FROM ' . self::t( 'enrollments' ) . ' WHERE sequence_id = %s', $seq['id'] ) ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$suppressed = self::suppressed_set();
			$matched    = array();
			foreach ( $leads as $lead ) {
				if ( isset( $enrolled[ $lead['id'] ] ) || isset( $suppressed[ $lead['email_lower'] ] ) || '' === $lead['email_lower'] ) {
					continue;
				}
				if ( 'tag' === $seq['trigger_type'] ) {
					if ( in_array( strtolower( (string) $seq['trigger_tag'] ), (array) $lead['tags'], true ) ) {
						$matched[] = $lead;
					}
					continue;
				}
				// Not active yet (no activity since activation) or no origin event: decided later, never enrolled now.
				if ( TTLB_Camp_Store::ts( (string) $lead['last_activity_at'] ) < $activated || null === $lead['origin_type'] ) {
					continue;
				}
				$expected = TTLB_Camp_Validate::TRIGGER_EVENT[ (string) $seq['trigger_type'] ] ?? '';
				if ( $lead['origin_type'] === $expected && TTLB_Camp_Store::ts( (string) $lead['origin_at'] ) >= $activated ) {
					$matched[] = $lead;
				}
			}
			if ( array() === $matched ) {
				continue;
			}
			self::tx(
				static function () use ( $seq, $matched, $t ): void {
					global $wpdb;
					$current = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( 'camp_sequences' ) . ' WHERE id = %s FOR UPDATE', $seq['id'] ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					if ( ! is_array( $current ) || 1 !== (int) $current['active'] ) {
						return;
					}
					$steps = self::decode( (string) $current['steps'] );
					if ( array() === $steps ) {
						return;
					}
					foreach ( $matched as $lead ) {
						if ( self::is_suppressed( (string) $lead['email_lower'] ) ) {
							continue;
						}
						TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare(
							'INSERT IGNORE INTO ' . TTLB_Db::table( 'camp_enrollments' ) . ' (id, sequence_id, lead_id, email_lower, step, next_at, done, done_reason, created_at) VALUES (%s, %s, %s, %s, 0, %s, 0, NULL, %s)', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
							TTLB_Util::id(),
							$seq['id'],
							$lead['id'],
							$lead['email_lower'],
							TTLB_Camp_Store::dt( $t + (int) $steps[0]['delay_days'] * self::DAY ),
							TTLB_Camp_Store::dt( $t )
						) ), 'enrolment insert' );
					}
				}
			);
		}
	}

	/**
	 * Broadcasts whose time has come: resolve the segment and queue one email per recipient.
	 *
	 * @param int $t Unix time.
	 * @return void
	 */
	private static function start_due_broadcasts( int $t ): void {
		global $wpdb;
		$due = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'broadcasts' ) . " WHERE status = 'scheduled' AND scheduled_at <= %s", TTLB_Camp_Store::dt( $t ) ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		foreach ( is_array( $due ) ? $due : array() as $b ) {
			// One broadcast failing must not starve the ones after it. Its transaction is rolled back, so it stays scheduled
			// and the next tick tries it again. The log line carries the class name only, never the message or addresses.
			try {
				self::start_one_broadcast( $b, $t );
				self::clear_start_failure( (string) $b['id'] );
			} catch ( Throwable $e ) {
				self::note_start_failure( (string) $b['id'], $e, $t );
			}
		}
	}

	/**
	 * Counts a failed start of a due broadcast. After START_FAILURE_LIMIT consecutive failures the broadcast is marked
	 * 'failed' with the reason code start_failed:<class>, so it stops retrying and logging every minute. The count is kept
	 * in one option (id => count), so it needs no schema change.
	 *
	 * @param string    $id Broadcast id.
	 * @param Throwable $e  The failure (only its class name is used).
	 * @param int       $t  Unix time.
	 * @return void
	 */
	private static function note_start_failure( string $id, Throwable $e, int $t ): void {
		global $wpdb;
		$map = get_option( self::START_FAILURE_OPTION, array() );
		$map = is_array( $map ) ? $map : array();
		$n   = (int) ( $map[ $id ] ?? 0 ) + 1;
		if ( $n < self::START_FAILURE_LIMIT ) {
			$map[ $id ] = $n;
			update_option( self::START_FAILURE_OPTION, $map, false );
			error_log( 'TTLB campaigns: starting a scheduled broadcast failed (' . get_class( $e ) . '); attempt ' . $n . ' of ' . self::START_FAILURE_LIMIT . '.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			return;
		}
		unset( $map[ $id ] );
		update_option( self::START_FAILURE_OPTION, $map, false );
		$reason = TTLB_Util::clip( 'start_failed:' . get_class( $e ), 200 );
		$wpdb->query( $wpdb->prepare(
			'UPDATE ' . self::t( 'broadcasts' ) . " SET status = 'failed', cancel_reason = %s, finished_at = %s, updated_at = %s WHERE id = %s AND status = 'scheduled'", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$reason,
			TTLB_Camp_Store::dt( $t ),
			TTLB_Camp_Store::dt( $t ),
			$id
		) );
		error_log( 'TTLB campaigns: broadcast marked failed after ' . self::START_FAILURE_LIMIT . ' attempts (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
	}

	/**
	 * Forgets the failure count of a broadcast that started.
	 *
	 * @param string $id Broadcast id.
	 * @return void
	 */
	private static function clear_start_failure( string $id ): void {
		$map = get_option( self::START_FAILURE_OPTION, array() );
		if ( is_array( $map ) && isset( $map[ $id ] ) ) {
			unset( $map[ $id ] );
			update_option( self::START_FAILURE_OPTION, $map, false );
		}
	}

	/**
	 * Starts one due broadcast: claims it and queues its recipients in one transaction.
	 *
	 * @param array<string,mixed> $b Broadcast row.
	 * @param int                 $t Unix time.
	 * @return void
	 */
	private static function start_one_broadcast( array $b, int $t ): void {
		global $wpdb;
		$tpl = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'templates' ) . ' WHERE id = %s', $b['template_id'] ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_array( $tpl ) ) {
			self::cancel_broadcast_row( (string) $b['id'], 'template removed', $t );
			return;
		}
		$segment = self::decode( (string) $b['segment'] );
		$plan    = self::plan_recipients( self::normal_segment( $segment ), self::leads(), self::suppressed_set() );
		if ( count( $plan['eligible'] ) > self::MAX_RECIPIENTS ) {
			self::cancel_broadcast_row( (string) $b['id'], 'more than ' . self::MAX_RECIPIENTS . ' recipients', $t );
			return;
		}
		self::tx(
			function () use ( $b, $tpl, $plan, $t ): void {
				global $wpdb;
				$claimed = $wpdb->query( $wpdb->prepare(
					'UPDATE ' . self::t( 'broadcasts' ) . " SET status = 'sending', started_at = %s, updated_at = %s WHERE id = %s AND status = 'scheduled'", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					TTLB_Camp_Store::dt( $t ),
					TTLB_Camp_Store::dt( $t ),
					$b['id']
				) );
				if ( 1 !== (int) $claimed ) {
					return;
				}
				$queued  = 0;
				$skipped = (int) $plan['skipped'];
				foreach ( $plan['eligible'] as $lead ) {
					if ( self::is_suppressed( (string) $lead['email_lower'] ) ) {
						++$skipped;
						continue;
					}
					self::queue_email( $t, (string) $lead['email'], (string) $lead['id'], 'broadcast', (string) $b['id'], (string) $tpl['subject'], (string) $tpl['body'], TTLB_Camp_Render::merge_values( (string) $lead['name'], (string) $lead['company'] ) );
					++$queued;
				}
				TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare(
					'UPDATE ' . self::t( 'broadcasts' ) . ' SET stats_queued = %d, stats_sent = 0, stats_failed = 0, stats_skipped = %d WHERE id = %s', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					$queued,
					$skipped,
					$b['id']
				) ), 'broadcast stats' );
			}
		);
	}

	/**
	 * Cancels a scheduled broadcast with a reason.
	 *
	 * @param string $id     Broadcast id.
	 * @param string $reason Reason shown to the owner.
	 * @param int    $t      Unix time.
	 * @return void
	 */
	private static function cancel_broadcast_row( string $id, string $reason, int $t ): void {
		global $wpdb;
		$wpdb->query( $wpdb->prepare(
			'UPDATE ' . self::t( 'broadcasts' ) . " SET status = 'cancelled', cancel_reason = %s, updated_at = %s WHERE id = %s AND status = 'scheduled'", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			TTLB_Util::clip( $reason, 200 ),
			TTLB_Camp_Store::dt( $t ),
			$id
		) );
	}

	/**
	 * Segment from stored JSON, with every key present.
	 *
	 * @param array<string,mixed> $raw Stored segment.
	 * @return array{statuses:string[],tags:string[],created_after:?string}
	 */
	public static function normal_segment( array $raw ): array {
		return array(
			'statuses'      => isset( $raw['statuses'] ) && is_array( $raw['statuses'] ) ? array_values( $raw['statuses'] ) : array(),
			'tags'          => isset( $raw['tags'] ) && is_array( $raw['tags'] ) ? array_values( $raw['tags'] ) : array(),
			'created_after' => isset( $raw['created_after'] ) && is_string( $raw['created_after'] ) ? $raw['created_after'] : null,
		);
	}

	/**
	 * Sending broadcasts whose outbox is empty are done.
	 *
	 * @param int $t Unix time (unused; kept for the step signature).
	 * @return void
	 */
	private static function finish_broadcasts( int $t ): void {
		global $wpdb;
		unset( $t );
		$sending = $wpdb->get_col( "SELECT id FROM " . self::t( 'broadcasts' ) . " WHERE status = 'sending'" ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		foreach ( is_array( $sending ) ? $sending : array() as $id ) {
			$pending = (int) $wpdb->get_var( $wpdb->prepare(
				'SELECT COUNT(*) FROM ' . self::t( 'outbox' ) . " WHERE ref_id = %s AND kind = 'broadcast' AND status IN ('queued', 'sending')", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				$id
			) );
			if ( 0 === $pending ) {
				TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare(
					'UPDATE ' . self::t( 'broadcasts' ) . " SET status = 'done', finished_at = %s, updated_at = %s WHERE id = %s AND status = 'sending'", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					TTLB_Camp_Store::dt( self::now() ),
					TTLB_Camp_Store::dt( self::now() ),
					$id
				) ), 'broadcast done' );
			}
		}
	}

	/**
	 * Marks a drip enrolment done with a reason.
	 *
	 * @param string $id     Enrolment id.
	 * @param string $reason Reason.
	 * @return void
	 */
	private static function finish_enrollment( string $id, string $reason ): void {
		global $wpdb;
		TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'enrollments' ) . ' SET done = 1, done_reason = %s WHERE id = %s AND done = 0', $reason, $id ) ), 'enrolment finish' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}

	/**
	 * Drip steps that are due are queued, and each enrolment moves on (or completes).
	 *
	 * @param int $t Unix time.
	 * @return void
	 */
	private static function advance_enrollments( int $t ): void {
		global $wpdb;
		$due = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'enrollments' ) . ' WHERE done = 0 AND next_at <= %s', TTLB_Camp_Store::dt( $t ) ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		foreach ( is_array( $due ) ? $due : array() as $e ) {
			$seq = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'sequences' ) . ' WHERE id = %s', $e['sequence_id'] ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			if ( ! is_array( $seq ) ) {
				self::finish_enrollment( (string) $e['id'], 'sequence removed' );
				continue;
			}
			if ( 1 !== (int) $seq['active'] ) {
				continue;
			}
			if ( self::is_suppressed( (string) $e['email_lower'] ) ) {
				self::finish_enrollment( (string) $e['id'], 'unsubscribed' );
				continue;
			}
			$steps = self::decode( (string) $seq['steps'] );
			if ( (int) $e['step'] >= count( $steps ) ) {
				self::finish_enrollment( (string) $e['id'], 'completed' );
				continue;
			}
			$step = $steps[ (int) $e['step'] ];
			$tpl  = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'templates' ) . ' WHERE id = %s', $step['template_id'] ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			if ( ! is_array( $tpl ) ) {
				self::finish_enrollment( (string) $e['id'], 'template removed' );
				continue;
			}
			$lead = self::find_lead( (string) $e['lead_id'] );
			if ( null === $lead || '' === $lead['email'] ) {
				self::finish_enrollment( (string) $e['id'], null === $lead ? 'lead removed' : 'no email' );
				continue;
			}
			self::tx(
				static function () use ( $e, $tpl, $steps, $lead, $t ): void {
					global $wpdb;
					$cur = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( 'camp_enrollments' ) . ' WHERE id = %s FOR UPDATE', $e['id'] ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					if ( ! is_array( $cur ) || 1 === (int) $cur['done'] || (int) $cur['step'] !== (int) $e['step'] ) {
						return;
					}
					if ( self::is_suppressed( (string) $lead['email_lower'] ) ) {
						TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . TTLB_Db::table( 'camp_enrollments' ) . " SET done = 1, done_reason = 'unsubscribed' WHERE id = %s", $e['id'] ) ), 'drip stop' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
						return;
					}
					self::queue_email( $t, (string) $lead['email'], (string) $lead['id'], 'drip', (string) $e['id'], (string) $tpl['subject'], (string) $tpl['body'], TTLB_Camp_Render::merge_values( (string) $lead['name'], (string) $lead['company'] ) );
					$next = (int) $e['step'] + 1;
					if ( $next >= count( $steps ) ) {
						TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . TTLB_Db::table( 'camp_enrollments' ) . " SET step = %d, done = 1, done_reason = 'completed', email_lower = %s WHERE id = %s", $next, $lead['email_lower'], $e['id'] ) ), 'drip complete' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					} else {
						TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . TTLB_Db::table( 'camp_enrollments' ) . ' SET step = %d, next_at = %s, email_lower = %s WHERE id = %s', $next, TTLB_Camp_Store::dt( $t + (int) $steps[ $next ]['delay_days'] * self::DAY ), $lead['email_lower'], $e['id'] ) ), 'drip advance' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					}
				}
			);
		}
	}

	/**
	 * Lead row by id from this tick's list, or null.
	 *
	 * @param string $id Lead id.
	 * @return array<string,mixed>|null
	 */
	private static function find_lead( string $id ): ?array {
		foreach ( self::leads() as $lead ) {
			if ( (string) $lead['id'] === $id ) {
				return $lead;
			}
		}
		return null;
	}

	/**
	 * Review requests that are due (off while the review URL is empty).
	 *
	 * @param int $t Unix time.
	 * @return void
	 */
	private static function queue_due_reviews( int $t ): void {
		global $wpdb;
		$settings = TTLB_Camp_Settings::get();
		if ( '' === $settings['review_url'] ) {
			return;
		}
		$due = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'reviews' ) . " WHERE status = 'scheduled' AND due_at <= %s", TTLB_Camp_Store::dt( $t ) ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		foreach ( is_array( $due ) ? $due : array() as $r ) {
			$lead = null;
			foreach ( self::leads() as $candidate ) {
				if ( (string) $candidate['email_lower'] === (string) $r['email_lower'] ) {
					$lead = $candidate;
					break;
				}
			}
			self::tx(
				function () use ( $r, $lead, $t, $settings ): void {
					global $wpdb;
					$cur = $wpdb->get_var( $wpdb->prepare( 'SELECT status FROM ' . TTLB_Db::table( 'camp_reviews' ) . ' WHERE id = %s FOR UPDATE', $r['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					if ( 'scheduled' !== $cur ) {
						return;
					}
					$table = TTLB_Db::table( 'camp_reviews' );
					if ( null === $lead ) {
						$wpdb->query( $wpdb->prepare( "UPDATE {$table} SET status = 'skipped', reason = %s, updated_at = %s WHERE id = %s", 'no lead for this email', TTLB_Camp_Store::dt( $t ), $r['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
						return;
					}
					if ( self::is_suppressed( (string) $r['email_lower'] ) ) {
						$wpdb->query( $wpdb->prepare( "UPDATE {$table} SET status = 'skipped', reason = %s, updated_at = %s WHERE id = %s", 'unsubscribed', TTLB_Camp_Store::dt( $t ), $r['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
						return;
					}
					self::queue_email( $t, (string) $lead['email'], (string) $lead['id'], 'review', (string) $r['id'], self::REVIEW_SUBJECT, self::review_body( $settings['review_url'] ), TTLB_Camp_Render::merge_values( (string) $lead['name'], (string) $lead['company'] ) );
					TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( "UPDATE {$table} SET status = 'queued', queued_at = %s, updated_at = %s WHERE id = %s", TTLB_Camp_Store::dt( $t ), TTLB_Camp_Store::dt( $t ), $r['id'] ) ), 'review queued' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				}
			);
		}
	}

	/**
	 * Body of a review request.
	 *
	 * @param string $url Review link (https).
	 * @return string
	 */
	public static function review_body( string $url ): string {
		return implode(
			"\n",
			array(
				'Hi {{firstName}},',
				'',
				'Thank you for your time on our call. If it was useful, a short review helps other business owners find us:',
				'',
				$url,
				'',
				'If you have a question about what we discussed, just reply to this email.',
			)
		);
	}

	/**
	 * Sets the claim on a queued item. Returns true when this run took it.
	 *
	 * @param string $id Outbox id.
	 * @return bool
	 */
	private static function broadcast_status( string $broadcast_id ): string {
		global $wpdb;
		$status = $wpdb->get_var( $wpdb->prepare( 'SELECT status FROM ' . self::t( 'broadcasts' ) . ' WHERE id = %s', $broadcast_id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return is_string( $status ) ? $status : '';
	}

	/**
	 * Claims a queued item for sending (queued to sending). Returns false when another run already has it.
	 *
	 * @param string $id Outbox id.
	 * @return bool
	 */
	private static function claim( string $id ): bool {
		global $wpdb;
		$n = $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'outbox' ) . " SET status = 'sending', sending_at = %s WHERE id = %s AND status = 'queued'", TTLB_Camp_Store::dt( self::now() ), $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return 1 === (int) $n;
	}

	/**
	 * Marks a sent item and records it on the lead timeline (through the ttlb_lead_event action).
	 *
	 * @param array<string,mixed> $item Outbox row.
	 * @return void
	 */
	private static function mark_sent( array $item ): void {
		global $wpdb;
		$n = $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'outbox' ) . " SET status = 'sent', sent_at = %s, sending_at = NULL, last_error = NULL, body_html = '', body_text = '' WHERE id = %s AND status = 'sending'", TTLB_Camp_Store::dt( self::now() ), $item['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( 1 !== (int) $n ) {
			return;
		}
		++self::$sent_now;
		if ( 'broadcast' === $item['kind'] ) {
			self::bump( (string) $item['ref_id'], 'sent' );
		}
		try {
			do_action( 'ttlb_lead_event', 'campaign.email', array(
				'email' => (string) $item['to_email'],
				'text'  => 'Email sent: ' . TTLB_Camp_Render::one_line( (string) $item['subject'], 200 ),
				'data'  => array( 'kind' => (string) $item['kind'] ),
			) );
		} catch ( Throwable $e ) {
			error_log( 'TTLB campaigns: could not record the send on the lead timeline (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * A definite refusal before sending: counts as an attempt and retries with backoff, or fails after MAX_ATTEMPTS.
	 *
	 * @param array<string,mixed> $item Outbox row.
	 * @param int                 $t    Unix time.
	 * @param string              $code Error code for the row and the log.
	 * @return void
	 */
	private static function record_failure( array $item, int $t, string $code ): void {
		global $wpdb;
		$table    = self::t( 'outbox' );
		$attempts = (int) $wpdb->get_var( $wpdb->prepare( "SELECT attempts FROM {$table} WHERE id = %s AND status = 'sending'", $item['id'] ) ) + 1; // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( $attempts >= self::MAX_ATTEMPTS ) {
			$wpdb->query( $wpdb->prepare( "UPDATE {$table} SET status = 'failed', attempts = %d, last_error = %s, sending_at = NULL, failed_at = %s WHERE id = %s", $attempts, $code, TTLB_Camp_Store::dt( self::now() ), $item['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			if ( 'broadcast' === $item['kind'] ) {
				self::bump( (string) $item['ref_id'], 'failed' );
			}
		} else {
			$next = $t + self::RETRY_BASE * ( 2 ** ( $attempts - 1 ) );
			$wpdb->query( $wpdb->prepare( "UPDATE {$table} SET status = 'queued', attempts = %d, last_error = %s, sending_at = NULL, not_before = %s WHERE id = %s", $attempts, $code, TTLB_Camp_Store::dt( $next ), $item['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		}
		error_log( 'TTLB campaigns: email not sent (code ' . $code . '), attempt ' . $attempts . ' of ' . self::MAX_ATTEMPTS . '.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
	}

	/**
	 * The send may or may not have happened: failed, never retried. failed_at feeds the hourly budget.
	 *
	 * @param array<string,mixed> $item Outbox row.
	 * @param string              $code Error code for the log.
	 * @return void
	 */
	private static function mark_uncertain( array $item, string $code ): void {
		global $wpdb;
		$n = $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'outbox' ) . " SET status = 'failed', attempts = attempts + 1, last_error = 'uncertain', sending_at = NULL, failed_at = %s WHERE id = %s AND status = 'sending'", TTLB_Camp_Store::dt( self::now() ), $item['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( 1 === (int) $n ) {
			if ( 'broadcast' === $item['kind'] ) {
				self::bump( (string) $item['ref_id'], 'failed' );
			}
			error_log( 'TTLB campaigns: email outcome unknown (code ' . $code . '); not resent.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * Stops the run and pauses sending. A sending item goes back to queued with no attempt used.
	 *
	 * @param string $id      Outbox id.
	 * @param int    $t       Unix time.
	 * @param string $code    Error code.
	 * @param int    $seconds Pause length.
	 * @return void
	 */
	private static function pause_sends( string $id, int $t, string $code, int $seconds ): void {
		global $wpdb;
		$wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'outbox' ) . " SET status = 'queued', sending_at = NULL, last_error = %s WHERE id = %s AND status = 'sending'", $code, $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		TTLB_Camp_Store::set_pause_until( $t + $seconds );
		error_log( 'TTLB campaigns: sending paused for ' . (int) round( $seconds / 60 ) . ' minutes (code ' . $code . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
	}

	/**
	 * Items left in sending by an interrupted run are failed as interrupted. Never resent.
	 *
	 * @param int $t Unix time.
	 * @return void
	 */
	private static function recover_stuck( int $t ): void {
		global $wpdb;
		$stuck = $wpdb->get_results( $wpdb->prepare( 'SELECT id, kind, ref_id FROM ' . self::t( 'outbox' ) . " WHERE status = 'sending' AND sending_at < %s", TTLB_Camp_Store::dt( $t - self::STUCK_AFTER ) ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		foreach ( is_array( $stuck ) ? $stuck : array() as $item ) {
			$n = $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'outbox' ) . " SET status = 'failed', last_error = 'interrupted', sending_at = NULL, failed_at = %s WHERE id = %s AND status = 'sending'", TTLB_Camp_Store::dt( $t ), $item['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			if ( 1 === (int) $n && 'broadcast' === $item['kind'] ) {
				self::bump( (string) $item['ref_id'], 'failed' );
			}
		}
		if ( array() !== $stuck ) {
			error_log( 'TTLB campaigns: emails interrupted during a send were marked failed (not resent).' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
		}
	}

	/**
	 * Sends queued emails, oldest first, within the rolling-hour cap. Suppressed addresses are skipped. An unconfigured
	 * transport holds everything in the queue.
	 *
	 * @param int $t Unix time.
	 * @return void
	 */
	private static function send_outbox( int $t ): void {
		global $wpdb;
		$pause = TTLB_Camp_Store::pause_until();
		if ( $pause > $t ) {
			return;
		}
		$max  = TTLB_Camp_Settings::get()['max_per_hour'];
		$out  = self::t( 'outbox' );
		$since = TTLB_Camp_Store::dt( $t - self::HOUR );
		// In flight, or sent or failed-uncertain within the rolling hour: each has used its place in the hour.
		$used = (int) $wpdb->get_var( $wpdb->prepare(
			"SELECT COUNT(*) FROM {$out} WHERE status = 'sending' OR (status = 'sent' AND sent_at > %s) OR (status = 'failed' AND last_error = 'uncertain' AND failed_at > %s)", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$since,
			$since
		) );
		$budget = min( $max - $used, self::per_tick_cap( $max ) );
		if ( $budget <= 0 ) {
			return;
		}
		$queued = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM {$out} WHERE status = 'queued' AND not_before <= %s ORDER BY created_at, id LIMIT %d", TTLB_Camp_Store::dt( $t ), $budget ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_array( $queued ) || array() === $queued ) {
			return;
		}
		if ( ! TTLB_Camp_Transport::configured() ) {
			if ( ! self::$warned_transport ) {
				error_log( 'TTLB campaigns: emails are held: the email transport is not configured.' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				self::$warned_transport = true;
			}
			return;
		}
		foreach ( $queued as $id ) {
			// Re-read each time: an unsubscribe during this run must stop the next send.
			$item = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$out} WHERE id = %s", $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			if ( ! is_array( $item ) || 'queued' !== $item['status'] ) {
				continue;
			}
			// A broadcast item is sent only while its broadcast is still 'sending'. A cancelled broadcast's queued items are
			// cancelled here, so nothing goes out after the owner cancelled it.
			if ( 'broadcast' === $item['kind'] && 'sending' !== self::broadcast_status( (string) $item['ref_id'] ) ) {
				$wpdb->query( $wpdb->prepare( "UPDATE {$out} SET status = 'cancelled', failed_at = %s, last_error = 'broadcast not sending', body_html = '', body_text = '' WHERE id = %s AND status = 'queued'", TTLB_Camp_Store::dt( $t ), $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				continue;
			}
			if ( self::is_suppressed( (string) $item['email_lower'] ) ) {
				$wpdb->query( $wpdb->prepare( "UPDATE {$out} SET status = 'skipped', failed_at = %s, last_error = 'suppressed', body_html = '', body_text = '' WHERE id = %s AND status = 'queued'", TTLB_Camp_Store::dt( $t ), $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				if ( 'broadcast' === $item['kind'] ) {
					self::bump( (string) $item['ref_id'], 'skipped' );
				}
				continue;
			}
			// Record 'sending' first. A send that never returns is then failed on a later run, never sent again.
			if ( ! self::claim( $id ) ) {
				continue;
			}
			try {
				TTLB_Camp_Transport::send( array(
					'to'      => (string) $item['to_email'],
					'subject' => (string) $item['subject'],
					'html'    => (string) $item['body_html'],
					'text'    => (string) $item['body_text'],
				) );
			} catch ( Throwable $e ) {
				$code = self::error_code( $e );
				$kind = self::classify( $e );
				if ( 'pause' === $kind ) {
					self::pause_sends( $id, $t, $code, self::PAUSE );
					return;
				}
				if ( 'definite' === $kind ) {
					self::record_failure( $item, $t, $code );
					continue;
				}
				// Ambiguous: fail this email (never resent) and stop the run, so an outage loses at most one email per pause.
				self::mark_uncertain( $item, $code );
				self::pause_sends( $id, $t, $code, self::UNCERTAIN_PAUSE );
				return;
			}
			self::mark_sent( $item );
		}
	}

	/**
	 * Removes finished outbox items older than a week. Queued and sending items are never removed.
	 *
	 * @param int $t Unix time.
	 * @return void
	 */
	private static function prune( int $t ): void {
		global $wpdb;
		$wpdb->query( $wpdb->prepare(
			// Finished time: when it was sent, or when it failed, skipped or was cancelled. Never the creation time alone.
			'DELETE FROM ' . self::t( 'outbox' ) . " WHERE status NOT IN ('queued', 'sending') AND COALESCE(sent_at, failed_at, created_at) < %s", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			TTLB_Camp_Store::dt( $t - self::KEEP_DONE )
		) );
	}

	// ---- Unsubscribe, suppression and reviews --------------------------------------------------

	/**
	 * Adds an address to the suppression list. Returns true when a new row was written, false when it was already listed.
	 * A failed write throws: a failure must never look like "already listed" to a caller.
	 *
	 * @param string $email_lower Lower-case address.
	 * @param string $reason      Reason (unsubscribed or manual).
	 * @param int    $t           Unix time.
	 * @return bool
	 * @throws TTLB_Camp_Error write_failed.
	 */
	public static function insert_suppression( string $email_lower, string $reason, int $t ): bool {
		$outcome = self::write_suppression( $email_lower, $reason, $t );
		if ( 'failed' === $outcome ) {
			throw new TTLB_Camp_Error( 'write_failed', 'The suppression could not be recorded. Nothing was changed.' );
		}
		return 'written' === $outcome;
	}

	/**
	 * Writes a suppression row and reports what happened: written (new row), existing (already listed) or failed (database
	 * error). Callers that must not treat a failure as "already listed" (unsubscribe, admin add, importer) check for failed.
	 *
	 * @param string $email_lower Lower-case address.
	 * @param string $reason      Reason.
	 * @param int    $t           Unix time.
	 * @return string written, existing or failed.
	 */
	public static function write_suppression( string $email_lower, string $reason, int $t ): string {
		global $wpdb;
		if ( ! TTLB_Camp_Store::seam_filter( 'ttlb_camp_suppression_write', true, $email_lower ) ) {
			return 'failed'; // Test seam, honoured only in local/test environments.
		}
		$n = $wpdb->query( $wpdb->prepare( 'INSERT IGNORE INTO ' . self::t( 'suppression' ) . ' (email_lower, reason, created_at) VALUES (%s, %s, %s)', $email_lower, $reason, TTLB_Camp_Store::dt( $t ) ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( false === $n ) {
			return 'failed';
		}
		return ( (int) $n ) > 0 ? 'written' : 'existing';
	}

	/**
	 * Cancels queued mail, ends drips and cancels scheduled review requests for an address.
	 *
	 * @param string $email_lower Lower-case address.
	 * @param string $reason      Reason written on enrolments and reviews.
	 * @return void
	 */
	public static function cancel_for_address( string $email_lower, string $reason ): void {
		global $wpdb;
		$now = TTLB_Camp_Store::dt( self::now() );
		TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'outbox' ) . " SET status = 'cancelled', failed_at = %s, body_html = '', body_text = '' WHERE email_lower = %s AND status = 'queued'", $now, $email_lower ) ), 'cancel outbox' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'enrollments' ) . ' SET done = 1, done_reason = %s WHERE email_lower = %s AND done = 0', $reason, $email_lower ) ), 'cancel enrolments' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::t( 'reviews' ) . " SET status = 'cancelled', reason = %s, updated_at = %s WHERE email_lower = %s AND status = 'scheduled'", $reason, $now, $email_lower ) ), 'cancel reviews' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}

	/**
	 * Unsubscribe by token. Returns false for an invalid token, true otherwise (also when already unsubscribed).
	 *
	 * @param mixed $token Token from the request.
	 * @return bool
	 * @throws TTLB_Camp_Error write_failed when the suppression could not be recorded (nothing is changed).
	 */
	public static function unsubscribe( $token ): bool {
		try {
			$key = TTLB_Camp_Store::secret( false );
		} catch ( Throwable $e ) {
			return false;
		}
		$id = TTLB_Camp_Tokens::verify( $key, $token );
		if ( null === $id ) {
			return false;
		}
		$email = TTLB_Camp_Store::email_for_id( $id );
		if ( null === $email ) {
			return false;
		}
		$t       = self::now();
		$outcome = self::tx(
			static function () use ( $email, $t ): string {
				// A failed write throws here, which rolls back the cancel below too. The caller then answers with an error,
				// and the visitor is never told they are unsubscribed while the address can still be mailed.
				$outcome = TTLB_Camp_Engine::write_suppression( $email, 'unsubscribed', $t );
				if ( 'failed' === $outcome ) {
					throw new TTLB_Camp_Error( 'write_failed', 'The unsubscribe could not be recorded.' );
				}
				// Queued mail is cancelled for both new and already-listed addresses.
				TTLB_Camp_Engine::cancel_for_address( $email, 'unsubscribed' );
				return $outcome;
			}
		);
		if ( 'written' === $outcome ) {
			// The CRM listens for this action and writes the campaign.unsubscribed timeline entry itself.
			try {
				do_action( 'ttlb_unsubscribed', array( 'email' => $email, 'source' => 'link' ) );
			} catch ( Throwable $e ) {
				error_log( 'TTLB campaigns: unsubscribe listeners failed (' . get_class( $e ) . ').' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
		return true;
	}

	/**
	 * Review request scheduled after a booking ends (or moves). Only while the review link is set.
	 *
	 * @param string $booking_id Booking id.
	 * @param string $email      Visitor address.
	 * @param string $name       Visitor name.
	 * @param int    $end_ts     Booking end (Unix time).
	 * @return void
	 */
	public static function schedule_review( string $booking_id, string $email, string $name, int $end_ts ): void {
		global $wpdb;
		$email_lower = TTLB_Camp_Store::fold( $email );
		if ( '' === $email_lower || $end_ts <= 0 || '' === $booking_id ) {
			return;
		}
		$settings = TTLB_Camp_Settings::get();
		$t        = self::now();
		$due      = $end_ts + $settings['review_delay_hours'] * self::HOUR;
		$table    = self::t( 'reviews' );
		$name     = TTLB_Camp_Render::one_line( $name, 200 );
		$existing = $wpdb->get_row( $wpdb->prepare( "SELECT id, status FROM {$table} WHERE booking_id = %s", $booking_id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( is_array( $existing ) ) {
			// Moves only while still waiting: a request already queued or sent is never repeated.
			if ( 'scheduled' === $existing['status'] ) {
				TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( "UPDATE {$table} SET due_at = %s, email_lower = %s, name = %s, updated_at = %s WHERE id = %s", TTLB_Camp_Store::dt( $due ), $email_lower, $name, TTLB_Camp_Store::dt( $t ), $existing['id'] ) ), 'review reschedule' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			}
			return;
		}
		if ( '' === $settings['review_url'] ) {
			return;
		}
		TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			"INSERT IGNORE INTO {$table} (id, booking_id, email_lower, name, due_at, status, reason, queued_at, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, 'scheduled', NULL, NULL, %s, %s)",
			TTLB_Util::id(),
			$booking_id,
			$email_lower,
			$name,
			TTLB_Camp_Store::dt( $due ),
			TTLB_Camp_Store::dt( $t ),
			TTLB_Camp_Store::dt( $t )
		) ), 'review insert' );
	}

	/**
	 * Cancels the review for a booking. A queued item is cancelled too, unless it is being sent or has been sent.
	 *
	 * @param string $booking_id Booking id.
	 * @return void
	 */
	public static function cancel_review( string $booking_id ): void {
		global $wpdb;
		$t   = self::now();
		$rev = $wpdb->get_row( $wpdb->prepare( 'SELECT id, status FROM ' . self::t( 'reviews' ) . ' WHERE booking_id = %s', $booking_id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_array( $rev ) ) {
			return;
		}
		self::tx(
			static function () use ( $rev, $t ): void {
				global $wpdb;
				if ( 'scheduled' === $rev['status'] ) {
					$wpdb->query( $wpdb->prepare( 'UPDATE ' . TTLB_Db::table( 'camp_reviews' ) . " SET status = 'cancelled', reason = 'booking cancelled', updated_at = %s WHERE id = %s AND status = 'scheduled'", TTLB_Camp_Store::dt( $t ), $rev['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					return;
				}
				if ( 'queued' !== $rev['status'] ) {
					return;
				}
				$item = $wpdb->get_row( $wpdb->prepare( "SELECT id, status FROM " . TTLB_Db::table( 'camp_outbox' ) . " WHERE kind = 'review' AND ref_id = %s LIMIT 1", $rev['id'] ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				if ( is_array( $item ) && 'queued' === $item['status'] ) {
					TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( "UPDATE " . TTLB_Db::table( 'camp_outbox' ) . " SET status = 'cancelled', failed_at = %s, last_error = 'booking cancelled', body_html = '', body_text = '' WHERE id = %s AND status = 'queued'", TTLB_Camp_Store::dt( $t ), $item['id'] ) ), 'cancel review email' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . TTLB_Db::table( 'camp_reviews' ) . " SET status = 'cancelled', reason = 'booking cancelled', updated_at = %s WHERE id = %s", TTLB_Camp_Store::dt( $t ), $rev['id'] ) ), 'cancel review' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				}
			}
		);
	}
}
