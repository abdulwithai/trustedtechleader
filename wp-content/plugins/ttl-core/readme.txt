=== TTL Core ===
Contributors: trustedtechleader
Requires at least: 6.5
Tested up to: 6.8
Requires PHP: 8.3
Stable tag: 0.1.0
License: Proprietary

Content types, post meta, SEO head output and the blog feed for TrustedTechLeader.

== Description ==

* Custom post types: case_study (/case-studies/), industry (/industries/), service (/services/). No archives, no front prefix.
* Post meta for pages, posts and the three types (keys in wordpress/docs/contract.md), exposed in REST with edit_posts auth.
* Title, meta description, canonical, robots, extra head tags and JSON-LD in wp_head. Empty meta falls back to the site defaults.
* Removes core duplicates (canonical, generator, emoji, oEmbed discovery, REST and shortlink tags).
* /blog/feed.xml: RSS 2.0 of published posts, same channel and item fields as the Next.js feed.
* Core sitemaps and XML-RPC are off.

The theme must call add_theme_support( 'title-tag' ) for the document title to print.

== Installation ==

1. Copy the folder to wp-content/plugins/ttl-core.
2. Activate. Rewrite rules are flushed on activation and deactivation.

== Changelog ==

= 0.1.0 =
* First version for the phase 1 WordPress conversion.
