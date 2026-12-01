import '@/styles/home-b.css';
import SplitLayout from '@/components/layout/SplitLayout';

const REASONS = [
  {
    title: 'You talk to the person doing the work.',
    body: 'No account managers, no hand-offs. The person who makes your content, ads and automations is the person on your call.',
  },
  {
    title: 'Everything runs in your accounts.',
    body: 'Your social profiles, ad accounts, CRM and data stay yours. If we stop working together, you keep it all.',
  },
  {
    title: 'A few things, done every month.',
    body: 'I do not pile on extras. You get a clear list of deliverables and a short report so you can see what happened.',
  },
] as const;

export default function Why() {
  return (
    <section className="hb-sec hb-dk hb-pad" aria-labelledby="why-h">
      <div className="hb-inner">
        <SplitLayout
          head={
            <h2 id="why-h" className="hb-h2">
              Why work with a founder
            </h2>
          }
        >
          <ol className="hb-list-reset hb-why-list" data-reveal-group="">
            {REASONS.map((r, i) => (
              <li key={r.title} className="hb-why-item">
                <span aria-hidden="true" className="hb-why-num">
                  {i + 1}
                </span>
                <div className="hb-why-text">
                  <h3 className="hb-why-title">{r.title}</h3>
                  <p className="hb-why-body">{r.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </SplitLayout>
      </div>
    </section>
  );
}
