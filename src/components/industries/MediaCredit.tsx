import type { StockMedia } from '@/lib/media';

/** Photo or video credit line. Renders nothing when there is no media. */
export default function MediaCredit({ media, className = '' }: { media?: StockMedia; className?: string }) {
  if (!media) return null;
  const kind = media.type === 'image' ? 'Photo' : 'Video';
  const source = media.license === 'Unsplash License' ? 'Unsplash' : 'Mixkit';
  return (
    <p className={`ind-credit ${className}`.trim()}>
      {kind}: <a href={media.creditUrl} target="_blank" rel="noopener noreferrer">{media.credit}</a> / {source}
      <span className="visually-hidden"> (opens in a new tab)</span>
    </p>
  );
}
