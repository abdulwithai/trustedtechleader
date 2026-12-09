# ttlb-crm: leads CRM

As built. Source: `wordpress/wp-content/plugins/ttl-booking/includes/crm/`, `includes/admin/crm-pages.php`, `cli/crm.php`.
The Node reference is `booking-server/src/crm/store.mjs` and `crm/handler.mjs`.

## Tables

Both tables are created by `ttlb_schemas` (module `includes/crm/module.php`) through `TTLB_Db::maybe_upgrade()` with dbDelta.

`ttlb_leads` (one row per lead)

| column | type | notes |
|---|---|---|
| id | char(36) PK | UUID-style id; import keeps the legacy id |
| name | varchar(200) | required |
| email | varchar(254) | as entered |
| email_lower | varchar(254) UNIQUE | the duplicate rule. Compared under the table's default collation (utf8mb4_unicode_ci), so accents are ignored; see Node deviations |
| phone, company, website | varchar | capped by `TTLB_Leads::LIMITS` |
| status | varchar(12) | new, contacted, qualified, proposal, won, lost (the longest is 8 characters) |
| tags | text | JSON array, at most 20 tags of 40 characters, lower-cased for matching |
| value | decimal(15,2) NULL | 0 to 1e12 (`TTLB_Leads::value`), rounded to cents |
| next_follow_up | varchar(40) NULL | YYYY-MM-DD, or an ISO instant as sent (up to 40 characters) |
| first_source, last_source | text NULL | JSON, at most 2048 bytes. A source over the cap is stored as SQL NULL, never as the string `null` |
| created_at, updated_at | datetime(3) | UTC |

`ttlb_lead_events` (the timeline; one row per entry)

| column | type | notes |
|---|---|---|
| seq | bigint PK auto_increment | insertion order |
| id | char(36) UNIQUE | |
| lead_id | char(36) | key `lead_id` |
| at | datetime(3) | |
| type | varchar(40) | one of the 13 timeline types below |
| text | text | |
| data | text NULL | JSON, at most 2048 bytes |

Timeline types (`TTLB_Leads::TIMELINE_TYPES`): `created`, `booking.booked`, `booking.rescheduled`, `booking.cancelled`,
`contact.message`, `note`, `status`, `edit`, `form.submitted`, `chat.started`, `chat.message`, `campaign.email`,
`campaign.unsubscribed`.

Only `booking.booked`, `contact.message`, `form.submitted` and `chat.started` may create a lead for an unknown email.
Other types for an unknown email record nothing and return null.

## Hooks

### Consumed: `ttlb_lead_event`

Registered in `TTLB_Lead_Events::init()` with two arguments: `do_action( 'ttlb_lead_event', $type, $data )`.

`$data` keys: `email` (required), `name`, `company`, `phone`, `website`, `text`, `source` (array), `data` (array), `at`.
`$type` is merged into the record. The listener calls `TTLB_Leads::record_event()`. Failures are logged by class name
only and do not reach the caller.

Reporting contract (used by booking): `$data['result']`, when it is a `stdClass`, is a reply slot the listener
fills in. It is removed from `$data` before the write, so it never reaches the timeline.

- Success: `$result->id` is set to the lead id as a string. `$result->error` is not set.
- Failure (any throwable from the write): `$result->error = true`, and `$result->id` stays unset (null). The caller keeps
  the item pending and retries.
- No lead created (a non-creating type for an unknown email, for example `chat.message`): `$result->id` stays null and
  `$result->error` is not set. This is not a failure.
- No `result` key, or a `result` that is not a `stdClass`: nothing is reported back.

Transactions and nesting: each lead write (`create`, `update`, `add_note`, `remove`, `record_event`) opens its own
transaction and refuses to nest (a nested `START TRANSACTION` would commit the open transaction implicitly). A `COMMIT`
the server refuses is a failure: the work is rolled back, a 500 is thrown and the listener reports `result->error`. No
module may call a lead write while its own transaction is open. The current callers comply: booking fires the action
outside its own transactions.

Who fires it, with the type they send:

| module | type | where |
|---|---|---|
| booking (`includes/booking/class-routes.php`, contact route) | contact.message | `do_action( 'ttlb_lead_event', 'contact.message', $event )`; the contact message creates the lead |
| booking (`includes/booking/class-service.php`) | booking.booked, booking.rescheduled, booking.cancelled | the booking event array is passed as `$data` |
### Filter used by the importer dispatcher: `ttlb_legacy_importers`

`wp ttlb import-legacy <name> <dir> [--dry-run]` is the dispatcher in `cli/legacy.php`. CRM registers `leads` through this
filter, with `array( 'TTLB_Cli_Import_Leads', 'run' )`.
The dispatcher calls each as `($dir, $dry)`.

## Behaviour

- Duplicate emails: the lookup runs under a row lock (`SELECT ... FOR UPDATE`) and the UNIQUE key on `email_lower` is the
  final guard. A duplicate is 409 `duplicate` "A lead with this email already exists.".
- `record_event` retries once when a concurrent request inserted the same email between its lookup and its insert (the
  second attempt finds the row and updates it). A second failure is returned as an error.
- Transactions: each write (create, update, note, remove, record_event) runs
  in one transaction. Every insert, update and delete result is checked. A refused write, or any other throwable, rolls
  the whole operation back and nothing partial is kept. A refused write in a request path is
  `500 internal_error` "Could not save. Nothing was changed.".
- The timeline is capped at 500 entries; the oldest are dropped first.
- CSV export (`TTLB_Csv`, RFC 4180, CRLF line ends): header `id,name,email,phone,company,website,status,tags,value,
  nextFollowUp,firstSource,lastSource,createdAt,updatedAt,lastActivityAt`. A cell that starts with `=`, `+`, `-`, `@`,
  tab or carriage return is prefixed with an apostrophe. Phone-style values such as `+1 555 0100` are not prefixed.

## Admin pages

Menu "Leads" (`page=ttlb-leads`, capability `manage_options`):

- list: search (`q`, matches name, email, company, tags), `status`, `tag`, `sort`; counts per status
- `action=new`: create form
- `action=edit&id=`: edit form (posts to admin-post `ttlb_crm_save`, nonce `ttlb_crm_save`)
- `action=view&id=`: detail with attribution cards (first and last source), timeline, note form (`ttlb_crm_note_<id>`)
  and delete (`ttlb_crm_delete_<id>`)
- export: admin-post `ttlb_crm_export`, nonce `ttlb_crm_export`

Every handler checks `manage_options` and a nonce. Output is escaped. Notices are kept in a per-user transient.

## Node deviations

- Date parsing: Node uses `Date.parse` (local time). PHP uses `DateTimeImmutable` in UTC.
- Lengths: PHP `mb_*` counts code points; JS counts UTF-16 units. Values with characters outside the Basic
  Multilingual Plane can differ by one at a limit.
- `localeCompare` for sorting is approximated with `strcmp` on lower-cased text.
- Lead email uniqueness: the check runs under a row lock and the UNIQUE key is the final guard (see Behaviour). Node
  checks, then inserts.
- Email case and accents: duplicates are found with the table's default collation (utf8mb4_unicode_ci). Node lower-cases
  and compares exactly. So `José@x` and `jose@x` are duplicates here but not in Node. The schema is unchanged (no utf8mb4_bin); this is accepted and documented.
- An empty JSON array is accepted where Node expected an object.
- Imports skip records they cannot validate and report them by index (0-based) with a reason code, not by value.

## Importer

`wp ttlb import-legacy leads <dir> [--dry-run]` reads `leads.json` (`{"leads": [...]}`) from `<dir>`. It is idempotent by
lead id and skips a record whose email is already used, in the database or earlier in the same file (also in a dry run).
Only the last 500 timeline entries of each lead are imported.

- Each lead and its timeline are written in one transaction. A refused insert rolls the record back and is counted as
  `failed`; the other records carry on.
- A dry run applies the same checks and counts, including timeline entries, so its counts equal a real run's counts.
- Output is counts only, never field values: `in_file`, `imported`, `existing` (already stored by id), `email_taken`,
  `invalid`, `failed`, `events`, and `reasons` (code => count, for example `field_rule`). Each skipped record also gets a
  warning line with its index and reason code.
- A second run of the same file imports nothing (`existing` counts the rest).

## Lead import (CSV)

Admin: Leads, then "Import leads" (`page=ttlb-leads&action=import`, capability `manage_options`). Steps: upload, column
mapping, preview (a dry run: nothing is written), import, report, and a download of the rejected rows. Every form has a
nonce. Every step is an admin-post handler (`ttlb_crm_import_*`) that checks the capability first, then the nonce, then
the job's stage. A job page for a missing, expired or another user's job is a 404.

### File format

- Encoding: UTF-8 (a byte order mark is fine) or UTF-16 with a byte order mark (converted). A Windows-1252 file (an older
  Excel CSV, with accented names) is read only when the upload has "My file is Windows-1252 (Excel CSV)" ticked (CLI:
  `--encoding=cp1252`). Any other non-UTF-8 file is refused with the fix: "In Excel choose Save As, then CSV UTF-8
  (Comma delimited)".
- Delimiter: comma, semicolon or tab. An Excel `sep=;` first line is honoured. Otherwise the delimiter is the one that
  gives the most consistent column count over the first 20 records. A space before a quote does not stop the quote from
  opening a quoted cell.
- Quoting: Excel style. A doubled quote is a literal quote; line breaks inside quotes are kept.
- The first row holds the column names. Matching ignores case and punctuation and knows common synonyms (for example
  `E-mail`, `Email address`, `Organisation`, `Mobile`, `Lead status`, `Follow up date`, `Comments`, `Lead source`). The
  full list is `TTLB_Lead_Import::SYNONYMS`. The mapping screen lets you change any column, or ignore it.
- Email is required. Name is optional: a first name and last name column pair is used when there is no name column, and a
  blank name becomes the email address.
- Optional: company, website, phone, status, tags (separated by `,` `;` or `|`), value, next follow-up (a date), note
  (added to the timeline), source (shown as "Ref tag"), and `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`,
  `utm_content`.
- Dates: `yyyy-mm-dd` is the supported format. `dd/mm/yyyy` and `mm/dd/yyyy` are accepted only when one part is above 12
  (`13/02/2027` is 13 February). `02/03/2027` is ambiguous and is dropped with a warning.
- Values: `1200`, `1,200`, `$1,200` and `1.200,50` are accepted. Currency signs and thousands separators are stripped.
- Status defaults to `new` for rows that have none. Each created lead gets the `import` source label, stored as
  `firstSource` and `lastSource` `{from:'import'}` and shown as "From tag: import".

### Bad optional fields: warnings, not rejections

A bad date, value, status or tag list does not reject the row. The field is dropped, the lead is imported, and the count
is shown in the report under "Warnings". Warnings are counted per field and never show a value.

| Warning | Meaning |
| --- | --- |
| `invalid_value_dropped` | The deal value is not a number. |
| `invalid_follow_up_dropped` | The next follow-up is not a date the CRM accepts (or is ambiguous). |
| `invalid_status_dropped` | The status is not one of the CRM statuses; the row gets the default status. |
| `invalid_tags_dropped` | The tags cannot be stored. |
| `values_clipped` | A value was longer than its field limit and was shortened. |

### Rows that are not imported

Each row that is not imported gets one reason code, counted in the preview and the report:

| Reason | Meaning |
| --- | --- |
| `missing_email` | The email cell is empty. |
| `invalid_email` | The email is not a valid address. |
| `write_failed` | The database refused a write. Nothing from that row was kept (the lead and its timeline entry roll back together). |

Empty rows are ignored and counted as blank. The preview lists the first 20 rejected rows by row number and reason only.
A row with more cells than the header is cut to the header width. The rejected-rows CSV (after the import) has the original
cells plus a `reason` column, starts with a UTF-8 byte order mark, and uses the stricter spreadsheet-formula rule: a cell
that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is prefixed with an apostrophe (phone numbers such as
`+1 555 0100` are left alone).

### Duplicates

An email that is already in the CRM (any case, and accents folded as the table collation does: `josé@x` and `jose@x` are
the same address) or that appears earlier in the same file is a duplicate. The dry run uses the same check, so it equals
the real run.

- `skip` (default): the row is counted as a duplicate and nothing changes.
- `fill`: empty fields on the existing lead are filled (phone, company, website, value, next follow-up, tags), and the
  note is added to its timeline as "Import <tag>: <note>". A value that is already set is never overwritten, and the status
  is never changed. A row that fills something is counted as updated. Each import adds at most one such note per lead.

### Limits

5 MB and 5000 data rows per file. A file over either limit is refused before anything is written. Field lengths follow the
CRM limits (name 200, company 200, website 300, phone 50, note 5000); a longer value is shortened and counted as
`values_clipped`.

### Batches, progress, resume and replays

- A file of up to 500 rows is imported in one request.
- A larger file is imported in batches of 200 rows on a progress page. The job's progress is saved after every 50 rows. The
  page continues by itself after one second, but only when no error is showing. After a failed batch it shows the error with
  Retry and Cancel buttons. After 3 failures in a row it stops and says so. Keep the page open until the report appears.
- Each batch carries the cursor it expects. A batch that is sent again, or that does not match the cursor, is refused with a
  notice and changes nothing.
- Stages: uploaded, mapped, running, done, failed. Mapping and the preview options are saved only while the job is uploaded
  or mapped (saving them resets the totals). Start is allowed only when mapped, batches only while running, and the
  rejected-rows download only when done or failed. Any other request is refused with a notice. The job is reloaded after
  the lock is taken, so a stale page cannot run it twice.
- The lock is taken atomically per user. A lock older than 10 minutes is taken over.
- Resume: when a batch fails part-way, the leads it already wrote are kept. Retrying the same job counts them as created
  (not as duplicates), so the totals stay right, and a fill note is not added a second time. The job marker is in the
  timeline text of each created lead ("Imported from a CSV file (import <tag>)") and in each fill note ("Import <tag>:").
- The parsed rows are kept in a per-user transient under a random id, and deleted when the import is done or cancelled.
  The totals, the rejected rows and the cached preview stay until the job expires, 30 minutes after the upload, for the
  report and the download. The uploaded file itself is deleted after it is read.
- Importing the same file again as a new import (a new job) counts the leads already stored as duplicates (skip) or fills
  them (fill).

### Preview

The preview is computed once, when the mapping is saved, by the same engine as a real run. It is cached in the job, so
reloading the preview page does not run it again.

### Created leads

A created lead is written with its timeline entry in one transaction. Its timeline entry is "Imported from a CSV file
(import <tag>)". The optional tag (screen field or `--tag`) is added to every new lead, so you can find an import again.

### No mail

No email is sent by an import. The engine has no mail call. The engine test counts `wp_mail` calls and checks the capture
outbox; the HTTP test compares the capture outbox (count and hash) before and after a whole import.

### CLI

    wp ttlb leads import <file.csv> [--dry-run] [--duplicates=skip|fill] [--status=new] [--tag=<tag>] [--map=email:Email,name:Full Name] [--encoding=utf8|cp1252]

It uses the same engine (`TTLB_Lead_Import`, `includes/crm/class-lead-import.php`). It prints the column names used
(header names only), the counts, and the reason and warning codes. It never prints a cell value. `--map` takes
`field:Header` pairs (header matched case-insensitively). The CLI is a single pass with its own lock (user 0). It keeps no
job, so running the same file again counts the leads already stored as duplicates (skip) or fills them (fill).

## Tests

Run from the repository root with the local stack up (counts from the last run):

    bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/crm-store.test.php      # 66 passed, 0 failed
    bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/crm-contract.test.php   # 22 passed, 0 failed
    bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/importer.test.php       # 8 passed, 0 failed
    node wordpress/wp-content/plugins/ttl-booking/tests/admin-pages.test.mjs                        # 21 passed, 0 failed
    bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/lead-import.test.php     # 85 passed, 0 failed
    node wordpress/wp-content/plugins/ttl-booking/tests/import-admin.test.mjs                        # 67 passed, 0 failed

Each suite ends with `RESULT: N passed, M failed` and exits 1 on failure.

- `crm-store`: model, store rules, timeline, CSV, source capping.
- `crm-contract`: the `result->id` / `result->error` reporting contract (success, held, failure), a TypeError inside a
  transaction (rolled back, lead row not left locked), and a refused timeline insert (500, nothing kept). The
  "no open transaction" check uses a second connection with `FOR UPDATE` and a 1 s lock timeout, because the wp database
  user cannot read `information_schema.INNODB_TRX` (no PROCESS privilege). The suite proves the probe itself first.
- `importer`: dry run equals real run; a second run imports nothing; invalid records reported by reason; the report holds
  no values; a refused lead insert is counted as `failed` and keeps nothing.
- `admin-pages.test.mjs`: authenticated admin round trips, nonce and capability refusals, CSV neutralising.
- `lead-import` (engine): parsing (BOM, UTF-16, Windows-1252 refused and accepted, `sep=`, delimiter detection, quoting,
  unclosed quote, the 5 MB and 5000-row limits), synonyms, money and date rules, duplicates in the file (folded) and
  against stored leads, fill never overwrites and adds one note per job, dry run equals real run, warnings and clipping,
  the forms rule for the rejected-rows file, a batch that fails midway and resumes with correct totals, a replayed batch
  that changes nothing, a failing lead insert and a failing event insert that each roll back, the lock (released after a
  failed batch), and no mail (wp_mail counted, capture outbox checked, options restored exactly).
- `import-admin.test.mjs` (HTTP, temporary administrators and subscriber): the one-request flow; the batch path with 601
  rows (progress page, a re-sent batch, a batch with the wrong cursor, the 3-failure notice, a batch after the end); the
  stage refusals (map, start and rejected download on jobs in the wrong stage); a second administrator and an expired job
  (404); a subscriber refused with 403 on every admin-post handler; a missing nonce refused with 403; two concurrent
  processes for one user's lock (exactly one wins); the capture outbox unchanged; no PHP notices.

Tests use per-run `@example.invalid` addresses (crm-store, crm-contract, lead-import, import-admin) or fixed fixture
addresses (importer, which removes exactly those rows before and after). Suites do not depend on shared options being set
or empty. The browser UI (clicking through the screens, the auto-continue timer) was not tested in a browser; the HTTP suite
drives the same requests and reads the pages the browser would show.
