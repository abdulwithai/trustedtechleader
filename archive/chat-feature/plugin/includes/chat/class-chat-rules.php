<?php
/**
 * Deterministic text rules for the chat: yes detection for the confirmation step, the code backstop, the reply length
 * limit, the claim filter and the server summary. Ported from booking-server/src/features/chat/core.mjs. The model is
 * never trusted for any of these decisions.
 *
 * @package TTLB
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

/**
 * Pure functions over strings. No I/O.
 */
final class TTLB_Chat_Rules {

	/** Sent instead of a reply that carries code (OFF_TOPIC_REPLY). */
	const OFF_TOPIC_REPLY = "I can only help with TrustedTechLeader's services. What would you like help with for your business?";

	/** Used when the model's reply claims a save or confirmation the server has not done. */
	const AI_GATHER_REPLY = 'Thanks for that. Could you tell me a bit more about what you need?';

	/** Used when the model call fails and the rule bot has nothing to say. */
	const AI_FALLBACK_MESSAGE = 'Thanks for your message. We will reply as soon as we can.';

	/** Used when the model call fails, there is no rule, and the email is not known yet. */
	const AI_FALLBACK_ASK_EMAIL = 'Thanks for your message. We will reply as soon as we can. Could you leave your email address so we can follow up?';

	/** Length limit of a model reply, in characters. */
	const REPLY_MAX_CHARS = 200;

	/** Characters of the requirements shown on the server summary (the stored value is capped at 2000). */
	const SUMMARY_PROJECT_CHARS = 300;

	/** Sentence limit of a model reply. */
	const REPLY_MAX_SENTENCES = 2;

	/** Yes words, checked on the visitor's latest message only. */
	const YES_RE = '/\b(yes|yep|yeah|yup|correct|confirm|looks good|look good|sounds good|thats right|that is right|all good|perfect|exactly|sure|ok|okay|go ahead|proceed|that works|all correct|yes please)\b/u';

	/** A leading no (not "not", "nothing" or "know"). Leading no-break spaces are folded to spaces first (fold()). */
	const NO_LEAD_RE = '/^\s*(no|nope|nah)\b/u';

	/** Words that mean "something is wrong or should change", even after a yes. */
	const NO_WORD_RE = '/\b(wrong|incorrect|change|update|fix|typo|mistake)\b/u';

	/** A model reply that claims a save, a confirmation or a hand-off. */
	const SAVED_CLAIM_RE = '/\b(i[\'’]?ve (?:saved|recorded|passed)|i have (?:saved|recorded|passed)|your (?:details|information) (?:are|is|have been|were) (?:saved|recorded|confirmed)|passed your details to abdul)\b/iu';

	/** A yes that opens with a yes word. */
	const YES_START_RE = '/^(yes|yep|yeah|yup|correct|confirm|looks good|sounds good|all good|perfect|exactly|sure|ok|okay|go ahead|proceed|that works|all correct|thats right|that is right)\b/u';

	/** A yes followed by more text. Never a plain confirmation. */
	const CONTINUE_RE = '/\b(but|also|actually|and)\b/u';

	/** Thumbs-up emoji, counted as a yes. */
	const THUMBS_UP = "\u{1F44D}";

	/**
	 * Deterministic yes check. The model never decides a confirmation.
	 *
	 * @param string $text Visitor text.
	 * @return bool
	 */
	public static function looks_like_yes( string $text ): bool {
		$s = self::fold( $text );
		if ( 1 === preg_match( self::NO_LEAD_RE, $s ) || 1 === preg_match( self::NO_WORD_RE, $s ) ) {
			return false;
		}
		return 1 === preg_match( self::YES_RE, $s ) || str_contains( $s, self::THUMBS_UP );
	}

	/**
	 * A yes that stands alone: no question mark, no "but/also/actually/and", at most 12 words, and it opens with a yes word
	 * (or is only a thumbs-up). A yes word mid-sentence never confirms.
	 *
	 * @param string $text Visitor text.
	 * @return bool
	 */
	public static function is_standalone_yes( string $text ): bool {
		$raw = self::trim_ws( $text );
		if ( str_contains( $raw, '?' ) || ! self::looks_like_yes( $raw ) ) {
			return false;
		}
		$s = self::fold( $raw );
		if ( 1 === preg_match( self::CONTINUE_RE, $s ) ) {
			return false;
		}
		$stripped = (string) preg_replace( '/^[\s\p{P}\p{S}]+/u', '', $s );
		$words    = preg_split( '/\s+/u', $s, -1, PREG_SPLIT_NO_EMPTY );
		if ( false === $words || count( $words ) > 12 ) {
			return false;
		}
		if ( 1 === preg_match( self::YES_START_RE, $stripped ) ) {
			return true;
		}
		return '' === $stripped && str_contains( $s, self::THUMBS_UP );
	}

	/**
	 * True when the text looks like source code or a code block: fences, definitions, imports, or braces with statements.
	 *
	 * @param string $text Model reply or visitor text.
	 * @return bool
	 */
	public static function looks_like_code( string $text ): bool {
		if ( str_contains( $text, '```' ) ) {
			return true;
		}
		// Line breaks as JavaScript's /m sees them: \r\n, \r, U+2028 and U+2029 all end a line. A PCRE error counts as code.
		$lines = preg_replace( '/\r\n|[\r\x{2028}\x{2029}]/u', "\n", $text );
		if ( null === $lines ) {
			return true;
		}
		if ( 0 !== preg_match( '/^\s*(def |class |import |from \w+ import |function |const |let |var |public |#include|SELECT .+ FROM )/m', $lines ) ) {
			return true;
		}
		if ( 0 !== preg_match( '/\b(def|function)\s+\w+\s*\(/', $lines ) || 0 !== preg_match( '/=>\s*[{(]/', $lines ) ) {
			return true;
		}
		return 0 !== preg_match( '/[{};]\s*\n.*[{};]/s', $lines ) && 0 !== preg_match( '/[=(]/', $lines );
	}

	/**
	 * Trims the ASCII and Unicode spaces (no-break space included), as JavaScript's trim() does.
	 *
	 * @param string $text Input.
	 * @return string
	 */
	public static function trim_ws( string $text ): string {
		$out = preg_replace( '/^[\s\p{Zs}\x{2028}\x{2029}]+|[\s\p{Zs}\x{2028}\x{2029}]+$/u', '', $text );
		return null === $out ? trim( $text ) : $out;
	}

	/**
	 * Stricter code check for the lead fields (name, phone, company, requirements), which the visitor sees on the summary.
	 * Ordinary prose such as "public website for a bakery", "import coffee from Brazil", "let me know" or "class schedule
	 * for kids" is kept: a keyword at the start of a line only counts as code when the same line also has code punctuation.
	 * The reply check (looks_like_code) is unchanged. A PCRE error counts as code.
	 *
	 * @param string $text Lead field value.
	 * @return bool
	 */
	public static function looks_like_lead_code( string $text ): bool {
		if ( str_contains( $text, '```' ) ) {
			return true;
		}
		$lines = preg_replace( '/\r\n|[\r\x{2028}\x{2029}]/u', "\n", $text );
		if ( null === $lines ) {
			return true;
		}
		$strong = array(
			'/<\/?(script|iframe|style|html|body|object|embed|form)\b[^>]*>/i',
			'/\b(def|function)\s+\w+\s*\(/',
			'/=>\s*[{(]/',
			'/[{}]\s*\n.*[{};]/s',
			'/\bSELECT\b.*\bFROM\b/',
			'/\b(INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+\w+\s+SET)\b/',
			'/(^|\n)\s*(sudo|npm\s+(install|run)|pip\s+install|apt(-get)?\s+install|curl\s+-|git\s+(clone|pull|push|commit))\b/',
			'/(^|\n)\s*(\$\s|#!|#include\b)/',
			'/^\s*(def|class|import|from\s+\w+\s+import|function|const|let|var|public|private|protected|static|return|if|for|while)\b[^\n]*[(){};=\[\]<>]/m',
		);
		foreach ( $strong as $pattern ) {
			if ( 0 !== preg_match( $pattern, $lines ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * One chat line, two sentences at most, 200 characters at most. Whitespace is flattened. Whole sentences are kept while
	 * they fit. A single over-long sentence is cut at a word boundary and ends with an ellipsis.
	 *
	 * @param string $text Model reply.
	 * @return string
	 */
	public static function limit_reply( string $text ): string {
		$flat = self::trim_ws( (string) preg_replace( '/[\s\p{Zs}\x{2028}\x{2029}]+/u', ' ', $text ) );
		if ( TTLB_Chat_Model::js_len( $flat ) <= self::REPLY_MAX_CHARS && preg_match_all( '/[.!?](\s|$)/D', $flat ) <= self::REPLY_MAX_SENTENCES ) {
			return $flat;
		}
		$sentences = preg_split( '/(?<=[.!?])\s+/u', $flat );
		$sentences = false === $sentences ? array( $flat ) : array_slice( $sentences, 0, self::REPLY_MAX_SENTENCES );
		$out       = '';
		foreach ( $sentences as $sentence ) {
			$next = '' !== $out ? $out . ' ' . $sentence : $sentence;
			if ( TTLB_Chat_Model::js_len( $next ) > self::REPLY_MAX_CHARS ) {
				break;
			}
			$out = $next;
		}
		if ( '' !== $out ) {
			return $out;
		}
		$cut = mb_substr( $flat, 0, self::REPLY_MAX_CHARS, 'UTF-8' );
		$at  = mb_strrpos( $cut, ' ', 0, 'UTF-8' );
		$base = ( false !== $at && $at > 60 ) ? mb_substr( $cut, 0, $at, 'UTF-8' ) : $cut;
		return (string) preg_replace( '/[\s,;:-]+$/u', '', $base ) . "\u{2026}";
	}

	/**
	 * The summary the visitor confirms. Built from the stored snapshot, so the visitor sees exactly what gets saved.
	 *
	 * @param array<string,string> $s Snapshot with name, email, phone, company and requirements.
	 * @return string
	 */
	public static function server_summary( array $s ): string {
		$phone = (string) ( $s['phone'] ?? '' );
		$lines = array(
			'Name: ' . (string) ( $s['name'] ?? '' ),
			'Email: ' . (string) ( $s['email'] ?? '' ),
			'Phone: ' . ( '' !== $phone ? $phone : 'not given' ),
		);
		$company = (string) ( $s['company'] ?? '' );
		if ( '' !== $company ) {
			$lines[] = 'Business: ' . $company;
		}
		// The project line shows at most 300 characters. The stored requirements keep their own, larger limit.
		$project = mb_substr( (string) ( $s['requirements'] ?? '' ), 0, self::SUMMARY_PROJECT_CHARS, 'UTF-8' );
		$lines[] = 'Project: ' . $project;
		$bullets = array_map(
			static function ( string $line ): string {
				return "\u{2022} " . $line;
			},
			$lines
		);
		return "Here's what I have so far:\n" . implode( "\n", $bullets ) . "\nIs that all correct? Reply yes to confirm, or tell me what to change.";
	}

	/**
	 * The thank-you line shown after a confirmation. Uses the first word of the name.
	 *
	 * @param string $name Confirmed name.
	 * @return string
	 */
	public static function thank_you( string $name ): string {
		$parts = explode( ' ', $name );
		return 'Thanks, ' . $parts[0] . "! I've passed your details to Abdul, who will follow up by email. If you'd like to talk sooner, you can book a free 20-minute call at /book/.";
	}

	/**
	 * Lower case text with straight and curly apostrophes removed, as the yes rules read it.
	 *
	 * @param string $text Input.
	 * @return string
	 */
	private static function fold( string $text ): string {
		$lower = mb_strtolower( $text, 'UTF-8' );
		// No-break and other Unicode spaces count as spaces, so "looks\u{a0}good" is a yes and "\u{a0}no" is a no.
		$spaced = preg_replace( '/\p{Zs}/u', ' ', $lower );
		$lower  = null === $spaced ? $lower : $spaced;
		return str_replace( array( "'", "\u{2019}" ), '', $lower );
	}
}
