import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import CTABand from '@/components/CTABand';
import CardGrid from '@/components/layout/CardGrid';
import { BLOG_POSTS, blogUrl, formatBlogDate, getPost, type BlogBlock, type InlineLink } from '@/lib/blog';
import { OG_IMAGE, SITE } from '@/lib/site';
import '@/styles/blog.css';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) return {};
  const url = `/blog/${post.slug}/`;
  const metaTitle = post.metaTitle ?? post.title;
  return {
    title: metaTitle,
    description: post.description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      siteName: SITE.name,
      title: `${metaTitle} | ${SITE.name}`,
      description: post.description,
      url,
      images: [OG_IMAGE],
      publishedTime: post.datePublished,
      modifiedTime: post.dateModified,
    },
  };
}

/** Stable anchor id for an h2 or h3, built from its text. */
function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Splits paragraph text around its inline links. Links whose text is missing are skipped. */
function renderInline(text: string, links: InlineLink[] = []) {
  const found = links
    .map((link) => ({ ...link, at: text.indexOf(link.text) }))
    .filter((link) => link.at >= 0)
    .sort((a, b) => a.at - b.at);
  const nodes: ReactNode[] = [];
  let cursor = 0;
  found.forEach((link, i) => {
    if (link.at < cursor) return;
    nodes.push(text.slice(cursor, link.at));
    nodes.push(
      link.external ? (
        <a key={i} href={link.href} target="_blank" rel="noopener">
          {link.text}
        </a>
      ) : (
        <Link key={i} href={link.href}>
          {link.text}
        </Link>
      ),
    );
    cursor = link.at + link.text.length;
  });
  nodes.push(text.slice(cursor));
  return nodes;
}

function renderBlock(block: BlogBlock, index: number) {
  switch (block.type) {
    case 'p':
      return <p key={index}>{renderInline(block.text, block.links)}</p>;
    case 'related':
      return (
        <nav key={index} aria-label="Related pages" className="blog-related">
          <p className="blog-related__title">Related</p>
          <ul>
            {block.items.map((item) => (
              <li key={item.href}>
                <Link href={item.href}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      );
    case 'h2':
      return <h2 key={index} id={headingId(block.text)}>{block.text}</h2>;
    case 'h3':
      return <h3 key={index} id={headingId(block.text)}>{block.text}</h3>;
    case 'ul':
      return (
        <ul key={index}>
          {block.items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      );
    case 'ol':
      return (
        <ol key={index}>
          {block.items.map((item) => <li key={item}>{item}</li>)}
        </ol>
      );
  }
}

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) notFound();

  const url = blogUrl(post.slug);
  const others = BLOG_POSTS.filter((p) => p.slug !== post.slug);

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE.url}/` },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE.url}/blog/` },
      { '@type': 'ListItem', position: 3, name: post.title, item: url },
    ],
  };

  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: post.description,
    datePublished: post.datePublished,
    dateModified: post.dateModified,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    url,
    inLanguage: 'en-US',
    articleSection: post.category,
    author: { '@id': `${SITE.url}/#organization`, name: SITE.name },
    publisher: { '@id': `${SITE.url}/#organization`, name: SITE.name },
    image: `${SITE.url}${OG_IMAGE}`,
  };

  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(article).replace(/</g, '\\u003c') }} />

      <Section narrow className="blog-post-hero">
        <nav aria-label="Breadcrumb" className="blog-crumbs">
          <ol>
            <li><Link href="/">Home</Link></li>
            <li><Link href="/blog/">Blog</Link></li>
            <li aria-current="page">{post.title}</li>
          </ol>
        </nav>
        <p className="eyebrow">{post.category}</p>
        <h1>{post.title}</h1>
        <p className="blog-meta">
          <time dateTime={post.datePublished}>{formatBlogDate(post.datePublished)}</time>
          <span aria-hidden="true"> · </span>
          <span>{post.readingMinutes} min read</span>
        </p>
      </Section>

      <Section narrow className="blog-article">
        <div className="blog-prose">
          {post.body.map((block, i) => renderBlock(block, i))}
        </div>
      </Section>

      {others.length > 0 ? (
        <Section tone="tint" aria-labelledby="more-heading">
          <h2 id="more-heading">More from the blog</h2>
          <CardGrid cols={3} as="ul" className="blog-grid">
            {others.map((other) => (
              <li key={other.slug}>
                <article className="card blog-card">
                  <p className="blog-chip">{other.category}</p>
                  <h3 className="blog-card__title">
                    <Link href={`/blog/${other.slug}/`}>{other.title}</Link>
                  </h3>
                  <p className="blog-card__desc">{other.description}</p>
                  <p className="blog-card__meta">
                    <time dateTime={other.datePublished}>{formatBlogDate(other.datePublished)}</time>
                    <span aria-hidden="true"> · </span>
                    <span>{other.readingMinutes} min read</span>
                  </p>
                </article>
              </li>
            ))}
          </CardGrid>
        </Section>
      ) : null}

      <CTABand />
    </PageShell>
  );
}
