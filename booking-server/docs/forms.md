# Forms (CRM)

Build a form in the CRM, put it on the website, and every submission becomes a lead. The
code lives in `src/features/forms/` (server) and `crm-ui/forms.js` + `forms.css` (CRM screen).
The website side is `src/components/forms/CrmForm.tsx` and the hosted page `src/app/f/page.tsx`.

## Create a form

1. Sign in to the CRM and open the **Forms** tab, then **New form**.
2. Set the title, button label, success message and (optionally) a redirect after submit.
   A redirect must be an `https://` address or a path on this site, such as `/thank-you/`.
3. Add fields. Types: short text, email, phone, long text, dropdown, checkbox, number, date.
   Set required, placeholder, maximum length (text types) and options (dropdown, one per line).
4. Exactly one **email** field is needed for an active form. It identifies the lead, so it is
   always required. An inactive form is saved but refuses submissions.
5. Optional: **Send the visitor an automatic reply** (needs the email field). The reply is plain
   text, sent to the email the visitor typed.
6. **Email me when someone submits** sends the owner notification to `OWNER_EMAIL` (and the
   addresses in `NOTIFY_EMAILS`, the same list as lead notifications).
7. Save. The **Put it on your website** panel shows the embed options.

The link name (slug) is fixed once the form is created, because embeds use it. To change the
layout behind an embed, edit the form; to make a new link, use **Duplicate** (the copy starts
paused).

## Embed it

- **Hosted page:** link to `https://trustedtechleader.com/f/?id=<slug>`. The page is marked
  `noindex`.
- **Website code (React):**

  ```tsx
  import CrmForm from '@/components/forms/CrmForm';

  <CrmForm slug="contact-us" />
  ```

  Pass `titleAs="h1"` when the form is the main content of a page. `CrmForm` is a client
  component and loads the definition from the booking API on the visitor's browser.

## Submissions and leads

- Every accepted submission is stored with the form (up to 5000 per form, oldest dropped) and
  recorded on the lead as a `form.submitted` timeline entry. Name, company and phone are taken from
  fields labelled like "Name", "Company" or with a phone type.
- The attribution the visitor's browser sends (same shape as booking attribution, at most 2 KB) is
  kept on the lead's first and last source.
- **Submissions** lists each form's answers, newest first, 50 per page. **Open lead** jumps to the
  lead. **Export CSV** downloads the answers. Cells that a spreadsheet would read as formulas are
  prefixed with an apostrophe.
- Deleting a form deletes its submissions. Leads stay in the CRM.

## Email

- The owner notification shows every answer, HTML-escaped, and the visitor's email as a `mailto:`
  link. Replying to it may not reach the visitor (the mail transport sends no reply-to), so copy the
  address.
- A failed email never fails the submission. The error type is logged, never the message body.

## Routes

Public (under `/api/booking`, CORS as the other booking routes):

| Route | Limiter | Purpose |
| --- | --- | --- |
| `GET /forms/definition?slug=` | reads | Form to render. Active forms only; 404 otherwise. |
| `POST /forms/submit` | forms | `{ slug, values, hp, source? }`. Returns `{ ok, message, redirectUrl }`. |

Public routes are looked up by exact path, so the slug travels in the query string or body, not
in the path.

The `forms` limiter allows 10 submissions per 10 minutes per IP. It has its own bucket, so a form
submission does not use up the contact form's allowance (`contact`, 3 per 10 minutes), and the
other way round.

CRM (under `/crm/api`, signed in, `X-CRM-Request: 1` on writes):

| Route | Purpose |
| --- | --- |
| `GET /forms` | All forms with submission counts, and the site URL. |
| `POST /forms` | Create. Body: a form definition plus `slug`. |
| `GET /forms/:id` | One form with its counts. |
| `PUT /forms/:id` | Update. The slug is not changed. |
| `DELETE /forms/:id` | Delete the form and its submissions. |
| `POST /forms/:id/duplicate` | Inactive copy with a new slug. |
| `GET /forms/:id/submissions?offset=&limit=` | Paged submissions, newest first (limit up to 200). |
| `GET /forms/:id/submissions.csv` | CSV download. |

## Storage

One file, `DATA_DIR/forms.json`, owner-only (0600 on POSIX). It holds forms and submissions. It is
written atomically and refuses to load when corrupt, the same as the lead file. Each submission
keeps the visitor's values, email, lead id and source. No IP address is stored.

## Limits

- Submissions are at most 16 KB (the booking server's body limit), so a form with many long
  textareas can exceed it. Keep long text fields to a sensible maximum length.
- At most 20 fields, 50 options per dropdown, 200 forms.
- Every write rewrites `forms.json`. That is fine for a small business; move to a database before
  thousands of submissions a day.
