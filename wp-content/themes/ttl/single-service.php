<?php
/**
 * Template Name: Service page (single-service.php)
 * Template Post Type: service
 * Service page. Body lives in template-parts/service/{slug}.php (edit there); falls back to DB content if no part file.
 */
get_header();
ttl_render_part( 'service' );
get_footer();
