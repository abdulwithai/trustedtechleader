<?php
/** Closes the shell opened in header.php, then wp_footer(). "bare" pages have no footer. */
$ttl_shell = ttl_shell();
?>
<?php if ($ttl_shell === 'booking') : ?>
</div>
<?php elseif ($ttl_shell === 'default') : ?>
<?php get_template_part('template-parts/site-footer'); ?>
<?php endif; ?>
<?php wp_footer(); ?>
</body>
</html>
