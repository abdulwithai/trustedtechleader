import '@/styles/home-b.css';

// The design's first item ("Do I need to film anything?") has only a [CONFIRM] placeholder as its answer,
// so it is left out until the real answer is supplied.
const FAQS = [
  {
    q: 'Which platforms do you post to?',
    a: 'Instagram, Facebook and TikTok. Short videos are made for Reels, TikTok and Shorts. You approve the content calendar first.',
  },
  {
    q: 'Which ad platforms do you run?',
    a: 'Meta and Google Search. Growth includes one of them. Full-Stack includes both. You pay the ad spend directly.',
  },
  {
    q: 'Which CRM do you use?',
    a: 'GoHighLevel or HubSpot. It runs in your account, and you pay the software fees directly.',
  },
  {
    q: 'How fast can we start?',
    a: 'You get your plan and first deliverables within 7 days of kickoff. You approve them before anything goes live.',
  },
  {
    q: 'Is there a contract?',
    a: 'Monthly plans are month-to-month. Stop with 30 days’ notice. One-time projects are paid 50% upfront and 50% on delivery.',
  },
  {
    q: 'Where are you based, and what time zone do you work in?',
    a: 'I work remotely. Calls are held in US Eastern mornings and early afternoons.',
  },
  {
    q: 'How does payment work?',
    a: 'Ad spend and software fees go directly from you to the platforms. Projects are 50% upfront and 50% on delivery.',
  },
] as const;

export default function HomeFaq() {
  return (
    <section id="faq" className="hb-sec hb-pad" aria-labelledby="faq-h">
      <div className="hb-inner hb-faq-wrap">
        <h2 id="faq-h" className="hb-h2 hb-faq-title">
          FAQ
        </h2>
        <div className="hb-faq-list">
          {FAQS.map((f) => (
            <details key={f.q} className="hb-item">
              <summary className="hb-sum">
                <span className="hb-fq-q">{f.q}</span>
                <span className="hb-fq-box" aria-hidden="true">
                  <span className="hb-fq-h" />
                  <span className="hb-fq-v" />
                </span>
              </summary>
              <p className="hb-fq-a">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
