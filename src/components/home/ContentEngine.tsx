'use client';

import '@/styles/home-a.css';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Tile from './a-ReelTile';
import { ArrowRight, Check } from './a-icons';
import {
  CE_GOES_OUT,
  CE_LEADS,
  CE_STEPS,
  CE_TILES,
  CE_WINNER_INDEX,
  WALL_COLUMNS,
  type CeStepId,
} from './a-data';
import { cssVars, delay } from './a-util';

const FLOW_ORDER: CeStepId[] = CE_STEPS.map((s) => s.id);

/** Vertical 9:16 ad clip (licensed stock, Mixkit) and its poster frame, shown in the Push step. */
const AD_VIDEO = { src: '/media/reels/ad-dental.mp4', poster: '/media/reels/ad-dental-poster.webp' };

const RESPONSE_BARS = [
  { name: 'Watched', top: { w: '92%', d: '1.70s' }, avg: { w: '48%', d: '1.80s' } },
  { name: 'Saved', top: { w: '84%', d: '1.82s' }, avg: { w: '40%', d: '1.92s' } },
  { name: 'Shared', top: { w: '88%', d: '1.94s' }, avg: { w: '36%', d: '2.04s' } },
];

/**
 * Dark "Post / Pick / Push / Leads" section. Steps rotate forever, every 3.8 seconds.
 * Picking a step jumps to it, and rotation continues from there with a fresh 3.8 second timer.
 * Picking the step that is already active restarts its timer and progress line.
 * Rotation pauses only while the document is hidden, and never runs under prefers-reduced-motion.
 */
export default function ContentEngine() {
  const [flow, setFlow] = useState<CeStepId>('post');
  const [tick, setTick] = useState(0);
  const [reduced, setReduced] = useState(false);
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

  const running = !reduced && !docHidden;

  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => {
      setFlow(FLOW_ORDER[(FLOW_ORDER.indexOf(flow) + 1) % FLOW_ORDER.length]);
    }, 3800);
    return () => window.clearTimeout(timer);
  }, [running, flow, tick]);

  const pickFlow = (step: CeStepId) => {
    setFlow(step);
    setTick((t) => t + 1);
  };

  const onStepKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = FLOW_ORDER.length - 1;
    let next: number;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        next = index === last ? 0 : index + 1;
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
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
    pickFlow(FLOW_ORDER[next]);
    tabRefs.current[next]?.focus();
  };

  const lineClass = (id: CeStepId) => {
    if (id !== flow) return 'ha-step-line';
    return reduced ? 'ha-step-line ha-on' : 'ha-step-line ha-run';
  };

  return (
    <section id="content-engine" aria-labelledby="ce-h" className="ha-root ha-dk ha-ce">
      <div className="ha-ce-wall" aria-hidden="true">
        <div className="ha-wall-v">
          <div className="ha-wall-in">
            {WALL_COLUMNS.map((col, ci) => (
              <div className="ha-wc" key={ci}>
                {[...col, ...col].map((t, ti) => (
                  <Tile key={ti} v={t.v} s={t.s} cap={t.cap} img={t.img} ac ts />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={running ? 'ha-ce-inner' : 'ha-ce-inner ha-is-paused'}>
        <div className="ha-ce-left">
          <p className="ha-kicker ha-kicker--light">
            <span className="ha-dash" aria-hidden="true" />
            <span>Content that turns into customers</span>
          </p>
          <h2 id="ce-h" className="ha-ce-h2">
            <span>Post often.</span>
            <span className="ha-coral">Find the winner.</span>
            <span>Put ads behind it.</span>
          </h2>
          <p className="ha-ce-lead">
            We make and post your content every week. Each month we pick the piece your audience responded to most, then turn
            it into a Meta ad, so your ad budget goes behind something already proven. Ad spend is paid by you, directly to
            Meta.
          </p>
          <div role="tablist" aria-label="How content turns into customers" aria-orientation="vertical" className="ha-steps">
            {CE_STEPS.map((step, i) => (
              <button
                key={step.id}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`ha-ce-tab-${step.id}`}
                aria-selected={flow === step.id}
                aria-controls="ha-ce-stage"
                tabIndex={flow === step.id ? 0 : -1}
                className="ha-step"
                onClick={() => pickFlow(step.id)}
                onKeyDown={(e) => onStepKeyDown(e, i)}
              >
                <span className="ha-step-num">{step.num}</span>
                <span className="ha-step-body">
                  <span className="ha-step-title">{step.title}</span>
                  <span className="ha-step-desc">{step.desc}</span>
                </span>
                <span
                  key={step.id === flow ? `run-${tick}` : 'idle'}
                  aria-hidden="true"
                  className={lineClass(step.id)}
                />
              </button>
            ))}
          </div>
        </div>

        <figure className="ha-stage-fig">
          <div id="ha-ce-stage" role="tabpanel" aria-labelledby={`ha-ce-tab-${flow}`} className="ha-stage">
            {flow === 'post' ? (
              <div className="ha-stack-fade ha-ce-fade">
                <div className="ha-head-row">
                  <p className="ha-muted13">This month’s content</p>
                  <span className="ha-chip-ok ha-ce-pop" style={delay('40ms')}>
                    <Check size={12} color="#2F4BFF" strokeWidth={3} />
                    Calendar approved by you
                  </span>
                </div>
                <div className="ha-post-body">
                  <div className="ha-grid3" aria-hidden="true">
                    {CE_TILES.map((t, i) => (
                      <Tile
                        key={i}
                        v={t.v}
                        s={t.s}
                        cap={t.cap}
                        img={t.img}
                        size="m"
                        className="ha-ce-pop"
                        style={delay(`${100 + i * 110}ms`)}
                      >
                        <span className="ha-chip ha-ce-pop" style={delay(`${460 + i * 110}ms`)}>
                          <Check size={12} strokeWidth={3} />
                          Posted
                        </span>
                      </Tile>
                    ))}
                  </div>
                  <div className="ha-side">
                    <p className="ha-side-label">Goes out to</p>
                    <ul className="ha-goes">
                      {CE_GOES_OUT.map((name, i) => (
                        <li key={name} className="ha-ce-pop" style={delay(`${0.85 + i * 0.12}s`)}>
                          <span>{name}</span>
                          <Check size={16} color="#FF7A59" strokeWidth={2.8} />
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ) : null}

            {flow === 'pick' ? (
              <div className="ha-stack-fade ha-ce-fade">
                <div className="ha-head-row">
                  <p className="ha-muted13">This month’s content</p>
                  <span className="ha-muted13">Watched · Saved · Shared</span>
                </div>
                <div className="ha-post-body">
                  <div className="ha-grid3" aria-hidden="true">
                    {CE_TILES.map((t, i) => (
                      <Tile
                        key={i}
                        v={t.v}
                        s={t.s}
                        cap={t.cap}
                        img={t.img}
                        size="m"
                        className={i === CE_WINNER_INDEX ? 'ha-win' : 'ha-dim'}
                      >
                        {i === CE_WINNER_INDEX ? (
                          <span className="ha-tag ha-ce-pop" style={delay('1.75s')}>
                            Top pick
                          </span>
                        ) : null}
                      </Tile>
                    ))}
                    <span className="ha-vf">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>
                  <div className="ha-side">
                    <p className="ha-side-label">How people responded</p>
                    {RESPONSE_BARS.map((group) => (
                      <div className="ha-bars-group" key={group.name}>
                        <span className="ha-bars-name">{group.name}</span>
                        <span className="ha-track" aria-hidden="true">
                          <span
                            className="ha-track-fill ha-ce-bar"
                            style={cssVars({ '--w': group.top.w, '--c': '#FF7A59', '--d': group.top.d })}
                          />
                        </span>
                        <span className="ha-track" aria-hidden="true">
                          <span
                            className="ha-track-fill ha-ce-bar"
                            style={cssVars({ '--w': group.avg.w, '--c': '#4A5690', '--d': group.avg.d })}
                          />
                        </span>
                      </div>
                    ))}
                    <p className="ha-legend ha-ce-pop" style={delay('2.1s')}>
                      <span>
                        <span className="ha-sq ha-sq-c" aria-hidden="true" />
                        Top pick
                      </span>
                      <span>
                        <span className="ha-sq ha-sq-a" aria-hidden="true" />
                        Average
                      </span>
                    </p>
                    <p className="ha-muted13">Illustrative example, not measured results</p>
                  </div>
                </div>
              </div>
            ) : null}

            {flow === 'push' ? (
              <div className="ha-stack-fade ha-ce-fade">
                <div className="ha-head-row">
                  <p className="ha-muted13">Your top pick, now running as a Meta ad</p>
                </div>
                <div className="ha-push-area" aria-hidden="true">
                  <span className="ha-rings">
                    <i className="ha-ring" style={delay('0.6s')} />
                    <i className="ha-ring" style={delay('1.5s')} />
                    <i className="ha-ring" style={delay('2.4s')} />
                  </span>
                  <div className="ha-phone ha-ce-rise">
                    <Tile
                      v="bp"
                      s="tl"
                      cap="Meet the team"
                      size="xl"
                      img={reduced ? AD_VIDEO.poster : undefined}
                      video={reduced ? undefined : AD_VIDEO}
                    >
                      <span className="ha-spon ha-ce-down" style={delay('0.5s')}>
                        <i />
                        <i />
                        <span>Sponsored</span>
                      </span>
                      <span className="ha-cta-bar ha-ce-up" style={delay('0.8s')}>
                        <span>Book now</span>
                        <ArrowRight size={14} strokeWidth={2.6} />
                      </span>
                    </Tile>
                  </div>
                </div>
                <div className="ha-runs-wrap">
                  <ul aria-label="Where the ad runs" className="ha-runs">
                    <li className="ha-ce-pop" style={delay('1.05s')}>
                      <span aria-hidden="true" />
                      Facebook
                    </li>
                    <li className="ha-ce-pop" style={delay('1.17s')}>
                      <span aria-hidden="true" />
                      Instagram
                    </li>
                  </ul>
                  <p className="ha-ad-spend ha-ce-pop" style={delay('1.35s')}>
                    Ad spend: paid by you, directly to Meta
                  </p>
                </div>
              </div>
            ) : null}

            {flow === 'leads' ? (
              <div className="ha-stack-fade ha-ce-fade">
                <div className="ha-head-row">
                  <p className="ha-muted13">In your CRM: GoHighLevel or HubSpot</p>
                </div>
                <div className="ha-pipe-card ha-ce-rise">
                  <ol aria-label="Pipeline stages" className="ha-pipe">
                    <li className="ha-pipe-stage">New lead</li>
                    <li aria-hidden="true" className="ha-pipe-arrow">
                      <ArrowRight size={14} color="#AEB6D3" strokeWidth={2.4} />
                    </li>
                    <li className="ha-pipe-stage">Instant reply sent</li>
                    <li aria-hidden="true" className="ha-pipe-arrow">
                      <ArrowRight size={14} color="#AEB6D3" strokeWidth={2.4} />
                    </li>
                    <li className="ha-pipe-stage">Booked</li>
                  </ol>
                  <ul aria-label="New leads" className="ha-leads">
                    {CE_LEADS.map((lead) => (
                      <li key={lead.av} className="ha-lead ha-ce-drop" style={delay(lead.drop)}>
                        <span aria-hidden="true" className={`ha-av ha-av-${lead.av}`} />
                        <span aria-hidden="true" className="ha-lead-text">
                          <span className="ha-lead-l1" style={cssVars({ '--w': lead.w1 })} />
                          <span className="ha-lead-l2" style={cssVars({ '--w': lead.w2 })} />
                        </span>
                        <span className="ha-sent ha-ce-pop" style={delay(lead.pop)}>
                          <Check size={12} color="#2F4BFF" strokeWidth={3} />
                          Instant reply sent
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="ha-reply ha-ce-rise" style={delay('2.05s')}>
                  <span className="ha-reply-t">Text and email reply, sent automatically</span>
                  <span aria-hidden="true" className="ha-reply-l" style={cssVars({ '--w': '92%' })} />
                  <span aria-hidden="true" className="ha-reply-l" style={cssVars({ '--w': '64%' })} />
                </div>
              </div>
            ) : null}
          </div>
        </figure>
      </div>
    </section>
  );
}
