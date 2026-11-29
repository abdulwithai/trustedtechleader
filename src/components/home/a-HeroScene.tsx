const HERO_SRC = '/media/service/google-business-profile/hero.webp';
const HERO_SRCSET = [
  '/media/hero/open-800.webp 800w',
  '/media/hero/open-1200.webp 1200w',
  `${HERO_SRC} 1600w`,
].join(', ');
// object-fit: cover crops the 3:2 photo into a taller box, so the rendered image is wider than the box itself.
const HERO_SIZES = '(min-width: 1010px) min(60vw, 860px), (min-width: 641px) 105vw, 150vw';

/* Sample data only: the photo is a real shop, the names, appointment and review are invented.
   Cards pop in once (CSS only, reduced-motion users see them static). The photo itself does not animate. */
export default function HeroScene() {
  return (
    <figure className="ha-scene">
      <div className="ha-scene-stage">
        <img
          className="ha-scene-img"
          src={HERO_SRC}
          srcSet={HERO_SRCSET}
          sizes={HERO_SIZES}
          alt="A 'Yes, we're open' sign hanging in a small shop"
          width={1600}
          height={1067}
          fetchPriority="high"
          decoding="async"
        />

        <div className="ha-scene-card ha-scene-card-a">
          <p className="ha-scene-tag">
            <span className="ha-scene-dot" aria-hidden="true" />
            <span>New lead</span>
          </p>
          <div className="ha-scene-row">
            <span className="ha-scene-av" aria-hidden="true">
              MG
            </span>
            <div className="ha-scene-body">
              <p className="ha-scene-strong">Maria G. · Roof inspection</p>
              <p className="ha-scene-muted">From your Instagram ad · just now</p>
            </div>
          </div>
        </div>

        <div className="ha-scene-card ha-scene-card-b">
          <p className="ha-scene-tag">
            <svg className="ha-scene-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2F4BFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" />
            </svg>
            <span>Instant reply sent</span>
          </p>
          <p className="ha-scene-bubble">Hi Maria, thanks for reaching out! Want to book a free inspection?</p>
        </div>

        <div className="ha-scene-card ha-scene-card-c">
          <p className="ha-scene-tag">
            <svg className="ha-scene-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2F4BFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4.5" width="18" height="16" rx="2.5" />
              <path d="M3 9.5h18M8 3v3M16 3v3" />
            </svg>
            <span>Call booked</span>
          </p>
          <p className="ha-scene-strong">Tue, 2:00 PM</p>
          <p className="ha-scene-muted">Free roof inspection</p>
        </div>

        <div className="ha-scene-card ha-scene-card-d">
          <p className="ha-scene-tag">
            <span className="ha-scene-stars" aria-hidden="true">
              ★★★★★
            </span>
            <span>New 5-star review</span>
          </p>
          <p className="ha-scene-quote">“Fast, friendly and fair.”</p>
          <p className="ha-scene-muted">Dan P.</p>
        </div>
      </div>

      <figcaption className="ha-scene-cap">
        Sample names and messages for illustration.
      </figcaption>
    </figure>
  );
}
