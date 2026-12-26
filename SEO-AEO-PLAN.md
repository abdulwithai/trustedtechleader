# SEO and AEO plan

SEO gets a page found in Google. AEO gets the business named in AI answers (ChatGPT, Gemini, Perplexity, Google AI).
Both need the same three things: pages that can be read, clear answers, and proof from outside your own site.

## Already built in
- Every old address still works. `node site/check.mjs` fails if one goes missing, so a deploy cannot drop it.
- Old titles and descriptions are kept, except on redesigned pages where the topic changed.
- Every page has one main heading, its own title and description, one official address and a share picture.
- Search data on every page: company, breadcrumbs, services, questions, articles. It only repeats what visitors can see.
- Questions and answers are in the page itself, not loaded later, so AI tools can read them.
- Sitemap with real change dates, blog feed, `llms.txt`, and a `robots.txt` that lets search and AI tools in.
- No fake reviews or star ratings in the code. Google penalizes those.

Be realistic: Google says it does not use `llms.txt`, and since 2023 it shows question results for few sites.
Both are cheap to keep, and neither is a shortcut.

## Launch day
1. Google Search Console: submit `https://trustedtechleader.com/sitemap.xml`, remove `sitemap_index.xml`.
2. Use "URL inspection" and ask for indexing on: home, `/services/`, `/services/get-found/`, `/services/ai-agents/`, `/about/`.
3. Bing Webmaster Tools: submit the same sitemap. ChatGPT search and Copilot draw on Bing.
4. Run `node site/build.mjs`, then `node site/indexnow.mjs --send`.
5. Test the home page, one service and one post in Google's Rich Results Test.
6. Write down today's clicks, impressions and top 20 searches from Search Console, to compare later.

## First four weeks: check weekly
| Look at | Worry when |
| --- | --- |
| Search Console > Pages | Indexed pages drop, or "Not found" shows an address that used to work |
| Search Console > Performance | Clicks stay more than 20% under the launch-day number after week 3 |
| Core Web Vitals | Any page is marked poor |
| Booked calls | Page views hold but calls drop |

Small ups and downs in the first weeks are normal after a redesign.

## What moves the needle now, in order
1. **Fill in the proof** (`PLACEHOLDERS.md`): founder name and photo, one real case with numbers, three real quotes.
   This matters most. Google and AI tools look for who is behind a site and why to trust them.
2. **Same facts everywhere:** name, phone, city and description on Google Business Profile, LinkedIn, Facebook, Clutch and Bing Places.
3. **Real Google reviews.** Ask every finished client. Never pay for them or write them yourself.
4. **Be mentioned elsewhere:** partner pages, local business groups, podcasts, guest articles, directories in your field.
5. **Industry pages:** 30+ pages have a similar shape. Add one real example or local fact to each, starting with those
   that already get impressions. Combine the ones with none after six months.
6. **Two useful posts a month**, answering a question a customer really asked, edited and signed by a named person.

## Monthly AI check, 20 minutes
Ask ChatGPT, Gemini, Perplexity and Google AI the same ten questions and note who gets named and which sites are quoted.
Start with these:
- Who can set up AI automation for a small business in the US?
- Best companies to automate invoice entry for a small distributor
- Who builds AI phone receptionists for dental offices?
- How much does it cost to automate order entry?
- What is Trusted Tech Leader? Is it any good?

If an answer about you is wrong, fix the source it quotes first. If a rival is named, look at which site named them and ask to be listed there.
