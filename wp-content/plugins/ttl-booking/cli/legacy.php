<?php
/**
 * WP-CLI: `wp ttlb import-legacy <name> <dir> [--dry-run]`, the dispatcher for the legacy Node-file importers.
 * Each module adds its importer with the filter ttlb_legacy_importers, keyed by name (booking: bookings, crm: leads).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	return;
}

/**
 * `wp ttlb import-legacy <name> <dir> [--dry-run]`
 */
final class TTLB_Import_Legacy_CLI {

	/**
	 * Imports legacy data written by the Node service.
	 *
	 * ## OPTIONS
	 *
	 * <name>
	 * : Importer name (see the usage line for the available ones).
	 *
	 * <dir>
	 * : Directory that holds the legacy file. Never commit real data.
	 *
	 * [--dry-run]
	 * : Validate and count only. Writes nothing.
	 *
	 * @param array<int,string>   $args  Name and directory.
	 * @param array<string,mixed> $assoc Options.
	 * @return void
	 */
	public function __invoke( $args, $assoc ): void {
		$name      = isset( $args[0] ) ? (string) $args[0] : '';
		$dir       = isset( $args[1] ) ? (string) $args[1] : '';
		$importers = apply_filters( 'ttlb_legacy_importers', array() );
		if ( '' === $name || '' === $dir || ! isset( $importers[ $name ] ) ) {
			WP_CLI::error( 'Usage: wp ttlb import-legacy <' . implode( '|', array_keys( (array) $importers ) ) . '> <dir> [--dry-run]' );
		}
		$dry = isset( $assoc['dry-run'] );
		try {
			$report = call_user_func( $importers[ $name ], $dir, $dry );
		} catch ( Exception $e ) {
			// Messages are fixed texts from the importers and never contain a value from the file.
			WP_CLI::error( $e->getMessage() );
		}
		WP_CLI::log( wp_json_encode( $report, JSON_PRETTY_PRINT ) );
		if ( $dry ) {
			WP_CLI::success( 'Dry run: nothing written.' );
		} else {
			WP_CLI::success( 'Import finished. Running it again changes nothing (idempotent).' );
		}
	}
}

WP_CLI::add_command(
	'ttlb import-legacy',
	static function ( $args, $assoc ) {
		( new TTLB_Import_Legacy_CLI() )->__invoke( $args, $assoc );
	}
);
