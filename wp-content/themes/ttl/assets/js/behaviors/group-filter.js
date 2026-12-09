/*
 * Behavior: industry group filter chips. Port of src/components/industries/GroupFilter.tsx.
 * Markup: .ind-filter (chip buttons .ind-filter__chip; chip 0 = "All (N)", chip i = group i-1),
 * .ind-filter__count (aria-live), and one section.ind-grp per group in the same order as the chips.
 * Selecting a chip sets aria-pressed and hides the other sections (hidden attribute). The count text is
 * recomputed from the DOM (.ind-grid > li per section). Hidden sections stay in the HTML.
 */
(function () {
  'use strict';

  function init() {
    var filter = document.querySelector('.ind-filter');
    if (!filter) return;
    var chips = filter.querySelectorAll('.ind-filter__chip');
    var sections = document.querySelectorAll('section.ind-grp');
    var count = document.querySelector('.ind-filter__count');

    var counts = [];
    var total = 0;
    for (var s = 0; s < sections.length; s++) {
      var n = sections[s].querySelectorAll('.ind-grid > li').length;
      counts.push(n);
      total += n;
    }

    // index 0 = All; index i >= 1 = section i - 1
    function apply(index) {
      for (var c = 0; c < chips.length; c++) {
        chips[c].setAttribute('aria-pressed', String(c === index));
      }
      for (var k = 0; k < sections.length; k++) {
        sections[k].hidden = index !== 0 && index - 1 !== k;
      }
      var shown = index === 0 ? total : counts[index - 1] || 0;
      if (count) {
        count.textContent = 'Showing ' + shown + ' ' + (shown === 1 ? 'industry' : 'industries') + '.';
      }
    }

    for (var i = 0; i < chips.length; i++) {
      (function (index) {
        chips[index].addEventListener('click', function () {
          apply(index);
        });
      })(i);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
