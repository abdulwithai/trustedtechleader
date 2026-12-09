<?php
/**
 * Forms: pure rules, as booking-server/src/features/forms/model.mjs. No database and no I/O, so every rule can be
 * tested directly. Messages are the Node messages, word for word.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Definition validation, value validation, the public view, lead text and the redirect rule.
 */
final class TTLB_Form_Model {

	/** Field types the builder offers. */
	const FIELD_TYPES = array( 'text', 'email', 'phone', 'textarea', 'select', 'checkbox', 'number', 'date' );

	/** Types with a maximum length. */
	const TEXT_TYPES = array( 'text', 'email', 'phone', 'textarea' );

	/** Submissions kept per form. The oldest are dropped. */
	const SUBMISSIONS_PER_FORM = 5000;

	/** Forms per site. */
	const MAX_FORMS = 200;

	/** Fields per form. */
	const MAX_FIELDS = 20;

	/** Options per dropdown. */
	const MAX_OPTIONS = 50;

	/** Attribution JSON kept with a submission, in bytes. */
	const SOURCE_JSON_MAX = 2048;

	/** Slug length limit. */
	const SLUG_MAX = 60;

	/** Success text when the owner leaves it blank. */
	const DEFAULT_SUCCESS = 'Thanks, we have your details and will be in touch.';

	/** Button text when the owner leaves it blank. */
	const DEFAULT_SUBMIT = 'Send';

	/** Largest maxLength an owner may set, per text type. */
	const CAPS = array( 'text' => 500, 'textarea' => 2000, 'email' => 254, 'phone' => 40 );

	/** maxLength when the owner leaves it blank, per text type. */
	const DEFAULTS = array( 'text' => 200, 'textarea' => 2000, 'email' => 254, 'phone' => 40 );

	/** Slug rule. */
	const SLUG_RE = '/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/D';

	/** Field id rule (ids supplied by the builder). */
	const FIELD_ID_RE = '/^[a-z][a-z0-9_]{0,39}$/D';

	/** Email rule (as the leads store). */
	const EMAIL_RE = '/^[^\s@<>"\',;]+@[^\s@<>"\',;]+\.[^\s@<>"\',;]+$/uD';

	/** Phone rule. */
	const PHONE_RE = '/^\+?[0-9 ()\-.]+$/D';

	/** Date rule (YYYY-MM-DD). */
	const DATE_RE = '/^\d{4}-\d{2}-\d{2}$/D';

	/** Control characters. */
	const CONTROL_RE = '/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/';

	/**
	 * Cleans a text value: strips control characters, trims, and (single-line) collapses line breaks. Non-strings are
	 * refused, as cleanText in model.mjs (numbers included).
	 *
	 * @param mixed  $value     Input.
	 * @param int    $max       Maximum characters.
	 * @param string $label     Label for messages.
	 * @param bool   $multiline Keep line breaks.
	 * @param bool   $required  Refuse empty.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function clean_text( $value, int $max, string $label, bool $multiline = false, bool $required = false ): string {
		if ( null === $value ) {
			$value = '';
		}
		if ( ! is_string( $value ) ) {
			throw self::invalid( $label . ' must be text' );
		}
		$out = (string) preg_replace( self::CONTROL_RE, '', $value );
		if ( $multiline ) {
			$out = trim( (string) preg_replace( '/\r\n?/', "\n", $out ) );
		} else {
			$out = trim( (string) preg_replace( '/ {2,}/', ' ', (string) preg_replace( '/[\r\n\t]+/', ' ', $out ) ) );
		}
		if ( '' === $out && $required ) {
			throw self::invalid( $label . ' is required' );
		}
		if ( mb_strlen( $out, 'UTF-8' ) > $max ) {
			throw self::invalid( $label . ' must be at most ' . $max . ' characters' );
		}
		return $out;
	}

	/**
	 * A redirect after submit: an https address, or a path on this site. Never "//host" or "/\host".
	 *
	 * @param string $redirect Address.
	 * @return bool
	 */
	public static function is_allowed_redirect( string $redirect ): bool {
		if ( 1 === preg_match( '/\s/u', $redirect ) ) {
			return false;
		}
		if ( str_starts_with( $redirect, '/' ) ) {
			return 1 !== preg_match( '#^/[/\\\\]#', $redirect );
		}
		$parts = parse_url( $redirect );
		return is_array( $parts ) && isset( $parts['scheme'], $parts['host'] ) && 'https' === strtolower( (string) $parts['scheme'] ) && '' !== (string) $parts['host'];
	}

	/**
	 * Slug: cleaned, lower-cased, and within the slug rule.
	 *
	 * @param mixed $value Input.
	 * @return string
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_slug( $value ): string {
		$slug = strtolower( self::clean_text( $value, self::SLUG_MAX, 'slug', false, true ) );
		if ( 1 !== preg_match( self::SLUG_RE, $slug ) ) {
			throw self::invalid( 'slug must use lowercase letters, numbers and hyphens (1 to 60 characters, not starting or ending with a hyphen)' );
		}
		return $slug;
	}

	/**
	 * Validates one field. The id is returned as given (null when absent); normalize_form fills it in.
	 *
	 * @param mixed                $raw      Field object.
	 * @param int                  $index    Zero-based position, for messages.
	 * @param array<string,bool>   $seen_ids Ids seen so far (by reference).
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	private static function normalize_field( $raw, int $index, array &$seen_ids ): array {
		$n = $index + 1;
		if ( ! self::is_object( $raw ) ) {
			throw self::invalid( 'Field ' . $n . ' must be an object' );
		}
		$type = $raw['type'] ?? null;
		if ( ! is_string( $type ) || ! in_array( $type, self::FIELD_TYPES, true ) ) {
			throw self::invalid( 'Field ' . $n . ' type must be one of: ' . implode( ', ', self::FIELD_TYPES ) );
		}
		$label = self::clean_text( $raw['label'] ?? null, 120, 'Field ' . $n . ' label', false, true );
		$id    = null;
		if ( isset( $raw['id'] ) && '' !== $raw['id'] ) {
			if ( ! is_string( $raw['id'] ) || 1 !== preg_match( self::FIELD_ID_RE, $raw['id'] ) ) {
				throw self::invalid( 'Field "' . $label . '" has an invalid id' );
			}
			if ( isset( $seen_ids[ $raw['id'] ] ) ) {
				throw self::invalid( 'Field "' . $label . '" has a duplicate id' );
			}
			$seen_ids[ $raw['id'] ] = true;
			$id                     = $raw['id'];
		}
		// An email field identifies the lead, so it is always required.
		$required    = 'email' === $type ? true : ( ( $raw['required'] ?? null ) === true );
		$placeholder = self::clean_text( $raw['placeholder'] ?? null, 120, 'Field "' . $label . '" placeholder' );

		$options = array();
		if ( 'select' === $type ) {
			$source = $raw['options'] ?? null;
			if ( is_array( $source ) ) {
				$list = array_values( $source );
			} elseif ( is_string( $source ) ) {
				$list = preg_split( '/\r?\n/', $source ) ?: array();
			} else {
				$list = array();
			}
			if ( count( $list ) > self::MAX_OPTIONS ) {
				throw self::invalid( 'Field "' . $label . '" can have at most ' . self::MAX_OPTIONS . ' options' );
			}
			foreach ( $list as $option ) {
				$text = self::clean_text( $option, 120, 'An option of "' . $label . '"' );
				if ( '' !== $text && ! in_array( $text, $options, true ) ) {
					$options[] = $text;
				}
			}
			if ( array() === $options ) {
				throw self::invalid( 'Dropdown "' . $label . '" needs at least one option' );
			}
		}

		$max_length = null;
		if ( in_array( $type, self::TEXT_TYPES, true ) ) {
			$requested = $raw['maxLength'] ?? null;
			if ( null === $requested || '' === $requested ) {
				$max_length = self::DEFAULTS[ $type ];
			} else {
				$cap  = self::CAPS[ $type ];
				$whole = self::whole_number( $requested );
				if ( null === $whole || $whole < 1 || $whole > $cap ) {
					throw self::invalid( 'Field "' . $label . '" maximum length must be a whole number from 1 to ' . $cap );
				}
				$max_length = $whole;
			}
		}

		return array(
			'id'          => $id,
			'type'        => $type,
			'label'       => $label,
			'required'    => $required,
			'placeholder' => $placeholder,
			'options'     => $options,
			'maxLength'   => $max_length,
		);
	}

	/**
	 * Validates a form definition (create or update). Returns the cleaned definition, without slug, id or timestamps.
	 * Field ids that are missing are filled from $random_hex(4), as "f" plus eight hex characters.
	 *
	 * @param mixed    $input      Request body.
	 * @param callable $random_hex Returns $bytes random bytes as hex.
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_form( $input, callable $random_hex ): array {
		if ( ! self::is_object( $input ) ) {
			throw self::invalid( 'Request body must be a JSON object' );
		}
		$body        = $input;
		$title       = self::clean_text( $body['title'] ?? null, 120, 'Title', false, true );
		$description = self::clean_text( $body['description'] ?? null, 500, 'Description', true );
		$submit      = self::clean_text( $body['submitLabel'] ?? null, 40, 'Button label' );
		$submit      = '' !== $submit ? $submit : self::DEFAULT_SUBMIT;
		$success     = self::clean_text( $body['successMessage'] ?? null, 300, 'Success message', true );
		$success     = '' !== $success ? $success : self::DEFAULT_SUCCESS;

		$raw_fields = $body['fields'] ?? null;
		if ( ! is_array( $raw_fields ) || ! array_is_list( $raw_fields ) || array() === $raw_fields ) {
			throw self::invalid( 'fields must be a list with at least one field' );
		}
		if ( count( $raw_fields ) > self::MAX_FIELDS ) {
			throw self::invalid( 'A form can have at most ' . self::MAX_FIELDS . ' fields' );
		}
		$seen   = array();
		$fields = array();
		foreach ( array_values( $raw_fields ) as $i => $raw ) {
			$fields[] = self::normalize_field( $raw, $i, $seen );
		}
		foreach ( $fields as $i => $field ) {
			if ( null === $field['id'] ) {
				$id = 'f' . $random_hex( 4 );
				// A collision needs a 1 in 4 billion draw; refusing is simpler than retrying.
				if ( isset( $seen[ $id ] ) ) {
					throw self::invalid( 'Could not create a field id. Save the form again.' );
				}
				$seen[ $id ]         = true;
				$fields[ $i ]['id'] = $id;
			}
		}

		$emails = 0;
		foreach ( $fields as $field ) {
			if ( 'email' === $field['type'] ) {
				++$emails;
			}
		}
		if ( $emails > 1 ) {
			throw self::invalid( 'A form can have at most one email field' );
		}
		$active = ( $body['active'] ?? null ) === true;
		if ( $active && 1 !== $emails ) {
			throw self::invalid( 'An active form needs exactly one email field (it identifies the lead). Add one, or save the form as inactive.' );
		}

		$ar         = self::is_object( $body['autoReply'] ?? null ) ? $body['autoReply'] : array();
		$auto_reply = array(
			'enabled' => ( $ar['enabled'] ?? null ) === true,
			'subject' => self::clean_text( $ar['subject'] ?? null, 150, 'Auto-reply subject' ),
			'body'    => self::clean_text( $ar['body'] ?? null, 5000, 'Auto-reply message', true ),
		);
		if ( $auto_reply['enabled'] ) {
			if ( 1 !== $emails ) {
				throw self::invalid( 'The auto-reply needs an email field on the form' );
			}
			if ( '' === $auto_reply['subject'] ) {
				throw self::invalid( 'Auto-reply subject is required when the auto-reply is on' );
			}
			if ( '' === $auto_reply['body'] ) {
				throw self::invalid( 'Auto-reply message is required when the auto-reply is on' );
			}
		}

		$redirect = self::clean_text( $body['redirectUrl'] ?? null, 500, 'Redirect URL' );
		if ( '' !== $redirect && ! self::is_allowed_redirect( $redirect ) ) {
			throw self::invalid( 'Redirect URL must be an https address or a path on this site, such as /thank-you/' );
		}

		return array(
			'title'          => $title,
			'description'    => $description,
			'submitLabel'    => $submit,
			'successMessage' => $success,
			'fields'         => $fields,
			'notifyOwner'    => ( $body['notifyOwner'] ?? null ) !== false,
			'autoReply'      => $auto_reply,
			'redirectUrl'    => '' !== $redirect ? $redirect : null,
			'active'         => $active,
		);
	}

	/**
	 * What the public page needs to render a form. Nothing internal (no notify settings, no auto-reply text).
	 *
	 * @param array<string,mixed> $form Stored form.
	 * @return array<string,mixed>
	 */
	public static function public_form( array $form ): array {
		$fields = array();
		foreach ( $form['fields'] as $f ) {
			$fields[] = array(
				'id'          => $f['id'],
				'type'        => $f['type'],
				'label'       => $f['label'],
				'required'    => $f['required'],
				'placeholder' => $f['placeholder'],
				'options'     => array_values( $f['options'] ),
				'maxLength'   => $f['maxLength'],
			);
		}
		return array(
			'slug'           => $form['slug'],
			'title'          => $form['title'],
			'description'    => $form['description'],
			'submitLabel'    => $form['submitLabel'],
			'successMessage' => $form['successMessage'],
			'redirectUrl'    => $form['redirectUrl'],
			'fields'         => $fields,
		);
	}

	/**
	 * Checks every submitted value against the form. Returns { fieldId: value }. Problems are reported together (up to
	 * five), joined by a space, so the visitor can fix them in one go.
	 *
	 * @param array<string,mixed> $form   Stored form (with fields).
	 * @param mixed               $values Submitted values (object).
	 * @return array<string,mixed>
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	public static function normalize_values( array $form, $values ): array {
		if ( ! self::is_object( $values ) ) {
			throw self::invalid( 'values must be an object' );
		}
		$out      = array();
		$problems = array();
		foreach ( $form['fields'] as $field ) {
			try {
				$out[ $field['id'] ] = self::normalize_value( $field, $values[ $field['id'] ] ?? null );
			} catch ( TTLB_Api_Error $e ) {
				$problems[] = $e->getMessage();
			}
		}
		if ( array() !== $problems ) {
			throw self::invalid( implode( ' ', array_slice( $problems, 0, 5 ) ) );
		}
		return $out;
	}

	/**
	 * One submitted value, checked against its field. Returns the value to store.
	 *
	 * @param array<string,mixed> $field Field.
	 * @param mixed               $raw   Submitted value.
	 * @return bool|float|string|null
	 * @throws TTLB_Api_Error 400 invalid_input.
	 */
	private static function normalize_value( array $field, $raw ) {
		$name = (string) $field['label'];
		if ( 'checkbox' === $field['type'] ) {
			if ( null === $raw || '' === $raw ) {
				$checked = false;
			} elseif ( is_bool( $raw ) ) {
				$checked = $raw;
			} elseif ( 'true' === $raw || 'false' === $raw ) {
				$checked = 'true' === $raw;
			} else {
				throw self::invalid( $name . ' must be checked or unchecked' );
			}
			if ( $field['required'] && ! $checked ) {
				throw self::invalid( $name . ' must be checked' );
			}
			return $checked;
		}
		if ( 'number' === $field['type'] ) {
			if ( null === $raw || ( is_string( $raw ) && '' === trim( $raw ) ) ) {
				if ( $field['required'] ) {
					throw self::invalid( $name . ' is required' );
				}
				return null;
			}
			$number = NAN;
			if ( is_int( $raw ) || is_float( $raw ) ) {
				$number = (float) $raw;
			} elseif ( is_string( $raw ) && 1 === preg_match( '/^-?\d+(\.\d+)?$/', trim( $raw ) ) ) {
				$number = (float) trim( $raw );
			}
			if ( ! is_finite( $number ) || abs( $number ) > 1e12 ) {
				throw self::invalid( $name . ' must be a number' );
			}
			return $number;
		}

		$max   = $field['maxLength'] ?? self::DEFAULTS[ $field['type'] ] ?? 200;
		$value = self::clean_text( $raw, (int) $max, $name, 'textarea' === $field['type'] );
		if ( '' === $value ) {
			if ( $field['required'] ) {
				throw self::invalid( $name . ' is required' );
			}
			return '';
		}
		if ( 'email' === $field['type'] && 1 !== preg_match( self::EMAIL_RE, $value ) ) {
			throw self::invalid( $name . ' must be a valid email address' );
		}
		if ( 'phone' === $field['type'] ) {
			$digits = strlen( (string) preg_replace( '/\D/', '', $value ) );
			if ( 1 !== preg_match( self::PHONE_RE, $value ) || $digits < 7 || $digits > 15 ) {
				throw self::invalid( $name . ' must be a phone number' );
			}
		}
		if ( 'date' === $field['type'] ) {
			$valid = 1 === preg_match( self::DATE_RE, $value );
			if ( $valid ) {
				$parts = array_map( 'intval', explode( '-', $value ) );
				$valid = checkdate( $parts[1], $parts[2], $parts[0] );
			}
			if ( ! $valid ) {
				throw self::invalid( $name . ' must be a valid date (YYYY-MM-DD)' );
			}
		}
		if ( 'select' === $field['type'] && ! in_array( $value, $field['options'], true ) ) {
			throw self::invalid( $name . ' must be one of the listed options' );
		}
		return $value;
	}

	/**
	 * Lead details from the form's fields: the email field, and name, company and phone found by label or type.
	 *
	 * @param array<string,mixed> $form   Stored form.
	 * @param array<string,mixed> $values Normalized values.
	 * @return array{email:string,name:string,company:string,phone:string}
	 */
	public static function lead_fields( array $form, array $values ): array {
		$email_field   = null;
		$company_field = null;
		$name_field    = null;
		$phone_field   = null;
		foreach ( $form['fields'] as $f ) {
			if ( 'email' === $f['type'] && null === $email_field ) {
				$email_field = $f;
			}
			if ( 'text' === $f['type'] && null === $company_field && 1 === preg_match( '/company|business|organi[sz]ation/i', $f['label'] ) ) {
				$company_field = $f;
			}
			if ( 'phone' === $f['type'] && null === $phone_field ) {
				$phone_field = $f;
			}
		}
		foreach ( $form['fields'] as $f ) {
			if ( 'text' === $f['type'] && 1 === preg_match( '/\bname\b/i', $f['label'] ) && $f !== $company_field ) {
				$name_field = $f;
				break;
			}
		}
		$text = static function ( ?array $field ) use ( $values ): string {
			return null !== $field && isset( $values[ $field['id'] ] ) && is_string( $values[ $field['id'] ] ) ? $values[ $field['id'] ] : '';
		};
		return array(
			'email'   => $text( $email_field ),
			'name'    => mb_substr( $text( $name_field ), 0, 200, 'UTF-8' ),
			'company' => mb_substr( $text( $company_field ), 0, 200, 'UTF-8' ),
			'phone'   => mb_substr( $text( $phone_field ), 0, 50, 'UTF-8' ),
		);
	}

	/**
	 * Text of one answer for display and CSV: checkboxes read Yes or No, unanswered reads empty.
	 *
	 * @param array<string,mixed> $field Field.
	 * @param mixed               $value Stored value.
	 * @return string
	 */
	public static function display_value( array $field, $value ): string {
		if ( 'checkbox' === $field['type'] ) {
			return $value ? 'Yes' : 'No';
		}
		if ( null === $value || '' === $value || false === $value ) {
			return '';
		}
		if ( is_float( $value ) && floor( $value ) === $value && abs( $value ) < 1e15 ) {
			return (string) (int) $value;
		}
		return (string) $value;
	}

	/**
	 * Timeline text for the lead: the form title, then each answer on its own line. Capped at 4000 characters.
	 *
	 * @param array<string,mixed> $form   Stored form.
	 * @param array<string,mixed> $values Normalized values.
	 * @return string
	 */
	public static function lead_text( array $form, array $values ): string {
		$lines = array( 'Form: ' . $form['title'] );
		foreach ( $form['fields'] as $field ) {
			$shown = self::display_value( $field, $values[ $field['id'] ] ?? null );
			if ( '' !== $shown ) {
				$lines[] = $field['label'] . ': ' . $shown;
			}
		}
		return mb_substr( implode( "\n", $lines ), 0, 4000, 'UTF-8' );
	}

	/**
	 * Keeps the source object only when its JSON form fits SOURCE_JSON_MAX bytes.
	 *
	 * @param array<string,mixed>|null $source Normalized attribution.
	 * @return array<string,mixed>|null
	 */
	public static function fit_source( ?array $source ): ?array {
		if ( null === $source ) {
			return null;
		}
		$json = json_encode( $source, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
		return false !== $json && strlen( $json ) <= self::SOURCE_JSON_MAX ? $source : null;
	}

	/**
	 * Whole number from an int, a float with no fraction, or numeric text (as Number() then Number.isInteger).
	 *
	 * @param mixed $value Input.
	 * @return int|null
	 */
	public static function whole_number( $value ): ?int {
		if ( is_int( $value ) ) {
			return $value;
		}
		if ( is_float( $value ) && floor( $value ) === $value && abs( $value ) < PHP_INT_MAX ) {
			return (int) $value;
		}
		if ( is_string( $value ) && 1 === preg_match( '/^\s*[+-]?\d+(\.0*)?\s*$/', $value ) ) {
			return (int) trim( $value );
		}
		return null;
	}

	/**
	 * True for an associative array or an empty array (a JSON object). Non-empty lists are arrays, not objects.
	 *
	 * @param mixed $value Input.
	 * @return bool
	 */
	public static function is_object( $value ): bool {
		return is_array( $value ) && ( array() === $value || ! array_is_list( $value ) );
	}

	/**
	 * @param string $message Visitor-safe message.
	 * @return TTLB_Api_Error
	 */
	private static function invalid( string $message ): TTLB_Api_Error {
		return new TTLB_Api_Error( 400, 'invalid_input', $message );
	}
}
