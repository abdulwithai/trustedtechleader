import '@/styles/home-a.css';
import Button from '@/components/Button';
import { SITE } from '@/lib/site';
import { ArrowDown, ArrowRight, Check } from './a-icons';
import HeroScene from './a-HeroScene';

const PROOF = ['Month-to-month', 'You own everything', 'Done for you'];

export default function Hero() {
  return (
    <section id="top" aria-labelledby="hero-h" className="ha-root ha-hero">
      <div className="ha-hero-inner">
        <div className="ha-hero-head ha-rise">
          <p className="ha-kicker">
            <span className="ha-dash" aria-hidden="true" />
            <span>Done-for-you marketing for US small businesses</span>
          </p>
          <h1 id="hero-h" className="ha-h1">
            Marketing for your small business,{' '}
            <span className="ha-hl">
              <span className="ha-mark" aria-hidden="true" />
              <span className="ha-hl-text">done for you.</span>
            </span>
          </h1>
        </div>

        <div className="ha-hero-grid">
          <div className="ha-hero-copy ha-rise2">
            <p className="ha-hero-sub">
              TrustedTechLeader is a done-for-you marketing partner for US small businesses. We make your social content, run
              your ads, set up your CRM and automate your follow-ups. You talk straight to the people doing the work.
            </p>
            <div className="ha-hero-actions">
              <Button href={SITE.bookHref} className="ha-cta">
                {SITE.bookLabel}
                <ArrowRight size={18} />
              </Button>
              <Button href="#how" variant="secondary" className="ha-cta">
                See how it works
                <ArrowDown size={18} />
              </Button>
            </div>
            <ul className="ha-proof">
              {PROOF.map((item) => (
                <li key={item}>
                  <Check size={18} color="#2F4BFF" strokeWidth={2.6} className="ha-check" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="ha-hero-visual">
            <HeroScene />
          </div>
        </div>
      </div>
    </section>
  );
}
