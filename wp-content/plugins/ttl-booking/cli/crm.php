<?php
/**
 * WP-CLI: importers for the legacy Node files (leads.json).
 *
 *   wp ttlb import-legacy leads <dir> [--dry-run]
 *
 * Idempotent: a record whose id already exists is skipped. Every record is validated with the same rules as the
 * live code; an invalid record is skipped and reported by index and reason code. Values (names, emails, answers,
 * notes) are never printed. Run with --dry-run first.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

if ( ! class_exists( 'WP_CLI' ) ) {
	return;
}

/**
 * Shared file handling for the importers.
 */
final class TTLB_Cli_Legacy {

	/** Largest legacy file accepted, in bytes. */
	const MAX_BYTES = 67108864;

	/** Id rule for records (uuid-like). */
	const ID_RE = '/^[A-Za-z0-9-]{1,64}$/D';

	/**
	 * Reads and decodes <dir>/<name>. Stops the command with an error when the file cannot be used.
	 *
	 * @param string $dir  Directory from the command line.
	 * @param string $name File name.
	 * @return array<mixed>
	 */
	public static function read( string $dir, string $name ): array {
		$real = realpath( $dir );
		if ( false === $real || ! is_dir( $real ) ) {
			WP_CLI::error( 'The directory does not exist or cannot be read.' );
		}
		$file = $real . DIRECTORY_SEPARATOR . $name;
		if ( ! is_file( $file ) || ! is_readable( $file ) ) {
			WP_CLI::error( $name . ' was not found in the directory.' );
		}
		if ( filesize( $file ) > self::MAX_BYTES ) {
			WP_CLI::error( $name . ' is larger than the importer accepts.' );
		}
		$raw  = (string) file_get_contents( $file ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local file.
		$data = json_decode( $raw, true, 512, JSON_BIGINT_AS_STRING );
		unset( $raw );
		if ( ! is_array( $data ) || ! TTLB_Cli_Legacy::is_object( $data ) ) {
			WP_CLI::error( $name . ' is not a JSON object. Nothing was imported.' );
		}
		return $data;
	}

	/**
	 * A decoded JSON object: an array that is empty or has string keys (a non-empty JSON list is refused).
	 *
	 * @param mixed $value Decoded value.
	 * @return bool
	 */
	public static function is_object( $value ): bool {
		return is_array( $value ) && ( array() === $value || ! array_is_list( $value ) );
	}

	/**
	 * Record id check.
	 *
	 * @param mixed $id Id.
	 * @return bool
	 */
	public static function valid_id( $id ): bool {
		return is_string( $id ) && 1 === preg_match( self::ID_RE, $id );
	}

	/**
	 * Prints the summary line (counts only).
	 *
	 * @param string              $label  Record type.
	 * @param array<string,int>   $counts Counts.
	 * @param bool                $dry    Dry run.
	 * @return void
	 */
	public static function summary( string $label, array $counts, bool $dry ): void {
		$parts = array();
		foreach ( $counts as $key => $value ) {
			if ( is_array( $value ) ) {
			$inner = array();
			foreach ( $value as $code => $n ) {
				$inner[] = $code . ':' . $n;
			}
			$value = array() === $inner ? 'none' : implode( ',', $inner );
		}
		$parts[] = $key . '=' . $value;
		}
		WP_CLI::log( ( $dry ? 'Dry run, nothing written. ' : '' ) . $label . ': ' . implode( ' ', $parts ) );
	}
}

/**
 * wp ttlb import-legacy leads <dir>
 */
final class TTLB_Cli_Import_Leads {

	/**
	 * Dispatcher entry point (`wp ttlb import-legacy leads <dir> [--dry-run]`): returns the counts.
	 *
	 * @param string $dir Directory with leads.json.
	 * @param bool   $dry Dry run.
	 * @return array<string,mixed>
	 */
	public static function run( string $dir, bool $dry ): array {
		return self::import( $dir, $dry, false );
	}

	/**
	 * @param array<int,string>   $args  Directory.
	 * @param array<string,mixed> $assoc Flags.
	 * @return void
	 */
	public function __invoke( array $args, array $assoc ): void {
		$dir = (string) ( $args[0] ?? '' );
		if ( '' === $dir ) {
			WP_CLI::error( 'Usage: wp ttlb import-legacy leads <dir> [--dry-run]' );
		}
		$dry = isset( $assoc['dry-run'] );
		TTLB_Cli_Legacy::summary( 'leads', self::import( $dir, $dry, true ), $dry );
	}

	/**
	 * Imports leads.json. A record that fails to write is counted as failed; the rest carry on. Counts only, never values.
	 *
	 * @param string $dir  Directory.
	 * @param bool   $dry  Dry run: the same checks, nothing written.
	 * @param bool   $warn Print one warning line per skipped record (index and reason only).
	 * @return array<string,mixed>
	 */
	private static function import( string $dir, bool $dry, bool $warn ): array {
		$data = TTLB_Cli_Legacy::read( $dir, 'leads.json' );
		if ( ! isset( $data['leads'] ) || ! is_array( $data['leads'] ) || ! array_is_list( $data['leads'] ) ) {
			WP_CLI::error( 'leads.json has no leads list. Nothing was imported.' );
		}
		TTLB_Db::maybe_upgrade();
		global $wpdb;
		$counts = array(
			'in_file'     => count( $data['leads'] ),
			'imported'    => 0,
			'existing'    => 0,
			'email_taken' => 0,
			'invalid'     => 0,
			'failed'      => 0,
			'events'      => 0,
			'reasons'     => array(),
		);

		$seen_emails = array(); // Emails accepted earlier in this file: a dry run must report the same duplicates as a real run.
		foreach ( $data['leads'] as $index => $lead ) {
			$check = self::check_lead( $lead );
			if ( null !== $check ) {
				++$counts['invalid'];
				$counts['reasons'][ $check ] = ( $counts['reasons'][ $check ] ?? 0 ) + 1;
				if ( $warn ) {
					WP_CLI::warning( 'Lead record ' . $index . ' skipped: ' . $check . '.' );
				}
				continue;
			}
			$exists = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE id = %s', $lead['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
			if ( $exists > 0 ) {
				++$counts['existing'];
				continue;
			}
			$email_lower = mb_strtolower( $lead['email'], 'UTF-8' );
			$taken       = in_array( $email_lower, $seen_emails, true ) ? 1 : (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'leads' ) . ' WHERE email_lower = %s', $email_lower ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
			if ( 0 === $taken ) {
				$seen_emails[] = $email_lower;
			}
			if ( $taken > 0 ) {
				++$counts['email_taken'];
				continue;
			}
			if ( $dry ) {
				++$counts['imported'];
				$counts['events'] += self::count_events( $lead );
				continue;
			}
			$events_written = self::write_lead( $lead );
			if ( null === $events_written ) {
				++$counts['failed'];
				if ( $warn ) {
					WP_CLI::warning( 'Lead record ' . $index . ' not written (database error). Nothing for it was kept.' );
				}
				continue;
			}
			++$counts['imported'];
			$counts['events'] += $events_written;
		}
		return $counts;
	}

	/**
	 * Timeline entries a real run would write for this lead (valid and not already stored). The dry run uses it so its counts match.
	 *
	 * @param array<string,mixed> $lead Checked record.
	 * @return int
	 */
	private static function count_events( array $lead ): int {
		global $wpdb;
		$events_t = TTLB_Db::table( 'lead_events' );
		$written  = 0;
		foreach ( array_slice( $lead['timeline'], -TTLB_Leads::TIMELINE_MAX ) as $event ) {
			if ( ! self::valid_event( $event ) ) {
				continue;
			}
			$already = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$events_t} WHERE id = %s", $event['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
			if ( 0 === $already ) {
				++$written;
			}
		}
		return $written;
	}

	/**
	 * Writes one lead and its timeline in one transaction. Any failed insert rolls the whole record back.
	 *
	 * @param array<string,mixed> $lead Checked record.
	 * @return int|null Timeline entries written, or null when the record was rolled back.
	 */
	private static function write_lead( array $lead ): ?int {
		global $wpdb;
		$events_t = TTLB_Db::table( 'lead_events' );
		$wpdb->query( 'START TRANSACTION' );
		try {
			if ( false === $wpdb->insert( TTLB_Db::table( 'leads' ), self::lead_row( $lead ) ) ) {
				throw new RuntimeException( 'lead insert failed' );
			}
			$written = 0;
			foreach ( array_slice( $lead['timeline'], -TTLB_Leads::TIMELINE_MAX ) as $event ) {
				if ( ! self::valid_event( $event ) ) {
					continue;
				}
				$already = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$events_t} WHERE id = %s", $event['id'] ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
				if ( $already > 0 ) {
					continue;
				}
				$at = TTLB_Leads::parse_ms( $event['at'] );
				if ( false === $wpdb->insert(
					$events_t,
					array(
						'id'      => $event['id'],
						'lead_id' => $lead['id'],
						'at'      => TTLB_Leads::db_time( $at ?? 0 ),
						'type'    => $event['type'],
						'text'    => $event['text'],
						'data'    => isset( $event['data'] ) && is_array( $event['data'] ) ? (string) json_encode( $event['data'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) : null,
					)
				) ) {
					throw new RuntimeException( 'timeline insert failed' );
				}
				++$written;
			}
			if ( false === $wpdb->query( 'COMMIT' ) ) {
				throw new RuntimeException( 'commit failed' );
			}
			return $written;
		} catch ( Throwable $e ) {
			$wpdb->query( 'ROLLBACK' );
			return null;
		}
	}

	/**
	 * Checks one lead record. Returns a reason code, or null when it is valid.
	 *
	 * The record is normalized in place (by reference), so the row written is the checked one.
	 *
	 * @param mixed $lead Record (by reference).
	 * @return string|null
	 */
	private static function check_lead( &$lead ): ?string {
		if ( ! is_array( $lead ) || ! TTLB_Cli_Legacy::is_object( $lead ) ) {
			return 'not_an_object';
		}
		if ( ! TTLB_Cli_Legacy::valid_id( $lead['id'] ?? null ) ) {
			return 'bad_id';
		}
		try {
			$lead['name']  = TTLB_Leads::text( 'name', $lead['name'] ?? null, TTLB_Leads::LIMITS['name'] );
			$lead['email'] = TTLB_Leads::normalize_email( $lead['email'] ?? null );
			if ( '' === $lead['name'] ) {
				return 'bad_name';
			}
			$lead['status'] = TTLB_Leads::normalize_status( $lead['status'] ?? null );
			$tags           = $lead['tags'] ?? array();
			if ( ! is_array( $tags ) ) {
				return 'bad_tags';
			}
			TTLB_Leads::normalize_tags( array_values( $tags ) );
			$lead['value']        = TTLB_Leads::normalize_value( $lead['value'] ?? null );
			$lead['nextFollowUp'] = null === ( $lead['nextFollowUp'] ?? null ) ? null : TTLB_Leads::normalize_follow_up( $lead['nextFollowUp'] );
		} catch ( TTLB_Api_Error $e ) {
			return 'field_rule';
		}
		if ( ! isset( $lead['createdAt'], $lead['updatedAt'] ) || null === TTLB_Leads::parse_ms( $lead['createdAt'] ) || null === TTLB_Leads::parse_ms( $lead['updatedAt'] ) ) {
			return 'bad_dates';
		}
		if ( ! isset( $lead['timeline'] ) || ! is_array( $lead['timeline'] ) || ! array_is_list( $lead['timeline'] ) ) {
			return 'bad_timeline';
		}
		return null;
	}

	/**
	 * One timeline entry: id, type and text present, type known, time readable.
	 *
	 * @param mixed $event Entry.
	 * @return bool
	 */
	private static function valid_event( $event ): bool {
		return is_array( $event )
			&& TTLB_Cli_Legacy::valid_id( $event['id'] ?? null )
			&& is_string( $event['type'] ?? null )
			&& in_array( $event['type'], TTLB_Leads::TIMELINE_TYPES, true )
			&& is_string( $event['text'] ?? null )
			&& null !== TTLB_Leads::parse_ms( $event['at'] ?? null );
	}

	/**
	 * Source column: SQL NULL when there is no source or it is over the size cap (never the string null).
	 *
	 * @param mixed $source Source value.
	 * @return string|null
	 */
	private static function source_column( $source ): ?string {
		$capped = is_array( $source ) ? TTLB_Leads::cap_json( $source ) : null;
		return null === $capped ? null : (string) json_encode( $capped, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	}

	/**
	 * Row for a lead record (fields already checked).
	 *
	 * @param array<string,mixed> $lead Record.
	 * @return array<string,mixed>
	 */
	private static function lead_row( array $lead ): array {
		$json = static fn( $v ) => (string) json_encode( $v, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
		$tags = TTLB_Leads::normalize_tags( array_values( (array) $lead['tags'] ) );
		return array(
			'id'             => $lead['id'],
			'name'           => $lead['name'],
			'email'          => $lead['email'],
			'email_lower'    => mb_strtolower( $lead['email'], 'UTF-8' ),
			'phone'          => TTLB_Leads::text( 'phone', $lead['phone'] ?? null, TTLB_Leads::LIMITS['phone'] ),
			'company'        => TTLB_Leads::text( 'company', $lead['company'] ?? null, TTLB_Leads::LIMITS['company'] ),
			'website'        => TTLB_Leads::text( 'website', $lead['website'] ?? null, TTLB_Leads::LIMITS['website'] ),
			'status'         => $lead['status'],
			'tags'           => $json( $tags ),
			'value'          => $lead['value'],
			'next_follow_up' => $lead['nextFollowUp'],
			'first_source'   => self::source_column( $lead['firstSource'] ?? null ),
			'last_source'    => self::source_column( $lead['lastSource'] ?? null ),
			'created_at'     => TTLB_Leads::db_time( (int) TTLB_Leads::parse_ms( $lead['createdAt'] ) ),
			'updated_at'     => TTLB_Leads::db_time( (int) TTLB_Leads::parse_ms( $lead['updatedAt'] ) ),
		);
	}
}
/*
 * The dispatcher in cli/legacy.php (`wp ttlb import-legacy <name> <dir>`) calls each importer as ($dir, $dry).
 * Register through its filter so this file does not add a second `ttlb import-legacy` command.
 */
add_filter(
	'ttlb_legacy_importers',
	static function ( $importers ) {
		$importers = is_array( $importers ) ? $importers : array();
		$importers['leads'] = array( 'TTLB_Cli_Import_Leads', 'run' );
		return $importers;
	}
);
