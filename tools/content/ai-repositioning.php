<?php
/**
 * AI-automation repositioning: home page copy, the /marketing page, menus and noindex.
 *
 * Run inside the wp-cli container. Arguments are positional, because wp-cli rejects unknown --flags:
 *   wp eval-file /path/to/tools/content/ai-repositioning.php            (same as dry-run)
 *   wp eval-file /path/to/tools/content/ai-repositioning.php dry-run    report every change, write nothing
 *   wp eval-file /path/to/tools/content/ai-repositioning.php apply      back up, then write (read-back on every write)
 *   wp eval-file /path/to/tools/content/ai-repositioning.php rollback   restore from the backup option
 *
 * Text transforms: lib-repositioning.php (no WordPress calls; tested by test-transform.php). Backup option:
 * ttl_ai_repositioning_backup (autoload off). It is never overwritten; missing entries may be added.
 * See README.md in this folder.
 *
 * @package ttl-content
 */

const TTL_RP_BACKUP_OPTION  = 'ttl_ai_repositioning_backup';
const TTL_RP_NOINDEX        = 'noindex, follow';
const TTL_RP_HOME_META_KEYS = array( '_ttl_seo_title', '_ttl_seo_description', '_ttl_canonical', '_ttl_robots', '_ttl_head_meta' );

// ---- arguments (wp eval-file puts trailing words in $args) ----
$ttl_rp_args  = isset( $args ) && is_array( $args ) ? $args : array();
$ttl_rp_modes = array();
$ttl_rp_bad   = array();
foreach ( $ttl_rp_args as $ttl_rp_a ) {
	if ( ! is_string( $ttl_rp_a ) ) {
		continue;
	}
	if ( in_array( $ttl_rp_a, array( 'dry-run', 'apply', 'rollback' ), true ) ) {
		$ttl_rp_modes[] = $ttl_rp_a;
	} else {
		$ttl_rp_bad[] = $ttl_rp_a;
	}
}
$ttl_rp_mode = $ttl_rp_modes ? $ttl_rp_modes[0] : 'dry-run';

// ---- output and errors ----

function ttl_rp_say( string $msg ): void {
	if ( class_exists( 'WP_CLI' ) ) {
		WP_CLI::log( $msg );
	} else {
		echo $msg . "\n";
	}
}

function ttl_rp_warn( string $msg, array &$ctx ): void {
	$ctx['warnings'][] = $msg;
	ttl_rp_say( 'WARNING: ' . $msg );
}

function ttl_rp_error( string $msg, array &$ctx ): void {
	$ctx['errors'][] = $msg;
	ttl_rp_say( 'ERROR: ' . $msg );
}

/** Fatal: stops the script with a non-zero exit code. */
function ttl_rp_die( string $msg ): void {
	if ( class_exists( 'WP_CLI' ) ) {
		WP_CLI::error( $msg );
	}
	fwrite( STDERR, $msg . "\n" );
	exit( 1 );
}

function ttl_rp_show( ?string $value ): string {
	return null === $value ? '(unset)' : $value;
}

function ttl_rp_print_diff( string $label, array $diff ): void {
	foreach ( $diff as $key => $pair ) {
		ttl_rp_say( "  $label $key" );
		ttl_rp_say( '    before: ' . ttl_rp_show( $pair[0] ) );
		ttl_rp_say( '    after:  ' . ttl_rp_show( $pair[1] ) );
	}
}

// ---- post meta and content writes (each one is read back) ----

function ttl_rp_meta_value( int $post_id, string $key ): ?string {
	if ( ! metadata_exists( 'post', $post_id, $key ) ) {
		return null;
	}
	return (string) get_post_meta( $post_id, $key, true );
}

/** Current vs desired for each key. Returns [key => [current, desired]] where they differ. */
function ttl_rp_meta_diff( array $current, array $desired ): array {
	$out = array();
	foreach ( $desired as $key => $value ) {
		$now = $current[ $key ] ?? null;
		if ( $now !== $value ) {
			$out[ $key ] = array( $now, $value );
		}
	}
	return $out;
}

/** @throws RuntimeException When the stored value does not match after the write. */
function ttl_rp_set_meta( int $post_id, string $key, ?string $value ): void {
	if ( null === $value ) {
		delete_post_meta( $post_id, $key );
	} else {
		update_post_meta( $post_id, $key, wp_slash( $value ) );
	}
	if ( ttl_rp_meta_value( $post_id, $key ) !== $value ) {
		throw new RuntimeException( "read-back mismatch: post $post_id $key" );
	}
}

/** @throws RuntimeException When wp_update_post fails or the stored content differs. */
function ttl_rp_set_content( int $post_id, string $content ): void {
	$ret = wp_update_post( wp_slash( array( 'ID' => $post_id, 'post_content' => $content ) ), true );
	if ( is_wp_error( $ret ) ) {
		throw new RuntimeException( 'wp_update_post: ' . $ret->get_error_message() );
	}
	$now = get_post( $post_id );
	if ( ! $now || $now->post_content !== $content ) {
		throw new RuntimeException( "read-back mismatch: post $post_id post_content" );
	}
}

// ---- backup ----

/** @throws RuntimeException When the stored backup does not read back the same. */
function ttl_rp_save_backup( array $backup ): void {
	update_option( TTL_RP_BACKUP_OPTION, $backup, false );
	if ( get_option( TTL_RP_BACKUP_OPTION ) !== $backup ) {
		throw new RuntimeException( 'backup read-back mismatch' );
	}
}

/**
 * Adds entries that the existing backup lacks. Existing entries are never changed.
 *
 * @param string[] $added Filled with the names of the entries that were added.
 */
function ttl_rp_merge_backup( array $old, array $new, array &$added ): array {
	$out = $old;
	foreach ( array( 'robots', 'aioseo' ) as $group ) {
		foreach ( (array) ( $new[ $group ] ?? array() ) as $id => $value ) {
			if ( ! array_key_exists( $id, (array) ( $out[ $group ] ?? array() ) ) ) {
				$out[ $group ][ $id ] = $value;
				$added[]              = "$group $id";
			}
		}
	}
	foreach ( (array) ( $new['menus'] ?? array() ) as $loc => $value ) {
		if ( ! isset( $out['menus'][ $loc ] ) ) {
			$out['menus'][ $loc ] = $value;
			$added[]              = "menus $loc";
		}
	}
	if ( empty( $out['marketing']['created'] ) && ! empty( $new['marketing']['created'] ) ) {
		$out['marketing'] = $new['marketing'];
		$added[]          = 'marketing page';
	}
	return $out;
}

// ---- AIOSEO (guarded; untested locally) ----

function ttl_rp_aioseo_available(): bool {
	return class_exists( '\AIOSEO\Plugin\Common\Models\Post' );
}

/** @throws \Throwable When AIOSEO cannot load the post. */
function ttl_rp_aioseo_read( int $post_id ): array {
	$p = \AIOSEO\Plugin\Common\Models\Post::getPost( $post_id );
	return array(
		'title'          => (string) ( $p->title ?? '' ),
		'description'    => (string) ( $p->description ?? '' ),
		'robots_default' => (bool) ( $p->robots_default ?? true ),
		'robots_noindex' => (bool) ( $p->robots_noindex ?? false ),
	);
}

/** AIOSEO title (always) and description (when the page has one) for /marketing, from its SEO meta. */
function ttl_rp_marketing_aioseo_want( array $mk_meta ): array {
	$want = array( 'title' => (string) $mk_meta['_ttl_seo_title'] );
	if ( isset( $mk_meta['_ttl_seo_description'] ) ) {
		$want['description'] = (string) $mk_meta['_ttl_seo_description'];
	}
	return $want;
}

/** Fields of $want that differ from the snapshot. */
function ttl_rp_aioseo_diff( ?array $snap, array $want ): array {
	$out = array();
	foreach ( $want as $key => $value ) {
		if ( null === $snap || ( $snap[ $key ] ?? null ) !== $value ) {
			$out[ $key ] = $value;
		}
	}
	return $out;
}

/** @throws \Throwable When the write or the read-back fails. */
function ttl_rp_aioseo_write( int $post_id, array $fields ): void {
	$p = \AIOSEO\Plugin\Common\Models\Post::getPost( $post_id );
	foreach ( $fields as $key => $value ) {
		$p->$key = $value;
	}
	$p->save();
	$back = ttl_rp_aioseo_read( $post_id );
	foreach ( $fields as $key => $value ) {
		if ( $back[ $key ] !== $value ) {
			throw new \RuntimeException( "AIOSEO read-back mismatch on $key" );
		}
	}
}

function ttl_rp_aioseo_restore( int $post_id, array $snap, array &$ctx ): void {
	if ( ! ttl_rp_aioseo_available() ) {
		ttl_rp_warn( "AIOSEO not active: post $post_id AIOSEO fields not restored", $ctx );
		return;
	}
	try {
		ttl_rp_aioseo_write( $post_id, array(
			'title'          => (string) ( $snap['title'] ?? '' ),
			'description'    => (string) ( $snap['description'] ?? '' ),
			'robots_default' => (bool) ( $snap['robots_default'] ?? true ),
			'robots_noindex' => (bool) ( $snap['robots_noindex'] ?? false ),
		) );
		ttl_rp_say( "  AIOSEO restored on post $post_id" );
	} catch ( \Throwable $e ) {
		ttl_rp_warn( "AIOSEO restore on post $post_id failed: " . $e->getMessage(), $ctx );
	}
}

// ---- pages and targets ----

/**
 * Top-level pages with slug marketing (any status except trash, which is an error).
 *
 * @return WP_Post[]
 * @throws RuntimeException When the slug is in the trash or used twice.
 */
function ttl_rp_marketing_pages(): array {
	$pages = get_posts( array(
		'post_type'   => 'page',
		'name'        => 'marketing',
		'post_status' => array( 'publish', 'draft', 'pending', 'private', 'future', 'trash' ),
		'numberposts' => -1,
	) );
	$top = array();
	foreach ( $pages as $p ) {
		if ( 0 === (int) $p->post_parent ) {
			$top[] = $p;
		}
	}
	foreach ( $top as $p ) {
		if ( 'trash' === $p->post_status ) {
			throw new RuntimeException( "page {$p->ID} with slug 'marketing' is in the trash: restore or delete it first" );
		}
	}
	if ( count( $top ) > 1 ) {
		throw new RuntimeException( 'more than one top-level page with slug marketing' );
	}
	return $top;
}

/** Published service and industry posts, plus the published pages at /services/ and /industries/. */
function ttl_rp_noindex_targets( array &$ctx ): array {
	$ids = get_posts( array(
		'post_type'   => array( 'service', 'industry' ),
		'post_status' => 'publish',
		'numberposts' => -1,
		'fields'      => 'ids',
	) );
	foreach ( array( 'services', 'industries' ) as $slug ) {
		$page = get_page_by_path( $slug, OBJECT, 'page' );
		if ( ! $page ) {
			ttl_rp_warn( "/$slug/ hub page not found: not noindexed", $ctx );
		} elseif ( 'publish' !== $page->post_status ) {
			ttl_rp_warn( "/$slug/ hub page is '" . $page->post_status . "', not published: not noindexed", $ctx );
		} else {
			$ids[] = (int) $page->ID;
		}
	}
	return array_values( array_unique( array_map( 'intval', $ids ) ) );
}

// ---- menus ----

/** Path with a trailing slash: /services/, / for the home page, and so on. */
function ttl_rp_url_path( string $url ): string {
	$path = wp_parse_url( $url, PHP_URL_PATH );
	$t    = trim( is_string( $path ) ? $path : '', '/' );
	return '' === $t ? '/' : '/' . $t . '/';
}

/** Menu item as plain data, enough to recreate it. */
function ttl_rp_nav_snapshot( object $it ): array {
	return array(
		'id'          => (int) $it->ID,
		'title'       => (string) $it->title,
		'url'         => (string) $it->url,
		'type'        => (string) $it->type,
		'object'      => (string) $it->object,
		'object_id'   => (int) $it->object_id,
		'parent'      => (int) $it->menu_item_parent,
		'position'    => (int) $it->menu_order,
		'classes'     => array_values( array_filter( array_map( 'strval', (array) ( $it->classes ?? array() ) ) ) ),
		'attr_title'  => (string) ( $it->attr_title ?? '' ),
		'target'      => (string) ( $it->target ?? '' ),
		'xfn'         => (string) ( $it->xfn ?? '' ),
		'description' => (string) ( $it->description ?? '' ),
	);
}

/** Arguments for wp_update_nav_menu_item from a snapshot. */
function ttl_rp_nav_args( array $s, array $over = array() ): array {
	$args = array(
		'menu-item-type'        => '' !== $s['type'] ? $s['type'] : 'custom',
		'menu-item-object'      => '' !== $s['object'] ? $s['object'] : 'custom',
		'menu-item-object-id'   => $s['object_id'],
		'menu-item-title'       => $s['title'],
		'menu-item-url'         => $s['url'],
		'menu-item-classes'     => implode( ' ', $s['classes'] ),
		'menu-item-attr-title'  => $s['attr_title'],
		'menu-item-target'      => $s['target'],
		'menu-item-description' => $s['description'],
		'menu-item-xfn'         => $s['xfn'],
		'menu-item-parent-id'   => $s['parent'],
		'menu-item-position'    => $s['position'],
		'menu-item-status'      => 'publish',
	);
	return array_merge( $args, $over );
}

/** Direct children of one menu item. */
function ttl_rp_children_of( array $items, int $parent_id ): array {
	$out = array();
	foreach ( $items as $it ) {
		if ( (int) $it->menu_item_parent === $parent_id ) {
			$out[] = $it;
		}
	}
	return $out;
}

/** Delete ops for one group: children first, then the item. */
function ttl_rp_delete_ops( int $mid, array $group ): array {
	$ops = array();
	foreach ( $group['children'] as $c ) {
		$ops[] = array( 'op' => 'delete', 'menu' => $mid, 'id' => (int) $c->ID, 'desc' => "delete child '" . $c->title . "' (" . $c->url . ')' );
	}
	$top   = $group['item'];
	$ops[] = array( 'op' => 'delete', 'menu' => $mid, 'id' => (int) $top->ID, 'desc' => "delete item '" . $top->title . "' (" . $top->url . ')' );
	return $ops;
}

/** Primary menu: remove items whose URL path is /services/ or /industries/ (and their children). */
function ttl_rp_plan_primary( int $mid, array $items ): array {
	$groups = array();
	$ops    = array();
	$snap   = array();
	foreach ( $items as $it ) {
		if ( ! in_array( ttl_rp_url_path( (string) $it->url ), array( '/services/', '/industries/' ), true ) ) {
			continue;
		}
		$groups[] = array( 'item' => $it, 'children' => ttl_rp_children_of( $items, (int) $it->ID ) );
	}
	foreach ( $groups as $g ) {
		$ops    = array_merge( $ops, ttl_rp_delete_ops( $mid, $g ) );
		$snap[] = array(
			'item'     => ttl_rp_nav_snapshot( $g['item'] ),
			'children' => array_map( 'ttl_rp_nav_snapshot', $g['children'] ),
		);
	}
	return array( 'status' => $groups ? 'changed' : 'unchanged', 'ops' => $ops, 'snapshot' => array( 'removed' => $snap ) );
}

/**
 * Footer menu: Services links to /#services with the 4 new children; Industries is removed (with children).
 *
 * @throws RuntimeException When there is no top-level Services item.
 */
function ttl_rp_plan_footer( int $mid, array $items ): array {
	$services   = null;
	$industries = null;
	foreach ( $items as $it ) {
		if ( 0 !== (int) $it->menu_item_parent ) {
			continue;
		}
		$title = strtolower( trim( (string) $it->title ) );
		$path  = ttl_rp_url_path( (string) $it->url );
		if ( null === $services && ( 'services' === $title || '/services/' === $path ) ) {
			$services = $it;
		}
		if ( null === $industries && ( 'industries' === $title || '/industries/' === $path ) ) {
			$industries = $it;
		}
	}
	if ( null === $services ) {
		throw new RuntimeException( 'footer menu: no top-level Services item (matched by title or /services/ URL)' );
	}

	$svc_id   = (int) $services->ID;
	$children = ttl_rp_children_of( $items, $svc_id );
	$want     = ttl_rp_footer_children();
	$ops      = array();
	$snap     = array(
		'services'          => ttl_rp_nav_snapshot( $services ),
		'services_children' => array_map( 'ttl_rp_nav_snapshot', $children ),
		'replaced_children' => false,
		'removed'           => array(),
	);

	if ( wp_make_link_relative( (string) $services->url ) !== '/#services' ) {
		$ops[] = array(
			'op'   => 'update',
			'menu' => $mid,
			'id'   => $svc_id,
			'args' => ttl_rp_nav_args(
				ttl_rp_nav_snapshot( $services ),
				array(
					'menu-item-type'      => 'custom',
					'menu-item-object'    => 'custom',
					'menu-item-object-id' => 0,
					'menu-item-url'       => '/#services',
				)
			),
			'desc' => "Services: URL '" . $services->url . "' -> /#services",
		);
	}

	$same = count( $children ) === count( $want );
	if ( $same ) {
		foreach ( $children as $i => $c ) {
			if ( trim( (string) $c->title ) !== $want[ $i ][0] || wp_make_link_relative( (string) $c->url ) !== $want[ $i ][1] ) {
				$same = false;
				break;
			}
		}
	}
	if ( ! $same ) {
		foreach ( $children as $c ) {
			$ops[] = array( 'op' => 'delete', 'menu' => $mid, 'id' => (int) $c->ID, 'desc' => "delete Services child '" . $c->title . "'" );
		}
		foreach ( $want as $i => $w ) {
			$ops[] = array(
				'op'   => 'add',
				'menu' => $mid,
				'args' => ttl_rp_nav_args( array(
					'type'        => 'custom',
					'object'      => 'custom',
					'object_id'   => 0,
					'title'       => $w[0],
					'url'         => $w[1],
					'classes'     => array(),
					'attr_title'  => '',
					'target'      => '',
					'xfn'         => '',
					'description' => '',
					'parent'      => $svc_id,
					'position'    => $i + 1,
				) ),
				'desc' => "add Services child '" . $w[0] . "' (" . $w[1] . ')',
			);
		}
		$snap['replaced_children'] = true;
	}

	if ( $industries ) {
		$group = array( 'item' => $industries, 'children' => ttl_rp_children_of( $items, (int) $industries->ID ) );
		$ops   = array_merge( $ops, ttl_rp_delete_ops( $mid, $group ) );
		$snap['removed'][] = array(
			'item'     => ttl_rp_nav_snapshot( $industries ),
			'children' => array_map( 'ttl_rp_nav_snapshot', $group['children'] ),
		);
	}

	return array( 'status' => $ops ? 'changed' : 'unchanged', 'ops' => $ops, 'snapshot' => $snap );
}

/**
 * Plans both menu locations. Read only.
 *
 * @return array{summary: array<string,string>, ops: array, snapshot: array}
 */
function ttl_rp_plan_menus( bool $quiet ): array {
	$out       = array( 'summary' => array(), 'ops' => array(), 'snapshot' => array() );
	$locations = get_nav_menu_locations();
	foreach ( array( 'primary', 'footer' ) as $loc ) {
		$mid = isset( $locations[ $loc ] ) ? (int) $locations[ $loc ] : 0;
		if ( ! $mid || ! wp_get_nav_menu_object( $mid ) ) {
			$out['summary'][ $loc ] = 'no-menu';
			if ( ! $quiet ) {
				ttl_rp_say( "no menu assigned to $loc: code fallback is used" );
			}
			continue;
		}
		$items = wp_get_nav_menu_items( $mid, array( 'post_status' => 'any' ) );
		$items = is_array( $items ) ? $items : array();
		$plan  = 'primary' === $loc ? ttl_rp_plan_primary( $mid, $items ) : ttl_rp_plan_footer( $mid, $items );

		$out['summary'][ $loc ]  = $plan['status'];
		$out['ops']              = array_merge( $out['ops'], $plan['ops'] );
		$out['snapshot'][ $loc ] = array_merge( array( 'menu_id' => $mid ), $plan['snapshot'] );
	}
	return $out;
}

/** Runs planned menu ops. Each failure is an error; the caller verifies afterwards. */
function ttl_rp_run_menu_ops( array $ops, array &$ctx ): void {
	foreach ( $ops as $op ) {
		try {
			if ( 'delete' === $op['op'] ) {
				$r = wp_delete_post( $op['id'], true );
				if ( ! $r || get_post( $op['id'] ) ) {
					throw new RuntimeException( 'could not delete nav item ' . $op['id'] );
				}
			} else {
				$target = 'update' === $op['op'] ? $op['id'] : 0;
				$r      = wp_update_nav_menu_item( $op['menu'], $target, $op['args'] );
				if ( is_wp_error( $r ) || ! $r ) {
					throw new RuntimeException( 'wp_update_nav_menu_item: ' . ( is_wp_error( $r ) ? $r->get_error_message() : 'returned 0' ) );
				}
			}
			ttl_rp_say( '  done: ' . $op['desc'] );
		} catch ( RuntimeException $e ) {
			ttl_rp_error( $op['desc'] . ': ' . $e->getMessage(), $ctx );
		}
	}
}

/** Re-creates a removed top-level item and its children, unless an identical top-level item already exists. */
function ttl_rp_restore_group( int $mid, array $grp, string $loc ): void {
	$top   = $grp['item'];
	$path  = ttl_rp_url_path( (string) $top['url'] );
	$items = wp_get_nav_menu_items( $mid, array( 'post_status' => 'any' ) );
	$items = is_array( $items ) ? $items : array();
	foreach ( $items as $it ) {
		if ( 0 === (int) $it->menu_item_parent && ttl_rp_url_path( (string) $it->url ) === $path && trim( (string) $it->title ) === $top['title'] ) {
			ttl_rp_say( "  already present in $loc: '" . $top['title'] . "'" );
			return;
		}
	}
	$new = wp_update_nav_menu_item( $mid, 0, ttl_rp_nav_args( $top, array( 'menu-item-parent-id' => 0 ) ) );
	if ( is_wp_error( $new ) || ! $new ) {
		throw new RuntimeException( "could not restore '" . $top['title'] . "'" );
	}
	foreach ( $grp['children'] as $c ) {
		$r = wp_update_nav_menu_item( $mid, 0, ttl_rp_nav_args( $c, array( 'menu-item-parent-id' => (int) $new ) ) );
		if ( is_wp_error( $r ) || ! $r ) {
			throw new RuntimeException( "could not restore child '" . $c['title'] . "'" );
		}
	}
	ttl_rp_say( "  restored in $loc: '" . $top['title'] . '" with ' . count( $grp['children'] ) . ' child(ren)' );
}

/** Rollback of both menu locations, from the backup snapshot. */
function ttl_rp_restore_menus( array $menus, array &$ctx ): void {
	foreach ( $menus as $loc => $m ) {
		$mid = isset( $m['menu_id'] ) ? (int) $m['menu_id'] : 0;
		if ( ! $mid || ! wp_get_nav_menu_object( $mid ) ) {
			ttl_rp_error( "menu for $loc (id $mid) no longer exists: cannot restore", $ctx );
			continue;
		}
		try {
			if ( ! empty( $m['services'] ) && is_array( $m['services'] ) ) {
				$svc    = $m['services'];
				$svc_id = (int) $svc['id'];
				$r      = wp_update_nav_menu_item( $mid, $svc_id, ttl_rp_nav_args( $svc ) );
				if ( is_wp_error( $r ) || ! $r ) {
					throw new RuntimeException( 'could not restore Services item ' . $svc_id );
				}
				ttl_rp_say( "  restored in $loc: Services item (" . $svc['url'] . ')' );
				if ( ! empty( $m['replaced_children'] ) ) {
					$items = wp_get_nav_menu_items( $mid, array( 'post_status' => 'any' ) );
					foreach ( ttl_rp_children_of( is_array( $items ) ? $items : array(), $svc_id ) as $c ) {
						wp_delete_post( (int) $c->ID, true );
					}
					foreach ( (array) ( $m['services_children'] ?? array() ) as $c ) {
						$r = wp_update_nav_menu_item( $mid, 0, ttl_rp_nav_args( $c, array( 'menu-item-parent-id' => $svc_id ) ) );
						if ( is_wp_error( $r ) || ! $r ) {
							throw new RuntimeException( "could not restore Services child '" . $c['title'] . "'" );
						}
					}
					ttl_rp_say( "  restored in $loc: Services children (" . count( (array) ( $m['services_children'] ?? array() ) ) . ')' );
				}
			}
			foreach ( (array) ( $m['removed'] ?? array() ) as $grp ) {
				ttl_rp_restore_group( $mid, $grp, $loc );
			}
		} catch ( RuntimeException $e ) {
			ttl_rp_error( "menus $loc: " . $e->getMessage(), $ctx );
		}
	}
}

// ---- apply ----

/**
 * Apply or dry-run. The plan (every read and transform) runs first; any anchor or lookup problem aborts
 * before the first write.
 */
function ttl_rp_run( bool $apply, int $home_id, int $admin_id, array &$ctx ): void {
	$home       = get_post( $home_id );
	$orig_html  = (string) $home->post_content;
	$backup_raw = get_option( TTL_RP_BACKUP_OPTION, false );
	$backup     = is_array( $backup_raw ) ? $backup_raw : null;

	// ---- plan (no writes) ----
	try {
		$live_inner = ttl_rp_unwrap( $orig_html );
		$applied    = ttl_rp_is_applied( $live_inner );

		// Original home HTML: the live copy until it is changed, then the copy kept in the backup.
		$orig_inner = null;
		if ( ! $applied ) {
			$orig_inner = $live_inner;
		} elseif ( $backup && ! empty( $backup['home']['post_content'] ) ) {
			$orig_inner = ttl_rp_unwrap( (string) $backup['home']['post_content'] );
		}

		$home_meta_now = array();
		foreach ( TTL_RP_HOME_META_KEYS as $key ) {
			$home_meta_now[ $key ] = ttl_rp_meta_value( $home_id, $key );
		}

		// Home. Meta is always built, so a re-run retries failed meta writes; only real diffs are written.
		$home_new = null;
		$home_log = array();
		if ( ! $applied ) {
			$tx       = ttl_rp_transform_home( $live_inner );
			$home_log = $tx['log'];
			$home_new = ttl_rp_wrap( $tx['html'] );
		}
		$home_meta_new = array(
			'_ttl_seo_title'       => TTL_RP_HOME_TITLE,
			'_ttl_seo_description' => TTL_RP_HOME_DESC,
			'_ttl_head_meta'       => null === $home_meta_now['_ttl_head_meta'] ? null : ttl_rp_home_head_meta( (string) $home_meta_now['_ttl_head_meta'], TTL_RP_HOME_TITLE, TTL_RP_HOME_DESC ),
		);
		$home_meta_diff = ttl_rp_meta_diff( $home_meta_now, $home_meta_new );

		// /marketing.
		$mk_pages = ttl_rp_marketing_pages();
		$mk       = $mk_pages ? $mk_pages[0] : null;
		if ( null === $orig_inner && null === $mk ) {
			throw new RuntimeException( 'cannot build /marketing: home was already changed and the backup has no original content' );
		}
		$mk_content = null;
		$mk_log     = array();
		if ( null !== $orig_inner ) {
			$mt         = ttl_rp_transform_marketing( $orig_inner );
			$mk_content = ttl_rp_wrap( $mt['html'] );
			$mk_log     = $mt['log'];
		}
		// Original home meta: the live values before the change, or the backup copy once home is applied.
		$orig_meta = null;
		if ( ! $applied ) {
			$orig_meta = $home_meta_now;
		} elseif ( $backup && isset( $backup['home']['meta'] ) && is_array( $backup['home']['meta'] ) ) {
			$orig_meta = $backup['home']['meta'];
		}
		$mk_meta = array(
			'_ttl_seo_title' => TTL_RP_MARKETING_SEO_TITLE,
			'_ttl_canonical' => TTL_RP_MARKETING_CANONICAL,
			'_ttl_jsonld'    => '[]',
			'_ttl_shell'     => 'default',
		);
		if ( null === $orig_meta ) {
			ttl_rp_warn( 'home is already applied and the backup has no home meta: /marketing _ttl_seo_description and _ttl_head_meta are not set', $ctx );
		} else {
			$mk_meta['_ttl_seo_description'] = (string) ( $orig_meta['_ttl_seo_description'] ?? '' );
			$mk_meta['_ttl_head_meta']       = ttl_rp_marketing_head_meta( (string) ( $orig_meta['_ttl_head_meta'] ?? '' ), TTL_RP_MARKETING_CANONICAL );
		}
		$mk_current   = array();
		$mk_title_chg = false;
		$mk_status_chg = false;
		$mk_content_chg = false;
		if ( $mk ) {
			foreach ( array_keys( $mk_meta ) as $key ) {
				$mk_current[ $key ] = ttl_rp_meta_value( (int) $mk->ID, $key );
			}
			$mk_title_chg   = TTL_RP_MARKETING_TITLE !== $mk->post_title;
			$mk_status_chg  = 'publish' !== $mk->post_status;
			$mk_content_chg = null !== $mk_content && $mk->post_content !== $mk_content;
			$mk_action      = ( $mk_title_chg || $mk_status_chg || $mk_content_chg || ttl_rp_meta_diff( $mk_current, $mk_meta ) ) ? 'updated' : 'unchanged';
		} else {
			$mk_action = 'created';
		}
		$mk_diff = ttl_rp_meta_diff( $mk ? $mk_current : array(), $mk_meta );

		// Menus.
		$menus = ttl_rp_plan_menus( false );

		// Noindex (robots meta).
		$targets    = ttl_rp_noindex_targets( $ctx );
		$ni         = array();
		$ni_changes = array();
		foreach ( $targets as $id ) {
			$ni[ $id ] = ttl_rp_meta_value( $id, '_ttl_robots' );
			if ( TTL_RP_NOINDEX !== $ni[ $id ] ) {
				$ni_changes[] = $id;
			}
		}

		// AIOSEO (optional, guarded). Read only in the plan.
		$aio_on      = ttl_rp_aioseo_available();
		$aio_home    = null;
		$aio_targets = array();
		$aio_plan    = array();
		if ( ! $aio_on ) {
			ttl_rp_say( 'AIOSEO not active: AIOSEO fields skipped (SEO meta only)' );
		} else {
			try {
				$aio_home = ttl_rp_aioseo_read( $home_id );
				$fields   = ttl_rp_aioseo_diff( $aio_home, array( 'title' => TTL_RP_HOME_TITLE, 'description' => TTL_RP_HOME_DESC ) );
				if ( $fields ) {
					$aio_plan[ $home_id ] = $fields;
				}
			} catch ( \Throwable $e ) {
				ttl_rp_warn( 'AIOSEO read on home failed: ' . $e->getMessage(), $ctx );
			}
			// Existing /marketing page: AIOSEO title and description follow its SEO meta.
			if ( $mk && isset( $mk_meta['_ttl_seo_title'] ) ) {
				try {
					$mk_snap   = ttl_rp_aioseo_read( (int) $mk->ID );
					$mk_fields = ttl_rp_aioseo_diff( $mk_snap, ttl_rp_marketing_aioseo_want( $mk_meta ) );
					if ( $mk_fields ) {
						$aio_plan[ (int) $mk->ID ] = $mk_fields;
					}
				} catch ( \Throwable $e ) {
					ttl_rp_warn( 'AIOSEO read on /marketing failed: ' . $e->getMessage(), $ctx );
				}
			}
			foreach ( $targets as $id ) {
				try {
					$snap                = ttl_rp_aioseo_read( $id );
					$aio_targets[ $id ]  = $snap;
					$fields              = ttl_rp_aioseo_diff( $snap, array( 'robots_default' => false, 'robots_noindex' => true ) );
					if ( $fields ) {
						$aio_plan[ $id ] = $fields;
					}
				} catch ( \Throwable $e ) {
					$aio_targets[ $id ] = null;
					ttl_rp_warn( "AIOSEO read on post $id failed: " . $e->getMessage(), $ctx );
				}
			}
		}

		$new_backup = array(
			'version'     => 1,
			'created_gmt' => gmdate( 'Y-m-d H:i:s' ),
			'home'        => array(
				'id'           => $home_id,
				'post_content' => $applied ? null : $orig_html,
				'meta'         => $home_meta_now,
				'aioseo'       => $aio_home,
			),
			'robots'      => $ni,
			'aioseo'      => $aio_targets,
			'marketing'   => array( 'created' => null === $mk, 'id' => $mk ? (int) $mk->ID : 0 ),
			'menus'       => $menus['snapshot'],
		);
	} catch ( RuntimeException $e ) {
		ttl_rp_die( 'aborted before any write: ' . $e->getMessage() );
	}

	// ---- report ----
	ttl_rp_say( $apply ? '== apply ==' : '== dry-run: nothing will be written ==' );
	if ( $applied ) {
		ttl_rp_say( 'home: already applied (new kicker present), home is left unchanged' );
	} else {
		ttl_rp_say( 'home (post ' . $home_id . '): content ' . strlen( $orig_html ) . ' -> ' . strlen( $home_new ) . ' bytes' );
		foreach ( $home_log as $line ) {
			ttl_rp_say( '  ' . $line );
		}
	}
	ttl_rp_print_diff( 'home meta', $home_meta_diff );
	ttl_rp_say( 'marketing: ' . $mk_action . ( $mk ? ' (page ' . $mk->ID . ')' : '' ) . ( null === $mk_content ? ' [content not derivable, meta only]' : '' ) );
	if ( $mk_action !== 'unchanged' ) {
		ttl_rp_say( '  title: ' . TTL_RP_MARKETING_TITLE . ( $mk && ! $mk_title_chg ? ' (already)' : '' ) . ', status: publish, slug: marketing, no parent' );
		foreach ( $mk_log as $line ) {
			ttl_rp_say( '  ' . $line );
		}
		ttl_rp_print_diff( 'marketing meta', $mk_diff );
	}
	foreach ( $menus['ops'] as $op ) {
		ttl_rp_say( ( $apply ? '  pending: ' : '  would: ' ) . $op['desc'] );
	}
	ttl_rp_say( 'menus: primary=' . $menus['summary']['primary'] . ', footer=' . $menus['summary']['footer'] );
	foreach ( $ni_changes as $id ) {
		ttl_rp_say( "noindex post $id (" . get_post_type( $id ) . ', ' . get_the_title( $id ) . '): _ttl_robots ' . ttl_rp_show( $ni[ $id ] ) . ' -> ' . TTL_RP_NOINDEX );
	}
	ttl_rp_say( 'noindex targets: ' . count( $targets ) . ', to change: ' . count( $ni_changes ) );
	foreach ( $aio_plan as $id => $fields ) {
		ttl_rp_say( "AIOSEO post $id: " . json_encode( $fields, JSON_UNESCAPED_UNICODE ) );
	}
	$backup_state = $backup ? 'exists, kept (missing entries may be added)' : 'none, will be created';
	ttl_rp_say( 'backup option ' . TTL_RP_BACKUP_OPTION . ': ' . $backup_state );

	$summary = array(
		'home'      => $applied ? 'unchanged' : 'changed',
		'marketing' => $mk_action,
		'menus'     => 'primary:' . $menus['summary']['primary'] . ',footer:' . $menus['summary']['footer'],
		'noindexed' => count( $ni_changes ),
	);

	if ( ! $apply ) {
		ttl_rp_say( sprintf( 'summary: home=%s marketing=%s menus=%s noindexed=%d errors=0', $summary['home'], $summary['marketing'], $summary['menus'], $summary['noindexed'] ) );
		ttl_rp_say( 'DRY RUN: nothing written. Run with apply to write.' );
		return;
	}

	// ---- backup, then writes ----
	try {
		if ( ! $backup ) {
			ttl_rp_save_backup( $new_backup );
			$backup = $new_backup;
			ttl_rp_say( 'backup stored in option ' . TTL_RP_BACKUP_OPTION );
		} else {
			$added  = array();
			$merged = ttl_rp_merge_backup( $backup, $new_backup, $added );
			if ( $added ) {
				ttl_rp_save_backup( $merged );
				ttl_rp_say( 'backup kept; missing entries added: ' . implode( ', ', $added ) );
			} else {
				ttl_rp_say( 'backup exists: kept as is' );
			}
			$backup = $merged;
		}
	} catch ( RuntimeException $e ) {
		ttl_rp_die( 'backup failed, nothing written: ' . $e->getMessage() );
	}

	// Home content and meta.
	try {
		if ( ! $applied ) {
			ttl_rp_set_content( $home_id, $home_new );
			ttl_rp_say( 'home: post_content written' );
		}
		foreach ( $home_meta_diff as $key => $pair ) {
			ttl_rp_set_meta( $home_id, $key, $pair[1] );
			ttl_rp_say( "home: meta $key written and read back" );
		}
	} catch ( RuntimeException $e ) {
		ttl_rp_error( 'home: ' . $e->getMessage(), $ctx );
	}

	// /marketing.
	try {
		$mk_id = $mk ? (int) $mk->ID : 0;
		if ( 'created' === $mk_action ) {
			$new_id = wp_insert_post( wp_slash( array(
				'post_type'      => 'page',
				'post_status'    => 'publish',
				'post_name'      => 'marketing',
				'post_title'     => TTL_RP_MARKETING_TITLE,
				'post_content'   => $mk_content,
				'post_author'    => $admin_id,
				'comment_status' => 'closed',
				'ping_status'    => 'closed',
			) ), true );
			if ( is_wp_error( $new_id ) || ! $new_id ) {
				throw new RuntimeException( 'wp_insert_post: ' . ( is_wp_error( $new_id ) ? $new_id->get_error_message() : 'returned 0' ) );
			}
			$mk_id = (int) $new_id;
			ttl_rp_say( "marketing: page $mk_id created" );
			// Persist the id first, so rollback can trash it even if the checks below fail.
			$backup['marketing'] = array( 'created' => true, 'id' => $mk_id );
			try {
				ttl_rp_save_backup( $backup );
			} catch ( RuntimeException $e ) {
				throw new RuntimeException( "created page $mk_id but could not save its id to the backup option (" . $e->getMessage() . "): record the id and trash it by hand if needed" );
			}
			$created_post = get_post( $mk_id );
			if ( ! $created_post || 'marketing' !== $created_post->post_name ) {
				throw new RuntimeException( "created page $mk_id has slug '" . ( $created_post ? $created_post->post_name : '' ) . "', expected 'marketing'" );
			}
			if ( $aio_on ) {
				try {
					$f = ttl_rp_aioseo_diff( ttl_rp_aioseo_read( $mk_id ), ttl_rp_marketing_aioseo_want( $mk_meta ) );
					if ( $f ) {
						ttl_rp_aioseo_write( $mk_id, $f );
						ttl_rp_say( "  AIOSEO written on new /marketing page $mk_id" );
					}
				} catch ( \Throwable $e ) {
					ttl_rp_warn( "AIOSEO on new /marketing page $mk_id failed: " . $e->getMessage(), $ctx );
				}
			}
		} elseif ( 'updated' === $mk_action ) {
			$fields = array( 'ID' => $mk_id );
			if ( $mk_title_chg ) {
				$fields['post_title'] = TTL_RP_MARKETING_TITLE;
			}
			if ( $mk_status_chg ) {
				$fields['post_status'] = 'publish';
			}
			if ( $mk_content_chg ) {
				$fields['post_content'] = $mk_content;
			}
			$ret = wp_update_post( wp_slash( $fields ), true );
			if ( is_wp_error( $ret ) ) {
				throw new RuntimeException( 'wp_update_post: ' . $ret->get_error_message() );
			}
		}
		if ( 'unchanged' !== $mk_action ) {
			foreach ( $mk_meta as $key => $value ) {
				ttl_rp_set_meta( $mk_id, $key, $value );
			}
			$now = get_post( $mk_id );
			if ( ! $now || TTL_RP_MARKETING_TITLE !== $now->post_title || 'publish' !== $now->post_status || ( null !== $mk_content && $now->post_content !== $mk_content ) ) {
				throw new RuntimeException( "read-back mismatch on marketing page $mk_id" );
			}
			ttl_rp_say( "marketing: $mk_action and read back (page $mk_id)" );
		}
	} catch ( RuntimeException $e ) {
		ttl_rp_error( 'marketing: ' . $e->getMessage(), $ctx );
	}

	// Noindex.
	foreach ( $ni_changes as $id ) {
		try {
			ttl_rp_set_meta( $id, '_ttl_robots', TTL_RP_NOINDEX );
		} catch ( RuntimeException $e ) {
			ttl_rp_error( "noindex post $id: " . $e->getMessage(), $ctx );
		}
	}

	// AIOSEO (warnings only).
	foreach ( $aio_plan as $id => $fields ) {
		try {
			ttl_rp_aioseo_write( (int) $id, $fields );
			ttl_rp_say( "  AIOSEO written on post $id" );
		} catch ( \Throwable $e ) {
			ttl_rp_warn( "AIOSEO write on post $id failed: " . $e->getMessage(), $ctx );
		}
	}

	// Menus, then verify that nothing is left to do.
	try {
		if ( $menus['ops'] ) {
			ttl_rp_run_menu_ops( $menus['ops'], $ctx );
		}
		$after = ttl_rp_plan_menus( true );
		if ( $after['ops'] ) {
			ttl_rp_error( 'menus: ' . count( $after['ops'] ) . ' change(s) still pending after writes', $ctx );
		} else {
			ttl_rp_say( 'menus: verified (no pending changes)' );
		}
	} catch ( RuntimeException $e ) {
		ttl_rp_error( 'menus: ' . $e->getMessage(), $ctx );
	}

	$summary['errors'] = count( $ctx['errors'] );
	ttl_rp_say( sprintf( 'summary: home=%s marketing=%s menus=%s noindexed=%d errors=%d', $summary['home'], $summary['marketing'], $summary['menus'], $summary['noindexed'], $summary['errors'] ) );
	if ( $ctx['errors'] ) {
		ttl_rp_die( count( $ctx['errors'] ) . ' error(s). Fix them, or run rollback to undo the run.' );
	}
	if ( class_exists( 'WP_CLI' ) ) {
		WP_CLI::success( 'Repositioning applied.' );
	}
}

// ---- rollback ----

function ttl_rp_rollback( int $home_id, array &$ctx ): void {
	$backup = get_option( TTL_RP_BACKUP_OPTION, false );
	if ( ! is_array( $backup ) ) {
		ttl_rp_die( 'no backup in option ' . TTL_RP_BACKUP_OPTION . ': nothing to roll back' );
	}
	ttl_rp_say( '== rollback (from backup of ' . ( $backup['created_gmt'] ?? 'unknown time' ) . ' GMT) ==' );
	$hid = (int) ( $backup['home']['id'] ?? $home_id );

	// 1. Home content and meta.
	try {
		if ( isset( $backup['home']['post_content'] ) && is_string( $backup['home']['post_content'] ) ) {
			ttl_rp_set_content( $hid, $backup['home']['post_content'] );
			ttl_rp_say( 'home: post_content restored' );
		} else {
			ttl_rp_say( 'home: no original content in backup (it was already changed before the backup): content left as is' );
		}
		foreach ( TTL_RP_HOME_META_KEYS as $key ) {
			ttl_rp_set_meta( $hid, $key, $backup['home']['meta'][ $key ] ?? null );
		}
		ttl_rp_say( 'home: meta restored and read back' );
	} catch ( RuntimeException $e ) {
		ttl_rp_error( 'home: ' . $e->getMessage(), $ctx );
	}
	if ( ! empty( $backup['home']['aioseo'] ) && is_array( $backup['home']['aioseo'] ) ) {
		ttl_rp_aioseo_restore( $hid, $backup['home']['aioseo'], $ctx );
	}

	// 2. Robots values.
	$robots_done = 0;
	foreach ( (array) ( $backup['robots'] ?? array() ) as $id => $prev ) {
		try {
			ttl_rp_set_meta( (int) $id, '_ttl_robots', null === $prev ? null : (string) $prev );
			++$robots_done;
		} catch ( RuntimeException $e ) {
			ttl_rp_error( "robots post $id: " . $e->getMessage(), $ctx );
		}
	}
	ttl_rp_say( "robots: $robots_done restored" );

	// 3. AIOSEO on noindexed posts.
	foreach ( (array) ( $backup['aioseo'] ?? array() ) as $id => $snap ) {
		if ( is_array( $snap ) ) {
			ttl_rp_aioseo_restore( (int) $id, $snap, $ctx );
		}
	}

	// 4. The /marketing page: trashed, never deleted, and only when the script created it.
	$mk = $backup['marketing'] ?? array();
	if ( ! empty( $mk['created'] ) && ! empty( $mk['id'] ) ) {
		$page = get_post( (int) $mk['id'] );
		if ( ! $page ) {
			ttl_rp_say( 'marketing: page already gone' );
		} elseif ( 'trash' === $page->post_status ) {
			ttl_rp_say( 'marketing: page already in the trash' );
		} elseif ( ! wp_trash_post( (int) $mk['id'] ) ) {
			ttl_rp_error( 'marketing: could not trash page ' . $mk['id'], $ctx );
		} else {
			ttl_rp_say( 'marketing: page ' . $mk['id'] . ' trashed (not deleted)' );
		}
	} else {
		ttl_rp_say( 'marketing: page was not created by the script, left as is' );
	}

	// 5. Menus.
	ttl_rp_restore_menus( (array) ( $backup['menus'] ?? array() ), $ctx );

	// 6. Remove the backup only when everything above worked.
	if ( $ctx['errors'] ) {
		ttl_rp_error( 'rollback incomplete: backup option kept. Fix the errors above and run rollback again.', $ctx );
	} else {
		delete_option( TTL_RP_BACKUP_OPTION );
		ttl_rp_say( 'backup option ' . TTL_RP_BACKUP_OPTION . ' deleted' );
	}
	ttl_rp_say( sprintf( 'summary: rollback home=%s robots=%d errors=%d', $ctx['errors'] ? 'incomplete' : 'restored', $robots_done, count( $ctx['errors'] ) ) );
	if ( $ctx['errors'] ) {
		ttl_rp_die( count( $ctx['errors'] ) . ' error(s) during rollback.' );
	}
}

// ---- entry point ----

if ( ! defined( 'ABSPATH' ) ) {
	ttl_rp_die( 'Run with: wp eval-file /path/to/tools/content/ai-repositioning.php [dry-run|apply|rollback]' );
}
if ( $ttl_rp_bad || count( $ttl_rp_modes ) > 1 ) {
	ttl_rp_die( 'Unknown or repeated argument(s): ' . implode( ' ', array_merge( $ttl_rp_bad, $ttl_rp_modes ) ) . '. Allowed: dry-run, apply, rollback.' );
}
require_once __DIR__ . '/lib-repositioning.php';

$ttl_rp_admins = get_users( array( 'role' => 'administrator', 'number' => 1, 'orderby' => 'ID', 'order' => 'ASC', 'fields' => 'ID' ) );
if ( empty( $ttl_rp_admins ) ) {
	ttl_rp_die( 'No administrator user exists to run as.' );
}
$ttl_rp_admin_id = (int) $ttl_rp_admins[0];
wp_set_current_user( $ttl_rp_admin_id );
// The markup carries <script>, <svg> and data- attributes that kses would strip.
kses_remove_filters();
// No revision per write.
add_filter( 'wp_revisions_to_keep', '__return_zero', 999 );

$ttl_rp_home_id = (int) get_option( 'page_on_front' );
if ( 'page' !== get_option( 'show_on_front' ) || ! $ttl_rp_home_id || ! get_post( $ttl_rp_home_id ) ) {
	ttl_rp_die( 'The static front page is not set (show_on_front=page, page_on_front=home).' );
}

$ttl_rp_ctx = array( 'errors' => array(), 'warnings' => array() );
if ( 'rollback' === $ttl_rp_mode ) {
	ttl_rp_rollback( $ttl_rp_home_id, $ttl_rp_ctx );
} else {
	ttl_rp_run( 'apply' === $ttl_rp_mode, $ttl_rp_home_id, $ttl_rp_admin_id, $ttl_rp_ctx );
}
