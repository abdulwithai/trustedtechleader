import Link from 'next/link';
import SplitLayout from '@/components/layout/SplitLayout';
import '@/styles/home-b.css';

const ARROW_PATH = 'M5 12h14M13 6l6 6-6 6';

export default function Founding() {
  return (
    <section className="hb-sec hb-dk hb-pad" aria-labelledby="founding-h">
      <div className="hb-inner">
        <SplitLayout
          ratio="even"
          head={
            <h2 id="founding-h" className="hb-h2">
              I&apos;m new. Here is a fair deal for that.
            </h2>
          }
        >
          <div className="hb-founding-col">
            <p className="hb-founding-p">
              TrustedTechLeader is new, so I have no marketing results or client testimonials to show you yet, and I will not make any up.
              Instead, my first 2 clients get a founding discount on their monthly plan. In return, I ask for two things: honest
              feedback, and your permission to share the results we get together.
            </p>
            <Link className="hb-lnk hb-founding-link" href="/work">
              See 2 sample projects
              <svg className="hb-arr" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d={ARROW_PATH} />
              </svg>
            </Link>
          </div>
        </SplitLayout>
      </div>
    </section>
  );
}
