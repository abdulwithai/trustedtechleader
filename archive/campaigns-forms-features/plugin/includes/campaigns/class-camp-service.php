<?php
/**
 * Campaign operations for the admin screens. Port of booking-server/src/features/campaigns/admin.mjs. Each method returns
 * plain data and throws TTLB_Camp_Error (code plus a safe message). Messages never echo a submitted value.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class TTLB_Camp_Service {

	/**
	 * Estimated hours to send N emails at a cap per hour, to one decimal place.
	 *
	 * @param int $recipients Count.
	 * @param int $per_hour   Hourly cap.
	 * @return float
	 */
	public static function estimate_hours( int $recipients, int $per_hour ): float {
		return ceil( ( $recipients / max( 1, $per_hour ) ) * 10 ) / 10;
	}

	/**
	 * Settings and queue counts for the overview.
	 *
	 * @return array<string,mixed>
	 */
	public static function overview(): array {
		global $wpdb;
		$settings = TTLB_Camp_Settings::get();
		$count    = static function ( string $sql, array $args = array() ): int {
			global $wpdb;
			return (int) ( array() === $args ? $wpdb->get_var( $sql ) : $wpdb->get_var( $wpdb->prepare( $sql, $args ) ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table names from TTLB_Db::table(); values prepared.
		};
		$t     = TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() - TTLB_Camp_Engine::HOUR );
		$warn  = array();
		if ( '' === $settings['sender_address'] ) {
			$warn[] = 'No postal address is set. Campaign and review emails are held, and scheduling is refused until one is set (CAN-SPAM).';
		}
		if ( ! TTLB_Camp_Transport::configured() ) {
			$warn[] = 'Email is not configured on this server, so nothing will be sent until it is.';
		}
		$pause = TTLB_Camp_Store::pause_until();
		if ( $pause > TTLB_Camp_Engine::now() ) {
			$warn[] = 'Sending is paused until ' . gmdate( 'Y-m-d H:i', $pause ) . ' UTC after a provider error.';
		}
		return array(
			'settings' => array(
				'max_per_hour'        => $settings['max_per_hour'],
				'postal_address_set'  => '' !== $settings['sender_address'],
				'email_configured'    => TTLB_Camp_Transport::configured(),
				'review_enabled'      => '' !== $settings['review_url'],
				'review_delay_hours'  => $settings['review_delay_hours'],
				'max_recipients'      => TTLB_Camp_Engine::MAX_RECIPIENTS,
			),
			'counts'   => array(
				'templates'         => $count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_templates' ) ),
				'broadcasts_active' => $count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_broadcasts' ) . " WHERE status IN ('scheduled', 'sending')" ),
				'sequences_active'  => $count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_sequences' ) . ' WHERE active = 1' ),
				'queued'            => $count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE status IN ('queued', 'sending')" ),
				'sent_last_hour'    => $count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE status = 'sent' AND sent_at > %s", array( $t ) ),
				'failed'            => $count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_outbox' ) . " WHERE status = 'failed'" ),
				'suppressed'        => $count( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_suppression' ) ),
			),
			'warnings' => $warn,
		);
	}

	// ---- Templates -----------------------------------------------------------------------------

	/**
	 * All templates, newest first.
	 *
	 * @return array<int,array<string,string>>
	 */
	public static function templates(): array {
		global $wpdb;
		$rows = $wpdb->get_results( 'SELECT * FROM ' . TTLB_Db::table( 'camp_templates' ) . ' ORDER BY updated_at DESC, id', ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * One template.
	 *
	 * @param string $id Template id.
	 * @return array<string,string>
	 * @throws TTLB_Camp_Error not_found.
	 */
	public static function template( string $id ): array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( 'camp_templates' ) . ' WHERE id = %s', $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_array( $row ) ) {
			throw new TTLB_Camp_Error( 'not_found', 'Template not found.' );
		}
		return $row;
	}

	/**
	 * Creates or updates a template. Problems (unknown merge fields, length) are refused with all of them listed.
	 *
	 * @param string|null         $id    Template id, or null to create.
	 * @param array<string,mixed> $input Name, subject and body.
	 * @return string Template id.
	 * @throws TTLB_Camp_Error
	 */
	public static function save_template( ?string $id, array $input ): string {
		global $wpdb;
		$name    = TTLB_Camp_Validate::text( $input['name'] ?? null, 'Name', 120 );
		$subject = TTLB_Camp_Validate::text( $input['subject'] ?? null, 'Subject', 300 );
		$body    = TTLB_Camp_Validate::body( $input['body'] ?? '' );
		$problems = TTLB_Camp_Render::template_problems( $subject, $body );
		if ( array() !== $problems ) {
			throw TTLB_Camp_Validate::invalid( implode( ' ', $problems ) );
		}
		$now = TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() );
		if ( null === $id ) {
			$new = TTLB_Util::id();
			$wpdb->insert(
				TTLB_Db::table( 'camp_templates' ),
				array(
					'id'         => $new,
					'name'       => $name,
					'subject'    => $subject,
					'body'       => $body,
					'created_at' => $now,
					'updated_at' => $now,
				)
			);
			return $new;
		}
		self::template( $id );
		$wpdb->update(
			TTLB_Db::table( 'camp_templates' ),
			array(
				'name'       => $name,
				'subject'    => $subject,
				'body'       => $body,
				'updated_at' => $now,
			),
			array( 'id' => $id )
		);
		return $id;
	}

	/**
	 * Deletes a template that no open broadcast or sequence uses.
	 *
	 * @param string $id Template id.
	 * @return void
	 * @throws TTLB_Camp_Error
	 */
	public static function delete_template( string $id ): void {
		global $wpdb;
		self::template( $id );
		$in_broadcast = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_broadcasts' ) . " WHERE template_id = %s AND status IN ('draft', 'scheduled', 'sending')", $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$in_seq       = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_sequences' ) . ' WHERE steps LIKE %s', '%' . $wpdb->esc_like( '"template_id":"' . $id . '"' ) . '%' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( $in_broadcast > 0 || $in_seq > 0 ) {
			throw new TTLB_Camp_Error( 'template_in_use', 'This template is used by a sequence or an open broadcast. Remove it from those first.' );
		}
		$wpdb->delete( TTLB_Db::table( 'camp_templates' ), array( 'id' => $id ) );
	}

	/**
	 * Renders a template with sample values for the preview. Nothing is sent.
	 *
	 * @param string $subject Subject.
	 * @param string $body    Body.
	 * @return array{subject:string,html:string,text:string,problems:string[]}
	 */
	public static function preview( string $subject, string $body ): array {
		$subject  = TTLB_Camp_Render::one_line( $subject, 300 );
		$body     = TTLB_Camp_Validate::body( $body );
		$problems = TTLB_Camp_Render::template_problems( $subject, $body );
		$address  = TTLB_Camp_Settings::get()['sender_address'];
		$values   = TTLB_Camp_Render::merge_values( 'Jane Example', 'Example Co' );
		$out      = TTLB_Camp_Render::email(
			'' === trim( $body ) ? ' ' : $body,
			'' === $subject ? ' ' : $subject,
			$values,
			'https://example.invalid/unsubscribe/?t=preview',
			'' !== $address ? $address : '[postal address appears here once it is set in campaign settings]'
		);
		return array(
			'subject'  => TTLB_Camp_Render::inline( $subject, $values ),
			'html'     => $out['html'],
			'text'     => $out['text'],
			'problems' => $problems,
		);
	}

	// ---- Segments and broadcasts ---------------------------------------------------------------

	/**
	 * Segment counts for the current leads (no send).
	 *
	 * @param array<string,mixed> $segment Segment input.
	 * @return array<string,mixed>
	 * @throws TTLB_Camp_Error
	 */
	public static function segment_count( array $segment ): array {
		$seg  = TTLB_Camp_Validate::segment( $segment );
		$plan = TTLB_Camp_Engine::plan_recipients( $seg, TTLB_Camp_Engine::leads(), TTLB_Camp_Engine::suppressed_set() );
		return array(
			'matched'        => $plan['matched'],
			'eligible'       => count( $plan['eligible'] ),
			'suppressed'     => $plan['suppressed'],
			'duplicates'     => $plan['duplicates'],
			'no_email'       => $plan['no_email'],
			'max_recipients' => TTLB_Camp_Engine::MAX_RECIPIENTS,
			'estimated_hours' => self::estimate_hours( count( $plan['eligible'] ), TTLB_Camp_Settings::get()['max_per_hour'] ),
		);
	}

	/**
	 * All broadcasts, newest first.
	 *
	 * @return array<int,array<string,mixed>>
	 */
	public static function broadcasts(): array {
		global $wpdb;
		$rows = $wpdb->get_results( 'SELECT * FROM ' . TTLB_Db::table( 'camp_broadcasts' ) . ' ORDER BY created_at DESC, id', ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * One broadcast.
	 *
	 * @param string $id Broadcast id.
	 * @return array<string,mixed>
	 * @throws TTLB_Camp_Error
	 */
	public static function broadcast( string $id ): array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( 'camp_broadcasts' ) . ' WHERE id = %s', $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_array( $row ) ) {
			throw new TTLB_Camp_Error( 'not_found', 'Broadcast not found.' );
		}
		return $row;
	}

	/**
	 * Creates a draft broadcast.
	 *
	 * @param array<string,mixed> $input Name, templateId and segment.
	 * @return string Id.
	 * @throws TTLB_Camp_Error
	 */
	public static function create_broadcast( array $input ): string {
		global $wpdb;
		$name     = TTLB_Camp_Validate::text( $input['name'] ?? null, 'Name', 120 );
		$template = self::require_template( (string) ( $input['template_id'] ?? '' ) );
		$segment  = TTLB_Camp_Validate::segment( $input['segment'] ?? array() );
		$now      = TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() );
		$id       = TTLB_Util::id();
		$wpdb->insert(
			TTLB_Db::table( 'camp_broadcasts' ),
			array(
				'id'          => $id,
				'name'        => $name,
				'template_id' => $template,
				'segment'     => (string) wp_json_encode( $segment ),
				'status'      => 'draft',
				'created_at'  => $now,
				'updated_at'  => $now,
			)
		);
		return $id;
	}

	/**
	 * Updates a draft broadcast. Other statuses are refused.
	 *
	 * @param string              $id    Broadcast id.
	 * @param array<string,mixed> $input Name, templateId, segment (each optional).
	 * @return void
	 * @throws TTLB_Camp_Error
	 */
	public static function update_broadcast( string $id, array $input ): void {
		self::broadcast( $id ); // Not found is reported here, before any lock is taken.
		TTLB_Camp_Store::tx( static function () use ( $id, $input ): void {
		global $wpdb;
		$current = self::lock_broadcast( $id );
		if ( 'draft' !== $current['status'] ) {
			throw new TTLB_Camp_Error( 'not_editable', 'Only drafts can be edited. Unschedule or cancel it first.' );
		}
		$data = array( 'updated_at' => TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() ) );
		if ( array_key_exists( 'name', $input ) ) {
			$data['name'] = TTLB_Camp_Validate::text( $input['name'], 'Name', 120 );
		}
		if ( array_key_exists( 'template_id', $input ) ) {
			$data['template_id'] = self::require_template( (string) $input['template_id'] );
		}
		if ( array_key_exists( 'segment', $input ) ) {
			$data['segment'] = (string) wp_json_encode( TTLB_Camp_Validate::segment( $input['segment'] ) );
		}
		TTLB_Camp_Store::must( $wpdb->update( TTLB_Db::table( 'camp_broadcasts' ), $data, array( 'id' => $id ) ), 'update broadcast' );
		} );
	}

	/**
	 * Reads a broadcast row and holds its row lock until the enclosing transaction ends. The tick claims a broadcast under
	 * the same lock, so a schedule, edit, unschedule or cancel can never interleave with the tick's claim or queueing.
	 *
	 * @param string $id Broadcast id.
	 * @return array<string,mixed>
	 * @throws TTLB_Camp_Error When the broadcast does not exist.
	 */
	private static function lock_broadcast( string $id ): array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( 'camp_broadcasts' ) . ' WHERE id = %s FOR UPDATE', $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_array( $row ) ) {
			throw new TTLB_Camp_Error( 'not_found', 'Broadcast not found.' );
		}
		return $row;
	}

	/**
	 * Deletes a draft broadcast.
	 *
	 * @param string $id Broadcast id.
	 * @return void
	 * @throws TTLB_Camp_Error
	 */
	public static function delete_broadcast( string $id ): void {
		self::broadcast( $id );
		TTLB_Camp_Store::tx( static function () use ( $id ): void {
			global $wpdb;
			$current = self::lock_broadcast( $id );
			if ( 'draft' !== $current['status'] ) {
				throw new TTLB_Camp_Error( 'not_deletable', 'Only drafts can be deleted. Cancel a scheduled broadcast instead.' );
			}
			TTLB_Camp_Store::must( $wpdb->delete( TTLB_Db::table( 'camp_broadcasts' ), array( 'id' => $id ) ), 'delete broadcast' );
		} );
	}

	/**
	 * Schedules a broadcast at a time, or now. Refused without a postal address, for empty and for oversized segments.
	 *
	 * @param string $id       Broadcast id.
	 * @param bool   $send_now Send now (ignores the time).
	 * @param mixed  $when     Date or date-time for a later send.
	 * @return array<string,mixed> Eligible count and warnings.
	 * @throws TTLB_Camp_Error
	 */
	public static function schedule_broadcast( string $id, bool $send_now, $when ): array {
		self::broadcast( $id ); // Not found is reported here, before any lock is taken.
		return TTLB_Camp_Store::tx( static function () use ( $id, $send_now, $when ): array {
		global $wpdb;
		$current = self::lock_broadcast( $id );
		// Only a draft can be scheduled. A second submit waits for the row lock, then sees 'scheduled' and is refused, so
		// the recipients are queued once. To change the time of a scheduled broadcast, unschedule it first.
		if ( 'draft' !== $current['status'] ) {
			throw new TTLB_Camp_Error( 'not_schedulable', 'This broadcast cannot be scheduled.' );
		}
		TTLB_Camp_Store::seam_action( 'ttlb_camp_pause', 'schedule' ); // Test seam, honoured only in local/test environments.
		if ( '' === TTLB_Camp_Settings::get()['sender_address'] ) {
			throw new TTLB_Camp_Error( 'postal_address_missing', 'Set the postal address in Campaign settings before sending. Campaign emails are refused until it is set.' );
		}
		self::require_template( (string) $current['template_id'] );
		$t = TTLB_Camp_Engine::now();
		if ( $send_now ) {
			$at = $t;
		} else {
			$at = TTLB_Camp_Validate::datetime( $when );
			if ( null === $at ) {
				throw TTLB_Camp_Validate::invalid( 'Pick a date and time to schedule, or send now.' );
			}
			if ( $at < $t ) {
				throw TTLB_Camp_Validate::invalid( 'Pick a time in the future.' );
			}
		}
		$segment = TTLB_Camp_Engine::normal_segment( TTLB_Camp_Engine::decode( (string) $current['segment'] ) );
		$plan    = TTLB_Camp_Engine::plan_recipients( $segment, TTLB_Camp_Engine::leads(), TTLB_Camp_Engine::suppressed_set() );
		$count   = count( $plan['eligible'] );
		if ( 0 === $count ) {
			throw TTLB_Camp_Validate::invalid( 'No one in this segment can be emailed (after suppression). Change the segment.' );
		}
		if ( $count > TTLB_Camp_Engine::MAX_RECIPIENTS ) {
			throw TTLB_Camp_Validate::invalid( 'This segment has ' . $count . ' recipients. Broadcasts are limited to ' . TTLB_Camp_Engine::MAX_RECIPIENTS . ' per send. Narrow the segment.' );
		}
		$changed = TTLB_Camp_Store::must(
			$wpdb->update(
				TTLB_Db::table( 'camp_broadcasts' ),
				array(
					'status'       => 'scheduled',
					'scheduled_at' => TTLB_Camp_Store::dt( $at ),
					'updated_at'   => TTLB_Camp_Store::dt( $t ),
				),
				array(
					'id'     => $id,
					'status' => 'draft',
				)
			),
			'schedule broadcast'
		);
		if ( 1 !== $changed ) {
			throw new TTLB_Camp_Error( 'not_schedulable', 'This broadcast cannot be scheduled.' );
		}
		$warnings = TTLB_Camp_Transport::configured() ? array() : array( 'Email is not configured on the server, so nothing will be sent until it is.' );
		return array(
			'eligible'        => $count,
			'estimated_hours' => self::estimate_hours( $count, TTLB_Camp_Settings::get()['max_per_hour'] ),
			'warnings'        => $warnings,
		);
		} );
	}

	/**
	 * Moves a scheduled broadcast back to draft.
	 *
	 * @param string $id Broadcast id.
	 * @return void
	 * @throws TTLB_Camp_Error
	 */
	public static function unschedule_broadcast( string $id ): void {
		self::broadcast( $id ); // Not found is reported here, before any lock is taken.
		TTLB_Camp_Store::tx( static function () use ( $id ): void {
			global $wpdb;
			$current = self::lock_broadcast( $id );
			if ( 'scheduled' !== $current['status'] ) {
				throw new TTLB_Camp_Error( 'not_unschedulable', 'Only scheduled broadcasts can be unscheduled.' );
			}
			$changed = TTLB_Camp_Store::must(
				$wpdb->update(
					TTLB_Db::table( 'camp_broadcasts' ),
					array(
						'status'       => 'draft',
						'scheduled_at' => null,
						'updated_at'   => TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() ),
					),
					array(
						'id'     => $id,
						'status' => 'scheduled',
					)
				),
				'unschedule broadcast'
			);
			if ( 1 !== $changed ) {
				throw new TTLB_Camp_Error( 'not_unschedulable', 'Only scheduled broadcasts can be unscheduled.' );
			}
		} );
	}

	/**
	 * Puts the failed emails of a broadcast back in the queue. Only definite refusals and failures before submission are
	 * retried. Emails with an unknown outcome ('uncertain') and emails interrupted mid-send ('interrupted') are never resent,
	 * by design. A finished broadcast goes back to 'sending' so the send loop picks its items up.
	 *
	 * @param string $id Broadcast id.
	 * @return array{requeued:int,left_unknown:int} Counts.
	 * @throws TTLB_Camp_Error
	 */
	public static function retry_failed( string $id ): array {
		self::broadcast( $id );
		return TTLB_Camp_Store::tx( static function () use ( $id ): array {
			global $wpdb;
			$current = self::lock_broadcast( $id );
			if ( ! in_array( $current['status'], array( 'done', 'sending' ), true ) ) {
				throw new TTLB_Camp_Error( 'not_retryable', 'Only a sending or finished broadcast can have failed emails retried.' );
			}
			$out     = TTLB_Db::table( 'camp_outbox' );
			$t       = TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() );
			$left    = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$out} WHERE ref_id = %s AND kind = 'broadcast' AND status = 'failed' AND last_error IN ('uncertain', 'interrupted')", $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$requeued = TTLB_Camp_Store::must(
				$wpdb->query( $wpdb->prepare( "UPDATE {$out} SET status = 'queued', attempts = 0, last_error = NULL, failed_at = NULL, not_before = %s WHERE ref_id = %s AND kind = 'broadcast' AND status = 'failed' AND last_error NOT IN ('uncertain', 'interrupted')", $t, $id ) ), // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				'retry failed items'
			);
			if ( $requeued > 0 ) {
				TTLB_Camp_Store::must(
					$wpdb->query( $wpdb->prepare( "UPDATE " . TTLB_Db::table( 'camp_broadcasts' ) . " SET status = 'sending', finished_at = NULL, stats_failed = GREATEST(stats_failed - %d, 0), updated_at = %s WHERE id = %s", $requeued, $t, $id ) ), // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
					'reopen broadcast'
				);
			}
			return array(
				'requeued'     => $requeued,
				'left_unknown' => $left,
			);
		} );
	}

	/**
	 * Cancels a broadcast. Its queued emails are cancelled; sent emails stay sent.
	 *
	 * @param string $id Broadcast id.
	 * @return void
	 * @throws TTLB_Camp_Error
	 */
	public static function cancel_broadcast( string $id ): void {
		self::broadcast( $id ); // Not found is reported here, before any lock is taken.
		TTLB_Camp_Store::tx( static function () use ( $id ): void {
			global $wpdb;
			// The row lock serialises this with the tick's claim and queueing of the same broadcast (the tick takes the same
			// lock). Queued items are cancelled and the broadcast is cancelled in one commit, so the tick cannot queue or
			// send after this, and an item queued before it is cancelled here.
			$current = self::lock_broadcast( $id );
			if ( ! in_array( $current['status'], array( 'draft', 'scheduled', 'sending' ), true ) ) {
				throw new TTLB_Camp_Error( 'not_cancellable', 'This broadcast has already finished.' );
			}
			$t = TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() );
			TTLB_Camp_Store::must( $wpdb->query( $wpdb->prepare( 'UPDATE ' . TTLB_Db::table( 'camp_outbox' ) . " SET status = 'cancelled', failed_at = %s, last_error = 'broadcast cancelled', body_html = '', body_text = '' WHERE ref_id = %s AND kind = 'broadcast' AND status = 'queued'", $t, $id ) ), 'cancel broadcast items' ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			TTLB_Camp_Store::must(
				$wpdb->update(
					TTLB_Db::table( 'camp_broadcasts' ),
					array(
						'status'        => 'cancelled',
						'cancel_reason' => 'cancelled by owner',
						'finished_at'   => $t,
						'updated_at'    => $t,
					),
					array( 'id' => $id )
				),
				'cancel broadcast'
			);
		} );
	}

	/**
	 * Requires that a template exists.
	 *
	 * @param string $id Template id.
	 * @return string The id.
	 * @throws TTLB_Camp_Error
	 */
	private static function require_template( string $id ): string {
		global $wpdb;
		$found = $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . TTLB_Db::table( 'camp_templates' ) . ' WHERE id = %s', $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_string( $found ) || '' === $found ) {
			throw TTLB_Camp_Validate::invalid( 'Choose a template that exists.' );
		}
		return $found;
	}

	// ---- Sequences -----------------------------------------------------------------------------

	/**
	 * Sequences with enrolment counts.
	 *
	 * @return array<int,array<string,mixed>>
	 */
	public static function sequences(): array {
		global $wpdb;
		$rows = $wpdb->get_results(
			'SELECT s.*, (SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_enrollments' ) . ' e WHERE e.sequence_id = s.id) AS enrolled, (SELECT COUNT(*) FROM ' . TTLB_Db::table( 'camp_enrollments' ) . ' e WHERE e.sequence_id = s.id AND e.done = 0) AS in_progress FROM ' . TTLB_Db::table( 'camp_sequences' ) . ' s ORDER BY s.created_at DESC, s.id', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			ARRAY_A
		);
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * Creates an inactive sequence.
	 *
	 * @param array<string,mixed> $input Name, trigger, triggerTag, steps (list of delayDays and templateId).
	 * @return string Id.
	 * @throws TTLB_Camp_Error
	 */
	public static function create_sequence( array $input ): string {
		global $wpdb;
		$name  = TTLB_Camp_Validate::text( $input['name'] ?? null, 'Name', 120 );
		$trig  = TTLB_Camp_Validate::trigger( $input['trigger'] ?? null, $input['trigger_tag'] ?? null );
		$steps = self::checked_steps( $input['steps'] ?? null );
		$now   = TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() );
		$id    = TTLB_Util::id();
		$wpdb->insert(
			TTLB_Db::table( 'camp_sequences' ),
			array(
				'id'           => $id,
				'name'         => $name,
				'trigger_type' => $trig['trigger'],
				'trigger_tag'  => $trig['trigger_tag'],
				'steps'        => (string) wp_json_encode( $steps ),
				'active'       => 0,
				'activated_at' => null,
				'created_at'   => $now,
				'updated_at'   => $now,
			)
		);
		return $id;
	}

	/**
	 * Updates a sequence. Activating only enrols leads whose trigger happens from now on.
	 *
	 * @param string              $id    Sequence id.
	 * @param array<string,mixed> $input Fields to change (name, trigger, trigger_tag, steps, active).
	 * @return void
	 * @throws TTLB_Camp_Error
	 */
	public static function update_sequence( string $id, array $input ): void {
		global $wpdb;
		$current = self::sequence( $id );
		$data    = array( 'updated_at' => TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() ) );
		if ( array_key_exists( 'name', $input ) ) {
			$data['name'] = TTLB_Camp_Validate::text( $input['name'], 'Name', 120 );
		}
		if ( array_key_exists( 'trigger', $input ) ) {
			$trig                  = TTLB_Camp_Validate::trigger( $input['trigger'], $input['trigger_tag'] ?? null );
			$data['trigger_type']  = $trig['trigger'];
			$data['trigger_tag']   = $trig['trigger_tag'];
		}
		$steps = array_key_exists( 'steps', $input ) ? self::checked_steps( $input['steps'] ) : TTLB_Camp_Engine::decode( (string) $current['steps'] );
		if ( array_key_exists( 'steps', $input ) ) {
			$data['steps'] = (string) wp_json_encode( $steps );
		}
		$activate = array_key_exists( 'active', $input ) ? (bool) $input['active'] : 1 === (int) $current['active'];
		if ( $activate && array() === $steps ) {
			throw TTLB_Camp_Validate::invalid( 'Add at least one step before activating.' );
		}
		$data['active'] = $activate ? 1 : 0;
		if ( $activate && 1 !== (int) $current['active'] ) {
			$data['activated_at'] = TTLB_Camp_Store::dt( TTLB_Camp_Engine::now() );
		}
		if ( ! $activate ) {
			$data['activated_at'] = null;
		}
		$wpdb->update( TTLB_Db::table( 'camp_sequences' ), $data, array( 'id' => $id ) );
	}

	/**
	 * Adds one lead to an active sequence by email.
	 *
	 * @param string $id    Sequence id.
	 * @param mixed  $email Address.
	 * @return void
	 * @throws TTLB_Camp_Error
	 */
	public static function enroll( string $id, $email ): void {
		global $wpdb;
		$address = TTLB_Camp_Validate::email( $email );
		$seq     = self::sequence( $id );
		if ( 1 !== (int) $seq['active'] ) {
			throw new TTLB_Camp_Error( 'not_active', 'Activate the sequence before enrolling leads.' );
		}
		$lead = null;
		foreach ( TTLB_Camp_Engine::leads() as $candidate ) {
			if ( (string) $candidate['email_lower'] === $address ) {
				$lead = $candidate;
				break;
			}
		}
		if ( null === $lead ) {
			throw new TTLB_Camp_Error( 'not_found', 'No lead has that email address.' );
		}
		if ( TTLB_Camp_Engine::is_suppressed( $address ) ) {
			throw new TTLB_Camp_Error( 'suppressed', 'This address has unsubscribed or been suppressed.' );
		}
		$steps = TTLB_Camp_Engine::decode( (string) $seq['steps'] );
		$t     = TTLB_Camp_Engine::now();
		$n     = $wpdb->query( $wpdb->prepare(
			'INSERT IGNORE INTO ' . TTLB_Db::table( 'camp_enrollments' ) . ' (id, sequence_id, lead_id, email_lower, step, next_at, done, done_reason, created_at) VALUES (%s, %s, %s, %s, 0, %s, 0, NULL, %s)', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			TTLB_Util::id(),
			$id,
			(string) $lead['id'],
			$address,
			TTLB_Camp_Store::dt( $t + (int) $steps[0]['delay_days'] * TTLB_Camp_Engine::DAY ),
			TTLB_Camp_Store::dt( $t )
		) );
		if ( 1 !== (int) $n ) {
			throw new TTLB_Camp_Error( 'already_enrolled', 'This lead is already in this sequence.' );
		}
	}

	/**
	 * One sequence row.
	 *
	 * @param string $id Id.
	 * @return array<string,mixed>
	 * @throws TTLB_Camp_Error
	 */
	public static function sequence( string $id ): array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . TTLB_Db::table( 'camp_sequences' ) . ' WHERE id = %s', $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! is_array( $row ) ) {
			throw new TTLB_Camp_Error( 'not_found', 'Sequence not found.' );
		}
		return $row;
	}

	/**
	 * Steps with every template checked.
	 *
	 * @param mixed $input Steps input.
	 * @return array<int,array{delay_days:int,template_id:string}>
	 * @throws TTLB_Camp_Error
	 */
	private static function checked_steps( $input ): array {
		$steps = TTLB_Camp_Validate::steps( $input );
		foreach ( $steps as $step ) {
			self::require_template( $step['template_id'] );
		}
		return $steps;
	}

	// ---- Reviews and suppression ---------------------------------------------------------------

	/**
	 * Upcoming and recent review requests.
	 *
	 * @return array{enabled:bool,delay_hours:int,upcoming:array<int,array<string,string>>,recent:array<int,array<string,string>>}
	 */
	public static function reviews(): array {
		global $wpdb;
		$table    = TTLB_Db::table( 'camp_reviews' );
		$upcoming = $wpdb->get_results( "SELECT id, name, email_lower, due_at FROM {$table} WHERE status = 'scheduled' ORDER BY due_at, id LIMIT 100", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$recent   = $wpdb->get_results( "SELECT id, name, email_lower, status, reason, updated_at FROM {$table} WHERE status <> 'scheduled' ORDER BY updated_at DESC, id LIMIT 50", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$settings = TTLB_Camp_Settings::get();
		return array(
			'enabled'     => '' !== $settings['review_url'],
			'delay_hours' => $settings['review_delay_hours'],
			'upcoming'    => is_array( $upcoming ) ? $upcoming : array(),
			'recent'      => is_array( $recent ) ? $recent : array(),
		);
	}

	/**
	 * Suppression list, newest first.
	 *
	 * @return array<int,array<string,string>>
	 */
	public static function suppression(): array {
		global $wpdb;
		$rows = $wpdb->get_results( 'SELECT email_lower, reason, created_at FROM ' . TTLB_Db::table( 'camp_suppression' ) . ' ORDER BY created_at DESC, email_lower', ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * Suppresses an address (manual) and cancels its queued mail, drips and review requests. Always runs the cancellation.
	 *
	 * @param mixed $email Address.
	 * @return void
	 * @throws TTLB_Camp_Error
	 */
	public static function add_suppression( $email ): void {
		$address = TTLB_Camp_Validate::email( $email );
		$t       = TTLB_Camp_Engine::now();
		TTLB_Camp_Store::tx(
			static function () use ( $address, $t ): void {
				// A failed write throws (and rolls back the cancel), so the admin sees an error, not "suppressed".
				if ( 'failed' === TTLB_Camp_Engine::write_suppression( $address, 'manual', $t ) ) {
					throw new TTLB_Camp_Error( 'write_failed', 'The address could not be suppressed. Nothing was changed.' );
				}
				TTLB_Camp_Engine::cancel_for_address( $address, 'suppressed' );
			}
		);
	}

	/**
	 * Removes an address from the suppression list.
	 *
	 * @param mixed $email Address.
	 * @return bool True when a row was removed.
	 * @throws TTLB_Camp_Error
	 */
	public static function remove_suppression( $email ): bool {
		global $wpdb;
		$address = TTLB_Camp_Validate::email( $email );
		return 1 === (int) $wpdb->delete( TTLB_Db::table( 'camp_suppression' ), array( 'email_lower' => $address ) );
	}
}
