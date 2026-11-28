type IconProps = { size?: number; color?: string; strokeWidth?: number; className?: string };

const base = (size: number, color: string | undefined, strokeWidth: number, className: string | undefined) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: color ?? 'currentColor',
  strokeWidth,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true as const,
  focusable: false as const,
});

export function ArrowRight({ size = 18, color, strokeWidth = 2.4, className = 'ha-arr' }: IconProps) {
  return (
    <svg {...base(size, color, strokeWidth, className)}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export function ArrowDown({ size = 18, color, strokeWidth = 2.4, className = 'ha-arr' }: IconProps) {
  return (
    <svg {...base(size, color, strokeWidth, className)}>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </svg>
  );
}

export function Check({ size = 18, color, strokeWidth = 2.6, className }: IconProps) {
  return (
    <svg {...base(size, color, strokeWidth, className)}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function Doc({ size = 22 }: IconProps) {
  return (
    <svg {...base(size, undefined, 2, undefined)}>
      <path d="M7 3h7l5 5v13H7z" />
      <path d="M14 3v5h5M10 13h6M10 17h6" />
    </svg>
  );
}
