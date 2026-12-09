<?php
/**
 * Forms rules: port of booking-server/test/forms-model.test.mjs to WordPress (TTLB_Form_Model, TTLB_Csv, TTLB_Form_Mail).
 * Run:  bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/forms-model.test.php
 * No database access. Exit code 0 when all pass.
 *
 * @package TTLB
 */

defined( 'ABSPATH' ) || exit;

final class TTFM {
	public static int $pass = 0;
	public static int $fail = 0;
}

/**
 * @param bool   $ok    Result.
 * @param string $label What is checked.
 * @return void
 */
function tfm_check( bool $ok, string $label ): void {
	if ( $ok ) {
		++TTFM::$pass;
		echo 'PASS ' . $label . PHP_EOL;
	} else {
		++TTFM::$fail;
		echo 'FAIL ' . $label . PHP_EOL;
	}
}

/**
 * Runs $fn and returns the TTLB_Api_Error message it throws (or null when it does not throw one).
 *
 * @param callable $fn Code.
 * @return string|null
 */
function tfm_error( callable $fn ): ?string {
	try {
		$fn();
	} catch ( TTLB_Api_Error $e ) {
		return $e->getMessage();
	}
	return null;
}

/**
 * Deterministic field ids: 00000001, 00000002, ...
 *
 * @return callable
 */
function tfm_random(): callable {
	$n = 0;
	return static function ( int $bytes ) use ( &$n ): string {
		++$n;
		return str_pad( dechex( $n ), $bytes * 2, '0', STR_PAD_LEFT );
	};
}

/**
 * Definition as the CRM UI sends it.
 *
 * @param array<string,mixed> $over Overrides.
 * @return array<string,mixed>
 */
function tfm_definition( array $over = array() ): array {
	return array_merge(
		array(
			'title'          => 'Contact us',
			'description'    => '',
			'submitLabel'    => 'Send',
			'successMessage' => '',
			'fields'         => array(
				array( 'label' => 'Name', 'type' => 'text', 'required' => true ),
				array( 'label' => 'Email', 'type' => 'email', 'required' => false ),
				array( 'label' => 'Message', 'type' => 'textarea', 'required' => true ),
			),
			'active'         => true,
		),
		$over
	);
}

/**
 * Stored form (as TTLB_Forms returns it) from a definition.
 *
 * @param array<string,mixed> $over Overrides.
 * @return array<string,mixed>
 */
function tfm_stored( array $over = array() ): array {
	$form = TTLB_Form_Model::normalize_form( tfm_definition( $over ), tfm_random() );
	return array_merge( array( 'id' => 'form-1', 'slug' => 'contact' ), $form );
}

echo '-- slug' . PHP_EOL;
tfm_check( 'contact-us-2' === TTLB_Form_Model::normalize_slug( 'Contact-Us-2' ), 'lower-cases and accepts letters, digits and inner hyphens' );
foreach ( array( 'has space', '-lead', 'trail-', '', 'a/b', str_repeat( 'x', 61 ) ) as $bad ) {
	tfm_check( null !== tfm_error( static fn() => TTLB_Form_Model::normalize_slug( $bad ) ), 'slug refused: ' . ( '' === $bad ? '(empty)' : substr( $bad, 0, 12 ) ) );
}

echo '-- definition' . PHP_EOL;
$form = TTLB_Form_Model::normalize_form(
	tfm_definition(
		array(
			'fields' => array(
				array( 'id' => 'name_1', 'label' => "  Full   name ", 'type' => 'text', 'required' => true ),
				array( 'label' => 'Email', 'type' => 'email' ),
			),
		)
	),
	tfm_random()
);
tfm_check( 'name_1' === $form['fields'][0]['id'] && 'Full name' === $form['fields'][0]['label'], 'keeps the id it is given and cleans the label' );
tfm_check( 1 === preg_match( '/^f[0-9a-f]{8}$/', (string) $form['fields'][1]['id'] ), 'generated id is f plus eight hex characters' );
tfm_check( true === $form['fields'][1]['required'], 'an email field is always required' );
tfm_check( 'Send' === $form['submitLabel'] && true === $form['notifyOwner'], 'default button label and owner notified' );

tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'fields' => array( array( 'label' => 'Name', 'type' => 'text' ) ) ) ), tfm_random() ) ), 'exactly one email field' ), 'an active form needs exactly one email field' );
tfm_check( null === tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'active' => false, 'fields' => array( array( 'label' => 'Name', 'type' => 'text' ) ) ) ), tfm_random() ) ), 'an inactive form may have no email field' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'active' => false, 'fields' => array( array( 'label' => 'A', 'type' => 'email' ), array( 'label' => 'B', 'type' => 'email' ) ) ) ), tfm_random() ) ), 'at most one email field' ), 'more than one email field is refused, even when inactive' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'title' => '  ' ) ), tfm_random() ) ), 'Title is required' ), 'a blank title is refused' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'fields' => array( array( 'label' => 'X', 'type' => 'file' ) ) ) ), tfm_random() ) ), 'type must be one of' ), 'an unknown field type is refused' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'fields' => array() ) ), tfm_random() ) ), 'at least one field' ), 'a form needs at least one field' );
$many = array();
for ( $i = 0; $i < 21; $i++ ) {
	$many[] = array( 'label' => 'Q' . $i, 'type' => 'text' );
}
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'fields' => $many, 'active' => false ) ), tfm_random() ) ), 'at most 20 fields' ), 'at most 20 fields' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'fields' => array( array( 'label' => 'Pick', 'type' => 'select', 'options' => array() ) ) ) ), tfm_random() ) ), 'at least one option' ), 'a dropdown needs at least one option' );
$dd = TTLB_Form_Model::normalize_form( tfm_definition( array( 'active' => false, 'fields' => array( array( 'label' => 'Pick', 'type' => 'select', 'options' => array( 'A', 'A', ' B ', '' ) ) ) ) ), tfm_random() );
tfm_check( array( 'A', 'B' ) === $dd['fields'][0]['options'], 'dropdown options are trimmed and de-duplicated' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'fields' => array( array( 'label' => 'Long', 'type' => 'textarea', 'maxLength' => 5000 ) ) ) ), tfm_random() ) ), 'from 1 to 2000' ), 'maxLength has a per-type ceiling' );
$def200 = TTLB_Form_Model::normalize_form( tfm_definition( array( 'active' => false, 'fields' => array( array( 'label' => 'Note', 'type' => 'text' ) ) ) ), tfm_random() );
tfm_check( 200 === $def200['fields'][0]['maxLength'], 'a blank maxLength means the default (200 for text)' );
$noemail = tfm_definition( array( 'active' => false, 'fields' => array( array( 'label' => 'Name', 'type' => 'text' ) ), 'autoReply' => array( 'enabled' => true, 'subject' => 'Hi', 'body' => 'Thanks' ) ) );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( $noemail, tfm_random() ) ), 'needs an email field' ), 'auto-reply needs an email field' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'autoReply' => array( 'enabled' => true, 'subject' => '', 'body' => 'Thanks' ) ) ), tfm_random() ) ), 'subject is required' ), 'auto-reply subject is required' );
$ok_ar = TTLB_Form_Model::normalize_form( tfm_definition( array( 'autoReply' => array( 'enabled' => true, 'subject' => 'Thanks', 'body' => 'We got it.' ) ) ), tfm_random() );
tfm_check( array( 'enabled' => true, 'subject' => 'Thanks', 'body' => 'We got it.' ) === $ok_ar['autoReply'], 'a valid auto-reply is kept' );

echo '-- redirect' . PHP_EOL;
tfm_check( TTLB_Form_Model::is_allowed_redirect( 'https://trustedtechleader.com/thanks/' ), 'https address allowed' );
tfm_check( TTLB_Form_Model::is_allowed_redirect( '/thank-you/' ), 'same-site path allowed' );
foreach ( array( '//evil.example/', '/\\evil.example', 'http://insecure.example/', 'javascript:alert(1)', 'https://x.example/ a', 'thanks' ) as $bad ) {
	tfm_check( ! TTLB_Form_Model::is_allowed_redirect( $bad ), 'redirect refused: ' . $bad );
}
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_form( tfm_definition( array( 'redirectUrl' => 'javascript:alert(1)' ) ), tfm_random() ) ), 'Redirect URL must be' ), 'a bad redirect is refused when the form is saved' );

echo '-- public view' . PHP_EOL;
$view = TTLB_Form_Model::public_form( tfm_stored( array( 'notifyOwner' => false, 'autoReply' => array( 'enabled' => true, 'subject' => 'S', 'body' => 'B' ) ) ) );
$keys = array_keys( $view );
sort( $keys );
tfm_check( array( 'description', 'fields', 'redirectUrl', 'slug', 'submitLabel', 'successMessage', 'title' ) === $keys, 'public view exposes what the page needs and nothing internal' );
tfm_check( ! str_contains( (string) json_encode( $view ), 'autoReply' ) && ! str_contains( (string) json_encode( $view ), 'notifyOwner' ), 'public view has no autoReply or notifyOwner' );

echo '-- submitted values' . PHP_EOL;
$vform = array(
	'fields' => array(
		array( 'id' => 'name', 'label' => 'Name', 'type' => 'text', 'required' => true, 'maxLength' => 50, 'options' => array() ),
		array( 'id' => 'email', 'label' => 'Email', 'type' => 'email', 'required' => true, 'maxLength' => 254, 'options' => array() ),
		array( 'id' => 'topic', 'label' => 'Topic', 'type' => 'select', 'required' => false, 'options' => array( 'Sales', 'Support' ), 'maxLength' => null ),
		array( 'id' => 'consent', 'label' => 'Consent', 'type' => 'checkbox', 'required' => true, 'options' => array(), 'maxLength' => null ),
		array( 'id' => 'budget', 'label' => 'Budget', 'type' => 'number', 'required' => false, 'options' => array(), 'maxLength' => null ),
		array( 'id' => 'start', 'label' => 'Start', 'type' => 'date', 'required' => false, 'options' => array(), 'maxLength' => null ),
		array( 'id' => 'phone', 'label' => 'Phone', 'type' => 'phone', 'required' => false, 'options' => array(), 'maxLength' => 40 ),
		array( 'id' => 'message', 'label' => 'Message', 'type' => 'textarea', 'required' => false, 'options' => array(), 'maxLength' => 20 ),
	),
);
$good = array( 'name' => '  Jane ', 'email' => 'jane@example.com', 'topic' => 'Sales', 'consent' => true, 'budget' => '1500', 'start' => '2026-12-10', 'phone' => '+1 (555) 010-0199', 'message' => 'Hello' );
$v    = TTLB_Form_Model::normalize_values( $vform, $good );
tfm_check( 'Jane' === $v['name'] && 1500.0 === $v['budget'] && true === $v['consent'] && '2026-12-10' === $v['start'], 'a complete, valid submission is cleaned and keyed by field id' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'name' => '   ' ) ) ) ), 'Name is required' ), 'required text is enforced' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'email' => 'not-an-email' ) ) ) ), 'Email must be a valid email address' ), 'email is checked' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'consent' => false ) ) ) ), 'Consent must be checked' ), 'required checkbox is enforced' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'topic' => 'Anything' ) ) ) ), 'Topic must be one of the listed options' ), 'a select value must be one of its options' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'message' => str_repeat( 'x', 21 ) ) ) ) ), 'Message must be at most 20 characters' ), 'maxLength is enforced' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'start' => '2026-02-30' ) ) ) ), 'valid date' ), 'impossible date is refused' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'budget' => 'lots' ) ) ) ), 'Budget must be a number' ), 'a number field must be a number' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'phone' => '12' ) ) ) ), 'phone number' ), 'a phone needs 7 to 15 digits' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array_merge( $good, array( 'phone' => 'call me' ) ) ) ), 'phone number' ), 'a phone cannot be words' );
$multi = (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array( 'name' => '', 'email' => 'x', 'consent' => false ) ) );
tfm_check( str_contains( $multi, 'Name is required' ) && str_contains( $multi, 'Email must be a valid email address' ) && str_contains( $multi, 'Consent must be checked' ), 'several problems are reported together' );
tfm_check( str_contains( (string) tfm_error( static fn() => TTLB_Form_Model::normalize_values( $vform, array( 'x' ) ) ), 'values must be an object' ), 'a list of values is refused' );

echo '-- lead details and text' . PHP_EOL;
$lf = array(
	'fields' => array(
		array( 'id' => 'n', 'label' => 'Your name', 'type' => 'text' ),
		array( 'id' => 'c', 'label' => 'Company name', 'type' => 'text' ),
		array( 'id' => 'e', 'label' => 'Email', 'type' => 'email' ),
		array( 'id' => 'p', 'label' => 'Phone', 'type' => 'phone' ),
	),
);
$details = TTLB_Form_Model::lead_fields( $lf, array( 'n' => 'Jane', 'c' => 'Acme', 'e' => 'jane@example.com', 'p' => '+15550100' ) );
tfm_check( array( 'email' => 'jane@example.com', 'name' => 'Jane', 'company' => 'Acme', 'phone' => '+15550100' ) === $details, 'lead details come from the email, name, company and phone fields' );
$lt = TTLB_Form_Model::lead_text( array( 'title' => 'Contact', 'fields' => array( array( 'id' => 'a', 'label' => 'Consent', 'type' => 'checkbox' ), array( 'id' => 'b', 'label' => 'Note', 'type' => 'textarea' ) ) ), array( 'a' => true, 'b' => '' ) );
tfm_check( "Form: Contact\nConsent: Yes" === $lt, 'lead text lists the title and each answer' );

echo '-- caps and source size' . PHP_EOL;
tfm_check( TTLB_Form_Model::SUBMISSIONS_PER_FORM === 5000, 'the submissions cap is 5000 per form (enforced in SQL: see forms-routes)' );
tfm_check( null !== TTLB_Form_Model::fit_source( array( 'landing' => '/x/' ) ) && null === TTLB_Form_Model::fit_source( array( 'landing' => str_repeat( 'x', 3000 ) ) ), 'a source over 2 KB is dropped, a small one is kept' );

echo '-- CSV' . PHP_EOL;
tfm_check( '"a,b"' === TTLB_Csv::cell( 'a,b', true ), 'CSV quotes commas' );
tfm_check( '"say ""hi"""' === TTLB_Csv::cell( 'say "hi"', true ), 'CSV doubles quotes' );
tfm_check( "\"line1\nline2\"" === TTLB_Csv::cell( "line1\nline2", true ), 'CSV quotes line breaks' );
tfm_check( '"\'=HYPERLINK(""http://x"")"' === TTLB_Csv::cell( '=HYPERLINK("http://x")', true ), 'CSV neutralises = (quoted, prefixed)' );
tfm_check( '"\'+SUM(1,1)"' === TTLB_Csv::cell( '+SUM(1,1)', true ), 'CSV neutralises + (quoted, prefixed)' );
tfm_check( "'-2+3" === TTLB_Csv::cell( '-2+3', true ), 'CSV neutralises -' );
tfm_check( "'@cmd" === TTLB_Csv::cell( '@cmd', true ), 'CSV neutralises @' );
tfm_check( "'\tTAB" === TTLB_Csv::cell( "\tTAB", true ), 'CSV neutralises a leading tab' );
tfm_check( '+1 555 010 0199' === TTLB_Csv::cell( '+1 555 010 0199', true ), 'phone-style numbers are not treated as formulas' );
$sub_csv = TTLB_Csv::document(
	array( 'Submitted at', 'Name', 'Consent', 'Lead ID', 'Landing page' ),
	array(
		array( '2026-12-05T10:00:00.000Z', '=2+2', 'Yes', 'lead-1', '/services/' ),
		array( '2026-12-05T11:00:00.000Z', 'Plain', 'No', '', '' ),
	),
	true
);
tfm_check( "Submitted at,Name,Consent,Lead ID,Landing page\r\n2026-12-05T10:00:00.000Z,'=2+2,Yes,lead-1,/services/\r\n2026-12-05T11:00:00.000Z,Plain,No,,\r\n" === $sub_csv, 'submissions CSV: header, rows, CRLF' );
$real_csv = TTLB_Csv::document( array( 'Name' ), array( array( '=2+2' ) ), true );
tfm_check( "Name\r\n'=2+2\r\n" === $real_csv, 'the forms rule applies to the cells of a submissions file' );

echo '-- emails' . PHP_EOL;
$mail_form = array(
	'title'     => 'Contact <us>',
	'autoReply' => array( 'subject' => 'Thanks', 'body' => "We got it.\nSpeak soon." ),
	'fields'    => array(
		array( 'id' => 'n', 'label' => 'Name', 'type' => 'text' ),
		array( 'id' => 'e', 'label' => 'Email', 'type' => 'email' ),
		array( 'id' => 'm', 'label' => 'Message', 'type' => 'textarea' ),
	),
);
$owner = TTLB_Form_Mail::owner_email( $mail_form, array( 'n' => '<script>alert(1)</script>', 'e' => 'jane@example.com', 'm' => "Hi \"there\" & <b>bold</b>\nsecond line" ), 'jane@example.com', '2026-12-05T10:00:00.000Z' );
tfm_check( 'New submission: Contact <us>' === $owner['subject'], 'owner subject keeps the title as text' );
tfm_check( ! str_contains( $owner['html'], '<script>' ) && str_contains( $owner['html'], '&lt;script&gt;alert(1)&lt;/script&gt;' ), 'owner HTML escapes the name' );
tfm_check( str_contains( $owner['html'], 'href="mailto:jane@example.com"' ), 'owner HTML shows the visitor email as a mailto link' );
tfm_check( str_contains( $owner['html'], 'Hi &quot;there&quot; &amp; &lt;b&gt;bold&lt;/b&gt;<br>second line' ), 'owner HTML escapes quotes, ampersands and keeps the line break' );
tfm_check( str_contains( $owner['text'], 'Name: <script>alert(1)</script>' ), 'owner plain text keeps the raw value' );
$reply = TTLB_Form_Mail::auto_reply( array_merge( $mail_form, array( 'autoReply' => array( 'subject' => 'Thanks <3', 'body' => '<img src=x>' ) ) ) );
tfm_check( 'Thanks <3' === $reply['subject'] && '<img src=x>' === $reply['text'] && str_contains( $reply['html'], '&lt;img src=x&gt;' ), 'auto-reply is plain text, escaped in the HTML part' );
$line = TTLB_Form_Mail::auto_reply( array_merge( $mail_form, array( 'autoReply' => array( 'subject' => "Line one\r\nBcc: evil@example.invalid", 'body' => 'x' ) ) ) );
tfm_check( ! str_contains( $line['subject'], "\n" ) && ! str_contains( $line['subject'], "\r" ), 'email subjects never carry line breaks' );
tfm_check( "&#39;" === TTLB_Form_Mail::esc( "'" ), 'escaping matches templates.mjs (&#39;)' );

echo PHP_EOL . 'forms-model: ' . TTFM::$pass . ' passed, ' . TTFM::$fail . ' failed' . PHP_EOL;
echo 'RESULT: ' . TTFM::$pass . ' passed, ' . TTFM::$fail . ' failed' . PHP_EOL;
exit( TTFM::$fail > 0 ? 1 : 0 );
