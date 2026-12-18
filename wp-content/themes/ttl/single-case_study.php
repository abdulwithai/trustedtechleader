<?php
/**
 * Template Name: Case study page (single-case_study.php)
 * Template Post Type: case_study
 * case_study page. Body lives in template-parts/case-study/{slug}.php (edit there); falls back to DB content if no part file.
 */
get_header();
ttl_render_part( 'case-study' );
get_footer();
