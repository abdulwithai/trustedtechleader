<?php
/**
 * Pure text transforms for the AI-automation repositioning. No WordPress calls, so plain php can load this file.
 * ai-repositioning.php (wp eval-file) and test-transform.php (plain php) both require it.
 *
 * Every text anchor must match exactly once inside its scope (a whole section, found by an attribute substring).
 * A mismatch throws RuntimeException; callers abort before any write.
 *
 * @package ttl-content
 */

const TTL_RP_HOME_TITLE          = 'AI Automation for Professional Service Firms | TrustedTechLeader';
const TTL_RP_HOME_DESC           = 'AI automation for professional service firms: intake and triage agents, workflow automation, chatbots on your own data and custom integrations. Free 20-min call.';
const TTL_RP_HOME_SLOGAN         = 'AI automation for professional service firms.';
const TTL_RP_MARKETING_SEO_TITLE = 'Done-for-you Marketing for US Small Businesses | TrustedTechLeader';
const TTL_RP_MARKETING_TITLE     = 'Marketing for US small businesses';
const TTL_RP_MARKETING_CANONICAL = 'https://trustedtechleader.com/marketing/';
const TTL_RP_MARKETING_FAQ_ID    = 'https://trustedtechleader.com/marketing/#faq';
const TTL_RP_NEW_KICKER          = '<span>AI automation for professional service firms</span>';
const TTL_RP_ARROW               = '<svg class="ha-arr" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14M13 6l6 6-6 6"></path></svg>';

const TTL_RP_HERO_SUB_OLD = 'TrustedTechLeader is a done-for-you marketing partner for US small businesses. We make your social content, run your ads, set up your CRM and automate your follow-ups. You talk straight to the people doing the work.';
const TTL_RP_HERO_SUB_NEW = 'TrustedTechLeader builds AI automation for US professional service firms: intake and triage agents, workflow automation, chatbots on your own data and custom integrations with the tools you already use. You talk straight to the people doing the work.';

/** Escapes & < > for text nodes. Quotes stay as typed, which is valid in element text. */
function ttl_rp_e( string $text ): string {
	return htmlspecialchars( $text, ENT_NOQUOTES, 'UTF-8' );
}

/**
 * Strips the single <!-- wp:html --> wrapper and returns the inner HTML.
 *
 * @throws RuntimeException When the content is not exactly one wp:html block.
 */
function ttl_rp_unwrap( string $content ): string {
	$open    = "<!-- wp:html -->\n";
	$close   = "\n<!-- /wp:html -->";
	$content = trim( $content );
	if ( 0 !== strpos( $content, $open ) || strlen( $content ) < strlen( $open ) + strlen( $close ) || substr( $content, -strlen( $close ) ) !== $close ) {
		throw new RuntimeException( 'post_content is not a single <!-- wp:html --> block' );
	}
	return substr( $content, strlen( $open ), -strlen( $close ) );
}

/** Puts the wp:html wrapper back around inner HTML. */
function ttl_rp_wrap( string $inner ): string {
	return "<!-- wp:html -->\n" . $inner . "\n<!-- /wp:html -->";
}

/** Counts <section> opening and </section> closing tags. */
function ttl_rp_section_balance( string $html ): array {
	return array(
		'open'  => (int) preg_match_all( '/<section\b[^>]*>/', $html ),
		'close' => substr_count( $html, '</section>' ),
	);
}

/** @throws RuntimeException When the section tags do not balance. */
function ttl_rp_assert_balanced( string $html, string $label ): void {
	$b = ttl_rp_section_balance( $html );
	if ( $b['open'] !== $b['close'] ) {
		throw new RuntimeException( "$label: <section> tags do not balance (open {$b['open']}, close {$b['close']})" );
	}
}

/**
 * Finds the one <section> whose opening tag contains $needle, and its end (depth-counted over nested sections).
 *
 * @return array{start:int, end:int, html:string}
 * @throws RuntimeException When the needle matches zero or several opening tags, or the section is not closed.
 */
function ttl_rp_find_section( string $html, string $needle ): array {
	preg_match_all( '/<section\b[^>]*>/', $html, $opening, PREG_OFFSET_CAPTURE );
	$hits = array();
	foreach ( $opening[0] as $tag ) {
		if ( false !== strpos( $tag[0], $needle ) ) {
			$hits[] = $tag[1];
		}
	}
	if ( 1 !== count( $hits ) ) {
		throw new RuntimeException( "section matching '$needle': expected 1 opening tag, found " . count( $hits ) );
	}
	$start = $hits[0];

	preg_match_all( '#<(/?)section\b[^>]*>#', $html, $tokens, PREG_OFFSET_CAPTURE );
	$depth = 0;
	$end   = -1;
	foreach ( $tokens[0] as $i => $tok ) {
		if ( $tok[1] < $start ) {
			continue;
		}
		$is_close = '/' === $tokens[1][ $i ][0];
		$depth   += $is_close ? -1 : 1;
		if ( 0 === $depth ) {
			$end = $tok[1] + strlen( $tok[0] );
			break;
		}
	}
	if ( -1 === $end ) {
		throw new RuntimeException( "section matching '$needle' has no closing </section>" );
	}
	return array(
		'start' => $start,
		'end'   => $end,
		'html'  => substr( $html, $start, $end - $start ),
	);
}

/** Replaces the byte range of a found section with $new. */
function ttl_rp_splice( string $html, array $section, string $new ): string {
	return substr( $html, 0, $section['start'] ) . $new . substr( $html, $section['end'] );
}

/**
 * Replaces $old with $new. $old must occur exactly once in $haystack.
 *
 * @throws RuntimeException When the count is not exactly 1.
 */
function ttl_rp_replace_exact( string $haystack, string $old, string $new, string $label ): string {
	$n = substr_count( $haystack, $old );
	if ( 1 !== $n ) {
		throw new RuntimeException( "anchor '$label': expected exactly 1 match, found $n" );
	}
	return str_replace( $old, $new, $haystack );
}

/**
 * Applies [old, new] pairs to a section's HTML. Each pair must match exactly once.
 *
 * @param array<int, array{0:string,1:string}> $pairs
 */
function ttl_rp_apply_anchors( string $section_html, array $pairs, string $label, array &$log ): string {
	foreach ( $pairs as $pair ) {
		$section_html = ttl_rp_replace_exact( $section_html, $pair[0], $pair[1], $label );
		$log[]        = "  $label: \"{$pair[0]}\" -> \"{$pair[1]}\"";
	}
	return $section_html;
}

/** Edits text anchors inside one section, leaving the rest of the page untouched. */
function ttl_rp_edit_anchors_in_section( string $html, string $needle, string $label, array $pairs, array &$log ): string {
	$section = ttl_rp_find_section( $html, $needle );
	$new     = ttl_rp_apply_anchors( $section['html'], $pairs, $label, $log );
	$log[]   = "section $label: found, text anchors edited";
	return ttl_rp_splice( $html, $section, $new );
}

/** Removes one whole section. */
function ttl_rp_remove_section( string $html, string $needle, string $label, array &$log ): string {
	$section = ttl_rp_find_section( $html, $needle );
	$log[]   = "section $label: found, removed (" . strlen( $section['html'] ) . ' bytes)';
	return ttl_rp_splice( $html, $section, '' );
}

/** Replaces one whole section with $new. */
function ttl_rp_replace_section( string $html, string $needle, string $new, string $label, array &$log ): string {
	$section = ttl_rp_find_section( $html, $needle );
	$log[]   = "section $label: found, replaced (" . strlen( $section['html'] ) . ' -> ' . strlen( $new ) . ' bytes)';
	return ttl_rp_splice( $html, $section, $new );
}

/** True when the homepage already carries the new kicker (the repositioning was applied). */
function ttl_rp_is_applied( string $inner ): bool {
	return false !== strpos( $inner, TTL_RP_NEW_KICKER );
}

/** The FAQ, in order. Questions and answers are the verbatim copy from the spec. */
function ttl_rp_faq_items(): array {
	return array(
		array( 'Does an AI intake agent give legal advice?', 'No. It collects the facts your team asks for and routes the inquiry. We write its scope and limits with you, and your staff make every decision.' ),
		array( 'Which tools can you connect?', 'The tools you already use, where they offer an API or a built-in integration: your CRM, practice- or case-management system, email, calendar and forms. We confirm what is possible on the call.' ),
		array( 'Where does our data go?', 'Automations run in your own accounts. Before anything goes live, we tell you which AI provider processes what and agree access and retention limits with you.' ),
		array( 'How fast can we start?', 'You get your plan and first deliverables within 7 days of kickoff. You approve them before anything goes live.' ),
		array( 'Is there a contract?', 'Monthly plans are month-to-month. Stop with 30 days’ notice.' ),
		array( 'Where are you based, and what time zone do you work in?', 'We work remotely with professional service firms across the United States. We keep US Eastern mornings and early afternoons open for calls.' ),
		array( 'How does payment work?', 'Software and AI usage fees go directly from you to the providers. Payment terms for one-time projects are set out in your quote.' ),
	);
}

/** Top-level footer Services children (label and href), in order. */
function ttl_rp_footer_children(): array {
	return array(
		array( 'Intake and triage agents', '/#intake-agents' ),
		array( 'Workflow automation', '/#workflow-automation' ),
		array( 'Chatbots on your own data', '/#chatbots' ),
		array( 'Custom integrations', '/#integrations' ),
	);
}

/** Builds the FAQ section (same markup as the live page). */
function ttl_rp_build_faq(): string {
	$items = '';
	foreach ( ttl_rp_faq_items() as $qa ) {
		$items .= '<details class="faq__item"><summary class="faq__q"><h3 style="margin:0;font:inherit;letter-spacing:inherit;color:inherit;text-wrap:wrap">' . ttl_rp_e( $qa[0] )
			. '</h3><svg class="faq__chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"></path></svg></summary>'
			. '<div class="faq__a"><p>' . ttl_rp_e( $qa[1] ) . '</p></div></details>';
	}
	return '<section id="faq" class="hb-sec hb-pad" aria-labelledby="faq-h"><div class="hb-inner"><div class="lb-split lb-split--sticky lb-faq"><div class="lb-split__head"><h2 id="faq-h">FAQ</h2></div><div class="lb-split__body"><div class="faq">'
		. $items . '</div></div></div></div></section>';
}

/** Pulls the three icon spans out of the live services section (order: Content and Ads, Search and Web, CRM). */
function ttl_rp_extract_icons( string $services_html ): array {
	$n = preg_match_all( '#<span class="ha-svc-ico">.*?</span>#s', $services_html, $m );
	if ( 3 !== $n ) {
		throw new RuntimeException( "services section: expected 3 icon spans, found $n" );
	}
	return $m[0];
}

/** One service row: icon, title, "more" link with visually hidden text, and the chips. */
function ttl_rp_svc_row( string $icon, string $title, string $href, string $label, array $chips ): string {
	$t   = ttl_rp_e( $title );
	$out = '<article class="ha-svc-row"><div class="ha-svc-head"><div class="ha-svc-headline">' . $icon . '<h3 class="ha-svc-title">' . $t . '</h3></div>'
		. '<a class="ha-svc-more" href="' . $href . '">' . ttl_rp_e( $label ) . '<span class="visually-hidden"> about ' . $t . '</span>' . TTL_RP_ARROW . '</a></div>'
		. '<ul class="ha-svc-list" data-reveal-group="">';
	foreach ( $chips as $chip ) {
		$out .= '<li class="ha-svc-item"' . ( isset( $chip[2] ) ? ' id="' . ttl_rp_e( $chip[2] ) . '"' : '' ) . '><span class="ha-svc-chip">' . ttl_rp_e( $chip[0] ) . '</span><p class="ha-svc-sum">' . ttl_rp_e( $chip[1] ) . '</p></li>';
	}
	return $out . '</ul></article>';
}

/** The new services section (same classes as the live one). */
function ttl_rp_build_services( string $icon_agents, string $icon_auto ): string {
	$row_agents = ttl_rp_svc_row(
		$icon_agents,
		'Agents & Chatbots',
		'#proof',
		'See an example',
		array(
			array( 'Intake and triage agents', 'Answer new inquiries, ask your screening questions and route each one to the right person.', 'intake-agents' ),
			array( 'Chatbots on your own data', 'Answers drawn from your own documents and policies, with limits on what the bot may say.', 'chatbots' ),
		)
	);
	$row_auto = ttl_rp_svc_row(
		$icon_auto,
		'Automation & Integrations',
		'/book/',
		'Talk it through',
		array(
			array( 'Workflow automation', 'Hand-offs, reminders, document requests and status updates that run on time without manual chasing.', 'workflow-automation' ),
			array( 'Custom integrations', 'Connect your CRM, practice-management system, email, calendar and forms so data moves without retyping.', 'integrations' ),
		)
	);
	return '<section id="services" aria-labelledby="services-h" class="ha-root ha-services"><div class="ha-services-inner">'
		. '<header class="ha-services-head"><h2 id="services-h" class="ha-services-h2">' . ttl_rp_e( "Four ways we take work off your team's desk" ) . '</h2>'
		. '<div class="ha-services-aside"><p class="ha-services-lead">' . ttl_rp_e( 'AI agents and automations, built around how your firm already works.' ) . '</p><span class="ha-services-pill">4 services</span></div></header>'
		. '<div class="ha-svc-groups">' . $row_agents . $row_auto . '</div>'
		. '<p class="ha-services-note">' . ttl_rp_e( 'Software and AI usage fees (AI models, automation tools) are paid directly by you, never part of our fee.' ) . '</p>'
		. '</div></section>';
}

/** The "example build" section that follows the services section. */
function ttl_rp_build_proof(): string {
	$items = array(
		array( 'An inquiry comes in.', 'A web form, chat or after-hours message reaches the intake agent instead of waiting in an inbox.' ),
		array( 'The agent asks your screening questions.', 'Practice area, key dates and the details your team needs for a conflict check. It does not give legal advice.' ),
		array( 'Triage routes it.', 'Each inquiry is tagged by practice area and urgency, logged in your CRM or case-management tool, and sent to the right person.' ),
		array( 'Your team decides.', 'A person reviews every inquiry and makes every decision about taking a matter.' ),
	);
	$lis = '';
	foreach ( $items as $i => $it ) {
		$lis .= '<li class="hb-why-item"><span aria-hidden="true" class="hb-why-num">' . ( $i + 1 ) . '</span><div class="hb-why-text"><h3 class="hb-why-title">' . ttl_rp_e( $it[0] )
			. '</h3><p class="hb-why-body">' . ttl_rp_e( $it[1] ) . '</p></div></li>';
	}
	return '<section id="proof" class="hb-sec hb-dk hb-pad" aria-labelledby="proof-h"><div class="hb-inner"><div class="lb-split"><div class="lb-split__head">'
		. '<p class="hb-eyebrow"><span aria-hidden="true" class="hb-bar"></span><span>Example build</span></p>'
		. '<h2 id="proof-h" class="hb-h2">What a law-firm intake automation looks like</h2>'
		. '<p class="hb-sub">' . ttl_rp_e( 'An example of the kind of system we build. It is not a client case study: no client, names or results are claimed.' ) . '</p>'
		. '</div><div class="lb-split__body"><ol class="hb-list-reset hb-why-list" data-reveal-group="">' . $lis . '</ol></div></div></div></section>';
}

/** FAQPage mainEntity nodes for the homepage JSON-LD. */
function ttl_rp_faq_nodes(): array {
	$out = array();
	foreach ( ttl_rp_faq_items() as $qa ) {
		$out[] = array(
			'@type'          => 'Question',
			'name'           => $qa[0],
			'acceptedAnswer' => array( '@type' => 'Answer', 'text' => $qa[1] ),
		);
	}
	return $out;
}

/**
 * Rewrites the leading <script type="application/ld+json"> block.
 * home: Organization slogan, description, knowsAbout; WebSite description; FAQPage items.
 * marketing: drops Organization and WebSite; FAQPage @id becomes /marketing/#faq.
 *
 * @throws RuntimeException When the block is missing, does not decode, or a node is missing.
 */
function ttl_rp_rewrite_jsonld( string $html, string $target, array &$log ): string {
	$open = '<script type="application/ld+json">';
	$at   = strpos( $html, $open );
	if ( false === $at ) {
		throw new RuntimeException( 'leading JSON-LD script not found' );
	}
	$body_start = $at + strlen( $open );
	$end        = strpos( $html, '</script>', $body_start );
	if ( false === $end ) {
		throw new RuntimeException( 'leading JSON-LD script is not closed' );
	}
	$data = json_decode( substr( $html, $body_start, $end - $body_start ), true );
	if ( JSON_ERROR_NONE !== json_last_error() || ! is_array( $data ) || ! isset( $data['@graph'] ) || ! is_array( $data['@graph'] ) ) {
		throw new RuntimeException( 'leading JSON-LD does not decode to an @graph: ' . json_last_error_msg() );
	}

	$graph = array();
	$org   = 0;
	$web   = 0;
	$faq   = 0;
	foreach ( $data['@graph'] as $node ) {
		if ( ! is_array( $node ) ) {
			$graph[] = $node;
			continue;
		}
		$types = isset( $node['@type'] ) ? (array) $node['@type'] : array();
		$is_org = in_array( 'Organization', $types, true );
		$is_web = in_array( 'WebSite', $types, true );
		$is_faq = in_array( 'FAQPage', $types, true );

		if ( 'home' === $target ) {
			if ( $is_org ) {
				$node['slogan']      = TTL_RP_HOME_SLOGAN;
				$node['description'] = TTL_RP_HOME_DESC;
				$node['knowsAbout']  = array( 'AI intake and triage agents', 'Workflow automation', 'Chatbots on your own data', 'Custom integrations' );
				$org++;
			} elseif ( $is_web ) {
				$node['description'] = TTL_RP_HOME_DESC;
				$web++;
			} elseif ( $is_faq ) {
				$node['mainEntity'] = ttl_rp_faq_nodes();
				$faq++;
			}
			$graph[] = $node;
		} else {
			if ( $is_org || $is_web ) {
				$is_org ? $org++ : $web++;
				continue;
			}
			if ( $is_faq ) {
				$node['@id'] = TTL_RP_MARKETING_FAQ_ID;
				$faq++;
			}
			$graph[] = $node;
		}
	}

	if ( 'home' === $target && ( 1 !== $org || 1 !== $web || 1 !== $faq ) ) {
		throw new RuntimeException( "home JSON-LD: expected 1 Organization, 1 WebSite and 1 FAQPage (found $org, $web, $faq)" );
	}
	if ( 'marketing' === $target && ( 1 !== $faq || 1 !== $org || 1 !== $web ) ) {
		throw new RuntimeException( "marketing JSON-LD: expected 1 FAQPage and 1 each of Organization and WebSite to drop (found $faq FAQPage)" );
	}

	$data['@graph'] = $graph;
	$json           = json_encode( $data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	if ( false === $json ) {
		throw new RuntimeException( 'JSON-LD re-encode failed' );
	}
	$log[] = 'JSON-LD (' . $target . '): ' . ( 'home' === $target
		? 'Organization slogan, description, knowsAbout; WebSite description; FAQPage replaced with 7 items'
		: 'Organization and WebSite removed; FAQPage @id set to ' . TTL_RP_MARKETING_FAQ_ID );

	return substr( $html, 0, $at ) . $open . $json . '</script>' . substr( $html, $end + strlen( '</script>' ) );
}

/** Pulls the icon spans out of the services section, then rebuilds it with the proof section after it. */
function ttl_rp_replace_services( string $html, array &$log ): string {
	$section = ttl_rp_find_section( $html, 'id="services"' );
	$icons   = ttl_rp_extract_icons( $section['html'] );
	$new     = ttl_rp_build_services( $icons[2], $icons[0] ) . ttl_rp_build_proof();
	$log[]   = 'section services: found, replaced by 4 chips in 2 rows, followed by new section #proof';
	return ttl_rp_splice( $html, $section, $new );
}

/**
 * Homepage head meta: og:title, og:description, twitter:title, twitter:description (only those present).
 * Returns the input unchanged when nothing matches.
 *
 * @throws RuntimeException When the JSON is not a list.
 */
function ttl_rp_home_head_meta( string $json, string $title, string $desc ): string {
	if ( '' === $json ) {
		return $json;
	}
	$list = json_decode( $json, true );
	if ( ! is_array( $list ) ) {
		throw new RuntimeException( '_ttl_head_meta is not a JSON list' );
	}
	$map     = array(
		'og:title'            => $title,
		'og:description'      => $desc,
		'twitter:title'       => $title,
		'twitter:description' => $desc,
	);
	$changed = false;
	foreach ( $list as $i => $entry ) {
		if ( ! is_array( $entry ) || ! isset( $entry['attrs'] ) || ! is_array( $entry['attrs'] ) ) {
			continue;
		}
		$key = $entry['attrs']['property'] ?? ( $entry['attrs']['name'] ?? '' );
		if ( is_string( $key ) && isset( $map[ $key ] ) ) {
			$list[ $i ]['attrs']['content'] = $map[ $key ];
			$changed                        = true;
		}
	}
	if ( ! $changed ) {
		return $json;
	}
	$out = json_encode( $list, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	if ( false === $out ) {
		throw new RuntimeException( 'home head meta re-encode failed' );
	}
	return $out;
}

/**
 * Marketing head meta: the old home list with og:url set to the marketing canonical (only if og:url is present).
 *
 * @throws RuntimeException When the JSON is not a list.
 */
function ttl_rp_marketing_head_meta( string $json, string $canonical ): string {
	if ( '' === $json ) {
		return $json;
	}
	$list = json_decode( $json, true );
	if ( ! is_array( $list ) ) {
		throw new RuntimeException( '_ttl_head_meta (home, original) is not a JSON list' );
	}
	$changed = false;
	foreach ( $list as $i => $entry ) {
		if ( is_array( $entry ) && isset( $entry['attrs']['property'] ) && 'og:url' === $entry['attrs']['property'] ) {
			$list[ $i ]['attrs']['content'] = $canonical;
			$changed                        = true;
		}
	}
	if ( ! $changed ) {
		return $json;
	}
	$out = json_encode( $list, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	if ( false === $out ) {
		throw new RuntimeException( 'marketing head meta re-encode failed' );
	}
	return $out;
}

/**
 * Homepage transform. Input is the inner HTML of the home <main> (no wp:html wrapper).
 *
 * @return array{html:string, log:string[]}
 * @throws RuntimeException On any anchor mismatch, or when the home is already repositioned.
 */
function ttl_rp_transform_home( string $inner ): array {
	$log = array();
	ttl_rp_assert_balanced( $inner, 'home (input)' );
	if ( ttl_rp_is_applied( $inner ) ) {
		throw new RuntimeException( 'home already carries the new kicker: transform refused' );
	}

	$hero = array(
		array( '<span>Done-for-you marketing for US small businesses</span>', TTL_RP_NEW_KICKER ),
		array( 'Marketing for your small business,', 'AI automation for your firm,' ),
		array( '<span class="ha-hl-text">done for you.</span>', '<span class="ha-hl-text">built for you.</span>' ),
		array( TTL_RP_HERO_SUB_OLD, TTL_RP_HERO_SUB_NEW ),
	);

	$html = ttl_rp_edit_anchors_in_section( $inner, 'id="top"', 'hero', $hero, $log );
	$html = ttl_rp_remove_section( $html, 'id="reels"', 'reels ("Fresh from the feed")', $log );
	$html = ttl_rp_remove_section( $html, 'class="ha-root ha-tools"', 'channels and tools strip', $log );
	$html = ttl_rp_remove_section( $html, 'id="content-engine"', 'content engine', $log );
	$html = ttl_rp_replace_services( $html, $log );

	$html = ttl_rp_edit_anchors_in_section( $html, 'aria-labelledby="why-h"', 'why', array(
		array( 'The people who make your content, ads and automations are the people on your call.', 'The people who build your agents and automations are the people on your call.' ),
		array( 'Your social profiles, ad accounts, CRM and data stay yours. If we stop working together, you keep it all.', 'Your accounts, data, prompts and workflows stay yours. If we stop working together, you keep it all.' ),
	), $log );

	$html = ttl_rp_edit_anchors_in_section( $html, 'id="how"', 'how it works', array(
		array( 'Your content, ads, CRM and follow-ups keep running. You get a short report on what was done.', 'Your agents and automations keep running. You get a short report on what was done.' ),
	), $log );

	$html = ttl_rp_edit_anchors_in_section( $html, 'aria-labelledby="founding-h"', 'founding', array(
		array( 'we have no marketing results or client testimonials', 'we have no client results or testimonials' ),
	), $log );

	$html = ttl_rp_replace_section( $html, 'id="faq"', ttl_rp_build_faq(), 'FAQ (7 items)', $log );

	$html = ttl_rp_edit_anchors_in_section( $html, 'id="book"', 'CTA band', array(
		array( 'Let&#x27;s talk about your marketing.', 'Let&#x27;s talk about your firm&#x27;s workflows.' ),
		array( 'We look at your social, ads, website and follow-up.', 'We look at your intake, admin work and the tools you use.' ),
	), $log );

	$html = ttl_rp_rewrite_jsonld( $html, 'home', $log );
	ttl_rp_assert_balanced( $html, 'home (output)' );

	return array( 'html' => $html, 'log' => $log );
}

/**
 * /marketing transform. Input is the ORIGINAL home inner HTML. Output: same page without the reels section,
 * with the Organization and WebSite nodes removed from the JSON-LD.
 *
 * @return array{html:string, log:string[]}
 * @throws RuntimeException On any anchor mismatch.
 */
function ttl_rp_transform_marketing( string $original_inner ): array {
	$log = array();
	ttl_rp_assert_balanced( $original_inner, 'home (original, for marketing)' );
	$html = ttl_rp_remove_section( $original_inner, 'id="reels"', 'reels ("Fresh from the feed")', $log );
	$html = ttl_rp_rewrite_jsonld( $html, 'marketing', $log );
	ttl_rp_assert_balanced( $html, 'marketing (output)' );
	return array( 'html' => $html, 'log' => $log );
}
