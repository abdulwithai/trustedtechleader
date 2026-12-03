import type { Metadata } from 'next';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import CardGrid from '@/components/layout/CardGrid';
import { BLOG_POSTS, blogUrl, formatBlogDate } from '@/lib/blog';
import { OG_IMAGE, SITE } from '@/lib/site';
import { ORGANIZATION_REF, jsonLdHtml } from '@/lib/structured-data';
import '@/styles/blog.css';

const title = 'Marketing Blog for Small Businesses';
const description =
  'Plain-language marketing notes for US small businesses: SEO, GEO and AEO, Google Business Profile, hiring a marketing partner and how a monthly plan works.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/blog/', types: { 'application/rss+xml': '/blog/feed.xml' } },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/blog/', images: [OG_IMAGE] },
};

const breadcrumb = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE.url}/` },
    { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE.url}/blog/` },
  ],
};

const blog = {
  '@context': 'https://schema.org',
  '@type': 'Blog',
  '@id': `${SITE.url}/blog/#blog`,
  url: `${SITE.url}/blog/`,
  name: `${title} | ${SITE.name}`,
  description,
  inLanguage: 'en-US',
  publisher: ORGANIZATION_REF,
  blogPost: BLOG_POSTS.map((post) => ({
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    url: blogUrl(post.slug),
    datePublished: post.datePublished,
    dateModified: post.dateModified,
    author: { ...ORGANIZATION_REF, name: SITE.name },
    publisher: { ...ORGANIZATION_REF, name: SITE.name },
    image: `${SITE.url}${OG_IMAGE}`,
  })),
};

export default function BlogIndexPage() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(breadcrumb)} />
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(blog)} />

      <Section narrow className="blog-hero">
        <p className="eyebrow">Blog</p>
        <h1>Marketing notes for small businesses</h1>
        <p className="lead">
          Plain-language guides on search, your Google listing, hiring a marketing partner and how a monthly plan works. No hype and no
          promised rankings.
        </p>
      </Section>

      <Section aria-labelledby="posts-heading">
        <h2 id="posts-heading" className="visually-hidden">All posts</h2>
        <CardGrid cols={2} as="ul" className="blog-grid">
          {BLOG_POSTS.map((post) => (
            <li key={post.slug}>
              <article className="card blog-card">
                <p className="blog-chip">{post.category}</p>
                <h3 className="blog-card__title">
                  <Link href={`/blog/${post.slug}/`}>{post.title}</Link>
                </h3>
                <p className="blog-card__desc">{post.description}</p>
                <p className="blog-card__meta">
                  <time dateTime={post.datePublished}>{formatBlogDate(post.datePublished)}</time>
                  <span aria-hidden="true"> · </span>
                  <span>{post.readingMinutes} min read</span>
                </p>
              </article>
            </li>
          ))}
        </CardGrid>
      </Section>

      <CTABand />
    </PageShell>
  );
}
