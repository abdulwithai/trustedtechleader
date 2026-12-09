/*
 * Behavior: site header. Port of src/components/SiteHeader.tsx.
 * - Mobile menu (#mobile-menu) opens from .site-header .nav-toggle, closes from its own close button,
 *   Escape, a nav link, or when the viewport reaches the 1024px breakpoint.
 * - While open: body scroll is locked, focus moves to the close button, Tab / Shift+Tab are trapped inside the menu.
 * - Floating "Book" CTA (a.float-cta) gets .is-visible after 30% of the page is scrolled, and never while the menu is open.
 * Finds its DOM by class/id; does nothing when the markup is absent.
 */
(function () {
  'use strict';

  var FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  var DESKTOP_QUERY = '(min-width: 1024px)';

  function init() {
    var toggle = document.querySelector('.site-header .nav-toggle');
    var menu = document.getElementById('mobile-menu');
    var closeButton = menu ? menu.querySelector('.nav-toggle') : null;
    var floatCta = document.querySelector('a.float-cta');
    var desktopMq = window.matchMedia ? window.matchMedia(DESKTOP_QUERY) : null;

    var open = false;
    var floatVisible = false;
    var savedOverflow = '';

    /* Floating CTA: same rule as the React version (visible past 30% scroll, hidden while menu is open). */
    function applyFloat() {
      if (!floatCta) return;
      var active = floatVisible && !open;
      floatCta.classList.toggle('is-visible', active);
      floatCta.setAttribute('tabindex', active ? '0' : '-1');
      floatCta.setAttribute('aria-hidden', String(!active));
    }

    function onScroll() {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      floatVisible = max > 0 && window.scrollY / max >= 0.3;
      applyFloat();
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        closeMenu(true);
        return;
      }
      if (e.key !== 'Tab' || !menu) return;
      var items = menu.querySelectorAll(FOCUSABLE);
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      var active = document.activeElement;
      var inside = !!active && menu.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    function onBreakpointChange(e) {
      if (e.matches) closeMenu(false);
    }

    function openMenu() {
      if (open || !menu || !toggle) return;
      open = true;
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      if (closeButton) closeButton.focus();
      document.addEventListener('keydown', onKeyDown);
      if (desktopMq) {
        // Desktop breakpoint already reached: close straight away so body scroll is released (as in React).
        if (desktopMq.matches) {
          closeMenu(false);
        } else if (desktopMq.addEventListener) {
          desktopMq.addEventListener('change', onBreakpointChange);
        } else if (desktopMq.addListener) {
          desktopMq.addListener(onBreakpointChange);
        }
      }
      applyFloat();
    }

    function closeMenu(restoreFocus) {
      if (!open) return;
      open = false;
      if (menu) menu.hidden = true;
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
      document.body.style.overflow = savedOverflow;
      document.removeEventListener('keydown', onKeyDown);
      if (desktopMq) {
        if (desktopMq.removeEventListener) desktopMq.removeEventListener('change', onBreakpointChange);
        else if (desktopMq.removeListener) desktopMq.removeListener(onBreakpointChange);
      }
      applyFloat();
      if (restoreFocus && toggle) toggle.focus();
    }

    if (toggle && menu) {
      toggle.addEventListener('click', openMenu);
      if (closeButton) {
        closeButton.addEventListener('click', function () {
          closeMenu(true);
        });
      }
      // Nav links inside the mobile menu close it (the page navigates anyway).
      var links = menu.querySelectorAll('.mobile-menu__links a');
      for (var i = 0; i < links.length; i++) {
        links[i].addEventListener('click', function () {
          closeMenu(false);
        });
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
