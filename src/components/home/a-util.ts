import type { CSSProperties } from 'react';

/** Sets CSS custom properties for data-driven values (delays, widths, colours) used by home-a.css. */
export function cssVars(vars: Record<string, string>): CSSProperties {
  return vars as CSSProperties;
}

/** Animation delay for entrance animations, read by the .ha-* animation classes as var(--d). */
export function delay(value: string): CSSProperties {
  return { '--d': value } as CSSProperties;
}
