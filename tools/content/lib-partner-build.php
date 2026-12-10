<?php
/**
 * Pure text transforms for the AI-agents redesign build (copy and structure from COPY.md, last section).
 * No WordPress calls, so plain php can load this file. ai-partner-build.php (wp eval-file) and
 * test-partner-build.php (plain php) both require it. See README.md, section ai-partner-build.php.
 *
 * Every anchor must match exactly the number of times it is expected to. A mismatch throws RuntimeException
 * and the runner aborts before any write. Each transform logs one line per anchor, with its match count,
 * so the dry-run shows exactly what would change.
 *
 * @package ttl-content
 */

const TTL_PB_CASE_PREFIX   = '/case-studies/';
const TTL_PB_SINGER_SLUG   = 'singer-law-intake-automation';
const TTL_PB_NOINDEX       = 'noindex, follow';
const TTL_PB_HUB_LEAD      = 'AI agents, automation, custom software and mobile apps we have built and maintain for clients. Clients are not named unless they have agreed to it, and screens use sample data. No invented numbers.';
const TTL_PB_HUB_DESC      = 'AI, automation, custom software and mobile app builds by TrustedTechLeader. Clients named only with permission; no invented numbers.';
const TTL_PB_OUR_ROLE      = '<div><dt>Our role</dt><dd>Built and maintained</dd></div>';
const TTL_PB_FOOTNOTE      = '<p class="container cs-footnote">Built and maintained by TrustedTechLeader.</p>';

/** Hub order of all 26 case studies before the change (from the hub page, top to bottom). */
const TTL_PB_HUB_ORDER = array(
	'multi-tenant-pharmacy-erp-pos',
	'ro-plant-monitoring-system',
	'property-direct-mail-and-tax-payment-platform',
	'membership-sales-crm-and-billing',
	'travel-membership-crm-tour-manifest-payments',
	'cafe-ordering-loyalty-mobile-app-and-admin',
	'wellness-training-platform-apps-cms-ai',
	'supplier-catalog-sync-platform',
	'ai-textbook-study-reader',
	'ai-social-carousel-content-pipeline',
	'ai-video-content-workflow-mcp-server',
	'programmatic-seo-page-generation-saas',
	'self-hosted-screen-recorder-extension',
	'trading-card-tv-live-auction-marketplace-app',
	'innercise-breathwork-studio-booking-app',
	'aghaz-halal-investing-mobile-app',
	'multi-platform-short-video-publisher',
	'local-first-outreach-crm',
	'legal-cali-multi-practice-law-firm-seo',
	'awarded-attorneys-civil-litigation-seo',
	'wade-litigation-location-pages-seo',
	'california-probate-attorneys-niche-seo',
	'california-civil-attorneys-service-page-seo',
	'spa-fleet-rental-wordpress-woocommerce-seo',
	'sendit-shipping-comparison-wordpress-seo',
	'phone-parts-nz-woocommerce-store',
);

/** The 8 builds removed from the portfolio: kept published, noindexed, hub cards removed. */
const TTL_PB_REVIEW = array(
	'awarded-attorneys-civil-litigation-seo',
	'california-civil-attorneys-service-page-seo',
	'california-probate-attorneys-niche-seo',
	'legal-cali-multi-practice-law-firm-seo',
	'wade-litigation-location-pages-seo',
	'sendit-shipping-comparison-wordpress-seo',
	'spa-fleet-rental-wordpress-woocommerce-seo',
	'phone-parts-nz-woocommerce-store',
);

/** The 3 store apps, each with the publisher or seller mentions to remove. */
const TTL_PB_STORE = array(
	'aghaz-halal-investing-mobile-app' => array(
		'text'      => array( array( 'An Android app on Google Play in the Finance category, published under the developer name Manzil Inc. ', 'Aghaz core platform sentence' ) ),
		'li'        => array( array( '<li class="chip">Developer: Manzil Inc.</li>', 'Aghaz developer chip' ) ),
		'publisher' => false,
	),
	'innercise-breathwork-studio-booking-app' => array(
		'text'      => array( array( ' The listings show the seller as YOGO.DK ApS of Copenhagen, which also publishes apps for other studios.', 'Innercise seller sentence' ) ),
		'li'        => array(),
		'publisher' => true,
	),
	'trading-card-tv-live-auction-marketplace-app' => array(
		'text'      => array( array( 'Trading Card TV is a mobile app from Collectible Events Group LLC, the seller named on the App Store. ', 'Trading Card TV seller sentence' ) ),
		'li'        => array( array( '<li class="chip">Seller: Collectible Events Group LLC</li>', 'Trading Card TV seller chip' ) ),
		'publisher' => false,
	),
);

/** The 18 builds that stay published, in hub order. */
function ttl_pb_kept(): array {
	return array_values( array_diff( TTL_PB_HUB_ORDER, TTL_PB_REVIEW ) );
}

/**
 * The next kept build after $removed in hub order (wrapping to the top), never $self.
 *
 * @throws RuntimeException When $removed is not a hub slug.
 */
function ttl_pb_next_kept( string $removed, string $self ): string {
	$order = TTL_PB_HUB_ORDER;
	$pos   = array_search( $removed, $order, true );
	if ( false === $pos ) {
		throw new RuntimeException( "pager target $removed is not a hub build" );
	}
	$kept = ttl_pb_kept();
	$n    = count( $order );
	for ( $k = 1; $k <= $n; $k++ ) {
		$cand = $order[ ( $pos + $k ) % $n ];
		if ( in_array( $cand, $kept, true ) && $cand !== $self ) {
			return $cand;
		}
	}
	throw new RuntimeException( "no kept build to point to from $removed" );
}

/** Stored content must be one wp:html block. Wraps bare HTML (the redesign files may omit the wrapper). */
function ttl_pb_ensure_wrapped( string $html ): string {
	$html = trim( $html );
	if ( 0 === strpos( $html, '<!-- wp:html -->' ) ) {
		return $html;
	}
	return "<!-- wp:html -->\n" . $html . "\n<!-- /wp:html -->";
}

/**
 * Checks a page body from the redesign folder before it is planned for a write.
 *
 * @throws RuntimeException When it is not one wp:html block with a main element, or names a forbidden term.
 */
function ttl_pb_check_body( string $html, string $label ): void {
	if ( false === strpos( $html, '<main' ) ) {
		throw new RuntimeException( "$label: no <main> element" );
	}
	if ( 0 !== strpos( $html, '<!-- wp:html -->' ) || false === strpos( $html, '<!-- /wp:html -->' ) ) {
		throw new RuntimeException( "$label: not wrapped in one wp:html block" );
	}
	if ( preg_match( '/pakistan/i', $html ) ) {
		throw new RuntimeException( "$label: contains a forbidden term" );
	}
}

/** Text of the first h1, or null. */
function ttl_pb_h1( string $html ): ?string {
	if ( preg_match( '#<h1[^>]*>(.*?)</h1>#s', $html, $m ) ) {
		return trim( $m[1] );
	}
	return null;
}

/**
 * Replaces $old with $new. $old must occur exactly once.
 *
 * @throws RuntimeException When the count is not exactly 1.
 */
function ttl_pb_exact( string $html, string $old, string $new, string $label, array &$log ): string {
	$n     = substr_count( $html, $old );
	$log[] = sprintf( '  anchor %-34s matches=%d', $label, $n );
	if ( 1 !== $n ) {
		throw new RuntimeException( "anchor '$label': expected exactly 1 match, found $n" );
	}
	return str_replace( $old, $new, $html );
}

/**
 * Regex version of ttl_pb_exact: the pattern must match exactly once. $new is used literally.
 *
 * @throws RuntimeException When the count is not exactly 1.
 */
function ttl_pb_re_once( string $html, string $pattern, string $new, string $label, array &$log ): string {
	$count = 0;
	$out   = preg_replace_callback( $pattern, static fn( $m ) => $new, $html, -1, $count );
	$log[] = sprintf( '  anchor %-34s matches=%d', $label, (int) $count );
	if ( 1 !== $count || null === $out ) {
		throw new RuntimeException( "anchor '$label': expected exactly 1 match, found $count" );
	}
	return $out;
}

/**
 * Removes the block from $start up to and including the first $end after it. $start must occur exactly once.
 *
 * @throws RuntimeException When $start is not unique or $end is missing.
 */
function ttl_pb_cut_block( string $html, string $start, string $end, string $label, array &$log ): string {
	$n     = substr_count( $html, $start );
	$log[] = sprintf( '  anchor %-34s matches=%d', $label, $n );
	if ( 1 !== $n ) {
		throw new RuntimeException( "block '$label': expected exactly 1 start, found $n" );
	}
	$a = strpos( $html, $start );
	$b = strpos( $html, $end, $a );
	if ( false === $b ) {
		throw new RuntimeException( "block '$label': end marker missing" );
	}
	return substr( $html, 0, $a ) . substr( $html, $b + strlen( $end ) );
}

// ---- case studies ----

/** Case-study slug from a hub card block (its only /case-studies/ link). */
function ttl_pb_card_slug( string $block ): string {
	$n = preg_match_all( '#href="/case-studies/([^"/]+)/"#', $block, $h );
	if ( 1 !== $n ) {
		throw new RuntimeException( "hub card has $n case-study links, expected 1" );
	}
	return $h[1][0];
}

/**
 * Adds the "Our role" row as the last item of dl.cs-meta.
 *
 * @throws RuntimeException When the list is missing, not unique, or already has the row.
 */
function ttl_pb_add_our_role( string $html, array &$log ): string {
	$open  = '<dl class="cs-meta">';
	$n     = substr_count( $html, $open );
	$log[] = "  anchor dl.cs-meta                   matches=$n";
	if ( 1 !== $n ) {
		throw new RuntimeException( "dl.cs-meta: expected exactly 1 list, found $n" );
	}
	if ( false !== strpos( $html, '<dt>Our role</dt>' ) ) {
		throw new RuntimeException( 'dl.cs-meta already has an Our role row' );
	}
	$a = strpos( $html, $open );
	$b = strpos( $html, '</dl>', $a );
	if ( false === $b ) {
		throw new RuntimeException( 'dl.cs-meta is not closed' );
	}
	$log[] = '  Our role row added as the last item of dl.cs-meta';
	return substr( $html, 0, $b ) . TTL_PB_OUR_ROLE . substr( $html, $b );
}

/**
 * Re-points prev/next pager links that target a removed build to the next kept build in hub order.
 * The link title becomes that build's h1 (from $h1s, slug => h1 inner HTML).
 *
 * @param array<string,string> $h1s
 * @throws RuntimeException When a target has no known h1 or the title span is not unique.
 */
function ttl_pb_repoint_pager( string $html, array $h1s, string $self, array &$log ): string {
	$links = preg_match_all( '#<a class="cs-pager__link[^"]*" rel="(?:prev|next)" href="/case-studies/[^"/]+/">#', $html );
	$log[] = "  anchor pager links                  matches=$links";
	if ( 2 !== $links ) {
		throw new RuntimeException( "pager: expected 2 prev/next links, found $links" );
	}
	return preg_replace_callback(
		'#<a class="(cs-pager__link[^"]*)" rel="(prev|next)" href="/case-studies/([^"/]+)/">(.*?)</a>#s',
		static function ( $m ) use ( $h1s, $self, &$log ) {
			$target = $m[3];
			if ( ! in_array( $target, TTL_PB_REVIEW, true ) ) {
				return $m[0];
			}
			$new = ttl_pb_next_kept( $target, $self );
			if ( ! isset( $h1s[ $new ] ) || '' === $h1s[ $new ] ) {
				throw new RuntimeException( "pager: no h1 known for $new" );
			}
			$title = $h1s[ $new ];
			$count = 0;
			$inner = preg_replace_callback(
				'#<span class="cs-pager__title">[^<]*</span>#',
				static fn( $t ) => '<span class="cs-pager__title">' . $title . '</span>',
				$m[4],
				-1,
				$count
			);
			if ( 1 !== $count ) {
				throw new RuntimeException( "pager: expected 1 title span for $target, found $count" );
			}
			$log[] = "  pager {$m[2]}: /case-studies/$target/ -> /case-studies/$new/ (title from its h1)";
			return '<a class="' . $m[1] . '" rel="' . $m[2] . '" href="/case-studies/' . $new . '/">' . $inner . '</a>';
		},
		$html
	);
}

/**
 * Removes publisher or seller mentions from a store app page, and replaces its listing footnote.
 *
 * @throws RuntimeException On any anchor mismatch.
 */
function ttl_pb_store_edits( string $html, string $slug, array &$log ): string {
	$rules = TTL_PB_STORE[ $slug ];
	foreach ( $rules['text'] as $pair ) {
		$html = ttl_pb_exact( $html, $pair[0], '', $pair[1], $log );
	}
	foreach ( $rules['li'] as $pair ) {
		$html = ttl_pb_exact( $html, $pair[0], '', $pair[1], $log );
	}
	if ( $rules['publisher'] ) {
		$html = ttl_pb_cut_block( $html, '<div><dt>Publisher</dt>', '</dd></div>', 'Publisher row (wrapper div)', $log );
	}
	return ttl_pb_re_once( $html, '#<p class="container cs-footnote">Described from the public store[^<]*</p>#', TTL_PB_FOOTNOTE, 'store footnote', $log );
}

/**
 * Full transform of one kept or removed case study (its post_content, not yet unwrapped).
 *
 * @param array<string,string> $h1s slug => h1 inner HTML of every kept build
 * @return string
 * @throws RuntimeException On any anchor mismatch or failed post-check.
 */
function ttl_pb_transform_case( string $html, string $slug, array $h1s, array &$log ): string {
	$out = ttl_pb_exact( $html, 'Past build · ', 'Client build · ', 'eyebrow "Past build ·"', $log );
	$out = ttl_pb_exact( $out, '<a href="/case-studies/">Past builds</a>', '<a href="/case-studies/">Client builds</a>', 'breadcrumb link', $log );
	$out = ttl_pb_exact( $out, '"name":"Past builds"', '"name":"Client builds"', 'breadcrumb JSON-LD name', $log );
	$out = ttl_pb_exact( $out, '<h2 id="pager-title">More past builds</h2>', '<h2 id="pager-title">More client builds</h2>', 'pager heading', $log );
	$out = ttl_pb_exact( $out, '<a href="/case-studies/">All past builds</a>', '<a href="/case-studies/">All client builds</a>', 'pager all link', $log );
	$out = ttl_pb_add_our_role( $out, $log );
	$out = ttl_pb_repoint_pager( $out, $h1s, $slug, $log );
	if ( isset( TTL_PB_STORE[ $slug ] ) ) {
		$out = ttl_pb_store_edits( $out, $slug, $log );
	}
	$out = ttl_pb_marketing_edit( $out, $log );
	ttl_pb_assert_case_clean( $out, $slug );
	return $out;
}

/** Post-checks for a case study. @throws RuntimeException */
function ttl_pb_assert_case_clean( string $html, string $slug ): void {
	if ( false !== stripos( $html, 'past build' ) ) {
		throw new RuntimeException( "$slug: text 'past build' is still present" );
	}
	foreach ( TTL_PB_REVIEW as $r ) {
		if ( false !== strpos( $html, TTL_PB_CASE_PREFIX . $r . '/' ) ) {
			throw new RuntimeException( "$slug: still links to removed build $r" );
		}
	}
	if ( isset( TTL_PB_STORE[ $slug ] ) && preg_match( '/manzil|yogo\.dk|collectible events group/i', $html ) ) {
		throw new RuntimeException( "$slug: publisher or seller name is still present" );
	}
}

/** True when the case study already carries the change (second pass: nothing to do). */
function ttl_pb_case_is_applied( string $html, string $slug ): bool {
	if ( false === strpos( $html, '<dt>Our role</dt>' ) || false !== stripos( $html, 'past build' ) ) {
		return false;
	}
	foreach ( TTL_PB_REVIEW as $r ) {
		if ( false !== strpos( $html, TTL_PB_CASE_PREFIX . $r . '/' ) ) {
			return false;
		}
	}
	if ( isset( TTL_PB_STORE[ $slug ] ) && preg_match( '/manzil|yogo\.dk|collectible events group/i', $html ) ) {
		return false;
	}
	return array() === ttl_pb_marketing_residual( $html );
}

// ---- hub ----

/** Hub card blocks as [text, offset]. */
function ttl_pb_card_blocks( string $hub ): array {
	preg_match_all( '#<li>\s*<article class="card card--lift work-card">.*?</article>\s*</li>#s', $hub, $m, PREG_OFFSET_CAPTURE );
	return $m[0];
}

/** Slug => title (the card's h3 link text) for every card on the hub. */
function ttl_pb_hub_titles( string $hub ): array {
	preg_match_all( '#<h3>\s*<a href="/case-studies/([^"/]+)/">([^<]*)</a>#', $hub, $m, PREG_SET_ORDER );
	$out = array();
	foreach ( $m as $x ) {
		$out[ $x[1] ] = $x[2];
	}
	return $out;
}

/** The Singer Law card, same markup as the existing cards. */
function ttl_pb_singer_card(): string {
	return '<li><article class="card card--lift work-card"><div class="work-card__body">'
		. '<div class="work-card__tags"><span class="pill">AI &amp; automation</span></div>'
		. '<p class="csi-sector">Legal services, New Jersey</p>'
		. '<h3><a href="/case-studies/' . TTL_PB_SINGER_SLUG . '/">Singer Law LLC: AI-assisted intake</a></h3>'
		. '<p>Capture, AI triage and extraction, conflict and rule check, human approval, and CRM and case sync.</p>'
		. '<ul class="csi-tech" aria-label="Key technologies"><li>AI triage</li><li>Approval queue</li><li>CRM sync</li></ul>'
		. '<p class="csi-maturity">Built and maintained</p>'
		. '<span class="work-card__more" aria-hidden="true">Read about this build →</span>'
		. '</div></article></li>';
}

/** Number of card articles in the hub. */
function ttl_pb_hub_card_count( string $hub ): int {
	return preg_match_all( '#<article class="card card--lift work-card">#', $hub );
}

/** The number in the "Showing N client builds" count text (comments removed), or null. */
function ttl_pb_hub_count_text( string $hub ): ?int {
	$plain = str_replace( '<!-- -->', '', $hub );
	return preg_match( '#Showing (\d+) client builds#', $plain, $m ) ? (int) $m[1] : null;
}

/**
 * Hub page transform (post_content of page 11, not yet unwrapped).
 *
 * @throws RuntimeException On any anchor mismatch or failed post-check.
 */
function ttl_pb_transform_hub( string $hub, array &$log ): string {
	$blocks = ttl_pb_card_blocks( $hub );
	$log[]  = '  hub cards found: ' . count( $blocks );
	if ( 26 !== count( $blocks ) ) {
		throw new RuntimeException( 'hub: expected 26 cards, found ' . count( $blocks ) );
	}
	if ( in_array( ttl_pb_card_slug( $blocks[0][0] ), TTL_PB_REVIEW, true ) ) {
		throw new RuntimeException( 'hub: first card is a review build; insertion point not safe' );
	}

	// Remove the 8 review cards, from the bottom up so the offsets stay valid.
	$out  = $hub;
	$seen = array();
	for ( $i = count( $blocks ) - 1; $i >= 0; $i-- ) {
		list( $text, $off ) = $blocks[ $i ];
		$slug               = ttl_pb_card_slug( $text );
		if ( in_array( $slug, TTL_PB_REVIEW, true ) ) {
			$seen[ $slug ] = ( $seen[ $slug ] ?? 0 ) + 1;
			$out           = substr( $out, 0, $off ) . substr( $out, $off + strlen( $text ) );
		}
	}
	foreach ( TTL_PB_REVIEW as $r ) {
		$n     = $seen[ $r ] ?? 0;
		$log[] = sprintf( '  card %-46s matches=%d (removed)', $r, $n );
		if ( 1 !== $n ) {
			throw new RuntimeException( "hub: review card $r found $n times, expected 1" );
		}
	}

	// Singer Law card first.
	$first = $blocks[0][1];
	$out   = substr( $out, 0, $first ) . ttl_pb_singer_card() . substr( $out, $first );
	$log[] = '  Singer Law card inserted first';

	// Filter chips with no remaining card go.
	preg_match_all( '#<span class="pill">([^<]*)</span>#', $out, $pm );
	$pills = array_unique( $pm[1] );
	preg_match_all( '#<button type="button" class="csi-chip" aria-pressed="(?:true|false)">([^<]*)</button>#', $out, $cm, PREG_SET_ORDER );
	foreach ( $cm as $c ) {
		if ( 'All' === $c[1] ) {
			continue;
		}
		if ( in_array( $c[1], $pills, true ) ) {
			$log[] = "  chip {$c[1]}: kept (a remaining card uses it)";
			continue;
		}
		$log[] = "  chip {$c[1]}: no remaining card, removed";
		$n     = substr_count( $out, $c[0] );
		if ( 1 !== $n ) {
			throw new RuntimeException( "chip '{$c[1]}': expected 1 button, found $n" );
		}
		$out = str_replace( $c[0], '', $out );
	}

	$count = ttl_pb_hub_card_count( $out );
	$out   = ttl_pb_exact( $out, '<!-- -->26<!-- --> past <!-- -->builds', "<!-- -->$count<!-- --> client <!-- -->builds", "count text (26 -> $count)", $log );
	$out   = ttl_pb_exact( $out, '<p class="eyebrow">Past builds</p>', '<p class="eyebrow">Client builds</p>', 'eyebrow', $log );
	$out   = ttl_pb_exact( $out, '<h1>Things we have built</h1>', '<h1>Client builds</h1>', 'H1', $log );
	$out   = ttl_pb_re_once( $out, '#<p class="lead">[^<]*</p>#', '<p class="lead">' . TTL_PB_HUB_LEAD . '</p>', 'lead paragraph', $log );
	$out   = ttl_pb_exact( $out, '<h2 id="all-case-studies" class="visually-hidden">All past builds</h2>', '<h2 id="all-case-studies" class="visually-hidden">All client builds</h2>', 'visually hidden H2', $log );
	$out   = ttl_pb_exact( $out, 'aria-label="Filter past builds by category"', 'aria-label="Filter client builds by category"', 'filter aria-label', $log );
	$out   = ttl_pb_exact( $out, 'Past builds are described from the codebase or the public site. No client is named for private software builds and no metrics are claimed.', 'Clients are named only with permission. Screens use sample data and no metrics are claimed.', 'csi-note', $log );
	$out   = ttl_pb_exact( $out, '"name":"Past builds"', '"name":"Client builds"', 'breadcrumb JSON-LD name', $log );
	$out   = ttl_pb_exact( $out, '"name":"Past builds | TrustedTechLeader"', '"name":"Client builds | TrustedTechLeader"', 'CollectionPage name', $log );
	$out   = ttl_pb_exact( $out, '"description":"Real builds by TrustedTechLeader in CRM, automation, data and web, described from the code or live site. No marketing claims or invented numbers."', '"description":"' . TTL_PB_HUB_DESC . '"', 'CollectionPage description', $log );
	$out   = ttl_pb_marketing_edit( $out, $log );

	ttl_pb_assert_hub_clean( $out );
	return $out;
}

/** Post-checks for the hub. @throws RuntimeException */
function ttl_pb_assert_hub_clean( string $hub ): void {
	if ( false !== stripos( $hub, 'past build' ) ) {
		throw new RuntimeException( "hub: text 'past build' is still present" );
	}
	foreach ( TTL_PB_REVIEW as $r ) {
		if ( false !== strpos( $hub, TTL_PB_CASE_PREFIX . $r . '/' ) ) {
			throw new RuntimeException( "hub: still links to removed build $r" );
		}
	}
	$blocks = ttl_pb_card_blocks( $hub );
	if ( ttl_pb_card_slug( $blocks[0][0] ) !== TTL_PB_SINGER_SLUG ) {
		throw new RuntimeException( 'hub: Singer Law is not the first card' );
	}
	$count = ttl_pb_hub_card_count( $hub );
	if ( count( $blocks ) !== $count || ttl_pb_hub_count_text( $hub ) !== $count ) {
		throw new RuntimeException( "hub: count text (" . var_export( ttl_pb_hub_count_text( $hub ), true ) . ") does not equal card count ($count)" );
	}
	if ( preg_match( '/manzil|yogo\.dk|collectible events group/i', $hub ) ) {
		throw new RuntimeException( 'hub: publisher or seller name is still present' );
	}
}

/** True when the hub already carries the change. */
function ttl_pb_hub_is_applied( string $hub ): bool {
	if ( false !== stripos( $hub, 'past build' ) || false === strpos( $hub, 'Singer Law LLC: AI-assisted intake' ) ) {
		return false;
	}
	foreach ( TTL_PB_REVIEW as $r ) {
		if ( false !== strpos( $hub, TTL_PB_CASE_PREFIX . $r . '/' ) ) {
			return false;
		}
	}
	return array() === ttl_pb_marketing_residual( $hub );
}

// ---- marketing wording (kept case studies and hub) ----

/**
 * Edits that replace marketing framing. [old, new, label]. Each old text must occur once on a page it is
 * applied to (a page without it is skipped). The CTA entries cover the hub band and the case-study CTA.
 */
const TTL_PB_MARKETING_EDITS = array(
	array( 'class="cta-band__title">Want the same care on your marketing?</h2>', 'class="cta-band__title">Tell us the workflow that takes the most time.</h2>', 'hub CTA heading' ),
	array( '<p class="cta-band__body">We put the same attention into your content, ads, CRM and automation. Tell us what you need.</p>', '<p class="cta-band__body">A 20-minute call is enough to see whether a teardown is worth it.</p>', 'hub CTA paragraph' ),
	array( '<span>We look at your social, ads, website and follow-up.</span>', '<span>We look at your intake, admin work and the tools you use.</span>', 'hub CTA check item' ),
	array( '<a class="btn btn--primary cta-band__btn" href="/book/">Book a free 20-min call</a>', '<a class="btn btn--primary cta-band__btn" href="/book/">Book a discovery call</a>', 'hub CTA button' ),
	array( '<h2 id="cta-title">Want the same care on your marketing?</h2>', '<h2 id="cta-title">Tell us the workflow that takes the most time.</h2>', 'case CTA heading' ),
	array( '<p class="body-sm">We put the same attention into your content, ads, CRM and automation. Tell us what you need on a 20-minute call.</p>', '<p class="body-sm">A 20-minute call is enough to see whether a teardown is worth it.</p>', 'case CTA paragraph' ),
	array( '<a class="btn btn-dark btn-lg" href="/book/">Book a free 20-min call</a>', '<a class="btn btn-dark btn-lg" href="/book/">Book a discovery call</a>', 'case CTA button' ),
);

/**
 * Text that mentions marketing and is kept on purpose: it describes a client's audience or sector, not our work.
 * Key = text fragment, value = reason. Shown in the log as "marketing kept".
 */
const TTL_PB_MARKETING_KEEP = array(
	'Subscribers, content admins, and marketing and operations teams' => 'client audience',
	'Marketing and content creation'                                  => 'client sector label',
	'Marketing agencies and SEO'                                      => 'client sector label',
	'Sales agents, managers, marketing staff'                         => 'client audience (travel membership)',
	'Staff in sales, marketing and the office'                        => 'client staff (travel membership)',
	'Administrator, sales, marketing and office roles'                => 'client user roles (travel membership)',
	'Solo creators and small marketing teams'                         => 'client audience (carousel pipeline)',
	'Marketing assets'                                                => 'client product feature (programmatic SEO SaaS)',
	'MARKETING ASSETS'                                                => 'client product feature (programmatic SEO SaaS)',
	'Marketing needs landing pages, funnels and lifecycle emails'     => 'client product feature (wellness platform)',
	'Lets marketing launch new funnels and automations'               => 'client product feature (wellness platform)',
	'Marketing pages and workflows'                                 => 'client product feature (wellness platform)',
	'n8n workflows, marketing pages, CRM sync'                         => 'client product feature (wellness platform)',
	'static marketing pages published to object storage'               => 'client product feature (wellness platform)',
	'marketing assets (Remotion)'                                     => 'client product feature (programmatic SEO SaaS)',
);

/** Visible text nodes (outside scripts) that contain "marketing", trimmed and unique. */
function ttl_pb_marketing_nodes( string $html ): array {
	$plain = preg_replace( '#<script\b[^>]*>.*?</script>#s', '', $html );
	preg_match_all( '#>([^<]*)<#', (string) $plain, $m );
	$out = array();
	foreach ( $m[1] as $t ) {
		$t = trim( $t );
		if ( '' !== $t && false !== stripos( $t, 'marketing' ) ) {
			$out[ $t ] = true;
		}
	}
	return array_keys( $out );
}

/** Marketing text nodes that are not on the keep list. Empty when the page is clean. */
function ttl_pb_marketing_residual( string $html ): array {
	$left = array();
	foreach ( ttl_pb_marketing_nodes( $html ) as $node ) {
		$keep = false;
		foreach ( array_keys( TTL_PB_MARKETING_KEEP ) as $frag ) {
			if ( false !== strpos( $node, $frag ) ) {
				$keep = true;
				break;
			}
		}
		if ( ! $keep ) {
			$left[] = $node;
		}
	}
	return $left;
}

/**
 * Applies the marketing edits, logs every kept hit, and throws on any marketing text that is not kept.
 *
 * @throws RuntimeException On a duplicate edit anchor or an unreviewed marketing sentence.
 */
function ttl_pb_marketing_edit( string $html, array &$log ): string {
	foreach ( TTL_PB_MARKETING_EDITS as $e ) {
		$n = substr_count( $html, $e[0] );
		if ( 0 === $n ) {
			continue;
		}
		$html  = ttl_pb_exact( $html, $e[0], $e[1], 'marketing: ' . $e[2], $log );
	}
	foreach ( ttl_pb_marketing_nodes( $html ) as $node ) {
		foreach ( TTL_PB_MARKETING_KEEP as $frag => $why ) {
			if ( false !== strpos( $node, $frag ) ) {
				$log[] = "  marketing kept ($why): \"$node\"";
				break;
			}
		}
	}
	$left = ttl_pb_marketing_residual( $html );
	if ( $left ) {
		throw new RuntimeException( 'unreviewed marketing text: "' . implode( '" | "', $left ) . '"' );
	}
	return $html;
}

// ---- _ttl_head_meta (JSON list of {tag, attrs}) ----

/**
 * Sets content on the entries whose property (or name) is in $map. Entries that are not present are not added.
 * Empty input stays empty. Returns the input unchanged when nothing differs.
 *
 * @param array<string,string> $map property or name => content
 * @throws RuntimeException When the JSON is not a list.
 */
function ttl_pb_head_set( string $json, array $map ): string {
	if ( '' === $json ) {
		return $json;
	}
	$list = json_decode( $json, true );
	if ( ! is_array( $list ) || ( array() !== $list && ! array_is_list( $list ) ) ) {
		throw new RuntimeException( '_ttl_head_meta is not a JSON list' );
	}
	$changed = false;
	foreach ( $list as $i => $entry ) {
		if ( ! is_array( $entry ) || ! isset( $entry['attrs'] ) || ! is_array( $entry['attrs'] ) ) {
			continue;
		}
		$key = $entry['attrs']['property'] ?? ( $entry['attrs']['name'] ?? '' );
		if ( is_string( $key ) && isset( $map[ $key ] ) && ( $entry['attrs']['content'] ?? null ) !== $map[ $key ] ) {
			$list[ $i ]['attrs']['content'] = $map[ $key ];
			$changed                        = true;
		}
	}
	if ( ! $changed ) {
		return $json;
	}
	$out = json_encode( $list, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	if ( false === $out ) {
		throw new RuntimeException( '_ttl_head_meta re-encode failed' );
	}
	return $out;
}

/** Head map for a page: title and description for the four social and title tags, og:url for its canonical. */
function ttl_pb_head_map( string $title, string $desc, ?string $url = null ): array {
	$map = array(
		'og:title'            => $title,
		'og:description'      => $desc,
		'twitter:title'       => $title,
		'twitter:description' => $desc,
	);
	if ( null !== $url ) {
		$map['og:url'] = $url;
	}
	return $map;
}

// ---- backup merge (never overwrites a saved value) ----

/**
 * Merges a new backup fragment into the stored one. Saved values are never changed: a post entry only gains
 * the meta keys it does not already have, and a content or AIOSEO snapshot it does not already hold (null counts as not held). Menus and created IDs are added when absent.
 *
 * @return array{0: array, 1: string[]} The merged backup and the names added.
 */
function ttl_pb_merge_backup_into( array $old, array $new ): array {
	$out   = $old;
	$added = array();
	foreach ( (array) ( $new['posts'] ?? array() ) as $id => $entry ) {
		if ( ! isset( $out['posts'][ $id ] ) ) {
			$out['posts'][ $id ] = $entry;
			$added[]             = "post $id";
			continue;
		}
		$saved = $out['posts'][ $id ];
		foreach ( array( 'content', 'aioseo' ) as $field ) {
			if ( null === ( $saved[ $field ] ?? null ) && null !== ( $entry[ $field ] ?? null ) ) {
				$saved[ $field ] = $entry[ $field ];
				$added[]         = "post $id $field";
			}
		}
		foreach ( (array) ( $entry['meta'] ?? array() ) as $key => $value ) {
			if ( ! array_key_exists( $key, (array) ( $saved['meta'] ?? array() ) ) ) {
				$saved['meta'][ $key ] = $value;
				$added[]               = "post $id meta $key";
			}
		}
		$out['posts'][ $id ] = $saved;
	}
	foreach ( (array) ( $new['menus'] ?? array() ) as $loc => $value ) {
		if ( ! isset( $out['menus'][ $loc ] ) ) {
			$out['menus'][ $loc ] = $value;
			$added[]              = "menu $loc";
		}
	}
	foreach ( (array) ( $new['created'] ?? array() ) as $id ) {
		if ( ! in_array( $id, (array) ( $out['created'] ?? array() ), true ) ) {
			$out['created'][] = $id;
			$added[]          = "created $id";
		}
	}
	return array( $out, $added );
}

// ---- menus (theme fallback lists) ----

/**
 * Canonical tree from a theme fallback list (ttl_primary_fallback / ttl_footer_fallback).
 *
 * @return array<int, array{label:string, href:string, classes:string[], attr:string, children:array}>
 */
function ttl_pb_menu_desired( array $fallback ): array {
	$node = static function ( array $it ): array {
		return array(
			'label'    => trim( (string) $it['label'] ),
			'href'     => (string) $it['href'],
			'classes'  => array_values( array_filter( array_map( 'strval', (array) ( $it['classes'] ?? array() ) ), 'strlen' ) ),
			'attr'     => (string) ( $it['attr'] ?? '' ),
			'children' => array(),
		);
	};
	$out = array();
	foreach ( $fallback as $it ) {
		$top = $node( $it );
		foreach ( (array) ( $it['children'] ?? array() ) as $c ) {
			$top['children'][] = $node( $c );
		}
		$out[] = $top;
	}
	return $out;
}

/**
 * Canonical tree from menu item snapshots (id, title, url, parent, position, classes, attr_title).
 * Two levels: top-level items and their direct children, in menu order.
 */
function ttl_pb_menu_tree( array $items ): array {
	usort( $items, static fn( $a, $b ) => array( (int) $a['position'], (int) $a['id'] ) <=> array( (int) $b['position'], (int) $b['id'] ) );
	$node  = static function ( array $s ): array {
		return array(
			'label'    => trim( (string) $s['title'] ),
			'href'     => (string) $s['url'],
			'classes'  => array_values( array_filter( array_map( 'strval', (array) $s['classes'] ), 'strlen' ) ),
			'attr'     => (string) $s['attr_title'],
			'children' => array(),
		);
	};
	$out = array();
	$ids = array();
	foreach ( $items as $s ) {
		if ( 0 === (int) $s['parent'] ) {
			$out[]         = $node( $s );
			$ids[ $s['id'] ] = count( $out ) - 1;
		}
	}
	foreach ( $items as $s ) {
		if ( 0 !== (int) $s['parent'] && isset( $ids[ (int) $s['parent'] ] ) ) {
			$out[ $ids[ (int) $s['parent'] ] ]['children'][] = $node( $s );
		}
	}
	return $out;
}

/** True when the current items already match the desired tree (labels, URLs, classes, attributes, children). */
function ttl_pb_menu_same( array $items, array $desired ): bool {
	return ttl_pb_menu_tree( $items ) === $desired;
}
