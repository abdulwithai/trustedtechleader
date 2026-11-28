'use client';

import { useState, type ReactNode } from 'react';
import { SITE } from '@/lib/site';
import '@/styles/home-b.css';

type Mode = 'founding' | 'regular';

type Tier = {
  name: string;
  for: string;
  founding: number;
  regular: number;
  badge?: string;
  dark?: boolean;
  items: ReactNode[];
};

const TIERS: Tier[] = [
  {
    name: 'Social',
    for: 'For: Businesses that want to show up online and nothing more yet.',
    founding: 550,
    regular: 750,
    items: ['12 posts or carousels', '8 short videos', 'Approved content calendar', 'Scheduling', 'Monthly report'],
  },
  {
    name: 'Growth',
    for: 'For: Businesses that want content plus a steady flow of new leads.',
    founding: 1000,
    regular: 1400,
    badge: 'Recommended',
    dark: true,
    items: [
      'Everything in Social',
      <>
        <strong>One</strong> ad platform: Meta <strong>or</strong> Google Search
      </>,
      'CRM upkeep',
      'Up to 2 automations per month',
      '30-minute monthly review call',
    ],
  },
  {
    name: 'Full-Stack',
    for: 'For: Businesses that want more content, both ad platforms and closer support.',
    founding: 1600,
    regular: 2200,
    items: [
      '16 posts and 12 short videos',
      <>
        <strong>Both</strong> Meta and Google ads
      </>,
      'CRM management',
      'Up to 4 automations per month',
      'Twice-monthly check-ins',
    ],
  },
];

type Starter = {
  name: string;
  founding: number;
  regular: number;
  body: ReactNode;
  extra?: ReactNode;
  list?: string[];
};

const STARTERS: Starter[] = [
  {
    name: 'Content Starter Pack',
    founding: 350,
    regular: 450,
    body: <p className="hb-starter-p">One month of planned content: 12 posts and 4 short videos.</p>,
  },
  {
    name: 'Ads Launch',
    founding: 350,
    regular: 500,
    body: <p className="hb-starter-p">One campaign set up and tuned for two weeks.</p>,
    extra: <p className="hb-starter-small">Ad spend is not included. You pay the ad platform directly.</p>,
  },
  {
    name: 'CRM & Automation Setup',
    founding: 400,
    regular: 600,
    body: null,
    list: ['Pipeline', 'Instant replies', 'Follow-up sequence'],
  },
];

const CHECK = 'M5 12.5l4.5 4.5L19 7.5';

function Check({ color }: { color: string }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={CHECK} />
    </svg>
  );
}

function Arrow({ size = 18 }: { size?: number }) {
  return (
    <svg className="hb-arr" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

const fmt = (n: number) => `$${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

export default function Pricing() {
  const [mode, setMode] = useState<Mode>('founding');
  const founding = mode === 'founding';

  return (
    <section id="pricing" className="hb-sec hb-pricing hb-pad" aria-labelledby="pricing-h">
      <div className="hb-inner hb-pricing-col">
        <div className="hb-pricing-top">
          <div className="hb-pricing-intro">
            <h2 id="pricing-h" className="hb-h2">
              Simple monthly pricing
            </h2>
            <p className="hb-sub">Founding prices are for my first 2 clients.</p>
          </div>
          <div className="hb-seg-group" role="group" aria-label="Pricing">
            <button type="button" className="hb-seg" aria-pressed={founding} onClick={() => setMode('founding')}>
              Founding price
            </button>
            <button type="button" className="hb-seg" aria-pressed={!founding} onClick={() => setMode('regular')}>
              Regular price
            </button>
          </div>
          <p className="hb-visually-hidden" role="status">
            {founding ? 'Showing founding prices' : 'Showing regular prices'}
          </p>
        </div>

        <div className="hb-pricing-grid">
          {TIERS.map((t) => (
            <article key={t.name} className={`hb-card hb-tier${t.dark ? ' hb-tier--dark' : ''}`}>
              <div className="hb-tier-head">
                <div className="hb-tier-top">
                  <h3 className="hb-tier-title">{t.name}</h3>
                  {t.badge ? <span className="hb-badge">{t.badge}</span> : null}
                </div>
                <p className="hb-tier-for">{t.for}</p>
              </div>
              <div className="hb-price-box">
                <span className="hb-price-fade hb-fadein" key={mode}>
                  <span className="hb-price-label">{founding ? 'Founding price' : 'Regular price'}</span>
                  <span className="hb-price-amt">
                    {fmt(founding ? t.founding : t.regular)}
                    <span className="hb-price-unit">/month</span>
                  </span>
                  <span className="hb-price-note">
                    {founding ? `Regular ${fmt(t.regular)}/month` : `Founding ${fmt(t.founding)}/month`}
                  </span>
                </span>
              </div>
              <ul className="hb-check-list">
                {t.items.map((item, i) => (
                  <li key={i}>
                    <Check color={t.dark ? '#FF7A59' : '#2F4BFF'} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <div className="hb-strip">
          <p className="hb-eyebrow">
            <span aria-hidden="true" className="hb-bar" />
            <span>Ad platforms at a glance</span>
          </p>
          <p className="hb-strip-text">
            Growth includes one ad platform, your choice of Meta or Google Search. Full-Stack includes both.
          </p>
        </div>

        <div className="hb-compare">
          <h3 className="hb-compare-title">
            <span aria-hidden="true" className="hb-bar" />
            <span>Compare plans</span>
          </h3>
          <div className="hb-table-wrap" tabIndex={0} role="region" aria-label="Plan comparison">
            <table className="hb-tbl" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">
                    <span className="hb-visually-hidden">Feature</span>
                  </th>
                  <th role="columnheader" scope="col">Social</th>
                  <th role="columnheader" scope="col" className="hb-col-dark">
                    Growth <span className="hb-rec">(Recommended)</span>
                  </th>
                  <th role="columnheader" scope="col">Full-Stack</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr role="row">
                  <th role="rowheader" scope="row">Founding / regular price</th>
                  <td role="cell">$550 / $750</td>
                  <td role="cell" className="hb-col-hi hb-b">$1,000 / $1,400</td>
                  <td role="cell">$1,600 / $2,200</td>
                </tr>
                <tr role="row">
                  <th role="rowheader" scope="row">Posts or carousels</th>
                  <td role="cell">12</td>
                  <td role="cell" className="hb-col-hi">12</td>
                  <td role="cell">16</td>
                </tr>
                <tr role="row">
                  <th role="rowheader" scope="row">Short videos</th>
                  <td role="cell">8</td>
                  <td role="cell" className="hb-col-hi">8</td>
                  <td role="cell">12</td>
                </tr>
                <tr role="row">
                  <th role="rowheader" scope="row">Ad platforms</th>
                  <td role="cell">None</td>
                  <td role="cell" className="hb-col-hi hb-b">One (Meta or Google Search)</td>
                  <td role="cell" className="hb-b">Both (Meta and Google)</td>
                </tr>
                <tr role="row">
                  <th role="rowheader" scope="row">CRM</th>
                  <td role="cell" className="hb-muted">Not included</td>
                  <td role="cell" className="hb-col-hi">Upkeep</td>
                  <td role="cell">Management</td>
                </tr>
                <tr role="row">
                  <th role="rowheader" scope="row">Automations per month</th>
                  <td role="cell" className="hb-muted">Not included</td>
                  <td role="cell" className="hb-col-hi">Up to 2</td>
                  <td role="cell">Up to 4</td>
                </tr>
                <tr role="row">
                  <th role="rowheader" scope="row">Check-ins</th>
                  <td role="cell" className="hb-muted">Not included</td>
                  <td role="cell" className="hb-col-hi">30-min monthly review call</td>
                  <td role="cell">Twice-monthly</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="hb-starter-block">
          <div className="hb-starter-head">
            <h3 className="hb-starter-title">Just need one thing done?</h3>
            <p className="hb-sub">One-time projects, with the same founding prices.</p>
          </div>
          <div className="hb-starter-grid">
            {STARTERS.map((s) => (
              <article key={s.name} className="hb-card hb-starter">
                <h4 className="hb-starter-name">{s.name}</h4>
                <span className="hb-price-fade hb-fadein" key={mode}>
                  <span className="hb-starter-price">
                    <span className="hb-starter-label">{founding ? 'Founding' : 'Regular'}</span>
                    <span className="hb-starter-amt">{fmt(founding ? s.founding : s.regular)}</span>
                    <span className="hb-starter-reg">{founding ? `Regular ${fmt(s.regular)}` : `Founding ${fmt(s.founding)}`}</span>
                  </span>
                </span>
                {s.body}
                {s.list ? (
                  <ul className="hb-starter-list">
                    {s.list.map((item) => (
                      <li key={item}>
                        <span aria-hidden="true" className="hb-sq" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {s.extra}
              </article>
            ))}
          </div>
        </div>

        <ul className="hb-terms">
          <li>
            <span aria-hidden="true" className="hb-dash" />
            <span>
              <strong>Month-to-month.</strong> Monthly plans need 30 days&apos; notice to stop. No long contracts.
            </span>
          </li>
          <li>
            <span aria-hidden="true" className="hb-dash" />
            <span>
              <strong>Ad spend and software fees</strong> are paid directly by you, not through me.
            </span>
          </li>
          <li>
            <span aria-hidden="true" className="hb-dash" />
            <span>
              <strong>Projects:</strong> 50% upfront, 50% on delivery.
            </span>
          </li>
        </ul>

        <div className="hb-cta-row">
          <a className="hb-btn" href={SITE.bookHref} target="_blank" rel="noopener noreferrer">
            {SITE.bookLabel}
            <Arrow />
            <span className="hb-visually-hidden"> (opens in a new tab)</span>
          </a>
        </div>
      </div>
    </section>
  );
}
