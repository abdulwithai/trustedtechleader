'use client';

import { useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import { Doc } from './a-icons';
import { HERO_TABS, type HeroTab } from './a-data';
import { cssVars, delay } from './a-util';

const LABELS: Record<HeroTab, string> = {
  content: 'Content',
  ads: 'Ads',
  crm: 'CRM',
  automation: 'Automation',
};

const CONTENT_CARDS = [
  { kind: 'post', name: 'Post' },
  { kind: 'reel', name: 'Reel' },
  { kind: 'carousel', name: 'Carousel' },
  { kind: 'post', name: 'Post' },
  { kind: 'reel', name: 'Reel' },
  { kind: 'carousel', name: 'Carousel' },
] as const;

const META_BARS = [
  { w: '82%', c: '#2F4BFF', dl: '0s' },
  { w: '60%', c: '#5D74FF', dl: '0.4s' },
  { w: '44%', c: '#FF7A59', dl: '0.8s' },
];
const GOOGLE_BARS = [
  { w: '70%', c: '#2F4BFF', dl: '0.2s' },
  { w: '88%', c: '#5D74FF', dl: '0.6s' },
  { w: '52%', c: '#FF7A59', dl: '1s' },
];

const CRM_COLUMNS = [
  { name: 'New lead', blocks: ['dash', 'block', 'block'] },
  { name: 'Contacted', blocks: ['dash', 'block'] },
  { name: 'Booked', blocks: ['dash', 'block', 'block'] },
  { name: 'Won', blocks: ['dash'] },
] as const;

const AUTOMATION_STEPS = ['Form filled', 'Instant reply', 'Email/text follow-up', 'Review request'];

function ContentPanel() {
  return (
    <>
      <p className="ha-cap-line">
        <span className="ha-blink-dot ha-blink" aria-hidden="true" />
        <span>Instagram · Facebook · TikTok</span>
      </p>
      <div className="ha-cards">
        {CONTENT_CARDS.map((card, i) => (
          <div key={i} className="ha-tcard ha-pop" style={delay(`${i * 90}ms`)}>
            {card.kind === 'carousel' ? (
              <span className="ha-tcard-img ha-car" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            ) : (
              <span className="ha-tcard-img" aria-hidden="true">
                {card.kind === 'reel' ? <span className="ha-play" /> : null}
              </span>
            )}
            <div className="ha-tcard-foot">
              <span className="ha-tcard-name">{card.name}</span>
              <span className="ha-badge">Scheduled</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function AdsPanel() {
  return (
    <div className="ha-stack-sm">
      <div className="ha-adcard ha-pop" style={delay('0ms')}>
        <div className="ha-adhead">
          <span className="ha-adname">Meta</span>
          <span className="ha-badge">Tuned monthly</span>
        </div>
        <div className="ha-bars" aria-hidden="true">
          {META_BARS.map((b) => (
            <span key={b.c} className="ha-bar">
              <span className="ha-bar-fill ha-grow" style={cssVars({ '--w': b.w, '--c': b.c, '--d': b.dl })} />
            </span>
          ))}
        </div>
      </div>
      <div className="ha-adcard ha-pop" style={delay('120ms')}>
        <div className="ha-adhead">
          <span className="ha-adname">Google Search</span>
          <span className="ha-badge">Tuned monthly</span>
        </div>
        <div className="ha-bars" aria-hidden="true">
          {GOOGLE_BARS.map((b) => (
            <span key={b.c} className="ha-bar">
              <span className="ha-bar-fill ha-grow" style={cssVars({ '--w': b.w, '--c': b.c, '--d': b.dl })} />
            </span>
          ))}
        </div>
      </div>
      <div className="ha-report ha-pop" style={delay('240ms')}>
        <Doc size={22} />
        <span className="ha-report-title">Plain-English report</span>
        <span className="ha-report-lines" aria-hidden="true">
          <span className="ha-report-line" style={cssVars({ '--w': '90%' })} />
          <span className="ha-report-line" style={cssVars({ '--w': '64%' })} />
        </span>
      </div>
    </div>
  );
}

function CrmPanel() {
  return (
    <>
      <p className="ha-sub">GoHighLevel or HubSpot</p>
      <div className="ha-crm-wrap">
        <div className="ha-crm-board">
          {CRM_COLUMNS.map((col) => (
            <div key={col.name} className="ha-crm-col">
              <span className="ha-crm-l">{col.name}</span>
              {col.blocks.map((b, i) => (
                <span key={i} className={b === 'dash' ? 'ha-crm-dash' : 'ha-crm-block'} aria-hidden="true" />
              ))}
            </div>
          ))}
        </div>
        <span className="ha-crm-move" aria-hidden="true">
          <span />
          <span />
        </span>
      </div>
    </>
  );
}

function AutomationPanel() {
  return (
    <>
      <p className="ha-sub">n8n · Make · Zapier</p>
      <div className="ha-auto-wrap">
        <span className="ha-auto-line" aria-hidden="true">
          <span className="ha-auto-dot ha-dot-travel" />
        </span>
        <ol className="ha-auto-list">
          {AUTOMATION_STEPS.map((step, i) => (
            <li key={step} className="ha-auto-item">
              <span className="ha-auto-led" aria-hidden="true">
                <span className="ha-lit" style={delay(`${i * 0.8}s`)} />
              </span>
              <span className="ha-auto-step">{step}</span>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

const PANELS: Record<HeroTab, () => JSX.Element> = {
  content: ContentPanel,
  ads: AdsPanel,
  crm: CrmPanel,
  automation: AutomationPanel,
};

/**
 * Tabbed illustration. Rotates every 4 seconds.
 * Picking a tab pauses rotation; the Pause/Play control (hidden under reduced motion) resumes it.
 * Rotation also pauses while hovered, while focus is inside, and while the document is hidden.
 */
export default function HeroConsole() {
  const [tab, setTab] = useState<HeroTab>('content');
  const [reduced, setReduced] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [docHidden, setDocHidden] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    let reduce = false;
    try {
      reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reduce = false;
    }
    if (reduce) setReduced(true);
  }, []);

  useEffect(() => {
    const sync = () => setDocHidden(document.hidden);
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  const running = !reduced && !userPaused && !hovered && !focused && !docHidden;

  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => {
      setTab(HERO_TABS[(HERO_TABS.indexOf(tab) + 1) % HERO_TABS.length]);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [running, tab]);

  const pick = (next: HeroTab) => {
    setUserPaused(true);
    setTab(next);
  };

  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = HERO_TABS.length - 1;
    let next: number;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = index === last ? 0 : index + 1;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = index === 0 ? last : index - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    e.preventDefault();
    pick(HERO_TABS[next]);
    tabRefs.current[next]?.focus();
  };

  const Panel = PANELS[tab];

  return (
    <figure
      className={running ? 'ha-console' : 'ha-console ha-is-paused'}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <div role="tablist" aria-label="Illustration of what I set up for you" className="ha-tablist">
        {HERO_TABS.map((t, i) => (
          <button
            key={t}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`ha-tab-${t}`}
            aria-selected={tab === t}
            aria-controls="ha-console-panel"
            tabIndex={tab === t ? 0 : -1}
            className="ha-tab"
            onClick={() => pick(t)}
            onKeyDown={(e) => onTabKeyDown(e, i)}
          >
            {LABELS[t]}
          </button>
        ))}
      </div>

      <div id="ha-console-panel" role="tabpanel" aria-labelledby={`ha-tab-${tab}`} className="ha-panel">
        {reduced || userPaused ? null : <span key={`bar-${tab}`} className="ha-autobar" aria-hidden="true" />}
        <div key={`panel-${tab}`} className="ha-stack ha-fade">
          <Panel />
        </div>
      </div>
      {reduced ? null : (
        <div className="ha-console-ctl">
          <button type="button" className="ha-pause" onClick={() => setUserPaused((p) => !p)}>
            {userPaused ? 'Play' : 'Pause'}
          </button>
        </div>
      )}
      <figcaption className="ha-console-cap">Illustration of what I set up for you</figcaption>
    </figure>
  );
}
