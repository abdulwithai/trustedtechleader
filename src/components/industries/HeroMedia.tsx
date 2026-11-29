import type { StockMedia } from '@/lib/media';
import HeroVideo from './HeroVideo';

type Props = { media?: StockMedia; className?: string; priority?: boolean };

/**
 * Presentational media frame. Video (client wrapper pauses for reduced motion), still image,
 * or the accent gradient fallback when no media is available. Size comes from the layout via className.
 */
export default function HeroMedia({ media, className = '', priority = true }: Props) {
  if (media?.type === 'video') {
    return <HeroVideo src={media.src} poster={media.poster} className={className} />;
  }

  if (media?.type === 'image') {
    return (
      <div className={`ind-media ${className}`.trim()}>
        <img
          className="ind-media__img"
          src={media.src}
          width={media.width}
          height={media.height}
          alt={media.alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
        />
      </div>
    );
  }

  return (
    <div className={`ind-media ind-media--art ${className}`.trim()} aria-hidden="true">
      <span className="ind-art" />
    </div>
  );
}
