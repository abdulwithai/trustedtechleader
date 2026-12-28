// Loads the content the pages are built from: JSON files, blog markdown and the service list.
import fs from 'node:fs';
import path from 'node:path';
import * as hub from '../templates/hubs.mjs';
import { isLive } from '../templates/updates.mjs';

/** Reads a file under dir, with Windows line endings turned into \n. */
export function readSource(dir, f) {
  return fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');
}

/** Returns { data, live }. In preview, security updates that are not live yet are kept. */
export function loadData(read, preview) {
  const json = (f) => JSON.parse(read(f));
  const cfg = json('site.config.json');
  const live = json('seo/live-2026-12.json');
  const images = json('content/images.json');
  const data = {
    cfg, images, media: json('content/media.json'), industries: json('content/industries.json'), groups: json('content/industry-groups.json'),
    services: Object.fromEntries(json('content/services.json').map((s) => [s.slug, s])), plans: json('content/plans.json'), posts: json('content/blog.json').map((p) => ({ ...p, md: read(`content/blog/${p.slug}.md`) })), updates: json('content/security-updates.json').filter((u) => preview || isLive(u)), cases: json('content/case-studies.json'), related: json('content/related.json'),
    serviceNames: Object.fromEntries(hub.AI.concat([['/services/ai-security/', 'AI security']]).map(([u, navLabel]) => [u.split('/')[2], { navLabel }])),
  };
  // The assistants page has a new name in the menus. Its address and search title stay the same.
  data.services['ai-systems'].navLabel = 'Chat and voice assistants';
  // Services we stopped offering. Their words stay in services.json, their old addresses forward (see deploy/nginx).
  // To bring one back, delete its "retired" line and its redirect.
  data.retired = Object.fromEntries(Object.values(data.services).filter((s) => s.retired).map((s) => [`/services/${s.slug}/`, s.retired]));
  for (const s of Object.values(data.services)) if (s.retired) delete data.services[s.slug];
  data.services['get-found'] = { slug: 'get-found', navLabel: 'Get Found in AI answers', summary: 'Be one of the businesses ChatGPT, Gemini, Perplexity and Google AI name. Also called AEO.' };
  return { data, live };
}
