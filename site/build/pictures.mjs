// Picture and video tags: picks the image file, sizes, srcset and loading.
import fs from 'node:fs';
import path from 'node:path';

/** Rewrites one <img> tag. `first` marks the picture above the fold: it loads first, with high priority. */
function picture(tag, first, images, out) {
  let src = tag.match(/ src="([^"]+)"/)[1], set = '', w, h;
  if (src.startsWith('@img/')) {
    const k = src.slice(5), m = images[k];
    if (!m) throw new Error('Unknown picture ' + src);
    src = `/assets/img/${k}-${m.sizes.at(-1)}.webp`; w = m.w; h = m.h;
    set = m.sizes.map((n) => `/assets/img/${k}-${n}.webp ${n}w`).join(', ');
  } else if (fs.existsSync(path.join(out, src.replace(/\.webp$/, '-800.webp'))) && src.endsWith('.webp')) {
    w = tag.match(/ width="(\d+)"/)?.[1]; h = tag.match(/ height="(\d+)"/)?.[1];
    set = `${src.replace(/\.webp$/, '-800.webp')} 800w, ${src} 1600w`;
  }
  let t = tag.replace(/ src="[^"]+"/, ` src="${src}"`);
  if (w && !/ width=/.test(t)) t = t.replace(/ src=/, ` width="${w}" height="${h}" src=`);
  if (set) t = t.replace(/ src=/, ` srcset="${set}" sizes="${first ? '(max-width: 1320px) 95vw, 1280px' : '(max-width: 760px) 94vw, 640px'}" src=`);
  t = t.replace(/ (loading|fetchpriority|decoding)="[^"]*"/g, '');
  return t.replace(/<img/, `<img ${first ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"`);
}

/** Returns pictures(html, hero): rewrites every picture in html. `hero` says whether the first picture is the hero. */
export function createPictures(images, out) {
  return function pictures(html, hero) {
    let first = hero;
    html = html.replace(/<video[^>]*data-video[^>]*>/, (t) => { first = false; return t.replace('@img/video', '/assets/img/hero.mp4').replace('@img/hero', '/assets/img/hero-1120.webp').replace('<video', '<video muted loop playsinline preload="metadata"'); });
    return html.replace(/<img\b[^>]*>/g, (t) => { const o = picture(t, first && !/class="cs-|logo/.test(t), images, out); first = false; return o; });
  };
}
