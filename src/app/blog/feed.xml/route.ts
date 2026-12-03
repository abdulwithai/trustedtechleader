import { BLOG_POSTS, blogUrl } from '@/lib/blog';
import { SITE } from '@/lib/site';

export const dynamic = 'force-static';

const FEED_URL = `${SITE.url}/blog/feed.xml`;
const BLOG_INDEX_URL = `${SITE.url}/blog/`;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** RFC-822 date in GMT, as RSS 2.0 expects. Uses the ISO date only, so the output is the same on every build. */
function rfc822(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toUTCString();
}

export async function GET() {
  const lastBuild = BLOG_POSTS.reduce(
    (latest, post) => (post.dateModified > latest ? post.dateModified : latest),
    BLOG_POSTS[0]?.dateModified ?? '',
  );

  const items = BLOG_POSTS.map((post) => {
    const link = blogUrl(post.slug);
    return [
      '    <item>',
      `      <title>${escapeXml(post.title)}</title>`,
      `      <link>${escapeXml(link)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
      `      <pubDate>${rfc822(post.datePublished)}</pubDate>`,
      `      <description>${escapeXml(post.description)}</description>`,
      '    </item>',
    ].join('\n');
  }).join('\n');

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(`${SITE.name} blog`)}</title>`,
    `    <link>${escapeXml(BLOG_INDEX_URL)}</link>`,
    `    <description>${escapeXml('Plain-language notes on SEO, GEO and AEO, Google Business Profile, hiring a marketing partner and how a month-to-month plan works.')}</description>`,
    '    <language>en-us</language>',
    `    <lastBuildDate>${rfc822(lastBuild)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(FEED_URL)}" rel="self" type="application/rss+xml" />`,
    items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
}
