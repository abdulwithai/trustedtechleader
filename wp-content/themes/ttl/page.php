<?php
/**
 * Generic page. Body lives in template-parts/page/{source-path}.php (e.g. /notipad/privacy/ -> notipad--privacy.php),
 * keyed by the page's _ttl_source_path so pages that share a slug stay separate. Falls back to DB content.
 */
get_header();
ttl_render_page_part();
get_footer();
