<?php
/**
 * wp ttlb leads import <file.csv> [--dry-run] [--duplicates=skip|fill] [--status=new] [--tag=<tag>] [--map=email:Email,name:Full Name]
 *
 * Same engine as the Leads admin screen (TTLB_Lead_Import). Output is the column names used, counts, reason codes and
 * warning codes. It never prints cell values. Sends no email. Uses the CLI lock (user 0), so two CLI imports cannot overlap.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * WP-CLI: lead import.
 */
final class TTLB_Leads_CLI {

	/**
	 * Imports a CSV of leads.
	 *
	 * ## OPTIONS
	 *
	 * <file>
	 * : Path to a CSV file (UTF-8, UTF-16 with BOM, or Windows-1252 with --encoding=cp1252). At most 5 MB and 5000 data rows.
	 *
	 * [--dry-run]
	 * : Check everything and write nothing. The counts equal a real run on the same data.
	 *
	 * [--duplicates=<mode>]
	 * : skip (default) leaves existing leads alone. fill adds values only to empty fields of existing leads.
	 * ---
	 * options:
	 *   - skip
	 *   - fill
	 * ---
	 *
	 * [--status=<status>]
	 * : Status for rows without one. Default new.
	 *
	 * [--tag=<tag>]
	 * : Tag added to every new lead.
	 *
	 * [--map=<mapping>]
	 * : Column choices, field:Header pairs separated by commas, for example email:Email,name:Full Name. Header matching
	 *   is case-insensitive. Unlisted fields use the automatic synonym match.
	 *
	 * [--encoding=<encoding>]
	 * : utf8 (default) or cp1252 (Windows-1252, Excel CSV). A UTF-8 file is read as UTF-8 either way.
	 * ---
	 * options:
	 *   - utf8
	 *   - cp1252
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp ttlb leads import /path/leads.csv --dry-run
	 *     wp ttlb leads import /path/leads.csv --tag=import-2026-12 --map=email:E-mail
	 *
	 * @param array<int,string>   $args  File path.
	 * @param array<string,mixed> $assoc Flags.
	 * @return void
	 */
	public function import( array $args, array $assoc ): void {
		$path = (string) ( $args[0] ?? '' );
		if ( '' === $path ) {
			WP_CLI::error( 'Usage: wp ttlb leads import <file.csv> [--dry-run] [--duplicates=skip|fill] [--status=new] [--tag=<tag>] [--map=email:Email]' );
		}
		try {
			$parsed  = TTLB_Lead_Import::parse( TTLB_Lead_Import::read_file( $path ), ( (string) ( $assoc['encoding'] ?? 'utf8' ) ) === 'cp1252' );
			$choices = self::choices( (string) ( $assoc['map'] ?? '' ), $parsed['header'] );
			$map     = TTLB_Lead_Import::apply_choices( TTLB_Lead_Import::auto_map( $parsed['header'] ), $choices, $parsed['header'] );
			$opt     = TTLB_Lead_Import::options(
				array(
					'duplicates' => (string) ( $assoc['duplicates'] ?? 'skip' ),
					'status'     => (string) ( $assoc['status'] ?? '' ),
					'tag'        => (string) ( $assoc['tag'] ?? '' ),
				)
			);
		} catch ( TTLB_Api_Error $e ) {
			WP_CLI::error( $e->getMessage() );
		}
		$dry   = isset( $assoc['dry-run'] );
		$total = TTLB_Lead_Import::empty_counts();
		try {
			TTLB_Lead_Import::locked(
				0,
				static function () use ( $parsed, $map, $opt, $dry, &$total ): void {
					$seen = array();
					$rows = count( $parsed['rows'] );
					for ( $start = 0; $start < $rows; $start += TTLB_Lead_Import::CHUNK ) {
						$result = TTLB_Lead_Import::run( $parsed, $map, $opt, $seen, $dry, $start, min( TTLB_Lead_Import::CHUNK, $rows - $start ) );
						TTLB_Lead_Import::add_counts( $total, $result['counts'] );
					}
				}
			);
		} catch ( TTLB_Api_Error $e ) {
			WP_CLI::error( $e->getMessage() );
		} catch ( Throwable $e ) {
			WP_CLI::error( 'The import stopped early (' . get_class( $e ) . '). Rows written before the stop are kept; importing again counts them as already imported.' );
		}
		$mapping = array();
		foreach ( TTLB_Lead_Import::FIELDS as $field ) {
			if ( null !== $map[ $field ] ) {
				$mapping[] = $field . '=' . $parsed['header'][ $map[ $field ] ];
			}
		}
		WP_CLI::log( 'Columns: ' . implode( ', ', $mapping ) );
		WP_CLI::log(
			( $dry ? 'Dry run, nothing written. ' : '' ) . 'leads: rows=' . $total['rows'] . ' created=' . $total['created'] . ' updated=' . $total['updated']
			. ' duplicate=' . $total['duplicate'] . ' invalid=' . $total['invalid'] . ' failed=' . $total['failed'] . ' blank=' . $total['blank']
		);
		foreach ( array( 'reasons' => 'reasons', 'warnings' => 'warnings' ) as $key => $label ) {
			if ( array() !== $total[ $key ] ) {
				$parts = array();
				foreach ( $total[ $key ] as $code => $n ) {
					$parts[] = $code . '=' . $n;
				}
				WP_CLI::log( $label . ': ' . implode( ' ', $parts ) );
			}
		}
		WP_CLI::success( $dry ? 'Dry run finished. No email was sent.' : 'Import finished. No email was sent.' );
	}

	/**
	 * Parses --map: field:Header pairs. Header names are matched case-insensitively against the file's columns.
	 *
	 * @param string   $spec   Value of --map.
	 * @param string[] $header Header cells.
	 * @return array<string,int>
	 */
	private static function choices( string $spec, array $header ): array {
		$choices = array();
		if ( '' === trim( $spec ) ) {
			return $choices;
		}
		foreach ( explode( ',', $spec ) as $pair ) {
			$parts = explode( ':', $pair, 2 );
			if ( 2 !== count( $parts ) ) {
				WP_CLI::error( '--map must look like field:Header,field:Header' );
			}
			$field = strtolower( trim( $parts[0] ) );
			$label = strtolower( trim( $parts[1] ) );
			if ( ! in_array( $field, TTLB_Lead_Import::FIELDS, true ) ) {
				WP_CLI::error( '--map: unknown field "' . $field . '". Fields: ' . implode( ', ', TTLB_Lead_Import::FIELDS ) );
			}
			$index = null;
			foreach ( $header as $i => $name ) {
				if ( strtolower( trim( (string) $name ) ) === $label ) {
					$index = $i;
					break;
				}
			}
			if ( null === $index ) {
				WP_CLI::error( '--map: no column named "' . trim( $parts[1] ) . '" in the file.' );
			}
			$choices[ $field ] = $index;
		}
		return $choices;
	}
}

WP_CLI::add_command( 'ttlb leads', 'TTLB_Leads_CLI' );
