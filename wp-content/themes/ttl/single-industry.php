<?php
/**
 * Template Name: Industry page (single-industry.php)
 * Template Post Type: industry
 * industry page. Body lives in template-parts/industry/{slug}.php (edit there); falls back to DB content if no part file.
 */
get_header();
ttl_render_part( 'industry' );
get_footer();
