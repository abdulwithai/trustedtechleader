<?php
/**
 * Idempotent importer for the TrustedTechLeader content model (see wordpress/docs/contract.md).
 *
 * Run inside the wp-cli container (this folder is mounted at /import). Arguments are positional, because wp-cli
 * rejects unknown --flags:
 *   wp eval-file /import/import.php /import/content.json                  default run
 *   wp eval-file /import/import.php /import/content.json dry-run           report only, write nothing
 *   wp eval-file /import/import.php /import/content.json overwrite         also replace pages edited in wp-admin
 *
 * Upsert key: post meta _ttl_source_path (looked up across all statuses, including trash).
 * Parents are created before children (content.json is already sorted that way).
 *
 * Editor policy: after each write the importer stores a fingerprint of what it wrote in post meta
 * _ttl_import_hash. On the next run, an existing post whose current fingerprint differs from that stored value
 * was edited in wp-admin, so it is SKIPPED (reported as "skipped (edited in wp-admin)") unless the run uses
 * "overwrite". A post that differs from the source but has no stored fingerprint (imported before this rule
 * existed) is also skipped, because the importer cannot prove it wrote the current content.
 *
 * Writes: post fields, post_content (raw, no kses, no wpautop), all _ttl_* meta, then the
 * static front page (show_on_front=page, page_on_front=home) and the /blog/%postname%/ permalink.
 * Dates: the source date is the site-local post_date; post_date_gmt is derived with get_gmt_from_date().
 * Revisions are off during the run, so re-running does not add revisions.
 * Every write is read back and compared; any mismatch is reported as an error.
 */

// ---- argument handling (wp eval-file puts trailing args in $args) ----
$ttl_args      = isset( $args ) && is_array( $args ) ? $args : array();
$ttl_dry       = false;
$ttl_overwrite = false;
$ttl_file      = '/import/content.json';
$ttl_bad_args  = array();
foreach ( $ttl_args as $ttl_a ) {
	if ( ! is_string( $ttl_a ) ) {
		continue;
	}
	if ( 'dry-run' === $ttl_a || '--dry-run' === $ttl_a ) {
		$ttl_dry = true;
	} elseif ( 'overwrite' === $ttl_a ) {
		$ttl_overwrite = true;
	} elseif ( substr( $ttl_a, -5 ) === '.json' ) {
		$ttl_file = $ttl_a;
	} else {
		$ttl_bad_args[] = $ttl_a;
	}
}

function ttl_say( $msg ) {
	if ( class_exists( 'WP_CLI' ) ) {
		WP_CLI::log( $msg );
	} else {
		echo $msg . "\n";
	}
}
function ttl_die( $msg ) {
	if ( class_exists( 'WP_CLI' ) ) {
		WP_CLI::error( $msg );
	}
	fwrite( STDERR, $msg . "\n" );
	exit( 1 );
}

if ( ! defined( 'ABSPATH' ) ) {
	ttl_die( 'Run this file with: wp eval-file /import/import.php /import/content.json [dry-run] [overwrite]' );
}
if ( $ttl_bad_args ) {
	ttl_die( 'Unknown argument(s): ' . implode( ' ', $ttl_bad_args ) . '. Allowed: content.json, dry-run, overwrite.' );
}
if ( ! is_readable( $ttl_file ) ) {
	ttl_die( "Cannot read $ttl_file" );
}
$ttl_items = json_decode( file_get_contents( $ttl_file ), true );
if ( ! is_array( $ttl_items ) ) {
	ttl_die( 'content.json is not a JSON array: ' . json_last_error_msg() );
}

$ttl_required_types = array( 'page', 'post', 'case_study', 'industry', 'service' );
foreach ( $ttl_required_types as $ttl_pt ) {
	if ( ! post_type_exists( $ttl_pt ) ) {
		ttl_die( "Post type '$ttl_pt' is not registered. Activate ttl-core first." );
	}
}

// Write as an administrator and do not let kses touch the markup (wp:html blocks carry <svg>,
// <script type="application/ld+json">, data-* and style attributes).
$ttl_admins = get_users( array( 'role' => 'administrator', 'number' => 1, 'orderby' => 'ID', 'order' => 'ASC', 'fields' => 'ID' ) );
if ( empty( $ttl_admins ) ) {
	ttl_die( 'No administrator user exists to run the import as.' );
}
wp_set_current_user( (int) $ttl_admins[0] );
kses_remove_filters();

// No revision per write: every run would otherwise add a full copy of each page.
add_filter( 'wp_revisions_to_keep', '__return_zero', 999 );

define( 'TTL_HASH_META', '_ttl_import_hash' );

$ttl_stats   = array( 'created' => 0, 'updated' => 0, 'unchanged' => 0, 'skipped' => 0, 'errors' => 0 );
$ttl_by_type = array();
$ttl_ids     = array(); // source_path => post ID (0 when a dry run would create the post)
$ttl_errors  = array();

/** Local date to GMT, for post_date_gmt and post_modified_gmt. Empty stays empty. */
function ttl_gmt( $local ) {
	return $local ? get_gmt_from_date( $local ) : '';
}

/**
 * Fingerprint of the importer-owned values: title, slug, status, menu order, excerpt, content and _ttl_* meta.
 *
 * @param array<string, mixed> $values Keys: title, slug, status, menu_order, excerpt, content, meta.
 * @return string
 */
function ttl_fingerprint( array $values ) {
	$meta = array();
	foreach ( $values['meta'] as $key => $value ) {
		$meta[ $key ] = (string) $value;
	}
	ksort( $meta );
	return hash(
		'sha256',
		wp_json_encode(
			array(
				'title'      => (string) $values['title'],
				'slug'       => (string) $values['slug'],
				'status'     => (string) $values['status'],
				'menu_order' => (int) $values['menu_order'],
				'excerpt'    => (string) $values['excerpt'],
				'content'    => (string) $values['content'],
				'meta'       => $meta,
			)
		)
	);
}

/** Fingerprint of what the source says the post should be. */
function ttl_item_fingerprint( $item ) {
	return ttl_fingerprint( array(
		'title'      => $item['title'],
		'slug'       => $item['slug'],
		'status'     => $item['status'],
		'menu_order' => $item['menu_order'],
		'excerpt'    => isset( $item['excerpt'] ) ? $item['excerpt'] : '',
		'content'    => $item['content'],
		'meta'       => $item['meta'],
	) );
}

/** Fingerprint of the post as it is stored now (same fields as ttl_item_fingerprint). */
function ttl_db_fingerprint( $post_id, $item ) {
	$post = get_post( $post_id );
	$meta = array();
	foreach ( array_keys( $item['meta'] ) as $key ) {
		$meta[ $key ] = (string) get_post_meta( $post_id, $key, true );
	}
	return ttl_fingerprint( array(
		'title'      => $post->post_title,
		'slug'       => $post->post_name,
		'status'     => $post->post_status,
		'menu_order' => $post->menu_order,
		'excerpt'    => $post->post_excerpt,
		'content'    => $post->post_content,
		'meta'       => $meta,
	) );
}

/**
 * Compare the intended values with what is stored now. Returns the list of differing field names.
 * $parent_pending is set in a dry run when the parent would be created first, so its ID is not known yet.
 */
function ttl_diff( $post_id, $item, $parent_pending = false ) {
	$post = get_post( $post_id );
	$diff = array();
	$want = array(
		'post_type'    => $item['post_type'],
		'post_status'  => $item['status'],
		'post_name'    => $item['slug'],
		'post_title'   => $item['title'],
		'post_content' => $item['content'],
		'post_excerpt' => isset( $item['excerpt'] ) ? (string) $item['excerpt'] : '',
		'menu_order'   => (int) $item['menu_order'],
	);
	if ( ! $parent_pending ) {
		$want['post_parent'] = (int) $item['_parent_id'];
	}
	foreach ( $want as $field => $value ) {
		if ( (string) $post->$field !== (string) $value ) {
			$diff[] = $field;
		}
	}
	if ( ! empty( $item['post_date'] ) ) {
		if ( substr( $post->post_date, 0, 19 ) !== $item['post_date'] ) {
			$diff[] = 'post_date';
		}
		if ( substr( $post->post_date_gmt, 0, 19 ) !== ttl_gmt( $item['post_date'] ) ) {
			$diff[] = 'post_date_gmt';
		}
	}
	if ( ! empty( $item['post_modified'] ) ) {
		if ( substr( $post->post_modified, 0, 19 ) !== $item['post_modified'] ) {
			$diff[] = 'post_modified';
		}
		if ( substr( $post->post_modified_gmt, 0, 19 ) !== ttl_gmt( $item['post_modified'] ) ) {
			$diff[] = 'post_modified_gmt';
		}
	}
	foreach ( $item['meta'] as $key => $value ) {
		if ( (string) get_post_meta( $post_id, $key, true ) !== (string) $value ) {
			$diff[] = $key;
		}
	}
	return $diff;
}

// Find existing posts for a source path across all statuses (trash included).
function ttl_find_existing( $source_path ) {
	global $wpdb;
	return $wpdb->get_results( $wpdb->prepare(
		"SELECT p.ID, p.post_type, p.post_status FROM {$wpdb->posts} p
		 INNER JOIN {$wpdb->postmeta} m ON m.post_id = p.ID
		 WHERE m.meta_key = %s AND m.meta_value = %s",
		'_ttl_source_path',
		$source_path
	) );
}

foreach ( $ttl_items as $ttl_item ) {
	$path = $ttl_item['source_path'];
	$ttl_by_type[ $ttl_item['post_type'] ] = ( $ttl_by_type[ $ttl_item['post_type'] ] ?? 0 ) + 1;

	try {
		$rows = ttl_find_existing( $path );
		if ( count( $rows ) > 1 ) {
			throw new Exception( 'more than one post has _ttl_source_path ' . $path );
		}
		if ( $rows && $rows[0]->post_status === 'trash' ) {
			throw new Exception( "post {$rows[0]->ID} for $path is in the trash; restore or delete it first" );
		}

		$parent_id      = 0;
		$parent_pending = false;
		if ( ! empty( $ttl_item['parent'] ) ) {
			if ( ! isset( $ttl_ids[ $ttl_item['parent'] ] ) ) {
				throw new Exception( "parent {$ttl_item['parent']} must come before $path in content.json" );
			}
			$parent_id      = (int) $ttl_ids[ $ttl_item['parent'] ];
			// Dry run: a parent that does not exist yet has no ID. Do not compare post_parent against it.
			$parent_pending = $ttl_dry && 0 === $parent_id;
		}
		$ttl_item['_parent_id'] = $parent_id;

		$fields = array(
			'post_type'    => $ttl_item['post_type'],
			'post_status'  => $ttl_item['status'],
			'post_name'    => $ttl_item['slug'],
			'post_title'   => $ttl_item['title'],
			'post_content' => $ttl_item['content'],
			'post_excerpt' => isset( $ttl_item['excerpt'] ) ? (string) $ttl_item['excerpt'] : '',
			'post_parent'  => $parent_id,
			'menu_order'   => (int) $ttl_item['menu_order'],
		);
		$want_hash = ttl_item_fingerprint( $ttl_item );

		$action  = null;
		$post_id = 0;

		if ( empty( $rows ) ) {
			$action = 'created';
			if ( ! $ttl_dry ) {
				$new = $fields;
				$new['post_author']    = (int) $ttl_admins[0];
				$new['comment_status'] = 'closed';
				$new['ping_status']    = 'closed';
				$post_id = wp_insert_post( wp_slash( $new ), true );
				if ( is_wp_error( $post_id ) ) {
					throw new Exception( 'wp_insert_post: ' . $post_id->get_error_message() );
				}
			} else {
				ttl_say( "  would create $path" );
			}
		} else {
			$post_id = (int) $rows[0]->ID;
			$diff    = ttl_diff( $post_id, $ttl_item, $parent_pending );
			$stored  = (string) get_post_meta( $post_id, TTL_HASH_META, true );

			if ( $diff && ! $ttl_overwrite ) {
				// Edited in wp-admin: the stored fingerprint no longer matches the post. No stored fingerprint at all
				// (imported before this rule) also counts, because the importer cannot prove it wrote this content.
				$edited = '' === $stored || ttl_db_fingerprint( $post_id, $ttl_item ) !== $stored;
				if ( $edited ) {
					$action = 'skipped';
					if ( $ttl_dry ) {
						ttl_say( "  would skip (edited in wp-admin) $path: " . implode( ', ', $diff ) );
					} else {
						ttl_say( "  skipped (edited in wp-admin) $path: " . implode( ', ', $diff ) . ' (run with overwrite to replace)' );
					}
					$ttl_ids[ $path ] = $post_id;
					$ttl_stats['skipped']++;
					continue;
				}
			}

			$action = $diff ? 'updated' : 'unchanged';
			if ( $diff && $ttl_dry ) {
				ttl_say( "  would update $path: " . implode( ', ', $diff ) );
			}
			if ( $diff && ! $ttl_dry ) {
				$ret = wp_update_post( wp_slash( array_merge( array( 'ID' => $post_id ), $fields ) ), true );
				if ( is_wp_error( $ret ) ) {
					throw new Exception( 'wp_update_post: ' . $ret->get_error_message() );
				}
			}
		}

		if ( ! $ttl_dry && $post_id ) {
			global $wpdb;
			// WordPress sets post_modified to now on every write; write the source dates directly (site-local and GMT).
			if ( ! empty( $ttl_item['post_date'] ) ) {
				$wpdb->update( $wpdb->posts, array(
					'post_date'         => $ttl_item['post_date'],
					'post_date_gmt'     => ttl_gmt( $ttl_item['post_date'] ),
					'post_modified'     => $ttl_item['post_modified'],
					'post_modified_gmt' => ttl_gmt( $ttl_item['post_modified'] ),
				), array( 'ID' => $post_id ) );
				clean_post_cache( $post_id );
			}
			foreach ( $ttl_item['meta'] as $key => $value ) {
				if ( (string) get_post_meta( $post_id, $key, true ) !== (string) $value || ! metadata_exists( 'post', $post_id, $key ) ) {
					update_post_meta( $post_id, $key, wp_slash( $value ) );
				}
			}
			// Read back and compare: this is what proves nothing was mangled on the way in.
			$left = ttl_diff( $post_id, $ttl_item );
			if ( $left ) {
				throw new Exception( 'read-back mismatch after write: ' . implode( ', ', $left ) );
			}
			if ( (string) get_post_meta( $post_id, TTL_HASH_META, true ) !== $want_hash ) {
				update_post_meta( $post_id, TTL_HASH_META, $want_hash );
			}
		}

		if ( 'unchanged' !== $action && ! $ttl_dry ) {
			ttl_say( sprintf( '  %-9s %-12s %s', $action, $ttl_item['post_type'], $path ) );
		}
		$ttl_ids[ $path ] = $post_id;
		$ttl_stats[ $action ]++;
	} catch ( Exception $e ) {
		$ttl_stats['errors']++;
		$ttl_errors[] = $path . ': ' . $e->getMessage();
		ttl_say( "  ERROR $path: " . $e->getMessage() );
	}
}

// Site settings: static front page and the blog permalink structure.
if ( ! $ttl_dry ) {
	$home_id = $ttl_ids['/'] ?? 0;
	if ( $home_id ) {
		update_option( 'show_on_front', 'page' );
		update_option( 'page_on_front', (int) $home_id );
	} else {
		$ttl_errors[] = 'home page (/) was not imported; front page not set';
		$ttl_stats['errors']++;
	}
	if ( get_option( 'permalink_structure' ) !== '/blog/%postname%/' ) {
		update_option( 'permalink_structure', '/blog/%postname%/' );
	}
	flush_rewrite_rules( false );
}

ttl_say( '' );
ttl_say( 'Items by type: ' . json_encode( $ttl_by_type ) );
ttl_say( sprintf(
	'%s%s: created=%d updated=%d unchanged=%d skipped=%d errors=%d',
	$ttl_dry ? 'DRY RUN (nothing written)' : 'Import done',
	$ttl_overwrite ? ' (overwrite)' : '',
	$ttl_stats['created'], $ttl_stats['updated'], $ttl_stats['unchanged'], $ttl_stats['skipped'], $ttl_stats['errors']
) );
if ( $ttl_errors ) {
	ttl_say( 'Errors:' );
	foreach ( $ttl_errors as $e ) {
		ttl_say( '  - ' . $e );
	}
	ttl_die( 'Import finished with errors.' );
}
if ( class_exists( 'WP_CLI' ) ) {
	WP_CLI::success( 'Import complete.' );
}
