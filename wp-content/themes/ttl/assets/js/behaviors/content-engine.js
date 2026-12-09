/*
 * Behavior: "Post / Pick / Push / Leads" section on the home page. Port of src/components/home/ContentEngine.tsx.
 * Markup: #content-engine > .ha-ce-inner > .ha-steps (role=tablist, 4 button[role=tab] with ids ha-ce-tab-<step>),
 * each tab holding a span.ha-step-line; the stage is #ha-ce-stage (role=tabpanel) whose direct children are the
 * step panels. A panel belongs to a step by its data-ce-panel="<step>" attribute, or by its position in the stage.
 * - Steps rotate every 3.8s (post -> pick -> push -> leads -> post). Rotation pauses while the document is hidden
 *   and never runs under prefers-reduced-motion (then the active line is shown static, class ha-on, and the
 *   push clip is replaced by its poster image).
 * - Clicking a step or using Arrow/Home/End keys selects it and restarts the 3.8s timer.
 * - .ha-ce-inner gets .ha-is-paused whenever rotation is not running (as in the source).
 *
 * The pick, push and leads panels are not in the static export. The importer (tools/import/extract.mjs) emits all four
 * as children of #ha-ce-stage, each with data-ce-panel="<step>", and the three extra ones with `hidden` and an inline
 * display:none (.ha-stack-fade sets display:flex, which would otherwise override `hidden`). This file shows one panel
 * at a time by setting both `hidden` and style.display.
 */
(function () {
  'use strict';

  var INTERVAL_MS = 3800;

  function init() {
    var section = document.getElementById('content-engine');
    if (!section) return;
    var tablist = section.querySelector('.ha-steps[role="tablist"]');
    var stage = document.getElementById('ha-ce-stage');
    var inner = section.querySelector('.ha-ce-inner');
    if (!tablist || !stage) return;

    var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
    var n = tabs.length;
    if (n === 0) return;
    var stepIds = tabs.map(function (tab) {
      return tab.id.replace(/^ha-ce-tab-/, '');
    });

    var reduced = false;
    try {
      reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) {
      reduced = false;
    }
    var docHidden = document.hidden;

    // Panels: keyed by data-ce-panel, or by position when the attribute is absent.
    var panelByStep = {};
    var children = Array.prototype.slice.call(stage.children);
    children.forEach(function (el, i) {
      var key = el.getAttribute('data-ce-panel') || stepIds[i];
      if (key) panelByStep[key] = el;
    });

    // Reduced motion: the push clip is replaced by its poster image (the source renders an <img> in that case).
    if (reduced) {
      var clips = stage.querySelectorAll('video[data-ce-video]');
      for (var c = 0; c < clips.length; c++) {
        var clip = clips[c];
        var img = document.createElement('img');
        img.className = clip.className;
        img.src = clip.getAttribute('data-ce-poster') || clip.getAttribute('poster') || '';
        img.alt = '';
        img.setAttribute('loading', 'lazy');
        img.setAttribute('decoding', 'async');
        img.setAttribute('aria-hidden', 'true');
        clip.parentNode.replaceChild(img, clip);
      }
    }

    var current = 0;
    for (var t = 0; t < n; t++) {
      if (tabs[t].getAttribute('aria-selected') === 'true') {
        current = t;
        break;
      }
    }

    var timer = null;

    function running() {
      return !reduced && !docHidden;
    }

    function updatePausedClass() {
      if (inner) inner.classList.toggle('ha-is-paused', !running());
    }

    function schedule() {
      if (timer) {
        window.clearTimeout(timer);
        timer = null;
      }
      if (!running()) return;
      timer = window.setTimeout(function () {
        show((current + 1) % n);
      }, INTERVAL_MS);
    }

    function show(index) {
      current = index;
      var stepId = stepIds[index];

      tabs.forEach(function (tab, i) {
        var on = i === index;
        tab.setAttribute('aria-selected', String(on));
        tab.setAttribute('tabindex', on ? '0' : '-1');
        var line = tab.querySelector('.ha-step-line');
        if (on) {
          // A fresh element restarts the CSS progress animation, like the React key change in the source.
          var fresh = document.createElement('span');
          fresh.setAttribute('aria-hidden', 'true');
          fresh.className = reduced ? 'ha-step-line ha-on' : 'ha-step-line ha-run';
          if (line) line.parentNode.replaceChild(fresh, line);
          else tab.appendChild(fresh);
        } else if (line) {
          line.className = 'ha-step-line';
        }
      });

      stage.setAttribute('aria-labelledby', tabs[index].id);
      Object.keys(panelByStep).forEach(function (key) {
        var panel = panelByStep[key];
        panel.hidden = key !== stepId;
        panel.style.display = panel.hidden ? 'none' : '';
        var clips = panel.querySelectorAll('video[data-ce-video]');
        for (var v = 0; v < clips.length; v++) {
          if (panel.hidden || reduced) clips[v].pause();
          else if (typeof clips[v].play === 'function') {
            var p = clips[v].play();
            if (p && typeof p.catch === 'function') p.catch(function () { /* autoplay blocked */ });
          }
        }
      });

      schedule();
    }

    tabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () {
        show(i);
      });
      tab.addEventListener('keydown', function (e) {
        var last = n - 1;
        var next;
        switch (e.key) {
          case 'ArrowDown':
          case 'ArrowRight':
            next = i === last ? 0 : i + 1;
            break;
          case 'ArrowUp':
          case 'ArrowLeft':
            next = i === 0 ? last : i - 1;
            break;
          case 'Home':
            next = 0;
            break;
          case 'End':
            next = last;
            break;
          default:
            return;
        }
        e.preventDefault();
        show(next);
        tabs[next].focus();
      });
    });

    document.addEventListener('visibilitychange', function () {
      docHidden = document.hidden;
      updatePausedClass();
      schedule();
    });

    updatePausedClass();
    show(current);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
