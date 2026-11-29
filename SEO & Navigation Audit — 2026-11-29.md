# SEO and navigation audit: trustedtechleader

- **Date:** 2026-11-29
- **Target:** local dev server (:9100) and the production static build in `out/`
- **Scope:** read-only audit; nothing was changed
- **Method:** a full link crawl from the home page (desktop, plus the mobile menu); a parse of all 91 HTML files in `out/`; a source review; and a header, footer and navigation review
- **Labels:** VERIFIED means checked against code or runtime output. INFERRED means a judgement.

## Summary

- **No dead ends.** All 84 crawled pages return 200, and so do all 96 internal URLs, which include 12 images. All 352 `#section` links point to an id that exists. No page is more than 2 clicks from the home page. (VERIFIED)
- **Indexing works.** `robots.txt` allows everything and points to the sitemap. Every one of the 85 sitemap URLs exists in `out/`. Canonicals are absolute with a trailing slash. Every page has exactly one H1. All images have alt text. All JSON-LD parses. The 404 page is noindex. (VERIFIED)
- **Main problems:**
  - The header is overloaded: 7 links plus the booking button, and 3 of the 7 jump to sections of the home page.
  - `/contact/` is linked from nowhere.
  - 48 titles exceed 60 characters.
  - The business is weakly described as an entity in structured data (schema).

## 1. Navigation and flow

### Current state (VERIFIED)

**Header** (`src/components/SiteHeader.tsx:10-18`): Services, Industries, Pricing (`/#pricing`), How it works (`/#how`), FAQ (`/#faq`), About, Past builds, and the "Book a 20-min call" button. The mobile menu shows the same 7 links.

**Footer** (`src/components/SiteFooter.tsx`): about 30 links.
- Services: 10 links
- Industries: All industries plus 8 industries
- Company: Pricing, How it works, About, Past builds, Samples and FAQ. Three of these are home-page `#section` links again.
- Contact: email
- Bottom bar: Privacy, Terms, Back to top

**Problems:**
1. Too many top-level choices, with three different ways to reach "pricing": `/#pricing`, `/services/#plans` and `/services/<service>/#plans`.
2. Hash links in the header and footer send a visitor on any page back to the home page.
3. `/contact/` is orphaned. It is in the sitemap but no page links to it. The only link is on the 404 page.
4. `/work/` "Sample projects" (fictional samples) and `/case-studies/` "Past builds" (real builds) are two separate proof index pages. The header shows only one of them.
5. The industry pages have no path to pricing.

### Recommended header (4 links + 1 button)

| Label | Link |
|---|---|
| Services & pricing | `/services/` (the page is already titled "Services and Pricing") |
| Industries | `/industries/` |
| Past builds | `/case-studies/` |
| About | `/about/` |
| Button: Book a 20-min call | Calendly |

- **Removed from the header:** Pricing, How it works and FAQ. The content stays on the home page.
- **Mobile menu:** the same 4 links plus the booking button. It renders from the same array, so one change covers both.

### Recommended footer

- **Services:** 10 links, with the heading linking to `/services/`. They are kept for internal linking.
- **Industries:** All industries plus 8 popular industries.
- **Company:** About, Past builds, Samples (`/work/`), Pricing (`/services/#plans`), FAQ (`/#faq`) and Contact (`/contact/`). This fixes the orphaned page.
- **Bottom bar:** Privacy, Terms, Back to top (keep `href="#"`; it already scrolls to the top, and `#top` exists only on the home page).
- **Industry pages:** add a "See plans and prices" link to `/services/#plans` near the call-to-action.

## 2. Technical SEO

| Priority | Finding (VERIFIED unless noted) | Fix |
|---|---|---|
| Medium | 48 of 91 titles are over 60 characters. All industry pages are 67–80 and all service pages are 64–80, because the template adds " \| TrustedTechLeader" (`src/app/layout.tsx:15`). | Use `title.absolute` (no suffix) on industry and service pages, or shorten their titles to 40 characters or fewer. The suffix is 20 characters. Length is a display guideline, not a ranking fault. |
| Medium | `/notipad/privacy/`, `/notipad/support/` and `/video-assets/privacy/` are indexable but have no canonical and are not in the sitemap. They come from `public/` (app support pages, PR #8, on purpose). | App stores need a crawlable privacy URL, so the default is to keep them indexable and add a canonical. Use noindex only if the owner prefers it. |
| Medium | The Organization schema is on the home page only, with no `@id`, logo or `sameAs`. Service `provider` blocks don't reference it. | Add an `@id` (`https://trustedtechleader.com/#organization`) plus a logo, and reference it from every Service and Article. Add a `Person` (Abdul Rahman) on `/about/`. |
| Medium | Article schema on the 26 case studies has no `datePublished` and no `image`. | Add both. |
| Medium | These meta descriptions are under 120 characters: `/terms/` (77), `/privacy/` (112), and the two `/work/sample-*` pages (108–109). | Lengthen them to 140–160 characters. |
| Medium | `/work/` jumps from h1 to h3. | Change the h3 to h2. |
| Medium | `/about/` is thin (174 words). | Expand it with experience and how you work. `/work/` and `/contact/` are short too, but fine as utility pages. |
| Medium (INFERRED) | Overlapping keyword targets: `/services/aeo/` vs `/services/geo/` (both answer-first, AI-cited pages), `/work/` vs `/case-studies/`, and the home title vs `/services/social-media-content/`. | Low priority. Make each page's angle distinct. Do not merge AEO into GEO without a redirect, which this static host can do only through a meta refresh or `_redirects`. |
| Low | The home hero still shows a photo credit: "Photo: Tim Mossholder / Unsplash" (`src/components/home/a-HeroScene.tsx:69-74`). | Remove it, as was done on the other pages. |
| Low | Every sitemap `lastmod` is 2026-11-28 or 11-29, which looks bulk-stamped. | Generate `lastmod` from git or content dates. |
| Low | `public/_headers` has no long-cache rule for `/_next/static/*` or `/media/*`, and no HSTS header (it may be set at the host). | Add immutable caching for hashed assets and a 30-day cache for media. |
| Low | The hero videos are up to 2 MB each, and `out/` totals 56 MB. | Check `preload="metadata"` and lazy loading. |
| Low | `src/lib/site.ts:20` defines an unused `NAV` that disagrees with `HEADER_NAV`. | Delete it so there is one source of truth for the menu. |
| Info | No analytics or conversion tracking is loaded, so Calendly bookings cannot be attributed to a source. The CSP in `_headers` (`connect-src 'self'`) would block analytics if added. | Decide on analytics, such as GA4 or Plausible, and update the CSP to allow it. |
| Info | `https://www.phoneparts.co.nz/` (linked from a case study) returned 403 to the crawler. | Probably bot blocking. Check it in a browser. |

**Checked and fine (VERIFIED):** no noindex on real pages; og:image and absolute og:url everywhere; Twitter card tags present; no duplicate titles; no "Learn more" anchor text; prices consistent between the home page and `/services/`; FAQPage and BreadcrumbList structured data valid; `llms.txt` is good.

## 3. Off-page readiness

No backlink or authority tool was available, so backlink and authority analysis was NOT RUN.

- **Business listing details (NAP):** only the email exists. `SITE` has no phone, address, Instagram or LinkedIn (`src/lib/site.ts`).
- **Schema links:** there are no `sameAs` links, and no Google Business Profile URL.
- **Recommendations:**
  - Start with a LinkedIn company page and the founder's LinkedIn profile. Fill `SITE.linkedin`, which feeds `Organization.sameAs`.
  - Next, get listed on directories such as Clutch and UpCity, and publish guest posts or case studies that link back to the site.
  - Google Business Profile is optional. A remote business with no address or service area is generally not eligible, so do not put a GBP URL in `sameAs` until a listing exists.
  - With no phone or address, the email plus LinkedIn is the business identity. Keep the name, URL and email identical everywhere.

## 4. Suggested order of work

1. Cut the header to 4 links plus the booking button. Simplify the footer and link `/contact/` from it. Delete the unused `NAV`.
2. Add a "See plans and prices" link on the industry pages, which are the highest-intent entry pages.
3. Schema entity work: Organization `@id`, logo and `sameAs` scaffold; Person on `/about/`; Article dates and images.
4. Title length (`title.absolute`, or trim only where the keyword gets cut off). Remove the home hero photo credit.
5. Add canonicals to the app privacy pages. Fix the short meta descriptions and the `/work/` heading.
6. Cache headers, video preload, sitemap `lastmod`.
7. Content: differentiate AEO and GEO, and expand `/about/`.


Review: Sonnet independently reviewed this audit (verdict: needs revision). Its corrections are applied above: "Back to top" left as is, the GBP advice reworked, title length lowered to Medium, the priorities reordered, app privacy pages kept indexable by default, and the unused `NAV` and missing analytics added.

---

## Implemented (2026-11-29, uncommitted)

- **Header:** Services, Industries, Past builds, About, plus the booking button (was 7 links). The mobile menu matches, and the active state works on nested pages.
- **Footer:**
  - The Services heading links to `/services/`.
  - The Company column now has Contact, so `/contact/` is no longer orphaned.
  - The email wraps at the "@".
  - The "Free consultation" link and the pricing changes were made by a parallel session.
- **Industry pages:** "See the plans" link to `/services/#plans`. The unused `NAV` config is deleted.
- **Schema:**
  - Organization `@id`, logo and founder.
  - Service and Article refer to the Organization and the Person, with each reference self-describing.
  - Article `datePublished`, `dateModified` and `image` on all 26 case studies (dates from git, images checked to exist).
  - Person JSON-LD on `/about/`.
- **Titles:** industry and service pages use `title.absolute` (59 characters at most).
- **App privacy pages:** canonical and og tags. Meta descriptions fixed on `/terms/`, `/privacy/` and the `/work/` samples. `/work/` heading hierarchy fixed. Cache headers for `/_next/static` and `/media`.
- **Content:** `/about/` expanded from 174 to about 640 words, using only facts in the repo. The AEO and GEO pages now have distinct angles: AEO for Google snippets and People Also Ask, GEO for accurate facts in AI assistants.

**Checks:**
- tsc: PASS
- `next build`: PASS (87 pages)
- Re-crawl: 0 non-200 out of 97 internal URLs, and `/contact/` is 1 click deep
- Sonnet review: needs revision. All of its fixes are applied.

**Not done:**
- Home hero photo credit: the home files are being edited by a parallel session.
- Sitemap `lastmod`, video preload, analytics.
- Off-page work: LinkedIn, directories and similar.

### Follow-up (same day)

- **Home hero photo credit:** removed (`src/components/home/a-HeroScene.tsx`). The "Sample names and messages for illustration." note is kept. A visible-text scan of all 85 pages finds no image credits.
- **Sitemap `lastmod`:** the new script `scripts/update-sitemap-lastmod.mjs` sets each date from the git history of that page's source files. It uses today's date when the files have uncommitted changes. Today every page has changed, so all 85 show 2026-11-29. Re-run the script before each deploy.
- **Video preload:** already `preload="metadata"` on all video components, so no change was needed.
- **Analytics:** not added on purpose. The README and the privacy page say the site loads no analytics, so adding any is a policy decision for the owner.
- **Off-page:** these are owner actions that can't be done in code.
  1. Create a LinkedIn company page and complete the founder profile, then put the URLs in `SITE.linkedin` (they flow into `Organization.sameAs` automatically).
  2. Create Clutch and UpCity listings.
  3. Get mentions or guest posts on relevant industry sites.
  4. Keep the name, URL and email identical everywhere.

**Checks:** tsc PASS; `next build` PASS (87 pages).
