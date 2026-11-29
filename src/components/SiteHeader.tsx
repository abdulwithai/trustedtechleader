'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Button from './Button';
import { SITE } from '@/lib/site';

/** Header + mobile menu links (design order). Shared by the desktop nav and the mobile menu. */
const HEADER_NAV = [
  { href: '/services/', label: 'Services' },
  { href: '/industries/', label: 'Industries' },
  { href: '/case-studies/', label: 'Past builds' },
  { href: '/about/', label: 'About' },
] as const;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Brand mark (from the homepage design) + wordmark. Colours come from .logo__* in chrome.css. */
export function Logo() {
  return (
    <Link href="/" className="logo" aria-label="TrustedTechLeader, home">
      <svg className="logo__mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
        <rect className="logo__bg" width="32" height="32" rx="7" />
        <path className="logo__stroke" d="M6.5 12.5H15.5L24 6.5" fill="none" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        <path className="logo__stroke" d="M11 12.5V25.5" fill="none" strokeWidth="3.5" strokeLinecap="round" />
        <path className="logo__accent" d="M18.5 5.5H24.5V11.5" fill="none" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="logo__text">Trusted<span className="logo__tech">Tech</span>Leader</span>
    </Link>
  );
}

export default function SiteHeader() {
  const pathname = usePathname() || '/';
  const [open, setOpen] = useState(false);
  const [floatVisible, setFloatVisible] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setFloatVisible(max > 0 && window.scrollY / max >= 0.3);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); toggleRef.current?.focus(); return; }
      const menu = menuRef.current;
      if (e.key !== 'Tab' || !menu) return;
      // Focus trap: keep Tab / Shift+Tab cycling inside the open menu.
      const items = Array.from(menu.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = !!active && menu.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first) { e.preventDefault(); last.focus(); }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey); };
  }, [open]);

  // Desktop breakpoint reached while the menu is open: close it so body scroll is released.
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    if (mq.matches) { setOpen(false); return; }
    const onChange = (e: MediaQueryListEvent) => { if (e.matches) setOpen(false); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [open]);

  // Trailing-slash hrefs (e.g. /services/) match the section itself and its nested pages (/services/seo/).
  // Hash links are never the current page.
  const current = (href: string) => {
    if (href.includes('#')) return undefined;
    const base = href.replace(/\/$/, '');
    return pathname === href || pathname === base || pathname.startsWith(base + '/') ? 'page' : undefined;
  };

  const floatActive = floatVisible && !open;

  return (
    <>
      <header className="site-header">
        <div className="container site-header__inner">
          <Logo />
          <nav className="nav" aria-label="Primary">
            {HEADER_NAV.map((n) => (
              <Link key={n.href} href={n.href} className="nav__link" aria-current={current(n.href)}>{n.label}</Link>
            ))}
            <Button href={SITE.bookHref} size="sm">{SITE.bookLabel}</Button>
          </nav>
          <button
            ref={toggleRef}
            type="button"
            className="nav-toggle"
            aria-label="Open menu"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen(true)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 7h18M3 12h18M3 17h18" /></svg>
          </button>
        </div>
      </header>

      <div ref={menuRef} id="mobile-menu" className="mobile-menu" hidden={!open} role="dialog" aria-modal="true" aria-label="Menu">
        <div className="mobile-menu__top">
          <Logo />
          <button ref={closeRef} type="button" className="nav-toggle" aria-label="Close menu" onClick={() => { setOpen(false); toggleRef.current?.focus(); }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
          </button>
        </div>
        <nav className="mobile-menu__links" aria-label="Mobile">
          {HEADER_NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={current(n.href)} onClick={() => setOpen(false)}>{n.label}</Link>
          ))}
        </nav>
        <div className="mobile-menu__foot">
          <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
          {SITE.phone ? <a href={`tel:${SITE.phone}`}>{SITE.phoneDisplay}</a> : null}
        </div>
      </div>

      <a href={SITE.bookHref} target="_blank" rel="noopener noreferrer" className={`btn btn--primary float-cta${floatActive ? ' is-visible' : ''}`} tabIndex={floatActive ? 0 : -1} aria-hidden={!floatActive}>
        {SITE.bookLabel}
        <span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    </>
  );
}
