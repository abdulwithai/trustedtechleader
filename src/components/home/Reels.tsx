import '@/styles/home-a.css';
import Tile from './a-ReelTile';
import { REEL_TILES, REEL_TILT } from './a-data';
import { cssVars } from './a-util';

// The reels are CSS-drawn placeholder tiles (the design's own illustration art), not video.
// Each card is listed twice so the track loops seamlessly.
const CARDS = [...REEL_TILES, ...REEL_TILES];
// Second copy is only for the seamless loop; reduced motion hides it (home-a.css).
const DUP_FROM = REEL_TILES.length;

export default function Reels() {
  return (
    <section id="reels" aria-labelledby="reels-h" className="ha-root ha-reels">
      <div className="ha-reels-head">
        <div className="ha-reels-intro">
          <p className="ha-kicker ha-kicker--sm">
            <span className="ha-dash" aria-hidden="true" />
            Fresh from the feed
          </p>
          <h2 id="reels-h" className="ha-reels-h2">
            Short videos, made and posted <span className="ha-coral">every week.</span>
          </h2>
        </div>
        <p className="ha-reels-note">Sample reels for illustration. Your own videos play here.</p>
      </div>
      <div aria-hidden="true" className="ha-rl-wrap">
        <div className="ha-rl-track">
          {CARDS.map((tile, i) => (
            <div
              key={i}
              className={i >= DUP_FROM ? 'ha-reel ha-reel-dup' : 'ha-reel'}
              style={cssVars({ '--r': `${REEL_TILT[i % REEL_TILT.length]}deg` })}
            >
              <Tile v={tile.v} s={tile.s} cap={tile.cap} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
