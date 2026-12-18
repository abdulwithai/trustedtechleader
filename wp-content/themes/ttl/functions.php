<?php
/**
 * TTL theme. Markup is copied from the static build (out/). See README.md for the CSS approach,
 * menu locations and the meta keys the theme reads.
 */

if (!defined('ABSPATH')) {
	exit;
}

define('TTL_SITE_NAME', 'TrustedTechLeader');
define('TTL_SITE_URL', 'https://trustedtechleader.com');
define('TTL_BOOK_HREF', '/book/');
define('TTL_BOOK_LABEL', 'Book a free 20-min call');
define('TTL_CONTACT_EMAIL', 'hello@trustedtechleader.com');

/* ---------- theme setup ---------- */

add_action('after_setup_theme', 'ttl_setup');
function ttl_setup(): void {
	add_theme_support('title-tag'); // the value comes from ttl-core (pre_get_document_title)
	add_theme_support('post-thumbnails');
	add_theme_support('html5', ['search-form', 'comment-form', 'comment-list', 'gallery', 'caption', 'style', 'script']);
	register_nav_menus([
		'primary' => __('Primary', 'ttl'),
		'footer' => __('Footer', 'ttl'),
	]);
}

// Head output the source site does not have. ttl-core owns generator, shortlink, REST link, oEmbed, emoji and canonical.
remove_action('wp_head', 'rsd_link');
remove_action('wp_head', 'wlwmanifest_link');
remove_action('wp_head', 'feed_links', 2);
remove_action('wp_head', 'feed_links_extra', 3);
// Core robots output adds max-image-preview to every page, which the source does not have. ttl-core sets robots;
// the 404 noindex is printed by ttl_head_early().
remove_action('wp_head', 'wp_robots', 1);
// The admin bar adds markup and CSS, so visitors never get it (public pages must match the source exactly).
// Logged-in users who can edit posts get it, so they can jump to the editor from the front end.
add_filter('show_admin_bar', static fn(): bool => is_user_logged_in() && current_user_can('edit_posts'));

/* ---------- strip WordPress front-end CSS and jQuery ---------- */

add_filter('should_load_separate_core_block_assets', '__return_false');
remove_action('wp_enqueue_scripts', 'wp_enqueue_global_styles');
remove_action('wp_footer', 'wp_enqueue_global_styles', 1);
remove_action('wp_body_open', 'wp_global_styles_render_svg_filters');
// WordPress 6.8+ prints a speculation-rules <script> in the footer. The source has no such script.
remove_action('wp_footer', 'wp_print_speculation_rules');
remove_action('wp_head', 'wp_print_speculation_rules');

add_action('wp_enqueue_scripts', 'ttl_strip_core_assets', 100);
function ttl_strip_core_assets(): void {
	foreach (['wp-block-library', 'wp-block-library-theme', 'classic-theme-styles', 'global-styles', 'core-block-supports'] as $handle) {
		wp_dequeue_style($handle);
		wp_deregister_style($handle);
	}
	foreach (['jquery', 'jquery-core', 'jquery-migrate'] as $handle) {
		wp_deregister_script($handle);
	}
}

/* ---------- content: print the imported HTML as-is ---------- */

// Imported post_content is raw HTML (a wp:html block). These filters would reformat it or add wrappers.
add_action('init', 'ttl_plain_content_filters', 20);
function ttl_plain_content_filters(): void {
	$filters = [
		'wptexturize' => 10,
		'convert_smilies' => 20,
		'wpautop' => 10,
		'shortcode_unautop' => 10,
		'do_shortcode' => 11,
		'capital_P_dangit' => 11,
		'wp_filter_content_tags' => 12, // adds loading/decoding attributes to img and iframe
	];
	foreach ($filters as $fn => $priority) {
		remove_filter('the_content', $fn, $priority);
	}
}

/* ---------- manifest written by tools/sync-assets.mjs ---------- */

function ttl_manifest(): array {
	static $manifest = null;
	if ($manifest === null) {
		$file = get_theme_file_path('assets/css/manifest.json');
		$data = file_exists($file) ? json_decode((string) file_get_contents($file), true) : null;
		$manifest = is_array($data) ? $data : [];
		$manifest += ['htmlClass' => '', 'chunks' => [], 'pages' => [], 'fonts' => ['preload' => [], 'files' => []]];
	}
	return $manifest;
}

function ttl_normalize_path(string $path): string {
	$path = '/' . trim($path, '/');
	return $path === '/' ? '/' : $path . '/';
}

/** Source path key of the current request ("/", "/services/seo/", "/404/") or null when unknown. */
function ttl_source_key(): ?string {
	if (is_404()) {
		return '/404/';
	}
	$path = ttl_meta('_ttl_source_path');
	return $path === '' ? null : ttl_normalize_path($path);
}

/**
 * Chunk ids (manifest "pages" entry) the source page loaded, in source order. Unknown pages (no meta, or a
 * path missing from the manifest) get every chunk, which is a superset and still renders correctly.
 */
function ttl_page_chunk_ids(): array {
	$manifest = ttl_manifest();
	$key = ttl_source_key();
	if ($key !== null && isset($manifest['pages'][$key])) {
		return $manifest['pages'][$key];
	}
	return array_map(static fn(array $chunk): string => $chunk['id'], $manifest['chunks']);
}

/* ---------- meta and shell helpers ---------- */

/** Value of a ttl-core meta key for the queried post or front page. Empty on 404 and archives. */
function ttl_meta(string $key): string {
	if (is_404() || !(is_singular() || is_front_page())) {
		return '';
	}
	$id = get_queried_object_id();
	return $id ? trim((string) get_post_meta($id, $key, true)) : '';
}

/**
 * 'default', 'booking' or 'bare'. Unknown values use the default shell.
 * 'bare' is for the three static pages whose source has no header, footer, CSS, fonts or scripts
 * (notipad privacy and support, video-assets privacy): the theme prints only the head and the content.
 */
function ttl_shell(): string {
	$shell = ttl_meta('_ttl_shell');
	return in_array($shell, ['booking', 'bare'], true) ? $shell : 'default';
}

/**
 * Source <style> of a bare page (the source keeps it in <head>, so the importer does not carry it).
 * Keys are source paths; values are files in assets/bare/, copied byte-for-byte from out/.
 */
function ttl_bare_style_file(): ?string {
	$files = [
		'/notipad/privacy/' => 'notipad-privacy.css',
		'/notipad/support/' => 'notipad-support.css',
		'/video-assets/privacy/' => 'video-assets-privacy.css',
	];
	$key = ttl_source_key();
	return $key !== null && isset($files[$key]) ? 'assets/bare/' . $files[$key] : null;
}

/** Prints the bare page's own <style> block (no theme CSS). Prints nothing for other pages. */
function ttl_print_bare_style(): void {
	$rel = ttl_bare_style_file();
	if ($rel === null || !file_exists(get_theme_file_path($rel))) {
		return;
	}
	echo '<style>' . file_get_contents(get_theme_file_path($rel)) . '</style>' . "\n"; // phpcs:ignore -- static file in the theme.
}

function ttl_file_version(string $rel): string {
	$path = get_theme_file_path($rel);
	return file_exists($path) ? (string) filemtime($path) : '1';
}

/* ---------- enqueue: one stylesheet per source chunk, behaviors deferred ---------- */

add_action('wp_enqueue_scripts', 'ttl_enqueue_assets', 20);
function ttl_enqueue_assets(): void {
	if (ttl_shell() === 'bare') {
		return; // the source page loads no CSS and no scripts
	}
	// Stylesheets print in enqueue order, which is the order the source page loaded its chunks.
	foreach (ttl_page_chunk_ids() as $id) {
		$rel = "assets/css/chunk-{$id}.css";
		wp_enqueue_style("ttl-chunk-{$id}", get_theme_file_uri($rel), [], ttl_file_version($rel));
	}

	$files = glob(get_theme_file_path('assets/js/behaviors/*.js')) ?: [];
	sort($files);
	foreach ($files as $file) {
		$name = basename($file, '.js');
		$rel = "assets/js/behaviors/{$name}.js";
		wp_enqueue_script("ttl-behavior-{$name}", get_theme_file_uri($rel), [], ttl_file_version($rel), [
			'in_footer' => true,
			'strategy' => 'defer',
		]);
	}
}

add_action('wp_head', 'ttl_font_preloads', 2);
function ttl_font_preloads(): void {
	if (ttl_shell() === 'bare' || ttl_page_chunk_ids() === []) {
		return; // the source static pages (notipad, video-assets) load no fonts
	}
	foreach (ttl_manifest()['fonts']['preload'] as $font) {
		printf(
			'<link rel="preload" href="%s" as="font" crossorigin="" type="%s"/>' . "\n",
			esc_url(get_theme_file_uri($font['file'])),
			esc_attr($font['type'])
		);
	}
}

add_action('wp_head', 'ttl_head_early', 1);
function ttl_head_early(): void {
	if (is_404()) {
		echo '<meta name="robots" content="noindex"/>' . "\n";
	}
}

/* ---------- <html> and <body> attributes ---------- */

/** Prints the attributes for <html> (leading space included). Font variable classes come from the build. */
function ttl_html_attributes(): void {
	$classes = array_filter([ttl_manifest()['htmlClass'] ?? '', ttl_meta('_ttl_html_class')]);
	printf(' lang="en" data-scroll-behavior="smooth" class="%s"', esc_attr(implode(' ', $classes)));
}

/** Prints the body class attribute only when _ttl_body_class is set. */
function ttl_body_attributes(): void {
	$class = ttl_meta('_ttl_body_class');
	if ($class !== '') {
		printf(' class="%s"', esc_attr($class));
	}
}

/* ---------- markup pieces shared by header and footer ---------- */

function ttl_logo(): void {
	echo '<a class="logo" aria-label="TrustedTechLeader, home" href="/">'
		. '<svg class="logo__mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">'
		. '<rect class="logo__bg" width="32" height="32" rx="7"></rect>'
		. '<path class="logo__stroke" d="M6.5 12.5H15.5L24 6.5" fill="none" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"></path>'
		. '<path class="logo__stroke" d="M11 12.5V25.5" fill="none" stroke-width="3.5" stroke-linecap="round"></path>'
		. '<path class="logo__accent" d="M18.5 5.5H24.5V11.5" fill="none" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"></path>'
		. '</svg><span class="logo__text">Trusted<span class="logo__tech">Tech</span>Leader</span></a>';
}

/* ---------- navigation: custom walker so the markup matches the source ---------- */

/**
 * Variants:
 *  - desktop: <a class="nav__link" aria-current="page" href="/">Home</a>   (primary menu, top level only)
 *  - mobile:  <a aria-current="page" href="/">Home</a>                    (primary menu, inside #mobile-menu)
 *  - footer:  <nav class="ftr__col" aria-label="..."><h2 class="ftr__heading">..</h2><ul class="ftr__list">
 *             <li><a class="ftr__link" href="..">Label<svg class="ftr__arr">..</svg></a></li></ul></nav>
 *             Each top-level menu item is one column. Menu item settings used by the footer:
 *               "Title attribute"  -> aria-label of the column (e.g. "Footer services")
 *               "CSS Classes"      -> ftr__heading-link (heading is a link), ftr__list--services (list class)
 */
class TTL_Nav_Walker extends Walker_Nav_Menu {
	public string $variant;
	private string $listClass = '';

	public function __construct(string $variant = 'desktop') {
		$this->variant = $variant;
	}

	public function start_lvl(&$output, $depth = 0, $args = null): void {
		if ($this->variant === 'footer' && $depth === 0) {
			$output .= '<ul class="ftr__list' . ($this->listClass !== '' ? ' ' . $this->listClass : '') . '">';
		}
	}

	public function end_lvl(&$output, $depth = 0, $args = null): void {
		if ($this->variant === 'footer' && $depth === 0) {
			$output .= '</ul>';
		}
	}

	public function start_el(&$output, $item, $depth = 0, $args = null, $id = 0): void {
		$href = wp_make_link_relative((string) $item->url);
		$label = esc_html((string) $item->title);
		$classes = array_filter((array) ($item->classes ?? []));

		if ($this->variant === 'footer') {
			if ($depth === 0) {
				$this->listClass = in_array('ftr__list--services', $classes, true) ? 'ftr__list--services' : '';
				$aria = esc_attr($item->attr_title ?: 'Footer ' . strtolower((string) $item->title));
				$heading = in_array('ftr__heading-link', $classes, true)
					? '<a class="ftr__heading-link" href="' . esc_url($href) . '">' . $label . '</a>'
					: $label;
				$output .= '<nav class="ftr__col" aria-label="' . $aria . '"><h2 class="ftr__heading">' . $heading . '</h2>';
			} else {
				$output .= '<li><a class="ftr__link" href="' . esc_url($href) . '">' . $label
					. '<svg class="ftr__arr" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"></path></svg>'
					. '</a>'; // end_el() closes the <li>
			}
			return;
		}

		if ($depth > 0) {
			return; // the header menu is flat
		}
		$current = ttl_is_current($href) ? ' aria-current="page"' : '';
		$cls = $this->variant === 'desktop' ? ' class="nav__link"' : '';
		$output .= '<a' . $cls . $current . ' href="' . esc_url($href) . '">' . $label . '</a>';
	}

	public function end_el(&$output, $item, $depth = 0, $args = null): void {
		if ($this->variant === 'footer') {
			if ($depth === 0) {
				$output .= '</nav>';
			} else {
				$output .= '</li>';
			}
		}
	}
}

/** Same rule as SiteHeader.tsx current(): "/" only on the home page; "/services/" also matches /services/seo/. */
function ttl_is_current(string $href): bool {
	if (str_contains($href, '#')) {
		return false;
	}
	$path = ttl_request_path();
	if ($href === '/') {
		return $path === '/';
	}
	$base = rtrim($href, '/');
	return $path === $href || $path === $base || str_starts_with($path, $base . '/');
}

function ttl_request_path(): string {
	$uri = isset($_SERVER['REQUEST_URI']) ? (string) wp_unslash($_SERVER['REQUEST_URI']) : '/';
	$path = (string) wp_parse_url($uri, PHP_URL_PATH);
	return $path === '' ? '/' : rawurldecode($path);
}

/** Prints a menu location. Uses the assigned WordPress menu, or the fallback definitions when none is assigned. */
function ttl_render_menu(string $location, string $variant, array $fallback): void {
	$walker = new TTL_Nav_Walker($variant);
	if (has_nav_menu($location)) {
		echo wp_nav_menu([
			'theme_location' => $location,
			'container' => false,
			'items_wrap' => '%3$s',
			'walker' => $walker,
			'echo' => false,
			'fallback_cb' => false,
		]);
		return;
	}
	echo $walker->walk(ttl_fallback_items($fallback), 0);
}

/** Turns fallback definitions into objects the walker reads like menu items. */
function ttl_fallback_items(array $defs, int $parent = 0, int &$counter = 0): array {
	$items = [];
	foreach ($defs as $def) {
		$id = ++$counter;
		$items[] = (object) [
			'ID' => $id,
			'db_id' => $id,
			'menu_item_parent' => $parent,
			'url' => $def['href'],
			'title' => $def['label'],
			'classes' => $def['classes'] ?? [],
			'attr_title' => $def['attr'] ?? '',
		];
		if (!empty($def['children'])) {
			$items = array_merge($items, ttl_fallback_items($def['children'], $id, $counter));
		}
	}
	return $items;
}

/** Used when no menu is assigned to "primary". Same links as SiteHeader.tsx HEADER_NAV. */
function ttl_primary_fallback(): array {
	return [
		['label' => 'Home', 'href' => '/'],
		['label' => 'Services', 'href' => '/services/'],
		['label' => 'Industries', 'href' => '/industries/'],
		['label' => 'About', 'href' => '/about/'],
	];
}

/** Used when no menu is assigned to "footer". Same links as SiteFooter.tsx (services list, popular industries, company). */
function ttl_footer_fallback(): array {
	$link = static fn(string $label, string $href): array => ['label' => $label, 'href' => $href];
	return [
		[
			'label' => 'Services',
			'href' => '/services/',
			'classes' => ['ftr__heading-link', 'ftr__list--services'],
			'attr' => 'Footer services',
			'children' => [
				$link('Website design', '/services/web-design-and-build/'),
				$link('SEO', '/services/seo/'),
				$link('GEO', '/services/geo/'),
				$link('AEO', '/services/aeo/'),
				$link('Google Business Profile', '/services/google-business-profile/'),
				$link('Paid ads', '/services/paid-ads/'),
				$link('Social media content', '/services/social-media-content/'),
				$link('AI systems', '/services/ai-systems/'),
				$link('CRM setup and management', '/services/crm-setup-and-management/'),
				$link('Marketing automation', '/services/automation/'),
			],
		],
		[
			'label' => 'Industries',
			'href' => '/industries/',
			'attr' => 'Footer industries',
			'children' => [
				$link('All industries', '/industries/'),
				$link('Roofing', '/industries/roofing/'),
				$link('HVAC', '/industries/hvac/'),
				$link('Plumbing', '/industries/plumbing/'),
				$link('Dental', '/industries/dental/'),
				$link('Personal injury law', '/industries/personal-injury-law/'),
				$link('Law firms', '/industries/law-firms/'),
				$link('Manufacturing', '/industries/manufacturing/'),
				$link('Logistics', '/industries/logistics/'),
			],
		],
		[
			'label' => 'Company',
			'href' => '/about/',
			'attr' => 'Footer company',
			'children' => [
				$link('About', '/about/'),
				$link('Blog', '/blog/'),
				$link('Past builds', '/case-studies/'),
				$link('Contact', '/contact/'),
			],
		],
	];
}

/* ---------- content templates use this ---------- */

/** Entry loop body: the_content() only, no wrapper. The imported HTML already contains <main id="main">. */
function ttl_the_content(): void {
	while (have_posts()) {
		the_post();
		the_content();
	}
}

/**
 * Render template-parts/{dir}/{slug}.php for the current post; fall back to the DB content when no part exists.
 */
function ttl_render_part( string $dir ): void {
	$part = ttl_part_path( $dir, (int) get_queried_object_id() );
	if ( $part ) {
		require $part;
		return;
	}
	ttl_the_content();
}

function ttl_part_path( string $dir, int $post_id ): string {
	$slug = sanitize_file_name( (string) get_post_field( 'post_name', $post_id ) );
	$path = get_template_directory() . '/template-parts/' . $dir . '/' . $slug . '.php';
	return ( '' !== $slug && is_readable( $path ) ) ? $path : '';
}

/** Theme file (relative to the theme) that renders this post's body, or '' when the body comes from the DB. */
function ttl_template_file_for_post( int $id ): string {
	$type = get_post_type( $id );
	$map  = array( 'service' => 'service', 'industry' => 'industry', 'case_study' => 'case-study' );
	if ( isset( $map[ $type ] ) && ttl_part_path( $map[ $type ], $id ) ) {
		return 'template-parts/' . $map[ $type ] . '/' . get_post_field( 'post_name', $id ) . '.php';
	}
	if ( 'page' === $type ) {
		// The front page always renders front-page.php; otherwise the template picked in Page Attributes (_wp_page_template) wins.
		$chosen = (int) get_option( 'page_on_front' ) === $id ? '' : (string) get_post_meta( $id, '_wp_page_template', true );
		if ( '' !== $chosen && 'default' !== $chosen && preg_match( '/^[A-Za-z0-9_-]+\.php$/', $chosen ) && is_readable( get_template_directory() . '/' . $chosen ) ) {
			return $chosen;
		}
		$slug = get_post_field( 'post_name', $id );
		if ( is_readable( get_template_directory() . '/page-' . $slug . '.php' ) ) {
			return 'page-' . $slug . '.php';
		}
		if ( (int) get_option( 'page_on_front' ) === $id && is_readable( get_template_directory() . '/front-page.php' ) ) {
			return 'front-page.php';
		}
		if ( ttl_page_part_path( $id ) ) {
			return 'template-parts/page/' . basename( ttl_page_part_path( $id ) );
		}
	}
	return '';
}

/**
 * Page Attributes > Template: list only the page's own theme template (page-{slug}.php, or front-page.php for the front page)
 * and the one already chosen. Pages with no own file get no dropdown, so they keep the page.php default.
 */
add_filter( 'theme_page_templates', static function ( array $templates, $theme, $post ): array {
	if ( ! $post instanceof WP_Post || 'page' !== $post->post_type ) {
		return $templates;
	}
	$own    = (int) get_option( 'page_on_front' ) === (int) $post->ID ? 'front-page.php' : 'page-' . $post->post_name . '.php';
	$chosen = (string) get_post_meta( $post->ID, '_wp_page_template', true );
	return array_intersect_key( $templates, array_flip( array_filter( array( $own, $chosen ) ) ) );
}, 10, 3 );

function ttl_template_notice_text( string $file ): string {
	return 'This page is rendered from the theme file wp-content/themes/ttl/' . $file . '. Edit that file and deploy. The content shown in this editor is the old database copy, not what visitors see. Title and description are still edited in the SEO fields.';
}

/** Classic editor screens. */
add_action( 'admin_notices', static function (): void {
	$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
	if ( ! $screen || 'post' !== $screen->base || empty( $_GET['post'] ) ) {
		return;
	}
	$file = ttl_template_file_for_post( (int) $_GET['post'] );
	if ( '' !== $file ) {
		echo '<div class="notice notice-warning"><p><strong>' . esc_html( ttl_template_notice_text( $file ) ) . '</strong></p></div>';
	}
} );

/** Block editor: classic admin notices are not shown there, so raise a non-dismissible editor notice. */
add_action( 'enqueue_block_editor_assets', static function (): void {
	$id   = (int) get_the_ID();
	$file = $id ? ttl_template_file_for_post( $id ) : '';
	if ( '' === $file ) {
		return;
	}
	wp_register_script( 'ttl-template-notice', '', array( 'wp-data', 'wp-dom-ready' ), '1', true );
	wp_enqueue_script( 'ttl-template-notice' );
	wp_add_inline_script(
		'ttl-template-notice',
		'wp.domReady(function(){wp.data.dispatch("core/notices").createNotice("warning",' . wp_json_encode( ttl_template_notice_text( $file ) ) . ',{isDismissible:false,id:"ttl-template-notice"});});'
	);
} );

/** Template-rendered posts stay on the classic editor (no block editor), whose body box is hidden below. */
add_filter( 'use_block_editor_for_post', static function ( bool $use, WP_Post $post ): bool {
	return '' === ttl_template_file_for_post( $post->ID ) ? $use : false;
}, 10, 2 );

/** Hides the DB body box (#postdivrich) on template-rendered posts; title, slug, SEO fields and the notice stay. */
add_action( 'admin_head', static function (): void {
	$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
	if ( ! $screen || 'post' !== $screen->base || empty( $_GET['post'] ) ) {
		return;
	}
	if ( '' !== ttl_template_file_for_post( (int) $_GET['post'] ) ) {
		echo '<style>#postdivrich{display:none!important}</style>';
	}
} );

/** template-parts/page/ file key for a page: its _ttl_source_path with slashes turned into "--". */
function ttl_page_part_path( int $post_id ): string {
	$src = trim( (string) get_post_meta( $post_id, '_ttl_source_path', true ), '/' );
	$key = preg_replace( '/[^a-z0-9_-]/', '', strtolower( str_replace( '/', '--', $src ) ) );
	$path = get_template_directory() . '/template-parts/page/' . $key . '.php';
	return ( '' !== $key && is_readable( $path ) ) ? $path : '';
}

function ttl_render_page_part(): void {
	$part = ttl_page_part_path( (int) get_queried_object_id() );
	if ( $part ) {
		require $part;
		return;
	}
	ttl_the_content();
}
