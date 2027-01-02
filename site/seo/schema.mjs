// Structured data: one connected graph per page. Everything in it is also visible on the page.
import { text } from '../lib.mjs';

const isoDate = (d) => (d.length === 10 ? d + 'T12:00:00Z' : d);

export function graph(p, { cfg, posts, cases }) {
  const U = cfg.url, org = { '@id': U + '/#organization' }, site = { '@id': U + '/#website' }, self = p.canonical;
  const list = [
    {
      '@type': 'Organization', ...org, name: cfg.legalName, alternateName: [cfg.name, 'TTL'], url: U + '/', description: cfg.description, email: cfg.email,
      ...(cfg.address && { address: { '@type': 'PostalAddress', ...cfg.address } }),
      ...(cfg.phone && { telephone: cfg.phone }),
      ...(cfg.founder.name && { founder: { '@type': 'Person', name: cfg.founder.name, ...(cfg.founder.linkedin && { sameAs: cfg.founder.linkedin }) } }),
      logo: { '@type': 'ImageObject', '@id': U + '/#logo', url: U + '/assets/brand/logo-512.png', width: 512, height: 512 },
      areaServed: { '@type': 'Country', name: 'United States' }, sameAs: cfg.sameAs,
      contactPoint: { '@type': 'ContactPoint', contactType: 'sales', email: cfg.email, url: U + '/contact/', areaServed: 'US', availableLanguage: 'en' },
      knowsAbout: ['AI agents', 'AI chat and voice assistants', 'Business process automation', 'Legacy system modernization', 'Answer engine optimization', 'CRM setup', 'Marketing automation', 'Social media management', 'Short-form video editing', 'Search engine optimization', 'Google Business Profile', 'Paid advertising', 'Website design'],
    },
    { '@type': 'WebSite', ...site, url: U + '/', name: cfg.legalName, alternateName: cfg.name, inLanguage: 'en-US', publisher: org },
  ];
  if (p.type === 'utility') return { '@context': 'https://schema.org', '@graph': list };

  const crumbs = trail(p);
  const kind = { about: 'AboutPage', contact: 'ContactPage', collection: 'CollectionPage', blog: ['CollectionPage', 'Blog'] }[p.type] ?? 'WebPage';
  const web = { '@type': kind, '@id': self + '#webpage', url: self, name: p.title, description: p.description, inLanguage: 'en-US', isPartOf: site, about: org, dateModified: isoDate(p.modified), primaryImageOfPage: { '@type': 'ImageObject', url: p.share } };
  list.push(web);
  if (crumbs.length > 1) {
    web.breadcrumb = { '@id': self + '#breadcrumb' };
    list.push({ '@type': 'BreadcrumbList', '@id': self + '#breadcrumb', itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: U + (href ?? p.url) })) });
  }
  if (p.service) {
    list.push({ '@type': 'Service', '@id': self + '#service', name: p.service, serviceType: p.service, description: p.description, url: self, provider: org, areaServed: { '@type': 'Country', name: 'United States' } });
    web.mainEntity = { '@id': self + '#service' };
  }
  if (p.article) {
    list.push({ '@type': p.type === 'post' ? 'BlogPosting' : 'Article', '@id': self + '#article', headline: p.article.headline, description: p.description, image: p.share, datePublished: isoDate(p.article.published), dateModified: isoDate(p.article.modified), articleSection: p.article.section, inLanguage: 'en-US', mainEntityOfPage: { '@id': self + '#webpage' }, author: cfg.founder.name && p.type === 'post' ? { '@type': 'Person', name: cfg.founder.name, url: U + '/about/' } : org, publisher: org });
  }
  if (p.type === 'blog') web.blogPost = posts.map((x) => ({ '@type': 'BlogPosting', headline: x.title, url: `${U}/blog/${x.slug}/`, datePublished: isoDate(x.datePublished), author: org }));
  if (p.url === '/case-studies/') web.mainEntity = { '@type': 'ItemList', itemListElement: cases.items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.title, url: `${U}/case-studies/${c.slug}/` })) };

  const qas = [...p.html.matchAll(/class="qb"[^>]*><span>([\s\S]*?)<\/span>[\s\S]*?<p class="qa">([\s\S]*?)<\/p>/g)];
  if (qas.length) list.push({ '@type': 'FAQPage', '@id': self + '#faq', isPartOf: { '@id': self + '#webpage' }, mainEntity: qas.map((m) => ({ '@type': 'Question', name: text(m[1]), acceptedAnswer: { '@type': 'Answer', text: text(m[2]) } })) });
  return { '@context': 'https://schema.org', '@graph': list };
}

/** Breadcrumbs: read from the page when it shows them, otherwise from the address. */
export function trail(p) {
  const m = p.html.match(/<p class="crumb">([\s\S]*?)<\/p>/);
  if (m) return [...m[1].matchAll(/<a href="([^"]+)">([\s\S]*?)<\/a>|<span aria-current="page">([\s\S]*?)<\/span>/g)].map((x) => (x[1] ? [text(x[2]), x[1]] : [text(x[3])]));
  if (p.type === 'case') return [['Home', '/'], ['Case studies', '/case-studies/'], [p.article.headline]];
  if (p.type === 'book') return [['Home', '/'], ['Book a call']];
  return [['Home', '/']];
}
