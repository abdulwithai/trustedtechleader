<?php
/**
 * PHP half of the slot parity run (called by tests/slots-parity.mjs through wp eval-file). Reads the generated cases,
 * runs TTLB_Slots::compute_free_slots on each, and writes the slot lists (epoch milliseconds, by case id) as JSON.
 *
 * @package TTLB
 */

if ( ! defined( 'ABSPATH' ) ) {
	fwrite( STDERR, "Run through wp eval-file.\n" );
	exit( 2 );
}

$cases_file   = TTLB_DIR . 'tests/support/.parity-cases.json';
$results_file = TTLB_DIR . 'tests/support/.parity-results.json';
$cases        = json_decode( (string) file_get_contents( $cases_file ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- test helper, local file.
if ( ! is_array( $cases ) ) {
	fwrite( STDERR, "cases file unreadable\n" );
	exit( 2 );
}
$out = array();
foreach ( $cases as $c ) {
	$av = array(
		'meetingMinutes' => (int) $c['av']['meetingMinutes'],
		'bufferMinutes'  => (int) $c['av']['bufferMinutes'],
		'stepMinutes'    => (int) $c['av']['stepMinutes'],
		'minNoticeHours' => (int) $c['av']['minNoticeHours'],
		'maxDaysAhead'   => (int) $c['av']['maxDaysAhead'],
		// Already in the engine's shape ({startMin, endMin} per weekday), as the Node engine takes them.
		'workingHours'   => (array) $c['av']['workingHours'],
	);
	$busy = array();
	foreach ( (array) $c['busy'] as $b ) {
		$busy[] = array(
			'start' => (int) $b['start'],
			'end'   => (int) $b['end'],
		);
	}
	$slots          = TTLB_Slots::compute_free_slots( $av, (string) $c['tz'], (int) $c['nowMs'], (int) $c['fromMs'], (int) $c['toMs'], $busy );
	$out[ $c['id'] ] = array_map( 'intval', $slots );
}
file_put_contents( $results_file, json_encode( $out ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents -- test helper, local file.
echo 'PHP cases=' . count( $out ) . "\n";
