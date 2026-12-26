// Pieces shared by every template. Plain functions that return HTML.
import { esc } from '../lib.mjs';

const P = {
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  pin: '<path d="M12 21c-4-5-7-8-7-12a7 7 0 0 1 14 0c0 4-3 7-7 12z"/><circle cx="12" cy="9" r="2.500"/>',
};
export const ic = (k, s = 20, c = '') => `<svg class="ic${c ? ' ' + c : ''}" aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24">${P[k]}</svg>`;
export const ARW = ic('arrow', 18, 'arw');
export const dot = (k = '') => `<i class="dot${k ? ' ' + k : ''}"></i>`;

export const crumb = (items) => `<p class="crumb">${items.map(([label, href], i) => (href ? `<a href="${href}">${esc(label)}</a>` : `<span aria-current="page">${esc(label)}</span>`) + (i < items.length - 1 ? '<span aria-hidden="true">/</span>' : '')).join('')}</p>`;
export const hdg = (h, p = '') => `<div class="hdg rv"><h2>${h}</h2>${p ? `<p class="lead">${p}</p>` : ''}</div>`;
export const sec = (inner, attrs = '') => `<section class="sec"${attrs ? ' ' + attrs : ''}><div class="wrap">${inner}</div></section>`;
export const cta = (second = '') => `<div class="cta"><a class="btn btn-p" href="#book">Book a call${ARW}</a>${second}</div>`;
/** Links to the parts of a long page: a list beside the text, or a fold above it on a phone. */
export const toc = (list) => `<div class="t-toc"><nav aria-label="On this page"><p class="x-k">On this page</p><ol>${list}</ol></nav></div><details class="t-mini"><summary>On this page</summary><ol>${list}</ol></details>`;
export const lnk = (href, label) => `<a class="lnk" href="${href}">${label}${ARW}</a>`;
export const pic = (src, alt, w, h, style = '', eager = false) => `<img class="ph" src="${src}" alt="${esc(alt)}" width="${w}" height="${h}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"${style ? ` style="${style}"` : ''}>`;
export const next = (href, label) => sec(`<a class="x-next" href="${href}"><b>${label}</b>${ic('arrow', 28, 'arw')}</a>`);

/** Question list. Uses the same markup on every page, so build.mjs can read it back for structured data. */
export const faq = (heading, items, from = 0) => sec(`<div class="fq"><h2 class="rv">${heading}</h2><ol class="xa-l rv">${items.map((f, i) => qa(f, i + from)).join('')}</ol></div>`, 'id="questions"');
export const qa = (f, i) => `<li${i === 0 ? ' class="on"' : ''} data-bind-class="{q${i}.cls}"><h3><button type="button" class="qb" aria-expanded="${i === 0}" data-bind-aria-expanded="{q${i}.on}" data-click="q${i}.pick"><span>${esc(f.q)}</span><i class="pm"></i></button></h3><div class="ap"><div><p class="qa">${esc(f.a)}</p></div></div></li>`;

export const table = (head, rows) => `<table class="x-tb rv"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map((c, i) => `<td data-l="${head[i + 1]}"><span>${c}</span></td>`).join('')}</tr>`).join('')}</tbody></table>`;

/** A choice list on the left, one panel on the right. All panels are in the HTML. */
export const desk = (group, items) => `<div class="x-box rv"><div class="x-desk"><div class="x-q">${items.map((x, i) => `<button type="button"${i ? '' : ' class="on"'} aria-pressed="${!i}" data-bind-class="{${group}${i}.cls}" data-bind-aria-pressed="{${group}${i}.on}" data-click="${group}${i}.pick">${dot(x.dot ?? 'ok')}<b>${x.label}</b>${x.sub ? `<span>${x.sub}</span>` : ''}</button>`).join('')}</div><div aria-live="polite">${items.map((x, i) => `<div class="x-p t-pan" data-show="${group}${i}.on"${i ? ' hidden' : ''}>${x.panel}</div>`).join('')}</div></div></div>`;

export const PROMISES = ['You talk to the founder, not a sales team.', 'It’s free and takes 20 minutes.', 'You leave with a clear first step, and a quote if you want one.'];
export const book = (h, p, placeholder = 'Example: retyping orders from email into our system', list = PROMISES) => `<section id="book" class="sec last"><div class="wrap"><div class="bk"><div><h2>${h}</h2><p class="lead" style="margin-top:20px">${p}</p><ul class="exp">${list.map((x) => `<li>${ic('check')}<span>${x}</span></li>`).join('')}</ul></div><!-- form: ${placeholder} --></div></div></section>`;

export const form = (placeholder, label = 'What would you hand off first?', to = '') => `<div class="form"><form data-book-form${to ? ` data-to="${to}"` : ''} novalidate>
<div class="f2"><div class="fld"><label for="f-name">Your name</label><input id="f-name" name="name" type="text" autocomplete="name" maxlength="100" required aria-describedby="f-name-er"><span class="er" id="f-name-er" role="alert" hidden>Enter your name.</span></div>
<div class="fld"><label for="f-mail">Work email</label><input id="f-mail" name="email" type="email" autocomplete="email" maxlength="200" required aria-describedby="f-mail-er"><span class="er" id="f-mail-er" role="alert" hidden>Enter an email like name@company.com.</span></div></div>
<div class="fld"><label for="f-co">Company <span class="opt">(optional)</span></label><input id="f-co" name="company" type="text" autocomplete="organization" maxlength="150"></div>
<div class="fld"><label for="f-job">${label} <span class="opt">(optional)</span></label><textarea id="f-job" name="need" rows="3" maxlength="1000" placeholder="${esc(placeholder)}"></textarea></div>
<button type="submit" class="btn btn-p">Pick a time${ARW}</button><p class="xs">Next, you’ll choose a time in our calendar. Nothing is sent until you confirm it there.</p>
<noscript><p class="xs">This form needs JavaScript. You can email <a href="mailto:hello@trustedtechleader.com">hello@trustedtechleader.com</a> instead.</p></noscript></form></div>`;
