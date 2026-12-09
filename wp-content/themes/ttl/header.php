<?php
/**
 * Document head and opening <body>. The shell comes from the _ttl_shell meta:
 *  - "default": the site header (SiteHeader.tsx), theme stylesheets, favicons, font preloads, behaviors.
 *  - "booking": the standalone booking topbar (BookingShell.tsx).
 *  - "bare": nothing from the theme. The source has only its own <style> in head and no header or footer.
 * The imported <main> comes after this file.
 */
$ttl_shell = ttl_shell();
?><!DOCTYPE html>
<html<?php ttl_html_attributes(); ?>>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<?php if ($ttl_shell !== 'bare') : ?>
<meta name="theme-color" content="#F5F3EE"/>
<link rel="icon" href="/favicon.ico" sizes="48x48"/>
<link rel="icon" href="/favicon.svg" type="image/svg+xml"/>
<link rel="apple-touch-icon" href="/apple-touch-icon.png"/>
<?php endif; ?>
<?php wp_head(); ?>
<?php ttl_print_bare_style(); ?>
</head>
<body<?php ttl_body_attributes(); ?>>
<?php wp_body_open(); ?>
<?php if ($ttl_shell === 'booking') : ?>
<div class="book-standalone">
<a href="#main" class="skip-link">Skip to content</a>
<header class="book-topbar"><a class="book-brand" href="<?php echo esc_url(TTL_SITE_URL); ?>"><?php echo esc_html(TTL_SITE_NAME); ?></a></header>
<?php elseif ($ttl_shell === 'default') : ?>
<?php get_template_part('template-parts/site-header'); ?>
<?php endif; ?>
