<?php
/**
 * Legacy importer for the website chat. Reads <dir>/chat.json written by the Node service, validates the whole file, and
 * only then inserts the conversations whose ids are not on this site yet and saves the bot settings when the site has
 * none. ai-settings.json is reported but never opened.
 *
 * Refusal: any hard violation stops the import before the first write. Violations name the type of problem and the
 * conversation or message index (0-based), never the value. Counts and fixed phrases are the only output.
 *
 * Run through `wp ttlb import-legacy chat <dir> [--dry-run]` (see cli/chat.php).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Refusal or failure of the chat import. The message is a fixed text; violations() lists violation types only.
 */
final class TTLB_Chat_Import_Error extends RuntimeException {

	/** @var string[] */
	private $violations;

	/**
	 * @param string   $message    Fixed text.
	 * @param string[] $violations Violation lines (type and index, no values).
	 */
	public function __construct( string $message, array $violations = array() ) {
		parent::__construct( $message );
		$this->violations = $violations;
	}

	/**
	 * Violation lines, each with a conversation or message index.
	 *
	 * @return string[]
	 */
	public function violations(): array {
		return $this->violations;
	}
}

/**
 * Validates and imports chat.json. Plan first (reads only), then apply (one transaction).
 */
final class TTLB_Chat_Import {

	const FILE          = 'chat.json';
	const AI_FILE       = 'ai-settings.json';
	const MAX_BYTES     = 67108864; // 64 MB.
	const ID_MAX        = 36;       // Storage columns are char(36).
	const MESSAGE_MAX   = 200;      // Same as TTLB_Chat_Model::LIMITS['messages'].
	const SETTINGS_KEPT = 'settings already saved on this site, not overwritten';
	const AI_NOTE       = 'Gemini key: not imported (the legacy encryption key is different). Open TTL Booking > Chat > AI settings and enter the Gemini key again.';

	/**
	 * Entry point for `wp ttlb import-legacy chat`. Prints counts and fixed phrases. Stops with WP_CLI::error on refusal.
	 *
	 * @param string $dir Directory that holds chat.json.
	 * @param bool   $dry Validate and count only.
	 * @return array<string,int|bool> Counts (returned to the dispatcher, which prints them as JSON).
	 */
	public static function run( string $dir, bool $dry ): array {
		TTLB_Db::maybe_upgrade();
		try {
			$plan = self::plan( $dir );
		} catch ( TTLB_Chat_Import_Error $e ) {
			foreach ( $e->violations() as $line ) {
				WP_CLI::warning( $line );
			}
			WP_CLI::error( $e->getMessage() );
		}

		$t = self::totals( $plan );
		if ( $dry ) {
			WP_CLI::log(
				'Dry run, nothing written. Conversations in file: ' . $plan['in_file'] . '. To insert: ' . $t['insert'] .
				'. Skipped existing: ' . $t['skipped'] . '. Messages to insert: ' . $t['messages'] .
				'. Messages dropped (over ' . self::MESSAGE_MAX . ' per conversation): ' . $t['dropped'] .
				'. Email cleared: ' . $t['cleared'] . '. Settings would import: ' . ( $plan['settings_present'] ? 'no' : 'yes' ) . '.'
			);
			$report = array( 'to_insert' => $t['insert'], 'skipped_existing' => $t['skipped'], 'messages' => $t['messages'], 'email_cleared' => $t['cleared'] );
		} else {
			try {
				$done = self::apply( $plan );
			} catch ( TTLB_Chat_Import_Error $e ) {
				WP_CLI::error( $e->getMessage() );
			}
			WP_CLI::log(
				'Conversations created: ' . $done['created'] . '. Skipped existing: ' . $done['skipped'] .
				'. Messages created: ' . $done['messages'] . '. Email cleared: ' . $done['cleared'] .
				'. Settings imported: ' . ( $done['settings'] ? 'yes' : 'no' ) . '.'
			);
			$report = array( 'created' => $done['created'], 'skipped_existing' => $done['skipped'], 'messages' => $done['messages'], 'email_cleared' => $done['cleared'] );
		}

		if ( $plan['settings_present'] ) {
			WP_CLI::log( self::SETTINGS_KEPT );
		}
		if ( $plan['ai_settings_present'] ) {
			WP_CLI::log( self::AI_NOTE );
		}
		WP_CLI::success( $dry ? 'Dry run finished. Nothing was written.' : 'Import finished. Running it again changes nothing (idempotent).' );

		return $report;
	}

	/**
	 * Reads and validates the directory. Database reads only. Throws TTLB_Chat_Import_Error on any hard violation.
	 *
	 * @param string $dir Directory that holds chat.json.
	 * @return array<string,mixed> Plan: in_file, items (exists, conv, cleared, dropped), settings, settings_present, ai_settings_present.
	 * @throws TTLB_Chat_Import_Error When the file cannot be used.
	 */
	public static function plan( string $dir ): array {
		$real = realpath( $dir );
		if ( false === $real || ! is_dir( $real ) ) {
			throw new TTLB_Chat_Import_Error( 'The directory does not exist or cannot be read.' );
		}
		$file = $real . DIRECTORY_SEPARATOR . self::FILE;
		if ( ! is_file( $file ) || ! is_readable( $file ) ) {
			throw new TTLB_Chat_Import_Error( 'chat.json not found in the directory' );
		}
		if ( filesize( $file ) > self::MAX_BYTES ) {
			throw new TTLB_Chat_Import_Error( 'chat.json is larger than the importer accepts.' );
		}
		$raw  = (string) file_get_contents( $file ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local file.
		$data = json_decode( $raw, true, 512 );
		unset( $raw );
		if ( ! is_array( $data ) || self::is_list_nonempty( $data ) ) {
			throw new TTLB_Chat_Import_Error( 'chat.json is not a JSON object. Nothing was imported.' );
		}

		$violations = array();
		if ( ! array_key_exists( 'version', $data ) || 1 !== $data['version'] ) {
			$violations[] = 'top level: version is not 1';
		}
		$settings = $data['settings'] ?? null;
		if ( ! self::is_json_object( $settings ) ) {
			$violations[] = 'top level: settings is not an object';
		}
		$convs = $data['conversations'] ?? null;
		if ( ! is_array( $convs ) || ( array() !== $convs && ! array_is_list( $convs ) ) ) {
			$violations[] = 'top level: conversations is not a list';
		}
		if ( array() !== $violations ) {
			throw self::refusal( $violations );
		}

		$normalized = null;
		try {
			$normalized = TTLB_Chat_Model::normalize_settings( $settings );
		} catch ( TTLB_Api_Error $e ) {
			$violations[] = 'settings: ' . $e->getMessage();
		}

		$items    = array();
		$ids      = array();
		$msg_ids  = array();
		foreach ( $convs as $index => $raw_conv ) {
			$checked = self::check_conversation( (int) $index, $raw_conv, $violations, $msg_ids );
			if ( null === $checked ) {
				continue;
			}
			$conv = $checked['conv'];
			if ( isset( $ids[ $conv['id'] ] ) ) {
				$violations[] = 'conversation ' . $index . ': id is already used by an earlier conversation in this file';
				continue;
			}
			$ids[ $conv['id'] ] = true;

			if ( null !== TTLB_Chat_Store::find( $conv['id'] ) ) {
				$items[] = array( 'exists' => true, 'conv' => null, 'cleared' => 0, 'dropped' => 0 );
				continue;
			}
			foreach ( $conv['messages'] as $m_index => $message ) {
				if ( self::message_id_taken( $message['id'] ) ) {
					$violations[] = 'conversation ' . $index . ': message ' . $m_index . ' id is already used on this site';
					break;
				}
			}
			$dropped = max( 0, count( $conv['messages'] ) - self::MESSAGE_MAX );
			if ( $dropped > 0 ) {
				$conv['messages'] = array_slice( $conv['messages'], $dropped );
			}
			$items[] = array( 'exists' => false, 'conv' => $conv, 'cleared' => $checked['cleared'], 'dropped' => $dropped );
		}

		if ( array() !== $violations ) {
			throw self::refusal( $violations );
		}

		$real_dir = (string) $real;
		return array(
			'in_file'             => count( $convs ),
			'items'               => $items,
			'settings'            => $normalized,
			'settings_present'    => false !== get_option( TTLB_Chat_Store::settings_option(), false ),
			'ai_settings_present' => file_exists( $real_dir . DIRECTORY_SEPARATOR . self::AI_FILE ),
		);
	}

	/**
	 * Writes the plan in one transaction: inserts new conversations (checked after each insert), then saves the settings
	 * when the site has none. Rolls back on any failure.
	 *
	 * @param array<string,mixed> $plan Plan from plan().
	 * @return array<string,int|bool> Counts.
	 * @throws TTLB_Chat_Import_Error When a write fails (nothing is kept).
	 */
	public static function apply( array $plan ): array {
		$done = array( 'created' => 0, 'skipped' => 0, 'messages' => 0, 'cleared' => 0, 'settings' => false );
		TTLB_Chat_Store::begin();
		try {
			foreach ( $plan['items'] as $item ) {
				if ( $item['exists'] ) {
					++$done['skipped'];
					continue;
				}
				$conv     = $item['conv'];
				$expected = count( $conv['messages'] );
				TTLB_Chat_Store::insert( $conv );
				$back = TTLB_Chat_Store::find( (string) $item['conv']['id'] );
				if ( null === $back || count( $back['messages'] ) !== $expected ) {
					throw new TTLB_Chat_Import_Error( 'A row did not save. The import was rolled back and nothing was kept.' );
				}
				++$done['created'];
				$done['messages'] += $expected;
				$done['cleared']  += (int) $item['cleared'];
			}
			if ( ! $plan['settings_present'] ) {
				TTLB_Chat_Store::save_settings( $plan['settings'] );
				$done['settings'] = true;
			}
			TTLB_Chat_Store::commit();
		} catch ( Throwable $e ) {
			TTLB_Chat_Store::rollback();
			if ( $e instanceof TTLB_Chat_Import_Error ) {
				throw $e;
			}
			throw new TTLB_Chat_Import_Error( 'A database write failed. The import was rolled back and nothing was kept.' );
		}
		return $done;
	}

	/**
	 * Checks one conversation record. Appends violation lines (type and index, no values) and returns the normalized
	 * record, or null when it has a violation.
	 *
	 * @param int                 $i        Conversation index.
	 * @param mixed               $c        Record.
	 * @param string[]            $v        Violation lines (by reference).
	 * @param array<string,bool>  $msg_ids  Message ids seen so far in the file (by reference).
	 * @return array{conv: array<string,mixed>, cleared: int}|null
	 */
	private static function check_conversation( int $i, $c, array &$v, array &$msg_ids ): ?array {
		$at = 'conversation ' . $i . ': ';
		if ( ! self::is_json_object( $c ) ) {
			$v[] = $at . 'not an object';
			return null;
		}
		$ok   = true;
		$fail = static function ( string $what ) use ( &$v, &$ok, $at ): void {
			$v[] = $at . $what;
			$ok  = false;
		};

		$id = $c['id'] ?? null;
		if ( ! is_string( $id ) || 1 !== preg_match( '/^[A-Za-z0-9-]{1,' . self::ID_MAX . '}$/D', $id ) ) {
			$fail( 'id must be 1 to 36 characters of A-Z, a-z, 0-9 or -' );
		}
		$hash = $c['visitorTokenHash'] ?? null;
		if ( ! is_string( $hash ) || 1 !== preg_match( '/^[0-9a-f]{64}$/D', $hash ) ) {
			$fail( 'visitorTokenHash must be 64 lower case hex characters' );
		}
		$status = $c['status'] ?? null;
		if ( ! in_array( $status, array( 'open', 'closed' ), true ) ) {
			$fail( 'status must be open or closed' );
		}
		$name = self::text_or_null( $c['name'] ?? null, TTLB_Chat_Model::LIMITS['name'] );
		if ( null === $name ) {
			$fail( 'name must be text of 100 characters or fewer' );
		}

		$cleared = 0;
		$email   = '';
		$raw_mail = $c['email'] ?? null;
		if ( ! is_string( $raw_mail ) ) {
			$fail( 'email must be text' );
		} elseif ( TTLB_Chat_Model::js_len( $raw_mail ) > TTLB_Chat_Model::LIMITS['email'] ) {
			$fail( 'email must be 254 characters or fewer' );
		} else {
			$email = TTLB_Chat_Model::safe_email( $raw_mail );
			if ( '' !== $raw_mail && '' === $email ) {
				++$cleared;
			}
		}

		$messages    = array();
		$raw_messages = $c['messages'] ?? null;
		if ( ! is_array( $raw_messages ) || ( array() !== $raw_messages && ! array_is_list( $raw_messages ) ) ) {
			$fail( 'messages must be a list' );
		} else {
			foreach ( $raw_messages as $j => $m ) {
				$mp = 'message ' . $j . ' ';
				if ( ! self::is_json_object( $m ) ) {
					$fail( $mp . 'is not an object' );
					continue;
				}
				$mid = $m['id'] ?? null;
				if ( ! is_string( $mid ) || '' === $mid || strlen( $mid ) > self::ID_MAX ) {
					$fail( $mp . 'id must be 1 to 36 characters' );
				} elseif ( isset( $msg_ids[ $mid ] ) ) {
					$fail( $mp . 'id is already used by an earlier message in this file' );
				} else {
					$msg_ids[ $mid ] = true;
				}
				$from = $m['from'] ?? null;
				if ( ! in_array( $from, array( 'visitor', 'bot', 'owner' ), true ) ) {
					$fail( $mp . 'from is not visitor|bot|owner' );
				}
				$text = $m['text'] ?? null;
				if ( ! is_string( $text ) || TTLB_Chat_Model::js_len( $text ) > TTLB_Chat_Model::LIMITS['message'] ) {
					$fail( $mp . 'text must be text of 2000 characters or fewer' );
				}
				$ms = self::parse_iso( $m['at'] ?? null );
				if ( null === $ms ) {
					$fail( $mp . 'at is not an ISO-8601 time' );
				}
				$messages[] = array(
					'id'   => $mid,
					'at'   => null === $ms ? '' : TTLB_Chat_Model::iso( $ms ),
					'from' => $from,
					'text' => $text,
				);
			}
		}

		$times = array();
		foreach ( array( 'createdAt', 'lastActivityAt' ) as $key ) {
			$ms = self::parse_iso( $c[ $key ] ?? null );
			if ( null === $ms ) {
				$fail( $key . ' is not an ISO-8601 time' );
			} else {
				$times[ $key ] = TTLB_Chat_Model::iso( $ms );
			}
		}
		$optional = array( 'lastVisitorAt', 'lastOwnerReadAt', 'lastOwnerReplyAt', 'lastNotifiedAt', 'offlineSentAt', 'emailAskedAt', 'closedAt' );
		foreach ( $optional as $key ) {
			$raw_time = $c[ $key ] ?? null;
			if ( null === $raw_time ) {
				$times[ $key ] = null;
				continue;
			}
			$ms = self::parse_iso( $raw_time );
			if ( null === $ms ) {
				$fail( $key . ' is not an ISO-8601 time or null' );
			} else {
				$times[ $key ] = TTLB_Chat_Model::iso( $ms );
			}
		}

		$lead = $c['leadId'] ?? null;
		if ( null !== $lead && ( ! is_string( $lead ) || '' === $lead || strlen( $lead ) > self::ID_MAX ) ) {
			$fail( 'leadId must be text of 36 characters or fewer, or null' );
		}

		$source = null;
		$raw_source = $c['source'] ?? null;
		if ( null !== $raw_source ) {
			if ( ! self::is_json_object( $raw_source ) ) {
				$fail( 'source must be an object or null' );
			} else {
				$json = wp_json_encode( $raw_source );
				if ( false !== $json && strlen( $json ) <= TTLB_Chat_Model::LIMITS['source'] ) {
					$source = $raw_source;
				}
			}
		}

		$ai = $c['ai'] ?? null;
		if ( null !== $ai && ! self::is_json_object( $ai ) ) {
			$fail( 'ai must be an object or null' );
		}

		if ( ! $ok ) {
			return null;
		}
		return array(
			'conv'    => array(
				'id'               => $id,
				'visitorTokenHash' => $hash,
				'name'             => $name,
				'email'            => $email,
				'status'           => $status,
				'messages'         => $messages,
				'leadId'           => $lead,
				'source'           => $source,
				'lastVisitorAt'    => $times['lastVisitorAt'],
				'lastOwnerReadAt'  => $times['lastOwnerReadAt'],
				'lastOwnerReplyAt' => $times['lastOwnerReplyAt'],
				'lastActivityAt'   => $times['lastActivityAt'],
				'lastNotifiedAt'   => $times['lastNotifiedAt'],
				'offlineSentAt'    => $times['offlineSentAt'],
				'emailAskedAt'     => $times['emailAskedAt'],
				'createdAt'        => $times['createdAt'],
				'closedAt'         => $times['closedAt'],
				'ai'               => $ai,
			),
			'cleared' => $cleared,
		);
	}

	/**
	 * Count and sums of a plan, for the summary.
	 *
	 * @param array<string,mixed> $plan Plan.
	 * @return array<string,int>
	 */
	private static function totals( array $plan ): array {
		$t = array( 'insert' => 0, 'skipped' => 0, 'messages' => 0, 'cleared' => 0, 'dropped' => 0 );
		foreach ( $plan['items'] as $item ) {
			if ( $item['exists'] ) {
				++$t['skipped'];
				continue;
			}
			++$t['insert'];
			$t['messages'] += count( $item['conv']['messages'] );
			$t['cleared']  += (int) $item['cleared'];
			$t['dropped']  += (int) $item['dropped'];
		}
		return $t;
	}

	/**
	 * Refusal error that carries the violation lines.
	 *
	 * @param string[] $violations Violation lines.
	 * @return TTLB_Chat_Import_Error
	 */
	private static function refusal( array $violations ): TTLB_Chat_Import_Error {
		return new TTLB_Chat_Import_Error(
			'chat.json failed validation: ' . count( $violations ) . ' violation(s). Nothing was imported.',
			$violations
		);
	}

	/**
	 * Text that is a string and passes the model's cleaning and length rule, or null.
	 *
	 * @param mixed $value Input.
	 * @param int   $max   Maximum length.
	 * @return string|null
	 */
	private static function text_or_null( $value, int $max ): ?string {
		if ( ! is_string( $value ) ) {
			return null;
		}
		try {
			return TTLB_Chat_Model::clean_text( 'field', $value, $max, false, false );
		} catch ( TTLB_Api_Error $e ) {
			return null;
		}
	}

	/**
	 * Timestamp in ISO-8601 with a zone (Z or an offset), as milliseconds since the epoch. Null when it does not parse.
	 *
	 * @param mixed $value Input.
	 * @return int|null
	 */
	public static function parse_iso( $value ): ?int {
		if ( ! is_string( $value ) || 1 !== preg_match( '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/D', $value ) ) {
			return null;
		}
		try {
			$date = new DateTimeImmutable( $value );
		} catch ( Exception $e ) {
			return null;
		}
		return (int) $date->format( 'U' ) * 1000 + (int) $date->format( 'v' );
	}

	/**
	 * Whether a decoded value is a JSON object (an associative array, or an empty one).
	 *
	 * @param mixed $value Decoded value.
	 * @return bool
	 */
	private static function is_json_object( $value ): bool {
		return is_array( $value ) && ( array() === $value || ! array_is_list( $value ) );
	}

	/**
	 * Whether a decoded value is a non-empty JSON list.
	 *
	 * @param array<mixed> $value Decoded value.
	 * @return bool
	 */
	private static function is_list_nonempty( array $value ): bool {
		return array() !== $value && array_is_list( $value );
	}

	/**
	 * Whether the message id is already stored (the table has a unique key on it).
	 *
	 * @param string $id Message id.
	 * @return bool
	 */
	private static function message_id_taken( string $id ): bool {
		global $wpdb;
		$table = TTLB_Db::table( 'chat_messages' );
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE id = %s", $id ) ) > 0; // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
	}
}
