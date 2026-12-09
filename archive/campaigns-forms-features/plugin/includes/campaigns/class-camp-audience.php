<?php
/**
 * Adapter between campaigns and the leads module. Campaigns never call the CRM code. This class reads the leads tables by
 * SQL, prepared statements only, and only when they exist. When they do not, the audience is empty.
 *
 * Expected CRM tables (owned by the CRM module, see docs/ttlb-campaigns.md):
 *   ttlb_leads         id, email, name, company, status, tags (JSON array or comma list), created_at, updated_at
 *   ttlb_lead_events   lead_id, type, created_at, id   (the timeline; origin events are the four trigger types)
 *
 * Tests and other modules can replace the rows with the filter `ttlb_campaign_audience_leads` (receives the normalised
 * rows, returns the rows to use).
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class TTLB_Campaign_Audience {

	/** Timeline types that decide where a lead came from (the first one is the origin). */
	const ORIGIN_TYPES = array( 'booking.booked', 'form.submitted', 'chat.started', 'contact.message' );

	/**
	 * Normalised lead rows. Each row: id, email, email_lower, name, company, status, tags (lower-case list), created_at
	 * (UTC datetime), last_activity_at (UTC datetime), origin_type (string or null), origin_at (UTC datetime or null).
	 *
	 * @return array<int,array<string,mixed>>
	 */
	public static function leads(): array {
		$rows = self::fetch();
		$rows = apply_filters( 'ttlb_campaign_audience_leads', $rows );
		return is_array( $rows ) ? array_values( $rows ) : array();
	}

	/**
	 * Reads the rows from the CRM tables. Empty when the leads table does not exist.
	 *
	 * @return array<int,array<string,mixed>>
	 */
	private static function fetch(): array {
		global $wpdb;
		$leads_table  = TTLB_Db::table( 'leads' );
		$events_table = TTLB_Db::table( 'lead_events' );
		if ( ! self::table_exists( $leads_table ) ) {
			return array();
		}
		$leads = $wpdb->get_results( "SELECT id, email, email_lower, name, company, status, tags, created_at, updated_at FROM {$leads_table} ORDER BY created_at, id", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table(), no user input.
		if ( ! is_array( $leads ) ) {
			return array();
		}

		$origins = array();
		if ( self::table_exists( $events_table ) ) {
			$placeholders = implode( ',', array_fill( 0, count( self::ORIGIN_TYPES ), '%s' ) );
			$sql          = $wpdb->prepare( "SELECT lead_id, type, at FROM {$events_table} WHERE type IN ({$placeholders}) ORDER BY at, seq", self::ORIGIN_TYPES ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- placeholders only.
			$events       = $wpdb->get_results( $sql, ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- prepared above.
			foreach ( is_array( $events ) ? $events : array() as $event ) {
				$lead_id = (string) $event['lead_id'];
				if ( ! isset( $origins[ $lead_id ] ) ) {
					$origins[ $lead_id ] = array( (string) $event['type'], substr( (string) $event['at'], 0, 19 ) );
				}
			}
		}

		$out = array();
		foreach ( $leads as $lead ) {
			$id     = (string) $lead['id'];
			$email  = trim( (string) $lead['email'] );
			$origin = $origins[ $id ] ?? null;
			$out[]  = array(
				'id'               => $id,
				'email'            => $email,
				'email_lower'      => TTLB_Camp_Store::fold( (string) ( $lead['email_lower'] ?? $email ) ),
				'name'             => (string) ( $lead['name'] ?? '' ),
				'company'          => (string) ( $lead['company'] ?? '' ),
				'status'           => (string) ( $lead['status'] ?? '' ),
				'tags'             => self::tags( $lead['tags'] ?? '' ),
				'created_at'       => substr( (string) $lead['created_at'], 0, 19 ),
				'last_activity_at' => substr( (string) ( $lead['updated_at'] ?? $lead['created_at'] ), 0, 19 ),
				'origin_type'      => null === $origin ? null : $origin[0],
				'origin_at'        => null === $origin ? null : $origin[1],
			);
		}
		return $out;
	}

	/**
	 * Tags from a JSON array or a comma-separated text, lower-cased, without empty values.
	 *
	 * @param mixed $raw Stored tags.
	 * @return string[]
	 */
	public static function tags( $raw ): array {
		$list = array();
		if ( is_string( $raw ) && '' !== $raw && '[' === $raw[0] ) {
			$decoded = json_decode( $raw, true );
			$list    = is_array( $decoded ) ? $decoded : array();
		} elseif ( is_string( $raw ) ) {
			$list = explode( ',', $raw );
		}
		$out = array();
		foreach ( $list as $tag ) {
			if ( ! is_string( $tag ) ) {
				continue;
			}
			$clean = strtolower( trim( $tag ) );
			if ( '' !== $clean ) {
				$out[] = $clean;
			}
		}
		return array_values( array_unique( $out ) );
	}

	/**
	 * Whether a table exists (prepared check).
	 *
	 * @param string $table Full table name.
	 * @return bool
	 */
	private static function table_exists( string $table ): bool {
		global $wpdb;
		return $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $table ) ) === $table; // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}
}
