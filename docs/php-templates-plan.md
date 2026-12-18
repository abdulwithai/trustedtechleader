# Plan: PHP templates per page (industries, case studies, services included)

Status: PLAN ONLY. Nothing here has been built. VERIFIED = checked on the local copy of the production DB (2026-12-17).

## 1. Current state (VERIFIED)

- Every page body is HTML stored in the database (`post_content`, one `wp:html` block). Templates are thin shells:
  `front-page.php`, `page.php`, `single-service.php`, `single-industry.php`, `single-case_study.php` (5 lines each; they only call
  `ttl_the_content()` between header and footer).
- Counts (published): 16 pages, 10 services, 38 industries, 26 case studies, 5 posts.
- Pages: home (68 KB), about, blog, book, case-studies, contact, f, industries, manage, privacy, services, terms, unsubscribe,
  plus 3 `bare` static pages (notipad privacy/support, video-assets privacy) that load no theme CSS or JS.
- Same structure inside each repeating type (section class names checked on one sample each):
  - Industry (38, 24-29 KB each): `ind-cin__hero`, quote band, journey, value, who, related, CTA band.
  - Service (10, 16-19 KB each): `services-hero`, tinted sections, tiers/plans, CTA band.
  - Case study (26, 14-37 KB each): `cs-hero`, glance, showcase, sections, architecture band, value, CTA.
- Behaviours: `assets/js/behaviors/*.js`, styles: `assets/css/chunk-*.css` selected per page by `manifest.json`.

## 2. Proposed template map

| Group | Pages | Template approach |
|---|---|---|
| Unique pages | home, about, contact, services (index), industries (index), case-studies (index), blog (index), book, manage | One file each: `front-page.php`, `page-about.php`, `page-contact.php`, `page-services.php`, `page-industries.php`, `page-case-studies.php`, `page-blog.php`, `page-book.php`, `page-manage.php`. Markup written by hand in PHP, split into `template-parts/` for sections reused elsewhere (hero, CTA band, FAQ) |
| Legal | privacy, terms, unsubscribe | One shared `page-legal.php` (heading + prose); the legal text stays editable in the page body (block editor works well here) |
| Bare static | 3 notipad/video-assets pages | Keep as they are |
| Industries (38) | one shared `single-industry.php` | Same sections for every industry. Data per industry in a repo file (`data/industries/<slug>.php`: hero text, quote, journey steps, value points, related links). Template loops over the data |
| Services (10) | one shared `single-service.php` | Same idea: `data/services/<slug>.php` for hero, tiers, FAQ |
| Case studies (26) | one shared `single-case_study.php` | `data/case-studies/<slug>.php`. Pages are long and vary more (screenshots, architecture), so allow optional sections |
| Posts (5) | keep block editor | No change |

Where the content lives for the shared types (decision needed):
- **Data files in the repo (recommended with Claude):** each change is a reviewable git diff, testable locally, deployable by merge. Posts in the DB would hold only title, slug, SEO fields.
- **Post meta in the DB:** editable in the admin, but needs a UI (meta box) and every change is a database edit on production.

## 3. What happens to the existing content

- Industries, services and case studies do not disappear. The same URLs, titles, slugs, AIOSEO titles and descriptions stay in the DB.
  Only `post_content` is replaced by the template output.
- Case studies stay live (kept-past-builds policy). No retire or redirect.
- JSON-LD, canonical, breadcrumbs, `hello@` email and internal links must come out identical; they are generated per page type in the template.

## 4. Phases

0. **Safety:** DB backup before each phase (`bin/wp.sh db export`); work locally; no production change until approved.
1. **Pilot:** convert one unique page (about, 8 KB) and one industry. Render both old and new, diff visible text, links, headings, JSON-LD.
2. **Extractor:** a script that reads the existing HTML of each shared-type post and writes its data file, so no copy is retyped by hand.
   Verify per post: new output text equals old text.
3. **Roll out** industries, then services, then case studies, then the remaining unique pages (home last, 68 KB).
4. **Cutover per page:** assign the template, empty or replace `post_content`, flush caches, re-run the before/after diff and SEO checks
   (title, meta, schema, sitemap, `llms.txt`).
5. **Production (not in scope until approved):** theme deploy through the `production` merge, then a DB migration on the server with a fresh
   backup. The live DB content differs from the repo, so the extractor must run against a fresh production dump.

## 5. Risks

- Editors lose visual editing of these pages; every copy change is a code change and a deploy.
- Scale: 74 shared-type pages to verify; the diff script is essential.
- Case studies vary the most; may need several optional sections.
- The importer `tools/import` must be disabled for these pages, or it will overwrite them (`overwrite` mode).

## 6. Admin bar missing on the front end (VERIFIED)

`wp-content/themes/ttl/functions.php:39` has `add_filter('show_admin_bar', '__return_false');`, so the bar is hidden for everyone on the
public site, including logged-in admins. `header.php` and `footer.php` do call `wp_head()`, `wp_body_open()` and `wp_footer()`, so the bar
would render if the filter allowed it. Fix (not applied): show it only for logged-in users who can edit, e.g.
`add_filter('show_admin_bar', fn() => is_user_logged_in() && current_user_can('edit_posts'));`. Check afterwards that the theme CSS does
not clash with the bar's 32px top offset. Visitors never see it.

## 7. SEO plugin (AIOSEO free) with template-driven pages

VERIFIED locally: `wp_aioseo_posts` has 97 rows; only 1 has a custom title and 1 a custom description, 63 have a focus keyphrase.
Most pages take title/description from HTML saved in the page body. `/industries/roofing/` already outputs two `meta description`
tags (one clean, one raw page text from AIOSEO's fallback). 89 published posts carry JSON-LD inside their body, next to AIOSEO's own
schema graph (`aioseo-schema`).

How AIOSEO behaves once the body moves into templates:
- Title, meta description, canonical, Open Graph, robots come from the page's AIOSEO fields and global defaults, not from template text.
- Auto-generated descriptions fall back on `post_content`. With an empty body they would be blank or wrong, so EVERY page (all 74
  industry, service and case-study pages included) needs an explicit title and description.
- Sitemap is built from posts and is unaffected; `lastmod` follows `post_modified`, so update it on deploy.
- Page-specific schema (FAQPage, Service, BreadcrumbList) moves into the template; make sure it is not duplicated next to AIOSEO's graph.
- The editor SEO score and the link checker read the body, so they become unreliable for template pages. Accepted.

Added steps:
1. Migration copies each page's current title, description and schema into AIOSEO fields, or into the data files and out through
   AIOSEO's filters (UNVERIFIED: confirm the filter names in AIOSEO 5.0.6.2 before relying on them).
2. The before/after diff also compares the `<head>`: title, description, canonical, Open Graph, JSON-LD.
3. Remove the duplicate description tag as part of the cutover.
4. After deploy: check the sitemap, robots, `llms.txt`, and Search Console for the changed URLs.

## 8. Implementation log and corrections (2026-12-17, branch feat/php-templates)

DONE (local only, not committed, not deployed):
- DB backup before the pilot (scratchpad `before-pilot.sql.gz`), branch `feat/php-templates` created.
- `wp-content/themes/ttl/page-about.php`: about-page markup moved verbatim from the DB body into the template (4 site-URL strings now
  use `home_url()`). WordPress picks it by slug. VERIFIED: PHP lint passes; the rendered page differs from before by one blank line only.
  The DB body was left untouched (rollback = delete the file; AIOSEO's body-based fallback is unchanged during the pilot).
- `functions.php`: admin bar now shows only for logged-in users who can edit posts. VERIFIED: a visitor still gets 0 `wpadminbar`.
  NOT RUN: a logged-in browser check of the bar.

CORRECTIONS to sections 1-7:
1. Industries are NOT one layout. The 38 pages fall into 7 different section structures (families `ind-ed`, `ind-dash`, `ind-cin`,
   `ind-spec`, `ind-split` and others, 5-6 pages each), and no two pages have identical tag+class skeletons. So: one template PER
   LAYOUT FAMILY (about 7 parts in `template-parts/`), each fed by data files, not one shared industry template. Services and case studies
   need the same check before assuming a shared layout (NOT RUN yet).
2. SEO: `ttl-core/includes/seo.php` already prints title, description, canonical, robots, head tags and JSON-LD from `_ttl_*` post meta,
   independent of the body. So the migration does not have to copy those into AIOSEO. The real issue is a pre-existing DUPLICATE: AIOSEO also
   prints its own description (built from the body text, e.g. "AboutAbout TrustedTechLeader...") and canonical. VERIFIED on the live site
   too (`https://trustedtechleader.com/about/` has two `meta description` tags). Fix separately: turn off AIOSEO's title/description/canonical
   output on these pages, or make it read the `_ttl_*` values.

### 8.1 Findings after the pilot (2026-12-17)

- AIOSEO 5.0.6.2 filters confirmed present in the plugin code: `aioseo_canonical_url`, `aioseo_robots_meta`, `aioseo_facebook_tags`,
  `aioseo_schema_output`, `aioseo_schema_disable`, `aioseo_disable`, `aioseo_generate_descriptions_from_content`.
- `/about/` head (local, same as live): the single `<title>` is AIOSEO's ("About Our US Marketing Partner - Trusted Tech Leader"), not the
  stored `_ttl_seo_title` (" | TrustedTechLeader"). Two `og:site_name` tags: AIOSEO's is broken ("Trusted Tech Leader -"), ttl-core's is
  "TrustedTechLeader". Two `og:type` (article and website). Two description and canonical tags. JSON-LD has no duplicate types.
  DECISION NEEDED: let ttl-core own title/description/canonical/og (matches the source site) and switch AIOSEO's head output off for these
  pages, keeping its sitemap and robots.txt features. Changes live titles, so it needs your approval before any production deploy.
- Industry pages carry real structure: a hero with a poster video, a "How we apply it" list of play items (number, title, text, linked
  service), a quote, a pain list, a journey strip and more, and React comment artifacts (`<!-- -->` between words in headings). A template
  per layout family therefore needs an extractor that turns each page's HTML into a data array (lists of items) and removes the artifacts.
  This is a multi-step build (about 7 family templates plus an extractor plus a text/head diff per page); it is NOT started.

### 8.2 Unique pages converted (2026-12-17)

Converted verbatim from the DB body to theme templates (same method as about): `front-page.php` (home), `page-blog.php`, `page-book.php`,
`page-case-studies.php`, `page-contact.php`, `page-f.php`, `page-industries.php`, `page-manage.php`, `page-services.php`, `page-terms.php`,
`page-unsubscribe.php`. VERIFIED locally: each template lints; each rendered page equals the previous render (0 differing non-blank
lines, only blank-line whitespace differs); an edit probe in `page-contact.php` appeared on `/contact/`, so the template is the one served.
The DB bodies were left untouched (rollback = delete the template). NOT converted: `privacy` (3 pages share the slug; the 2 under notipad
and video-assets are bare static pages, so a slug template would hit all three), the 38 industries, 10 services and 26 case studies.

### 8.3 Services converted (10 pages)

All 10 services share one 8-section skeleton. `single-service.php` now loads `template-parts/service/{slug}.php` (verbatim body, URLs via `home_url()`), and falls back to the DB content for any new service without a part file. Verified: 10/10 pages render with 0 differing non-blank lines vs. before; an edit probe in `seo.php` showed on `/services/seo/` and was removed. Not yet converted: privacy, industries (38), case studies (26).

### 8.4 Industries (38) and case studies (26) converted; loader and editor notice

Industries (7 layout families) and case studies got one verbatim body file per slug (`template-parts/industry/{slug}.php`, `template-parts/case-study/{slug}.php`), loaded by `single-industry.php` / `single-case_study.php` through `ttl_render_part()` in `functions.php`. Each page can therefore have its own markup; families are not forced into shared templates. Falls back to DB content when no part file exists (new posts made in wp-admin keep working).

Why the editor showed raw HTML: the editor shows the post body stored in the DB, which is now ignored by the front end for templated pages. An admin notice on those edit screens now names the theme file that actually renders the page.

Verified locally: 64/64 industry, case-study and service pages render with 0 differing non-blank lines vs. before; 95/95 published URLs return 200 with exactly one `<title>` and at most one canonical; an edit probe in `industry/dental.php` showed on `/industries/dental/` and was removed. Still DB-driven: the three `privacy` pages (same slug), blog posts, and 5 posts (block editor by design).

Deploy note: part files are named by slug. Production slugs must match local (local DB is a production copy).

### 8.5 Remaining pages, block-editor notice, final local verification

- Pages that share a slug (the three `privacy` pages) and `/notipad/support/` render from `template-parts/page/{source-path}.php`, keyed by `_ttl_source_path` (`/notipad/privacy/` becomes `notipad--privacy.php`), loaded by `page.php` through `ttl_render_page_part()`. Gotcha found and fixed: `sanitize_file_name()` collapses `--`, so the key uses its own sanitiser.
- Coverage: 90 of 92 pages, services, industries and case studies have a theme file. The other 2 are the draft stub pages `notipad` and `video-assets`. Blog posts stay on the block editor by design.
- The block editor now shows a non-dismissible warning naming the theme file (classic `admin_notices` are not shown there). Verified over a logged-in HTTP session: notice text present for services, home, a service, privacy; absent for non-templated pages.
- Logged-in front end has the admin bar (3 of 3 URLs); visitors get none.
- Regression: 95 of 95 published URLs return 200 with one title, one description, at most one canonical and a `<main>`.
- Not run: browser rendering of the editor notice and page JavaScript (the Chrome extension was not connected).
