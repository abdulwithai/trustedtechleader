<?php
/** Reproduces out/404/index.html (NotFound in src/app/not-found.tsx). Served with status 404 and noindex. */
get_header();
?>
<main id="main"><section class="section"><div class="container"><p class="eyebrow">Error 404</p><h1>This page isn’t here.</h1><p class="lead">The link may be old, or the page may have moved. Here are a few places you can go instead.</p><nav aria-label="Helpful links" class="nf-nav"><ul class="nf-links" data-reveal-group=""><li><a class="card card--lift nf-link" href="/services/">Services <span aria-hidden="true">→</span></a></li><li><a class="card card--lift nf-link" href="/contact/">Contact us <span aria-hidden="true">→</span></a></li></ul></nav><div class="nf-actions"><a class="btn btn--primary" href="/">Back to home</a></div></div></section></main>
<?php
get_footer();
