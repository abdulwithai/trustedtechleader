// Privacy, Terms and "Your privacy choices".
// The wording that counts is in content/privacy.html and content/terms.html. The short notes below are a plain summary of it:
// if you change the wording, read the matching note again.
import { crumb, ic, toc } from './parts.mjs';

const OV = {
  privacy: {
    lead: 'What we collect, why, and how to get it removed.',
    top: [['We don’t sell your information', 'And we don’t use this site to show you ads.'], ['You decide about analytics', 'Turn it on or off whenever you like. The site works either way.'], ['You can ask us to delete it', 'One email is enough: hello@trustedtechleader.com.']],
    notes: {
      'who-we-are': 'We’re TrustedTechLeader. This page covers this website and the calls you book on it.',
      'information-you-give-us': 'What you type into a form, an email, the chat or a booking. We ask for what we need to reply.',
      'information-collected-automatically': 'The server sees your IP address and browser, like any website. Google Analytics counts visits when analytics is on.',
      'how-we-use-information': 'To answer you, run your call, do the work you hire us for and keep the site working.',
      cookies: 'In Europe, the UK and Switzerland, analytics stays off until you accept. Elsewhere it’s on until you turn it off.',
      'how-we-share-information': 'Only with the companies that run our email, calendar, hosting, analytics and messages, or when the law requires it.',
      'how-long-we-keep-information': 'As long as we need it. You can ask us to delete it sooner.',
      'your-choices': 'Email us to see, correct or delete what we have.',
      'your-state-privacy-rights': 'Several states give you extra rights. We explain how to use them, and how to appeal if we say no.',
      children: 'This site is for businesses, not children.',
      'third-party-links': 'Other sites have their own rules.',
      security: 'We take sensible care. Nobody can promise perfect security.',
      'changes-to-this-policy': 'If something important changes, we’ll say so.',
    },
  },
  terms: {
    lead: 'The agreement between you and us when you use this site or hire us.',
    top: [['Nothing starts without your OK', 'You get the scope and the price in writing first.'], ['Your accounts are yours', 'So is your customer data. We only use them to do the work.'], ['Monthly plans end with 30 days’ notice', 'There’s no long contract.']],
    notes: {
      agreement: 'Using the site, booking a call or hiring us means you accept these terms.',
      'our-services': 'Your written quote says exactly what you’re getting. If it disagrees with this page about scope or fees, a signed proposal wins.',
      'fees-and-billing': 'Monthly work is billed in advance. Software and ad costs go straight from you to those companies.',
      'your-responsibilities': 'Give us correct information, check things before they go live, and follow the rules for messaging your customers.',
      'your-accounts-and-data': 'You own them. We use our access only to do the work.',
      'third-party-platforms': 'Google, Meta and the CRM companies make their own rules, and we can’t control them.',
      'no-guarantee-of-results': 'We’ll do the work with care. We can’t promise rankings, leads or sales.',
      'intellectual-property': 'What we make for you is yours once it’s paid for. The tools and templates we already had stay ours.',
      confidentiality: 'We keep your business information private.',
      'website-and-booking': 'Read it, link to it, share it. Please don’t copy or attack it. A booked call isn’t a contract.',
      disclaimers: 'The website is provided as it is.',
      'limitation-of-liability': 'If something goes wrong, there’s a limit on what we’d owe: the fees from the three months before.',
      indemnity: 'If material you gave us, or a message you asked us to send, causes a claim, you cover it. Not if it was our fault.',
      termination: 'Either of us can end a monthly plan with 30 days’ notice.',
      'dispute-resolution': 'Talk to us first. We’ll try to sort it out.',
      'changes-to-these-terms': 'If you keep using the site after a change, the new version applies.',
      'general-terms': 'This page and your signed quote are the whole agreement.',
    },
  },
};
const mail = (s) => s.replace('hello@trustedtechleader.com', '<a href="mailto:hello@trustedtechleader.com">hello@trustedtechleader.com</a>');

export function legal(kind, title, html, label) {
  const o = OV[kind], date = html.match(/Last updated: [A-Z]\w+ \d+, \d{4}/)[0], used = new Set();
  const index = html.match(/<nav class="legal-index"[^>]*>([\s\S]*?)<\/nav>/)[1].replace(/<\/?ul>/g, '');
  let body = html.slice(html.indexOf('<div class="legal-body"')).replace(/^<div[^>]*>/, '').replace(/(?:\s*<\/(?:div|section)>)+\s*$/, '') + '</section>';
  body = body.replace(/<h2 id="legal-([\w-]+)">([\s\S]*?)<\/h2>/g, (m, id) => { if (!o.notes[id]) return m; used.add(id); return `${m}<p class="l-short"><b>In short</b> ${o.notes[id]}</p>`; });
  // The opening label of a paragraph, such as "Contact form.", in bold. The words stay as they are.
  body = body.replace(/<(li|p)>(Email|Contact form|Booking a call|Free AI security audit|Client information|Demo agent|Website chat|Global Privacy Control|Service providers|Legal reasons|Business transfers|Advertising|Ad spend, software and platform fees)(\.| are not part of our fee\.) /g, '<$1><strong>$2$3</strong> ');
  for (const k of Object.keys(o.notes)) if (!used.has(k)) throw new Error(`Legal note without a section: ${kind} ${k}`);
  return `<section class="hero inner"><div class="wrap">${crumb([['Home', '/'], [label]])}<div class="l-hd"><h1>${title}</h1><div><p class="lead">${o.lead}</p><p class="sm">${date}</p></div></div><ul class="l-three">${o.top.map(([a, b]) => `<li><b>${a}</b><span>${mail(b)}</span></li>`).join('')}</ul></div></section>
<div class="wrap t-art last">${toc(index)}<div class="prose l-prose"><p class="l-say">The lines marked “In short” are there to help you read. The full text under them is what applies.${kind === 'privacy' ? ' To change your analytics setting, go to <a href="/privacy-choices/">your privacy choices</a>.' : ''}</p>${body}</div></div>`;
}

export const privacyChoices = () => `<section class="hero inner last"><div class="wrap">${crumb([['Home', '/'], ['Your privacy choices']])}<div class="l-ch"><div><h1>Your privacy choices</h1><p class="lead">There’s one thing to decide here: whether we may count your visit. The site works the same either way.</p></div>
<div class="l-panel" data-choices><div class="l-row"><div><h2>Analytics</h2><p class="sm">Google Analytics tells us which pages get read. It uses cookies.</p></div><button type="button" role="switch" class="l-sw" aria-checked="false" aria-label="Analytics" data-switch hidden><i></i></button></div><p class="l-now" role="status" data-now>To change this setting, turn on JavaScript, or turn on Global Privacy Control in your browser.</p>
<div class="l-row l-off"><div><h2>Advertising</h2><p class="sm">Always off. We don’t run ad tracking on this site, and we don’t sell your information.</p></div><span class="l-tag">Off</span></div></div></div>
<div class="l-more"><div><h2>What happens when you turn it off</h2><ul class="x-li"><li>${ic('check')}<span>No new analytics cookies are set in this browser.</span></li><li>${ic('check')}<span>Google may still receive a small signal with no cookie in it, for example that a page was opened.</span></li><li>${ic('check')}<span>Cookies from earlier visits stay until they expire or you clear them in your browser.</span></li><li>${ic('check')}<span>Your choice is kept in this browser only. On your phone, or after you clear your browser, you’ll need to choose again.</span></li></ul></div>
<div><h2>If your browser already says no</h2><p>Some browsers send a signal called Global Privacy Control. If yours does, we treat it as a “no” unless you change the setting above yourself.</p><p class="sm" data-gpc></p>
<h2>Want your information deleted?</h2><p>If you’ve written to us or booked a call, email <a href="mailto:hello@trustedtechleader.com?subject=Privacy%20request">hello@trustedtechleader.com</a> with “Privacy request” in the subject. Tell us whether you’d like to see it, correct it or have it deleted. We’ll check that it’s really you before we act.</p><p><a href="/privacy/">Read the full privacy policy</a></p></div></div></div></section>`;
