/*
 * Behavior: "On this page" table of contents. Port of src/components/industries/ScrollSpyToc.tsx.
 * Markup: nav.ind-toc > ul > li > a.ind-toc__link[href="#<id>"]. The section with the id is observed with
 * IntersectionObserver (rootMargin -30% top / -60% bottom). The top-most visible section gets aria-current="true",
 * the other links lose it. The links are plain anchors without JS. The HTML already marks the first link.
 */
(function () {
  'use strict';

  function init() {
    if (!('IntersectionObserver' in window)) return;
    var toc = document.querySelector('nav.ind-toc');
    if (!toc) return;

    var links = toc.querySelectorAll('a.ind-toc__link');
    var items = [];
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute('href') || '';
      if (href.charAt(0) !== '#' || href.length < 2) continue;
      var id = href.slice(1);
      var target = document.getElementById(id);
      if (target) items.push({ id: id, link: links[i], target: target });
    }
    if (!items.length) return;

    function setActive(id) {
      for (var k = 0; k < items.length; k++) {
        if (items[k].id === id) items[k].link.setAttribute('aria-current', 'true');
        else items[k].link.removeAttribute('aria-current');
      }
    }

    var io = new IntersectionObserver(
      function (entries) {
        var visible = entries
          .filter(function (e) { return e.isIntersecting; })
          .sort(function (a, b) { return a.boundingClientRect.top - b.boundingClientRect.top; });
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-30% 0px -60% 0px' }
    );
    items.forEach(function (item) {
      io.observe(item.target);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
