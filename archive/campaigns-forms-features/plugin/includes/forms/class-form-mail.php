<?php
/**
 * Emails for a form submission: the owner notification and the optional auto-reply (booking-server/src/features/forms/
 * emails.mjs). Every visitor value is HTML-escaped the way templates.mjs escapeHtml does it (&#39; for the apostrophe).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Message builders. Neither email sets a reply-to (as Node).
 */
final class TTLB_Form_Mail {

	/**
	 * Owner recipients: the notify list when it has addresses, else the owner email (as ownerRecipients in config.mjs).
	 *
	 * @return string[]
	 */
	public static function owner_recipients(): array {
		$list = TTLB_Settings::get( 'notify_emails', array() );
		$list = is_array( $list ) ? array_values( array_filter( $list, array( 'TTLB_Util', 'is_valid_email' ) ) ) : array();
		if ( array() !== $list ) {
			return $list;
		}
		$owner = (string) TTLB_Settings::get( 'owner_email', '' );
		return '' !== $owner && TTLB_Util::is_valid_email( $owner ) ? array( $owner ) : array();
	}

	/**
	 * Escapes text for HTML, as templates.mjs escapeHtml.
	 *
	 * @param mixed $value Value.
	 * @return string
	 */
	public static function esc( $value ): string {
		return str_replace(
			array( '&', '<', '>', '"', "'" ),
			array( '&amp;', '&lt;', '&gt;', '&quot;', '&#39;' ),
			(string) $value
		);
	}

	/**
	 * Escaped text with line breaks kept as <br>.
	 *
	 * @param string $text Text.
	 * @return string
	 */
	private static function lines( string $text ): string {
		return str_replace( "\n", '<br>', self::esc( $text ) );
	}

	/**
	 * One line for an email subject: no line breaks, collapsed blanks, at most $max characters.
	 *
	 * @param string $value Text.
	 * @param int    $max   Characters.
	 * @return string
	 */
	public static function subject_line( string $value, int $max = 150 ): string {
		$text = trim( (string) preg_replace( '/\s{2,}/', ' ', (string) preg_replace( '/[\r\n\t]+/', ' ', $value ) ) );
		return mb_substr( $text, 0, $max, 'UTF-8' );
	}

	/**
	 * Owner notification.
	 *
	 * @param array<string,mixed> $form   Stored form.
	 * @param array<string,mixed> $values Normalized values.
	 * @param string              $email  Visitor email ('' when none).
	 * @param string              $at     ISO time.
	 * @return array{subject:string,html:string,text:string}
	 */
	public static function owner_email( array $form, array $values, string $email, string $at ): array {
		$rows = array();
		foreach ( $form['fields'] as $field ) {
			$value = TTLB_Form_Model::display_value( $field, $values[ $field['id'] ] ?? null );
			if ( '' !== $value ) {
				$rows[] = array( 'label' => (string) $field['label'], 'value' => $value );
			}
		}
		$subject = self::subject_line( 'New submission: ' . $form['title'] );
		$table   = '';
		foreach ( $rows as $row ) {
			$table .= '<tr><th align="left" valign="top" style="padding:4px 12px 4px 0;">' . self::esc( $row['label'] ) . '</th>'
				. '<td valign="top" style="padding:4px 0;">' . self::lines( $row['value'] ) . '</td></tr>';
		}
		$email_line = '' !== $email
			? '<p>Visitor email: <a href="mailto:' . self::esc( $email ) . '">' . self::esc( $email ) . '</a></p>'
			: '';
		$html = implode(
			"\n",
			array(
				'<p>A new submission came in through <strong>' . self::esc( $form['title'] ) . '</strong>.</p>',
				'<table cellpadding="0" cellspacing="0">' . $table . '</table>',
				$email_line,
				'<p style="color:#666;font-size:12px;">Submitted ' . self::esc( $at ) . '. It is also on the lead in the CRM.</p>',
			)
		);
		$lines = array( 'A new submission came in through ' . $form['title'] . '.', '' );
		foreach ( $rows as $row ) {
			$lines[] = $row['label'] . ': ' . $row['value'];
		}
		$lines[] = '';
		if ( '' !== $email ) {
			$lines[] = 'Visitor email: ' . $email;
		}
		$lines[] = 'Submitted ' . $at . '. It is also on the lead in the CRM.';
		return array( 'subject' => $subject, 'html' => $html, 'text' => implode( "\n", $lines ) );
	}

	/**
	 * Auto-reply to the visitor: the message as text, escaped in the HTML part.
	 *
	 * @param array<string,mixed> $form Stored form.
	 * @return array{subject:string,html:string,text:string}
	 */
	public static function auto_reply( array $form ): array {
		return array(
			'subject' => self::subject_line( (string) $form['autoReply']['subject'] ),
			'html'    => '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;">' . self::lines( (string) $form['autoReply']['body'] ) . '</div>',
			'text'    => (string) $form['autoReply']['body'],
		);
	}
}
