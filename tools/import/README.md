# WordPress importer (wordpress/tools/import)

Turns the Next.js static export (`out/`) into WordPress content and checks the result.
Three steps: extract, import, verify. Nothing here needs the Next app at runtime.

## Files
- `package.json`, `package-lock.json`: private ESM package; one dependency, `parse5` (HTML parser with source offsets).
- `lib.mjs`: shared parsing (page list, `<main>` slicing, head/meta/JSON-LD/shell analysis).
- `extract.mjs`: writes `content.json` (ignored by git, regenerated) and `shells.json` (committed reference).
- `import.php`: `wp eval-file` upsert script.
- `verify.mjs`: compares a running site with `out/`.

## Run
1. Build the Next app so `out/` exists at the repo root: `npm run build`.
2. Extract (from this folder): `npm install` (first time), then `node extract.mjs`.
   `--out <dir>` and `--write-to <dir>` override the defaults (`../../../out` and this folder).
   Extraction fails and writes nothing if any page cannot be parsed or has more than one `<main>`.
3. Import into the wp-cli container, where this folder is mounted at `/import`. Arguments are positional
   (wp-cli rejects unknown `--flags`):
   - default: `bash wordpress/bin/wp.sh eval-file /import/import.php /import/content.json`
   - dry run (writes nothing): `bash wordpress/bin/wp.sh eval-file /import/import.php /import/content.json dry-run`
   - overwrite (also replaces posts edited in wp-admin): `... /import/content.json overwrite`
   - combined: `... /import/content.json dry-run overwrite`
   Any other argument is an error. `ttl-core` must be active (the CPTs must exist).
   Posts are matched by `_ttl_source_path` (any status, trash included) and reported as created, updated,
   unchanged, or skipped. A run ends with `errors=0` and exit code 0 when everything was written or matched.

### Editor policy (wp-admin edits are kept by default)
- After every write, the importer stores a fingerprint of what it wrote in post meta `_ttl_import_hash`
  (sha256 over title, slug, status, menu order, excerpt, content and the `_ttl_*` meta).
- On a later run, a post whose current fingerprint differs from the stored one was edited in wp-admin. The default
  run **skips** it and prints `skipped (edited in wp-admin) <path>: <fields that differ>`. The summary counts it as `skipped`.
- A post that differs from the source but has **no** stored fingerprint (imported before this rule) is also skipped, because
  the importer cannot prove it wrote that content. Use `overwrite` to replace it.
- `overwrite` replaces every differing post and writes a new fingerprint. Use it when the source is the truth.
- Posts with no difference are `unchanged`. Their fingerprint is written if it was missing.
- Revisions are off during the run (`wp_revisions_to_keep` = 0), so a run does not add revisions.
- Dates: `post_date` and `post_modified` come from the source as site-local times. `post_date_gmt` and
  `post_modified_gmt` are derived with `get_gmt_from_date()`. Posts without a source date keep WordPress's own dates.
- Dry run: `post_parent` is not compared for a child whose parent would be created in the same run (its ID does not exist yet).
4. Verify against the running site: `node verify.mjs http://localhost:9200`.
   Exit code 0 means every page passes. `--out` and `--concurrency N` are optional.

## What extract produces
Per source page, one object in `content.json` (sorted by depth, so parents come first):
`source_path`, `post_type`, `slug`, `parent` (source path or null), `status`, `menu_order`, `title`,
`content`, `excerpt`, `post_date`, `post_modified`, `meta` (the `_ttl_*` keys, all strings).

Mapping (contract content model):
- `/` is a page with slug `home`. `import.php` makes it the static front page.
- `/case-studies/<s>/`, `/industries/<s>/`, `/services/<s>/` are `case_study`, `industry`, `service`.
- `/blog/<s>/` is a `post`. Hubs (`/case-studies/`, `/industries/`, `/services/`, `/blog/`) and all other
  pages are `page`s; nested pages take the parent path (`/book/manage/` -> `/book/`).
- `notipad` and `video-assets` are referenced as parents but not built. They are created as `draft`
  placeholders with empty content (`placeholder: true` in the JSON), so they are not public.
- `/404/` and `/_not-found/` are skipped.

## Decisions
- **Title**: the `<title>` text with the suffix ` | TrustedTechLeader` removed. The `<h1>` is not used,
  because hub and CPT pages can differ from their `<title>`. Pages whose `<title>` has no suffix (the
  7 service pages, `/notipad/privacy/`, `/notipad/support/`, `/video-assets/privacy/`) keep their full `<title>` as the title.
  `_ttl_seo_title` always holds the full `<title>`.
- **Content**: the exact source text of `<main>` (sliced by parser offsets, never re-serialised),
  wrapped as `<!-- wp:html -->\n…\n<!-- /wp:html -->`. Checked for all 94 pages: byte-identical to the file.
  Blog posts use the same wp:html approach (no split into Classic blocks).
- **Meta** (`_ttl_*`):
  - `_ttl_seo_title`: the decoded `<title>` text. `_ttl_seo_description`, `_ttl_canonical`, `_ttl_robots`: from head. Robots is non-empty on 6 pages; canonical is missing on `/f/` and `/book/manage/`; the description is empty only on the placeholders.
  - `_ttl_head_meta`: every head `<meta>` and `<link>` except charset, viewport, theme-color, description,
    robots, icons, stylesheets, preloads and the canonical. This keeps og:*, twitter:*, and Next's
    `<meta name="next-size-adjust">` (harmless, kept because the contract says "other head tags").
  - `_ttl_jsonld`: always `"[]"`. All 217 JSON-LD scripts sit inside `<main>`, so they stay in the content
    and are not duplicated in meta. No JSON-LD is in `<head>` or outside `<main>`.
  - `_ttl_html_class`, `_ttl_body_class`: the classes beyond the `*_variable` font classes. Both are empty
    on every page.
  - `_ttl_shell`: `booking` (2 pages: `/book/`, `/book/manage/`, detected by the `div.book-standalone`
    wrapper), `bare` (3 pages: `/notipad/privacy/`, `/notipad/support/`, `/video-assets/privacy/`, which have
    no header or footer in the source), `default` (89 pages and the placeholders).
- **Blog posts**: `post_date` and `post_modified` are `datePublished` and `dateModified` from the Article
  JSON-LD (all `YYYY-MM-DD`, time 00:00:00). `excerpt` is the meta description. `menu_order` follows the post order on the /blog/ hub (the theme and feed order by date, then menu_order); the
  theme orders posts by date.
- **menu_order for CPTs**: position of the item in its hub page's listing (order of first `href` in the hub's
  `<main>`). 0 for pages.
- **Body content outside main**: nothing page-specific. The body holds, in order: a Next `<div hidden>` with
  Suspense markers (ignored), the skip link, the site header, mobile menu and float CTA (shell markup, see
  `shells.json`), the footer, the ChatWidget launcher (`div` with a `button aria-label="Chat with us"`, not
  imported because chat is phase 2; it is the same on every page and is in `shells.json`), and Next
  `<script>` tags including `self.__next_f` (never imported; none of them is inside `<main>`).
- **Header variation**: on the 89 default-shell pages the header, mobile menu and footer markup are identical
  except for `aria-current="page"` on the active nav link. `shells.json` holds the shared markup and the
  active link per page (`pages.<path>.activeNav`), so the theme can reproduce it.
- **Import**: runs as an administrator with `kses_remove_filters()`. Content and meta are passed through
  `wp_slash` and read back after each write; a mismatch is an error. `show_on_front=page` and
  `page_on_front` = home. `permalink_structure` is set to `/blog/%postname%/` if it differs. `page_for_posts`
  is not set (the `blog` page is a normal page and the theme renders it).

## Contract findings
- `<!-- wp:` or `<!-- /wp:` text in any `<main>`: none. `-->` appears in 63 mains (Next Suspense and React
  comment markers such as `<!--$-->`). These do not break block parsing, because WordPress only matches
  the `<!-- wp:` and `<!-- /wp:` delimiters.
- The 3 bare pages have `<main>` without an `id` (contract says `<main id="main">`). They are imported as-is.
- `[county]`, `[city]`, `[practice]`, `[name]` appear as literal text in 5 industry pages. WordPress only runs
  registered shortcodes, so they stay as text as long as no shortcode with those names exists.
- The bare pages have no `font-variable` classes on `<html>`, unlike the rest of the site. The theme adds them
  to every page, so the visual impact is unverified.
- Hero image preloads (`<link rel="preload" as="image">`) are dropped because the contract excludes
  preloads. This affects first paint only.
- The homepage ChatWidget launcher is outside `<main>` on every page. Phase 1 does not import it; the lead
  must decide whether the theme prints an inert launcher.

## Verification status
- `extract.mjs`: run against the current `out/` (see the summary in the report).
- `verify.mjs`: earlier self-test against a static server of `out/` (94/94 PASS; a mutated server failed as expected).
  Run against WordPress at `http://localhost:9200` (see the `import.php` line above): 94/94 PASS.
- `import.php`: run against the local WordPress stack (`http://localhost:9200`). Checked in this sequence:
  - two default runs in a row: both `created=0 updated=0 unchanged=96 skipped=0 errors=0`, exit 0;
  - `wp post update <about page> --post_title=...` (an editor edit), then a default run: `skipped (edited in wp-admin) /about/`,
    `skipped=1 errors=0`; then an `overwrite` run: `updated /about/`, title restored;
  - a plain run as the final step: `unchanged=96 errors=0`. Revisions stayed at 90 across that run (no new revisions).
  - Not reproduced: the dry-run `post_parent` diff for children of parents that do not exist yet (the fix is in code;
    the current database has no such case, so the dry run is clean).
- `verify.mjs` against the same site: `Pages: 94/94 PASS`, exit 0, after the final plain import.
