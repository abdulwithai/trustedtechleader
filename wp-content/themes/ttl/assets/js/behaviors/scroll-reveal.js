/*
 * Behavior: scroll reveal. Port of src/components/ScrollReveal.tsx.
 * Targets inside #main (or <main>): [data-reveal], section h2, .card, .faq__item, and direct children of
 * [data-reveal-group]. Only targets below the fold get .rv (hidden state); they get .rv-in when they
 * intersect, and both classes are removed after the opacity transition so hover styles work again.
 * Same-group targets stagger by 110ms per step (max 6 steps). Excluded subtrees, and /book pages, are never
 * animated. Does nothing under prefers-reduced-motion or without IntersectionObserver.
 */
(function () {
  'use strict';

  var AUTO_SELECTOR = 'section h2, .card, .faq__item, [data-reveal-group] > *';
  var EXCLUDE_SELECTOR = '.ha-hero, .ha-ce, .ha-reels, .ha-tools, [data-reveal-off], .visually-hidden, [hidden]';
  var STAGGER_MS = 110;
  var MAX_STEPS = 6;

  /* The element whose children share one stagger sequence. */
  function groupKey(el) {
    var group = el.closest('[data-reveal-group]');
    if (group) return group;
    var p = el.parentElement;
    if (p && p.tagName === 'LI' && p.parentElement) return p.parentElement;
    return p;
  }

  function onTransitionEnd(e) {
    var el = e.currentTarget;
    if (e.target !== el || e.propertyName !== 'opacity') return;
    el.removeEventListener('transitionend', onTransitionEnd);
    el.classList.remove('rv', 'rv-in');
    el.style.removeProperty('--rv-delay');
  }

  function init() {
    if (window.location.pathname.indexOf('/book') === 0) return;
    if (!window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!('IntersectionObserver' in window)) return;

    var main = document.getElementById('main') || document.querySelector('main');
    if (!main) return;

    var all = main.querySelectorAll('[data-reveal], ' + AUTO_SELECTOR);
    var candidates = [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.closest(EXCLUDE_SELECTOR)) continue;
      if (el.classList.contains('rv-in')) continue;
      if (getComputedStyle(el).animationName !== 'none') continue;
      candidates.push(el);
    }

    // Dedupe nested targets: when an ancestor is a target, only the ancestor animates.
    var candidateSet = new Set(candidates);
    var targets = candidates.filter(function (node) {
      for (var p = node.parentElement; p; p = p.parentElement) {
        if (candidateSet.has(p)) return false;
      }
      return true;
    });

    // Read all geometry before writing any classes.
    var viewportH = window.innerHeight;
    var viewportW = window.innerWidth;
    var below = targets.filter(function (node) {
      var r = node.getBoundingClientRect();
      // Skip rails parked off-screen sideways (horizontal scroll on mobile).
      return r.top >= viewportH && r.left < viewportW && r.right > 0;
    });

    var revealed = [];
    var stepByGroup = new Map();
    below.forEach(function (node) {
      var group = groupKey(node);
      var step = stepByGroup.get(group) || 0;
      stepByGroup.set(group, step + 1);
      node.classList.add('rv');
      node.style.setProperty('--rv-delay', Math.min(step, MAX_STEPS) * STAGGER_MS + 'ms');
      revealed.push(node);
    });
    if (!revealed.length) return;

    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var target = entry.target;
          io.unobserve(target);
          target.classList.add('rv-in');
          target.addEventListener('transitionend', onTransitionEnd);
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0 }
    );

    revealed.forEach(function (node) {
      io.observe(node);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
