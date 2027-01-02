# trustedtechleader.com

A plain static website: HTML, CSS and a little JavaScript. No WordPress, no database, no framework.
You need Node 22 or newer. The site itself installs nothing.

| Folder | What it is |
| --- | --- |
| `site/pages/` | The designed pages. One HTML file each |
| `site/industries/` | The 40 industry pages: words, colors and drawings, one entry per trade. Shared parts are in `kit.mjs`, styles in `site/assets/css/industry.css` |
| `site/content/case-studies.json` | Each case study's headline, plain summary, two facts, industry and pictures. The long text is in `site/content/case-studies/`, the layout in `site/templates/work.mjs` |
| `site/content/` | Words for the marketing service, blog and past-build pages, plus industry names, groups and related links |
| `site/content/blog.json`, `site/content/blog/` | The blog: facts about each article, and the articles |
| `site/content/privacy.html`, `terms.html` | The legal wording. The "In short" notes are in `site/templates/legal.mjs`: change both together |
| `site/templates/`, `site/partials/` | Page layouts, header, footer, proof sections |
| `site/build/` | The parts of the build: pictures, placeholders, page shell, feeds |
| `site/seo/` | The code search engines and AI assistants read, and the record of the old site's addresses |
| `site/assets/` | Styles, scripts, fonts, pictures |
| `public/` | Files copied to the site as they are |
| `booking-server/` | The small service behind the booking calendar |
| `deploy/` | The deploy script and nginx files for the server. See `deploy/README.md` |
| `dist/` | The finished site. Made by the build, so never edit it |

## Everyday commands

```bash
node site/dev.mjs               # work on the site: http://localhost:9100, rebuilds after every save

node site/build.mjs             # build the site into dist/
node site/check.mjs             # check links, titles, old addresses and search data
node site/serve.mjs             # open http://localhost:9100

node site/build.mjs --preview   # same site, with the empty placeholders showing
node site/serve.mjs --preview 9101
```

The booking calendar needs its service running too: `cd booking-server`, `npm ci`, `npm start`.

## Fill in a placeholder

`PLACEHOLDERS.md` lists what is missing. Empty placeholders never show on the live site.

1. **Phone, city, founder name:** type them in `site/site.config.json`.
2. **Proof sections (numbers, quotes, screenshots):** open the matching file in `site/partials/proof/` or `site/pages/`.
   Replace every `[bracket]` with your own words. When no bracket is left, the section appears by itself.
3. **Photos:** put the picture in `public/media/team/`. Then replace the element marked `data-picture-slot` with
   `<img src="/media/team/your-photo.webp" alt="Who is in the photo and what they are doing" width="800" height="1000">`.
4. Build, check and look at the page.

Use only real clients, real numbers and quotes people agreed to. Made-up reviews break US law (FTC rule) and Google's rules.

## Add a blog post

1. Copy an entry in `site/content/blog.json` and change the `slug`, title, description, dates and `when` (the reader's situation).
   `art` picks the drawing: `call`, `names`, `profile`, `ask` or `month`. They are in `site/templates/blog.mjs`.
2. Write the article in `site/content/blog/<slug>.md`. Headings start with `## `, lists with `- `, table rows with `| `.
   Boxes: `:: short` (the short answer), `:: note Title`, `:: say Title` (a message people can copy), `:: check` (a tick list).
3. Say something only you would know, link to the source of any rule, and say so when you sell something related. Then build.
The blog list, sitemap, RSS feed and `llms.txt` update by themselves. Change `updated` only when the words really changed.

## Publish a weekly security update

We don't do security research. We take public reports, make sure we understand them, and explain them to small business owners.

**1. Start a draft:** `node site/new-security-update.mjs`. It uses today's date, or give it one: `2027-01-02`.

**2. Pick three to five stories.** Keep a story only if a small business could really be affected and can do something about it.
Good places to look: CISA alerts, the FBI's ic3.gov, OWASP GenAI, Microsoft Security Response Center, Help Net Security,
and the security pages of the AI tools your clients use.

**3. Fill them in** in `site/content/security-updates.json`. For each story:
- `level`: `now` (do today), `week` (do this week) or `know` (good to know)
- `short`: the one thing to do. `who`: who it affects. `what`: what happened. `do`: the steps
- `take`: **your own view.** This is the value you add. What would you tell a client on the phone?
- `sources`: the original report, not a news story about it
- `confirm`: each number, date or version you used, and where it is in the source

**4. Review it:** `node site/build.mjs --preview`, then open the page. Each story ends with a yellow box listing what to confirm.
That box never appears on the live site. You don't need to be an expert, but answer yes to all five:
- Did I find every item in the yellow box in the original report?
- Could I explain this story to a client in two sentences? If not, leave it out or ask someone.
- Has the report been updated since? Look for "Update" near the top.
- Are the steps safe to follow, and do they come from the source or from normal good practice?
- Is it in our own words, with no copied sentences?

**5. Publish:** put your name in `reviewedBy`, change `status` to `published`, build and check.
Without a name, the build keeps the update off the live site. Until the first one is live, the links to it are left out too.
The index page, AI security page, feed and sitemap update by themselves.

Found a mistake later? Fix it and change `dateModified`. If a story could cause harm when it's wrong, ask a security person first.

## The demo agent (`/demo/`)

The page, price list and rules are in `site/pages/demo.html` and `site/assets/js/pages/demo.js`.
The AI only reads the email (`booking-server/src/features/chat/demo.mjs`). It needs the CRM switched on and a Gemini key,
the same key as the website chat. It stops after 200 uses a day, so a busy day can't run up a bill.
Without a key it still works, with fixed rules, and the page says so.

## Check the words and links

`node site/build.mjs`, then `node site/review.mjs`. It takes about ten seconds and saves a plain report in `content-review.md`:
worn-out phrases, repeated sentences, pages that read alike, pages that are hard to reach, dead links to other websites, and what is due for a fresh look.
Run it once a month, and before you publish a lot of new words.

Which service, case study, trade and article point to each other is set in `site/content/related.json`.
`site/check.mjs` fails when a page has fewer than two links to it.

## Blog or security update?

They share one front page, `/blog/`. The security updates are a series inside it with their own list and feed.
- **Security update:** something happened and people should act now. It dates quickly.
- **Blog article:** a question customers keep asking. It should still be right in a year.
- Never copy a security story into an article. Link to it.
- No page promises an update every week, so skip a week when nothing matters.

## Publish

Every pull request runs the build, all checks and the booking tests on GitHub (`.github/workflows/check.yml`).
Merging into `production` runs `deploy/deploy.sh` on the server. If the build or a check fails, the live site stays as it is.
How deploys work, and the server notes, are in `deploy/README.md`.

The old WordPress and Next.js versions are in the git history (`299d7ac` and the branch `legacy/nextjs-static`).
