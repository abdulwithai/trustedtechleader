'use client';

import { useEffect, useRef } from 'react';
import type { StockImage, StockVideo } from '@/lib/media';

type Props = {
  video?: StockVideo;
  image?: StockImage;
  /** Shown on the designed fallback when no media exists yet. */
  label: string;
};

function Credit({ kind, credit, creditUrl, license }: { kind: 'Photo' | 'Video'; credit: string; creditUrl: string; license: string }) {
  return (
    <figcaption className="svc-media__credit">
      {kind}: <a href={creditUrl} target="_blank" rel="noopener noreferrer">{credit}</a> ({license})
    </figcaption>
  );
}

export default function ServiceHeroMedia({ video, image, label }: Props) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      if (reduce.matches) {
        el.pause();
      } else {
        void el.play().catch(() => {});
      }
    };
    apply();
    reduce.addEventListener('change', apply);
    return () => reduce.removeEventListener('change', apply);
  }, []);

  if (video) {
    return (
      <figure className="svc-media">
        <div className="svc-media__frame">
          {/* Poster sits behind the video. CSS hides the video under reduced motion, so the poster shows. */}
          <img className="svc-media__poster" src={video.poster} alt="" aria-hidden="true" />
          <video
            ref={ref}
            className="svc-media__video"
            src={video.src}
            poster={video.poster}
            width={video.width}
            height={video.height}
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden="true"
          />
        </div>
        <Credit kind="Video" credit={video.credit} creditUrl={video.creditUrl} license={video.license} />
      </figure>
    );
  }

  if (image) {
    return (
      <figure className="svc-media">
        <div className="svc-media__frame">
          <img src={image.src} alt={image.alt} width={image.width} height={image.height} />
        </div>
        <Credit kind="Photo" credit={image.credit} creditUrl={image.creditUrl} license={image.license} />
      </figure>
    );
  }

  return (
    <div className="svc-media" aria-hidden="true">
      <div className="svc-media__frame svc-media__frame--fallback">
        <span className="svc-media__label">{label}</span>
      </div>
    </div>
  );
}
