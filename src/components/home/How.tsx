import Button from '@/components/Button';
import { SITE } from '@/lib/site';
import '@/styles/home-b.css';

const STEPS = [
  {
    when: 'Day 1',
    title: 'A 20-minute call',
    body: 'Tell us about your business and what you need. We tell you honestly whether we can help.',
    coral: false,
  },
  {
    when: 'Within 7 days',
    title: 'Your plan and first deliverables',
    body: 'You get a plan and the first pieces of work. You approve them before anything goes live.',
    coral: false,
  },
  {
    when: 'Every month',
    title: 'Delivery and a short report',
    body: 'Your content, ads, CRM and follow-ups keep running. You get a short report on what was done.',
    coral: true,
  },
] as const;

export default function How() {
  return (
    <section id="how" className="hb-sec hb-pad" aria-labelledby="how-h">
      <div className="hb-inner hb-how-head">
        <div className="hb-how-intro">
          <p className="hb-eyebrow">
            <span aria-hidden="true" className="hb-bar" />
            <span>Three steps</span>
          </p>
          <h2 id="how-h" className="hb-h2">
            How it works
          </h2>
          <p className="hb-sub">From the first call to work running every month. No long setup, no surprises.</p>
        </div>
        <ol className="hb-list-reset hb-how-grid">
          {STEPS.map((s, i) => {
            const n = i + 1;
            const last = i === STEPS.length - 1;
            return (
              <li key={s.title} className={s.coral ? 'hb-step hb-step--coral' : 'hb-step'}>
                <div aria-hidden="true" className="hb-step-track">
                  <span className={s.coral ? 'hb-rail-sq hb-rail-sq--coral' : 'hb-rail-sq'} />
                  {last ? (
                    <span className="hb-rail hb-rail--stub hb-draw hb-d3" />
                  ) : (
                    <span className={`hb-rail hb-draw hb-d${n}`} />
                  )}
                </div>
                <div className="hb-step-card">
                  <div className="hb-step-head">
                    <p className="hb-step-when">{s.when}</p>
                    <span aria-hidden="true" className="hb-step-num">
                      {String(n).padStart(2, '0')}
                    </span>
                  </div>
                  <h3 className="hb-step-title">{s.title}</h3>
                  <p className="hb-step-body">{s.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="hb-how-cta">
          <Button href={SITE.bookHref}>{SITE.bookLabel}</Button>
          <p className="hb-how-note">Month-to-month. No long contracts.</p>
        </div>
      </div>
    </section>
  );
}
