<?php
/**
 * WP-CLI commands for campaigns:
 *   wp ttlb campaigns tick [--now=<ISO 8601>]          run one engine tick (optionally at another time, for tests)
 *   wp ttlb import-legacy campaigns <dir> [--dry-run]  import campaigns.json (see TTLB_Camp_Import)
 *
 * `import-legacy` is a dispatcher: each module adds its importer with the filter ttlb_legacy_importers, keyed by name.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	return;
}

/**
 * `wp ttlb campaigns ...`
 */
final class TTLB_Campaigns_CLI {

	/**
	 * Runs one campaign engine tick.
	 *
	 * ## OPTIONS
	 *
	 * [--now=<time>]
	 * : Run as if it were this time (ISO 8601, for example 2026-12-10T09:00:00Z). Time travel for tests only. Refused
	 *   outside a local or development environment unless --force is given.
	 *
	 * [--force]
	 * : Allow --now on a non-local environment.
	 *
	 * ## EXAMPLES
	 *
	 *     wp ttlb campaigns tick
	 *     wp ttlb campaigns tick --now=2026-12-10T09:05:00Z
	 *
	 * @param array<int,string>   $args  Unused.
	 * @param array<string,mixed> $assoc Options.
	 * @return void
	 */
	public function tick( $args, $assoc ): void {
		unset( $args );
		$now = null;
		if ( isset( $assoc['now'] ) && ! TTLB_Util::is_local_env() && ! isset( $assoc['force'] ) ) {
			// Time travel moves sends and pauses, so on a real site it needs an explicit --force.
			WP_CLI::error( '--now is refused outside a local or development environment. Add --force to run it anyway.' );
		}
		if ( isset( $assoc['now'] ) ) {
			try {
				$dt = new DateTimeImmutable( (string) $assoc['now'] );
			} catch ( Exception $e ) {
				WP_CLI::error( 'The --now value is not a valid date-time.' );
			}
			$now = $dt->getTimestamp();
		}
		$result = TTLB_Camp_Engine::tick( $now );
		if ( $result['locked'] ) {
			WP_CLI::log( 'Another tick is running. Nothing done.' );
			return;
		}
		WP_CLI::success( 'Tick done. Sent: ' . (int) $result['sent'] . '. Steps that failed: ' . ( array() === $result['steps_failed'] ? 'none' : implode( ', ', $result['steps_failed'] ) ) . '.' );
	}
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
	 * : Importer name. Available: campaigns.
	 *
	 * <dir>
	 * : Directory that holds the legacy file (campaigns.json). Never commit real data.
	 *
	 * [--dry-run]
	 * : Validate and count only. Writes nothing.
	 *
	 * ## EXAMPLES
	 *
	 *     wp ttlb import-legacy campaigns /path/to/legacy --dry-run
	 *     wp ttlb import-legacy campaigns /path/to/legacy
	 *
	 * @param array<int,string>   $args  Name and directory.
	 * @param array<string,mixed> $assoc Options.
	 * @return void
	 */
	public function __invoke( $args, $assoc ): void {
		$name = isset( $args[0] ) ? (string) $args[0] : '';
		$dir  = isset( $args[1] ) ? (string) $args[1] : '';
		$importers = apply_filters( 'ttlb_legacy_importers', array( 'campaigns' => array( 'TTLB_Camp_Import', 'run' ) ) );
		if ( '' === $name || '' === $dir || ! isset( $importers[ $name ] ) ) {
			WP_CLI::error( 'Usage: wp ttlb import-legacy <' . implode( '|', array_keys( (array) $importers ) ) . '> <dir> [--dry-run]' );
		}
		$dry = isset( $assoc['dry-run'] );
		try {
			$report = call_user_func( $importers[ $name ], $dir, $dry );
		} catch ( TTLB_Camp_Error $e ) {
			// Messages are fixed texts from the importer and never contain a value from the file.
			WP_CLI::error( $e->getMessage() . ' (' . $e->error_code . ')' );
		}
		WP_CLI::log( wp_json_encode( $report, JSON_PRETTY_PRINT ) );
		if ( $dry ) {
			WP_CLI::success( 'Dry run: nothing written.' );
		} else {
			WP_CLI::success( 'Import finished. Running it again changes nothing (idempotent).' );
		}
	}
}

WP_CLI::add_command( 'ttlb campaigns', 'TTLB_Campaigns_CLI' );
// A leaf command (no subcommands): register a callable, not the class. The class holds the logic and its docblock.
WP_CLI::add_command(
	'ttlb import-legacy',
	static function ( $args, $assoc ) {
		( new TTLB_Import_Legacy_CLI() )->__invoke( $args, $assoc );
	}
);
