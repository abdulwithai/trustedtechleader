# Plan: make marketing pages editable in Gutenberg (not raw HTML)

Status: PLAN ONLY. Nothing here has been built or run. Facts are marked VERIFIED (checked locally on the imported
production DB copy, 2026-12-17), INFERRED or UNVERIFIED.

## 1. Current state (VERIFIED)

- WordPress 7.2, classic theme `ttl`. Active plugins: AIOSEO (free), `ttl-core`, `ttl-booking`. ACF is NOT installed.
- Home page (ID 4) = 1 block (`wp:html`), ~69 KB. Ten `<section>`s (`ha-*` and `hb-*` classes), 9 h2, 17 h3, 59 p,
  75 li, 89 `<img>` tiles (`ha-tile*`), 39 inline SVG, 4 buttons, 1 JSON-LD script.
- `front-page.php` only runs `get_header(); ttl_the_content(); get_footer();`. All look comes from theme CSS keyed on classes.
- Behaviours are plain scripts in `assets/js/behaviors/` (tabs, scroll-reveal, content-engine, hero-video, ...), bound to markup.
- The theme has no editor styles, so the block editor shows default serif text. That is why the edit screen looks raw.
- Content volume: 16 pages, 10 services, 38 industries, 26 case studies, 5 posts. Industries and case studies are ~25 KB each.
- The Next.js importer (`tools/import`) tags posts with `_ttl_import_hash` and skips posts edited in wp-admin by default.
  Production's DB is now the source of truth for the home page (it differs from the repo seed), so the importer must not overwrite it.

## 2. Options

| Option | What the editor gets | Cost | Fits "free plugins only"? |
|---|---|---|---|
| A. Core blocks + CSS classes only | Heading/Paragraph/Buttons/Columns/Image with `className` set | Medium. Cannot express 89 tiles with caption spans, SVG icons, tabs or data attributes cleanly | Yes |
| B. Custom blocks in the theme (`block.json` + `render.php`) | One block per section type (Hero, Tile grid, Tabs, FAQ, CTA band). Edit text, images and links in the sidebar or inline. Core blocks can nest inside via InnerBlocks | Highest up front, cleanest result, no plugin | Yes |
| C. ACF | Fields in a panel under the page | ACF free has no Repeater or Flexible Content (UNVERIFIED for 6.x; check before relying). Tiles and FAQ lists need Repeater = ACF Pro | Pro is excluded by policy |
| D. Hybrid: keep HTML, add a "Page copy" meta box for headlines, intro text, button labels | Text-only edits, no layout editing | Low | Yes |

## 3. Recommendation

Option B for the home page first, using the existing markup as the render template, so the public page stays visually
identical. Fall back to D if you only need copy changes. Do not use ACF unless Pro is approved (it breaks the free-plugins policy).

## 4. Phases

0. **Safety.** Work only on the local copy. Take a DB backup (`bin/wp.sh db export`) before every phase. Keep the `backup/*` and
   `legacy/*` branches. Never run the importer with `overwrite` against these pages.
1. **Editor styles.** Add `add_editor_style` (or `enqueue_block_editor_assets`) loading the same CSS chunks, plus `theme.json`
   / `add_theme_support('editor-styles')`. Acceptance: the edit screen of the home page resembles the live page.
2. **Section inventory.** Map each of the 10 home sections to a block type and list its editable fields. Mark which repeated
   parts (tiles, cards, FAQ items) become InnerBlocks or repeating attributes.
3. **Build blocks (home).** Register dynamic blocks in `wp-content/themes/ttl/blocks/` (or a `ttl-blocks` plugin). Server-render
   with the existing HTML structure so JS behaviours and CSS keep working. Add block previews in the editor.
4. **Convert content.** Script a one-off conversion of `post_content` for post ID 4 from one `wp:html` to the new blocks, with
   a text/DOM diff check against the old HTML. Rollback = restore the DB backup.
5. **Verify.** Compare rendered HTML before/after (visible text and links identical; JSON-LD and canonical unchanged), check
   AIOSEO output, check all behaviours (tabs, content engine, hero video), test on mobile widths, and test saving in the editor
   without markup being stripped.
6. **Repeat** for About, Services index, then service/industry templates if wanted. Industry and case-study pages are large and
   repetitive; consider a template-based approach instead of per-page blocks.
7. **Production.** Not part of this plan until approved: it needs a production DB backup, a deploy of the theme code, and a
   content migration run on the server.

## 5. Risks and open questions

- Saving through the editor can normalise markup (UNVERIFIED for this content). Phase 5 must test it.
- Hand-written SVG and `aria-labelledby` ids must survive conversion (INFERRED risk).
- JSON-LD `<script>` inside the content: keep it in a block that outputs it untouched, or move it to a PHP hook.
- Who edits what? If only copy changes are needed, Option D is days of work instead of weeks.
- Decision needed: B vs D, and whether ACF Pro is acceptable.
