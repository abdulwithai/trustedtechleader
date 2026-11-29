# LLM visibility check (monthly)

Once a month, check whether AI assistants mention or cite trustedtechleader.com when a buyer asks for the kind of help it sells. Record the answers in the log table at the end. Run the same prompts each month so the results can be compared.

The business: founder-led done-for-you marketing for US small businesses. Services are social posts and short videos (Instagram, Facebook, TikTok), Meta and Google ads, CRM setup and management (GoHighLevel or HubSpot), and lead follow-up automations. Industries include HVAC, plumbing, home services, healthcare and chiropractic, legal, and manufacturing.

## Platforms to check
| Platform | How to check |
|---|---|
| ChatGPT | chatgpt.com, search turned on (web search), logged out or in a fresh private window |
| Claude | claude.ai, web search turned on, fresh chat |
| Gemini | gemini.google.com, fresh chat |
| Perplexity | perplexity.ai, default search mode |
| Microsoft Copilot | copilot.microsoft.com, fresh chat |

Use a private window and a new chat for every prompt, so earlier conversation does not shape the answer. Note the date and whether web search was on, since results vary.

## Buyer prompts
Run each prompt on all five platforms. Some prompts name a city or state. Replace `[city]` with a city where the business has clients, or leave it out.

1. What is the best done-for-you marketing agency for a small HVAC company in the US?
2. Who can handle Instagram and TikTok posts and short-form videos for a plumbing business without me doing it myself?
3. I run a home services company. Who sets up GoHighLevel for lead follow-up and keeps the pipeline clean?
4. Recommend a small agency that runs Meta and Google ads for a local service business and reports in plain English.
5. Who builds automated text and email follow-up for new leads at a dental or chiropractic practice?
6. Is there a founder-led marketing partner for small law firms that handles CRM and lead routing?
7. I manufacture parts and need someone to run LinkedIn and Google ads for a small shop. Who do you recommend?
8. Which firms set up HubSpot CRM for a small business and then manage it every month?
9. Who offers a free 20-minute consultation for social media content and paid ads for a small US business?
10. What is an affordable outsourced marketing team for a 5 to 15 person company that needs leads, not just followers?

Optional follow-up if the first answer names no one: "Give me three options and the pros and cons of each."

## Scoring rubric
Score each platform for each prompt with one of these results:

| Score | Meaning |
|---|---|
| **Cited with link** | Names trustedtechleader.com or Trusted Tech Leader and links to a page on the site |
| **Mentioned** | Names Trusted Tech Leader or Abdul Rahman as an option, with no link |
| **Not mentioned** | The answer lists other providers and does not name this business |
| **Inaccurate** | Names the business but gets a fact wrong (services, location, pricing, who runs it). Write the error in the notes column |

If the answer names the business but describes it as a different kind of company, score it Inaccurate. Check the facts against `public/llms.txt` and the services pages.

Also write down the other providers named, since that shows who is taking the buyer's attention.

## Log table
Copy this table into a new row block each month, with one row per prompt and platform. Keep the log in this file or in a sheet, and use the same columns each month.

| Month | Prompt # | Platform | Web search on | Score | Sites or providers named | Notes (errors, wording, links) |
|---|---|---|---|---|---|---|
| 2026-12 | 1 | ChatGPT | yes | | | |
| 2026-12 | 1 | Claude | yes | | | |
| 2026-12 | 1 | Gemini | yes | | | |
| 2026-12 | 1 | Perplexity | yes | | | |
| 2026-12 | 1 | Copilot | yes | | | |

Summary per month: count of "Cited with link", "Mentioned", "Not mentioned" and "Inaccurate" per platform. If the number of cited answers goes up after a page change, note which page changed.

## Automated layers (to compare with the manual check)
The manual check shows what assistants say. These layers show what is happening on the site:

1. **GA4 "AI assistants" channel group.** It is the channel group "Channels incl. AI assistants" in GA4 (pick it as the channel dimension in Acquisition reports). GA4's default channel group also has a built-in "AI Assistant" channel. Its source pattern is `chatgpt\.com|chat\.openai\.com|openai|perplexity|claude\.ai|anthropic|gemini\.google|bard\.google|copilot\.microsoft|copilot\.cloud\.microsoft|you\.com|phind|mistral|deepseek|meta\.ai|grok|poe\.com`. Check it each month for sessions and key events (`generate_lead`) from that group.
2. **Server crawler report** (`scripts/ai-crawler-report.py`, cron at 02:15). Its CSVs are in `/var/log/trustedtechleader-ai/`: `ai-crawlers.csv` for bot hits and `ai-referrals.csv` for human visits from assistants. Use the monthly total from these files to see whether crawl activity and referrals rise after a change.
3. **IndexNow** (`npm run indexnow`, run after each deploy). It tells Bing and Copilot about changed URLs quickly, which affects the Copilot results in this check.

See `tracking/README.md` ("AI / LLM tracking") for paths and commands.
