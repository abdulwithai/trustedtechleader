# ttlb-forms: hosted forms

As built. Source: `wordpress/wp-content/plugins/ttl-booking/includes/forms/`, `includes/admin/forms-pages.php`,
`assets/admin/forms-editor.js`, `cli/crm.php`. The Node reference is `booking-server/src/features/forms/` (`model.mjs`,
`index.mjs`, `emails.mjs`, `csv.mjs`).

## Tables

Created through `ttlb_schemas` in `includes/forms/module.php`.

`ttlb_forms`

| column | notes |
|---|---|
| id char(36) PK | |
| slug varchar(60) UNIQUE | `^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$`; cannot change after create |
| title, description, submit_label, success_message | text, capped |
| redirect_url | `/path` or `https://` address; nothing else (see the redirect rule below) |
| fields longtext | JSON, at most 20 fields |
| notify_owner, active tinyint | |
| auto_reply longtext | JSON `{enabled, subject, body}` |
| created_at, updated_at datetime(3) | |

`ttlb_form_submissions`

| column | notes |
|---|---|
| seq bigint PK auto_increment | ordering and pruning |
| id char(36) UNIQUE, form_id char(36) | key on form_id |
| at datetime(3) | |
| answers longtext | JSON keyed by field id |
| email varchar(254) | the visitor address, empty when none |
| source text NULL | JSON, at most 2048 bytes |
| lead_id char(36) NULL | the CRM lead the submission created or matched |

## Routes

Public, under the plugin API root (`/wpapi/booking` locally):

- `GET /forms/definition?slug=<slug>`: the active form as `{"form": {...}}` with `slug`, `title`, `description`,
  `submitLabel`, `successMessage`, `redirectUrl`, `fields`. Internal settings are not returned. An inactive form and an
  unknown slug both return 404 `not_found` "Form not found." with the same body. Limiter bucket `reads`.
  Response `Cache-Control: no-store`.
- `POST /forms/submit` with `Content-Type: application/json` (other types: 415). Body `{slug, values, hp?, source?}`.
  Limiter bucket `forms` (10 requests per 600 seconds per client). CAPTCHA is required when Turnstile is configured.
  Success: 201 `{ok: true, message, redirectUrl}`. A filled honeypot (`hp`) gets the same 201 and stores nothing.
  Errors: 400 `invalid_input` with all validation messages joined (at most five), 404 `not_found`, 429 with Retry-After.

Validation is `TTLB_Form_Model::normalize_values()`, ported from `model.mjs`. Messages are copied from the Node text, so the
400 bodies match the Node service.

## Submit flow

1. Honeypot check. A tripped honeypot returns the success response and does nothing else.
2. Find the active form by slug (404 when missing or inactive).
3. Normalise values. Values are keyed by field id.
4. Extract lead details from the email, name, company and phone fields (`lead_fields`).
5. Insert the submission inside a transaction. `SELECT ... FOR UPDATE` re-checks `active`. Then the submissions are
   pruned to 5000 per form (oldest first, by `seq`). The START TRANSACTION is checked too: a refused START throws
   `500 internal_error` before any statement runs, so nothing can autocommit. Every insert and prune result is checked. A refused write, or any
   other throwable, rolls the transaction back: nothing is stored, no lead is recorded and no mail is sent. A refused
   write reaches the visitor as `500 internal_error` "Could not save. Nothing was changed.".
6. Record the lead: `TTLB_Leads::record_event()` with type `form.submitted`. Its text lists the form title and each
   answer. The timeline data is `{formId, formTitle, submissionId}`. The submission row is then linked to the lead.
7. Send mail. The owner gets one notification (recipients from `notify_emails`, or `owner_email` when that list is
   empty). The visitor gets the auto-reply when it is enabled and an email was given. Each send is independent. A mail
   failure is logged by class name and never fails the submission.

Mail escaping: owner HTML escapes every visitor value (`TTLB_Form_Mail::esc`, the same as Node `escapeHtml`, including
`&#39;`). The auto-reply is plain text; its HTML part is escaped. Subjects drop line breaks.

Redirect rule: an absolute `https://` URL or a same-site path beginning with a single `/`. Plain `http`, protocol-relative
`//host`, backslashes, `javascript:`, spaces, and bare words are refused at save time.

## Admin

Menu "Forms" (`page=ttlb-forms`, capability `manage_options`):

- list: slug, status, submission count, actions (Edit, Activate or Deactivate, Duplicate, Delete, Submissions, CSV)
- `action=new`, `action=edit&id=`: the form. The field editor (`assets/admin/forms-editor.js`) adds, removes and reorders
  rows, with a limit of 20. Blank rows are dropped on save (a deviation: Node rejects them).
- save: admin-post `ttlb_forms_save`, nonce `ttlb_forms_save`
- duplicate `ttlb_forms_duplicate_<id>`, delete `ttlb_forms_delete_<id>`, toggle `ttlb_forms_toggle_<id>`
- `action=submissions&id=`: paged list (50 per page)
- CSV: admin-post `ttlb_forms_export` with `form_id`, nonce `ttlb_forms_export_<id>`. Header: `Submitted at`, the field
  labels, `Lead ID`, `Landing page`. CRLF line ends.

A rejected save keeps the draft in a transient for 300 seconds so the editor can show it again.

## CSV rule (forms)

`TTLB_Csv` with the forms flag. A cell is prefixed with an apostrophe when it starts with `=`, `+`, `-`, `@`, tab, or
carriage return, or begins with spaces followed by one of those. This is a superset of the leads rule (the Node forms
CSV neutralises tab-prefixed cells). Phone-style numbers are not prefixed. Quotes, commas and line breaks are quoted
per RFC 4180.

## Limits

- 200 forms (`MAX_FORMS`). 20 fields per form. 50 options per select. 5000 submissions per form (`SUBMISSIONS_PER_FORM`).
- Slug at most 60 characters; cannot change after create (400).
- Field ids: `^[a-z][a-z0-9_]{0,39}$`. Exactly one email field when the form is active (email is always required).
- maxLength: text 500, textarea 2000, email 254, phone 40. Default 200 for text, 2000 for textarea.
- Source JSON at most 2048 bytes; larger sources are dropped without failing the submission.

## Importer

`wp ttlb import-legacy forms <dir> [--dry-run]` reads `forms.json` (`{"forms": [...], "submissions": [...]}`). Forms are
matched by id and by slug (a slug used by another form is counted as `slug_taken`). Submissions are linked to their
form by the legacy form id, and to a lead only when that lead exists. Per form, the import keeps at most 5000
submissions.

- Legacy forms that fail the current rules (slug, field ids and types, lengths, redirect and email rules) are skipped,
  not repaired. Each one is counted in `forms_invalid` with a reason code (for example `definition_rule`) and a warning
  line with its index. Their submissions are then counted in `submission_form_or_id`.
- The `MAX_FORMS` cap (200) applies on import too. A form that would go over it is skipped with reason `form_cap`
  (`forms_cap`), in a dry run as well.
- A refused form or submission insert is counted as `forms_failed` or `submissions_failed` (reason
  `form_write_failed` or `submission_write_failed`). The other records carry on.
- A dry run applies the same checks and cap, so its counts equal a real run's counts. A second run imports nothing.
- Output shows counts and reason counts only, never values.

## Differences from Node

- Validation messages and status codes match the Node service. Field ids and form ids are preserved on import.
- Order of submissions is the auto-increment `seq`, not a timestamp.
- Date parsing is UTC (`DateTimeImmutable`), not local `Date.parse`.
- String lengths count code points (`mb_*`), not UTF-16 units.
- Blank editor rows are dropped on save instead of rejected.
- Forms call `TTLB_Leads::record_event()` directly, not the `ttlb_lead_event` action. This is deliberate: the submission
  row stores its lead id right after the lead is recorded, so forms need the lead id synchronously. The action's
  reporting contract (`result->id` / `result->error`, see ttlb-crm.md) applies to booking, chat and campaigns only. A lead
  failure here is logged by class name and the submission still succeeds (step 6).

## Tests

    bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/forms-model.test.php   # 71 passed, 0 failed
    bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/forms-store.test.php   # 48 passed, 0 failed
    bash wordpress/bin/wp.sh eval-file wp-content/plugins/ttl-booking/tests/importer.test.php      # 20 passed, 0 failed
    node wordpress/wp-content/plugins/ttl-booking/tests/forms-http.test.mjs                        # 33 passed, 0 failed
    node wordpress/wp-content/plugins/ttl-booking/tests/admin-pages.test.mjs                       # 35 passed, 0 failed
    bash wordpress/wp-content/plugins/ttl-booking/tests/support/run-diff-forms.sh                  # 10 PASS, 0 DIFF

Each eval-file suite ends with `RESULT: N passed, M failed` and exits 1 on failure.

- `forms-store` isolates itself with a per-run slug prefix (`tst-<run>-`) and address token, so a concurrent run's
  cleanup cannot delete its forms. Earlier, a fixed slug and a `tst-%` cleanup let one run delete another run's form
  mid-test.
- Differential checks against Node: `tests/support/run-diff-forms.sh` creates the same two forms on both sides
  (`tsth-diff`, `tsth-diff-off`), runs GET `/forms/definition` (active, inactive, unknown) and POST `/forms/submit`
  (honeypot, several errors, unknown slug, inactive form, wrong value type, missing required, text/plain) and deletes the
  Node forms afterwards. Every case is refused before anything is stored. `tests/support/diff.mjs` does the comparison.
  The WordPress forms from the fixture are left in place (they are `tsth-` forms).
- Live settings: the PHP suites never write the live `ttlb_settings` option. `forms-store` routes settings through a per-run
  throwaway option (the `ttlb_settings_option_name` seam) and deletes it at the end. `importer` and `crm-contract` write no
  settings. The HTTP suite must hit the live site, so it snapshots the raw `ttlb_settings` and `ttlb_mail_capture` rows
  (value and autoload flag, or "absent") before setup and restores them exactly in a `finally`, including on error. The
  window in which the live owner address is changed is the length of that suite (about 30 s). The restore is exact to the
  snapshot, so a settings change a person makes on the live site during that run is overwritten by it.
- The HTTP suite clears the `forms` limiter bucket for its client on the local stack only; run the suites one at a time.
