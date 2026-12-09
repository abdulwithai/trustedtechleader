# WordPress conversion: shared contract (phase 1)

Owner: project lead. Agents must follow this file exactly. If something here is wrong or impossible,
stop and report it; do not invent a different contract.

## Goal
Replace the Next.js static site (trustedtechleader.com) with WordPress: a custom classic PHP theme `ttl`
plus a plugin `ttl-core` with custom post types. Every public URL must stay identical (trailing slash).
The rendered pages must look and behave the same as the current site. Phase 1 covers content pages.
Booking and CRM move to WordPress plugins in phase 2 (forms, campaigns, unsubscribe and AI chat were dropped on
2026-12-09, see phase2-inventory.md); in phase 1
those pages are imported as static HTML and their React widgets are left inert.

## Verified source stack
- Next.js 16 App Router, TypeScript, `output: 'export'`, `trailingSlash: true`. Build: `npm run build` -> `out/`.
- 97 built pages in `out/**/index.html`. Every page: `<body>` > skip link, header, `<main id="main" ...>`, footer.
  Shell: `src/components/PageShell.tsx`, `SiteHeader.tsx`, `SiteFooter.tsx`. `/book/` uses `components/booking/BookingShell.tsx` (check it).
- Built CSS: `out/_next/static/chunks/*.css`. Fonts (next/font: Sora 600/700, DM Sans, JetBrains Mono): `out/_next/static/media/*.woff2`,
  exposed as CSS vars `--font-sora`, `--font-dm-sans`, `--font-jetbrains` set via classes on `<html>`.
- CSS modules (ChatWidget, CrmForm) have hashed class names. HTML and CSS must come from the same build.
- Static files in `public/` (assets/img, case-studies/<slug>/*.jpg, media, video-assets, favicons, robots.txt,
  llms.txt, BingSiteAuth.xml, a3c0...txt) are referenced by absolute path and stay at the same URL paths,
  served from the web root (not from the media library) in phase 1.
- Production: Ubuntu 24.04, nginx, PHP 8.3-fpm (already running), no MySQL/MariaDB yet.

## Layout in the repo
```
wordpress/
  docker-compose.yml, .env.example, bin/*.sh       # local env (agent: env+core)
  nginx/ttl.conf                                    # vhost used locally and as the base for production
  wp-content/plugins/ttl-core/                      # CPTs, meta, SEO head output (agent: env+core)
  wp-content/themes/ttl/                            # theme (agent: theme)
  wp-content/themes/ttl/assets/js/behaviors/*.js    # vanilla JS ports (agent: behaviors)
  tools/import/                                     # extractor + importer (agent: importer)
  docs/                                             # this file, inventory, runbooks
```
Nothing under `wordpress/` may require the Next app at runtime. Do not edit anything outside `wordpress/`
except adding ignore lines to the root `.gitignore`.

## Content model
| Source path | WP object | URL |
| --- | --- | --- |
| `/` | Page `home`, set as static front page | `/` |
| `/case-studies/<slug>/` | CPT `case_study`, rewrite slug `case-studies`, `has_archive => false`, `with_front => false` | same |
| `/industries/<slug>/` | CPT `industry`, rewrite slug `industries` | same |
| `/services/<slug>/` | CPT `service`, rewrite slug `services` | same |
| `/blog/<slug>/` | core `post`, permalink structure `/blog/%postname%/` | same |
| `/case-studies/`, `/industries/`, `/services/`, `/blog/` | Pages with those slugs (hub pages, designed HTML) | same |
| everything else (`/about/`, `/contact/`, `/privacy/`, `/terms/`, `/book/`, `/book/manage/`, `/f/`, `/unsubscribe/`, `/notipad/privacy/`, `/notipad/support/`, `/video-assets/privacy/`) | Pages, hierarchy mirrors the path (parent pages `book`, `notipad`, `video-assets`) | same |
| `/404/`, `/_not-found/` | not imported; theme `404.php` renders the not-found design | any unknown URL |

All CPTs: `public`, `show_in_rest`, supports title, editor, excerpt, thumbnail, custom-fields, revisions, page-attributes (menu_order).
Note: `/notepad/` (one p) is a different app, served through an nginx snippet in production. The `notipad` parent page
(two p's, the site's own pages) must not be reachable as a page (draft or redirect is fine). Same for `/video-assets/` (it is a static folder).

## Post content
- `post_content` = the outerHTML of the source `<main id="main" ...>` element, wrapped as one block:
  `<!-- wp:html -->` + html + `<!-- /wp:html -->`. Blog posts: the article body may instead be imported as plain HTML
  (Classic block) if the importer can split it cleanly; the designed wrapper around it then comes from a theme template.
  Importer documents which it chose.
- The theme prints header, then `the_content()` raw (no wpautop, no wptexturize, no extra wrappers), then footer.
  The theme must NOT add its own `<main>`.

## Post meta (registered by ttl-core, show_in_rest)
Write auth (`ttl_meta_auth_callback` in meta.php): every key needs `edit_post` on that post (`edit_posts` for a new post).
Admin-only keys (`_ttl_source_path`, `_ttl_shell`, `_ttl_head_meta`, `_ttl_jsonld`, `_ttl_html_class`, `_ttl_body_class`)
also need `manage_options`. The SEO text fields need only `edit_post`.
| Key | Type | Meaning |
| --- | --- | --- |
| `_ttl_source_path` | string | Source URL path, e.g. `/case-studies/foo/`. Import upsert key. Admin-only (`manage_options`). |
| `_ttl_seo_title` | string | Full `<title>` text exactly as in the source. |
| `_ttl_seo_description` | string | meta description |
| `_ttl_canonical` | string | absolute canonical URL (may be empty) |
| `_ttl_robots` | string | robots meta content (may be empty) |
| `_ttl_head_meta` | string (JSON) | array of `{tag:"meta"|"link", attrs:{...}}` for og:*, twitter:*, and other head tags not listed above (exclude charset, viewport, icons, stylesheets, scripts, preloads). Admin-only (`manage_options`). |
| `_ttl_jsonld` | string (JSON) | array of JSON-LD script bodies (strings), in source order. Admin-only (`manage_options`). |
| `_ttl_html_class` / `_ttl_body_class` | string | extra classes on `<html>` / `<body>` beyond the font-variable classes, if any. Admin-only (`manage_options`). |
| `_ttl_shell` | string | `default`, `booking` or `bare` (see Accepted amendments). Selects the header/footer variant. Admin-only (`manage_options`). |

ttl-core outputs title (via `pre_get_document_title`), description, canonical, robots, head meta, JSON-LD in `wp_head`,
and removes core's duplicate canonical, generator, emoji, oEmbed discovery, REST link and shortlink tags.
Defaults when meta is empty: site defaults from `src/lib/site.ts` / `layout.tsx`.

## Feeds, sitemap, robots (ttl-core)
- `/blog/feed.xml` must keep working (source: `src/app/blog/feed.xml/route.ts`; built file `out/blog/feed.xml`).
  ttl-core serves an equivalent RSS at that exact URL from WP posts.
- Core feeds (`/feed/`, `/comments/feed/`, `/?feed=rss2`, `/?feed=rdf`, `/?feed=atom`, `/?feed=comments-rss2`, `/<any>/feed/`)
  return 404 with noindex (routing.php). They are not advertised in `<head>` (theme removes `feed_links`). They list the
  login name in `dc:creator`, so they must not return 200.
- `/sitemap.xml`, `/robots.txt`, `/llms.txt` stay as static files from `public/` in phase 1. ttl-core disables core
  `wp-sitemap.xml` (`wp_sitemaps_enabled` false) so there is one sitemap.

## Head and assets (theme)
- `themes/ttl/tools/sync-assets.mjs`: copies CSS chunks and fonts from `out/_next/static/` into the theme, rewriting
  font URLs, into `assets/css/site.css` (one file, order preserved as the source pages load them) and `assets/fonts/`.
- Theme head: viewport, theme-color `#F5F3EE`, favicons (`/favicon.ico`, `/favicon.svg`, `/apple-touch-icon.png`),
  `<html lang="en" data-scroll-behavior="smooth" class="<font-variable classes from the build> ...">`.
- Behaviors: `functions.php` enqueues every `assets/js/behaviors/*.js` file (glob, `defer`, in footer). Each behavior file
  is self-contained, finds its own DOM via the classes/attributes the SSR markup already has, and is a no-op when absent.

## Out of scope in phase 1
Booking, ManageBooking, Turnstile, AddToCalendar, ChatWidget, ContactForm, CrmForm, HostedForm, FormFallback,
UnsubscribeClient. Do not port them. Phase 2 replaces the booking and CRM ones with plugins; the forms, campaigns and chat ones were dropped.

## Rules for every agent
- Never read, print or copy secrets (`.env`, `booking-server/.env*`, keys). Never open `customer-data/`.
- No git commits, pushes, or branch changes. No SSH to any server.
- Report every file you created and every command you ran with its real result. Mark claims VERIFIED / INFERRED / UNVERIFIED.

## Accepted amendments (lead, after phase-1 build and review cycle 1)
- `_ttl_shell` has three values: `default`, `booking`, `bare` (no header/footer/CSS/fonts/scripts; used by `/notipad/privacy/`, `/notipad/support/`, `/video-assets/privacy/`, whose inline `<style>` lives in `themes/ttl/assets/bare/`).
- CSS: per-chunk files + `assets/css/manifest.json` (not a single `site.css`), because some chunks have unscoped selectors.
- All three CPTs use `with_front => false`.
- JSON-LD that is inside `<main>` stays in the content; `_ttl_jsonld` only holds JSON-LD found outside `<main>` (normally empty).
- Defaults for og/twitter/canonical apply only to content created in wp-admin (no `_ttl_source_path`); imported pages keep exactly their source tags.
- Home page: the three extra content-engine panels are injected by the extractor (`data-ce-panel`); they must be re-rendered if `ContentEngine.tsx`/`a-data.ts` change.
- Archives, author, search, date, attachment and paginated URLs return 404 (noindex); user REST endpoints are closed to anonymous requests.
- Importer: default run skips posts edited in wp-admin (fingerprint `_ttl_import_hash`); `overwrite` replaces them; `dry-run` previews. Both are positional args to `wp eval-file`.
