import '@/styles/home-a.css';
import type { ReactNode } from 'react';

const ICON_PROPS = {
  width: 28,
  height: 28,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
  focusable: false as const,
};

function Bullet() {
  // Square bullet from the design (decorative).
  return <span aria-hidden="true" className="ha-bullet" />;
}

const SERVICES: {
  num: string;
  icon: ReactNode;
  title: string;
  lead: string;
  items: string[];
  note?: string;
}[] = [
  {
    num: '01',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
        <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
        <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
        <path d="M15.5 14.5v5l4-2.5z" />
      </svg>
    ),
    title: 'Social media content',
    lead: 'Steady posts that keep your business visible.',
    items: [
      'Captions, posts and carousels',
      'Short videos (Reels, TikToks, Shorts)',
      'Scheduled to Instagram, Facebook and TikTok',
      'You approve the content calendar before anything goes out',
    ],
  },
  {
    num: '02',
    icon: (
      <svg {...ICON_PROPS}>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="4.5" />
        <circle cx="12" cy="12" r="0.8" />
        <path d="M12 3.5V1.5M12 22.5v-2M3.5 12h-2M22.5 12h-2" />
      </svg>
    ),
    title: 'Paid ads',
    lead: 'Ads that reach local people searching for what you sell.',
    items: [
      'Meta and Google Search campaigns',
      'Keyword and audience research',
      'Monthly tuning',
      'A plain-English report',
    ],
    note: 'You pay ad spend directly to the ad platform. It is never part of my fee.',
  },
  {
    num: '03',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="2.5" y="4" width="5" height="16" rx="1.2" />
        <rect x="9.5" y="4" width="5" height="11" rx="1.2" />
        <rect x="16.5" y="4" width="5" height="7" rx="1.2" />
      </svg>
    ),
    title: 'CRM setup and management',
    lead: 'Every lead tracked, nothing slipping through.',
    items: [
      'Set up in GoHighLevel or HubSpot',
      'Sales pipelines that match how you work',
      'Lead routing, so new inquiries reach the right person',
      'Monthly cleanup',
    ],
    note: 'CRM software fees are paid directly by you.',
  },
  {
    num: '04',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="2.5" y="3" width="7" height="5" rx="1.2" />
        <rect x="14.5" y="9.5" width="7" height="5" rx="1.2" />
        <rect x="2.5" y="16" width="7" height="5" rx="1.2" />
        <path d="M9.5 5.5h3a2 2 0 0 1 2 2v2M14.5 12h-2.5a2 2 0 0 0-2 2v4.5" />
      </svg>
    ),
    title: 'Marketing automation',
    lead: 'Every inquiry gets a fast reply, even when you are busy.',
    items: ['Lead capture', 'Instant replies', 'Email and text follow-up', 'Review requests', 'Built in n8n, Make or Zapier'],
    note: 'Software fees are paid directly by you.',
  },
];

export default function ServicesSection() {
  return (
    <section id="services" aria-labelledby="services-h" className="ha-root ha-services">
      <div className="ha-services-inner">
        <h2 id="services-h" className="ha-services-h2">
          Services
        </h2>
        <div className="ha-svc-grid">
          {SERVICES.map((s) => (
            <article key={s.num} className="ha-card">
              <div className="ha-card-top">
                <span className="ha-icon-box">{s.icon}</span>
                <span aria-hidden="true" className="ha-num">
                  {s.num}
                </span>
              </div>
              <h3 className="ha-card-title">{s.title}</h3>
              <p className="ha-card-lead">{s.lead}</p>
              <ul className="ha-card-list">
                {s.items.map((item) => (
                  <li key={item}>
                    <Bullet />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              {s.note ? <p className="ha-card-note">{s.note}</p> : null}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
