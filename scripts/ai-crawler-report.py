#!/usr/bin/env python3
"""
AI crawler and AI-referral report for the nginx access log of trustedtechleader.com.

Reads the plain and gzipped nginx "combined" access logs, keeps the lines for one
day, and records:

  * AI crawler hits per bot (by user agent), grouped into categories:
      ai_training, ai_search, ai_user_fetch, search_engine
  * human visits to HTML pages referred by AI assistants (chatgpt.com, perplexity.ai, ...)

Output (idempotent: re-running a date replaces that date's rows):
  <out-dir>/ai-crawlers.csv    date,category,bot,hits,pages_hit,top_paths
  <out-dir>/ai-referrals.csv   date,source,visits,top_landing_pages

Usage:
  python3 ai-crawler-report.py                        # yesterday, default paths
  python3 ai-crawler-report.py --date 2026-11-28
  python3 ai-crawler-report.py --days 7               # summary of the last 7 full days, stdout only
  python3 ai-crawler-report.py --log-glob '/var/log/nginx/trustedtechleader.access.log*' \
                               --out-dir /var/log/trustedtechleader-ai

Notes:
  * Timestamps are read as written in the log (server local time), so "yesterday"
    is the server's local yesterday.
  * top_paths and top_landing_pages hold the 5 most frequent paths, joined by "|".
  * Crawler hits count every request from that bot. Referral visits count only
    HTML page requests (no /_next/, /assets/, /media/ and no non-.html file
    extension) with a 2xx or 3xx status, and skip requests whose user agent is a
    known bot. A visit counts as AI-referred when the Referer host or the
    utm_source parameter is an AI assistant domain (exact host or subdomain).
  * User agents and Referers are client-controlled and not IP-verified, so treat
    the numbers as indicative; server referral counts are a lower bound.

Suggested cron (runs at 02:15 server time; reads .log, .log.1 and .gz so logrotate timing does not matter).
The output directory must exist first, because the shell opens cron.log before Python runs:
  mkdir -p /var/log/trustedtechleader-ai
  15 2 * * * /usr/bin/python3 /opt/trustedtechleader/ai-crawler-report.py >> /var/log/trustedtechleader-ai/cron.log 2>&1

Python 3 standard library only.
"""

import argparse
import csv
import datetime as dt
import glob
import gzip
import os
import re
import sys
from collections import Counter, defaultdict
from urllib.parse import unquote, urlsplit

DEFAULT_LOG_GLOB = "/var/log/nginx/trustedtechleader.access.log*"
DEFAULT_OUT_DIR = "/var/log/trustedtechleader-ai"
CRAWLER_HEADER = ["date", "category", "bot", "hits", "pages_hit", "top_paths"]
REFERRAL_HEADER = ["date", "source", "visits", "top_landing_pages"]
TOP_N = 5

# Ordered: more specific tokens first. Matching is a case-insensitive substring test.
BOTS = [
    # ai_user_fetch
    ("ChatGPT-User", "ai_user_fetch"),
    ("Claude-User", "ai_user_fetch"),
    ("Perplexity-User", "ai_user_fetch"),
    ("MistralAI-User", "ai_user_fetch"),
    ("Gemini-Deep-Research", "ai_user_fetch"),
    # ai_search
    ("OAI-SearchBot", "ai_search"),
    ("Claude-SearchBot", "ai_search"),
    ("PerplexityBot", "ai_search"),
    ("YouBot", "ai_search"),
    ("DuckAssistBot", "ai_search"),
    # ai_training
    ("GPTBot", "ai_training"),
    ("ClaudeBot", "ai_training"),
    ("anthropic-ai", "ai_training"),
    ("CCBot", "ai_training"),
    ("Bytespider", "ai_training"),
    ("Amazonbot", "ai_training"),
    ("meta-externalagent", "ai_training"),
    # search_engine (Applebot-Extended is a robots token only; "Applebot" covers it)
    ("Googlebot", "search_engine"),
    ("bingbot", "search_engine"),
    ("Applebot", "search_engine"),
    ("DuckDuckBot", "search_engine"),
    ("YandexBot", "search_engine"),
]

AI_REFERRER_DOMAINS = [
    "chatgpt.com", "chat.openai.com", "perplexity.ai", "claude.ai",
    "gemini.google.com", "bard.google.com", "copilot.microsoft.com",
    "copilot.cloud.microsoft", "you.com", "phind.com", "chat.mistral.ai",
    "mistral.ai", "deepseek.com", "meta.ai", "grok.com", "x.ai", "poe.com", "openai.com",
]

STATIC_PREFIXES = ("/_next/", "/assets/", "/media/")

# nginx combined format, with quoted fields allowing backslash escapes
LINE_RE = re.compile(
    r'^(\S+) \S+ \S+ \[([^\]]+)\] '
    r'"((?:[^"\\]|\\.)*)" (\d{3}) (\S+) '
    r'"((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)"'
)
TS_RE = re.compile(r"^(\d{2})/([A-Za-z]{3})/(\d{4}):")
MONTHS = {m: i for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], 1)}


def classify_bot(ua):
    low = ua.lower()
    for token, category in BOTS:
        if token.lower() in low:
            return category, token
    return None, None


def referrer_source(referer):
    """Return the matched AI assistant domain for a referer, or None."""
    if not referer or referer == "-":
        return None
    try:
        host = (urlsplit(referer).hostname or "").lower()
    except ValueError:
        return None
    return match_ai_host(host)


def match_ai_host(host):
    """Exact host or subdomain match against AI_REFERRER_DOMAINS (no substring matches)."""
    host = (host or "").lower().strip(".")
    for domain in AI_REFERRER_DOMAINS:
        if host == domain or host.endswith("." + domain):
            return domain
    return None


def utm_source_ai(raw_path):
    """AI domain named in a utm_source query parameter (e.g. ?utm_source=chatgpt.com), or None."""
    if "?" not in raw_path:
        return None
    for pair in raw_path.split("?", 1)[1].split("&"):
        key, _, value = pair.partition("=")
        if key == "utm_source" and value:
            return match_ai_host(unquote(value))
    return None


def is_html_page(path):
    if path.startswith(STATIC_PREFIXES):
        return False
    base = path.rsplit("/", 1)[-1]
    if "." not in base:
        return True
    return base.lower().endswith(".html")


def parse_line(line):
    """Return (date_iso, ip, method, path, raw_path, status, referer, ua) or None for malformed lines."""
    m = LINE_RE.match(line.rstrip("\r\n"))
    if not m:
        return None
    ip, ts, request, status, _size, referer, ua = m.groups()
    tm = TS_RE.match(ts)
    if not tm or tm.group(2) not in MONTHS:
        return None
    date_iso = "%s-%02d-%s" % (tm.group(3), MONTHS[tm.group(2)], tm.group(1))
    parts = request.split(" ")
    method = parts[0] if parts else ""
    raw_path = parts[1] if len(parts) >= 2 else ""
    path = raw_path.split("?", 1)[0] or "/"
    if len(path) > 200:
        path = path[:200]
    return date_iso, ip, method, path, raw_path, int(status), referer, ua


def aggregate(log_glob, dates):
    """Single pass over all logs. Returns per-date aggregates for the wanted dates."""
    crawlers = defaultdict(lambda: defaultdict(lambda: {"hits": 0, "paths": Counter()}))
    referrals = defaultdict(lambda: defaultdict(Counter))  # date -> source -> Counter(path)
    files = sorted(f for f in glob.glob(log_glob) if os.path.isfile(f))
    skipped = 0
    for f in files:
        opener = gzip.open if f.endswith(".gz") else open
        try:
            fh = opener(f, "rt", encoding="utf-8", errors="replace")
        except OSError as exc:
            print("warning: could not open %s: %s" % (f, exc), file=sys.stderr)
            continue
        with fh:
            try:
                for line in fh:
                    parsed = parse_line(line)
                    if parsed is None:
                        skipped += 1
                        continue
                    date_iso, _ip, method, path, raw_path, status, referer, ua = parsed
                    if date_iso not in dates:
                        continue
                    category, bot = classify_bot(ua)
                    if category:
                        entry = crawlers[date_iso][(category, bot)]
                        entry["hits"] += 1
                        entry["paths"][path] += 1
                        continue
                    # Count one page view per visit: GET 200 only (skips 301->200 doubles and 304s)
                    if method != "GET" or status != 200 or not is_html_page(path):
                        continue
                    source = referrer_source(referer) or utm_source_ai(raw_path)
                    if source:
                        referrals[date_iso][source][path] += 1
            except (OSError, EOFError) as exc:
                print("warning: stopped reading %s: %s" % (f, exc), file=sys.stderr)
    return files, skipped, crawlers, referrals


def top_paths(counter):
    return "|".join(p for p, _ in counter.most_common(TOP_N))


def crawler_rows(date_iso, agg):
    rows = []
    for (category, bot), entry in sorted(agg.items(), key=lambda kv: (kv[0][0], -kv[1]["hits"], kv[0][1])):
        rows.append([date_iso, category, bot, entry["hits"], len(entry["paths"]), top_paths(entry["paths"])])
    return rows


def referral_rows(date_iso, agg):
    rows = []
    for source, paths in sorted(agg.items(), key=lambda kv: -sum(kv[1].values())):
        rows.append([date_iso, source, sum(paths.values()), top_paths(paths)])
    return rows


def upsert_csv(path, header, new_rows, dates):
    """Replace rows for `dates` in the CSV at `path` with new_rows (idempotent)."""
    existing = []
    if os.path.exists(path):
        with open(path, newline="", encoding="utf-8") as fh:
            reader = csv.reader(fh)
            next(reader, None)
            existing = [r for r in reader if r and r[0] not in dates]
    combined = existing + new_rows
    combined.sort(key=lambda r: r[0])  # stable: keeps the order within a date
    tmp = path + ".tmp"
    with open(tmp, "w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(header)
        writer.writerows(combined)
    os.replace(tmp, path)


def print_day(date_iso, crawlers_day, referrals_day):
    print("AI crawler report for %s" % date_iso)
    if not crawlers_day:
        print("  AI crawler hits: none")
    else:
        by_cat = Counter()
        for (category, _bot), entry in crawlers_day.items():
            by_cat[category] += entry["hits"]
        for category in ("ai_training", "ai_search", "ai_user_fetch", "search_engine"):
            if category in by_cat:
                print("  %-14s %6d hits" % (category, by_cat[category]))
        for (category, bot), entry in sorted(crawlers_day.items(), key=lambda kv: -kv[1]["hits"]):
            print("    %-22s %-14s hits=%-6d pages=%-4d top=%s" % (
                bot, category, entry["hits"], len(entry["paths"]), top_paths(entry["paths"])))
    total_visits = sum(sum(c.values()) for c in referrals_day.values())
    print("  AI assistant referral visits (human, HTML): %d" % total_visits)
    for source, paths in sorted(referrals_day.items(), key=lambda kv: -sum(kv[1].values())):
        print("    %-22s visits=%-5d landing=%s" % (source, sum(paths.values()), top_paths(paths)))


def main(argv=None):
    parser = argparse.ArgumentParser(description="AI crawler and AI referral report from nginx logs.")
    parser.add_argument("--log-glob", default=DEFAULT_LOG_GLOB,
                        help="glob for plain and .gz access logs (default: %(default)s)")
    parser.add_argument("--out-dir", default=DEFAULT_OUT_DIR,
                        help="directory for the CSV files (default: %(default)s)")
    parser.add_argument("--date", help="target date YYYY-MM-DD (default: yesterday, local time)")
    parser.add_argument("--days", type=int, help="summarise the last N full days ending yesterday; stdout only, no CSV")
    args = parser.parse_args(argv)

    yesterday = dt.date.today() - dt.timedelta(days=1)
    if args.days is not None:
        if args.days < 1:
            parser.error("--days must be at least 1")
        if args.date:
            parser.error("use either --date or --days, not both")
        wanted = [(yesterday - dt.timedelta(days=i)).isoformat() for i in range(args.days)]
        wanted.sort()
    else:
        if args.date:
            try:
                target = dt.datetime.strptime(args.date, "%Y-%m-%d").date()
            except ValueError:
                parser.error("--date must be YYYY-MM-DD")
        else:
            target = yesterday
        wanted = [target.isoformat()]

    wanted_set = set(wanted)
    files, skipped, crawlers, referrals = aggregate(args.log_glob, wanted_set)
    if not files:
        print("warning: no log files matched %s" % args.log_glob, file=sys.stderr)

    print("Scanned %d log file(s); skipped %d malformed line(s) in total." % (len(files), skipped))

    if args.days is not None:
        totals = Counter()
        for d in wanted:
            print_day(d, crawlers.get(d, {}), referrals.get(d, {}))
            for (category, _bot), entry in crawlers.get(d, {}).items():
                totals[category] += entry["hits"]
        print("Total %s to %s: %s" % (wanted[0], wanted[-1], ", ".join(
            "%s=%d" % (k, v) for k, v in sorted(totals.items())) or "no AI crawler hits"))
        return 0

    date_iso = wanted[0]
    crawler_out = crawler_rows(date_iso, crawlers.get(date_iso, {}))
    referral_out = referral_rows(date_iso, referrals.get(date_iso, {}))

    os.makedirs(args.out_dir, exist_ok=True)
    upsert_csv(os.path.join(args.out_dir, "ai-crawlers.csv"), CRAWLER_HEADER, crawler_out, wanted_set)
    upsert_csv(os.path.join(args.out_dir, "ai-referrals.csv"), REFERRAL_HEADER, referral_out, wanted_set)

    print_day(date_iso, crawlers.get(date_iso, {}), referrals.get(date_iso, {}))
    print("Wrote %d crawler row(s) and %d referral row(s) for %s to %s" % (
        len(crawler_out), len(referral_out), date_iso, args.out_dir))
    return 0


if __name__ == "__main__":
    sys.exit(main())
