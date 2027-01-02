// One small moving picture per service, so a visitor sees what it does before reading.
// Used in the top bar menus, on /marketing/ and on /services/. Styles: "Scenes" in site.css. Playback: ui.js.
// Each one plays once, then rests on its finished state. That state is also what people with reduced motion get.
const at = (s, more = '') => `style="--d:${s}s${more ? ';' + more : ''}"`;
const svg = (d, n = 20) => `<svg class="ic" aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24">${d}</svg>`;
const OK = '<path d="M5 12.500l4.500 4.500L19 7.500"/>', NO = '<path d="M6 6l12 12M18 6L6 18"/>';
const PERSON = '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3.500-7 8-7s8 2 8 7"/>';
const PHONE = '<path d="M6 3h3l2 5-2.500 1.500a12 12 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3C10 21 3 14 3 6a3 3 0 0 1 3-3z"/>';
const line = (w) => `<i class="ln" style="width:${w}%"></i>`;
const img = (k, pos = '50% 30%') => `<img src="@img/${k}" alt="" style="object-position:${pos}">`;
const ok = (s, more = '') => `<i class="bdg pop" ${at(s, more)}>${svg(OK, 14)}</i>`;

// name: [what it shows, background, picture]
const SCENES = {
  social: ['Posts and videos filling a business’s social media page', 'y', `<div class="s-feed">${[['shop', '82% 30%'], ['found'], ['automation', '70% 40%'], ['realestate'], ['voice'], ['first']].map(([k, p], i) => `<span class="pop" ${at(0.1 + i * 0.22)}>${img(k, p)}${i % 3 === 0 ? `<i class="ply">${svg('<path d="M9 6v12l9-6z"/>', 16)}</i>` : ''}</span>`).join('')}</div><i class="bdg big r pop" ${at(1.6, 'right:-8px;top:-8px')}>${svg('<path d="M12 20C5 15 3 11.500 3 8.500A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 9 1.500C21 11.500 19 15 12 20z"/>', 20)}</i>`],
  remake: ['A plain video turning into an edited one with a caption and a button', 'l', `<div class="s-ph"><div class="bf">${img('shop', '50% 50%')}</div><div class="af wipe" ${at(0.5)}>${img('shop', '82% 30%')}</div><b class="pop" ${at(1.4)}>Framed in a day</b><em class="pop" ${at(1.8)}>Book a visit</em></div><i class="tg" style="left:0;top:12px">Before</i><i class="tg u pop" ${at(1.2, 'right:0;top:12px')}>After</i>`],
  ads: ['Two ads tested side by side. The weaker one stops and the stronger one stays', 'l', `<div class="s-two"><div class="bx fade" ${at(1.4)}>${img('modern', '40% 40%')}<p class="nm">Ad A</p><i class="br"><i class="gx" ${at(0.5, 'width:28%')}></i></i></div><div class="bx">${img('first')}<p class="nm">Ad B</p><i class="br"><i class="gx" ${at(0.5, 'width:92%')}></i></i></div></div><i class="tg pop" ${at(1.5, 'left:10px;top:10px')}>Stop</i><i class="tg u pop" ${at(1.8, 'right:10px;top:10px')}>Keep</i>`],
  found: ['A buyer asks an AI for a plumber, and your business is one of the names in the answer', 'b', `<p class="say me pop" ${at(0.1)}>Best plumber near me?</p><div class="bx s-ans pop" ${at(0.7)}><p>${line(62)}</p><p class="hl pop" ${at(1.3)}><b>Your business</b></p><p>${line(48)}</p></div>`],
  seo: ['Your business moving up a page of search results', 'l', `<p class="bx s-q">${svg('<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/>', 18)}plumber near me</p><div class="bx s-res up" ${at(0.9, '--y:-50px;top:150px')}>${line(70)}${line(46)}</div><div class="bx s-res up" ${at(0.9, '--y:-50px;top:100px')}>${line(58)}${line(74)}</div><div class="bx s-res hl up" ${at(0.9, '--y:100px;top:50px')}><b>Your business</b></div>`],
  maps: ['Your business showing up on a map', 'l', `<div class="s-map"><i style="left:-20px;top:58px;width:300px;transform:rotate(-9deg)"></i><i style="left:-10px;top:120px;width:290px;transform:rotate(7deg)"></i><i style="left:-10px;top:96px;width:230px;transform:rotate(78deg)"></i>${[[34, 22], [206, 84]].map(([x, y]) => `<u style="left:${x}px;top:${y}px"></u>`).join('')}</div><i class="s-pin drop" ${at(0.4)}>${svg('<path d="M12 22c-4-5-8-8.500-8-13a8 8 0 0 1 16 0c0 4.500-4 8-8 13z" fill="currentColor"/><circle cx="12" cy="9" r="3" fill="#FFFFFF" stroke="none"/>', 62)}</i><div class="bx s-open pop" ${at(1.1)}><b>Your business</b><span>Open now</span></div>`],
  web: ['A visitor taps the call button on a website, and the call comes in', 'y', `<div class="bx s-web"><p class="bar"><i></i><i></i><i></i></p><div class="tx2"><b>Leaking tap?</b>${line(80)}${line(56)}<em>Call now</em></div>${img('voice')}</div><i class="s-tap tap" ${at(0.7)}></i><p class="tg u s-new pop" ${at(1.5)}>${svg(PHONE, 16)}New call</p>`],
  crm: ['A lead moving across a board from new to won', 'l', `<div class="s-crm">${['New', 'Quoted', 'Won'].map((t) => `<div><p>${t}</p></div>`).join('')}</div><span class="bx s-c" style="left:6px;top:96px">${line(80)}${line(50)}</span><span class="bx s-c" style="left:93px;top:36px">${line(70)}${line(56)}</span><span class="bx s-c hl won" ${at(0.5, 'left:180px;top:36px')}><b>Deck repair</b></span>${ok(2.2, 'right:-4px;top:26px')}`],
  auto: ['A customer writes at night and gets a reply without anyone at the desk', 'k', `<p class="s-time">9:14 PM</p><p class="say pop" ${at(0.2)}>Can I get a quote?</p><p class="say me hl pop" ${at(1)}>Got it. Can we call at 8:30?</p><p class="tg pop" ${at(1.6, 'right:0;bottom:0')}>${svg(OK, 14)}Sent by itself</p>`],
  agents: ['An AI fills in an order, then a person approves it', 'l', `<div class="bx s-form">${[['Customer', 76], ['Items', 92], ['Total', 48]].map(([t, w], i) => `<p><span>${t}</span><i class="gx" ${at(0.2 + i * 0.4, `width:${w}%`)}></i></p>`).join('')}<em>Approve</em><em class="g pop" ${at(1.9)}>${svg(OK, 16)}Approved by you</em></div>`],
  voice: ['A call is answered by voice and ends with a booking', 'b', `<i class="s-call">${svg(PHONE, 30)}<u class="ring" ${at(0.1)}></u></i><div class="s-wav">${[30, 58, 84, 46, 96, 62, 100, 54, 80, 40, 66, 28].map((h, i) => `<i class="gy" ${at(0.4 + i * 0.07, `height:${h}%`)}></i>`).join('')}</div><p class="bx s-bk pop" ${at(1.6)}>${svg(OK, 18)}<b>Booked: Tuesday, 3:00</b></p>`],
  first: ['Many jobs on a board, with one picked to start with', 'y', `<div class="s-grid">${Array.from({ length: 12 }, (_, i) => (i === 5 ? `<span class="on pop" ${at(0.7)}>${svg(OK, 26)}</span>` : `<span>${line(70)}</span>`)).join('')}</div><p class="tg u pop" ${at(1.3, 'left:50%;bottom:-4px;translate:-50% 0')}>Start with one job</p>`],
  team: ['An AI engineer joining your team', 'k', `<div class="s-team">${[0, 1, 2].map(() => `<span>${svg(PERSON, 28)}</span>`).join('')}<span class="on slide" ${at(0.5)}>${svg(PERSON, 28)}</span></div><div class="bx s-code">${[64, 84, 46].map((w, i) => `<i class="gx" ${at(1.1 + i * 0.25, `width:${w}%`)}></i>`).join('')}</div>`],
  process: ['An email becomes an order and then an invoice, one step after another', 'l', `<i class="s-rail"><i class="gx" ${at(0.3, 'width:100%')}></i></i><div class="s-steps">${[['Email', '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 7l9 7 9-7"/>'], ['Order', '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>'], ['Invoice', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>']].map(([t, d], i) => `<div><span class="bx">${svg(d, 30)}${ok(0.4 + i * 0.5)}</span><b>${t}</b></div>`).join('')}</div>`],
  modern: ['Old software replaced one part at a time', 'l', `<div class="s-old">${['Orders', 'Stock', 'Billing', 'Reports'].map((t, i) => `<p><span>${t}</span><span class="nw wipe" ${at(0.4 + i * 0.5)}>${t}${svg(OK, 18)}</span></p>`).join('')}</div>`],
  security: ['An AI allowed into email and files, and blocked from the bank account', 'k', `<i class="s-ai">AI</i>${[['Email', 1], ['Files', 1], ['Bank', 0]].map(([t, y], i) => `<i class="s-ln gx${y ? '' : ' no'}" ${at(0.3 + i * 0.4, `top:${33 + i * 65}px`)}></i><p class="bx s-to" style="top:${10 + i * 65}px"><b>${t}</b><i class="bdg${y ? '' : ' no'} pop" ${at(0.7 + i * 0.4)}>${svg(y ? OK : NO, 14)}</i></p>`).join('')}`],
};

const spans = (h) => h.replace(/<(\/?)(?:div|p)(?=[\s>])/g, '<$1span');
const draw = (k, attrs, tag) => `<div class="sn on ${SCENES[k][1]}" ${attrs}><div class="st">${SCENES[k][2]}</div>${tag ? '<i class="tg ex">Example</i>' : ''}</div>`;
/** The picture at the top of a service card. */
export const scene = (k) => `<div class="vis">${draw(k, `role="img" aria-label="Example: ${SCENES[k][0]}."`, true)}</div>`;

// The two picture menus: link, scene, name, one short line.
const MENUS = {
  svc: [
    ['/services/ai-agents/', 'agents', 'AI agents', 'Finish a job, then ask for your OK'],
    ['/services/ai-systems/', 'voice', 'Chat and voice assistants', 'Pick up when your team can’t'],
    ['/services/first-ai-project/', 'first', 'Your first AI project', 'One job, built and tested'],
    ['/services/ai-engineers/', 'team', 'AI engineers', 'Extra hands for your tech team'],
    ['/services/process-automation/', 'process', 'Process automation', 'Orders, invoices and paperwork'],
    ['/services/system-modernization/', 'modern', 'System modernization', 'Replace aging software in stages'],
    ['/services/ai-security/', 'security', 'AI security', 'Check what your AI can reach'],
  ],
  mkt: [
    ['/services/social-media/', 'social', 'Social media management', 'New posts every month'],
    ['/services/social-media/#remake', 'remake', 'Free video remake', 'We re-edit one of yours'],
    ['/services/paid-ads/', 'ads', 'Paid ads', 'On Meta and Google'],
    ['/services/get-found/', 'found', 'Get Found in AI answers', 'Be named when buyers ask'],
    ['/services/seo/', 'seo', 'SEO', 'Show up in Google'],
    ['/services/google-business-profile/', 'maps', 'Google Business Profile', 'Look right on the map'],
    ['/services/web-design-and-build/', 'web', 'Website design', 'Turn visits into calls'],
    ['/services/crm-setup-and-management/', 'crm', 'CRM setup', 'Every lead in one place'],
    ['/services/automation/', 'auto', 'Marketing automation', 'Follow-ups sent on time'],
  ],
};
/** The tiles of a menu. Each picture moves when its tile is pointed at (ui.js). */
export const menuTiles = (menu) => `<ul class="mts">${MENUS[menu].map(([u, k, name, d]) => `<li><a class="mt" href="${u}" data-click="close"><span class="th" aria-hidden="true">${spans(draw(k, '')).replace('sn on', 'sn')}</span><b>${name}</b><span class="sm">${d}</span></a></li>`).join('\n')}
<li><a class="mt ask" href="/book/" data-click="close"><span class="th"><span class="btn btn-p btn-s">Book a call</span></span><b>Not sure where to start?</b><span class="sm">We’ll help you pick</span></a></li></ul>`;
