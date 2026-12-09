<?php
/**
 * Plugin settings: one option (ttlb_settings) with defaults that mirror booking-server/src/config.mjs.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Secrets are stored encrypted with TTLB_Crypto. A wp-config constant with the listed name overrides the stored value.
 *
 * Read rules (important for module authors):
 *  - get() never returns a secret in clear text. For a secret it returns SECRET_MASK when a value is set, else ''.
 *  - secret_value() is the only accessor that returns the plain secret. Use it on the server only, never in a response,
 *    a log, an email or a Slack message.
 *
 * Extension points (additive, no core edits needed):
 *  - filter `ttlb_setting_defaults` (array key => default): add keys.
 *  - filter `ttlb_setting_secrets` (array key => wp-config constant name): add encrypted secret keys.
 *  - filter `ttlb_setting_validators` (array key => callable(mixed $raw): mixed): validate a module key on save. The callable
 *    returns the clean value or throws InvalidArgumentException with a message for the admin.
 *  - filter `ttlb_settings_option_name` (string): option name; tests use a separate name so live settings are not touched.
 *  - action `ttlb_settings_sections` on the Settings page, inside the form: print your own fields.
 *  - action `ttlb_settings_save` (array $post): after the nonce and capability checks in the save handler.
 */
final class TTLB_Settings {

	/** Default option name. Read it through option_name(), which applies the ttlb_settings_option_name filter. */
	const OPTION = 'ttlb_settings';

	/** Shown in place of a stored secret. */
	const SECRET_MASK = '********';

	/** @var array<string,mixed>|null Stored values, loaded once per request. */
	private static $stored = null;

	/** @var string|null Option name the cache belongs to. */
	private static $stored_name = null;

	/**
	 * Option name in use (ttlb_settings unless a filter changes it).
	 *
	 * @return string
	 */
	public static function option_name(): string {
		$name = apply_filters( 'ttlb_settings_option_name', self::OPTION );
		return is_string( $name ) && '' !== $name ? $name : self::OPTION;
	}

	/**
	 * Secret keys and the wp-config constant that overrides each one. Modules add theirs with the ttlb_setting_secrets filter.
	 *
	 * @return array<string,string>
	 */
	public static function secrets(): array {
		$secrets = array(
			'turnstile_secret'  => 'TTLB_TURNSTILE_SECRET',
			'slack_webhook_url' => 'TTLB_SLACK_WEBHOOK_URL',
		);
		$filtered = apply_filters( 'ttlb_setting_secrets', $secrets );
		return is_array( $filtered ) ? $filtered : $secrets;
	}

	/**
	 * True when the key holds a secret.
	 *
	 * @param string $key Setting key.
	 * @return bool
	 */
	public static function is_secret( string $key ): bool {
		return array_key_exists( $key, self::secrets() );
	}

	/**
	 * Default values. Mirrors booking-server/src/config.mjs (MEETING_MINUTES 20, BUFFER_MINUTES 10, SLOT_STEP_MINUTES 30,
	 * MIN_NOTICE_HOURS 12, MAX_DAYS_AHEAD 30, WORKING_HOURS Mon to Fri 09:00-17:00, OWNER_TIMEZONE America/New_York,
	 * BOOKING_MAX_PER_HOUR 10, BOOKING_MAX_PER_DAY 30). public_site_url defaults to the WordPress home URL.
	 * Modules add keys with the ttlb_setting_defaults filter.
	 *
	 * @return array<string,mixed>
	 */
	public static function defaults(): array {
		$window = array( '09:00-17:00' );
		$base   = array(
			'owner_name'           => 'Trusted Tech Leader',
			'owner_email'          => '',
			'notify_emails'        => array(),
			'owner_timezone'       => 'America/New_York',
			'owner_local_timezone' => '',
			'working_hours'        => array(
				'mon' => $window,
				'tue' => $window,
				'wed' => $window,
				'thu' => $window,
				'fri' => $window,
				'sat' => array(),
				'sun' => array(),
			),
			'meeting_minutes'      => 20,
			'buffer_minutes'       => 10,
			'slot_step_minutes'    => 30,
			'min_notice_hours'     => 12,
			'max_days_ahead'       => 30,
			'meeting_link'         => '',
			'booking_max_per_hour' => 10,
			'booking_max_per_day'  => 30,
			'turnstile_site_key'   => '',
			'turnstile_secret'     => '',
			'slack_webhook_url'    => '',
			'public_site_url'      => untrailingslashit( home_url() ),
			'allowed_origins'      => '',
		);
		$filtered = apply_filters( 'ttlb_setting_defaults', $base );
		return is_array( $filtered ) ? $filtered : $base;
	}

	/**
	 * Validators added by modules (ttlb_setting_validators).
	 *
	 * @return array<string,callable>
	 */
	public static function validators(): array {
		$validators = apply_filters( 'ttlb_setting_validators', array() );
		return is_array( $validators ) ? $validators : array();
	}

	/**
	 * Stored option values (secrets still encrypted).
	 *
	 * @return array<string,mixed>
	 */
	private static function stored(): array {
		$name = self::option_name();
		if ( null === self::$stored || self::$stored_name !== $name ) {
			$value             = get_option( $name, array() );
			self::$stored      = is_array( $value ) ? $value : array();
			self::$stored_name = $name;
		}
		return self::$stored;
	}

	/**
	 * Clears the per-request cache. Call after writing options outside this class.
	 *
	 * @return void
	 */
	public static function flush_cache(): void {
		self::$stored      = null;
		self::$stored_name = null;
	}

	/**
	 * Reads one setting. Stored value first, then $default when given, then the built-in default. For a secret the return
	 * value is SECRET_MASK when a value is set and '' when not. The plain secret is available only from secret_value().
	 *
	 * @param string $key     Setting key.
	 * @param mixed  $default Value when the key is not stored and has no default. An explicit default overrides the built-in.
	 * @return mixed
	 */
	public static function get( string $key, $default = null ) {
		if ( self::is_secret( $key ) ) {
			return null === self::secret_value( $key ) ? '' : self::SECRET_MASK;
		}
		$stored = self::stored();
		if ( array_key_exists( $key, $stored ) ) {
			return $stored[ $key ];
		}
		if ( null !== $default ) {
			return $default;
		}
		$defaults = self::defaults();
		return array_key_exists( $key, $defaults ) ? $defaults[ $key ] : null;
	}

	/**
	 * Plain value of a secret: the wp-config constant if set and non-empty, else the decrypted stored value. Server use only.
	 *
	 * @param string $key Secret key.
	 * @return string|null Null when not set or not readable.
	 */
	public static function secret_value( string $key ): ?string {
		$constants = self::secrets();
		if ( isset( $constants[ $key ] ) && defined( $constants[ $key ] ) ) {
			$value = (string) constant( $constants[ $key ] );
			if ( '' !== $value ) {
				return $value;
			}
		}
		$stored = self::stored();
		if ( empty( $stored[ $key ] ) || ! is_string( $stored[ $key ] ) ) {
			return null;
		}
		return TTLB_Crypto::decrypt( $stored[ $key ] );
	}

	/**
	 * Where a secret comes from: "constant", "stored", "unreadable" or "none". "unreadable" means a stored blob exists but
	 * cannot be decrypted (the salt or TTLB_KEY changed, or the blob was damaged). The owner must type the value again.
	 *
	 * @param string $key Secret key.
	 * @return string
	 */
	public static function secret_source( string $key ): string {
		$constants = self::secrets();
		if ( isset( $constants[ $key ] ) && defined( $constants[ $key ] ) && '' !== (string) constant( $constants[ $key ] ) ) {
			return 'constant';
		}
		$stored = self::stored();
		if ( empty( $stored[ $key ] ) || ! is_string( $stored[ $key ] ) ) {
			return 'none';
		}
		return null === TTLB_Crypto::decrypt( $stored[ $key ] ) ? 'unreadable' : 'stored';
	}

	/**
	 * All settings for display. Secrets are replaced by SECRET_MASK when readable, and by '' otherwise.
	 *
	 * @return array<string,mixed>
	 */
	public static function all(): array {
		$out = array();
		foreach ( self::defaults() as $key => $default ) {
			if ( self::is_secret( $key ) ) {
				$out[ $key ] = null === self::secret_value( $key ) ? '' : self::SECRET_MASK;
			} else {
				$out[ $key ] = self::get( $key, $default );
			}
		}
		return $out;
	}

	/**
	 * Writes one setting. Secrets are encrypted. An empty secret removes the stored value.
	 *
	 * @param string $key   Setting key (must exist in defaults()).
	 * @param mixed  $value New value.
	 * @return bool False when a secret could not be encrypted.
	 * @throws InvalidArgumentException For an unknown key.
	 */
	public static function set( string $key, $value ): bool {
		// A key is known when it has a default or is a registered secret (a module may register a secret without a default).
		if ( ! array_key_exists( $key, self::defaults() ) && ! self::is_secret( $key ) ) {
			throw new InvalidArgumentException( 'Unknown setting.' );
		}
		$stored = self::stored();
		if ( self::is_secret( $key ) ) {
			$plain = (string) $value;
			if ( '' === $plain ) {
				unset( $stored[ $key ] );
			} else {
				$blob = TTLB_Crypto::encrypt( $plain );
				if ( null === $blob ) {
					return false;
				}
				$stored[ $key ] = $blob;
			}
		} else {
			$stored[ $key ] = $value;
		}
		update_option( self::option_name(), $stored, false );
		self::$stored      = $stored;
		self::$stored_name = self::option_name();
		return true;
	}

	/**
	 * Origins that may call the API with CORS, as in config.mjs: ALLOWED_ORIGINS, or the site origin when empty.
	 *
	 * @return string[]
	 */
	public static function allowed_origins(): array {
		$raw = trim( (string) self::get( 'allowed_origins', '' ) );
		if ( '' === $raw ) {
			// No explicit default here: an explicit '' would hide the built-in home URL default.
			$origin = TTLB_Util::origin( (string) self::get( 'public_site_url' ) );
			return null === $origin ? array() : array( $origin );
		}
		$list = array();
		foreach ( explode( ',', $raw ) as $item ) {
			$item = rtrim( trim( $item ), '/' );
			if ( '' !== $item && null !== TTLB_Util::origin( $item ) ) {
				$list[] = TTLB_Util::origin( $item );
			}
		}
		return array_values( array_unique( $list ) );
	}

	/**
	 * Validates and saves a full settings form. Nothing is written when any value is invalid.
	 *
	 * @param array<string,mixed> $input Form values (already unslashed). Secret fields: blank keeps the stored value.
	 * @param array<string,mixed> $clear Secret keys whose checkbox was ticked: they are removed.
	 * @return string[] Error messages. Empty on success.
	 */
	public static function save_from_form( array $input, array $clear = array() ): array {
		$errors = array();
		$values = array();

		$text = static function ( $key, $max, $required = false ) use ( $input, &$errors, &$values ) {
			$v = isset( $input[ $key ] ) && is_string( $input[ $key ] ) ? TTLB_Util::clean_text( $input[ $key ] ) : '';
			$v = preg_replace( '/[\r\n\t]+/', ' ', $v );
			if ( $required && '' === $v ) {
				$errors[] = sprintf( '%s is required.', $key );
			} elseif ( strlen( $v ) > $max ) {
				$errors[] = sprintf( '%s must be at most %d characters.', $key, $max );
			}
			$values[ $key ] = $v;
		};

		$text( 'owner_name', 100, true );
		$text( 'turnstile_site_key', 200 );
		$text( 'meeting_link', 500 );
		$text( 'public_site_url', 500 );
		$text( 'allowed_origins', 1000 );

		$values['owner_email'] = self::email_field( $input, 'owner_email', $errors );
		$values['notify_emails'] = array();
		$raw_notify = isset( $input['notify_emails'] ) && is_string( $input['notify_emails'] ) ? $input['notify_emails'] : '';
		foreach ( array_filter( array_map( 'trim', explode( ',', $raw_notify ) ) ) as $address ) {
			if ( TTLB_Util::is_valid_email( $address ) ) {
				$values['notify_emails'][] = $address;
			} else {
				$errors[] = 'notify_emails contains an invalid email address.';
			}
		}
		if ( count( $values['notify_emails'] ) > 20 ) {
			$errors[] = 'notify_emails allows at most 20 addresses.';
		}

		$values['owner_timezone'] = self::timezone_field( $input, 'owner_timezone', $errors, true );
		$values['owner_local_timezone'] = self::timezone_field( $input, 'owner_local_timezone', $errors, false );

		$values['working_hours'] = array();
		$hours = isset( $input['working_hours'] ) && is_array( $input['working_hours'] ) ? $input['working_hours'] : array();
		foreach ( array_keys( self::defaults()['working_hours'] ) as $day ) {
			$raw = isset( $hours[ $day ] ) && is_string( $hours[ $day ] ) ? $hours[ $day ] : '';
			$windows = array();
			foreach ( array_filter( array_map( 'trim', explode( ',', $raw ) ) ) as $window ) {
				if ( 1 !== preg_match( '/^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/', $window, $m ) ) {
					$errors[] = sprintf( 'Working hours for %s: "%s" must look like 09:00-17:00.', $day, $window );
					continue;
				}
				if ( (int) $m[1] * 60 + (int) $m[2] >= (int) $m[3] * 60 + (int) $m[4] ) {
					$errors[] = sprintf( 'Working hours for %s: "%s" must end after it starts.', $day, $window );
					continue;
				}
				$windows[] = $window;
			}
			$values['working_hours'][ $day ] = $windows;
		}

		$ints = array(
			'meeting_minutes'      => array( 5, 480 ),
			'buffer_minutes'       => array( 0, 240 ),
			'slot_step_minutes'    => array( 5, 480 ),
			'min_notice_hours'     => array( 0, 8760 ),
			'max_days_ahead'       => array( 1, 365 ),
			'booking_max_per_hour' => array( 1, 1000 ),
			'booking_max_per_day'  => array( 1, 10000 ),
		);
		foreach ( $ints as $key => $range ) {
			$raw = isset( $input[ $key ] ) && is_string( $input[ $key ] ) ? trim( $input[ $key ] ) : '';
			if ( 1 !== preg_match( '/^\d{1,6}$/', $raw ) || (int) $raw < $range[0] || (int) $raw > $range[1] ) {
				$errors[] = sprintf( '%s must be a whole number from %d to %d.', $key, $range[0], $range[1] );
				$values[ $key ] = null;
				continue;
			}
			$values[ $key ] = (int) $raw;
		}

		if ( '' !== $values['meeting_link'] && ! TTLB_Util::is_http_url( $values['meeting_link'] ) ) {
			$errors[] = 'meeting_link must be an absolute http or https URL.';
		}
		if ( ! TTLB_Util::is_http_url( $values['public_site_url'] ) ) {
			$errors[] = 'public_site_url must be an absolute http or https URL.';
		}

		// Module keys: validated by their registered validator, or cleaned as text (or a list of text) when none is registered.
		// A key is handled only when the form sent it, so a module section that is not on the page never clears its values.
		$validators = self::validators();
		foreach ( array_keys( self::defaults() ) as $key ) {
			if ( array_key_exists( $key, $values ) || self::is_secret( $key ) || ! array_key_exists( $key, $input ) ) {
				continue;
			}
			try {
				if ( isset( $validators[ $key ] ) && is_callable( $validators[ $key ] ) ) {
					$values[ $key ] = call_user_func( $validators[ $key ], $input[ $key ] );
				} elseif ( is_array( $input[ $key ] ) ) {
					$values[ $key ] = array_values( array_map( static function ( $v ) {
						return is_string( $v ) ? TTLB_Util::clip( TTLB_Util::clean_text( $v ), 500 ) : '';
					}, array_slice( $input[ $key ], 0, 50 ) ) );
				} else {
					$values[ $key ] = TTLB_Util::clip( preg_replace( '/[\r\n\t]+/', ' ', TTLB_Util::clean_text( (string) $input[ $key ] ) ), 500 );
				}
			} catch ( InvalidArgumentException $e ) {
				$errors[] = $e->getMessage();
			}
		}

		$secret_input = isset( $input['secrets'] ) && is_array( $input['secrets'] ) ? $input['secrets'] : array();
		$secret_new   = array();
		foreach ( array_keys( self::secrets() ) as $key ) {
			$new = isset( $secret_input[ $key ] ) && is_string( $secret_input[ $key ] ) ? trim( $secret_input[ $key ] ) : '';
			if ( isset( $clear[ $key ] ) && '' === $new ) {
				$secret_new[ $key ] = '';
			} elseif ( '' !== $new ) {
				if ( strlen( $new ) > 500 ) {
					$errors[] = sprintf( '%s is too long.', $key );
				}
				$secret_new[ $key ] = $new;
			}
		}
		if ( ! empty( $secret_new['slack_webhook_url'] ) && ! TTLB_Util::is_http_url( $secret_new['slack_webhook_url'], true ) ) {
			$errors[] = 'slack_webhook_url must be an https URL.';
		}
		// Turnstile: a site key without a secret would show a widget that can never be verified. Refuse it.
		if ( '' !== $values['turnstile_site_key'] ) {
			$secret_after = array_key_exists( 'turnstile_secret', $secret_new ) ? $secret_new['turnstile_secret'] : ( null === self::secret_value( 'turnstile_secret' ) ? '' : 'keep' );
			if ( '' === $secret_after ) {
				$errors[] = 'A Turnstile site key needs a Turnstile secret key. Enter the secret or clear the site key.';
			}
		}
		if ( ! empty( $secret_new ) && ! TTLB_Crypto::available() ) {
			$errors[] = 'Secrets cannot be stored: libsodium is not available on this PHP build.';
		}

		if ( $errors ) {
			return $errors;
		}

		foreach ( $values as $key => $value ) {
			self::set( $key, $value );
		}
		foreach ( $secret_new as $key => $value ) {
			if ( ! self::set( $key, $value ) ) {
				$errors[] = sprintf( 'Could not store %s.', $key );
			}
		}
		return $errors;
	}

	/**
	 * Validates an optional email field from a form.
	 *
	 * @param array<string,mixed> $input  Form values.
	 * @param string              $key    Field name.
	 * @param string[]            $errors Collected errors (by reference).
	 * @return string
	 */
	private static function email_field( array $input, string $key, array &$errors ): string {
		$v = isset( $input[ $key ] ) && is_string( $input[ $key ] ) ? trim( $input[ $key ] ) : '';
		if ( '' !== $v && ! TTLB_Util::is_valid_email( $v ) ) {
			$errors[] = sprintf( '%s must be a valid email address.', $key );
		}
		return $v;
	}

	/**
	 * Validates an IANA timezone field.
	 *
	 * @param array<string,mixed> $input    Form values.
	 * @param string              $key      Field name.
	 * @param string[]            $errors   Collected errors (by reference).
	 * @param bool                $required Whether the field must be filled.
	 * @return string
	 */
	private static function timezone_field( array $input, string $key, array &$errors, bool $required ): string {
		$v = isset( $input[ $key ] ) && is_string( $input[ $key ] ) ? trim( $input[ $key ] ) : '';
		if ( '' === $v ) {
			if ( $required ) {
				$errors[] = sprintf( '%s is required.', $key );
			}
			return '';
		}
		if ( ! in_array( $v, timezone_identifiers_list(), true ) ) {
			$errors[] = sprintf( '%s must be a valid IANA timezone, e.g. Europe/Berlin.', $key );
		}
		return $v;
	}
}
