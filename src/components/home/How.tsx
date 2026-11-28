import '@/styles/home-b.css';

const STEPS = [
  {
    title: 'Day 1: A 20-minute call.',
    body: 'Tell me about your business and what you need. I tell you honestly whether I can help.',
    square: 'hb-rail-sq',
    rail: 'hb-rail hb-rail--ext hb-draw hb-d1',
  },
  {
    title: 'Within 7 days: Your plan and first deliverables.',
    body: 'You get a plan and the first pieces of work. You approve them before anything goes live.',
    square: 'hb-rail-sq',
    rail: 'hb-rail hb-rail--ext hb-draw hb-d2',
  },
  {
    title: 'Every month: Delivery and a short report.',
    body: 'Your content, ads, CRM and follow-ups keep running. You get a short report on what was done.',
    square: 'hb-rail-sq hb-rail-sq--coral',
    rail: 'hb-rail hb-draw hb-d3',
  },
] as const;

export default function How() {
  return (
    <section id="how" className="hb-sec hb-pad" aria-labelledby="how-h">
      <div className="hb-inner hb-how-head">
        <h2 id="how-h" className="hb-h2">
          How it works
        </h2>
        <ol className="hb-list-reset hb-how-grid">
          {STEPS.map((s) => (
            <li key={s.title} className="hb-step">
              <div aria-hidden="true" className="hb-rail-row">
                <span className={s.square} />
                <span className={s.rail} />
              </div>
              <h3 className="hb-step-title">{s.title}</h3>
              <p className="hb-step-body">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
