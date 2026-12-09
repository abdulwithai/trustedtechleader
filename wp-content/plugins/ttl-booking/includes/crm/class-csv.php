<?php
/**
 * CSV cells as booking-server/src/crm/store.mjs (leads) and booking-server/src/features/forms/csv.mjs (forms) write them.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * RFC 4180 quoting with CRLF line ends. Spreadsheet formulas are neutralised with a leading apostrophe, so a visitor
 * cannot run a formula on the owner's machine. Phone-style numbers such as "+1 555 0100" are left alone.
 */
final class TTLB_Csv {

	/** Leads: a formula starts with = + - @ after optional blanks. */
	const LEADS_FORMULA = '/^[\t\r\n ]*[=+\-@]/';

	/** Forms: as the leads rule, and also a cell that starts with a tab or carriage return. */
	const FORMS_FORMULA = '/^([\t\r\n ]*[=+\-@]|[\t\r])/';

	/** Phone-style numbers: optional plus, then digits, blanks, brackets, hyphens and dots (three or more characters). */
	const PLAIN_NUMBER = '/^\+?[0-9 ()\-.]{3,}$/';

	/**
	 * One cell. Arrays and objects become compact JSON, as JSON.stringify does in the Node code.
	 *
	 * @param mixed $value Cell value.
	 * @param bool  $forms Use the forms rule (default: leads rule).
	 * @return string
	 */
	public static function cell( $value, bool $forms = false ): string {
		if ( null === $value ) {
			return '';
		}
		if ( is_array( $value ) || is_object( $value ) ) {
			$out = (string) json_encode( $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
		} elseif ( is_bool( $value ) ) {
			$out = $value ? 'true' : 'false';
		} elseif ( is_float( $value ) ) {
			$out = rtrim( rtrim( sprintf( '%.10F', $value ), '0' ), '.' );
		} else {
			$out = (string) $value;
		}
		$rule = $forms ? self::FORMS_FORMULA : self::LEADS_FORMULA;
		if ( 1 === preg_match( $rule, $out ) && 1 !== preg_match( self::PLAIN_NUMBER, $out ) ) {
			$out = "'" . $out;
		}
		return 1 === preg_match( '/[",\r\n]/', $out ) ? '"' . str_replace( '"', '""', $out ) . '"' : $out;
	}

	/**
	 * A whole CSV document: header row, then one row per entry, CRLF after every row (including the last).
	 *
	 * @param string[]              $header Header cells, already labelled.
	 * @param array<int,array<int,mixed>> $rows   Each row: list of cell values in header order.
	 * @param bool                  $forms  Use the forms formula rule.
	 * @return string
	 */
	public static function document( array $header, array $rows, bool $forms = false ): string {
		$lines = array();
		$lines[] = implode( ',', array_map( static fn( $c ) => self::cell( $c, $forms ), $header ) );
		foreach ( $rows as $row ) {
			$lines[] = implode( ',', array_map( static fn( $c ) => self::cell( $c, $forms ), $row ) );
		}
		return implode( "\r\n", $lines ) . "\r\n";
	}
}
