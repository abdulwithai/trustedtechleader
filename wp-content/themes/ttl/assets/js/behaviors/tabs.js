/*
 * Behavior: accessible tabs. Port of src/components/industries/Tabs.tsx, and of JourneyStepper.tsx
 * (the stepper uses the same markup, .ind-tabs.ind-tabs--stepper, so it is handled here too).
 * Each .ind-tabs with a [role=tablist]: tabs are button[role=tab] with aria-controls pointing at a
 * sibling [role=tabpanel] by id. Click selects. Arrow keys (Left/Right/Up/Down, wrapping), Home and End
 * select and move focus. aria-selected, tabindex (0 on active, -1 others) and panel hidden stay in sync.
 * The initially selected tab is the one with aria-selected="true" in the HTML (default: first).
 */
(function () {
  'use strict';

  function wire(root) {
    var tablist = root.querySelector('[role="tablist"]');
    if (!tablist) return;
    var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
    var count = tabs.length;
    if (count === 0) return;

    var panels = tabs.map(function (tab) {
      var id = tab.getAttribute('aria-controls');
      return id ? document.getElementById(id) : null;
    });

    var active = 0;
    for (var i = 0; i < count; i++) {
      if (tabs[i].getAttribute('aria-selected') === 'true') {
        active = i;
        break;
      }
    }

    function select(index, moveFocus) {
      active = index;
      for (var t = 0; t < count; t++) {
        var on = t === index;
        tabs[t].setAttribute('aria-selected', String(on));
        tabs[t].setAttribute('tabindex', on ? '0' : '-1');
        if (panels[t]) panels[t].hidden = !on;
      }
      if (moveFocus) tabs[index].focus();
    }

    tabs.forEach(function (tab, index) {
      tab.addEventListener('click', function () {
        select(index, false);
      });
      tab.addEventListener('keydown', function (e) {
        var next = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % count;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (index - 1 + count) % count;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = count - 1;
        if (next !== null) {
          e.preventDefault();
          select(next, true);
        }
      });
    });

    select(active, false);
  }

  function init() {
    var roots = document.querySelectorAll('.ind-tabs');
    for (var i = 0; i < roots.length; i++) wire(roots[i]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
