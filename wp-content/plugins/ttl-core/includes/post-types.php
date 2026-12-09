<?php
/**
 * Custom post types: case_study, industry, service.
 * Hub pages (/case-studies/, /industries/, /services/, /blog/) are normal WordPress pages.
 *
 * @package ttl-core
 */

defined( 'ABSPATH' ) || exit;

/**
 * Registers the three content types. The rewrite slugs match the public URLs exactly.
 * with_front is false so the /blog/ permalink prefix does not leak into these URLs.
 *
 * @return void
 */
function ttl_register_post_types() {
	$supports = array( 'title', 'editor', 'excerpt', 'thumbnail', 'custom-fields', 'revisions', 'page-attributes' );

	register_post_type(
		'case_study',
		array(
			'labels'       => array(
				'name'               => 'Case studies',
				'singular_name'      => 'Case study',
				'add_new'            => 'Add case study',
				'add_new_item'       => 'Add new case study',
				'edit_item'          => 'Edit case study',
				'new_item'           => 'New case study',
				'view_item'          => 'View case study',
				'search_items'       => 'Search case studies',
				'not_found'          => 'No case studies found.',
				'not_found_in_trash' => 'No case studies found in Trash.',
				'all_items'          => 'All case studies',
				'menu_name'          => 'Case studies',
			),
			'public'       => true,
			'show_ui'      => true,
			'show_in_rest' => true,
			'menu_icon'    => 'dashicons-portfolio',
			'has_archive'  => false,
			'rewrite'      => array(
				'slug'       => 'case-studies',
				'with_front' => false,
			),
			'supports'     => $supports,
		)
	);

	register_post_type(
		'industry',
		array(
			'labels'       => array(
				'name'               => 'Industries',
				'singular_name'      => 'Industry',
				'add_new'            => 'Add industry',
				'add_new_item'       => 'Add new industry',
				'edit_item'          => 'Edit industry',
				'new_item'           => 'New industry',
				'view_item'          => 'View industry',
				'search_items'       => 'Search industries',
				'not_found'          => 'No industries found.',
				'not_found_in_trash' => 'No industries found in Trash.',
				'all_items'          => 'All industries',
				'menu_name'          => 'Industries',
			),
			'public'       => true,
			'show_ui'      => true,
			'show_in_rest' => true,
			'menu_icon'    => 'dashicons-building',
			'has_archive'  => false,
			'rewrite'      => array(
				'slug'       => 'industries',
				'with_front' => false,
			),
			'supports'     => $supports,
		)
	);

	register_post_type(
		'service',
		array(
			'labels'       => array(
				'name'               => 'Services',
				'singular_name'      => 'Service',
				'add_new'            => 'Add service',
				'add_new_item'       => 'Add new service',
				'edit_item'          => 'Edit service',
				'new_item'           => 'New service',
				'view_item'          => 'View service',
				'search_items'       => 'Search services',
				'not_found'          => 'No services found.',
				'not_found_in_trash' => 'No services found in Trash.',
				'all_items'          => 'All services',
				'menu_name'          => 'Services',
			),
			'public'       => true,
			'show_ui'      => true,
			'show_in_rest' => true,
			'menu_icon'    => 'dashicons-megaphone',
			'has_archive'  => false,
			'rewrite'      => array(
				'slug'       => 'services',
				'with_front' => false,
			),
			'supports'     => $supports,
		)
	);
}
