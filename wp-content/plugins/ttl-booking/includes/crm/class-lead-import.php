<?php
/**
 * Lead import engine: reads a CSV of contacts and writes them through TTLB_Leads::create (new leads) or TTLB_Leads::update
 * plus a timeline note (fill mode). Used by the Leads admin screen and by `wp ttlb leads import`. No screens here.
 *
 * Nothing in this class sends mail. Cell values are never logged; callers get counts and reason codes.
 *
 * Idempotence: every import has a marker (random hex, kept with the job). A lead created by this import carries the marker
 * in its "created" timeline entry; a fill note carries it as a "Import <tag>:" prefix. A row that a resumed or replayed
 * batch meets again is therefore counted as created or updated (not as a duplicate) and is not written twice.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * CSV lead import: parsing, column mapping, row checks, dry run and real run.
 */
final class TTLB_Lead_Import {

	/** Upload and file size limit, in bytes (5 MB). */
	const MAX_BYTES = 5242880;

	/** Data rows per file. */
	const MAX_ROWS = 5000;

	/** Rows per admin request. Files at or under SINGLE_MAX rows are imported in one request. */
	const BATCH = 200;

	/** Rows per saved step: progress is saved after every CHUNK rows, so a failure loses at most one chunk of bookkeeping. */
	const CHUNK = 50;

	/** Files with at most this many rows are imported in one request, with no progress screen. */
	const SINGLE_MAX = 500;

	/** Invalid rows listed in the preview (row number and reason only). */
	const PREVIEW_INVALID = 20;

	/** Valid rows shown in the preview (escaped). */
	const PREVIEW_VALID = 5;

	/** Lock lifetime, seconds: a run that dies releases its lock after this. */
	const LOCK_TTL = 600;

	/** Timeline text for each imported lead. The marker tag is appended, see created_text(). */
	const EVENT_TEXT = 'Imported from a CSV file';

	/** Lead source label stored on imported leads (shown as "From tag" on the detail screen). */
	const SOURCE_LABEL = 'import';

	/** Fields the import knows, in mapping order. */
	const FIELDS = array( 'email', 'name', 'first_name', 'last_name', 'company', 'website', 'phone', 'status', 'tags', 'value', 'next_follow_up', 'note', 'source', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content' );

	/** Header synonyms per field. Compared after key(): lower case, punctuation turned into single spaces. */
	const SYNONYMS = array(
		'email'          => array( 'email', 'e mail', 'email address', 'e mail address', 'mail' ),
		'name'           => array( 'name', 'full name', 'contact name', 'lead name' ),
		'first_name'     => array( 'first name', 'firstname', 'given name' ),
		'last_name'      => array( 'last name', 'lastname', 'surname', 'family name' ),
		'company'        => array( 'company', 'company name', 'organisation', 'organization', 'business', 'account' ),
		'website'        => array( 'website', 'web site', 'url', 'site', 'homepage', 'web' ),
		'phone'          => array( 'phone', 'phone number', 'mobile', 'mobile number', 'tel', 'telephone' ),
		'status'         => array( 'status', 'lead status', 'stage' ),
		'tags'           => array( 'tags', 'tag', 'labels' ),
		'value'          => array( 'value', 'deal value', 'amount', 'deal amount' ),
		'next_follow_up' => array( 'next follow up', 'follow up', 'follow up date', 'next follow up date', 'nextfollowup' ),
		'note'           => array( 'note', 'notes', 'comment', 'comments' ),
		'source'         => array( 'source', 'lead source' ),
		'utm_source'     => array( 'utm source' ),
		'utm_medium'     => array( 'utm medium' ),
		'utm_campaign'   => array( 'utm campaign' ),
		'utm_term'       => array( 'utm term' ),
		'utm_content'    => array( 'utm content' ),
	);

	/** Reasons for a row that is not imported. */
	const REASONS = array( 'missing_email', 'invalid_email', 'write_failed' );

	/** Warnings: the row is imported, one field is dropped or clipped. Counted per field, never with values. */
	const WARNINGS = array( 'values_clipped', 'invalid_value_dropped', 'invalid_follow_up_dropped', 'invalid_status_dropped', 'invalid_tags_dropped' );

	/** Folding used for duplicate checks within a file: accents and case, as the table's collation treats them. */
	const FOLD = array(
		'à' => 'a', 'á' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a', 'å' => 'a', 'æ' => 'ae', 'ç' => 'c',
		'è' => 'e', 'é' => 'e', 'ê' => 'e', 'ë' => 'e', 'ì' => 'i', 'í' => 'i', 'î' => 'i', 'ï' => 'i',
		'ñ' => 'n', 'ò' => 'o', 'ó' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o', 'ø' => 'o', 'ù' => 'u',
		'ú' => 'u', 'û' => 'u', 'ü' => 'u', 'ý' => 'y', 'ÿ' => 'y', 'ß' => 'ss',
	);

	/** Shown when the file is not UTF-8 and the Windows-1252 option is off. */
	const NOT_UTF8 = 'The file is not UTF-8 text. In Excel choose Save As, then CSV UTF-8 (Comma delimited) and upload it again. Or tick "My file is Windows-1252 (Excel CSV)" and upload again.';

	/**
	 * Reads a file for the CLI: a real, readable file of at most MAX_BYTES.
	 *
	 * @param string $path Path as given.
	 * @return string File bytes.
	 * @throws TTLB_Api_Error 400 when the path is not a readable file or is too large.
	 */
	public static function read_file( string $path ): string {
		$real = realpath( $path );
		if ( false === $real || ! is_file( $real ) || ! is_readable( $real ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The file does not exist or cannot be read.' );
		}
		if ( filesize( $real ) > self::MAX_BYTES ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The file is larger than 5 MB.' );
		}
		$bytes = file_get_contents( $real ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local file given by the admin.
		if ( false === $bytes ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The file cannot be read.' );
		}
		return $bytes;
	}

	/**
	 * Parses CSV bytes. Encodings: UTF-8 (BOM optional), UTF-16 with BOM (converted), Windows-1252 when $cp1252 is set.
	 * Delimiter: an Excel "sep=" first line, else detected among comma, semicolon and tab. Excel-style quoting.
	 *
	 * @param string $bytes  File content.
	 * @param bool   $cp1252 The uploader said the file is Windows-1252.
	 * @return array{header: string[], rows: string[][], delimiter: string}
	 * @throws TTLB_Api_Error 400 for an empty, non-text, unclosed-quote or over-long file.
	 */
	public static function parse( string $bytes, bool $cp1252 = false ): array {
		if ( strlen( $bytes ) > self::MAX_BYTES ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The file is larger than 5 MB.' );
		}
		$bytes     = self::to_utf8( $bytes, $cp1252 );
		$delimiter = null;
		if ( 1 === preg_match( '/^sep=(.)\r?\n/', $bytes, $m ) ) {
			if ( ! in_array( $m[1], array( ',', ';', "\t" ), true ) ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'The sep= line must name a comma, a semicolon or a tab.' );
			}
			$delimiter = $m[1];
			$bytes     = (string) substr( $bytes, strlen( $m[0] ) );
		}
		if ( '' === trim( $bytes ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The file is empty.' );
		}
		$delimiter = $delimiter ?? self::detect_delimiter( $bytes );
		$records   = self::records( $bytes, $delimiter );
		if ( array() === $records ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The file is empty.' );
		}
		$header = array_map( 'trim', array_shift( $records ) );
		if ( array() === array_filter( $header, static fn( string $h ): bool => '' !== $h ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The first row must be the column names.' );
		}
		if ( count( $records ) > self::MAX_ROWS ) {
			throw new TTLB_Api_Error( 400, 'too_many_rows', 'The file has more than ' . self::MAX_ROWS . ' data rows. Split it into smaller files.' );
		}
		$rows = array();
		foreach ( $records as $record ) {
			$rows[] = array_map( 'trim', $record );
		}
		return array(
			'header'    => $header,
			'rows'      => $rows,
			'delimiter' => $delimiter,
		);
	}

	/**
	 * Turns the file into UTF-8: drops a UTF-8 or UTF-16 byte order mark, converts UTF-16, and converts Windows-1252 when
	 * the uploader asked for it. Any other non-UTF-8 file is refused with the fix.
	 *
	 * @param string $bytes  Raw bytes.
	 * @param bool   $cp1252 Windows-1252 option.
	 * @return string
	 * @throws TTLB_Api_Error 400.
	 */
	private static function to_utf8( string $bytes, bool $cp1252 ): string {
		if ( str_starts_with( $bytes, "\xEF\xBB\xBF" ) ) {
			return (string) substr( $bytes, 3 );
		}
		if ( str_starts_with( $bytes, "\xFF\xFE" ) || str_starts_with( $bytes, "\xFE\xFF" ) ) {
			$from = "\xFF" === $bytes[0] ? 'UTF-16LE' : 'UTF-16BE';
			$out  = mb_convert_encoding( (string) substr( $bytes, 2 ), 'UTF-8', $from );
			if ( ! is_string( $out ) || ! mb_check_encoding( $out, 'UTF-8' ) ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'The UTF-16 file could not be read. In Excel choose Save As, then CSV UTF-8 (Comma delimited).' );
			}
			return $out;
		}
		if ( mb_check_encoding( $bytes, 'UTF-8' ) ) {
			return $bytes;
		}
		if ( $cp1252 ) {
			return (string) mb_convert_encoding( $bytes, 'UTF-8', 'Windows-1252' );
		}
		throw new TTLB_Api_Error( 400, 'invalid_input', self::NOT_UTF8 );
	}

	/**
	 * The delimiter that gives the most consistent column count over the first records. Ties go to the wider header,
	 * then to the comma.
	 *
	 * @param string $bytes File content (BOM removed).
	 * @return string
	 */
	private static function detect_delimiter( string $bytes ): string {
		$sample = substr( $bytes, 0, 8192 );
		if ( strlen( $bytes ) > 8192 ) {
			$cut    = strrpos( $sample, "\n" );
			$sample = false === $cut ? '' : substr( $sample, 0, $cut + 1 );
		}
		$best       = ',';
		$best_score = array( -1, -1 );
		foreach ( array( ',', ';', "\t" ) as $candidate ) {
			// Lenient: an unclosed quote is read to the end of the sample, so the candidate is still scored. The strict
			// check happens in parse(), on the chosen delimiter only.
			$records = self::records( $sample, $candidate, false );
			$records = array_values( array_filter( $records, static fn( array $r ): bool => array() !== $r && ! ( 1 === count( $r ) && '' === trim( $r[0] ) ) ) );
			$records = array_slice( $records, 0, 20 );
			if ( array() === $records ) {
				continue;
			}
			$width = count( $records[0] );
			$same  = 0;
			foreach ( $records as $record ) {
				if ( count( $record ) === $width ) {
					++$same;
				}
			}
			$score = array( $width > 1 ? $same : 0, $width );
			if ( $score > $best_score ) {
				$best       = $candidate;
				$best_score = $score;
			}
		}
		return $best;
	}

	/**
	 * Splits CSV text into records. A byte scan is safe: delimiters and quotes are ASCII and UTF-8 never uses ASCII bytes
	 * inside a multi-byte character. A quote opens a quoted cell when only blanks come before it.
	 *
	 * @param string $text      Text.
	 * @param string $delimiter One byte.
	 * @param bool   $strict    Refuse an unclosed quoted cell (false: read it to the end, used only for detection).
	 * @return string[][]
	 * @throws TTLB_Api_Error 400 when a quoted cell is not closed and $strict is set.
	 */
	private static function records( string $text, string $delimiter, bool $strict = true ): array {
		$records = array();
		$record  = array();
		$cell    = '';
		$quoted  = false;
		$len     = strlen( $text );
		for ( $i = 0; $i < $len; ) {
			$ch = $text[ $i ];
			if ( $quoted ) {
				if ( '"' === $ch ) {
					if ( $i + 1 < $len && '"' === $text[ $i + 1 ] ) {
						$cell .= '"';
						$i    += 2;
						continue;
					}
					$quoted = false;
					++$i;
					continue;
				}
				$cell .= $ch;
				++$i;
				continue;
			}
			if ( '"' === $ch && '' === trim( $cell ) ) {
				$cell   = '';
				$quoted = true;
				++$i;
				continue;
			}
			if ( $delimiter === $ch ) {
				$record[] = $cell;
				$cell     = '';
				++$i;
				continue;
			}
			if ( "\r" === $ch || "\n" === $ch ) {
				$record[]  = $cell;
				$records[] = $record;
				$record    = array();
				$cell      = '';
				++$i;
				if ( "\r" === $ch && $i < $len && "\n" === $text[ $i ] ) {
					++$i;
				}
				continue;
			}
			$cell .= $ch;
			++$i;
		}
		if ( $quoted && $strict ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The file has a quoted cell that is not closed.' );
		}
		if ( '' !== $cell || array() !== $record ) {
			$record[]  = $cell;
			$records[] = $record;
		}
		return $records;
	}

	/**
	 * Column for each field from the header, by synonym (case and punctuation ignored). Null when no column matches.
	 *
	 * @param string[] $header Header cells.
	 * @return array<string,int|null>
	 */
	public static function auto_map( array $header ): array {
		$keys = array();
		foreach ( $header as $index => $label ) {
			$key = self::key( (string) $label );
			if ( '' !== $key && ! isset( $keys[ $key ] ) ) {
				$keys[ $key ] = $index;
			}
		}
		$map = array();
		foreach ( self::FIELDS as $field ) {
			$map[ $field ] = null;
			foreach ( self::SYNONYMS[ $field ] as $synonym ) {
				if ( isset( $keys[ self::key( $synonym ) ] ) ) {
					$map[ $field ] = $keys[ self::key( $synonym ) ];
					break;
				}
			}
		}
		return $map;
	}

	/**
	 * Applies the admin's choices on top of the automatic mapping. null or '' ignores a field.
	 *
	 * @param array<string,int|null> $auto    Automatic mapping.
	 * @param array<string,mixed>    $choices Field => column index, or null to ignore.
	 * @param string[]               $header  Header cells.
	 * @return array<string,int|null>
	 * @throws TTLB_Api_Error 400 for an unknown field, a column not in the header, or no email column.
	 */
	public static function apply_choices( array $auto, array $choices, array $header ): array {
		$map = $auto;
		foreach ( $choices as $field => $index ) {
			if ( ! in_array( $field, self::FIELDS, true ) ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'Unknown field in the mapping.' );
			}
			if ( null === $index || '' === $index ) {
				$map[ $field ] = null;
				continue;
			}
			if ( ! is_numeric( $index ) || (int) $index < 0 || (int) $index >= count( $header ) ) {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'A mapped column is not in the file.' );
			}
			$map[ $field ] = (int) $index;
		}
		if ( null === $map['email'] ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'The email column is required. Map a column to email.' );
		}
		return $map;
	}

	/**
	 * Import options, checked: duplicates (skip or fill), the status for rows without one, an optional tag for every new
	 * lead, and the import marker (kept with the job; a random one is made when none is given).
	 *
	 * @param array<string,mixed> $in Input.
	 * @return array{duplicates: string, status: string, tag: string, marker: string}
	 * @throws TTLB_Api_Error 400.
	 */
	public static function options( array $in ): array {
		$duplicates = isset( $in['duplicates'] ) ? (string) $in['duplicates'] : 'skip';
		if ( ! in_array( $duplicates, array( 'skip', 'fill' ), true ) ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'Duplicates must be skip or fill.' );
		}
		$status = isset( $in['status'] ) && '' !== (string) $in['status'] ? strtolower( trim( (string) $in['status'] ) ) : 'new';
		$status = TTLB_Leads::normalize_status( $status );
		$tags   = isset( $in['tag'] ) && '' !== trim( (string) $in['tag'] ) ? TTLB_Leads::normalize_tags( array( (string) $in['tag'] ) ) : array();
		$marker = isset( $in['marker'] ) && 1 === preg_match( '/^[a-f0-9]{8,32}$/', (string) $in['marker'] ) ? (string) $in['marker'] : bin2hex( random_bytes( 6 ) );
		return array(
			'duplicates' => $duplicates,
			'status'     => $status,
			'tag'        => $tags[0] ?? '',
			'marker'     => $marker,
		);
	}

	/**
	 * Short form of the marker used in timeline text.
	 *
	 * @param string $marker Marker.
	 * @return string
	 */
	public static function job_tag( string $marker ): string {
		return substr( $marker, 0, 12 );
	}

	/**
	 * Counts for a run. Keys are fixed so batches can be added up.
	 *
	 * @return array<string,mixed>
	 */
	public static function empty_counts(): array {
		return array(
			'rows'      => 0,
			'created'   => 0,
			'updated'   => 0,
			'duplicate' => 0,
			'invalid'   => 0,
			'failed'    => 0,
			'blank'     => 0,
			'reasons'   => array(),
			'warnings'  => array(),
		);
	}

	/**
	 * Adds one batch's counts to a total.
	 *
	 * @param array<string,mixed> $total Total, changed in place.
	 * @param array<string,mixed> $batch Counts from run().
	 * @return void
	 */
	public static function add_counts( array &$total, array $batch ): void {
		foreach ( array( 'rows', 'created', 'updated', 'duplicate', 'invalid', 'failed', 'blank' ) as $key ) {
			$total[ $key ] = (int) $total[ $key ] + (int) $batch[ $key ];
		}
		foreach ( array( 'reasons', 'warnings' ) as $group ) {
			foreach ( (array) ( $batch[ $group ] ?? array() ) as $code => $n ) {
				$total[ $group ][ $code ] = (int) ( $total[ $group ][ $code ] ?? 0 ) + (int) $n;
			}
		}
	}

	/**
	 * Folds an address for the duplicate check inside a file: lower case, and accents removed as the table's collation
	 * does, so that "josé@x" and "jose@x" are one address in a dry run and in a real run.
	 *
	 * @param string $email Address.
	 * @return string
	 */
	public static function fold( string $email ): string {
		return strtr( mb_strtolower( $email, 'UTF-8' ), self::FOLD );
	}

	/**
	 * Checks and (unless dry) writes the rows from $start on, up to $length of them. Row numbers count data rows from 1.
	 * $seen holds the folded addresses already handled in this file and is updated.
	 *
	 * A dry run takes the same path as a real run and writes nothing, so its counts match a real run on the same data.
	 *
	 * @param array<string,mixed>    $parsed Result of parse().
	 * @param array<string,int|null> $map    Mapping from apply_choices().
	 * @param array<string,mixed>    $opt    Options from options().
	 * @param array<string,bool>     $seen   Folded addresses handled so far (by reference).
	 * @param bool                   $dry    Dry run: no writes.
	 * @param int                    $start  First row index (0-based).
	 * @param int                    $length Rows in this batch.
	 * @return array{counts: array<string,mixed>, rejected: array<int,array<int,string>>, invalid_preview: array<int,array<string,mixed>>, valid_preview: array<int,array<string,string>>}
	 */
	public static function run( array $parsed, array $map, array $opt, array &$seen, bool $dry, int $start, int $length ): array {
		global $wpdb;
		$leads  = TTLB_Db::table( 'leads' );
		$ncols  = count( $parsed['header'] );
		$tag    = self::job_tag( (string) ( $opt['marker'] ?? '' ) );
		$counts = self::empty_counts();
		$out    = array( 'rejected' => array(), 'invalid_preview' => array(), 'valid_preview' => array() );
		$rows   = array_slice( $parsed['rows'], $start, $length );
		foreach ( $rows as $offset => $cells ) {
			$number = $start + $offset + 1;
			do_action( 'ttlb_lead_import_row', $number );
			++$counts['rows'];
			$cells = array_slice( array_pad( $cells, $ncols, '' ), 0, $ncols );
			$row   = self::row_input( $cells, $map, $opt, $tag );
			if ( 'blank' === $row['reason'] ) {
				++$counts['blank'];
				continue;
			}
			if ( null !== $row['reason'] ) {
				self::reject( $counts, $out, $cells, $number, $row['reason'] );
				continue;
			}
			foreach ( $row['warnings'] as $code => $n ) {
				$counts['warnings'][ $code ] = (int) ( $counts['warnings'][ $code ] ?? 0 ) + $n;
			}
			$input = $row['input'];
			$key   = self::fold( $input['email'] );
			if ( isset( $seen[ $key ] ) ) {
				++$counts['duplicate'];
				continue;
			}
			$seen[ $key ] = true;
			$lower        = mb_strtolower( $input['email'], 'UTF-8' );
			$id           = (string) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$leads} WHERE email_lower = %s", $lower ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from TTLB_Db::table().
			if ( '' !== $id ) {
				self::existing( $counts, $out, $id, $input, $opt, $dry, $cells, $number, $tag );
				continue;
			}
			self::create_one( $counts, $out, $input, $opt, $dry, $cells, $number, $tag );
		}
		return array(
			'counts'          => $counts,
			'rejected'        => $out['rejected'],
			'invalid_preview' => $out['invalid_preview'],
			'valid_preview'   => $out['valid_preview'],
		);
	}

	/**
	 * Timeline text of a created lead: the marker tag is kept so a resumed run recognises the lead.
	 *
	 * @param string $tag Job tag.
	 * @return string
	 */
	public static function created_text( string $tag ): string {
		return self::EVENT_TEXT . ' (import ' . $tag . ')';
	}

	/**
	 * Handles a row whose address is already in the CRM: skipped, or (fill mode) empty fields are filled and a marked note
	 * is added. A lead this import created earlier (resumed run) counts as created; a lead this import already updated
	 * counts as updated and is not written again.
	 *
	 * @param array<string,mixed> $counts Counts (by reference).
	 * @param array<string,mixed> $out    Rejected and preview lists (by reference).
	 * @param string              $id     Existing lead id.
	 * @param array<string,mixed> $input  Normalized row.
	 * @param array<string,mixed> $opt    Options.
	 * @param bool                $dry    Dry run.
	 * @param string[]            $cells  Row cells.
	 * @param int                 $number Row number.
	 * @param string              $tag    Job tag.
	 * @return void
	 */
	private static function existing( array &$counts, array &$out, string $id, array $input, array $opt, bool $dry, array $cells, int $number, string $tag ): void {
		try {
			$lead = TTLB_Leads::get( $id );
		} catch ( Throwable $e ) {
			self::reject( $counts, $out, $cells, $number, 'write_failed' );
			return;
		}
		foreach ( (array) ( $lead['timeline'] ?? array() ) as $event ) {
			if ( 'created' === ( $event['type'] ?? '' ) && '' !== $tag && false !== strpos( (string) ( $event['text'] ?? '' ), '(import ' . $tag . ')' ) ) {
				++$counts['created'];
				return;
			}
		}
		if ( 'fill' !== $opt['duplicates'] ) {
			++$counts['duplicate'];
			return;
		}
		$prefix = 'Import ' . $tag . ': ';
		foreach ( (array) ( $lead['timeline'] ?? array() ) as $event ) {
			if ( 'note' === ( $event['type'] ?? '' ) && 0 === strpos( (string) ( $event['text'] ?? '' ), $prefix ) ) {
				++$counts['updated'];
				return;
			}
		}
		$patch = array();
		foreach ( array( 'phone', 'company', 'website' ) as $key ) {
			if ( '' === (string) ( $lead[ $key ] ?? '' ) && '' !== (string) ( $input[ $key ] ?? '' ) ) {
				$patch[ $key ] = $input[ $key ];
			}
		}
		if ( null === ( $lead['value'] ?? null ) && null !== $input['value'] ) {
			$patch['value'] = $input['value'];
		}
		if ( null === ( $lead['nextFollowUp'] ?? null ) && null !== $input['nextFollowUp'] ) {
			$patch['nextFollowUp'] = $input['nextFollowUp'];
		}
		if ( array() === ( $lead['tags'] ?? array() ) && array() !== $input['tags'] ) {
			$patch['tags'] = $input['tags'];
		}
		$note = (string) ( $input['note'] ?? '' );
		if ( array() === $patch && '' === $note ) {
			++$counts['duplicate'];
			return;
		}
		if ( ! $dry ) {
			try {
				if ( array() !== $patch ) {
					TTLB_Leads::update( $id, $patch );
				}
				TTLB_Leads::add_note( $id, $prefix . ( '' !== $note ? $note : 'empty fields filled from the CSV file' ) );
			} catch ( Throwable $e ) {
				self::reject( $counts, $out, $cells, $number, 'write_failed' );
				return;
			}
		}
		++$counts['updated'];
	}

	/**
	 * Creates one new lead (the same path as TTLB_Leads::create: one transaction, checked writes, a created entry).
	 *
	 * @param array<string,mixed> $counts Counts (by reference).
	 * @param array<string,mixed> $out    Rejected and preview lists (by reference).
	 * @param array<string,mixed> $input  Normalized row.
	 * @param array<string,mixed> $opt    Options.
	 * @param bool                $dry    Dry run.
	 * @param string[]            $cells  Row cells.
	 * @param int                 $number Row number.
	 * @param string              $tag    Job tag.
	 * @return void
	 */
	private static function create_one( array &$counts, array &$out, array $input, array $opt, bool $dry, array $cells, int $number, string $tag ): void {
		$tags = $input['tags'];
		if ( '' !== $opt['tag'] ) {
			try {
				$tags = TTLB_Leads::normalize_tags( array_merge( $tags, array( $opt['tag'] ) ) );
			} catch ( Throwable $e ) {
				$tags = $input['tags'];
			}
		}
		$name = '' !== $input['name'] ? $input['name'] : $input['email'];
		$lead = array(
			'name'         => $name,
			'email'        => $input['email'],
			'phone'        => $input['phone'],
			'company'      => $input['company'],
			'website'      => $input['website'],
			'status'       => $input['status'] ?? $opt['status'],
			'tags'         => $tags,
			'value'        => $input['value'],
			'nextFollowUp' => $input['nextFollowUp'],
		);
		if ( ! $dry ) {
			$note = '' !== $input['note'] ? 'Import ' . $tag . ': ' . $input['note'] : '';
			try {
				TTLB_Leads::create(
					$lead,
					array(
						'event_text' => self::created_text( $tag ),
						'source'     => $input['source'],
						'note'       => $note,
					)
				);
			} catch ( TTLB_Api_Error $e ) {
				if ( 409 === $e->status ) {
					++$counts['duplicate'];
					return;
				}
				self::reject( $counts, $out, $cells, $number, 'write_failed' );
				return;
			} catch ( Throwable $e ) {
				self::reject( $counts, $out, $cells, $number, 'write_failed' );
				return;
			}
		}
		++$counts['created'];
		if ( count( $out['valid_preview'] ) < self::PREVIEW_VALID ) {
			$out['valid_preview'][] = array( 'row' => (string) $number, 'name' => $name, 'email' => $lead['email'] );
		}
	}

	/**
	 * Records a row that was not imported: its reason code, the rejected-row list (cells plus reason), and the preview.
	 *
	 * @param array<string,mixed> $counts Counts (by reference).
	 * @param array<string,mixed> $out    Lists (by reference).
	 * @param string[]            $cells  Row cells, already cut to the header width.
	 * @param int                 $number Row number.
	 * @param string              $reason Reason code.
	 * @return void
	 */
	private static function reject( array &$counts, array &$out, array $cells, int $number, string $reason ): void {
		if ( 'write_failed' === $reason ) {
			++$counts['failed'];
		} else {
			++$counts['invalid'];
		}
		$counts['reasons'][ $reason ] = (int) ( $counts['reasons'][ $reason ] ?? 0 ) + 1;
		$out['rejected'][]            = array_merge( $cells, array( $reason ) );
		if ( count( $out['invalid_preview'] ) < self::PREVIEW_INVALID ) {
			$out['invalid_preview'][] = array( 'row' => $number, 'reason' => $reason );
		}
	}

	/**
	 * Turns one row into a checked input. Returns the input, the reason code for a rejected row, or 'blank'. Bad optional
	 * fields are dropped with a warning; the row is still imported.
	 *
	 * @param string[]                                                 $cells Row cells (cut to the header width).
	 * @param array<string,int|null>                                   $map   Mapping.
	 * @param array<string,mixed>                                      $opt   Options.
	 * @param string                                                   $tag   Job tag.
	 * @return array{input: array<string,mixed>, reason: string|null, warnings: array<string,int>}
	 */
	private static function row_input( array $cells, array $map, array $opt, string $tag ): array {
		$get = static function ( string $field ) use ( $cells, $map ): string {
			$index = $map[ $field ] ?? null;
			return null === $index ? '' : (string) ( $cells[ $index ] ?? '' );
		};
		$all_blank = true;
		foreach ( self::FIELDS as $field ) {
			if ( '' !== $get( $field ) ) {
				$all_blank = false;
				break;
			}
		}
		if ( $all_blank ) {
			return array( 'input' => array(), 'reason' => 'blank', 'warnings' => array() );
		}
		$email_raw = $get( 'email' );
		if ( '' === $email_raw ) {
			return array( 'input' => array(), 'reason' => 'missing_email', 'warnings' => array() );
		}
		try {
			$email = TTLB_Leads::normalize_email( $email_raw );
		} catch ( TTLB_Api_Error $e ) {
			return array( 'input' => array(), 'reason' => 'invalid_email', 'warnings' => array() );
		}
		$warnings = array();
		$warn     = static function ( string $code ) use ( &$warnings ): void {
			$warnings[ $code ] = (int) ( $warnings[ $code ] ?? 0 ) + 1;
		};
		$clip = static function ( string $field, string $raw ) use ( $warn ): void {
			$max = TTLB_Leads::LIMITS[ $field ] ?? null;
			if ( null !== $max && mb_strlen( trim( $raw ), 'UTF-8' ) > $max ) {
				$warn( 'values_clipped' );
			}
		};
		$name = $get( 'name' );
		if ( '' === $name ) {
			$name = trim( $get( 'first_name' ) . ' ' . $get( 'last_name' ) );
		}
		$clip( 'name', $name );
		$clip( 'company', $get( 'company' ) );
		$clip( 'website', $get( 'website' ) );
		$clip( 'phone', $get( 'phone' ) );
		$clip( 'note', $get( 'note' ) );

		$status_raw = strtolower( $get( 'status' ) );
		$status     = null;
		if ( '' !== $status_raw ) {
			if ( in_array( $status_raw, TTLB_Leads::STATUSES, true ) ) {
				$status = $status_raw;
			} else {
				$warn( 'invalid_status_dropped' );
			}
		}
		$value = null;
		if ( '' !== $get( 'value' ) ) {
			try {
				$value = self::money( $get( 'value' ) );
			} catch ( Throwable $e ) {
				$warn( 'invalid_value_dropped' );
			}
		}
		$follow_up = null;
		if ( '' !== $get( 'next_follow_up' ) ) {
			try {
				$follow_up = self::follow_up( $get( 'next_follow_up' ) );
			} catch ( Throwable $e ) {
				$warn( 'invalid_follow_up_dropped' );
			}
		}
		$tags = array();
		if ( '' !== $get( 'tags' ) ) {
			try {
				$tags = TTLB_Leads::normalize_tags( preg_split( '/[,;|]/', $get( 'tags' ) ) ?: array() );
			} catch ( Throwable $e ) {
				$warn( 'invalid_tags_dropped' );
			}
		}
		$utm = array();
		foreach ( array( 'source', 'medium', 'campaign', 'term', 'content' ) as $key ) {
			if ( '' !== $get( 'utm_' . $key ) ) {
				$utm[ $key ] = $get( 'utm_' . $key );
			}
		}
		$ref = $get( 'source' );
		try {
			$source = TTLB_Leads::normalize_source(
				array_filter(
					array(
						'from' => self::SOURCE_LABEL,
						'ref'  => '' !== $ref ? $ref : null,
						'utm'  => array() !== $utm ? $utm : null,
					),
					static fn( $v ): bool => null !== $v
				)
			);
		} catch ( Throwable $e ) {
			$source = null;
		}
		$note = TTLB_Leads::text( 'note', $get( 'note' ), TTLB_Leads::LIMITS['note'], true );
		return array(
			'input'    => array(
				'name'         => TTLB_Leads::text( 'name', $name, TTLB_Leads::LIMITS['name'] ),
				'email'        => $email,
				'phone'        => TTLB_Leads::text( 'phone', $get( 'phone' ), TTLB_Leads::LIMITS['phone'] ),
				'company'      => TTLB_Leads::text( 'company', $get( 'company' ), TTLB_Leads::LIMITS['company'] ),
				'website'      => TTLB_Leads::text( 'website', $get( 'website' ), TTLB_Leads::LIMITS['website'] ),
				'status'       => $status,
				'tags'         => $tags,
				'value'        => $value,
				'nextFollowUp' => $follow_up,
				'note'         => $note,
				'source'       => $source,
			),
			'reason'   => null,
			'warnings' => $warnings,
		);
	}

	/**
	 * Money: "1200", "1,200", "$1,200", "1.200,50" and "1200.5" are accepted. Anything else throws.
	 *
	 * @param string $raw Cell.
	 * @return float
	 * @throws TTLB_Api_Error 400.
	 */
	public static function money( string $raw ): float {
		$s = (string) preg_replace( '/[\s\x{00A0}]+/u', '', $raw );
		$s = (string) preg_replace( '/^[\$€£¥]+|[\$€£¥]+$/u', '', $s );
		if ( 1 === preg_match( '/^-?\d{1,3}(,\d{3})+(\.\d+)?$/', $s ) ) {
			$s = str_replace( ',', '', $s );
		} elseif ( 1 === preg_match( '/^-?\d{1,3}(\.\d{3})+(,\d+)?$/', $s ) ) {
			$s = str_replace( ',', '.', str_replace( '.', '', $s ) );
		}
		$value = TTLB_Leads::normalize_value( $s );
		if ( null === $value ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'empty value' );
		}
		return $value;
	}

	/**
	 * Follow-up date. ISO yyyy-mm-dd is always accepted. dd/mm/yyyy and mm/dd/yyyy are accepted only when one part is
	 * above 12 (so the order is certain). Anything else throws.
	 *
	 * @param string $raw Cell.
	 * @return string
	 * @throws TTLB_Api_Error 400.
	 */
	public static function follow_up( string $raw ): string {
		$s = trim( $raw );
		if ( 1 === preg_match( '#^(\d{1,2})/(\d{1,2})/(\d{4})$#', $s, $m ) ) {
			$a = (int) $m[1];
			$b = (int) $m[2];
			if ( $a > 12 && $b <= 12 ) {
				$s = sprintf( '%s-%02d-%02d', $m[3], $b, $a );
			} elseif ( $b > 12 && $a <= 12 ) {
				$s = sprintf( '%s-%02d-%02d', $m[3], $a, $b );
			} else {
				throw new TTLB_Api_Error( 400, 'invalid_input', 'ambiguous date' );
			}
		}
		$out = TTLB_Leads::normalize_follow_up( $s );
		if ( null === $out ) {
			throw new TTLB_Api_Error( 400, 'invalid_input', 'empty date' );
		}
		return $out;
	}

	/**
	 * Header key for matching: lower case, every run of non-letters and non-digits becomes one space.
	 *
	 * @param string $text Text.
	 * @return string
	 */
	private static function key( string $text ): string {
		return trim( (string) preg_replace( '/[^a-z0-9]+/', ' ', strtolower( $text ) ) );
	}

	/**
	 * Lock name for a user (0 for the CLI).
	 *
	 * @param int $user User id.
	 * @return string
	 */
	private static function lock_name( int $user ): string {
		return 'ttlb_import_lock_' . $user;
	}

	/**
	 * Takes the per-user lock atomically. The insert is one statement (add_option uses INSERT ... ON DUPLICATE KEY), so
	 * two processes cannot both succeed. A lock older than LOCK_TTL is taken over with a conditional UPDATE that only
	 * matches the stale value.
	 *
	 * @param int $user User id.
	 * @return bool False when another import holds the lock.
	 */
	public static function acquire( int $user ): bool {
		global $wpdb;
		$name = self::lock_name( $user );
		$now  = (string) time();
		if ( add_option( $name, $now, '', 'no' ) ) {
			return true;
		}
		$held = (string) $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $name ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name from $wpdb.
		if ( '' === $held ) {
			return (bool) add_option( $name, $now, '', 'no' );
		}
		if ( time() - (int) $held < self::LOCK_TTL ) {
			return false;
		}
		$changed = $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->options} SET option_value = %s WHERE option_name = %s AND option_value = %s", $now, $name, $held ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		wp_cache_delete( $name, 'options' );
		wp_cache_delete( 'alloptions', 'options' );
		return 1 === (int) $changed;
	}

	/**
	 * Releases the lock taken by acquire().
	 *
	 * @param int $user User id.
	 * @return void
	 */
	public static function release( int $user ): void {
		delete_option( self::lock_name( $user ) );
	}

	/**
	 * Runs $fn while holding the user's lock. The lock is released even when $fn throws.
	 *
	 * @param int      $user User id.
	 * @param callable $fn   Work to do.
	 * @return mixed What $fn returns.
	 * @throws TTLB_Api_Error 409 when another import holds the lock.
	 */
	public static function locked( int $user, callable $fn ) {
		if ( ! self::acquire( $user ) ) {
			throw new TTLB_Api_Error( 409, 'busy', 'Another import is still running for this account. Wait a few minutes and try again.' );
		}
		try {
			return $fn();
		} finally {
			self::release( $user );
		}
	}
}
