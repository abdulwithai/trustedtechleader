'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/** Elements that get the reveal automatically inside <main>, in addition to [data-reveal]. */
const AUTO_SELECTOR = 'section h2, .card, .faq__item, [data-reveal-group] > *';
/** Subtrees that are never animated (homepage sections own their own motion). */
const EXCLUDE_SELECTOR = '.ha-hero, .ha-ce, .ha-reels, .ha-tools, [data-reveal-off]';
const STAGGER_MS = 70;
const MAX_STEPS = 5;

/**
 * Scroll reveal for marketing pages. Renders nothing.
 * JS adds `.rv` (hidden state) only to targets below the fold, then `.rv-in` on intersection,
 * and removes both once the transition ends so hover styles work normally again.
 * Without JS nothing is hidden. Users with reduced motion get no reveal.
 */
export default function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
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
    const below = targets.filter((el) => el.getBoundingClientRect().top >= viewportH);

    const revealed: HTMLElement[] = [];
    const stepByParent = new Map<Element, number>();
    for (const el of below) {
      const parent = el.parentElement;
      if (!parent) continue;
      const step = stepByParent.get(parent) ?? 0;
      stepByParent.set(parent, step + 1);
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
