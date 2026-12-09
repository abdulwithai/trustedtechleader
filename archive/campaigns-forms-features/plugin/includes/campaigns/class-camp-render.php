<?php
/**
 * Merge fields and email rendering. Port of booking-server/src/features/campaigns/render.mjs.
 *
 * Every merged value is HTML-escaped, and the template's own text is escaped too, so a merge value can never add markup.
 * The footer (unsubscribe link and postal address) is always present, and rendering refuses without a postal address.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class TTLB_Camp_Render {

	/** Merge fields that templates may use. Anything else is refused. */
	const MERGE_FIELDS = array( 'name', 'firstName', 'company' );

	/** Maximum subject length in characters. */
	const SUBJECT_MAX = 200;

	/** Maximum body length in characters. */
	const BODY_MAX = 10000;

	/** Merge token pattern: a field name between double braces, spaces allowed. */
	const MERGE_RE = '/\{\{\s*([A-Za-z]+)\s*\}\}/';

	/**
	 * HTML escaping of the five characters, with the same entities as escapeHtml in render.mjs.
	 *
	 * @param mixed $value Input.
	 * @return string
	 */
	public static function escape( $value ): string {
		return str_replace(
			array( '&', '<', '>', '"', "'" ),
			array( '&amp;', '&lt;', '&gt;', '&quot;', '&#39;' ),
			(string) $value
		);
	}

	/**
	 * Single-line text: control characters become spaces, whitespace is collapsed, the result is trimmed and clipped.
	 *
	 * @param mixed $value Input.
	 * @param int   $max   Maximum characters.
	 * @return string
	 */
	public static function one_line( $value, int $max ): string {
		$text = (string) preg_replace( '/[\x00-\x1f\x7f]/', ' ', (string) $value );
		$text = (string) preg_replace( '/\s+/u', ' ', $text );
		return TTLB_Util::clip( trim( $text ), $max );
	}

	/**
	 * Merge values for one lead. firstName is the first word of the name, or "there" when the name is empty.
	 *
	 * @param string $name    Lead name.
	 * @param string $company Lead company.
	 * @return array{name:string,firstName:string,company:string}
	 */
	public static function merge_values( string $name, string $company ): array {
		$clean = self::one_line( $name, 200 );
		$first = explode( ' ', $clean )[0];
		return array(
			'name'      => $clean,
			'firstName' => '' !== $first ? $first : 'there',
			'company'   => self::one_line( $company, 200 ),
		);
	}

	/**
	 * Merge fields used in a text that are not supported, in order of appearance without repeats.
	 *
	 * @param string $text Template text.
	 * @return string[]
	 */
	public static function unknown_merge_fields( string $text ): array {
		$unknown = array();
		if ( 0 === preg_match_all( self::MERGE_RE, $text, $matches ) ) {
			return $unknown;
		}
		foreach ( $matches[1] as $field ) {
			if ( ! in_array( $field, self::MERGE_FIELDS, true ) && ! in_array( $field, $unknown, true ) ) {
				$unknown[] = $field;
			}
		}
		return $unknown;
	}

	/**
	 * Template text with merge values. Escaped when $html is true; plain text otherwise.
	 *
	 * @param string               $text   Template text.
	 * @param array<string,string> $values Merge values.
	 * @param bool                 $html   Escape for HTML output.
	 * @return string
	 */
	public static function inline( string $text, array $values, bool $html = false ): string {
		$out  = '';
		$last = 0;
		if ( preg_match_all( self::MERGE_RE, $text, $matches, PREG_SET_ORDER | PREG_OFFSET_CAPTURE ) > 0 ) {
			foreach ( $matches as $match ) {
				$start   = (int) $match[0][1];
				$literal = substr( $text, $last, $start - $last );
				$out    .= $html ? self::escape( $literal ) : $literal;
				$value   = $values[ $match[1][0] ] ?? '';
				$out    .= $html ? self::escape( $value ) : $value;
				$last    = $start + strlen( $match[0][0] );
			}
		}
		$rest = (string) substr( $text, $last );
		return $out . ( $html ? self::escape( $rest ) : $rest );
	}

	/**
	 * Paragraphs are separated by blank lines.
	 *
	 * @param string $body Template body.
	 * @return string[]
	 */
	public static function paragraphs( string $body ): array {
		$normal = str_replace( array( "\r\n", "\r" ), "\n", $body );
		$parts  = preg_split( '/\n\s*\n/', $normal ) ?: array();
		$out    = array();
		foreach ( $parts as $part ) {
			$part = trim( $part );
			if ( '' !== $part ) {
				$out[] = $part;
			}
		}
		return $out;
	}

	/**
	 * Builds the subject, HTML and text parts for one recipient. The footer always has the unsubscribe link and the address.
	 *
	 * @param string               $body            Template body.
	 * @param string               $subject         Template subject.
	 * @param array<string,string> $values          Merge values.
	 * @param string               $unsubscribe_url Signed unsubscribe link for this recipient.
	 * @param string               $address         Postal address (required).
	 * @return array{subject:string,html:string,text:string}
	 * @throws RuntimeException When no postal address is configured.
	 */
	public static function email( string $body, string $subject, array $values, string $unsubscribe_url, string $address ): array {
		if ( '' === $address ) {
			throw new RuntimeException( 'A postal address is required to render campaign email' );
		}
		$paragraphs = self::paragraphs( $body );
		$html_parts = array();
		foreach ( $paragraphs as $paragraph ) {
			$lines        = array_map(
				static function ( string $line ) use ( $values ): string {
					return self::inline( $line, $values, true );
				},
				explode( "\n", $paragraph )
			);
			$html_parts[] = '<p>' . implode( '<br>', $lines ) . '</p>';
		}
		$text_parts = array();
		foreach ( $paragraphs as $paragraph ) {
			$text_parts[] = self::inline( $paragraph, $values );
		}

		$url  = self::escape( $unsubscribe_url );
		$html = implode(
			"\n",
			array_merge(
				array(
					'<!doctype html>',
					'<html><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a">',
				),
				array( implode( "\n", $html_parts ) ),
				array(
					'<hr style="border:none;border-top:1px solid #ddd;margin:24px 0">',
					'<p style="font-size:12px;color:#555">You are receiving this because you contacted TrustedTechLeader. ',
					'To stop receiving these emails, <a href="' . $url . '">unsubscribe</a>.</p>',
					'<p style="font-size:12px;color:#555">' . self::escape( $address ) . '</p>',
					'</body></html>',
				)
			)
		);
		$text = implode(
			"\n",
			array(
				implode( "\n\n", $text_parts ),
				'',
				'--',
				'You are receiving this because you contacted TrustedTechLeader.',
				'To stop receiving these emails, unsubscribe here: ' . $unsubscribe_url,
				$address,
			)
		);
		$rendered_subject = TTLB_Util::clip( self::inline( self::one_line( $subject, self::SUBJECT_MAX ), $values ), self::SUBJECT_MAX );
		return array(
			'subject' => $rendered_subject,
			'html'    => $html,
			'text'    => $text,
		);
	}

	/**
	 * Problems with a template's subject and body (empty when valid).
	 *
	 * @param string $subject Subject.
	 * @param string $body    Body.
	 * @return string[]
	 */
	public static function template_problems( string $subject, string $body ): array {
		$problems = array();
		$bad      = array_values( array_unique( array_merge( self::unknown_merge_fields( $subject ), self::unknown_merge_fields( $body ) ) ) );
		if ( array() !== $bad ) {
			$list       = implode( ', ', array_map( static function ( string $f ): string { return '{{' . $f . '}}'; }, $bad ) );
			$problems[] = 'Unknown merge field' . ( count( $bad ) > 1 ? 's' : '' ) . ': ' . $list . '. Use {{name}}, {{firstName}} or {{company}}.';
		}
		if ( mb_strlen( $subject, 'UTF-8' ) > self::SUBJECT_MAX ) {
			$problems[] = 'Subject must be ' . self::SUBJECT_MAX . ' characters or fewer.';
		}
		if ( mb_strlen( $body, 'UTF-8' ) > self::BODY_MAX ) {
			$problems[] = 'Body must be ' . self::BODY_MAX . ' characters or fewer.';
		}
		return $problems;
	}
}
