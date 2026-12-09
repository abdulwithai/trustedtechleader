<?php
/**
 * Legacy import of the Node campaigns.json (booking-server/src/features/campaigns/store.mjs). Idempotent: every row is
 * inserted with INSERT IGNORE on its key, so running it twice changes nothing the second time.
 *
 * What is imported: the campaign secret (encrypted; a different secret already stored is refused), unsubscribe ids, the
 * suppression list, templates, sequences, enrolments, scheduled review requests and draft broadcasts.
 * What is not: queued or sending outbox items (sending them again from WordPress could duplicate mail the old service may
 * still send); the report gives their count. Non-draft broadcasts are counted, not imported.
 *
 * Atomicity: all rows and the secret are written in one transaction. Each write reports one of three outcomes: written (a
 * row was inserted), existing (the key was already there, 0 rows) or failed (a database error). Any failed write rolls the
 * whole import back and the run throws write_failed. A dry run performs the same writes inside the transaction and then
 * rolls back, so its counts are what a real run would report.
 *
 * The report holds counts and error codes only. It never prints an address, token, secret or body.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Thrown inside the import transaction to roll back a dry run. Not an error.
 */
final class TTLB_Camp_Import_Dry_Run extends RuntimeException {}

final class TTLB_Camp_Import {

	/** Largest file accepted (bytes). */
	const MAX_BYTES = 20971520;

	/**
	 * Imports campaigns.json from a directory.
	 *
	 * @param string $dir     Directory that contains campaigns.json.
	 * @param bool   $dry_run Validate and count only; write nothing (the writes are rolled back).
	 * @return array<string,mixed> Report (counts, codes, warnings).
	 * @throws TTLB_Camp_Error When the directory or file is unusable, the secret conflicts, or a write fails (rolled back).
	 */
	public static function run( string $dir, bool $dry_run ): array {
		$real = realpath( $dir );
		if ( false === $real || ! is_dir( $real ) ) {
			throw new TTLB_Camp_Error( 'dir_missing', 'The directory does not exist.' );
		}
		$file = $real . DIRECTORY_SEPARATOR . 'campaigns.json';
		if ( ! is_file( $file ) || ! is_readable( $file ) ) {
			throw new TTLB_Camp_Error( 'file_missing', 'campaigns.json was not found in that directory.' );
		}
		if ( filesize( $file ) > self::MAX_BYTES ) {
			throw new TTLB_Camp_Error( 'file_too_large', 'campaigns.json is larger than the importer accepts.' );
		}
		$raw  = file_get_contents( $file ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local file the operator named.
		$data = is_string( $raw ) ? json_decode( $raw, true ) : null;
		if ( ! is_array( $data ) || 1 !== ( $data['version'] ?? null ) ) {
			throw new TTLB_Camp_Error( 'file_invalid', 'campaigns.json is not a version 1 campaign file.' );
		}

		$report = self::blank_report( $dry_run );

		// Secret first: a conflict stops the import before anything is written.
		$raw_secret = is_string( $data['secret'] ?? null ) ? base64_decode( $data['secret'], true ) : false; // phpcs:ignore WordPress.DB.PreparedSQL -- decode only.
		if ( false === $raw_secret || strlen( $raw_secret ) < 32 ) {
			throw new TTLB_Camp_Error( 'secret_invalid', 'The secret in campaigns.json is missing or too short.' );
		}
		$store_secret = false;
		if ( TTLB_Camp_Store::has_secret() ) {
			try {
				$current = TTLB_Camp_Store::secret( false );
			} catch ( TTLB_Camp_Error $e ) {
				$current = '';
			}
			if ( $current !== $raw_secret ) {
				throw new TTLB_Camp_Error( 'secret_conflict', 'A different campaign secret is already stored. Unsubscribe links from the old service would stop working. Resolve this before importing.' );
			}
			$report['secret'] = 'already_stored_same';
		} elseif ( $dry_run ) {
			$report['secret'] = 'would_store';
		} else {
			$store_secret = true;
		}

		$stored_here = false;
		try {
			TTLB_Camp_Store::tx(
				static function () use ( &$report, &$stored_here, $data, $raw_secret, $store_secret, $dry_run ): void {
					if ( $store_secret ) {
						if ( ! self::seam_ok( 'secret' ) ) {
							throw new TTLB_Camp_Error( 'write_failed', 'The campaign secret could not be stored. Nothing was changed.' );
						}
						TTLB_Camp_Store::store_secret( $raw_secret );
						$stored_here = true;
						if ( TTLB_Camp_Store::secret( false ) !== $raw_secret ) {
							throw new TTLB_Camp_Error( 'write_failed', 'The campaign secret could not be read back. Nothing was changed.' );
						}
					}
					self::apply( $data, $report );
					if ( $dry_run ) {
						throw new TTLB_Camp_Import_Dry_Run( 'dry run' );
					}
				}
			);
		} catch ( TTLB_Camp_Import_Dry_Run $e ) {
			// Dry run: the writes were rolled back on purpose. The counts are what a real run reports.
			unset( $e );
		} catch ( Throwable $e ) {
			if ( $stored_here ) {
				// The option row was written inside the transaction, so the rollback removed it. delete_option() would not
				// clear the object cache for a missing row, so purge the cache entries directly.
				wp_cache_delete( TTLB_Camp_Store::SECRET_OPTION, 'options' );
				wp_cache_delete( 'alloptions', 'options' );
				wp_cache_delete( 'notoptions', 'options' );
			}
			throw $e;
		}
		if ( $store_secret ) {
			$report['secret'] = 'stored';
		}

		$outbox = 0;
		foreach ( self::rows( $data, 'outbox' ) as $item ) {
			if ( is_array( $item ) && in_array( $item['status'] ?? '', array( 'queued', 'sending' ), true ) ) {
				++$outbox;
			}
		}
		$report['outbox_not_imported'] = $outbox;
		if ( $outbox > 0 ) {
			$report['warnings'][] = 'Queued emails from the old service are not imported. Count: ' . $outbox . '. Stop the old service before cutover, and resend by hand if they still matter.';
		}
		return $report;
	}

	/**
	 * Empty report with every counter present, so dry run and real run have the same shape.
	 *
	 * @param bool $dry_run Dry run flag.
	 * @return array<string,mixed>
	 */
	private static function blank_report( bool $dry_run ): array {
		$section = array( 'imported' => 0, 'existing' => 0, 'invalid' => 0, 'failed' => 0 );
		return array(
			'dry_run'         => $dry_run,
			'secret'          => 'none',
			'templates'       => $section,
			'sequences'       => $section,
			'enrollments'     => $section,
			'suppression'     => $section,
			'reviews'         => $section + array( 'not_scheduled_skipped' => 0 ),
			'unsubscribe_ids' => $section + array( 'conflict' => 0 ),
			'broadcasts'      => array( 'draft_imported' => 0, 'existing' => 0, 'not_draft_skipped' => 0, 'invalid' => 0, 'failed' => 0 ),
			'outbox_not_imported' => 0,
			'warnings'        => array(),
		);
	}

	/**
	 * Writes every section inside the caller's transaction. Throws write_failed (which rolls back) when any write failed.
	 *
	 * @param array<string,mixed> $data   File data.
	 * @param array<string,mixed> $report Report to fill (by reference).
	 * @return void
	 * @throws TTLB_Camp_Error write_failed.
	 */
	private static function apply( array $data, array &$report ): void {
		$template_ids = array();
		foreach ( self::rows( $data, 'templates' ) as $tpl ) {
			if ( ! self::valid_template( $tpl ) ) {
				++$report['templates']['invalid'];
				continue;
			}
			$template_ids[ $tpl['id'] ] = true;
			self::tally( $report['templates'], self::insert_template( $tpl ) );
		}

		foreach ( self::rows( $data, 'suppression' ) as $item ) {
			$email = self::lower_email( $item['email'] ?? null );
			if ( null === $email ) {
				++$report['suppression']['invalid'];
				continue;
			}
			$reason = is_string( $item['reason'] ?? null ) ? substr( $item['reason'], 0, 40 ) : 'imported';
			$t      = self::time_of( $item['at'] ?? null );
			$outcome = self::seam_ok( 'suppression' ) ? TTLB_Camp_Engine::write_suppression( $email, $reason, $t ) : 'failed';
			self::tally( $report['suppression'], $outcome );
		}

		$ids = isset( $data['unsubscribeIds'] ) && is_array( $data['unsubscribeIds'] ) ? $data['unsubscribeIds'] : array();
		foreach ( $ids as $email => $token_id ) {
			$lower = self::lower_email( $email );
			if ( null === $lower || ! is_string( $token_id ) || 1 !== preg_match( '/^[A-Za-z0-9_-]{16}$/', $token_id ) ) {
				++$report['unsubscribe_ids']['invalid'];
				continue;
			}
			$existing = TTLB_Camp_Store::email_for_id( $token_id );
			if ( null !== $existing && $existing !== $lower ) {
				++$report['unsubscribe_ids']['conflict'];
				continue;
			}
			self::tally( $report['unsubscribe_ids'], self::insert_unsubscribe_id( $lower, $token_id ) );
		}

		$sequence_ids = array();
		foreach ( self::rows( $data, 'sequences' ) as $seq ) {
			$row = self::valid_sequence( $seq, $template_ids );
			if ( null === $row ) {
				++$report['sequences']['invalid'];
				continue;
			}
			$sequence_ids[ $row['id'] ] = true;
			self::tally( $report['sequences'], self::insert_sequence( $row ) );
		}

		foreach ( self::rows( $data, 'enrollments' ) as $en ) {
			$row = self::valid_enrollment( $en, $sequence_ids );
			if ( null === $row ) {
				++$report['enrollments']['invalid'];
				continue;
			}
			self::tally( $report['enrollments'], self::insert_enrollment( $row ) );
		}

		foreach ( self::rows( $data, 'reviews' ) as $rev ) {
			$row = self::valid_review( $rev );
			if ( null === $row ) {
				++$report['reviews']['invalid'];
				continue;
			}
			if ( 'scheduled' !== $row['status'] ) {
				++$report['reviews']['not_scheduled_skipped']; // Counted, never imported: only scheduled reviews are carried over.
				continue;
			}
			self::tally( $report['reviews'], self::insert_review( $row ) );
		}

		foreach ( self::rows( $data, 'broadcasts' ) as $bc ) {
			if ( ! is_array( $bc ) || 'draft' !== ( $bc['status'] ?? null ) ) {
				++$report['broadcasts']['not_draft_skipped'];
				continue;
			}
			$row = self::valid_broadcast( $bc, $template_ids );
			if ( null === $row ) {
				++$report['broadcasts']['invalid'];
				continue;
			}
			self::tally( $report['broadcasts'], self::insert_broadcast( $row ), 'draft_imported' );
		}

		$failed = 0;
		foreach ( $report as $key => $section ) {
			if ( is_array( $section ) && isset( $section['failed'] ) && 'dry_run' !== $key ) {
				$failed += (int) $section['failed'];
			}
		}
		if ( $failed > 0 ) {
			throw new TTLB_Camp_Error( 'write_failed', $failed . ' database write(s) failed. The import was rolled back; nothing was changed.' );
		}
	}

	/**
	 * Counts one write outcome in a report section.
	 *
	 * @param array<string,int> $section Section (by reference).
	 * @param string            $outcome written, existing or failed.
	 * @param string            $written Counter for written rows.
	 * @return void
	 */
	private static function tally( array &$section, string $outcome, string $written = 'imported' ): void {
		if ( 'failed' === $outcome ) {
			++$section['failed'];
			return;
		}
		++$section[ 'written' === $outcome ? $written : 'existing' ];
	}

	/**
	 * Test seam for the importer writes. Honoured only in a local environment or when TTLB_ALLOW_TEST_SEAMS is true.
	 *
	 * @param string $kind secret, template, suppression, unsubscribe_id, sequence, enrollment, review or broadcast.
	 * @return bool False when a test forces this write to fail.
	 */
	private static function seam_ok( string $kind ): bool {
		return (bool) TTLB_Camp_Store::seam_filter( 'ttlb_camp_import_write', true, $kind );
	}

	/**
	 * Maps a $wpdb->query() result to an outcome. INSERT IGNORE gives 0 rows for a key that already exists.
	 *
	 * @param int|false $result Query result.
	 * @return string written, existing or failed.
	 */
	private static function outcome( $result ): string {
		if ( false === $result ) {
			return 'failed';
		}
		return ( (int) $result ) > 0 ? 'written' : 'existing';
	}

	/**
	 * A list from the file (empty when missing or not a list).
	 *
	 * @param array<string,mixed> $data File data.
	 * @param string              $key  List name.
	 * @return array<int,mixed>
	 */
	private static function rows( array $data, string $key ): array {
		return isset( $data[ $key ] ) && is_array( $data[ $key ] ) ? array_values( $data[ $key ] ) : array();
	}

	/**
	 * Lower-case address, or null when it is not a valid email.
	 *
	 * @param mixed $value Candidate.
	 * @return string|null
	 */
	private static function lower_email( $value ): ?string {
		if ( ! is_string( $value ) ) {
			return null;
		}
		$trimmed = TTLB_Camp_Store::fold( $value );
		return TTLB_Util::is_valid_email( $trimmed ) ? $trimmed : null;
	}

	/**
	 * Unix time from an ISO string, or now when missing.
	 *
	 * @param mixed $value ISO string.
	 * @return int
	 */
	private static function time_of( $value ): int {
		$ts = is_string( $value ) ? strtotime( $value ) : false;
		return false === $ts ? time() : $ts;
	}

	/**
	 * Id shape used by the legacy service (UUID v4) or a plain token-safe id.
	 *
	 * @param mixed $value Candidate.
	 * @return bool
	 */
	private static function valid_id( $value ): bool {
		return is_string( $value ) && 1 === preg_match( '/^[A-Za-z0-9-]{1,36}$/', $value );
	}

	/**
	 * @param mixed $tpl Template row.
	 * @return bool
	 */
	private static function valid_template( $tpl ): bool {
		return is_array( $tpl ) && self::valid_id( $tpl['id'] ?? null ) && is_string( $tpl['name'] ?? null ) && is_string( $tpl['subject'] ?? null ) && is_string( $tpl['body'] ?? null )
			&& array() === TTLB_Camp_Render::template_problems( (string) $tpl['subject'], (string) $tpl['body'] )
			&& '' !== trim( (string) $tpl['name'] ) && mb_strlen( (string) $tpl['name'], 'UTF-8' ) <= 120;
	}

	/**
	 * @param array<string,mixed> $tpl Valid template.
	 * @return string written, existing or failed.
	 */
	private static function insert_template( array $tpl ): string {
		global $wpdb;
		if ( ! self::seam_ok( 'template' ) ) {
			return 'failed';
		}
		$now = TTLB_Camp_Store::dt( time() );
		return self::outcome( $wpdb->query( $wpdb->prepare(
			'INSERT IGNORE INTO ' . TTLB_Db::table( 'camp_templates' ) . ' (id, name, subject, body, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, %s)', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$tpl['id'],
			TTLB_Camp_Render::one_line( (string) $tpl['name'], 120 ),
			TTLB_Camp_Render::one_line( (string) $tpl['subject'], 300 ),
			TTLB_Camp_Validate::body( (string) $tpl['body'] ),
			$now,
			$now
		) ) );
	}

	/**
	 * @param mixed                $seq          Sequence row.
	 * @param array<string,bool>   $template_ids Template ids that were imported (or already exist).
	 * @return array<string,mixed>|null
	 */
	private static function valid_sequence( $seq, array $template_ids ): ?array {
		if ( ! is_array( $seq ) || ! self::valid_id( $seq['id'] ?? null ) || ! is_string( $seq['name'] ?? null ) || ! is_array( $seq['steps'] ?? null ) ) {
			return null;
		}
		$trigger = $seq['trigger'] ?? null;
		if ( ! is_string( $trigger ) || ! in_array( $trigger, TTLB_Camp_Validate::TRIGGERS, true ) ) {
			return null;
		}
		try {
			$tag = 'tag' === $trigger ? TTLB_Camp_Validate::text( $seq['triggerTag'] ?? null, 'Tag', 40 ) : null;
		} catch ( TTLB_Camp_Error $e ) {
			return null;
		}
		$steps = array();
		foreach ( $seq['steps'] as $step ) {
			if ( ! is_array( $step ) || ! is_int( $step['delayDays'] ?? null ) || ! isset( $template_ids[ (string) ( $step['templateId'] ?? '' ) ] ) ) {
				return null;
			}
			$steps[] = array(
				'delay_days'  => max( 0, min( 365, (int) $step['delayDays'] ) ),
				'template_id' => (string) $step['templateId'],
			);
		}
		if ( array() === $steps || count( $steps ) > TTLB_Camp_Validate::MAX_STEPS ) {
			return null;
		}
		return array(
			'id'           => (string) $seq['id'],
			'name'         => TTLB_Camp_Render::one_line( (string) $seq['name'], 120 ),
			'trigger'      => $trigger,
			'trigger_tag'  => $tag,
			'steps'        => $steps,
			'active'       => ! empty( $seq['active'] ) ? 1 : 0,
			'activated_at' => isset( $seq['activatedAt'] ) && is_numeric( $seq['activatedAt'] ) ? gmdate( 'Y-m-d H:i:s', (int) ( (float) $seq['activatedAt'] / 1000 ) ) : null,
		);
	}

	/**
	 * @param array<string,mixed> $row Valid sequence.
	 * @return string written, existing or failed.
	 */
	private static function insert_sequence( array $row ): string {
		global $wpdb;
		if ( ! self::seam_ok( 'sequence' ) ) {
			return 'failed';
		}
		$now = TTLB_Camp_Store::dt( time() );
		return self::outcome( $wpdb->query( $wpdb->prepare(
			'INSERT IGNORE INTO ' . TTLB_Db::table( 'camp_sequences' ) . ' (id, name, trigger_type, trigger_tag, steps, active, activated_at, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, %d, %s, %s, %s)', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$row['id'],
			$row['name'],
			$row['trigger'],
			$row['trigger_tag'],
			(string) wp_json_encode( $row['steps'] ),
			$row['active'],
			$row['activated_at'],
			$now,
			$now
		) ) );
	}

	/**
	 * @param mixed              $en           Enrolment row.
	 * @param array<string,bool> $sequence_ids Imported sequence ids.
	 * @return array<string,mixed>|null
	 */
	private static function valid_enrollment( $en, array $sequence_ids ): ?array {
		if ( ! is_array( $en ) || ! self::valid_id( $en['id'] ?? null ) || ! isset( $sequence_ids[ (string) ( $en['sequenceId'] ?? '' ) ] ) || ! self::valid_id( $en['leadId'] ?? null ) ) {
			return null;
		}
		$email = self::lower_email( $en['email'] ?? null );
		if ( null === $email || ! is_int( $en['step'] ?? null ) || $en['step'] < 0 ) {
			return null;
		}
		return array(
			'id'          => (string) $en['id'],
			'sequence_id' => (string) $en['sequenceId'],
			'lead_id'     => (string) $en['leadId'],
			'email_lower' => $email,
			'step'        => (int) $en['step'],
			'next_at'     => gmdate( 'Y-m-d H:i:s', (int) ( ( is_numeric( $en['nextAt'] ?? null ) ? (float) $en['nextAt'] : time() * 1000 ) / 1000 ) ),
			'done'        => ! empty( $en['done'] ) ? 1 : 0,
			'done_reason' => is_string( $en['doneReason'] ?? null ) ? substr( $en['doneReason'], 0, 40 ) : null,
		);
	}

	/**
	 * @param array<string,mixed> $row Valid enrolment.
	 * @return string written, existing or failed.
	 */
	private static function insert_enrollment( array $row ): string {
		global $wpdb;
		if ( ! self::seam_ok( 'enrollment' ) ) {
			return 'failed';
		}
		return self::outcome( $wpdb->query( $wpdb->prepare(
			'INSERT IGNORE INTO ' . TTLB_Db::table( 'camp_enrollments' ) . ' (id, sequence_id, lead_id, email_lower, step, next_at, done, done_reason, created_at) VALUES (%s, %s, %s, %s, %d, %s, %d, %s, %s)', // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$row['id'],
			$row['sequence_id'],
			$row['lead_id'],
			$row['email_lower'],
			$row['step'],
			$row['next_at'],
			$row['done'],
			$row['done_reason'],
			TTLB_Camp_Store::dt( time() )
		) ) );
	}

	/**
	 * @param mixed $rev Review row.
	 * @return array<string,mixed>|null
	 */
	private static function valid_review( $rev ): ?array {
		if ( ! is_array( $rev ) || ! self::valid_id( $rev['id'] ?? null ) || ! is_string( $rev['bookingId'] ?? null ) || '' === $rev['bookingId'] ) {
			return null;
		}
		$email = self::lower_email( $rev['email'] ?? null );
		if ( null === $email || ! is_numeric( $rev['dueAt'] ?? null ) ) {
			return null;
		}
		return array(
			'id'          => (string) $rev['id'],
			'booking_id'  => substr( (string) $rev['bookingId'], 0, 64 ),
			'email_lower' => $email,
			'name'        => TTLB_Camp_Render::one_line( is_string( $rev['name'] ?? null ) ? $rev['name'] : '', 200 ),
			'due_at'      => gmdate( 'Y-m-d H:i:s', (int) ( (float) $rev['dueAt'] / 1000 ) ),
			'status'      => is_string( $rev['status'] ?? null ) ? $rev['status'] : 'scheduled',
		);
	}

	/**
	 * @param array<string,mixed> $row Valid review.
	 * @return string written, existing or failed.
	 */
	private static function insert_review( array $row ): string {
		global $wpdb;
		if ( ! self::seam_ok( 'review' ) ) {
			return 'failed';
		}
		$now = TTLB_Camp_Store::dt( time() );
		return self::outcome( $wpdb->query( $wpdb->prepare(
			"INSERT IGNORE INTO " . TTLB_Db::table( 'camp_reviews' ) . " (id, booking_id, email_lower, name, due_at, status, reason, queued_at, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, 'scheduled', NULL, NULL, %s, %s)", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$row['id'],
			$row['booking_id'],
			$row['email_lower'],
			$row['name'],
			$row['due_at'],
			$now,
			$now
		) ) );
	}

	/**
	 * @param mixed              $bc           Broadcast row.
	 * @param array<string,bool> $template_ids Imported template ids.
	 * @return array<string,mixed>|null
	 */
	private static function valid_broadcast( $bc, array $template_ids ): ?array {
		if ( ! is_array( $bc ) || ! self::valid_id( $bc['id'] ?? null ) || ! is_string( $bc['name'] ?? null ) || '' === trim( $bc['name'] ) || ! isset( $template_ids[ (string) ( $bc['templateId'] ?? '' ) ] ) ) {
			return null;
		}
		$seg      = is_array( $bc['segment'] ?? null ) ? $bc['segment'] : array();
		$statuses = array();
		foreach ( is_array( $seg['statuses'] ?? null ) ? $seg['statuses'] : array() as $status ) {
			if ( is_string( $status ) && in_array( $status, TTLB_Camp_Validate::STATUSES, true ) ) {
				$statuses[] = $status;
			}
		}
		$tags = array();
		foreach ( is_array( $seg['tags'] ?? null ) ? $seg['tags'] : array() as $tag ) {
			if ( is_string( $tag ) && '' !== trim( $tag ) ) {
				$tags[] = TTLB_Camp_Render::one_line( $tag, 40 );
			}
		}
		$after = isset( $seg['createdAfter'] ) && is_string( $seg['createdAfter'] ) ? strtotime( $seg['createdAfter'] ) : false;
		return array(
			'id'          => (string) $bc['id'],
			'name'        => TTLB_Camp_Render::one_line( $bc['name'], 120 ),
			'template_id' => (string) $bc['templateId'],
			'segment'     => array(
				'statuses'      => $statuses,
				'tags'          => $tags,
				'created_after' => false === $after ? null : gmdate( 'Y-m-d H:i:s', $after ),
			),
		);
	}

	/**
	 * @param array<string,mixed> $row Valid broadcast (draft).
	 * @return string written, existing or failed.
	 */
	private static function insert_broadcast( array $row ): string {
		global $wpdb;
		if ( ! self::seam_ok( 'broadcast' ) ) {
			return 'failed';
		}
		$now = TTLB_Camp_Store::dt( time() );
		return self::outcome( $wpdb->query( $wpdb->prepare(
			"INSERT IGNORE INTO " . TTLB_Db::table( 'camp_broadcasts' ) . " (id, name, template_id, segment, status, created_at, updated_at) VALUES (%s, %s, %s, %s, 'draft', %s, %s)", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$row['id'],
			$row['name'],
			$row['template_id'],
			(string) wp_json_encode( $row['segment'] ),
			$now,
			$now
		) ) );
	}

	/**
	 * @param string $email_lower Address.
	 * @param string $token_id    Unsubscribe id.
	 * @return string written, existing or failed.
	 */
	private static function insert_unsubscribe_id( string $email_lower, string $token_id ): string {
		global $wpdb;
		if ( ! self::seam_ok( 'unsubscribe_id' ) ) {
			return 'failed';
		}
		return self::outcome( $wpdb->query( $wpdb->prepare( 'INSERT IGNORE INTO ' . TTLB_Db::table( 'camp_ids' ) . ' (email_lower, token_id, created_at) VALUES (%s, %s, %s)', $email_lower, $token_id, TTLB_Camp_Store::dt( time() ) ) ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}
}
