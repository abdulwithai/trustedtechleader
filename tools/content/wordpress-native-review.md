# Custom code that WordPress or a plugin can handle (AIOSEO Free assumed)

Source for tiers: aioseo.com Lite vs Pro pages. "Verify" means the page did not state the tier. Check it in the plugin before migrating.

## A. Doable now with AIOSEO Free
| # | Custom code today | AIOSEO Free feature | Notes |
|---|---|---|---|
| 1 | sitemap.xml (done, PR #76) | Basic XML sitemap | Free |
| 2 | robots.txt (done, PR #76) | robots.txt editor | Verify it is in Free |
| 3 | `seo.php` / `meta.php`: `_ttl_seo_title`, `_ttl_seo_description` | Per-post title and meta description (stated as Free) | Migrate the meta values first |
| 4 | `_ttl_canonical`, `_ttl_robots` | Canonical URL and robots meta fields | Verify it is in Free |
| 5 | OG and Twitter tags in `seo.php` | Social meta settings | Verify it is in Free |
| 6 | Basic JSON-LD (Organization, WebSite, Article) | Knowledge Graph and default schema | Verify it is in Free |
| 7 | Google and Bing verification (`BingSiteAuth.xml`) | Webmaster Tools verification | Verify it is in Free |

## B. Needs Pro, so keep custom code or skip
| Custom code | Pro feature |
|---|---|
| `_ttl_jsonld` per-page custom schema (FAQ, Service, Product and others) | Schema Generator, custom JSON-LD |
| IndexNow key file | IndexNow |
| Advanced redirects and 404 monitor | Redirection Manager (advanced) |
| llms.txt | Advanced LLMs.txt (the basic tier is not stated) |
| Video and news sitemaps | Advanced Sitemaps (not used here) |

Result: AIOSEO Free covers titles, descriptions, canonical, robots, social and basic schema. The custom per-page JSON-LD (`_ttl_jsonld`) and `_ttl_head_meta` must stay in `ttl-core`.

## C. Not AIOSEO: plugins other than AIOSEO (free tiers exist)
| Custom code | WordPress way | Effort |
|---|---|---|
| `class-mail.php` | WP Mail SMTP or FluentSMTP | Easy |
| `class-turnstile.php` | Cloudflare Turnstile plugin | Easy |
| `class-ratelimit.php` | Cloudflare rules or Wordfence | Easy |
| Contact form and `crm/` | Fluent Forms and FluentCRM | Large, needs a data migration |
| `booking/` | FluentBooking, Amelia or Bookly | Large, needs a data migration |
| `feed.php` | Core WP feed plus a small filter | Medium, changes feed output |
| `deploy/backup.sh` | UpdraftPlus | Optional |

## D. Rechecked, nothing else to move
- Keep: CPTs (`post-types.php`), `cleanup.php`, `routing.php` and the wrong-case 301. They are small or have no plugin equivalent.
- Keep: theme asset, head and class code (`_ttl_html_class`, `_ttl_body_class`, `_ttl_shell`) and `llms.txt`.
- Check: static pages in `public/case-studies` and `public/notipad`. If they are real content, they could become WP pages.
