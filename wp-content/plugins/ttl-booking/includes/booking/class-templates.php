<?php
/**
 * Email and Slack text for bookings and the contact form (templates.mjs and contact.mjs). Every visitor value is escaped
 * for its target. Visitor mail shows the visitor zone only. Owner mail and Slack show the customer time first.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Data arrays use the notificationData keys: id, sequence, startMs, endMs, name, email, company, website, need, timezone,
 * ownerTimezone, ownerLocalTimezone, ownerName, meetLink, previousStartMs, reason, source.
 */
final class TTLB_Templates {

	/** Slack section text limit used with headroom (SLACK_SECTION_MAX). */
	const SLACK_SECTION_MAX = 2900;

	/** Slack field text limit used with headroom (SLACK_FIELD_MAX). */
	const SLACK_FIELD_MAX = 1900;

	/** Slack fallback text limit (SLACK_TEXT_MAX). */
	const SLACK_TEXT_MAX = 2900;

	/**
	 * Wraps the body in the shared email layout.
	 *
	 * @param string $title Title (escaped).
	 * @param string $inner Body HTML.
	 * @return string
	 */
	private static function layout( string $title, string $inner ): string {
		return '<!doctype html>' . "\n"
			. '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'
			. TTLB_Text::escape_html( $title ) . '</title></head>' . "\n"
			. '<body style="margin:0;padding:24px;background:#f5f7fa;font-family:Arial,Helvetica,sans-serif;color:#1d2433;">' . "\n"
			. '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;">' . "\n"
			. $inner . "\n"
			. '</div></body></html>';
	}

	/**
	 * A "label: value" paragraph.
	 *
	 * @param string $label Label.
	 * @param string $value Value.
	 * @return string
	 */
	private static function row( string $label, string $value ): string {
		return '<p style="margin:0 0 8px;"><strong>' . TTLB_Text::escape_html( $label ) . ':</strong> ' . TTLB_Text::escape_html( $value ) . '</p>';
	}

	/**
	 * A call-to-action button.
	 *
	 * @param string $href Link (http or https).
	 * @param string $text Button text.
	 * @return string
	 */
	private static function button( string $href, string $text ): string {
		return '<p style="margin:16px 0;"><a href="' . TTLB_Text::escape_html( $href ) . '" style="background:#1d4ed8;color:#ffffff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block;">'
			. TTLB_Text::escape_html( $text ) . '</a></p>';
	}

	/**
	 * Visitor email.
	 *
	 * @param string      $kind       confirmed, rescheduled, cancelled, reminder24 or reminder1.
	 * @param array       $d          Notification data.
	 * @param string|null $manage_url Manage URL (http or https) or null.
	 * @return array{subject:string,html:string,text:string}
	 */
	public static function visitor_email( string $kind, array $d, ?string $manage_url = null ): array {
		$owner    = '' !== (string) $d['ownerName'] ? (string) $d['ownerName'] : 'us';
		$name     = (string) $d['name'];
		$greeting = '' !== $name ? 'Hi ' . $name . ',' : 'Hi,';
		$when     = TTLB_Timezones::format_visitor_when( (int) $d['startMs'], $d['timezone'] );
		$meet     = TTLB_Text::safe_http_url( $d['meetLink'] ?? null );
		$manage   = TTLB_Text::safe_http_url( $manage_url );
		$brand    = '' !== (string) $d['ownerName'] ? (string) $d['ownerName'] : 'Trusted Tech Leader';

		$copy = array(
			'confirmed'   => array(
				'subject' => 'Your call with ' . $owner . ' is confirmed',
				'intro'   => 'Your discovery call with ' . $owner . ' is confirmed.',
			),
			'rescheduled' => array(
				'subject' => 'Your call with ' . $owner . ' has been rescheduled',
				'intro'   => 'Your discovery call with ' . $owner . ' has been moved to a new time.',
			),
			'cancelled'   => array(
				'subject' => 'Your call with ' . $owner . ' has been cancelled',
				'intro'   => 'Your discovery call with ' . $owner . ' has been cancelled.',
			),
			'reminder24'  => array(
				'subject' => 'Reminder: your call with ' . $owner . ' is tomorrow',
				'intro'   => 'Friendly reminder: your discovery call with ' . $owner . ' is in about 24 hours.',
			),
			'reminder1'   => array(
				'subject' => 'Reminder: your call with ' . $owner . ' starts in 1 hour',
				'intro'   => 'Your discovery call with ' . $owner . ' starts in about 1 hour.',
			),
		);
		$c          = $copy[ $kind ];
		$show_times = 'cancelled' !== $kind;
		$can_manage = $manage && ( 'confirmed' === $kind || 'rescheduled' === $kind );

		$text = array(
			$greeting,
			'',
			$c['intro'],
			'',
			( $show_times ? 'When: ' : 'Was scheduled for: ' ) . $when,
		);
		if ( $meet && 'cancelled' !== $kind ) {
			array_push( $text, '', 'Meeting link: ' . $meet );
		}
		if ( $can_manage ) {
			array_push( $text, '', 'Need to change it? ' . $manage );
		}
		array_push( $text, '', 'See you there,', $brand );

		$html = array(
			'<p>' . TTLB_Text::escape_html( $greeting ) . '</p>',
			'<p>' . TTLB_Text::escape_html( $c['intro'] ) . '</p>',
			$show_times ? self::row( 'When', $when ) : self::row( 'Was scheduled for', $when ),
			$meet && 'cancelled' !== $kind ? self::button( $meet, 'Join meeting' ) : '',
			$can_manage
				? '<p style="margin:16px 0 0;font-size:14px;">Need to change it? <a href="' . TTLB_Text::escape_html( (string) $manage ) . '">Reschedule or cancel</a>.</p>'
				: '',
			'<p style="margin:24px 0 0;">See you there,<br>' . TTLB_Text::escape_html( $brand ) . '</p>',
		);

		return array(
			'subject' => TTLB_Text::one_line( $c['subject'] ),
			'html'    => self::layout( $c['subject'], implode( "\n", $html ) ),
			'text'    => implode( "\n", $text ),
		);
	}

	/**
	 * Visitor details for owner messages. Empty values are left out.
	 *
	 * @param array $d Notification data.
	 * @return array<int,array{0:string,1:string}>
	 */
	private static function owner_details( array $d ): array {
		$rows = array(
			array( 'Name', TTLB_Text::one_line( (string) $d['name'] ) ),
			array( 'Email', TTLB_Text::one_line( (string) $d['email'] ) ),
			array( 'Company', TTLB_Text::one_line( (string) $d['company'] ) ),
			array( 'Website', TTLB_Text::one_line( (string) $d['website'] ) ),
		);
		return array_values( array_filter( $rows, static function ( array $row ): bool {
			return '' !== $row[1];
		} ) );
	}

	/**
	 * Owner time lines for one instant (owner only).
	 *
	 * @param int    $ms     Instant.
	 * @param array  $d      Notification data.
	 * @param string $prefix Label prefix, for example "Previously, ".
	 * @return array<int,array{label:string,text:string}>
	 */
	private static function owner_time_lines( int $ms, array $d, string $prefix = '' ): array {
		$times = TTLB_Timezones::owner_times( $ms, $d['timezone'], (string) $d['ownerTimezone'], $d['ownerLocalTimezone'] ?? null );
		$out   = array();
		foreach ( array( $times['customer'], $times['owner'], $times['local'] ) as $line ) {
			if ( is_array( $line ) ) {
				$out[] = array(
					'label' => $prefix . $line['label'],
					'text'  => $line['text'],
				);
			}
		}
		return $out;
	}

	/**
	 * Where the visitor came from (owner only). Empty when there is no attribution.
	 *
	 * @param array $d Notification data.
	 * @return array<int,array{label:string,text:string,max:int}>
	 */
	private static function origin_lines( array $d ): array {
		$source = $d['source'] ?? null;
		if ( ! is_array( $source ) ) {
			return array();
		}
		$utm      = (array) ( $source['utm'] ?? array() );
		$campaign = implode( ' / ', array_values( array_filter( array( $utm['source'] ?? '', $utm['medium'] ?? '', $utm['campaign'] ?? '' ), 'strlen' ) ) );
		$lines    = array(
			array( 'Came from', (string) ( '' !== (string) $source['referrer'] ? $source['referrer'] : 'Direct' ), 300 ),
			array( 'Landing page', (string) $source['landing'], 300 ),
			array( 'Viewed', implode( ' > ', (array) $source['pages'] ), 1000 ),
			array( 'Campaign', $campaign, 300 ),
			array( 'Link from', (string) $source['from'], 100 ),
			array( 'Link ref', (string) $source['ref'], 100 ),
			array( 'Click id', (string) $source['clickId'], 300 ),
		);
		$out = array();
		foreach ( $lines as $line ) {
			if ( '' !== $line[1] ) {
				$out[] = array(
					'label' => $line[0],
					'text'  => $line[1],
					'max'   => $line[2],
				);
			}
		}
		return $out;
	}

	/**
	 * Owner email for new, rescheduled or cancelled bookings, and the 1 hour reminder.
	 *
	 * @param string $kind booked, rescheduled, cancelled or reminder1.
	 * @param array  $d    Notification data.
	 * @return array{subject:string,html:string,text:string}
	 */
	public static function owner_email( string $kind, array $d ): array {
		$who     = TTLB_Text::one_line( (string) $d['name'] );
		$who     = '' !== $who ? $who : 'Visitor';
		$company = TTLB_Text::one_line( (string) $d['company'] );
		$headline = self::owner_headline( $kind, $who, $company );

		$times = self::owner_time_lines( (int) $d['startMs'], $d );
		if ( ! empty( $d['previousStartMs'] ) ) {
			$times = array_merge( $times, self::owner_time_lines( (int) $d['previousStartMs'], $d, 'Previously, ' ) );
		}
		$mail   = TTLB_Text::plain_address( $d['email'] );
		$meet   = TTLB_Text::safe_http_url( $d['meetLink'] ?? null );
		$need   = in_array( $kind, array( 'booked', 'rescheduled' ), true ) ? trim( (string) $d['need'] ) : '';
		$reason = TTLB_Text::one_line( (string) ( $d['reason'] ?? '' ) );
		$detail = self::owner_details( $d );
		$origin = 'reminder1' === $kind ? array() : self::origin_lines( $d );

		$text = array( $headline, '' );
		foreach ( $times as $line ) {
			$text[] = $line['label'] . ': ' . $line['text'];
		}
		if ( $mail ) {
			$text[] = 'Email them at ' . $mail;
		}
		if ( 'cancelled' !== $kind && $meet ) {
			$text[] = 'Meeting link: ' . $meet;
		}
		if ( '' !== $reason ) {
			$text[] = 'Reason given: ' . $reason;
		}
		$text[] = '';
		foreach ( $detail as $row ) {
			$text[] = $row[0] . ': ' . $row[1];
		}
		if ( array() !== $origin ) {
			$text[] = '';
			$text[] = 'Origin:';
			foreach ( $origin as $line ) {
				$text[] = $line['label'] . ': ' . TTLB_Text::clip_points( TTLB_Text::one_line( $line['text'] ), $line['max'] );
			}
		}
		if ( '' !== $need ) {
			array_push( $text, '', 'What they need help with:', $need );
		}

		$html = array(
			'<h2 style="margin:0 0 12px;font-size:18px;">' . TTLB_Text::escape_html( $headline ) . '</h2>',
		);
		foreach ( $times as $line ) {
			$html[] = self::row( $line['label'], $line['text'] );
		}
		if ( $mail ) {
			$html[] = '<p style="margin:12px 0 0;font-size:16px;"><a href="mailto:' . TTLB_Text::escape_html( $mail )
				. '" style="color:#1d4ed8;font-weight:bold;">Email them at ' . TTLB_Text::escape_html( $mail ) . '</a></p>';
		}
		if ( 'cancelled' !== $kind && $meet ) {
			$html[] = self::button( $meet, 'Open meeting link' );
		}
		if ( '' !== $reason ) {
			$html[] = self::row( 'Reason given', $reason );
		}
		foreach ( $detail as $row ) {
			if ( 'Website' === $row[0] && null !== TTLB_Text::safe_http_url( $row[1] ) ) {
				$html[] = '<p style="margin:0 0 8px;"><strong>Website:</strong> <a href="' . TTLB_Text::escape_html( (string) TTLB_Text::safe_http_url( $row[1] ) )
					. '">' . TTLB_Text::escape_html( $row[1] ) . '</a></p>';
			} else {
				$html[] = self::row( $row[0], $row[1] );
			}
		}
		if ( array() !== $origin ) {
			$html[] = '<p style="margin:12px 0 4px;"><strong>Origin:</strong></p>';
			foreach ( $origin as $line ) {
				$html[] = self::row( $line['label'], TTLB_Text::clip_points( TTLB_Text::one_line( $line['text'] ), $line['max'] ) );
			}
		}
		if ( '' !== $need ) {
			$html[] = '<p style="margin:12px 0 4px;"><strong>What they need help with:</strong></p>';
			$html[] = '<p style="margin:0;white-space:pre-wrap;">' . TTLB_Text::escape_html( $need ) . '</p>';
		}

		return array(
			'subject' => TTLB_Text::one_line( $headline ),
			'html'    => self::layout( $headline, implode( "\n", $html ) ),
			'text'    => implode( "\n", $text ),
		);
	}

	/**
	 * Headline of an owner message.
	 *
	 * @param string $kind    Kind.
	 * @param string $who     Visitor name (one line).
	 * @param string $company Company (one line, may be empty).
	 * @return string
	 */
	private static function owner_headline( string $kind, string $who, string $company ): string {
		switch ( $kind ) {
			case 'booked':
				return 'New discovery call booked: ' . $who . ( '' !== $company ? ' (' . $company . ')' : '' );
			case 'rescheduled':
				return 'Discovery call rescheduled: ' . $who;
			case 'cancelled':
				return 'Discovery call cancelled: ' . $who;
			default:
				return 'Call in 1 hour: ' . $who;
		}
	}

	/**
	 * Slack payload for the owner channel: text plus blocks.
	 *
	 * @param string $kind booked, rescheduled, cancelled or reminder1.
	 * @param array  $d    Notification data.
	 * @return array{text:string,blocks:array<int,array<string,mixed>>}
	 */
	public static function slack( string $kind, array $d ): array {
		$name_plain = TTLB_Text::one_line( (string) $d['name'] );
		$who        = TTLB_Text::slack_text( '' !== $name_plain ? $name_plain : 'Visitor', 300 );
		$company    = TTLB_Text::slack_text( TTLB_Text::one_line( (string) $d['company'] ), 300 );
		$meet       = TTLB_Text::safe_http_url( $d['meetLink'] ?? null );
		$headline   = array(
			'booked'      => ':calendar: New discovery call: *' . $who . '*' . ( '' !== $company ? ' (' . $company . ')' : '' ),
			'rescheduled' => ':arrows_counterclockwise: Rescheduled: *' . $who . '*',
			'cancelled'   => ':x: Cancelled: *' . $who . '*',
			'reminder1'   => ':bell: Call in 1 hour with *' . $who . '*',
		)[ $kind ];

		$fields = array( '*When:*' . "\n" . self::slack_lines( self::owner_time_lines( (int) $d['startMs'], $d ) ) );
		if ( ! empty( $d['previousStartMs'] ) ) {
			$fields[] = '*Previously:*' . "\n" . self::slack_lines( self::owner_time_lines( (int) $d['previousStartMs'], $d ) );
		}
		if ( 'reminder1' !== $kind ) {
			foreach ( self::owner_details( $d ) as $row ) {
				if ( 'Name' !== $row[0] ) {
					$fields[] = '*' . $row[0] . ':*' . "\n" . TTLB_Text::slack_text( $row[1], self::SLACK_FIELD_MAX - 40 );
				}
			}
		}

		$blocks   = array();
		$blocks[] = array(
			'type' => 'section',
			'text' => array(
				'type' => 'mrkdwn',
				'text' => $headline,
			),
		);
		$blocks[] = array(
			'type'   => 'section',
			'fields' => array_map(
				static function ( string $text ): array {
					return array(
						'type' => 'mrkdwn',
						'text' => $text,
					);
				},
				array_slice( $fields, 0, 10 )
			),
		);
		$need = in_array( $kind, array( 'booked', 'rescheduled' ), true ) ? trim( (string) $d['need'] ) : '';
		if ( '' !== $need ) {
			$blocks[] = self::slack_section( '*Needs help with:*' . "\n" . TTLB_Text::slack_text( $need, self::SLACK_SECTION_MAX - 40 ) );
		}
		$reason = TTLB_Text::one_line( (string) ( $d['reason'] ?? '' ) );
		if ( '' !== $reason ) {
			$blocks[] = self::slack_section( '*Reason given:*' . "\n" . TTLB_Text::slack_text( $reason, self::SLACK_SECTION_MAX - 40 ) );
		}
		$origin = 'reminder1' === $kind ? array() : self::origin_lines( $d );
		if ( array() !== $origin ) {
			$lines = array();
			foreach ( $origin as $line ) {
				$lines[] = '*' . $line['label'] . ':* ' . TTLB_Text::slack_text( $line['text'], $line['max'] );
			}
			$blocks[] = self::slack_section( "*Origin*\n" . implode( "\n", $lines ) );
		}
		if ( $meet && 'cancelled' !== $kind ) {
			$blocks[] = self::slack_section( '<' . TTLB_Text::escape_slack( $meet ) . '|Join meeting>' );
		}

		$plain_label = array(
			'booked'      => 'New discovery call',
			'rescheduled' => 'Rescheduled',
			'cancelled'   => 'Cancelled',
			'reminder1'   => 'Call in 1 hour',
		)[ $kind ];
		return array(
			'text'   => TTLB_Text::slack_text( TTLB_Text::one_line( $plain_label . ': ' . ( '' !== $name_plain ? $name_plain : 'Visitor' ) ), self::SLACK_TEXT_MAX ),
			'blocks' => $blocks,
		);
	}

	/**
	 * A mrkdwn section block.
	 *
	 * @param string $text Mrkdwn text.
	 * @return array<string,mixed>
	 */
	private static function slack_section( string $text ): array {
		return array(
			'type' => 'section',
			'text' => array(
				'type' => 'mrkdwn',
				'text' => $text,
			),
		);
	}

	/**
	 * "*Label:* value" lines, escaped for Slack.
	 *
	 * @param array<int,array{label:string,text:string}> $lines Lines.
	 * @return string
	 */
	private static function slack_lines( array $lines ): string {
		$out = array();
		foreach ( $lines as $line ) {
			$out[] = '*' . TTLB_Text::escape_slack( $line['label'] ) . ':* ' . TTLB_Text::escape_slack( $line['text'] );
		}
		return implode( "\n", $out );
	}

	/**
	 * Slack payload for a contact form message (renderContactSlack).
	 *
	 * @param array{name:string,email:string,phone:string,company:string,message:string} $data Validated input.
	 * @return array{text:string,blocks:array<int,array<string,mixed>>}
	 */
	public static function contact_slack( array $data ): array {
		$name    = TTLB_Text::slack_text( TTLB_Text::one_line( $data['name'] ), 300 );
		$company = TTLB_Text::slack_text( TTLB_Text::one_line( $data['company'] ), 300 );
		$head    = ':incoming_envelope: New contact form message: *' . $name . '*' . ( '' !== $company ? ' (' . $company . ')' : '' );
		$fields  = array();
		foreach ( array(
			array( 'Name', $data['name'] ),
			array( 'Email', $data['email'] ),
			array( 'Phone', $data['phone'] ),
			array( 'Company', $data['company'] ),
		) as $row ) {
			if ( '' !== $row[1] ) {
				$fields[] = '*' . $row[0] . ':*' . "\n" . TTLB_Text::slack_text( TTLB_Text::one_line( $row[1] ), self::SLACK_FIELD_MAX - 40 );
			}
		}
		$blocks   = array( self::slack_section( $head ) );
		$blocks[] = array(
			'type'   => 'section',
			'fields' => array_map(
				static function ( string $text ): array {
					return array(
						'type' => 'mrkdwn',
						'text' => $text,
					);
				},
				array_slice( $fields, 0, 10 )
			),
		);
		$blocks[] = self::slack_section( '*Message:*' . "\n" . TTLB_Text::slack_text( $data['message'], self::SLACK_SECTION_MAX - 40 ) );
		return array(
			'text'   => TTLB_Text::slack_text( TTLB_Text::one_line( 'New contact form message from ' . $data['name'] ), self::SLACK_TEXT_MAX ),
			'blocks' => $blocks,
		);
	}

	/**
	 * Email for a contact form message (renderContactEmail).
	 *
	 * @param array{name:string,email:string,phone:string,company:string,message:string} $data Validated input.
	 * @return array{subject:string,text:string,html:string}
	 */
	public static function contact_email( array $data ): array {
		$subject = TTLB_Text::clip_points( TTLB_Text::one_line( 'New contact form message from ' . $data['name'] ), 200 );
		$rows    = array();
		foreach ( array(
			array( 'Name', $data['name'] ),
			array( 'Email', $data['email'] ),
			array( 'Phone', $data['phone'] ),
			array( 'Company', $data['company'] ),
		) as $row ) {
			if ( '' !== $row[1] ) {
				$rows[] = $row;
			}
		}
		$mail = TTLB_Text::plain_address( $data['email'] );

		$text = array( 'New contact form message', '' );
		foreach ( $rows as $row ) {
			$text[] = $row[0] . ': ' . TTLB_Text::one_line( $row[1] );
		}
		array_push( $text, '', 'Message:', $data['message'] );
		if ( $mail ) {
			array_push( $text, '', 'Email them at ' . $mail );
		}

		$html = array( '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;">' );
		$html[] = '<h2 style="margin:0 0 12px;font-size:18px;">New contact form message</h2>';
		foreach ( $rows as $row ) {
			$html[] = '<p style="margin:4px 0;"><strong>' . TTLB_Text::escape_html( $row[0] ) . ':</strong> '
				. TTLB_Text::escape_html( TTLB_Text::one_line( $row[1] ) ) . '</p>';
		}
		$html[] = '<p style="margin:16px 0 4px;"><strong>Message:</strong></p>';
		$html[] = '<p style="margin:0;white-space:pre-wrap;">' . TTLB_Text::escape_html( $data['message'] ) . '</p>';
		if ( $mail ) {
			$html[] = '<p style="margin:16px 0 0;font-size:16px;"><a href="mailto:' . TTLB_Text::escape_html( $mail )
				. '" style="color:#1d4ed8;font-weight:bold;">Email them at ' . TTLB_Text::escape_html( $mail ) . '</a></p>';
		}
		$html[] = '</div>';

		return array(
			'subject' => $subject,
			'text'    => implode( "\n", $text ),
			'html'    => implode( "\n", $html ),
		);
	}
}
