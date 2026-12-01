# Design Refresh Plan: Quad Solutions Reference (2026-12-01)

Goal: give every page on trustedtechleader the same reading experience as quadsolutions.ai, with more content per screen, compact but readable type, and calm staggered scroll motion. We copy their **layout strategy**, not their content or brand. Nothing in this plan invents stats, testimonials, client logos or prices.

Evidence labels: **VERIFIED** (measured in the browser or read in code), **INFERRED** (supported by evidence, not proven).

---

## 1. What Quad actually does

I explored all 27 pages linked from their nav and footer, and measured 10 page types at 1440px wide (plus one at 375px).

### 1.1 Page types and structure (VERIFIED)

| Page type | Their sections, in order |
|---|---|
| Home | hero → bento video band → logo marquee → stats row (3 big numbers) → 4-col grouped service cards with chips → case-study bento → team (4-col) → testimonial bento → FAQ → closing CTA card |
| Services index | hero → 4-col grouped service cards → 4-col process → testimonials (tabs) → 2-col FAQ → closing CTA card |
| Discipline / sub-service (16 pages, one template) | hero (2-line H1 with an italic accent) → challenge/approach 2-col split → specialist + 3 stats → deliverables 3-col × 2 → impact band → 4-col process → work 3-col → testimonials 3-col → 2-col FAQ (heading left) → "explore more" 4-col chip cards → closing CTA card |
| Case-study index | hero → 4-step "how we start" strip → filter tabs + 3-col project cards → closing CTA |
| Case-study detail | hero with a **meta sidebar card** (client, year, industry, service chips, CTA) → big image → challenge 2-col → 4-col process → 3 result stat cards → quote banner → conclusion with stats → "more work" 2-col → closing CTA |
| About | stats row (4-col) → story 2-col → values 4-col → team 4-col → quote → CTA |
| Contact | 3 channel cards → form 2-col (copy left, form right) → 2-col FAQ grid → CTA |

**Pattern:** every page is built from about 8 reusable blocks. Those are section head (H2 + short intro, sometimes a pill on the right), 2-col split, 3/4-col card grid, chip rows, stat row, 4-step process, 2-col FAQ, and **one shared closing CTA card**.

### 1.2 Spacing and type (VERIFIED, desktop 1440px)

| Token | Quad | Ours before Dec 1 | Ours now (branch `feat/compact-layout-motion`) |
|---|---|---|---|
| Section padding | 80px top / 80px bottom (some 56px) | 112 / 112 | 80 / 80 (`--section-y`) |
| H1 | 72–80px, weight 500 | 72px, 700 | 64px, 700 |
| H2 | 48px, weight 500, line-height 1.3 | 60px | 48px |
| Body | 14–16px; card text 14px | 17px | 16px |
| Card radius / padding | ~19px / ~21px | 8px / 28px | 8px / 22px |
| Grid gaps | 12–24px | 20–40px (`--gutter`) | unchanged |
| Container | 1272px | 1200px | 1200px |

**Mobile (VERIFIED at 375px):** Quad keeps 80px section padding and collapses everything to one column, so their paid-ads page is 14,572px tall on a phone. Their density is a **desktop** technique. Our mobile is already tighter (44px), so we keep it.

### 1.3 Motion (VERIFIED in their CSS and runtime)

- **Card rise:** an IntersectionObserver adds `.is-in-view` / `.is-revealed`. Cards animate `opacity 0 → 1` with `translate3d(0, 28px, 0) scale(.975) → none` over **0.62s, `cubic-bezier(0.22, 0.61, 0.36, 1)`**, staggered **110ms per card**. The card's inner group fades in a beat later (0.46s). On mobile the rise is smaller: 14px and scale .985.
- **Hover:** card lift only under `(hover: hover) and (pointer: fine)`, 0.32s with the same curve.
- **Marquees:** client logos and case studies scroll in a CSS loop.
- **GSAP:** loaded, but used only for the button hover "text roll" (0.25s). No ScrollTrigger instances are registered (`ScrollTrigger.getAll()` returned 0). So their scroll motion is plain CSS + IntersectionObserver, the same approach as our `ScrollReveal`.
- **Headings:** two-line H1s with one italic serif accent word (Instrument Serif). It isn't animated per word.

---

## 2. Where our site stands (VERIFIED by three read-only code audits plus browser measurements)

| Area | Template? | Main density problems | Motion problems |
|---|---|---|---|
| Home | yes | Partly fixed on Dec 1 (services now 10 in 3 grouped cards) | — |
| Services index `/services` | 1 file | 5/2/3 groups in a 3-col grid leave orphans; services section is 2,357px tall | cards sit in `<li>`, so no stagger |
| Service detail ×10 | 1 template (`services/[slug]/page.tsx`) | problem list 1-col at 70ch; deliverables 2-col (4 items fit 4-col); related grid 5 rows at 601–1199px; FAQ full-width 1-col; plans block 1,442px | guarantee/related/steps lists don't stagger |
| Industries index | 1 file | 3-col leaves orphans (group sizes 7, 7, 4, 3, 11, 6); list section 6,088px | `.ind-card` not revealed |
| Industry detail ×38 | **7 layout components** (cinematic 6, split 5, editorial 6, spec 5, journey 5, dashboard 6, mosaic 5) | H1s up to **104px** (editorial) / 84px (cinematic); hero min-height 92vh; content hidden behind tabs/accordions (journey stepper, technical tabs); Spec renders the 4 journey stages **twice**; split pain list forced to 1-col; 50+72 raw hex colours; dead CSS | cinematic uses `animation-timeline: view()` on sections, which would **double-animate** with ScrollReveal; industry cards aren't `.card`, so no card rise |
| Case-study index | 1 file + `CaseStudyFilter.tsx` | grid is fine (3-col); card padding 24/28 | no stagger (cards in `<li>`) |
| Case-study detail ×26 | **none: 26 hand-written pages, 7,569 lines**; `lib/case-studies.ts` holds only index-card fields (title, category, summary, tech, maturity), and all detail content is inline JSX | hero is 1-col with no meta sidebar; notes and stack lists 1-col; bespoke `.cs-cta` instead of CTABand | features/story/notes aren't revealed |
| Work index + 2 samples | 1 template | detail prose 840px single column | no stagger |
| About | 1 file | 4 narrow prose sections stacked; values 3 items in a 2-col grid (orphan) | — |
| Contact | 1 file | 3-step agenda in 1 column; no closing CTA | — |
| Privacy / Terms / 404 | files | legal is fine as prose; 404 has 4 inline style blocks | each legal H2 fades on its own (distracting) |
| Shared chrome | — | CTABand H2 up to **64px**, padding 112px, radius hardcoded 16px; footer padding up to 88px | — |

**Blocker (VERIFIED):** 15 of the 26 case-study pages, plus booking files, carry your uncommitted Turnstile work. Any edit to those 26 `page.tsx` files has to wait until that work is committed.

**Out of scope:** `/book` and `/book/manage` are your in-progress booking and Turnstile work and are excluded from every phase. Phase 0 still changes global tokens they inherit, so they get a regression check in every QA pass. Their pages are never edited: reveal is switched off for them in Phase 0 by `ScrollReveal` skipping paths that start with `/book`.

**Dev-server issue (VERIFIED, unrelated to the design):** your `npm run dev` on :9100 returns 500 on every `[slug]` page ("Jest worker encountered 2 child process exceptions"). The production build renders all of them fine. Restart `npm run dev` to clear it.

---

## 3. The plan

### Phase 0: Shared foundations (do first; everything else builds on it)

Files: `tokens.css`, `global.css`, `chrome.css`, `ScrollReveal.tsx`, new `src/components/layout/*`.

0. **Prerequisite: commit the Dec 1 work first.** The compact tokens, ScrollReveal v1 and homepage services changes exist only in the working tree, next to your booking WIP. Commit them with explicit pathspecs before Phase 0 starts:
   - `src/styles/tokens.css`, `global.css`, `home-a.css`, `home-b.css`
   - `src/components/PageShell.tsx`, `ScrollReveal.tsx`, `home/ServicesSection.tsx`

   Never `booking*`, `book/*`, `case-studies/*`, `public/_headers` or `booking-server/*`. Before committing, `git diff --cached --stat` must list only those files. Phase 0 must fully land before Phases 1–5 start.
1. **Tokens.** Add `--radius-card` (proposed 16px, see decision D1), `--card-pad: 20px`, `--grid-gap: clamp(12px, 1.6vw, 24px)`, `--fs-lead: 1.0625rem`, `--fs-card: 0.9375rem`, and `--fs-h1-max` so every page-level H1 caps at 64px. Point `.card` and all `ind-*` / `cs-*` / `svc-*` card classes at these tokens.
2. **Reusable layout blocks** (new components, plain CSS):
   - `SectionHead`: eyebrow + H2 + intro, with an optional right-side slot (pill, link) in a 2-col header like Quad's.
   - `Split`: heading/intro left (sticky at ≥1024px), content right.
   - `CardGrid cols={2|3|4}`: sets `data-reveal-group` automatically and balances orphan rows with `:has()` rules.
   - `ChipList`, `StatRow`, `StepRow` (numbered 3/4-col process).
  - `StatRow` may only show facts already in the copy: "first deliverables within 7 days" and "Month-to-month". The service count is computed from `SERVICE_PAGES.length`, never hardcoded. Every services layout variant must still list all 10 services.
   - `FaqSplit`: H2 left, `FAQ` accordion right.
   - `ClosingCta`: one closing card used on every page (CTABand, restyled).
3. **ScrollReveal v2 (match Quad's feel):**
   - The rise becomes `translate3d(0, 28px, 0) scale(.975)` over 620ms with `cubic-bezier(.22,.61,.36,1)`, a 110ms stagger and up to 6 steps. On screens under 900px it's 14px and `.985`.
   - Stagger by nearest `[data-reveal-group]`, falling back to the grid parent of the `<li>`. This fixes the "every card in its own `<li>` animates on its own" bug found on services, case studies, work and 404.
   - Exclude `.visually-hidden`, `[hidden]`, anything matching `el.closest('[data-reveal-off], .ind-reveal')`, legal pages (`data-reveal-off`), and `/book*` routes (pathname check, so no WIP file is touched).
   - The `.ind-reveal` exclusion ships **in Phase 0**, so Cinematic pages never double-animate between Phase 0 and Phase 2.
   - Card hover lift only under `(hover: hover) and (pointer: fine)`.
   - `Split` sticky column uses `top: calc(var(--header-h) + 24px)`. It must never sit inside an `overflow: hidden/auto` ancestor (`.ind-media` and `.ind-card` are). `.ind { overflow-x: clip }` is safe.
   - Orphan balancing targets the lone last item directly, with no `:has()` needed. It uses `> :last-child:nth-child(Nn+1):not(:first-child)`, with N matching the grid's column count at each breakpoint (2n+1, 3n+1 or 4n+1), so it keeps working when item counts change.
4. **Chrome:**
   - CTABand title to `--fs-h2` (48 max), padding to `--section-y`, radius to the token.
   - Footer padding to `--section-y`.

Acceptance: `tsc` + `next build` pass; homepage and one page of each type look unchanged apart from sizes; reduced-motion shows no animation; no-JS hides nothing.

### Phase 1: Services (2 files cover 11 pages)

- `/services`: each group becomes a `Split` (group title left, `CardGrid` right). Add a compact card variant with a 4:3 image or no image (decision D3), so "Get found" (5 items) reads as 3+2 balanced, or as 5-up chips like the homepage.
- `/services/[slug]` (×10):
  - Problem list becomes a `Split` with a 2×2 list.
  - Deliverables go to 4-col at ≥1024px.
  - Related grid becomes a 4-col step at 1001–1199px, or switches to the homepage's 3 grouped chip cards (same data).
  - Steps and tools stay.
  - "Under the hood" dark panel stays, with its list in 3-col.
  - FAQ becomes `FaqSplit`.
  - Add `data-reveal-group` to every list.
- Target: paid-ads page 6,485px → about 5,000px at 1440px (INFERRED).

### Phase 2: Industries (7 layout components cover 38 pages)

Same rules applied to every family; each family keeps its own personality:

1. H1 to `--fs-h1-max` (64px).
   - Cinematic hero: min-height from 92vh to about 72vh, padding top from 140px to 96px.
   - Editorial H1: from 104px to 64px.
2. All pain, playbook, tech and related cards adopt the card tokens and get reveal groups.
3. Remove `.ind-reveal` / `animation-timeline` from Cinematic and use the global reveal, so there's one motion system site-wide.
4. **Show what's hidden** (same content, fewer clicks):
   - Cinematic journey tabs become a 4-col stage strip.
   - Editorial technical `Tabs` become a 2/3-col grid.
   - Dashboard log becomes 2-col.
   - Mosaic accordion becomes a 2-col open grid.
5. **Fix orphans:**
   - Playbook with 7 items: 4+3.
   - Cinematic tech with 6 items: 3-col.
   - Split pain list: 2×2.
   - Index grid: 4-col.
6. Spec: drop the duplicate node strip (keep the stepper), or the reverse.
7. FAQ becomes `FaqSplit` in every family.
8. Clean up: replace raw hex surfaces with tokens and delete the dead CSS the audit listed.

**Accessibility rules for "show what's hidden":**
- Content that leaves `Tabs` or an accordion becomes plain `h3` headings + lists inside the section's `h2`. Don't leave orphaned `role=tab`/`tabpanel` attributes or skip heading levels; one H1 per page.
- Expanding the journey stages makes mobile longer. Expand to a strip at ≥1024px only and keep the stepper below that.

**Ownership:** one agent per 2–3 families for the `.tsx` components, but all 7 families share `industries.css` and `industry-layouts.css`. CSS edits for Phase 2 therefore run **one agent at a time** (serialized), never in parallel.

### Phase 3: Case studies (blocked on the WIP commit)

- **3a, now, no WIP files:** a CSS-only pass in `case-studies.css` and `case-studies-index.css` (all 26 pages share the classes, so one file restyles all of them). It covers:
  - hero as 2-col with `dl.cs-meta` as Quad's meta sidebar card
  - notes and stack lists as 2-col
  - section paddings and the H2 clamps on tokens
  - card tokens
  - `data-reveal-group` for the index via `CaseStudyFilter.tsx`
  - Feasibility (VERIFIED): in the hero, `h1`, `p.lead` and `dl.cs-meta` are sibling elements inside `section.cs-hero`. A CSS grid can therefore place the meta list in a right-hand sidebar column with no markup change. `.cs-cta` can also be restyled in CSS only.
- **3b, after you commit the Turnstile work (highest risk, least defined):**
  - `lib/case-studies.ts` holds only index-card fields. Glance, features, story, notes, stack and architecture are all inline JSX in each page, and section sets differ between pages.
  - A template therefore first needs a **new detail-content schema** (typed TS data or one JSON/MDX file per study). The 26 pages are then migrated into it.
  - Batches of 5 pages. Each batch passes a content-parity check (visible text and `<head>`/JSON-LD diffed against the pre-migration `out/` build) before the next one starts.
  - Replace the bespoke `.cs-cta` with the shared `ClosingCta` in the same batches.
  - Recommendation: only do 3b if you want future case studies to be data-driven. 3a alone already gives the visual result.

### Phase 4: About, Contact, Work, Legal, 404

- **About:**
  - "What I do", "How I work" and "Who it is for" become `Split` sections at full container width.
  - "What I have built" becomes a 2×2 card grid (existing copy).
  - Values go to 3-col.
- **Contact:**
  - Agenda becomes a 3-col `StepRow`.
  - Add the closing CTA (decision D4).
- **Work detail:** prose becomes `Split` rows; remove the inline styles.
- **Legal:** optional 2-col layout (sticky section index left, prose right); reveal off.
- **404:** quick links in a 3-col row; inline styles become classes.

### Phase 5: Homepage finish

- Why / How / Founding / FAQ: FAQ becomes `FaqSplit`.
- Optional `StatRow` from facts already on the page (e.g. "10 services", "Month-to-month", "first deliverables within 7 days").
- Check ContentEngine and Reels spacing against the new tokens.

### Phase 6: QA (every phase, not only the end)

- `npx tsc --noEmit` and `next build`.
- Browser at 1440 / 1024 / 375 for one page of every type: page height before and after, no horizontal scroll, no orphan rows, H2 ≤ 48px, body ≥ 15px.
- `prefers-reduced-motion: reduce` gives no motion; with JS disabled all content is visible; keyboard focus order is unchanged; FAQ `<summary>` focus rings remain visible.
- **SEO parity:** build `out/` before and after each phase and diff, per page, the `<title>`, meta description, canonical, OG tags, JSON-LD and the H1 text. Layout may change; these may not.
- **Performance:** check CLS and LCP with Lighthouse on one page per type, especially after the hero height and H1 changes. The reveal only uses `opacity`/`transform`, so it adds no layout shift.
- **Automated screenshots:** `puppeteer-core` is already a devDependency. Add a small script that screenshots every route at 1440/1024/375 from `out/` for before/after comparison.
- **Accessibility:** a manual keyboard and screen-reader-structure check per page type always runs. An automated axe pass is decision **D6**.
- `/book` and `/book/manage` are checked for regressions, though they are never edited.
- Sonnet read-only review per phase (maximum three fix cycles).

---

## 4. What we deliberately will not copy

- **14px body text:** we keep 16px for readability; only card summaries go to 15px.
- **Their mobile spacing:** they use 80px; ours stays tighter.
- **GSAP:** it adds nothing over our CSS + IntersectionObserver for this motion.
- **Testimonials, client logos, team grid and big stat numbers:** we have no real ones yet, and inventing them is off-limits.
- **Their nav:** our header is already compact.

## 5. Decisions needed from you

- **D1 Card radius:** 8px now; Quad uses ~19px. Proposal: **16px** (softer, matches the CTABand card that already uses 16px).
- **D2 Accent word in headings:** Quad uses an italic serif (Instrument Serif) for one word per heading. Options: add that font, or keep Sora with our coral underline accent (already in the home hero). Proposal: **coral underline accent, no new font**.
- **D3 Services index cards:** keep images (taller), or switch to the homepage-style grouped chip cards (much denser).
- **D4 Contact page closing CTA:** add one (consistency) or skip (the page is itself the CTA).
- **D5 Case studies:** run the CSS-only 3a now, and do the 3b template refactor after you commit the Turnstile work?
- **D6 Automated accessibility check:** add `@axe-core/puppeteer` as a dev dependency for an automated pass on every route? Proposal: **yes**.

## 6. Execution model

- **Execution:** Haiku agents, at most one owner per file, never touching WIP files.
- **Review:** Sonnet, read-only.
- **Final check:** I run the build and the browser checks myself.
- **Git:** everything on branch `feat/compact-layout-motion`, one commit per phase, staged with explicit pathspecs so your booking/Turnstile WIP never ends up in a design commit. Each phase can then be reviewed and reverted on its own.
- **Order:** Phase 0 → Phase 1 → Phases 2, 3a and 4, which can run in parallel because they own different files → Phase 5 → Phase 3b only if you approve it. Phases 1 and 5 both adopt `FaqSplit`, which Phase 0 creates, so neither phase edits the component itself.

*Revised after Sonnet's review on 2026-12-01. Its verdict was NEEDS REVISION: the 3b data model was wrong, commit-first and the `/book` exclusion were missing, the animated-ancestor exclusion had to move to Phase 0, and accessibility/SEO/visual gates were missing. All of these are addressed above.*
