/*
 * Behavior: case study category filter. Port of src/components/case-studies/CaseStudyFilter.tsx.
 * Markup: .csi-filter (chip buttons .csi-chip, first chip = "All"), .csi-count (role=status), .csi-grid > li.
 * Filtering sets the li's hidden attribute; the full list stays in the HTML. aria-pressed is kept in sync.
 * A card's category is its data-category attribute on the li when present, otherwise the text of its .pill
 * (which equals the chip label). A chip's category is its data-category attribute, otherwise its text.
 */
(function () {
  'use strict';

  function init() {
    var filter = document.querySelector('.csi-filter');
    var grid = document.querySelector('.csi-grid');
    if (!filter || !grid) return;
    var count = document.querySelector('.csi-count');

    var chips = filter.querySelectorAll('.csi-chip');
    var items = [];
    for (var i = 0; i < grid.children.length; i++) {
      var li = grid.children[i];
      if (li.tagName !== 'LI') continue;
      var pill = li.querySelector('.pill');
      items.push({
        el: li,
        key: li.getAttribute('data-category') || (pill ? pill.textContent.trim() : '')
      });
    }

    var activeKey = null; // null = All

    function chipKey(chip) {
      return chip.getAttribute('data-category') || chip.textContent.trim();
    }

    function apply() {
      var shown = 0;
      for (var c = 0; c < chips.length; c++) {
        var isAll = c === 0;
        var pressed = activeKey === null ? isAll : !isAll && chipKey(chips[c]) === activeKey;
        chips[c].setAttribute('aria-pressed', String(pressed));
      }
      for (var k = 0; k < items.length; k++) {
        var hide = activeKey !== null && items[k].key !== activeKey;
        items[k].el.hidden = hide;
        if (!hide) shown++;
      }
      if (count) {
        count.textContent = 'Showing ' + shown + ' client ' + (shown === 1 ? 'build' : 'builds');
      }
    }

    for (var n = 0; n < chips.length; n++) {
      (function (index) {
        chips[index].addEventListener('click', function () {
          activeKey = index === 0 ? null : chipKey(chips[index]);
          apply();
        });
      })(n);
    }

    apply();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
