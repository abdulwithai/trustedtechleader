import '@/styles/home-b.css';
import FaqSplit from '@/components/layout/FaqSplit';
import type { FAQItem } from '@/components/FAQ';

// The design's first item ("Do I need to film anything?") has only a [CONFIRM] placeholder as its answer,
// so it is left out until the real answer is supplied.
export const FAQS: FAQItem[] = [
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
    a: 'GoHighLevel or HubSpot, or the CRM you already have if it can do the job. It runs in your account, and you pay the software fees directly.',
  },
  {
    q: 'How fast can we start?',
    a: 'You get your plan and first deliverables within 7 days of kickoff. You approve them before anything goes live.',
  },
  {
    q: 'Is there a contract?',
    a: 'Monthly plans are month-to-month. Stop with 30 days’ notice.',
  },
  {
    q: 'Where are you based, and what time zone do you work in?',
    a: 'We work remotely with small businesses across the United States. We keep US Eastern mornings and early afternoons open for calls.',
  },
  {
    q: 'How does payment work?',
    a: 'Ad spend and software fees go directly from you to the platforms. Payment terms for one-time projects are set out in your quote.',
  },
];

export default function HomeFaq() {
  return (
    <section id="faq" className="hb-sec hb-pad" aria-labelledby="faq-h">
      <div className="hb-inner">
        <FaqSplit title="FAQ" titleId="faq-h" items={FAQS} />
      </div>
    </section>
  );
}
