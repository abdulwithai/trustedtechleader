import Link from 'next/link';
import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import '@/styles/case-studies.css';
import { SITE } from '@/lib/site';

export const metadata: Metadata = {
  "title": {
    "absolute": "AI social carousel pipeline | TrustedTechLeader"
  },
  "description": "Turns a short topic into researched copy, branded carousel slides and a PDF, with a review dashboard and weekly planner before publishing.",
  "alternates": {
    "canonical": "/case-studies/ai-social-carousel-content-pipeline/"
  },
  "openGraph": {
    "type": "article",
    "siteName": "TrustedTechLeader",
    "title": "AI social carousel pipeline | TrustedTechLeader",
    "description": "Turns a short topic into researched copy, branded carousel slides and a PDF, with a review dashboard and weekly planner before publishing.",
    "url": "https://trustedtechleader.com/case-studies/ai-social-carousel-content-pipeline/",
    "locale": "en_US",
    "images": [
      {
        "url": "https://trustedtechleader.com/assets/img/og-default.png",
        "width": 1200,
        "height": 630,
        "alt": "TrustedTechLeader"
      }
    ]
  },
  "twitter": {
    "card": "summary_large_image",
    "title": "AI social carousel pipeline | TrustedTechLeader",
    "description": "Turns a short topic into researched copy, branded carousel slides and a PDF, with a review dashboard and weekly planner before publishing.",
    "images": [
      {
        "url": "https://trustedtechleader.com/assets/img/og-default.png",
        "alt": "TrustedTechLeader"
      }
    ]
  }
};

export default function Page() {
  return (
    <PageShell className="cs-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: "{\"@context\":\"https://schema.org\",\"@type\":\"Article\",\"headline\":\"AI social carousel pipeline with approval dashboard\",\"description\":\"Turns a short topic into researched copy, branded carousel slides and a PDF, with a review dashboard and weekly planner before publishing.\",\"datePublished\":\"2026-10-25\",\"dateModified\":\"2026-11-29\",\"image\":\"https://trustedtechleader.com/case-studies/ai-social-carousel-content-pipeline/screen-1-review.jpg\",\"articleSection\":\"AI & automation\",\"url\":\"https://trustedtechleader.com/case-studies/ai-social-carousel-content-pipeline/\",\"mainEntityOfPage\":\"https://trustedtechleader.com/case-studies/ai-social-carousel-content-pipeline/\",\"author\":{\"@type\":\"Person\",\"@id\":\"https://trustedtechleader.com/about/#person\",\"name\":\"Abdul Rahman\",\"url\":\"https://trustedtechleader.com/about/\"},\"publisher\":{\"@type\":\"Organization\",\"@id\":\"https://trustedtechleader.com/#organization\",\"name\":\"TrustedTechLeader\",\"url\":\"https://trustedtechleader.com\"}}" }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: "{\"@context\":\"https://schema.org\",\"@type\":\"BreadcrumbList\",\"itemListElement\":[{\"@type\":\"ListItem\",\"position\":1,\"name\":\"Home\",\"item\":\"https://trustedtechleader.com/\"},{\"@type\":\"ListItem\",\"position\":2,\"name\":\"Past builds\",\"item\":\"https://trustedtechleader.com/case-studies/\"},{\"@type\":\"ListItem\",\"position\":3,\"name\":\"AI social carousel pipeline with approval dashboard\",\"item\":\"https://trustedtechleader.com/case-studies/ai-social-carousel-content-pipeline/\"}]}" }} />
      <nav className="container cs-crumbs" aria-label="Breadcrumb">
      <ol>
      <li><Link href="/">Home</Link></li>
      <li><Link href="/case-studies/">Past builds</Link></li>
      <li><span aria-current="page">AI social carousel pipeline with approval dashboard</span></li>
      </ol>
      </nav>
      <section className="container cs-hero" aria-labelledby="cs-title">
      <p className="eyebrow cs-cat" data-category="ai-automation">Past build · AI &amp; automation</p>
      <h1 id="cs-title" className="h1-md">AI social carousel pipeline with approval dashboard</h1>
      <p className="lead">Turns a short topic into researched copy, branded carousel slides and a PDF, with a review dashboard and weekly planner before publishing.</p>
      <dl className="cs-meta">
      <div><dt>Sector</dt><dd>Marketing and content creation</dd></div>
      <div><dt>Category</dt><dd>AI &amp; automation</dd></div>
      <div><dt>Maturity</dt><dd>Working prototype; pipeline publish adapters are mocks, while the dashboard and LLM copy generation are implemented and one real text and image publish path exists</dd></div>
      </dl>
      </section>
      <section className="container cs-glance" aria-labelledby="glance-title">
      <h2 id="glance-title" className="cs-glance__title">At a glance</h2>
      <dl className="grid grid-hairline">
      <div className="cell"><dt>Who it's for</dt><dd>Solo creators and small marketing teams who publish carousel content regularly.</dd></div>
      <div className="cell"><dt>Core stack</dt><dd>Node.js, Express, PostgreSQL, Playwright</dd></div>
      <div className="cell cs-glance__uvp"><dt>What sets it apart</dt><dd>One flow from a short topic to reviewed, branded carousel assets, with a graceful fallback and a weekly planning layer.</dd></div>
      <div className="cell"><dt>On this page</dt><dd>
      <ul className="cs-toc">
      <li><a href="#challenge">Challenge</a></li>
      <li><a href="#solution">Solution</a></li>
      <li><a href="#features">Key features</a></li>
      <li><a href="#architecture">Architecture</a></li>
      <li><a href="#implementation">Implementation</a></li>
      <li><a href="#stack">Technology stack</a></li>
      <li><a href="#value">Business value</a></li>
      </ul>
      </dd></div>
      </dl>
      </section>
      <section className="container cs-showcase" aria-labelledby="show-title">
      <div className="cs-showcase__head">
      <h2 id="show-title">What it looks like in use</h2>
      <p>A planner of posts, each with a clear status, and a review panel where a person has the final say.</p>
      </div>
      <figure className="cs-screen" role="group" aria-label="Illustration of a planner showing four carousel posts with different statuses, and a review panel with slides, a comment box and approve button.">
      <div className="cs-screen__window">
      <div className="cs-screen__bar"><i></i><i></i><i></i><span>Planner: this week</span></div>
      <div className="cs-screen__body">
      <div className="m-row">
      <span><span className="m-h">This week</span></span>
      <span className="m-actions"><span className="m-btn m-btn--ghost">+ Plan Week</span><span className="m-btn">+ Add Content</span></span>
      </div>
      <div className="m-grid m-cols-4">
      <div className="m-card"><div className="m-slide"><b>Habits of calm project managers</b><i></i></div><p className="m-title m-card__title">Mon, LinkedIn carousel</p><span className="m-pill m-pill--info">Draft</span></div>
      <div className="m-card"><div className="m-slide m-slide--dark"><b>Why small teams skip the brief</b><i></i></div><p className="m-title m-card__title">Tue, LinkedIn carousel</p><span className="m-pill m-pill--warn">Needs changes</span></div>
      <div className="m-card"><div className="m-slide"><b>A simple weekly planning ritual</b><i></i></div><p className="m-title m-card__title">Wed, LinkedIn carousel</p><span className="m-pill m-pill--ok">Approved</span></div>
      <div className="m-card"><div className="m-slide m-slide--dark"><b>Myths about slow mornings</b><i></i></div><p className="m-title m-card__title">Thu, LinkedIn carousel</p><span className="m-pill">Published</span></div>
      </div>
      <div className="m-card m-card--accent">
      <span className="m-title">Review: Why small teams skip the brief (Needs changes)</span>
      <div className="m-grid m-cols-2">
      <div>
      <div className="m-strip">
      <div className="m-slide"><b>Why small teams skip the brief</b><i></i></div>
      <div className="m-slide m-slide--dark"><b>Tip: write the plan down first</b><i></i></div>
      <div className="m-slide"><b>Want more? Follow for weekly tips</b><i></i></div>
      </div>
      </div>
      <div>
      <div className="m-row"><span>The middle slide is too wordy. Can we shorten it?</span><span className="m-pill m-pill--warn">Comment</span></div>
      <div className="m-row"><span>Earlier versions</span><span className="m-pill">Kept</span></div>
      <div className="m-input">Add a comment for the next revision</div>
      <div className="m-actions"><span className="m-btn m-btn--ghost">Revise from feedback</span><span className="m-btn">Approve</span></div>
      </div>
      </div>
      </div>
      </div>
      </div>
      <figcaption><b>Illustrative screen</b> sample data, not client data; publishing is partly a prototype</figcaption>
      </figure>
      <p className="cs-visual__title">Real screens from the working product (sample data)</p>
      <div className="cs-shots cs-shots--inner">
      <figure className="cs-shot">
      <a className="cs-shot__link" href="/case-studies/ai-social-carousel-content-pipeline/screen-1-review.jpg" rel="noopener" target="_blank">
      <img src="/case-studies/ai-social-carousel-content-pipeline/screen-1-review.jpg" width="1440" height="900" loading="lazy" alt="A post review screen showing a carousel post slide by slide with an approve button, and a status on each post in the list." />
      </a>
      <figcaption><b>Real screen, sample data</b> Reviewing a post slide by slide before approval, with a status on every post. Sample content on a test setup.</figcaption>
      </figure>
      <figure className="cs-shot">
      <a className="cs-shot__link" href="/case-studies/ai-social-carousel-content-pipeline/screen-2-approved.jpg" rel="noopener" target="_blank">
      <img src="/case-studies/ai-social-carousel-content-pipeline/screen-2-approved.jpg" width="1440" height="900" loading="lazy" alt="A post marked as approved, with a button to mark it as published as the remaining step." />
      </a>
      <figcaption><b>Real screen, sample data</b> An approved post. The only next step left is to mark it as published. Sample content.</figcaption>
      </figure>
      </div>
      </section>
      <section className="container cs-story-sec" aria-labelledby="story-title">
      <h2 id="story-title">From idea to approved post</h2>
      <ol className="cs-story">
      <li><div className="cs-story__art" aria-hidden="true"><svg viewBox="0 0 160 110"><rect className="s-paper" x="30" y="22" width="100" height="66" rx="8"></rect><circle className="s-amber" cx="80" cy="45" r="12"></circle><path className="s-stroke" d="M75 60h10M77 66h6"></path><path className="s-stroke" d="M80 25v-8M62 30l-5-5M98 30l5-5"></path><path className="s-stroke s-move" d="M45 78h40"></path></svg></div><h3>You pick a topic</h3><p>Type one idea, or plan a whole week of ideas and let the tool suggest the rest.</p></li>
      <li><div className="cs-story__art" aria-hidden="true"><svg viewBox="0 0 160 110"><rect className="s-paper" x="20" y="30" width="38" height="50" rx="4"></rect><rect className="s-paper s-move" x="62" y="30" width="38" height="50" rx="4"></rect><rect className="s-fill s-stroke" x="104" y="30" width="38" height="50" rx="4"></rect><path className="s-blue" d="M123 44l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"></path><path className="s-stroke" d="M27 42h24M27 50h18"></path></svg></div><h3>The tool drafts the post</h3><p>It researches the topic, writes captions and turns them into branded slides.</p></li>
      <li><div className="cs-story__art" aria-hidden="true"><svg viewBox="0 0 160 110"><circle className="s-solid" cx="45" cy="45" r="11"></circle><path className="s-fill s-stroke" d="M26 85c0-14 8-22 19-22s19 8 19 22z"></path><rect className="s-paper s-move" x="76" y="18" width="62" height="38" rx="8"></rect><path className="s-stroke" d="M86 30h42M86 40h28"></path><path className="s-paper" d="M88 56l-2 12 12-12z"></path><circle className="s-amber s-pulse" cx="132" cy="70" r="5"></circle></svg></div><h3>A person reviews it</h3><p>You read the slides, leave comments and ask for a revision if something is off.</p></li>
      <li><div className="cs-story__art" aria-hidden="true"><svg viewBox="0 0 160 110"><rect className="s-paper" x="26" y="34" width="58" height="50" rx="6"></rect><rect className="s-fill s-stroke s-move" x="44" y="24" width="58" height="50" rx="6"></rect><circle className="s-solid" cx="38" cy="46" r="9"></circle><circle className="s-blue" cx="116" cy="76" r="14"></circle><path className="s-tick" d="M109 76l5 5 9-10"></path><path className="s-stroke" d="M38 42v4l3 2"></path><path className="s-stroke" d="M54 36h28M54 46h20"></path><circle className="s-amber s-pulse" cx="118" cy="38" r="4"></circle></svg></div><h3>Changes keep earlier versions</h3><p>A revision starts from your comments, and the older version is saved, not overwritten.</p></li>
      <li><div className="cs-story__art" aria-hidden="true"><svg viewBox="0 0 160 110"><rect className="s-paper" x="28" y="22" width="76" height="68" rx="8"></rect><rect className="s-solid" x="28" y="22" width="76" height="16" rx="8"></rect><path className="s-stroke" d="M42 52h48M42 64h48M42 76h30"></path><rect className="s-amber s-move" x="108" y="48" width="30" height="40" rx="5"></rect><path className="s-stroke" d="M114 60h18M114 68h12"></path></svg></div><h3>It is ready to post</h3><p>Once approved, it is ready to post. A LinkedIn publishing route exists; other networks are still prototypes.</p></li>
      </ol>
      </section>
      <section className="section cs-section" aria-label="Challenge and solution">
      <div className="container">
      <div className="grid grid-split cs-row" id="challenge">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">01</span><h2>The challenge</h2></div>
      <div className="cs-prose">
      <p>Producing consistent social carousels means repeating the same chain by hand: pick a topic, research it, write platform-specific captions, design slides, export a PDF and publish.</p>
      <p>Each step lives in a different tool, so output slows down and quality varies. Topics need to be pulled on a schedule, branched by format, reviewed by a human and only then handed to publishing and analytics.</p>
      </div>
      </div>
      <div className="grid grid-split cs-row" id="solution">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">02</span><h2>The solution</h2></div>
      <div className="cs-prose">
      <p>A Node.js pipeline researches a topic with a search-grounded LLM, then generates a structured brief (hook, points, stat, call to action, image keywords) and per-platform captions.</p>
      <p>Branded HTML slide templates are rendered to PNG and PDF with a headless browser, and stock photography is fetched per slide on a best-effort basis. An Express dashboard backed by Postgres lets a reviewer comment, revise, approve, pick alternative images and schedule posts. A weekly planner outlines a week of ideas, optionally AI-planned, and bulk-generates every post.</p>
      </div>
      </div>
      <details className="cs-tech"><summary>For your technical team<small>how it works under the hood</small></summary><div className="cs-tech__body">
      <figure className="cs-visual">
      <p className="cs-visual__title">Review lifecycle of one post</p>
      <div className="cs-visual__frame">
      <svg className="cs-svg" viewBox="0 0 900 300" role="img" aria-labelledby="fig-carousel-life-t fig-carousel-life-d">
      <title id="fig-carousel-life-t">Post status lifecycle</title>
      <desc id="fig-carousel-life-d">A new post starts as a draft with its first version saved. A reviewer can approve it, then it can be published. Alternatively the reviewer flags it as needing changes; revising from the feedback saves the old version to history, regenerates the copy and returns the post to draft. Comments, earlier versions, chosen images and the scheduled time are kept with each post.</desc>
      <defs><marker id="mk-carousel-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path className="v-arrow" d="M0 0 L10 5 L0 10 z"></path></marker></defs>
      <circle className="v-dot" cx="30" cy="138" r="5"></circle>
      <line className="v-line v-line--accent" x1="37" y1="138" x2="98" y2="138" markerEnd="url(#mk-carousel-a)"></line>
      <text className="v-sub" x="66" y="128" textAnchor="middle">new post</text>
      <rect className="v-box v-box--accent" x="100" y="110" width="150" height="56" rx="8"></rect>
      <text className="v-text" x="175" y="135" textAnchor="middle">Draft</text>
      <text className="v-sub" x="175" y="153" textAnchor="middle">first version saved</text>
      <line className="v-line" x1="252" y1="138" x2="378" y2="138" markerEnd="url(#mk-carousel-a)"></line>
      <text className="v-sub" x="315" y="128" textAnchor="middle">approve</text>
      <rect className="v-box" x="380" y="110" width="150" height="56" rx="8"></rect>
      <text className="v-text" x="455" y="135" textAnchor="middle">Approved</text>
      <line className="v-line" x1="532" y1="138" x2="658" y2="138" markerEnd="url(#mk-carousel-a)"></line>
      <text className="v-sub" x="595" y="128" textAnchor="middle">publish</text>
      <rect className="v-box v-box--dark" x="660" y="110" width="150" height="56" rx="8"></rect>
      <text className="v-text v-text--light" x="735" y="135" textAnchor="middle">Published</text>
      <rect className="v-box" x="100" y="220" width="150" height="56" rx="8"></rect>
      <text className="v-text" x="175" y="245" textAnchor="middle">Needs changes</text>
      <text className="v-sub" x="175" y="263" textAnchor="middle">reviewer feedback</text>
      <line className="v-line" x1="130" y1="168" x2="130" y2="218" markerEnd="url(#mk-carousel-a)"></line>
      <text className="v-sub" x="122" y="196" textAnchor="end">reviewer flags it</text>
      <line className="v-line v-line--accent" x1="220" y1="218" x2="220" y2="168" markerEnd="url(#mk-carousel-a)"></line>
      <text className="v-sub" x="230" y="188" textAnchor="start">revise from feedback,</text>
      <text className="v-sub" x="230" y="204" textAnchor="start">old version to history</text>
      <rect className="v-box v-box--soft" x="380" y="205" width="430" height="80" rx="8"></rect>
      <text className="v-label" x="396" y="228">Kept with each post</text>
      <text className="v-sub" x="396" y="248" textAnchor="start">Comments, earlier versions, chosen images</text>
      <text className="v-sub" x="396" y="266" textAnchor="start">and the scheduled time</text>
      </svg>
      </div>
      <figcaption>A post moves through four statuses: draft, needs changes, approved and published. Revising from feedback archives the old version and sends the post back to draft, so nothing is overwritten. The interface only offers publishing once a post is approved.</figcaption>
      </figure>
      </div></details>
      </div>
      </section>
      <section className="cs-section" id="features" aria-labelledby="features-title">
      <div className="container">
      <div className="cs-features-head">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">03</span><h2 id="features-title">Key features</h2></div>
      <p className="body-sm">What the system does, as built in the codebase.</p>
      </div>
      <ul className="grid grid-hairline cs-features">
      <li className="cell cs-feature"><span className="cs-feature__n">01</span><h3>Search-grounded research</h3><p>Gathers current facts for a topic before any copy is written, and continues without them if the call fails.</p></li>
      <li className="cell cs-feature"><span className="cs-feature__n">02</span><h3>Resilient copy generation</h3><p>Calls one LLM and falls back to topic-aware mock content on failure, so generation never hard-stops.</p></li>
      <li className="cell cs-feature"><span className="cs-feature__n">03</span><h3>Branded slide rendering</h3><p>Fills cover, bullet, stat and call-to-action templates and exports PNG slides plus a combined PDF.</p></li>
      <li className="cell cs-feature"><span className="cs-feature__n">04</span><h3>Stock image selection</h3><p>Fetches portrait photos per slide from keywords and lets the reviewer choose among candidates.</p></li>
      <li className="cell cs-feature"><span className="cs-feature__n">05</span><h3>Review workflow</h3><p>Comments, status changes, versioned revisions and history for each post.</p></li>
      <li className="cell cs-feature"><span className="cs-feature__n">06</span><h3>Weekly planner</h3><p>Day and time-slot planning, AI idea generation, per-idea regeneration, approval and bulk generation.</p></li>
      <li className="cell cs-feature"><span className="cs-feature__n">07</span><h3>Platform publish adapters</h3><p>Per-platform payload builders for several networks, plus a real LinkedIn text and image call path.</p></li>
      <li className="cell cs-feature"><span className="cs-feature__n">08</span><h3>Workflow export</h3><p>The same stages are mirrored as an n8n workflow definition.</p></li>
      </ul>
      </div>
      </section>
      <section className="band-dark cs-arch-band" id="architecture" aria-labelledby="arch-title">
      <div className="container">
      <div className="cs-arch-head">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">04</span><h2 id="arch-title">How it fits together</h2></div>
      <p>From a short topic to reviewed, publish-ready carousel assets.</p>
      </div>
      <figure className="cs-arch">
      <div className="cs-arch__scroll">
      <ol className="cs-flow" aria-label="6-stage flow: Topic or weekly plan, Research and copy, Slide plan and render, Review dashboard, Postgres, Publish adapters">
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Topic or weekly plan</span><span className="cs-node__sub">calendar and idea input</span></li>
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Research and copy</span><span className="cs-node__sub">search-grounded LLM with mock fallback</span></li>
      <li className="cs-node cs-node--accent"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Slide plan and render</span><span className="cs-node__sub">HTML templates to PNG and PDF</span></li>
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Review dashboard</span><span className="cs-node__sub">comments, revisions, approval</span></li>
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Postgres</span><span className="cs-node__sub">posts, versions, schedule</span></li>
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Publish adapters</span><span className="cs-node__sub">per-platform payloads</span></li>
      </ol>
      </div>
      <figcaption>A topic or weekly plan feeds research and copy generation. Slides are planned and rendered, then reviewed in a dashboard backed by Postgres. Approved posts flow to per-platform publish adapters.</figcaption>
      <ul className="cs-flow-notes" aria-label="Notes on the flow">
      <li>The review dashboard reads and writes Postgres.</li>
      <li>Approved posts flow to the publish adapters.</li>
      <li>Stock images feed the render step.</li>
      </ul>
      </figure>
      </div>
      </section>
      <section className="cs-section" id="implementation" aria-labelledby="impl-title">
      <div className="container grid grid-split">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">05</span><h2 id="impl-title">Implementation notes</h2><p className="body-sm">Engineering decisions worth knowing about.</p></div>
      <ol className="cs-notes">
      <li><div><h3>Swappable pipeline stages</h3><p>Copy, slide plan, render, approval, publish and analytics modules are orchestrated by a single runner, so each stage can move from mock to real independently.</p></div></li>
      <li><div><h3>Flexible storage</h3><p>Postgres stores posts with JSONB briefs, slide plans, comments and history, and uses additive migrations for new columns such as scheduling.</p></div></li>
      <li><div><h3>Timezone-aware scheduling</h3><p>Scheduled time is stored as a timezone-aware timestamp after a documented round-trip bug with naive timestamps.</p></div></li>
      <li><div><h3>Fixed-size rendering</h3><p>Headless Chromium renders slides at a fixed portrait size, and pdf-lib merges them into one document.</p></div></li>
      <li><div><h3>Best-effort integrations</h3><p>Research and image fetches return null instead of throwing, so one failing integration degrades a slide rather than the run.</p></div></li>
      <li><div><h3>REST API</h3><p>Posts, previews, uploads, comments, status and weekly plans are exposed to a vanilla JavaScript front end.</p></div></li>
      <li><div><h3>Approval gate</h3><p>The human approval gate is mocked in the command-line pipeline and real in the dashboard.</p></div></li>
      </ol>
      </div>
      </section>
      <section className="cs-section" id="stack" aria-labelledby="stack-title">
      <div className="container grid grid-split">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">06</span><h2 id="stack-title">Technology stack</h2><p className="body-sm">Taken from the project's dependency and config files.</p></div>
      <dl className="cs-stack">
      <div>
      <dt>Runtime</dt>
      <dd><ul className="cs-chips"><li className="chip">Node.js</li><li className="chip">Express</li></ul></dd>
      </div>
      <div>
      <dt>AI</dt>
      <dd><ul className="cs-chips"><li className="chip">Anthropic SDK</li><li className="chip">Google Generative AI SDK</li></ul></dd>
      </div>
      <div>
      <dt>Rendering</dt>
      <dd><ul className="cs-chips"><li className="chip">Playwright</li><li className="chip">sharp</li><li className="chip">pdf-lib</li></ul></dd>
      </div>
      <div>
      <dt>Data</dt>
      <dd><ul className="cs-chips"><li className="chip">PostgreSQL (pg)</li></ul></dd>
      </div>
      <div>
      <dt>Front end</dt>
      <dd><ul className="cs-chips"><li className="chip">Vanilla JavaScript</li><li className="chip">HTML</li><li className="chip">CSS</li></ul></dd>
      </div>
      <div>
      <dt>Automation</dt>
      <dd><ul className="cs-chips"><li className="chip">n8n workflow export</li></ul></dd>
      </div>
      </dl>
      <details className="cs-tech"><summary>For your technical team<small>technology layers</small></summary><div className="cs-tech__body">
      <figure className="cs-visual cs-visual--wide">
      <p className="cs-visual__title">Technology stack by layer</p>
      <div className="cs-visual__frame">
      <svg className="cs-svg" viewBox="0 0 900 450" role="img" aria-labelledby="fig-carousel-stack-t fig-carousel-stack-d">
      <title id="fig-carousel-stack-t">Technology stack layers</title>
      <desc id="fig-carousel-stack-d">Layered view from the front end down: vanilla JavaScript, HTML and CSS; Node.js and Express; AI through the Anthropic and Google Generative AI SDKs; rendering with Playwright, sharp and pdf-lib; PostgreSQL for data; and an n8n workflow export for automation.</desc>
      <rect className="v-lane" x="14" y="14" width="872" height="62" rx="8"></rect>
      <text className="v-label" x="32" y="43">Front end</text>
      <text className="v-sub" x="32" y="61">Review and planning UI</text>
      <rect className="v-box" x="200" y="31" width="152" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="276" y="49" textAnchor="middle">Vanilla JavaScript</text>
      <rect className="v-box" x="362" y="31" width="54" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="389" y="49" textAnchor="middle">HTML</text>
      <rect className="v-box" x="426" y="31" width="47" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="449.5" y="49" textAnchor="middle">CSS</text>
      <rect className="v-lane" x="14" y="86" width="872" height="62" rx="8"></rect>
      <text className="v-label" x="32" y="115">Runtime</text>
      <text className="v-sub" x="32" y="133">REST API and pipeline</text>
      <rect className="v-box" x="200" y="103" width="75" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="237.5" y="121" textAnchor="middle">Node.js</text>
      <rect className="v-box" x="285" y="103" width="75" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="322.5" y="121" textAnchor="middle">Express</text>
      <rect className="v-lane" x="14" y="158" width="872" height="62" rx="8"></rect>
      <text className="v-label" x="32" y="187">AI</text>
      <text className="v-sub" x="32" y="205">Research and copy</text>
      <rect className="v-box" x="200" y="175" width="117" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="258.5" y="193" textAnchor="middle">Anthropic SDK</text>
      <rect className="v-box" x="327" y="175" width="194" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="424" y="193" textAnchor="middle">Google Generative AI SDK</text>
      <rect className="v-lane" x="14" y="230" width="872" height="62" rx="8"></rect>
      <text className="v-label" x="32" y="259">Rendering</text>
      <text className="v-sub" x="32" y="277">Slides and PDF</text>
      <rect className="v-box" x="200" y="247" width="96" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="248" y="265" textAnchor="middle">Playwright</text>
      <rect className="v-box" x="306" y="247" width="61" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="336.5" y="265" textAnchor="middle">sharp</text>
      <rect className="v-box" x="377" y="247" width="75" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="414.5" y="265" textAnchor="middle">pdf-lib</text>
      <rect className="v-lane" x="14" y="302" width="872" height="62" rx="8"></rect>
      <text className="v-label" x="32" y="331">Data</text>
      <text className="v-sub" x="32" y="349">Posts and versions</text>
      <rect className="v-box" x="200" y="319" width="131" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="265.5" y="337" textAnchor="middle">PostgreSQL (pg)</text>
      <rect className="v-lane" x="14" y="374" width="872" height="62" rx="8"></rect>
      <text className="v-label" x="32" y="403">Automation</text>
      <text className="v-sub" x="32" y="421">Mirrored stages</text>
      <rect className="v-box" x="200" y="391" width="159" height="28" rx="6"></rect>
      <text className="v-text" style={{ fontSize: "12.5px" } as React.CSSProperties} x="279.5" y="409" textAnchor="middle">n8n workflow export</text>
      </svg>
      </div>
      <figcaption>Read from top to bottom: the browser dashboard talks to the Express API, which calls the AI and rendering libraries and stores results in PostgreSQL. The n8n export mirrors the same stages.</figcaption>
      </figure>
      </div></details>
      </div>
      </section>
      <section className="section-sand cs-value-sec" id="value" aria-labelledby="value-title">
      <div className="container grid grid-split">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">07</span><h2 id="value-title">Business value</h2><p className="body-sm">What the system enables. No numbers are claimed.</p></div>
      <ul className="cs-value">
      <li>Removes repeated manual steps between idea, copy, design and export for carousel content.</li>
      <li>Keeps a human review gate in the dashboard, with revision history, before anything is published.</li>
      <li>Makes weekly content planning a bulk operation instead of post-by-post work.</li>
      <li>Degrades gracefully when an AI provider or image source is unavailable.</li>
      </ul>
      </div>
      </section>
      <nav className="container cs-pager" aria-labelledby="pager-title">
      <div className="cs-pager__head">
      <h2 id="pager-title">More past builds</h2>
      <Link href="/case-studies/">All past builds</Link>
      </div>
      <div className="cs-pager__grid">
      <Link className="cs-pager__link" href="/case-studies/ai-textbook-study-reader/" rel="prev"><span className="cs-pager__dir">&larr; Previous</span><span className="cs-pager__title">AI textbook ingestion and study reader</span></Link>
      <Link className="cs-pager__link cs-pager__link--next" href="/case-studies/ai-video-content-workflow-mcp-server/" rel="next"><span className="cs-pager__dir">Next &rarr;</span><span className="cs-pager__title">MCP server for AI-assisted video content workflow</span></Link>
      </div>
      </nav>
      <section className="cs-cta" aria-labelledby="cta-title">
      <div>
      <h2 id="cta-title">Want the same care on your marketing?</h2>
      <p className="body-sm">I put the same attention into your content, ads, CRM and automation. Tell me what you need on a 20-minute call.</p>
      </div>
      <a className="btn btn-dark btn-lg" href={SITE.bookHref} target="_blank" rel="noopener noreferrer">{SITE.bookLabel}<span className="visually-hidden"> (opens in a new tab)</span></a> 
      </section>
      <p className="container cs-footnote">Anonymized: described from the codebase; no client named; no metrics claimed.</p>
    </PageShell>
  );
}
