<?php
/**
 * Plain-PHP checks for lib-partner-build.php. No WordPress needed.
 *
 *   php tools/content/test-partner-build.php /path/to/fixtures
 *
 * The fixtures folder holds the copies of the live pages: post-11.html (hub), post-26.html (Aghaz),
 * post-34.html (Innercise), post-48.html (Trading Card TV), post-51.html (wellness, kept).
 * The path can also be given in the TTL_PB_FIXTURES environment variable.
 *
 * @package ttl-content
 */

require_once __DIR__ . '/lib-partner-build.php';

$dir = $argv[1] ?? getenv( 'TTL_PB_FIXTURES' );
if ( ! $dir || ! is_dir( $dir ) ) {
	fwrite( STDERR, "Pass the fixtures folder: php test-partner-build.php /path/to/fixtures\n" );
	exit( 2 );
}

$pass = 0;
$fail = 0;

function t_check( string $name, bool $ok ): void {
	global $pass, $fail;
	if ( $ok ) {
		$pass++;
		echo "PASS $name\n";
	} else {
		$fail++;
		echo "FAIL $name\n";
	}
}

function t_read( string $dir, string $file ): string {
	$s = file_get_contents( $dir . '/' . $file );
	if ( false === $s ) {
		throw new RuntimeException( "cannot read $file" );
	}
	return $s;
}

// ---- lists ----
t_check( 'hub order has 26 builds', 26 === count( TTL_PB_HUB_ORDER ) && 26 === count( array_unique( TTL_PB_HUB_ORDER ) ) );
t_check( '8 review builds, all in hub order', 8 === count( TTL_PB_REVIEW ) && array() === array_diff( TTL_PB_REVIEW, TTL_PB_HUB_ORDER ) );
t_check( '18 kept builds', 18 === count( ttl_pb_kept() ) );
t_check( 'next kept after legal-cali is pharmacy (wraps from the end)', 'multi-tenant-pharmacy-erp-pos' === ttl_pb_next_kept( 'legal-cali-multi-practice-law-firm-seo', 'aghaz-halal-investing-mobile-app' ) );
t_check( 'next kept after phone-parts wraps to pharmacy', 'multi-tenant-pharmacy-erp-pos' === ttl_pb_next_kept( 'phone-parts-nz-woocommerce-store', 'local-first-outreach-crm' ) );

// ---- wrapper helpers ----
t_check( 'ensure_wrapped keeps a wrapped body as is', ttl_pb_ensure_wrapped( "<!-- wp:html -->\n<main id=\"main\"></main>\n<!-- /wp:html -->" ) === "<!-- wp:html -->\n<main id=\"main\"></main>\n<!-- /wp:html -->" );
t_check( 'ensure_wrapped wraps a bare body', 0 === strpos( ttl_pb_ensure_wrapped( '<main id="main"></main>' ), "<!-- wp:html -->\n<main" ) );
try {
	ttl_pb_check_body( 'no wrapper <main></main>', 'x' );
	t_check( 'check_body rejects unwrapped body', false );
} catch ( RuntimeException $e ) {
	t_check( 'check_body rejects unwrapped body', true );
}

// ---- hub ----
$hub_in  = t_read( $dir, 'post-11.html' );
$log     = array();
$hub_out = ttl_pb_transform_hub( $hub_in, $log );
$hub_titles = ttl_pb_hub_titles( $hub_in );

t_check( 'hub: input is not applied', false === ttl_pb_hub_is_applied( $hub_in ) );
t_check( 'hub: no "past build" left', false === stripos( $hub_out, 'past build' ) );
$gone = true;
foreach ( TTL_PB_REVIEW as $r ) {
	if ( false !== strpos( $hub_out, '/case-studies/' . $r . '/' ) ) {
		$gone = false;
	}
}
t_check( 'hub: 8 review slugs absent', $gone );
t_check( 'hub: 19 cards (18 kept + Singer Law)', 19 === ttl_pb_hub_card_count( $hub_out ) );
t_check( 'hub: count text equals card count', 19 === ttl_pb_hub_count_text( $hub_out ) );
t_check( 'hub: Singer Law card is first', 'singer-law-intake-automation' === ttl_pb_card_slug( ttl_pb_card_blocks( $hub_out )[0][0] ) );
t_check( 'hub: chips with no card removed (Law firms, WordPress sites)', false === strpos( $hub_out, '>Law firms</button>' ) && false === strpos( $hub_out, '>WordPress sites</button>' ) );
t_check( 'hub: remaining chips kept', false !== strpos( $hub_out, '>AI &amp; automation</button>' ) && false !== strpos( $hub_out, '>Business systems</button>' ) );
t_check( 'hub: H1 and eyebrow read Client builds', false !== strpos( $hub_out, '<h1>Client builds</h1>' ) && false !== strpos( $hub_out, '<p class="eyebrow">Client builds</p>' ) );
t_check( 'hub: JSON-LD name and description updated', false !== strpos( $hub_out, '"name":"Client builds | TrustedTechLeader"' ) && false !== strpos( $hub_out, TTL_PB_HUB_DESC ) );
t_check( 'hub: applied after transform', ttl_pb_hub_is_applied( $hub_out ) );
t_check( 'hub: no publisher names', ! preg_match( '/manzil|yogo\.dk|collectible events group/i', $hub_out ) );
t_check( 'hub: the log shows an anchor count for every edit', count( array_filter( $log, static fn( $l ) => false !== strpos( $l, 'matches=' ) ) ) >= 10 );

// ---- case studies ----
$h1s = array();
foreach ( ttl_pb_kept() as $slug ) {
	$h1s[ $slug ] = $hub_titles[ $slug ] ?? '';
}
$fixtures = array(
	'aghaz-halal-investing-mobile-app'                 => 'post-26.html',
	'innercise-breathwork-studio-booking-app'          => 'post-34.html',
	'trading-card-tv-live-auction-marketplace-app'     => 'post-48.html',
	'wellness-training-platform-apps-cms-ai'           => 'post-51.html',
);
foreach ( $fixtures as $slug => $file ) {
	$h1 = ttl_pb_h1( t_read( $dir, $file ) );
	if ( null !== $h1 && '' !== $h1 ) {
		$h1s[ $slug ] = $h1;
	}
}
$h1s['multi-tenant-pharmacy-erp-pos'] = $hub_titles['multi-tenant-pharmacy-erp-pos'] ?? 'Multi-tenant pharmacy ERP and POS';

foreach ( $fixtures as $slug => $file ) {
	$in  = t_read( $dir, $file );
	$log = array();
	$out = ttl_pb_transform_case( $in, $slug, $h1s, $log );
	$tag = substr( $slug, 0, 22 );

	t_check( "$tag: input not applied", false === ttl_pb_case_is_applied( $in, $slug ) );
	t_check( "$tag: Our role row added exactly once", 1 === substr_count( $out, '<dt>Our role</dt>' ) );
	t_check( "$tag: no 'past build' left", false === stripos( $out, 'past build' ) );
	t_check( "$tag: eyebrow and crumbs say Client", false !== strpos( $out, 'Client build · ' ) && false !== strpos( $out, '<a href="/case-studies/">Client builds</a>' ) );
	t_check( "$tag: pager headings say client", false !== strpos( $out, 'More client builds' ) && false !== strpos( $out, 'All client builds' ) );
	t_check( "$tag: no link to a removed build", ! preg_match( '#/case-studies/(' . implode( '|', TTL_PB_REVIEW ) . ')/#', $out ) );
	t_check( "$tag: applied after transform", ttl_pb_case_is_applied( $out, $slug ) );
	$trim = trim( $out );
	t_check( "$tag: wrapper still one wp:html block", 0 === strpos( $trim, "<!-- wp:html -->\n" ) && substr( $trim, -strlen( "\n<!-- /wp:html -->" ) ) === "\n<!-- /wp:html -->" );
}

// Pager re-pointing on Aghaz: next was legal-cali (removed), now pharmacy with its own h1 as the title.
$aghaz = $out = ttl_pb_transform_case( t_read( $dir, 'post-26.html' ), 'aghaz-halal-investing-mobile-app', $h1s, $log );
t_check( 'aghaz: next pager points to pharmacy build', false !== strpos( $aghaz, 'rel="next" href="/case-studies/multi-tenant-pharmacy-erp-pos/"' ) );
t_check( 'aghaz: next pager title is the pharmacy h1', false !== strpos( $aghaz, '<span class="cs-pager__title">' . $h1s['multi-tenant-pharmacy-erp-pos'] . '</span>' ) );
t_check( 'aghaz: prev pager (Innercise, kept) unchanged', false !== strpos( $aghaz, 'rel="prev" href="/case-studies/innercise-breathwork-studio-booking-app/"' ) );

// Store publisher and seller removals.
$store = array(
	'aghaz-halal-investing-mobile-app'             => 'post-26.html',
	'innercise-breathwork-studio-booking-app'      => 'post-34.html',
	'trading-card-tv-live-auction-marketplace-app' => 'post-48.html',
);
foreach ( $store as $slug => $file ) {
	$out = ttl_pb_transform_case( t_read( $dir, $file ), $slug, $h1s, $log );
	t_check( "$slug: no Manzil, YOGO.DK or Collectible Events Group", ! preg_match( '/manzil|yogo\.dk|collectible events group/i', $out ) );
	t_check( "$slug: footnote replaced", false !== strpos( $out, TTL_PB_FOOTNOTE ) && false === strpos( $out, 'Described from the public store' ) );
}
$out = ttl_pb_transform_case( t_read( $dir, 'post-34.html' ), 'innercise-breathwork-studio-booking-app', $h1s, $log );
t_check( 'innercise: Publisher row removed entirely', false === strpos( $out, '<dt>Publisher</dt>' ) );
$out = ttl_pb_transform_case( t_read( $dir, 'post-48.html' ), 'trading-card-tv-live-auction-marketplace-app', $h1s, $log );
t_check( 'trading: Seller chip removed, other chips kept', false === strpos( $out, 'Seller: Collectible' ) && false !== strpos( $out, 'Category: Shopping' ) );

// A page that does not match must throw (abort path).
try {
	ttl_pb_transform_case( t_read( $dir, 'post-11.html' ), 'wellness-training-platform-apps-cms-ai', $h1s, $log );
	t_check( 'mismatched anchors throw', false );
} catch ( RuntimeException $e ) {
	t_check( 'mismatched anchors throw (hub page given as a case study)', true );
}

// ---- marketing wording and CTA ----
t_check( 'hub: old CTA heading gone', false === strpos( $hub_out, 'Want the same care on your marketing?' ) );
t_check( 'hub: new CTA heading, paragraph and button', false !== strpos( $hub_out, 'Tell us the workflow that takes the most time.' ) && false !== strpos( $hub_out, 'A 20-minute call is enough to see whether a teardown is worth it.' ) && false !== strpos( $hub_out, '>Book a discovery call</a>' ) );
t_check( 'hub: no marketing text left except kept client labels', array() === ttl_pb_marketing_residual( $hub_out ) );
t_check( 'hub: kept client sector labels still there', false !== strpos( $hub_out, 'Marketing and content creation' ) && false !== strpos( $hub_out, 'Marketing agencies and SEO' ) );
foreach ( $fixtures as $slug => $file ) {
	$out = ttl_pb_transform_case( t_read( $dir, $file ), $slug, $h1s, $log );
	t_check( "$slug: CTA rewritten, no marketing residual", false === strpos( $out, 'Want the same care' ) && array() === ttl_pb_marketing_residual( $out ) );
}
$well = ttl_pb_transform_case( t_read( $dir, 'post-51.html' ), 'wellness-training-platform-apps-cms-ai', $h1s, $log );
t_check( 'wellness: product sentence kept (client product feature)', false !== strpos( $well, 'Marketing needs landing pages' ) );
t_check( 'wellness: feature heading kept (client product feature)', false !== strpos( $well, '>Marketing pages and workflows<' ) );
t_check( 'wellness: audience line kept', false !== strpos( $well, 'Subscribers, content admins, and marketing and operations teams' ) );
t_check( 'case: applied after marketing edits', ttl_pb_case_is_applied( $well, 'wellness-training-platform-apps-cms-ai' ) );
t_check( 'hub: applied after marketing edits', ttl_pb_hub_is_applied( $hub_out ) );
try {
	ttl_pb_marketing_edit( '<p>Our marketing plan is new.</p>', $log );
	t_check( 'unreviewed marketing text throws', false );
} catch ( RuntimeException $e ) {
	t_check( 'unreviewed marketing text throws', false !== strpos( $e->getMessage(), 'unreviewed marketing text' ) );
}

// ---- _ttl_head_meta ----
$head_in = '[{"tag":"meta","attrs":{"name":"next-size-adjust","content":""}},{"tag":"meta","attrs":{"property":"og:title","content":"Old | TTL"}},{"tag":"meta","attrs":{"property":"og:description","content":"old d"}},{"tag":"meta","attrs":{"property":"og:url","content":"https://trustedtechleader.com/"}},{"tag":"meta","attrs":{"name":"twitter:title","content":"Old | TTL"}}]';
$head_out = ttl_pb_head_set( $head_in, ttl_pb_head_map( 'New title', 'New desc' ) );
$hl       = json_decode( $head_out, true );
t_check( 'head: og:title, og:description, twitter:title set', 'New title' === $hl[1]['attrs']['content'] && 'New desc' === $hl[2]['attrs']['content'] && 'New title' === $hl[4]['attrs']['content'] );
$has_tw_desc = false;
foreach ( $hl as $e ) {
	if ( 'twitter:description' === ( $e['attrs']['name'] ?? '' ) ) {
		$has_tw_desc = true;
	}
}
t_check( 'head: missing twitter:description not added', ! $has_tw_desc );
t_check( 'head: unrelated entries untouched', 'next-size-adjust' === $hl[0]['attrs']['name'] && 'https://trustedtechleader.com/' === $hl[3]['attrs']['content'] );
t_check( 'head: second pass changes nothing', ttl_pb_head_set( $head_out, ttl_pb_head_map( 'New title', 'New desc' ) ) === $head_out );
$page_head = json_decode( ttl_pb_head_set( $head_out, ttl_pb_head_map( 'Pricing | TTL', 'Pricing desc', 'https://trustedtechleader.com/pricing/' ) ), true );
t_check( 'head: new page gets its own og:url', 'https://trustedtechleader.com/pricing/' === $page_head[3]['attrs']['content'] && 'Pricing desc' === $page_head[2]['attrs']['content'] );
t_check( 'head: empty input stays empty', '' === ttl_pb_head_set( '', ttl_pb_head_map( 'a', 'b' ) ) );
try {
	ttl_pb_head_set( '{"not":"a list"}', ttl_pb_head_map( 'a', 'b' ) );
	t_check( 'head: non-list JSON throws', false );
} catch ( RuntimeException $e ) {
	t_check( 'head: non-list JSON throws', true );
}

// ---- hub footnote ----
t_check( 'hub: footnote replaced with the spec note', false !== strpos( $hub_out, 'Clients are named only with permission. Screens use sample data and no metrics are claimed.' ) && false === strpos( $hub_out, 'Past builds are described' ) && false === strpos( $hub_out, 'No client is named for private' ) );

// ---- theme menus (desired tree and comparison) ----
$fb = array(
	array( 'label' => 'Services', 'href' => '/#services' ),
	array( 'label' => 'Work', 'href' => '/case-studies/' ),
);
$desired = ttl_pb_menu_desired( $fb );
t_check( 'menu: desired tree keeps labels and hrefs', 2 === count( $desired ) && 'Work' === $desired[1]['label'] && '/case-studies/' === $desired[1]['href'] );
$snap = function ( $id, $title, $url, $parent, $pos, $classes = array(), $attr = '' ) {
	return array( 'id' => $id, 'title' => $title, 'url' => $url, 'parent' => $parent, 'position' => $pos, 'classes' => $classes, 'attr_title' => $attr );
};
$current = array( $snap( 2, 'Work', '/case-studies/', 0, 2 ), $snap( 1, 'Services', '/#services', 0, 1 ) );
t_check( 'menu: same items in another order by position are the same', ttl_pb_menu_same( $current, $desired ) );
$current[0]['url'] = '/services/';
t_check( 'menu: a changed URL is a difference', ! ttl_pb_menu_same( $current, $desired ) );
$footer = ttl_pb_menu_desired( array( array( 'label' => 'Services', 'href' => '/#services', 'classes' => array( 'a', 'b' ), 'attr' => 'x', 'children' => array( array( 'label' => 'AI', 'href' => '/#ai' ) ) ) ) );
$fsnap = array( $snap( 5, 'Services', '/#services', 0, 1, array( 'a', 'b' ), 'x' ), $snap( 6, 'AI', '/#ai', 5, 1 ) );
t_check( 'menu: footer children and classes compare equal', ttl_pb_menu_same( $fsnap, $footer ) );
$fsnap[1]['parent'] = 0;
t_check( 'menu: a child moved to top level is a difference', ! ttl_pb_menu_same( $fsnap, $footer ) );

// ---- backup merge never overwrites ----
$old = array( 'posts' => array( 7 => array( 'content' => 'ORIG', 'meta' => array( '_ttl_seo_title' => 'Saved title' ), 'aioseo' => null ) ), 'created' => array() );
$new = array( 'posts' => array( 7 => array( 'content' => 'NEWER', 'meta' => array( '_ttl_seo_title' => 'Newer', '_ttl_head_meta' => 'HEAD' ), 'aioseo' => array( 'title' => 'x' ) ) ), 'menus' => array( 'primary' => array( 'menu_id' => 3, 'items' => array() ) ) );
list( $merged, $added ) = ttl_pb_merge_backup_into( $old, $new );
t_check( 'merge: saved content and meta value kept', 'ORIG' === $merged['posts'][7]['content'] && 'Saved title' === $merged['posts'][7]['meta']['_ttl_seo_title'] );
t_check( 'merge: missing meta key added', 'HEAD' === $merged['posts'][7]['meta']['_ttl_head_meta'] );
t_check( 'merge: missing AIOSEO snapshot added, menu added', array( 'title' => 'x' ) === $merged['posts'][7]['aioseo'] && isset( $merged['menus']['primary'] ) );
list( $again, $none ) = ttl_pb_merge_backup_into( $merged, $new );
t_check( 'merge: second merge adds nothing', array() === $none && $again === $merged );

echo "\n$pass passed, $fail failed\n";
exit( $fail ? 1 : 0 );
