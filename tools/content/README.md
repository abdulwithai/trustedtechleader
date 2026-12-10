# tools/content: AI-automation repositioning

One-off WP-CLI script that moves the homepage to the AI-automation positioning, creates `/marketing`, updates menus and noindexes the service, industry, `/services/` and `/industries/` pages.

## Files
- `ai-repositioning.php`: the runner (`dry-run`, `apply`, `rollback`).
- `lib-repositioning.php`: pure string transforms (no WordPress calls).
- `test-transform.php`: plain-PHP checks against `live-main.html`.

## Run
Run inside the wp-cli container, using the path as the container sees it:

    wp eval-file /path/to/tools/content/ai-repositioning.php            # same as dry-run
    wp eval-file /path/to/tools/content/ai-repositioning.php dry-run    # full report, writes nothing
    wp eval-file /path/to/tools/content/ai-repositioning.php apply      # backup, then writes
    wp eval-file /path/to/tools/content/ai-repositioning.php rollback   # restore from the backup

Test the transforms without WordPress:

    php tools/content/test-transform.php path/to/live-main.html

Last line of a run: `summary: home=... marketing=... menus=... noindexed=N errors=N`. Non-zero exit when there are errors.

## Safety
- The whole plan (every transform, lookup and menu decision) runs before the first write. Any anchor that does not match exactly once aborts with no changes.
- `apply` stores the backup in option `ttl_ai_repositioning_backup` (autoload off) before writing. An existing backup is never overwritten. Missing entries (for example a newly published industry page) may be added.
- Every write is read back and compared. A mismatch is an error.
- Re-running `apply` is safe: home is left alone once the new kicker is present, and marketing, menus and noindex are only changed where they differ.
- `rollback` restores home content and the five `_ttl_*` SEO meta values, the robots values, and menus. It trashes (never deletes) `/marketing`, and only if the script created it. The backup option is deleted only when rollback finishes without errors.

## Post-apply check (manual)
After `apply`, load these in a browser or with curl and confirm the head values:
- `/`: `<title>` is "AI Automation for Professional Service Firms | TrustedTechLeader"; meta description is the new one; no `robots` noindex.
- `/marketing/`: `<title>` is "Done-for-you Marketing for US Small Businesses | TrustedTechLeader"; meta description is the old home description; no `robots` noindex.
- One industry page (for example `/industries/<slug>/`): `<meta name="robots" content="noindex, follow">`.
If AIOSEO prints its own title or robots, check those too. They come from the AIOSEO fields written by the script.

## Not covered
- Production AIOSEO path (`\AIOSEO\Plugin\Common\Models\Post`) is **untested locally**. It is guarded with `class_exists`, and failures are warnings. Check the AIOSEO title, description and robots fields on the home page and one industry page after `apply`.
- `public/sitemap.xml`, `functions.php`, `site-footer.php`, `site.php`: owned by other edits, not touched here.

## ai-partner-build.php

Content runner for the AI-agents redesign. It writes the new copy for the home page (ID 7), About (ID 8), the `teardown` and `pricing` pages (created if absent), and the Singer Law case study (`singer-law-intake-automation`, created if absent). It also edits the case-study portfolio and the hub (page 11, slug `case-studies`).

Files: `ai-partner-build.php` (runner), `lib-partner-build.php` (pure string transforms, no WordPress calls), `test-partner-build.php` (plain-PHP checks), `redesign/*.html` and `redesign/seo.json` (inputs, written by the copy step).

### Run
Inside the wp-cli container, from the repo root (Git Bash, `MSYS_NO_PATHCONV=1`):

    docker compose --profile tools run --rm -T -v "$PWD/tools:/t:ro" wpcli wp eval-file /t/content/ai-partner-build.php dry-run
    ... same with apply | rollback

Transform tests (plain PHP, needs the fixture copies of the live pages: post-11 hub, post-26/34/48 store apps, post-51 wellness):

    docker compose run --rm -T -v "$PWD/tools:/t:ro" -v "<fixtures folder>:/s:ro" php php /t/content/test-partner-build.php /s

### What it changes
- Home and About: `post_content` from `redesign/home.html` and `about.html`; SEO title and description from `seo.json` keys `home` and `about`. Source paths are kept.
- `teardown`, `pricing`: created (publish, parent 0) when absent; if they exist they are set to the same content and meta. Meta: SEO from `seo.json` keys `teardown` and `pricing`, canonical `https://trustedtechleader.com/<slug>/`, shell `default`, source path `/`, robots empty.
- `singer-law-intake-automation`: created when absent, with the Singer Law title. SEO from `seo.json` key `singer-law`. Source path `/case-studies/wellness-training-platform-apps-cms-ai/`.
- Portfolio, 8 builds (`TTL_PB_REVIEW` in the lib): `_ttl_robots` = `noindex, follow`, still published, hub cards removed. AIOSEO robots noindex when AIOSEO is active.
- Portfolio, 18 kept builds: eyebrow, breadcrumb, JSON-LD and pager text "Past build(s)" becomes "Client build(s)"; "Our role" row added as the last item of `dl.cs-meta`; pager links to a removed build point to the next kept build in hub order (title from its h1). The 3 store apps (Aghaz, Innercise, Trading Card TV) lose their publisher or seller sentences, chips or row, and their footnote is replaced.
- Head meta (`_ttl_head_meta`): og/twitter title and description set to each page's seo.json values on home, about and hub; teardown, pricing and singer-law copy the home list with their own title, description and og:url. Written with read-back and included in the backup, so rollback restores it.
- Marketing wording: the CTA band on the hub and the 18 kept case studies is rewritten. Marketing framing of our work is replaced by explicit edits; mentions of a client's audience, staff or product are kept on a reviewed list (TTL_PB_MARKETING_KEEP). Any other marketing text is an error and blocks apply.
- Hub (11): 8 review cards removed, Singer Law card first, chips with no card removed, count, H1, lead, JSON-LD and filter labels changed. SEO from `seo.json` key `hub`.

### Safety
- The whole plan runs before the first write. Any anchor that does not match exactly as expected is an error. `apply` aborts with no changes when the plan has errors.
- `apply` saves the backup in option `ttl_ai_partner_build_backup` (autoload off) before the first write. The option is never overwritten; missing entries are added.
- Every write is read back and compared. Created post IDs are saved to the backup before their meta is written.
- Re-running `apply` is safe: pages already in the new state are reported as `ok` and not written.
- `rollback` restores content and meta from the backup and trashes (never deletes) posts that the script created. The backup option is removed only when rollback has no errors.
- AIOSEO writes are guarded with `class_exists` and are warnings. Production uses AIOSEO and it is untested locally.
- Summary is the last line: `summary: home=... about=... teardown=... pricing=... singer=... hub=... cases=changed:N,ok:M noindexed=N errors=N`. Exit code is non-zero when there are errors.

### Menus
- The `primary` and `footer` menus are compared with `ttl_primary_fallback()` and `ttl_footer_fallback()` in the theme (children included). Only a menu assigned to a location is changed. A location with no menu uses the code fallback and is left alone (log: `menus: fallback in use, nothing to change`).
- Apply clears a changed menu and rebuilds it from the fallback, then reads back. The full original item list (title, URL, parent, order, classes, attr_title, type and object) is saved in the backup first. Rollback clears the menu and recreates the original items.

### Backup details
- On apply the log prints the size of the backup option in bytes.
- When a backup already exists, missing entries are merged in. Saved values are never overwritten: a post gains only the meta keys it does not yet have, and content or an AIOSEO snapshot only where none is saved.
- Home (7) and About (8) must have the slugs `home` and `about`, and the hub must be `case-studies`; otherwise the plan errors.

### Copy added beyond the spec
Two strings are not in the copy spec. They were added to the hub CTA band and are reused on the case-study CTA:
- Check item: "We look at your intake, admin work and the tools you use." (replaces "We look at your social, ads, website and follow-up.")
- Button label: "Book a discovery call" (replaces "Book a free 20-min call").
