'use client';

import { useEffect, useRef } from 'react';

type Props = { src: string; poster: string; className?: string };

/**
 * Muted looping background video. Plays only when the visitor has not asked for reduced motion;
 * otherwise it is paused and the poster image stays (CSS also hides the video in that case).
 */
export default function HeroVideo({ src, poster, className = '' }: Props) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      if (query.matches) {
        video.pause();
        return;
      }
      video.play().catch(() => {
        /* Autoplay blocked: the poster stays visible. */
      });
    };
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  return (
    <div className={`ind-media ind-media--video ${className}`.trim()}>
      <img className="ind-media__poster" src={poster} alt="" aria-hidden="true" />
      <video
        ref={ref}
        className="ind-media__video"
        src={src}
        poster={poster}
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
      />
    </div>
  );
}
