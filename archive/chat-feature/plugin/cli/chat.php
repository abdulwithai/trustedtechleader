<?php
/**
 * WP-CLI: the chat importer for `wp ttlb import-legacy chat <dir> [--dry-run]`.
 *
 * `import-legacy` is a dispatcher (cli/campaigns.php). It runs the importer that a module adds with the filter
 * ttlb_legacy_importers, keyed by name. This file adds 'chat' and nothing else, so the dispatcher keeps the first
 * argument check (an unknown name gets the usage line that lists the known names).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	return;
}

add_filter(
	'ttlb_legacy_importers',
	static function ( $importers ) {
		$importers = is_array( $importers ) ? $importers : array();
		$importers['chat'] = array( 'TTLB_Chat_Import', 'run' );
		return $importers;
	}
);
