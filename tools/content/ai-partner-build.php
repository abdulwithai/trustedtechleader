<?php
/**
 * AI agents and custom software redesign: home, about, the teardown and pricing pages, the Singer Law case study,
 * the case-study portfolio edits and the hub. Copy and structure: the build spec (COPY.md).
 *
 * Run inside the wp-cli container. Arguments are positional, because wp-cli rejects unknown --flags:
 *   wp eval-file /path/to/tools/content/ai-partner-build.php            (same as dry-run)
 *   wp eval-file /path/to/tools/content/ai-partner-build.php dry-run    report every change, write nothing
 *   wp eval-file /path/to/tools/content/ai-partner-build.php apply      back up, then write (read-back on every write)
 *   wp eval-file /path/to/tools/content/ai-partner-build.php rollback   restore from the backup option
 *
 * Inputs: redesign/{home,about,teardown,pricing,singer-law}.html and redesign/seo.json (in this folder).
 * Text transforms: lib-partner-build.php. Backup option: ttl_ai_partner_build_backup (autoload off, never overwritten).
 * The last line is the summary. The exit code is non-zero when there are errors. See README.md.
 *
 * @package ttl-content
 */

const TTL_PB_BACKUP_OPTION = 'ttl_ai_partner_build_backup';
const TTL_PB_HOME_ID       = 7;
const TTL_PB_ABOUT_ID      = 8;
const TTL_PB_HUB_ID        = 11;
const TTL_PB_BASE_URL      = 'https://trustedtechleader.com';
const TTL_PB_SINGER_TITLE  = 'Singer Law LLC: AI-assisted intake with a human approval queue';
const TTL_PB_SINGER_SOURCE = '/case-studies/wellness-training-platform-apps-cms-ai/';

// ---- arguments (wp eval-file puts trailing words in $args) ----
$ttl_pb_args  = isset( $args ) && is_array( $args ) ? $args : array();
$ttl_pb_modes = array();
$ttl_pb_bad   = array();
foreach ( $ttl_pb_args as $ttl_pb_a ) {
	if ( ! is_string( $ttl_pb_a ) ) {
		continue;
	}
	if ( in_array( $ttl_pb_a, array( 'dry-run', 'apply', 'rollback' ), true ) ) {
		$ttl_pb_modes[] = $ttl_pb_a;
	} else {
		$ttl_pb_bad[] = $ttl_pb_a;
	}
}
$ttl_pb_mode = $ttl_pb_modes ? $ttl_pb_modes[0] : 'dry-run';

// ---- output and errors ----

function ttl_pb_say( string $msg ): void {
	if ( class_exists( 'WP_CLI' ) ) {
		WP_CLI::log( $msg );
	} else {
		echo $msg . "\n";
	}
}

function ttl_pb_error( string $msg, array &$ctx ): void {
	$ctx['errors'][] = $msg;
	ttl_pb_say( 'ERROR: ' . $msg );
}

function ttl_pb_warn( string $msg, array &$ctx ): void {
	$ctx['warnings'][] = $msg;
	ttl_pb_say( 'WARNING: ' . $msg );
}

/** Fatal: stops with a non-zero exit code. */
function ttl_pb_die( string $msg ): void {
	ttl_pb_say( 'ERROR: ' . $msg );
	if ( class_exists( 'WP_CLI' ) ) {
		WP_CLI::halt( 1 );
	}
	exit( 1 );
}

/** Last line of every run, then the exit code. */
function ttl_pb_finish( string $summary, int $errors ): void {
	ttl_pb_say( $summary );
	if ( $errors > 0 ) {
		if ( class_exists( 'WP_CLI' ) ) {
			WP_CLI::halt( 1 );
		}
		exit( 1 );
	}
}

// ---- post meta and content (each write is read back) ----

function ttl_pb_meta_value( int $post_id, string $key ): ?string {
	if ( ! metadata_exists( 'post', $post_id, $key ) ) {
		return null;
	}
	return (string) get_post_meta( $post_id, $key, true );
}

/** @throws RuntimeException When the stored value does not match after the write. */
function ttl_pb_set_meta( int $post_id, string $key, ?string $value ): void {
	if ( null === $value ) {
		delete_post_meta( $post_id, $key );
	} else {
		update_post_meta( $post_id, $key, wp_slash( $value ) );
	}
	if ( ttl_pb_meta_value( $post_id, $key ) !== $value ) {
		throw new RuntimeException( "read-back mismatch: post $post_id $key" );
	}
}

/** @throws RuntimeException When wp_update_post fails or the stored content differs. */
function ttl_pb_set_content( int $post_id, string $content ): void {
	$ret = wp_update_post( wp_slash( array( 'ID' => $post_id, 'post_content' => $content ) ), true );
	if ( is_wp_error( $ret ) ) {
		throw new RuntimeException( 'wp_update_post: ' . $ret->get_error_message() );
	}
	$now = get_post( $post_id );
	if ( ! $now || $now->post_content !== $content ) {
		throw new RuntimeException( "read-back mismatch: post $post_id post_content" );
	}
}

/** Finds the one live post with this slug (any status except trash). Trash is an error. */
function ttl_pb_find( string $type, string $slug, array &$ctx ): array {
	$live = get_posts( array( 'post_type' => $type, 'name' => $slug, 'post_status' => 'any', 'numberposts' => -1, 'suppress_filters' => true ) );
	$bin  = get_posts( array( 'post_type' => $type, 'name' => $slug, 'post_status' => 'trash', 'numberposts' => -1, 'suppress_filters' => true ) );
	if ( count( $live ) > 1 ) {
		ttl_pb_error( "$type '$slug': " . count( $live ) . ' posts share this slug', $ctx );
		return array( 'post' => null, 'ok' => false );
	}
	if ( ! $live && $bin ) {
		ttl_pb_error( "$type '$slug' is in the trash: restore or clear it first", $ctx );
		return array( 'post' => null, 'ok' => false );
	}
	return array( 'post' => $live ? $live[0] : null, 'ok' => true );
}

// ---- backup ----

/** @throws RuntimeException When the stored backup does not read back the same. */
function ttl_pb_save_backup( array $backup ): void {
	update_option( TTL_PB_BACKUP_OPTION, $backup, false );
	if ( get_option( TTL_PB_BACKUP_OPTION ) !== $backup ) {
		throw new RuntimeException( 'backup read-back mismatch' );
	}
}

/**
 * Adds the entries the stored backup lacks. Existing entries are never changed.
 *
 * @return array{0: array, 1: string[]} The merged backup and the names added.
 */
function ttl_pb_merge_backup( array $old, array $new ): array {
	return ttl_pb_merge_backup_into( $old, $new );
}

// ---- AIOSEO (guarded; untested locally) ----

function ttl_pb_aio_available(): bool {
	return class_exists( '\AIOSEO\Plugin\Common\Models\Post' );
}

/** @throws \Throwable When AIOSEO cannot load the post. */
function ttl_pb_aio_read( int $post_id ): array {
	$p = \AIOSEO\Plugin\Common\Models\Post::getPost( $post_id );
	return array(
		'title'          => (string) ( $p->title ?? '' ),
		'description'    => (string) ( $p->description ?? '' ),
		'robots_default' => (bool) ( $p->robots_default ?? true ),
		'robots_noindex' => (bool) ( $p->robots_noindex ?? false ),
	);
}

/** @throws \Throwable When the write or the read-back fails. */
function ttl_pb_aio_write( int $post_id, array $fields ): void {
	$p = \AIOSEO\Plugin\Common\Models\Post::getPost( $post_id );
	foreach ( $fields as $key => $value ) {
		$p->$key = $value;
	}
	$p->save();
	$back = ttl_pb_aio_read( $post_id );
	foreach ( $fields as $key => $value ) {
		if ( $back[ $key ] !== $value ) {
			throw new \RuntimeException( "AIOSEO read-back mismatch on $key" );
		}
	}
}

/**
 * Plans AIOSEO fields for an existing post: the fields of $want that differ from the live values.
 * A read failure is a warning, not an error: the SEO meta is still written.
 */
function ttl_pb_aio_plan( array &$op, array $want, array &$ctx ): void {
	if ( $op['create'] ) {
		// New post: every field is written after the insert.
		$op['aio'] = $want;
		return;
	}
	if ( ! ttl_pb_aio_available() ) {
		return;
	}
	try {
		$snap = ttl_pb_aio_read( $op['id'] );
	} catch ( \Throwable $e ) {
		ttl_pb_warn( "AIOSEO read on {$op['label']} failed: " . $e->getMessage(), $ctx );
		return;
	}
	$fields = array();
	foreach ( $want as $key => $value ) {
		if ( ( $snap[ $key ] ?? null ) !== $value ) {
			$fields[ $key ] = $value;
		}
	}
	if ( $fields ) {
		$op['aio']        = $fields;
		$op['aio_before'] = $snap;
	}
}

/** Writes planned AIOSEO fields. Failure is a warning. */
function ttl_pb_aio_apply( array $op, array &$ctx ): void {
	if ( empty( $op['aio'] ) ) {
		return;
	}
	if ( ! ttl_pb_aio_available() ) {
		ttl_pb_warn( "AIOSEO not active: {$op['label']} AIOSEO fields skipped", $ctx );
		return;
	}
	try {
		ttl_pb_aio_write( $op['id'], $op['aio'] );
		ttl_pb_say( "  {$op['label']}: AIOSEO fields written and read back" );
	} catch ( \Throwable $e ) {
		ttl_pb_warn( "AIOSEO write on {$op['label']} failed: " . $e->getMessage(), $ctx );
	}
}

// ---- planning ----

/** A plan entry for an existing post, or a new one when $create is true. */
function ttl_pb_new_op( int $id, string $type, string $slug, string $label, bool $create ): array {
	return array(
		'id'             => $id,
		'type'           => $type,
		'slug'           => $slug,
		'label'          => $label,
		'create'         => $create,
		'content'        => null,
		'content_before' => null,
		'meta'           => array(),
		'meta_before'    => array(),
		'aio'            => array(),
		'aio_before'     => null,
		'title'          => '',
		'status'         => 'publish',
	);
}

/** Adds the meta keys whose live value differs from $want. */
function ttl_pb_want_meta( array &$op, array $want ): void {
	foreach ( $want as $key => $value ) {
		if ( null === $value ) {
			// No value to write (for example no home head meta to copy): the key is left alone.
			continue;
		}
		$now = $op['create'] ? null : ttl_pb_meta_value( $op['id'], $key );
		if ( $op['create'] || $now !== $value ) {
			$op['meta'][ $key ]        = $value;
			$op['meta_before'][ $key ] = $now;
		}
	}
}

function ttl_pb_op_changed( array $op ): bool {
	return null !== $op['content'] || ! empty( $op['meta'] ) || ! empty( $op['aio'] );
}

/** Reads a redesign page body (wrapped in one wp:html block). Missing or bad body is an error. */
function ttl_pb_load_body( string $name, array &$ctx ): ?string {
	$path = __DIR__ . '/redesign/' . $name . '.html';
	if ( ! is_file( $path ) ) {
		ttl_pb_error( "redesign/$name.html is missing (the copy agent has not written it yet)", $ctx );
		return null;
	}
	$body = ttl_pb_ensure_wrapped( (string) file_get_contents( $path ) );
	try {
		ttl_pb_check_body( $body, "redesign/$name.html" );
	} catch ( RuntimeException $e ) {
		ttl_pb_error( $e->getMessage(), $ctx );
		return null;
	}
	return $body;
}

/** SEO title and description for one key of redesign/seo.json. */
function ttl_pb_seo_for( array $seo, string $key, array &$ctx ): ?array {
	$e = $seo[ $key ] ?? null;
	if ( ! is_array( $e ) || ! isset( $e['title'], $e['description'] ) || '' === trim( (string) $e['title'] ) ) {
		ttl_pb_error( "redesign/seo.json: no title and description for \"$key\"", $ctx );
		return null;
	}
	return array( 'title' => (string) $e['title'], 'description' => (string) $e['description'] );
}

/**
 * Head meta for a new or updated page: the home page's list with this page's title, description and og:url.
 * Null when there is no home list to copy.
 */
function ttl_pb_head_for_page( ?string $base, string $title, string $desc, string $url ): ?string {
	if ( null === $base || '' === $base ) {
		return null;
	}
	return ttl_pb_head_set( $base, ttl_pb_head_map( $title, $desc, $url ) );
}

/** Builds the plan for every write. Nothing is written here. */
function ttl_pb_plan( array &$ctx ): array {
	$plan = array( 'ops' => array(), 'status' => array(), 'cases' => array( 'change' => 0, 'ok' => 0 ), 'noindexed' => 0 );
	if ( ! ttl_pb_aio_available() ) {
		ttl_pb_say( 'AIOSEO not active: AIOSEO fields skipped (SEO meta only)' );
	}
	$seo = array();
	$seo_path = __DIR__ . '/redesign/seo.json';
	if ( ! is_file( $seo_path ) ) {
		ttl_pb_error( 'redesign/seo.json is missing (the copy agent has not written it yet)', $ctx );
	} else {
		$seo = json_decode( (string) file_get_contents( $seo_path ), true );
		if ( ! is_array( $seo ) ) {
			ttl_pb_error( 'redesign/seo.json does not decode to an object', $ctx );
			$seo = array();
		}
	}

	// Home and About: body and SEO meta, same post.
	$home_head = null;
	foreach ( array( 'home' => TTL_PB_HOME_ID, 'about' => TTL_PB_ABOUT_ID ) as $key => $id ) {
		$post = get_post( $id );
		if ( ! $post || 'page' !== $post->post_type || $key !== $post->post_name ) {
			ttl_pb_error( "$key: page $id not found, or its slug is not \"$key\"", $ctx );
			$plan['status'][ $key ] = 'missing';
			continue;
		}
		$body = ttl_pb_load_body( $key, $ctx );
		$s    = ttl_pb_seo_for( $seo, $key, $ctx );
		if ( null === $body || null === $s ) {
			$plan['status'][ $key ] = 'missing';
			continue;
		}
		$op          = ttl_pb_new_op( $id, 'page', $post->post_name, "$key (ID $id)", false );
		$op['title'] = $post->post_title;
		if ( $post->post_content !== $body ) {
			$op['content']        = $body;
			$op['content_before'] = $post->post_content;
		}
		ttl_pb_want_meta( $op, array( '_ttl_seo_title' => $s['title'], '_ttl_seo_description' => $s['description'] ) );
		ttl_pb_aio_plan( $op, array( 'title' => $s['title'], 'description' => $s['description'] ), $ctx );
		$head_now = (string) ttl_pb_meta_value( $id, '_ttl_head_meta' );
		if ( '' !== $head_now ) {
			try {
				$head_new = ttl_pb_head_set( $head_now, ttl_pb_head_map( $s['title'], $s['description'] ) );
				ttl_pb_want_meta( $op, array( '_ttl_head_meta' => $head_new ) );
				if ( 'home' === $key ) {
					$home_head = $head_new;
				}
			} catch ( RuntimeException $e ) {
				ttl_pb_error( "$key head meta: " . $e->getMessage(), $ctx );
			}
		}
		$plan['ops'][]          = $op;
		$plan['status'][ $key ] = ttl_pb_op_changed( $op ) ? 'change' : 'ok';
	}

	// Teardown and pricing: created when absent; updated to the spec when present.
	$new_pages = array(
		'teardown' => array( 'title' => 'Workflow & AI Teardown', 'seo' => 'teardown' ),
		'pricing'  => array( 'title' => 'Pricing', 'seo' => 'pricing' ),
	);
	foreach ( $new_pages as $slug => $cfg ) {
		$found = ttl_pb_find( 'page', $slug, $ctx );
		$s     = ttl_pb_seo_for( $seo, $cfg['seo'], $ctx );
		$body  = ttl_pb_load_body( $slug, $ctx );
		if ( ! $found['ok'] || null === $s || null === $body ) {
			$plan['status'][ $slug ] = 'missing';
			continue;
		}
		$meta = array(
			'_ttl_seo_title'       => $s['title'],
			'_ttl_seo_description' => $s['description'],
			'_ttl_canonical'       => TTL_PB_BASE_URL . "/$slug/",
			'_ttl_robots'          => '',
			'_ttl_shell'           => 'default',
			'_ttl_source_path'     => '/',
			'_ttl_head_meta'       => ttl_pb_head_for_page( $home_head ?? ttl_pb_meta_value( TTL_PB_HOME_ID, '_ttl_head_meta' ), $s['title'], $s['description'], TTL_PB_BASE_URL . "/$slug/" ),
		);
		if ( $found['post'] ) {
			$post        = $found['post'];
			$op          = ttl_pb_new_op( (int) $post->ID, 'page', $slug, "$slug (ID {$post->ID})", false );
			$op['title'] = $post->post_title;
			if ( $post->post_content !== $body ) {
				$op['content']        = $body;
				$op['content_before'] = $post->post_content;
			}
		} else {
			$op          = ttl_pb_new_op( 0, 'page', $slug, "$slug (new page)", true );
			$op['title'] = $cfg['title'];
			$op['content'] = $body;
		}
		ttl_pb_want_meta( $op, $meta );
		ttl_pb_aio_plan( $op, array( 'title' => $s['title'], 'description' => $s['description'] ), $ctx );
		$plan['ops'][]           = $op;
		$plan['status'][ $slug ] = $op['create'] ? 'create' : ( ttl_pb_op_changed( $op ) ? 'change' : 'ok' );
	}

	// Singer Law case study: created when absent.
	$singer_slug = TTL_PB_SINGER_SLUG;
	$found       = ttl_pb_find( 'case_study', $singer_slug, $ctx );
	$body        = ttl_pb_load_body( 'singer-law', $ctx );
	$s           = ttl_pb_seo_for( $seo, 'singer-law', $ctx );
	if ( ! $found['ok'] || null === $body || null === $s ) {
		$plan['status']['singer'] = 'missing';
	} else {
		$meta = array(
			'_ttl_seo_title'       => $s['title'],
			'_ttl_seo_description' => $s['description'],
			'_ttl_canonical'       => TTL_PB_BASE_URL . '/case-studies/' . $singer_slug . '/',
			'_ttl_robots'          => '',
			'_ttl_shell'           => 'default',
			'_ttl_source_path'     => TTL_PB_SINGER_SOURCE,
			'_ttl_head_meta'       => ttl_pb_head_for_page( $home_head ?? ttl_pb_meta_value( TTL_PB_HOME_ID, '_ttl_head_meta' ), $s['title'], $s['description'], TTL_PB_BASE_URL . '/case-studies/' . $singer_slug . '/' ),
		);
		if ( $found['post'] ) {
			$post        = $found['post'];
			$op          = ttl_pb_new_op( (int) $post->ID, 'case_study', $singer_slug, "singer (ID {$post->ID})", false );
			$op['title'] = $post->post_title;
			if ( $post->post_content !== $body ) {
				$op['content']        = $body;
				$op['content_before'] = $post->post_content;
			}
		} else {
			$op            = ttl_pb_new_op( 0, 'case_study', $singer_slug, 'singer (new case study)', true );
			$op['title']   = TTL_PB_SINGER_TITLE;
			$op['content'] = $body;
		}
		ttl_pb_want_meta( $op, $meta );
		ttl_pb_aio_plan( $op, array( 'title' => $s['title'], 'description' => $s['description'] ), $ctx );
		$plan['ops'][]            = $op;
		$plan['status']['singer'] = $op['create'] ? 'create' : ( ttl_pb_op_changed( $op ) ? 'change' : 'ok' );
	}

	// Case studies: 18 kept builds get the string edits; 8 review builds get noindex, stay published.
	$kept   = ttl_pb_kept();
	$posts  = array();
	foreach ( array_merge( $kept, TTL_PB_REVIEW ) as $slug ) {
		$found = ttl_pb_find( 'case_study', $slug, $ctx );
		if ( ! $found['ok'] || ! $found['post'] ) {
			if ( $found['ok'] ) {
				ttl_pb_error( "case_study '$slug' not found", $ctx );
			}
			continue;
		}
		$posts[ $slug ] = $found['post'];
	}
	$h1s = array();
	foreach ( $kept as $slug ) {
		if ( isset( $posts[ $slug ] ) ) {
			$h1 = ttl_pb_h1( $posts[ $slug ]->post_content );
			if ( null === $h1 || '' === $h1 ) {
				ttl_pb_error( "case_study '$slug': no h1 found for pager titles", $ctx );
			} else {
				$h1s[ $slug ] = $h1;
			}
		}
	}
	foreach ( $kept as $slug ) {
		if ( ! isset( $posts[ $slug ] ) ) {
			continue;
		}
		$post = $posts[ $slug ];
		$op   = ttl_pb_new_op( (int) $post->ID, 'case_study', $slug, "case $slug (ID {$post->ID})", false );
		$op['title'] = $post->post_title;
		if ( ttl_pb_case_is_applied( $post->post_content, $slug ) ) {
			$plan['cases']['ok']++;
			continue;
		}
		$log = array();
		ttl_pb_say( "case $slug:" );
		try {
			$new = ttl_pb_transform_case( $post->post_content, $slug, $h1s, $log );
			$op['content']        = $new;
			$op['content_before'] = $post->post_content;
			$plan['cases']['change']++;
		} catch ( RuntimeException $e ) {
			ttl_pb_error( "case $slug: " . $e->getMessage(), $ctx );
		}
		foreach ( $log as $line ) {
			ttl_pb_say( $line );
		}
		if ( null !== $op['content'] ) {
			$plan['ops'][] = $op;
		}
	}
	foreach ( TTL_PB_REVIEW as $slug ) {
		if ( ! isset( $posts[ $slug ] ) ) {
			continue;
		}
		$post = $posts[ $slug ];
		if ( 'publish' !== $post->post_status ) {
			ttl_pb_warn( "review build '$slug' is {$post->post_status}, not published: left as it is", $ctx );
		}
		$op = ttl_pb_new_op( (int) $post->ID, 'case_study', $slug, "review $slug (ID {$post->ID})", false );
		ttl_pb_want_meta( $op, array( '_ttl_robots' => TTL_PB_NOINDEX ) );
		ttl_pb_aio_plan( $op, array( 'robots_default' => false, 'robots_noindex' => true ), $ctx );
		$plan['noindexed']++;
		if ( ttl_pb_op_changed( $op ) ) {
			$plan['ops'][] = $op;
		}
	}

	// Hub: the card list, filter chips, count and copy; SEO from seo.json "hub".
	$hub_found = get_post( TTL_PB_HUB_ID );
	if ( ! $hub_found || 'page' !== $hub_found->post_type || 'case-studies' !== $hub_found->post_name ) {
		ttl_pb_error( 'hub: page ID ' . TTL_PB_HUB_ID . " is not the case-studies page", $ctx );
		$plan['status']['hub'] = 'missing';
	} else {
		$s  = ttl_pb_seo_for( $seo, 'hub', $ctx );
		$op = ttl_pb_new_op( TTL_PB_HUB_ID, 'page', 'case-studies', 'hub (ID ' . TTL_PB_HUB_ID . ')', false );
		$op['title'] = $hub_found->post_title;
		if ( null !== $s ) {
			ttl_pb_want_meta( $op, array( '_ttl_seo_title' => $s['title'], '_ttl_seo_description' => $s['description'] ) );
			ttl_pb_aio_plan( $op, array( 'title' => $s['title'], 'description' => $s['description'] ), $ctx );
			$hub_head = (string) ttl_pb_meta_value( TTL_PB_HUB_ID, '_ttl_head_meta' );
			if ( '' !== $hub_head ) {
				try {
					ttl_pb_want_meta( $op, array( '_ttl_head_meta' => ttl_pb_head_set( $hub_head, ttl_pb_head_map( $s['title'], $s['description'] ) ) ) );
				} catch ( RuntimeException $e ) {
					ttl_pb_error( 'hub head meta: ' . $e->getMessage(), $ctx );
				}
			}
		}
		if ( ttl_pb_hub_is_applied( $hub_found->post_content ) ) {
			ttl_pb_say( 'hub: cards and copy already changed' );
		} else {
			$log = array();
			ttl_pb_say( 'hub:' );
			try {
				$op['content']        = ttl_pb_transform_hub( $hub_found->post_content, $log );
				$op['content_before'] = $hub_found->post_content;
			} catch ( RuntimeException $e ) {
				ttl_pb_error( 'hub: ' . $e->getMessage(), $ctx );
			}
			foreach ( $log as $line ) {
				ttl_pb_say( $line );
			}
		}
		$plan['ops'][]         = $op;
		$plan['status']['hub'] = ttl_pb_op_changed( $op ) ? 'change' : 'ok';
	}

	$plan['menus'] = ttl_pb_plan_menus( $ctx );
	return $plan;
}

// ---- menus (theme fallback lists, ttl_primary_fallback and ttl_footer_fallback) ----

/** Menu item as plain data, enough to recreate it. */
function ttl_pb_nav_snapshot( object $it ): array {
	return array(
		'id'          => (int) $it->ID,
		'title'       => (string) $it->title,
		'url'         => (string) $it->url,
		'type'        => (string) $it->type,
		'object'      => (string) $it->object,
		'object_id'   => (int) $it->object_id,
		'parent'      => (int) $it->menu_item_parent,
		'position'    => (int) $it->menu_order,
		'classes'     => array_values( array_filter( array_map( 'strval', (array) ( $it->classes ?? array() ) ), 'strlen' ) ),
		'attr_title'  => (string) ( $it->attr_title ?? '' ),
		'target'      => (string) ( $it->target ?? '' ),
		'xfn'         => (string) ( $it->xfn ?? '' ),
		'description' => (string) ( $it->description ?? '' ),
	);
}

/** Arguments for wp_update_nav_menu_item from a snapshot. */
function ttl_pb_nav_args( array $s, array $over = array() ): array {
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

/** Items of one menu as objects (any status). */
function ttl_pb_menu_items( int $mid ): array {
	$items = wp_get_nav_menu_items( $mid, array( 'post_status' => 'any' ) );
	return is_array( $items ) ? $items : array();
}

/**
 * Plans both menu locations against the theme fallback lists. Read only.
 * A location with no menu assigned uses the fallback in code and is left alone.
 */
function ttl_pb_plan_menus( array &$ctx ): array {
	$out = array( 'summary' => array( 'primary' => 'fallback', 'footer' => 'fallback' ), 'plans' => array() );
	if ( ! function_exists( 'ttl_primary_fallback' ) || ! function_exists( 'ttl_footer_fallback' ) ) {
		ttl_pb_error( 'theme fallback menus not loaded (ttl_primary_fallback, ttl_footer_fallback)', $ctx );
		return $out;
	}
	$fallbacks  = array( 'primary' => ttl_primary_fallback(), 'footer' => ttl_footer_fallback() );
	$locations  = get_nav_menu_locations();
	$unassigned = array();
	foreach ( $fallbacks as $loc => $fb ) {
		$mid = isset( $locations[ $loc ] ) ? (int) $locations[ $loc ] : 0;
		if ( ! $mid || ! wp_get_nav_menu_object( $mid ) ) {
			$unassigned[] = $loc;
			continue;
		}
		$snaps   = array_map( 'ttl_pb_nav_snapshot', ttl_pb_menu_items( $mid ) );
		$desired = ttl_pb_menu_desired( $fb );
		if ( ttl_pb_menu_same( $snaps, $desired ) ) {
			$out['summary'][ $loc ] = 'ok';
			continue;
		}
		$out['summary'][ $loc ] = 'change';
		$out['plans'][ $loc ]   = array( 'menu_id' => $mid, 'items' => $snaps, 'desired' => $desired );
		ttl_pb_say( "menus $loc: " . count( $snaps ) . ' item(s) now; will be replaced by the ' . count( $desired ) . ' top-level theme fallback item(s)' );
	}
	if ( 2 === count( $unassigned ) ) {
		ttl_pb_say( 'menus: fallback in use, nothing to change' );
	} else {
		foreach ( $unassigned as $loc ) {
			ttl_pb_say( "menus $loc: no menu assigned, fallback in use, nothing to change" );
		}
	}
	return $out;
}

/** One custom menu item. Returns its new ID. */
function ttl_pb_menu_add( int $mid, array $n, int $parent, int $pos ): int {
	$r = wp_update_nav_menu_item( $mid, 0, array(
		'menu-item-type'       => 'custom',
		'menu-item-object'     => 'custom',
		'menu-item-object-id'  => 0,
		'menu-item-title'      => $n['label'],
		'menu-item-url'        => $n['href'],
		'menu-item-classes'    => implode( ' ', $n['classes'] ),
		'menu-item-attr-title' => $n['attr'],
		'menu-item-parent-id'  => $parent,
		'menu-item-position'   => $pos,
		'menu-item-status'     => 'publish',
	) );
	if ( is_wp_error( $r ) || ! $r ) {
		throw new RuntimeException( 'wp_update_nav_menu_item: ' . ( is_wp_error( $r ) ? $r->get_error_message() : 'returned 0' ) );
	}
	return (int) $r;
}

/** Deletes every item of the menu. @throws RuntimeException */
function ttl_pb_menu_clear( int $mid ): void {
	foreach ( ttl_pb_menu_items( $mid ) as $it ) {
		if ( ! wp_delete_post( (int) $it->ID, true ) || get_post( (int) $it->ID ) ) {
			throw new RuntimeException( 'could not delete nav item ' . $it->ID );
		}
	}
}

/** Builds a menu from the desired tree (top-level items, then their children). */
function ttl_pb_menu_build( int $mid, array $tree ): void {
	foreach ( $tree as $i => $top ) {
		$id = ttl_pb_menu_add( $mid, $top, 0, $i + 1 );
		foreach ( $top['children'] as $j => $c ) {
			ttl_pb_menu_add( $mid, $c, $id, $j + 1 );
		}
	}
}

/** Recreates the original items from their snapshots (top-level first, then children with new parent IDs). */
function ttl_pb_menu_restore( int $mid, array $snaps ): int {
	$tops = array_values( array_filter( $snaps, static fn( $s ) => 0 === (int) $s['parent'] ) );
	usort( $tops, static fn( $a, $b ) => (int) $a['position'] <=> (int) $b['position'] );
	$count = 0;
	foreach ( $tops as $t ) {
		$r = wp_update_nav_menu_item( $mid, 0, ttl_pb_nav_args( $t, array( 'menu-item-parent-id' => 0 ) ) );
		if ( is_wp_error( $r ) || ! $r ) {
			throw new RuntimeException( "could not restore '" . $t['title'] . "'" );
		}
		$count++;
		foreach ( $snaps as $c ) {
			if ( (int) $c['parent'] !== (int) $t['id'] ) {
				continue;
			}
			$rc = wp_update_nav_menu_item( $mid, 0, ttl_pb_nav_args( $c, array( 'menu-item-parent-id' => (int) $r ) ) );
			if ( is_wp_error( $rc ) || ! $rc ) {
				throw new RuntimeException( "could not restore child '" . $c['title'] . "'" );
			}
			$count++;
		}
	}
	return $count;
}

/** Apply: clear each planned menu, build the theme fallback items, read back. Original items are in the backup. */
function ttl_pb_apply_menus( array $plans, array &$ctx ): int {
	$done = 0;
	foreach ( $plans as $loc => $p ) {
		try {
			ttl_pb_menu_clear( (int) $p['menu_id'] );
			ttl_pb_menu_build( (int) $p['menu_id'], $p['desired'] );
			$after = array_map( 'ttl_pb_nav_snapshot', ttl_pb_menu_items( (int) $p['menu_id'] ) );
			if ( ! ttl_pb_menu_same( $after, $p['desired'] ) ) {
				throw new RuntimeException( 'read-back does not match the theme fallback' );
			}
			ttl_pb_say( "  menus $loc: rebuilt from the theme fallback and read back" );
			$done++;
		} catch ( RuntimeException $e ) {
			ttl_pb_error( "menus $loc: " . $e->getMessage() . ' (original items are in the backup)', $ctx );
		}
	}
	return $done;
}

/** Rollback: clear each backed-up menu and recreate its original items. */
function ttl_pb_restore_menus( array $menus, array &$ctx ): void {
	foreach ( $menus as $loc => $m ) {
		$mid = (int) ( $m['menu_id'] ?? 0 );
		if ( ! $mid || ! wp_get_nav_menu_object( $mid ) ) {
			ttl_pb_error( "menu for $loc (id $mid) no longer exists: cannot restore", $ctx );
			continue;
		}
		try {
			ttl_pb_menu_clear( $mid );
			$n = ttl_pb_menu_restore( $mid, (array) ( $m['items'] ?? array() ) );
			ttl_pb_say( "  menus $loc: original items restored ($n)" );
		} catch ( RuntimeException $e ) {
			ttl_pb_error( "menus $loc: " . $e->getMessage(), $ctx );
		}
	}
}

// ---- apply ----

/** Writes the plan. Backup first; every write is read back; errors are collected and reported at the end. */
function ttl_pb_apply( array $plan, int $admin_id, array &$ctx ): array {
	$written = 0;
	$new     = array( 'posts' => array(), 'created' => array() );
	foreach ( (array) ( $plan['menus']['plans'] ?? array() ) as $loc => $p ) {
		$new['menus'][ $loc ] = array( 'menu_id' => (int) $p['menu_id'], 'items' => $p['items'] );
	}
	foreach ( $plan['ops'] as $op ) {
		if ( $op['create'] ) {
			continue;
		}
		$entry = array(
			'content' => null !== $op['content'] ? $op['content_before'] : null,
			'meta'    => $op['meta_before'],
			'aioseo'  => $op['aio_before'],
		);
		$new['posts'][ $op['id'] ] = $entry;
	}
	try {
		$old             = get_option( TTL_PB_BACKUP_OPTION );
		list( $merged, $added ) = ttl_pb_merge_backup( is_array( $old ) ? $old : array( 'posts' => array(), 'created' => array() ), $new );
		ttl_pb_save_backup( $merged );
		ttl_pb_say( 'backup: option ' . TTL_PB_BACKUP_OPTION . ' saved, ' . strlen( serialize( $merged ) ) . ' bytes' . ( $added ? ' (added ' . implode( ', ', $added ) . ')' : ' (nothing new to add)' ) );
	} catch ( RuntimeException $e ) {
		ttl_pb_die( 'backup failed, nothing written: ' . $e->getMessage() );
	}

	foreach ( $plan['ops'] as $op ) {
		try {
			if ( $op['create'] ) {
				$insert = array(
					'post_type'      => $op['type'],
					'post_status'    => $op['status'],
					'post_name'      => $op['slug'],
					'post_title'     => $op['title'],
					'post_content'   => $op['content'],
					'post_author'    => $admin_id,
					'post_parent'    => 0,
					'comment_status' => 'closed',
					'ping_status'    => 'closed',
				);
				$id = wp_insert_post( wp_slash( $insert ), true );
				if ( is_wp_error( $id ) || ! $id ) {
					throw new RuntimeException( 'wp_insert_post: ' . ( is_wp_error( $id ) ? $id->get_error_message() : 'returned 0' ) );
				}
				$op['id'] = (int) $id;
				ttl_pb_say( "  {$op['label']}: created" );
				// Persist the id before the rest, so rollback can trash it even if a later check fails.
				$cur = get_option( TTL_PB_BACKUP_OPTION );
				list( $merged, ) = ttl_pb_merge_backup( is_array( $cur ) ? $cur : array( 'posts' => array(), 'created' => array() ), array( 'created' => array( $op['id'] ) ) );
				ttl_pb_save_backup( $merged );
				$written++;
				$now = get_post( $op['id'] );
				if ( ! $now || $now->post_content !== $op['content'] ) {
					throw new RuntimeException( "read-back mismatch: post {$op['id']} post_content" );
				}
			} elseif ( null !== $op['content'] ) {
				ttl_pb_set_content( $op['id'], $op['content'] );
				ttl_pb_say( "  {$op['label']}: post_content written and read back" );
				$written++;
			}
			foreach ( $op['meta'] as $key => $value ) {
				ttl_pb_set_meta( $op['id'], $key, $value );
				ttl_pb_say( "  {$op['label']}: $key written and read back" );
				$written++;
			}
			ttl_pb_aio_apply( $op, $ctx );
		} catch ( RuntimeException $e ) {
			ttl_pb_error( "{$op['label']}: " . $e->getMessage(), $ctx );
		}
	}
	$written += ttl_pb_apply_menus( $plan['menus']['plans'] ?? array(), $ctx );
	return array( 'written' => $written );
}

// ---- rollback ----

function ttl_pb_rollback( array &$ctx ): void {
	$backup = get_option( TTL_PB_BACKUP_OPTION );
	if ( ! is_array( $backup ) ) {
		ttl_pb_die( 'no backup in option ' . TTL_PB_BACKUP_OPTION . ': nothing to roll back' );
	}
	$restored = 0;
	foreach ( (array) ( $backup['posts'] ?? array() ) as $id => $entry ) {
		$id = (int) $id;
		try {
			if ( ! get_post( $id ) ) {
				ttl_pb_error( "post $id no longer exists", $ctx );
				continue;
			}
			if ( null !== ( $entry['content'] ?? null ) ) {
				ttl_pb_set_content( $id, $entry['content'] );
			}
			foreach ( (array) ( $entry['meta'] ?? array() ) as $key => $value ) {
				ttl_pb_set_meta( $id, (string) $key, $value );
			}
			if ( is_array( $entry['aioseo'] ?? null ) && ttl_pb_aio_available() ) {
				ttl_pb_aio_write( $id, array(
					'title'          => (string) ( $entry['aioseo']['title'] ?? '' ),
					'description'    => (string) ( $entry['aioseo']['description'] ?? '' ),
					'robots_default' => (bool) ( $entry['aioseo']['robots_default'] ?? true ),
					'robots_noindex' => (bool) ( $entry['aioseo']['robots_noindex'] ?? false ),
				) );
			}
			$restored++;
			ttl_pb_say( "restored post $id" );
		} catch ( \Throwable $e ) {
			ttl_pb_error( "restore post $id: " . $e->getMessage(), $ctx );
		}
	}
	ttl_pb_restore_menus( (array) ( $backup['menus'] ?? array() ), $ctx );

	// Created posts are trashed, never deleted.
	foreach ( (array) ( $backup['created'] ?? array() ) as $id ) {
		$p = get_post( (int) $id );
		if ( ! $p ) {
			ttl_pb_say( "created post $id already gone" );
		} elseif ( 'trash' === $p->post_status ) {
			ttl_pb_say( "created post $id already in the trash" );
		} elseif ( ! wp_trash_post( (int) $id ) ) {
			ttl_pb_error( "could not trash created post $id", $ctx );
		} else {
			ttl_pb_say( "created post $id trashed (not deleted)" );
		}
	}
	if ( empty( $ctx['errors'] ) ) {
		delete_option( TTL_PB_BACKUP_OPTION );
		ttl_pb_say( 'backup option removed' );
	} else {
		ttl_pb_say( 'backup option kept: rollback had errors' );
	}
	ttl_pb_finish( sprintf( 'summary: rollback restored=%d errors=%d', $restored, count( $ctx['errors'] ) ), count( $ctx['errors'] ) );
}

// ---- entry point ----

if ( ! defined( 'ABSPATH' ) ) {
	ttl_pb_die( 'Run with: wp eval-file /path/to/tools/content/ai-partner-build.php [dry-run|apply|rollback]' );
}
if ( $ttl_pb_bad || count( $ttl_pb_modes ) > 1 ) {
	ttl_pb_die( 'Unknown or repeated argument(s): ' . implode( ' ', array_merge( $ttl_pb_bad, $ttl_pb_modes ) ) . '. Allowed: dry-run, apply, rollback.' );
}
require_once __DIR__ . '/lib-partner-build.php';

$ttl_pb_admins = get_users( array( 'role' => 'administrator', 'number' => 1, 'orderby' => 'ID', 'order' => 'ASC', 'fields' => 'ID' ) );
if ( empty( $ttl_pb_admins ) ) {
	ttl_pb_die( 'No administrator user exists to run as.' );
}
$ttl_pb_admin_id = (int) $ttl_pb_admins[0];
wp_set_current_user( $ttl_pb_admin_id );
// The markup carries <script>, <svg> and data- attributes that kses would strip.
kses_remove_filters();
// No revision per write.
add_filter( 'wp_revisions_to_keep', '__return_zero', 999 );

$ttl_pb_ctx = array( 'errors' => array(), 'warnings' => array() );

if ( 'rollback' === $ttl_pb_mode ) {
	ttl_pb_rollback( $ttl_pb_ctx );
} else {
	$ttl_pb_plan = ttl_pb_plan( $ttl_pb_ctx );
	$ttl_pb_st   = $ttl_pb_plan['status'];
	ttl_pb_say( sprintf( 'plan: %d write(s) planned', count( $ttl_pb_plan['ops'] ) ) );
	foreach ( $ttl_pb_plan['ops'] as $ttl_pb_op ) {
		$ttl_pb_keys = array_keys( $ttl_pb_op['meta'] );
		if ( $ttl_pb_keys ) {
			ttl_pb_say( "plan {$ttl_pb_op['label']}: meta " . implode( ', ', $ttl_pb_keys ) );
		}
	}

	if ( 'apply' === $ttl_pb_mode ) {
		if ( $ttl_pb_ctx['errors'] ) {
			ttl_pb_die( 'aborted before any write: ' . count( $ttl_pb_ctx['errors'] ) . ' error(s) in the plan. Fix them and run again.' );
		}
		ttl_pb_apply( $ttl_pb_plan, $ttl_pb_admin_id, $ttl_pb_ctx );
	} else {
		ttl_pb_say( 'dry-run: nothing written' );
	}

	$ttl_pb_summary = sprintf(
		'summary: home=%s about=%s teardown=%s pricing=%s singer=%s hub=%s cases=changed:%d,ok:%d noindexed=%d menus=primary:%s,footer:%s errors=%d',
		$ttl_pb_st['home'] ?? 'missing',
		$ttl_pb_st['about'] ?? 'missing',
		$ttl_pb_st['teardown'] ?? 'missing',
		$ttl_pb_st['pricing'] ?? 'missing',
		$ttl_pb_st['singer'] ?? 'missing',
		$ttl_pb_st['hub'] ?? 'missing',
		$ttl_pb_plan['cases']['change'],
		$ttl_pb_plan['cases']['ok'],
		$ttl_pb_plan['noindexed'],
		$ttl_pb_plan['menus']['summary']['primary'] ?? 'fallback',
		$ttl_pb_plan['menus']['summary']['footer'] ?? 'fallback',
		count( $ttl_pb_ctx['errors'] )
	);
	ttl_pb_finish( $ttl_pb_summary, count( $ttl_pb_ctx['errors'] ) );
}
