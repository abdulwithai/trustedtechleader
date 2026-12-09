<?php
/**
 * Campaign tables, the encrypted campaign secret, per-email unsubscribe ids, the send pause and campaign settings.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class TTLB_Camp_Store {

	/** Option holding the campaign secret: 32 random bytes, base64 inside a TTLB_Crypto blob. Never autoloaded. */
	const SECRET_OPTION = 'ttlb_camp_secret';

	/** Option holding the UTC time (Y-m-d H:i:s) until which sending is paused, or ''. */
	const PAUSE_OPTION = 'ttlb_camp_pause_until';

	/** Option with the campaign settings (see TTLB_Camp_Settings). */
	const SETTINGS_OPTION = 'ttlb_camp_settings';

	/**
	 * Adds the campaign tables to the ttlb_schemas filter.
	 *
	 * @param array<string,string> $schemas Existing statements.
	 * @return array<string,string>
	 */
	public static function schemas( array $schemas ): array {
		global $wpdb;
		$c = $wpdb->get_charset_collate();

		$schemas['camp_templates'] = 'CREATE TABLE ' . TTLB_Db::table( 'camp_templates' ) . " (
  id char(36) NOT NULL,
  name varchar(120) NOT NULL,
  subject varchar(300) NOT NULL,
  body longtext NOT NULL,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id)
) {$c};";

		$schemas['camp_broadcasts'] = 'CREATE TABLE ' . TTLB_Db::table( 'camp_broadcasts' ) . " (
  id char(36) NOT NULL,
  name varchar(120) NOT NULL,
  template_id char(36) NOT NULL,
  segment longtext NOT NULL,
  status varchar(16) NOT NULL,
  scheduled_at datetime NULL,
  started_at datetime NULL,
  finished_at datetime NULL,
  cancel_reason varchar(200) NULL,
  stats_queued int(10) unsigned NOT NULL DEFAULT 0,
  stats_sent int(10) unsigned NOT NULL DEFAULT 0,
  stats_failed int(10) unsigned NOT NULL DEFAULT 0,
  stats_skipped int(10) unsigned NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY status (status)
) {$c};";

		$schemas['camp_sequences'] = 'CREATE TABLE ' . TTLB_Db::table( 'camp_sequences' ) . " (
  id char(36) NOT NULL,
  name varchar(120) NOT NULL,
  trigger_type varchar(16) NOT NULL,
  trigger_tag varchar(40) NULL,
  steps longtext NOT NULL,
  active tinyint(1) unsigned NOT NULL DEFAULT 0,
  activated_at datetime NULL,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY active (active)
) {$c};";

		$schemas['camp_enrollments'] = 'CREATE TABLE ' . TTLB_Db::table( 'camp_enrollments' ) . " (
  id char(36) NOT NULL,
  sequence_id char(36) NOT NULL,
  lead_id varchar(64) NOT NULL,
  email_lower varchar(190) NOT NULL,
  step int(10) unsigned NOT NULL DEFAULT 0,
  next_at datetime NOT NULL,
  done tinyint(1) unsigned NOT NULL DEFAULT 0,
  done_reason varchar(40) NULL,
  created_at datetime NOT NULL,
  PRIMARY KEY  (id),
  UNIQUE KEY sequence_lead (sequence_id,lead_id),
  KEY due (done,next_at),
  KEY email_lower (email_lower)
) {$c};";

		$schemas['camp_outbox'] = 'CREATE TABLE ' . TTLB_Db::table( 'camp_outbox' ) . " (
  id char(36) NOT NULL,
  to_email varchar(190) NOT NULL,
  email_lower varchar(190) NOT NULL,
  lead_id varchar(64) NULL,
  kind varchar(16) NOT NULL,
  ref_id char(36) NOT NULL,
  subject varchar(200) NOT NULL,
  body_html longtext NOT NULL,
  body_text longtext NOT NULL,
  attempts tinyint(3) unsigned NOT NULL DEFAULT 0,
  not_before datetime NOT NULL,
  status varchar(16) NOT NULL,
  last_error varchar(40) NULL,
  created_at datetime NOT NULL,
  sending_at datetime NULL,
  sent_at datetime NULL,
  failed_at datetime NULL,
  PRIMARY KEY  (id),
  KEY queue (status,not_before),
  KEY created_at (created_at),
  KEY ref_id (ref_id),
  KEY email_lower (email_lower,status)
) {$c};";

		$schemas['camp_suppression'] = 'CREATE TABLE ' . TTLB_Db::table( 'camp_suppression' ) . " (
  email_lower varchar(190) NOT NULL,
  reason varchar(40) NOT NULL,
  created_at datetime NOT NULL,
  PRIMARY KEY  (email_lower)
) {$c};";

		$schemas['camp_reviews'] = 'CREATE TABLE ' . TTLB_Db::table( 'camp_reviews' ) . " (
  id char(36) NOT NULL,
  booking_id varchar(64) NOT NULL,
  email_lower varchar(190) NOT NULL,
  name varchar(200) NOT NULL DEFAULT '',
  due_at datetime NOT NULL,
  status varchar(16) NOT NULL,
  reason varchar(200) NULL,
  queued_at datetime NULL,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  UNIQUE KEY booking_id (booking_id),
  KEY status_due (status,due_at),
  KEY email_lower (email_lower)
) {$c};";

		$schemas['camp_ids'] = 'CREATE TABLE ' . TTLB_Db::table( 'camp_ids' ) . " (
  email_lower varchar(190) NOT NULL,
  token_id char(16) NOT NULL,
  created_at datetime NOT NULL,
  PRIMARY KEY  (email_lower),
  UNIQUE KEY token_id (token_id)
) {$c};";

		return $schemas;
	}

	/**
	 * Formats a Unix time as the UTC datetime used in every campaign column.
	 *
	 * @param int $ts Unix time.
	 * @return string
	 */
	public static function dt( int $ts ): string {
		return gmdate( 'Y-m-d H:i:s', $ts );
	}

	/**
	 * Parses a stored UTC datetime. Null or empty gives 0.
	 *
	 * @param mixed $value Stored value.
	 * @return int
	 */
	public static function ts( $value ): int {
		if ( ! is_string( $value ) || '' === $value ) {
			return 0;
		}
		// Only the first 19 characters ("Y-m-d H:i:s"): datetime(3) columns add milliseconds, which are not needed here.
		$ts = strtotime( substr( $value, 0, 19 ) . ' UTC' );
		return false === $ts ? 0 : $ts;
	}

	/**
	 * Whether the campaign secret is stored.
	 *
	 * @return bool
	 */
	public static function has_secret(): bool {
		return '' !== (string) get_option( self::SECRET_OPTION, '' );
	}

	/**
	 * The raw 32-byte campaign secret. Created on first use when $create is true; never regenerated once stored, because a
	 * new secret would invalidate every unsubscribe link already sent.
	 *
	 * @param bool $create Create and store the secret when none exists.
	 * @return string Raw key bytes.
	 * @throws TTLB_Camp_Error secret_missing, secret_unavailable or secret_unreadable.
	 */
	public static function secret( bool $create = false ): string {
		$blob = (string) get_option( self::SECRET_OPTION, '' );
		if ( '' === $blob ) {
			if ( ! $create ) {
				throw new TTLB_Camp_Error( 'secret_missing', 'The campaign secret is not set yet.' );
			}
			self::store_secret( random_bytes( 32 ) );
			$blob = (string) get_option( self::SECRET_OPTION, '' );
		}
		$plain = TTLB_Crypto::decrypt( $blob );
		$raw   = null === $plain ? false : base64_decode( $plain, true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		if ( false === $raw || strlen( $raw ) < 32 ) {
			throw new TTLB_Camp_Error( 'secret_unreadable', 'The campaign secret cannot be read. Check the salts and TTLB_KEY.' );
		}
		return $raw;
	}

	/**
	 * Stores a raw secret, encrypted. Used on first use and by the legacy importer.
	 *
	 * @param string $raw Raw key bytes (at least 32).
	 * @return void
	 * @throws TTLB_Camp_Error When libsodium is not available or the option cannot be written.
	 */
	public static function store_secret( string $raw ): void {
		$blob = TTLB_Crypto::encrypt( base64_encode( $raw ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
		if ( null === $blob ) {
			throw new TTLB_Camp_Error( 'secret_unavailable', 'The campaign secret cannot be stored: libsodium is not available.' );
		}
		if ( ! add_option( self::SECRET_OPTION, $blob, '', 'no' ) ) {
			update_option( self::SECRET_OPTION, $blob, false );
		}
	}

	/**
	 * Unsubscribe id for an address. Created on first use. Returns the id.
	 *
	 * @param string $email_lower Lower-case address.
	 * @return string
	 * @throws TTLB_Camp_Error When an id cannot be created after retries.
	 */
	public static function unsubscribe_id( string $email_lower ): string {
		global $wpdb;
		$table = TTLB_Db::table( 'camp_ids' );
		for ( $attempt = 0; $attempt < 3; $attempt++ ) {
			$id = $wpdb->get_var( $wpdb->prepare( "SELECT token_id FROM {$table} WHERE email_lower = %s", $email_lower ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			if ( is_string( $id ) && '' !== $id ) {
				return $id;
			}
			$wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$table} (email_lower, token_id, created_at) VALUES (%s, %s, %s)", $email_lower, TTLB_Camp_Tokens::new_id(), self::dt( time() ) ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		}
		throw new TTLB_Camp_Error( 'id_unavailable', 'Could not create an unsubscribe id.' );
	}

	/**
	 * Address for an unsubscribe id, or null.
	 *
	 * @param string $token_id Token id.
	 * @return string|null Lower-case address.
	 */
	public static function email_for_id( string $token_id ): ?string {
		global $wpdb;
		$table = TTLB_Db::table( 'camp_ids' );
		$email = $wpdb->get_var( $wpdb->prepare( "SELECT email_lower FROM {$table} WHERE token_id = %s", $token_id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return is_string( $email ) && '' !== $email ? $email : null;
	}

	/**
	 * Unix time until which sending is paused (0 when not paused).
	 *
	 * @return int
	 */
	public static function pause_until(): int {
		return self::ts( (string) get_option( self::PAUSE_OPTION, '' ) );
	}

	/**
	 * Sets the pause end time.
	 *
	 * @param int $ts Unix time.
	 * @return void
	 */
	public static function set_pause_until( int $ts ): void {
		update_option( self::PAUSE_OPTION, self::dt( $ts ), false );
	}

	/**
	 * Lower-case form of an email address for matching (suppression, outbox, CRM email_lower). Multibyte-safe, so
	 * non-ASCII addresses fold the same way the CRM folds them.
	 *
	 * @param string $email Address.
	 * @return string
	 */
	public static function fold( string $email ): string {
		return mb_strtolower( trim( $email ), 'UTF-8' );
	}

	/**
	 * Runs $fn in a transaction. Commits on return, rolls back and rethrows on any exception.
	 *
	 * @param callable $fn Work.
	 * @return mixed What $fn returns.
	 * @throws Throwable After a rollback.
	 */
	public static function tx( callable $fn ) {
		global $wpdb;
		// Without an open transaction the writes would autocommit one by one, so a failed start must stop the work here.
		if ( false === $wpdb->query( 'START TRANSACTION' ) ) {
			throw new RuntimeException( 'transaction start failed' );
		}
		try {
			$result = $fn();
			if ( false === $wpdb->query( 'COMMIT' ) ) {
				throw new RuntimeException( 'commit failed' );
			}
			return $result;
		} catch ( Throwable $e ) {
			$wpdb->query( 'ROLLBACK' );
			throw $e;
		}
	}

	/**
	 * Whether test seams are honoured: a local or development environment, or the constant TTLB_ALLOW_TEST_SEAMS set to true.
	 * On a production site without that constant, the test seam filters and actions are ignored.
	 *
	 * @return bool
	 */
	public static function seams_enabled(): bool {
		// Same expression as the booking module's test_seams_allowed(): the constant counts only when it is exactly true.
		return self::seams_allowed( TTLB_Util::is_local_env(), defined( 'TTLB_ALLOW_TEST_SEAMS' ) && true === constant( 'TTLB_ALLOW_TEST_SEAMS' ) );
	}

	/**
	 * The gate itself, separated so it can be checked without changing the environment.
	 *
	 * @param bool $local    The environment is local or development.
	 * @param bool $constant TTLB_ALLOW_TEST_SEAMS is true.
	 * @return bool
	 */
	public static function seams_allowed( bool $local, bool $constant ): bool {
		return $local || $constant;
	}

	/**
	 * Applies a test-seam filter. Returns $value unchanged when seams are not enabled.
	 *
	 * @param string $name  Hook name (ttlb_* seam).
	 * @param mixed  $value Default value.
	 * @param mixed  ...$args Extra arguments.
	 * @return mixed
	 */
	public static function seam_filter( string $name, $value, ...$args ) {
		return self::seams_enabled() ? apply_filters( $name, $value, ...$args ) : $value;
	}

	/**
	 * Runs a test-seam action. Does nothing when seams are not enabled.
	 *
	 * @param string $name Hook name (ttlb_* seam).
	 * @param mixed  ...$args Arguments.
	 * @return void
	 */
	public static function seam_action( string $name, ...$args ): void {
		if ( self::seams_enabled() ) {
			do_action( $name, ...$args );
		}
	}

	/**
	 * Throws when a write reported a database error (false). An UPDATE that matched no row is 0, not false, and is fine.
	 *
	 * @param mixed  $result Return value of $wpdb->query() or insert().
	 * @param string $what   What was written (for the log; no values).
	 * @return int The affected row count.
	 * @throws RuntimeException On a database error.
	 */
	public static function must( $result, string $what ): int {
		if ( false === $result ) {
			throw new RuntimeException( 'database write failed: ' . $what );
		}
		return (int) $result;
	}
}

/**
 * Campaign settings in one option. Keys mirror CAMPAIGN_MAX_PER_HOUR, CAMPAIGN_SENDER_ADDRESS_LINE, REVIEW_REQUEST_URL and
 * REVIEW_REQUEST_DELAY_HOURS from the Node service. They are not in TTLB_Settings (core), so they live here.
 */
final class TTLB_Camp_Settings {

	const DEFAULT_MAX_PER_HOUR = 30;
	const MAX_PER_HOUR_RANGE   = array( 1, 300 );
	const DEFAULT_DELAY_HOURS  = 2;
	const DELAY_RANGE          = array( 0, 720 );
	const ADDRESS_MAX          = 300;

	/**
	 * Current settings.
	 *
	 * @return array{max_per_hour:int,sender_address:string,review_url:string,review_delay_hours:int}
	 */
	public static function get(): array {
		$stored = get_option( TTLB_Camp_Store::SETTINGS_OPTION, array() );
		$stored = is_array( $stored ) ? $stored : array();
		$max    = isset( $stored['max_per_hour'] ) ? (int) $stored['max_per_hour'] : self::DEFAULT_MAX_PER_HOUR;
		$delay  = isset( $stored['review_delay_hours'] ) ? (int) $stored['review_delay_hours'] : self::DEFAULT_DELAY_HOURS;
		$review = isset( $stored['review_url'] ) && is_string( $stored['review_url'] ) ? $stored['review_url'] : '';
		$addr   = isset( $stored['sender_address'] ) && is_string( $stored['sender_address'] ) ? $stored['sender_address'] : '';
		return array(
			'max_per_hour'       => max( self::MAX_PER_HOUR_RANGE[0], min( self::MAX_PER_HOUR_RANGE[1], $max ) ),
			'sender_address'     => $addr,
			'review_url'         => $review,
			'review_delay_hours' => max( self::DELAY_RANGE[0], min( self::DELAY_RANGE[1], $delay ) ),
		);
	}

	/**
	 * Validates and saves. Nothing is written when any value is invalid.
	 *
	 * @param array<string,mixed> $input Form values.
	 * @return string[] Errors (empty on success).
	 */
	public static function save( array $input ): array {
		$errors  = array();
		$max_raw = isset( $input['max_per_hour'] ) && is_string( $input['max_per_hour'] ) ? trim( $input['max_per_hour'] ) : '';
		if ( 1 !== preg_match( '/^\d{1,4}$/', $max_raw ) || (int) $max_raw < self::MAX_PER_HOUR_RANGE[0] || (int) $max_raw > self::MAX_PER_HOUR_RANGE[1] ) {
			$errors[] = sprintf( 'Emails per hour must be a whole number from %d to %d.', self::MAX_PER_HOUR_RANGE[0], self::MAX_PER_HOUR_RANGE[1] );
		}
		$delay_raw = isset( $input['review_delay_hours'] ) && is_string( $input['review_delay_hours'] ) ? trim( $input['review_delay_hours'] ) : '';
		if ( 1 !== preg_match( '/^\d{1,4}$/', $delay_raw ) || (int) $delay_raw < self::DELAY_RANGE[0] || (int) $delay_raw > self::DELAY_RANGE[1] ) {
			$errors[] = sprintf( 'Review delay must be a whole number of hours from %d to %d.', self::DELAY_RANGE[0], self::DELAY_RANGE[1] );
		}
		$address = isset( $input['sender_address'] ) && is_string( $input['sender_address'] ) ? $input['sender_address'] : '';
		$address = TTLB_Camp_Render::one_line( $address, self::ADDRESS_MAX );
		$review  = isset( $input['review_url'] ) && is_string( $input['review_url'] ) ? trim( $input['review_url'] ) : '';
		if ( '' !== $review && ! TTLB_Util::is_http_url( $review, true ) ) {
			$errors[] = 'The review link must be an https URL.';
		}
		if ( array() !== $errors ) {
			return $errors;
		}
		update_option(
			TTLB_Camp_Store::SETTINGS_OPTION,
			array(
				'max_per_hour'       => (int) $max_raw,
				'sender_address'     => $address,
				'review_url'         => $review,
				'review_delay_hours' => (int) $delay_raw,
			),
			false
		);
		return array();
	}
}
