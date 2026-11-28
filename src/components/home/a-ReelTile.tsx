import type { CSSProperties, ReactNode } from 'react';
import { SCENE_PARTS, type Scene, type Variant } from './a-data';

type TileProps = {
  v: Variant;
  s: Scene;
  cap?: string;
  size?: 'm' | 'xl';
  ac?: boolean;
  ts?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
};

/** Decorative CSS-drawn vertical tile (placeholder art for reels). Always used inside aria-hidden containers. */
export default function Tile({ v, s, cap, size, ac, ts, className, style, children }: TileProps) {
  const parts = Array.from({ length: SCENE_PARTS[s] }, (_, i) => i + 1);
  const cls = ['ha-tile', `ha-v-${v}`, size ? `ha-tile--${size}` : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <div className={cls} style={style}>
      <div className={`ha-tile-sc ha-s-${s}`}>
        {parts.map((k) => (
          <i key={k} className={`ha-k${k}`} />
        ))}
      </div>
      {ac ? (
        <span className="ha-tile-ac">
          <i />
          <i />
        </span>
      ) : null}
      <span className="ha-tile-pb">
        <i />
        <i />
      </span>
      {cap ? <span className="ha-tile-cap">{cap}</span> : null}
      <span className="ha-tile-sw">
        <i />
        <i />
        <i />
        <i />
      </span>
      {ts ? <span className="ha-tile-ts" /> : null}
      {children}
    </div>
  );
}
