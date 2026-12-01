import Link from 'next/link';
import SplitLayout from '@/components/layout/SplitLayout';
import '@/styles/home-b.css';

export default function Founding() {
  return (
    <section className="hb-sec hb-dk hb-pad" aria-labelledby="founding-h">
      <div className="hb-inner">
        <SplitLayout
          ratio="even"
          head={
            <h2 id="founding-h" className="hb-h2">
              We&apos;re new. Here is a fair deal for that.
            </h2>
          }
        >
          <div className="hb-founding-col">
            <p className="hb-founding-p">
              TrustedTechLeader is new, so we have no marketing results or client testimonials to show you yet, and we will not make any up.
              Instead, our first 2 clients get a founding discount on their monthly plan. In return, we ask for two things: honest
              feedback, and your permission to share the results we get together.
            </p>
            <Link className="hb-founding-link" href="/case-studies/">
              See our past builds
            </Link>
          </div>
        </SplitLayout>
      </div>
    </section>
  );
}
