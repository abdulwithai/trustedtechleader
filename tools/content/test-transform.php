<?php
/**
 * Plain-PHP checks for the repositioning transforms. No WordPress.
 *
 *   php tools/content/test-transform.php path/to/live-main.html
 *
 * Prints PASS or FAIL per assertion. Exits 1 on any failure. Expected copy is written out here from the spec,
 * not read back from the library.
 */

require_once __DIR__ . '/lib-repositioning.php';

$path = isset( $argv[1] ) ? $argv[1] : '';
if ( '' === $path || ! is_readable( $path ) ) {
	fwrite( STDERR, "usage: php test-transform.php <path to live-main.html>\n" );
	exit( 2 );
}
$inner = file_get_contents( $path );

$failures = 0;
$check    = static function ( string $name, bool $ok, string $detail = '' ) use ( &$failures ): void {
	if ( ! $ok ) {
		++$failures;
	}
	echo ( $ok ? 'PASS' : 'FAIL' ) . ': ' . $name . ( ! $ok && '' !== $detail ? ' (' . $detail . ')' : '' ) . "\n";
};

$expected_faq = array(
	'Does an AI intake agent give legal advice?',
	'Which tools can you connect?',
	'Where does our data go?',
	'How fast can we start?',
	'Is there a contract?',
	'Where are you based, and what time zone do you work in?',
	'How does payment work?',
);
$new_chips    = array(
	'Intake and triage agents',
	'Chatbots on your own data',
	'Workflow automation',
	'Custom integrations',
);
$new_sub      = 'TrustedTechLeader builds AI automation for US professional service firms: intake and triage agents, workflow automation, chatbots on your own data and custom integrations with the tools you already use. You talk straight to the people doing the work.';
$old_kicker   = 'Done-for-you marketing for US small businesses';

try {
	$result = ttl_rp_transform_home( $inner );
	$home   = $result['html'];
	$check( 'home transform runs without anchor mismatch', true );
} catch ( RuntimeException $e ) {
	$check( 'home transform runs without anchor mismatch', false, $e->getMessage() );
	exit( 1 );
}

try {
	$mkt = ttl_rp_transform_marketing( $inner )['html'];
	$check( 'marketing transform runs without anchor mismatch', true );
} catch ( RuntimeException $e ) {
	$check( 'marketing transform runs without anchor mismatch', false, $e->getMessage() );
	exit( 1 );
}

// ---- home: hero copy ----
$check( 'home: new kicker present', false !== strpos( $home, '<span>AI automation for professional service firms</span>' ) );
$check( 'home: new H1 present', false !== strpos( $home, 'AI automation for your firm,' ) && false !== strpos( $home, '<span class="ha-hl-text">built for you.</span>' ) );
$check( 'home: new sub present', false !== strpos( $home, $new_sub ) );
$check( 'home: old kicker absent', false === strpos( $home, $old_kicker ) );
$check( 'home: figcaption kept', false !== strpos( $home, '<figcaption class="ha-scene-cap">Sample names and messages for illustration.</figcaption>' ) );

// ---- home: removed sections ----
$check( 'home: no "Fresh from the feed"', false === strpos( $home, 'Fresh from the feed' ) );
$check( 'home: no id="reels"', false === strpos( $home, 'id="reels"' ) );
$check( 'home: no ha-tools', false === strpos( $home, 'ha-tools' ) );
$check( 'home: no id="content-engine"', false === strpos( $home, 'id="content-engine"' ) );

// ---- home: services and proof ----
$svc_section = ttl_rp_find_section( $home, 'id="services"' );
$svc         = $svc_section['html'];
$chips_ok    = true;
foreach ( $new_chips as $chip ) {
	if ( false === strpos( $svc, '<span class="ha-svc-chip">' . $chip . '</span>' ) ) {
		$chips_ok = false;
	}
}
$check( 'services: 4 new chips present', $chips_ok );
$check( 'services: no SEO, GEO, AEO or Google Business Profile', 0 === preg_match( '/\b(SEO|GEO|AEO)\b|Google Business Profile/', $svc ) );
$after_services = substr( $home, $svc_section['end'], 40 );
$check( 'proof: id="proof" section directly after services', 0 === strpos( $after_services, '<section id="proof"' ), substr( $after_services, 0, 30 ) );

// ---- home: FAQ and JSON-LD ----
$faq_section = ttl_rp_find_section( $home, 'id="faq"' );
$check( 'FAQ: 7 items in the section', 7 === substr_count( $faq_section['html'], 'class="faq__item"' ) );
preg_match_all( '#<h3 style="[^"]*">([^<]*)</h3>#', $faq_section['html'], $hm );
$check( 'FAQ: questions match the spec, in order', $hm[1] === $expected_faq, implode(' | ', $hm[1]) );

preg_match( '#<script type="application/ld\+json">(.*?)</script>#s', $home, $jm );
$data = isset( $jm[1] ) ? json_decode( $jm[1], true ) : null;
$check( 'JSON-LD: leading script decodes', is_array( $data ) && JSON_ERROR_NONE === json_last_error() );
$faq_node = null;
$org_node = null;
if ( is_array( $data ) && isset( $data['@graph'] ) ) {
	foreach ( $data['@graph'] as $node ) {
		$types = isset( $node['@type'] ) ? (array) $node['@type'] : array();
		if ( in_array( 'FAQPage', $types, true ) ) {
			$faq_node = $node;
		}
		if ( in_array( 'Organization', $types, true ) ) {
			$org_node = $node;
		}
	}
}
$json_questions = array();
if ( $faq_node ) {
	foreach ( $faq_node['mainEntity'] as $q ) {
		$json_questions[] = $q['name'];
	}
}
$check( 'JSON-LD FAQPage: same 7 questions in order', $json_questions === $expected_faq, implode(' | ', $json_questions) );
$check( 'JSON-LD Organization: new slogan', is_array( $org_node ) && 'AI automation for professional service firms.' === $org_node['slogan'] );

// ---- home: section balance ----
$hb = ttl_rp_section_balance( $home );
$check( 'home: section tags balanced', $hb['open'] === $hb['close'], "open {$hb['open']}, close {$hb['close']}" );

// ---- marketing ----
$check( 'marketing: keeps old kicker', false !== strpos( $mkt, $old_kicker ) );
$check( 'marketing: keeps ha-tools', false !== strpos( $mkt, 'ha-tools' ) );
$check( 'marketing: keeps content-engine', false !== strpos( $mkt, 'id="content-engine"' ) );
$check( 'marketing: no id="reels"', false === strpos( $mkt, 'id="reels"' ) );
$check( 'marketing: no "Fresh from the feed"', false === strpos( $mkt, 'Fresh from the feed' ) );

preg_match( '#<script type="application/ld\+json">(.*?)</script>#s', $mkt, $mm );
$mdata = isset( $mm[1] ) ? json_decode( $mm[1], true ) : null;
$mtypes = array();
$mfaq_id = '';
if ( is_array( $mdata ) && isset( $mdata['@graph'] ) ) {
	foreach ( $mdata['@graph'] as $node ) {
		$types = isset( $node['@type'] ) ? (array) $node['@type'] : array();
		$mtypes = array_merge( $mtypes, $types );
		if ( in_array( 'FAQPage', $types, true ) ) {
			$mfaq_id = (string) ( $node['@id'] ?? '' );
		}
	}
}
$check( 'marketing JSON-LD decodes', is_array( $mdata ) );
$check( 'marketing JSON-LD: no Organization or WebSite', ! in_array( 'Organization', $mtypes, true ) && ! in_array( 'WebSite', $mtypes, true ) );
$check( 'marketing JSON-LD: FAQ @id ends /marketing/#faq', '' !== $mfaq_id && substr( $mfaq_id, -strlen( '/marketing/#faq' ) ) === '/marketing/#faq', $mfaq_id );
$mb = ttl_rp_section_balance( $mkt );
$check( 'marketing: section tags balanced', $mb['open'] === $mb['close'], "open {$mb['open']}, close {$mb['close']}" );

echo $failures === 0 ? "ALL PASS\n" : "$failures FAILED\n";
exit( $failures === 0 ? 0 : 1 );
