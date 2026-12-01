'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Elements that get the reveal automatically inside <main>, in addition to [data-reveal].
 * `[data-reveal-group] > *` means: when a list or grid is marked with data-reveal-group, its direct
 * children (the li items, or the cards themselves) are revealed with a stagger.
 */
const AUTO_SELECTOR = 'section h2, .card, .faq__item, [data-reveal-group] > *';
/** Subtrees and elements that are never animated (homepage sections own their own motion, plus hidden content). */
const EXCLUDE_SELECTOR =
  '.ha-hero, .ha-ce, .ha-reels, .ha-tools, [data-reveal-off], .visually-hidden, [hidden]';
const STAGGER_MS = 110;
const MAX_STEPS = 6;

/**
 * The element whose children share one stagger sequence.
 * 1. An explicit [data-reveal-group] ancestor wins (grids and lists that opt in).
 * 2. A card wrapped in its own <li> (one card per list item) groups by the list, not by the li,
 *    so the cards in a row stagger together instead of all animating at once.
 * 3. Otherwise the direct parent.
 */
function groupKey(el: HTMLElement): Element | null {
  const group = el.closest('[data-reveal-group]');
  if (group) return group;
  const p = el.parentElement;
  if (p?.tagName === 'LI' && p.parentElement) return p.parentElement;
  return p;
}

/**
 * Scroll reveal for marketing pages. Renders nothing.
 * JS adds `.rv` (hidden state) only to targets below the fold, then `.rv-in` on intersection,
 * and removes both once the transition ends so hover styles work normally again.
 * Targets in the same group (see groupKey) stagger by STAGGER_MS per step, capped at MAX_STEPS.
 * Excluded subtrees (EXCLUDE_SELECTOR) and the booking routes (/book*) are never animated.
 * Without JS nothing is hidden. Users with reduced motion get no reveal.
 */
export default function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    // Booking pages own their own layout and must never be hidden by this effect.
    if (pathname.startsWith('/book')) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!('IntersectionObserver' in window)) return;

    const main = document.getElementById('main') ?? document.querySelector('main');
    if (!main) return;

    // Document order; skip excluded subtrees, animated elements, and already-revealed ones.
    const candidates = Array.from(
      main.querySelectorAll<HTMLElement>(`[data-reveal], ${AUTO_SELECTOR}`),
    ).filter((el) => {
      if (el.closest(EXCLUDE_SELECTOR)) return false;
      if (el.classList.contains('rv-in')) return false;
      return getComputedStyle(el).animationName === 'none';
    });

    // Dedupe nested targets: if an ancestor is a target, the ancestor animates and the child does not.
    const candidateSet = new Set(candidates);
    const targets = candidates.filter((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (candidateSet.has(p)) return false;
      }
      return true;
    });

    // Read all geometry before writing any classes.
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    // Only below-the-fold targets. Skip ones parked off-screen sideways (horizontal scroll rails on
    // mobile): they would stay hidden until swiped into view.
    const below = targets.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= viewportH && r.left < viewportW && r.right > 0;
    });

    const revealed: HTMLElement[] = [];
    const stepByGroup = new Map<Element | null, number>();
    for (const el of below) {
      const group = groupKey(el);
      const step = stepByGroup.get(group) ?? 0;
      stepByGroup.set(group, step + 1);
      el.classList.add('rv');
      el.style.setProperty('--rv-delay', `${Math.min(step, MAX_STEPS) * STAGGER_MS}ms`);
      revealed.push(el);
    }
    if (revealed.length === 0) return;

    // Remove the reveal classes once the opacity transition finishes, so the element returns to its
    // normal styles (e.g. .card--lift:hover). Only the element's own transition counts, not descendants'.
    const onEnd = (e: TransitionEvent) => {
      const el = e.currentTarget as HTMLElement;
      if (e.target !== el || e.propertyName !== 'opacity') return;
      el.removeEventListener('transitionend', onEnd);
      el.classList.remove('rv', 'rv-in');
      el.style.removeProperty('--rv-delay');
    };

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          io.unobserve(el);
          el.classList.add('rv-in');
          el.addEventListener('transitionend', onEnd);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0 },
    );

    revealed.forEach((el) => io.observe(el));

    return () => {
      io.disconnect();
      // Un-hide anything not yet revealed. Revealed elements finish via their transitionend listener.
      for (const el of revealed) {
        if (!el.classList.contains('rv-in')) {
          el.classList.remove('rv');
          el.style.removeProperty('--rv-delay');
        }
      }
    };
  }, [pathname]);

  return null;
}
