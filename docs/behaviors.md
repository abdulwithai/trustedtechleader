# Behaviors: vanilla JS ports (phase 1)

Folder: `wordpress/wp-content/themes/ttl/assets/js/behaviors/`. Each file is an IIFE with `'use strict'`, has no dependency on
the others, finds its DOM by the classes and ids the static export already renders, does nothing when its markup is absent,
and runs on `DOMContentLoaded` if the document is still loading (the theme loads them with `defer`).

| File | Ports | Markup it binds |
| --- | --- | --- |
| `site-header.js` | `SiteHeader.tsx` | `.site-header .nav-toggle`, `#mobile-menu`, its `.nav-toggle` close button, `.mobile-menu__links a`, `a.float-cta` |
| `scroll-reveal.js` | `ScrollReveal.tsx` | `#main` (or `main`): `[data-reveal]`, `section h2`, `.card`, `.faq__item`, `[data-reveal-group] > *` |
| `consent.js` | `Tracking.tsx`, `CookieSettingsButton.tsx` | builds `.consent-banner` at runtime; footer button by text "Your privacy choices" or `[data-ttl-cookie-settings]` |
| `attribution.js` | `AttributionTracker.tsx`, `lib/attribution.ts` | none (runs on every page) |
| `case-study-filter.js` | `case-studies/CaseStudyFilter.tsx` | `.csi-filter .csi-chip`, `.csi-count`, `.csi-grid > li` |
| `content-engine.js` | `home/ContentEngine.tsx` | `#content-engine .ha-steps`, `#ha-ce-stage`, `.ha-ce-inner` (see data gap 1) |
| `group-filter.js` | `industries/GroupFilter.tsx` | `.ind-filter .ind-filter__chip`, `.ind-filter__count`, `section.ind-grp` |
| `hero-video.js` | `industries/HeroVideo.tsx`, `service-detail/ServiceHeroMedia.tsx` | `video.ind-media__video`, `video.svc-media__video` |
| `scroll-spy-toc.js` | `industries/ScrollSpyToc.tsx` | `nav.ind-toc a.ind-toc__link` and their target ids |
| `tabs.js` | `industries/Tabs.tsx`, `industries/JourneyStepper.tsx` | every `.ind-tabs` with `[role=tablist]` (stepper uses the same markup) |
| `value-calculator.js` | `industries/ValueCalculator.tsx` | `.ind-calc` (inputs, `.ind-calc__formula`, `.ind-calc__stat-value`, `[aria-live]`, `.ind-calc__reset`) |

`JourneyStepper.tsx` has no file of its own: it renders the same `.ind-tabs--stepper` markup as `Tabs.tsx`.
Phase 2 widgets (ported, call the booking service at /api/booking through the shared `api.js`): `booking.js` and `manage.js` (see `widgets-booking.md`), `contact.js`. `forms.js`, `unsubscribe.js` and `chat.js` were dropped on 2026-12-09 (hosted forms, campaigns and AI chat are archived under `wordpress/archive/`). Backend decision (keep the Node booking service vs port to PHP) is still open.

## Per component

- **SiteHeader**: toggle opens `#mobile-menu` (removes `hidden`, `aria-expanded=true`, body `overflow:hidden`, focus to the close button).
  Escape, the close button, or a mobile nav link closes it (Escape and the close button return focus to the toggle). Tab and Shift+Tab are
  trapped in the open menu. Opening at or above 1024px closes it immediately, and a change to that breakpoint while open closes it (as in source).
  Float CTA: `is-visible` when scroll is at least 30% of the page, never while the menu is open; `tabindex` 0/-1 and `aria-hidden` "false"/"true"
  follow the same rule. `aria-hidden` is written as the strings "true"/"false" because React writes them that way.
- **ScrollReveal**: same selectors, exclusions, stagger (110ms, max 6 steps), grouping and `rv`/`rv-in` class lifecycle. Skips `/book*` and
  `prefers-reduced-motion`. Runs once per page load (MPA), not per route change.
- **Tracking + CookieSettingsButton**: same storage key (`ttl_consent`), same Consent Mode v2 defaults and region list, same GTM id
  (`GTM-MCJ562FF`), same dataLayer events (`consent_choice`, `generate_lead` with method email or booking, `outbound_click`, `cta_click`), same
  texts, same focus handling (banner focused when reopened, focus returned on close, Escape closes a reopened banner).
  Window event `ttl:cookie-settings` kept. Exposes `window.ttlConsent.analyticsOn()`.
- **AttributionTracker + attribution**: same session key `ttl_attr` in sessionStorage and the same JSON shape (`landing`, `referrer`, `utm`,
  `clickId`, `from`, `ref`, `pages` max 10). Same field-by-field merge of tracking tags, same 200/100 char limits, same own-host referrer rule.
  Nothing recorded when opted out. Exposes `window.ttlAttribution.getAttribution()` and `recordPageView()` for phase 2 booking.
- **CaseStudyFilter**: chips filter `li.hidden`, `aria-pressed` kept in sync, count text "Showing N past build(s)" (role=status).
- **ContentEngine**: tablist with arrow/Home/End keys (wrapping), roving tabindex, `aria-selected`, `aria-labelledby` on the stage,
  3.8s rotation restarted on each pick, paused while the document is hidden, never rotating under reduced motion (line class `ha-on`,
  `.ha-ce-inner` gets `ha-is-paused`). The progress line is re-created on each pick to restart its CSS animation.
- **GroupFilter**: chips show/hide `section.ind-grp` and set `aria-pressed`; count text recomputed from the DOM.
- **HeroVideo / ServiceHeroMedia**: `muted`, `play()` unless reduced motion (then `pause()`), re-checked on preference change, `play()` rejections
  swallowed. ServiceHeroMedia's video branch is handled the same way, but no `svc-media__video` exists in the current build (the 10 service pages
  use the image branch).
- **ScrollSpyToc**: IntersectionObserver with `rootMargin: '-30% 0px -60% 0px'`. The top-most entry in each callback batch gets
  `aria-current="true"`, the others lose it (same selection rule as the source).
- **Tabs / JourneyStepper**: click selects; arrows, Home, End select and focus; `aria-selected`, `tabindex`, and panel `hidden` stay in sync.
- **ValueCalculator**: same input parsing (commas, `$`, `%` and spaces stripped, anything else falls back to the default), same clamps,
  live output on `input`, normalisation and announcement on `blur`, and reset. Defaults are read from each input's `value` attribute, which the
  static HTML already renders.

## Not reproduced exactly, or differences

1. **ContentEngine pick / push / leads panels (resolved, see data gap 1).** The importer now emits all four panels. The pick and
   leads panels are rendered from the same component code, not hand-written. The push clip's `reduced` poster swap is VERIFIED
   on the WordPress page (see Verification).
2. **GTM loads on every page, as in the source.** The brief asked for GTM and GA4 "loaded only after consent". The source does not do that:
   it loads GTM on every page with Consent Mode denying analytics in opt-in regions, and granting analytics elsewhere. Loading only after a choice
   would stop analytics for US visitors who never click, which is a real change. The default therefore follows the source. For the stricter
   behaviour, set `LOAD_GTM_ONLY_AFTER_CONSENT = true` at the top of `consent.js` (GTM then loads only when analytics is granted or the
   visitor has no opt-out and is outside the banner audience). **Needs a decision from the project lead.**
3. **Attribution memory fallback.** When sessionStorage is blocked, the source kept the record in memory across SPA navigations. In MPA every
   page load starts fresh, so the record is lost between pages in that case. Nothing changes when storage works.
4. **`analyticsOn()` is duplicated** in `consent.js` and `attribution.js` so each file stays self-contained. Keep the two in sync if the
   opt-in rule changes.
5. Route-change side effects of the source (pathname-keyed effects) do not apply: each page load runs once.
6. `reopened` stays true after the first reopen, as in the source.

## Data gaps for the importer and theme

1. **ContentEngine: pick, push and leads panels (RESOLVED in the importer).** The Next export only contains the `post` panel
   (`#ha-ce-stage > div.ha-stack-fade`). The other three are rendered by React only after a tab is selected.
   What the importer does now (`tools/import/extract.mjs`, `injectContentEnginePanels`, home page `/` only):
   - Adds `data-ce-panel="post"` to the exported post panel and emits `pick`, `push` and `leads` after it as siblings in
     `#ha-ce-stage`, each with `data-ce-panel="<step>"`, `hidden` and `style="display:none"`. The inline style is needed because
     `.ha-stack-fade` sets `display:flex`, which overrides the `hidden` attribute. `content-engine.js` sets `hidden` and `style.display` together.
   - The panel markup is a constant block in `extract.mjs`, rendered once with `react-dom/server` from `ContentEngine.tsx`
     (flow forced to each step, reduced motion off). The `post` panel was checked byte-for-byte against the export (identical).
     Re-render it if `ContentEngine.tsx` or `a-data.ts` changes.
   - The push video has `data-ce-video` and `data-ce-poster="/media/reels/ad-dental-poster.webp"`, `class="ha-tile-media"`,
     `muted loop playsinline autoplay preload="metadata" aria-hidden="true"`. Under reduced motion the behavior replaces it with an `<img class="ha-tile-media">`.
   - `verify.mjs` strips elements with `data-ce-panel` other than `post`, and that attribute, from the home page `<main>` before the
     byte comparison, so the home page still matches the export.
2. **CaseStudyFilter (optional, works without it).** The filter matches each card's `.pill` text against the chip text, which is identical in the
   current export. For robustness add `data-category="<category id>"` to both the chip buttons and the `li` items. The behavior uses it when present.
3. **CookieSettingsButton (optional).** The footer button is matched by its visible text "Your privacy choices". Adding
   `data-ttl-cookie-settings` to it is more robust.
4. **GroupFilter (none).** Chip index i maps to the i-th `section.ind-grp` (index 0 is "All"). The export preserves that order.
5. **Consent banner (none).** Its markup is not in the export and is built by `consent.js`. The `consent-banner` styles are in the CSS chunk.

Everything else the behaviors need is already in the static HTML: header and mobile-menu markup, `a.float-cta`, `data-reveal-group`, tab ids and
`aria-controls`, calculator input defaults, TOC ids, video `src`/`poster`, the case-study cards and their pills, and the group sections.

## Verification

Checks (VERIFIED by the harness run below): `node --check` passes on all 11 files. The harness serves `out/` over HTTP with every executable
`<script>` stripped (JSON-LD kept), injects the behavior files, and drives Chrome
(`C:\Program Files\Google\Chrome\Application\chrome.exe`) via puppeteer-core 25.16.0 from the repo's `node_modules`.
- The GTM script is stubbed, so the GTM library itself is not exercised (UNVERIFIED: real GTM tags and GA4 receipt).
- Headless Chrome, 1280x900 unless stated, timezone emulated.
- Harness: `C:\Users\abdul\AppData\Local\Temp\claude\s\577005484910\scratchpad\harness\run.cjs` (throwaway, not in the repo).
  Full output: `C:\Users\abdul\AppData\Local\Temp\claude\s\577005484910\scratchpad\harness\results.txt`.

The earlier sweep (`node run.cjs --sweep`) was 53 PASS, 1 FAIL, the FAIL being the pick panel gap. That gap is now closed:
the home page was re-imported and checked against the WordPress site (below). The old harness ran on `out/`, which has no pick panel,
so its home checks are out of date.

Content-engine checks on the WordPress site after the import (`http://localhost:9200/`, Chrome 1280x900, VERIFIED):
- Clicking each tab shows exactly one panel (`pick`, `push`, `leads`, `post`), with the tab `aria-selected` and the stage `aria-labelledby` matching.
  Non-empty text in each: 219, 250, 131 and 168 characters. The push panel's video is playing (`readyState` 4).
  Screenshots match the original Next page (see below).
- Rotation: `post` moves to `pick` after 4.3s with default motion.
- `prefers-reduced-motion: reduce`: no rotation, `.ha-ce-inner` is `ha-is-paused`, the push clip is replaced by
  `/media/reels/ad-dental-poster.webp` (no `<video>` left in the stage), and tab clicks still work.
- No console errors or page errors. `verify.mjs` on the import: 94/94 PASS.

Selected results (verbatim from the run):

- PASS home: content engine initial tab state from HTML: `["true","false","false","false"]`
- PASS home: content engine rotates to "pick" after 3.8s: `["false","true","false","false"]`
- PASS home: ArrowRight on last tab wraps to first and moves focus: focus on `ha-ce-tab-post`
- PASS home (reduced motion): does not rotate after 4.3s; `.ha-ce-inner` is `ha-is-paused`; line is `ha-step-line ha-on`
- PASS home: floating CTA visible past 30% scroll (`is-visible`, tabindex 0, aria-hidden "false")
- PASS home: scroll reveal marks below-fold targets (`.rv`, 16 of them) then clears classes after transition (0 left)
- PASS case-studies: filter "AI & automation" shows 5 of 26 cards; count "Showing 5 past builds"; "All" restores 26
- PASS dental: stepper initial state, click, ArrowRight, End, Home (roving tabindex, panels hidden correctly)
- PASS dental: typing "100" updates the output live to `$48,000` / `$576,000` (formula "100 leads x 40% close rate x $1,200 = revenue at stake per month")
- PASS dental: blur normalises "1,000" to "1000" and announces "Per month $480,000. Per year $5,760,000."
- PASS dental: invalid "abc" falls back to the default; "Reset example" restores 30 / 40 / 1200 and announces
- PASS dental: TOC `aria-current` is on the first link at load; scrolling the section into view marks `#split-value`
- PASS dental: hero video plays muted (`paused: false`), and stays paused under reduced motion
- PASS services/seo: nav toggle opens (aria-expanded true, body overflow hidden, focus on "Close menu"); Escape closes and returns focus to "Open menu"; close button closes; Tab stays inside the open menu
- PASS consent (EU, Europe/Berlin): banner auto-shown with role dialog; GTM requested as `https://www.googletagmanager.com/gtm.js?id=GTM-MCJ562FF`; two consent defaults pushed first
- PASS consent (EU): Decline stores `denied`, pushes `consent_choice`, removes banner; footer button reopens with "Analytics appears to be off for you." and focuses the banner; Escape closes and returns focus to the footer button; Accept stores `granted`
- PASS attribution: `ttl_attr` = `{"landing":"/industries/","referrer":"","utm":{"source":"test","medium":"cpc"},"clickId":"gclid","from":"footer","ref":"partner","pages":["/industries/","/services/seo/","/book/"]}`; `getAttribution().bookFrom` = `/services/seo/`
- PASS attribution: opted-out visitor (`ttl_consent=denied`) records nothing
- PASS sweep: 96 built pages load with no uncaught exceptions and no console errors on the four checked pages
- No console errors or HTTP 4xx/5xx on home, case-studies, dental, services/seo

Notes on the run:
- The `out/` folder has 96 `index.html` files, while the contract says 97 (VERIFIED by `find`; the difference is not investigated).
- Two harness problems were found and fixed during testing (input text selection and a TOC read taken after scrolling). Neither was a port bug.
- Not tested: the rotation pause while the tab is hidden, the Tab trap
  beyond four presses, the real GTM and GA4 tags, and the `LOAD_GTM_ONLY_AFTER_CONSENT = true` path (UNVERIFIED).
