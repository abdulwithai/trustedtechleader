<?php
/**
 * Owner email for a website chat. Ported from booking-server/src/features/chat/notify.mjs. Every visitor value is escaped,
 * and the subject is one line. The visitor's address is a mailto link (it was checked before it got here).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Renders the 'new' and 'returned' owner emails.
 */
final class TTLB_Chat_Notify {

	/**
	 * Strips line breaks and control characters, then caps the length (in characters).
	 *
	 * @param string $value Text.
	 * @param int    $max   Maximum characters.
	 * @return string
	 */
	private static function one_line( string $value, int $max ): string {
		$flat = (string) preg_replace( '/[\r\n\t]+/', ' ', $value );
		$flat = (string) preg_replace( '/[\x00-\x1f\x7f]/', '', $flat );
		return mb_substr( trim( $flat ), 0, $max, 'UTF-8' );
	}

	/**
	 * Renders the owner email.
	 *
	 * @param string $kind  'new' (a visitor started a chat) or 'returned' (a visitor wrote again after a pause).
	 * @param string $name  Visitor name, may be empty.
	 * @param string $email Visitor email, may be empty.
	 * @param string $text  Visitor message.
	 * @return array{subject:string,html:string,text:string}
	 */
	public static function render( string $kind, string $name, string $email, string $text ): array {
		$who     = self::one_line( $name, 100 );
		if ( '' === $who ) {
			$who = '' !== $email ? $email : 'a visitor';
		}
		$subject = self::one_line( 'new' === $kind ? 'New website chat from ' . $who : 'Website chat resumed: ' . $who, 150 );
		$excerpt = self::one_line( $text, 600 );
		$intro   = 'new' === $kind
			? 'A visitor started a chat on the website.'
			: 'A visitor wrote again in a website chat after a pause.';
		$name_line  = self::one_line( $name, 100 );
		$name_line  = '' !== $name_line ? $name_line : '(not given)';
		$email_html = '' !== $email
			? '<a href="mailto:' . esc_attr( $email ) . '">' . esc_html( $email ) . '</a>'
			: '(not given yet)';
		$footer = 'Open Chat in the TTL Booking admin (Chat menu) to read the whole conversation and reply.';

		$html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#0e1530">'
			. '<p>' . esc_html( $intro ) . '</p>'
			. '<table cellpadding="4" cellspacing="0" style="border-collapse:collapse">'
			. '<tr><td><strong>Name</strong></td><td>' . esc_html( $name_line ) . '</td></tr>'
			. '<tr><td><strong>Email</strong></td><td>' . $email_html . '</td></tr>'
			. '<tr><td valign="top"><strong>Message</strong></td><td style="white-space:pre-wrap">' . esc_html( $excerpt ) . '</td></tr>'
			. '</table>'
			. '<p>' . esc_html( $footer ) . '</p>'
			. '</div>';

		$plain = implode(
			"\n",
			array(
				$intro,
				'',
				'Name: ' . $name_line,
				'Email: ' . ( '' !== $email ? $email : '(not given yet)' ),
				'',
				$excerpt,
				'',
				$footer,
			)
		);

		return array(
			'subject' => $subject,
			'html'    => $html,
			'text'    => $plain,
		);
	}
}
