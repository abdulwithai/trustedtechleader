import { SITE } from '@/lib/site';

/** Site Organization node. Defined once in src/app/page.tsx; other pages reference it by @id only. */
export const ORGANIZATION_REF = {
  '@type': 'Organization',
  '@id': `${SITE.url}/#organization`,
  name: SITE.name,
  url: SITE.url,
} as const;

/** Absolute URL for a route path such as '/about/'. */
export const absoluteUrl = (path: string): string => `${SITE.url}${path}`;

/**
 * WebPage-family node for a page. `path` must end with a slash. `title` and `description` are the page's own
 * metadata values, so the JSON-LD matches the page's <title> and meta description.
 */
export function pageSchema(opts: {
  type: 'WebPage' | 'AboutPage' | 'ContactPage' | 'CollectionPage';
  path: string;
  title: string;
  description: string;
  extra?: Record<string, unknown>;
}) {
  const url = absoluteUrl(opts.path);
  return {
    '@context': 'https://schema.org',
    '@type': opts.type,
    '@id': `${url}#webpage`,
    url,
    name: `${opts.title} | ${SITE.name}`,
    description: opts.description,
    inLanguage: 'en-US',
    publisher: ORGANIZATION_REF,
    ...opts.extra,
  };
}

/** Serialised for dangerouslySetInnerHTML in a <script type="application/ld+json">, same escaping as the blog pages. */
export const jsonLdHtml = (data: object) => ({ __html: JSON.stringify(data).replace(/</g, '\\u003c') });
