// Home services and construction. Headline face: a road-sign condensed.
import { svg, t, times, icon, card, chat, pick, panels, duo, wide, key, EX } from './kit.mjs';

/* ---- roofing: a street after hail ---- */
const HOUSES = [[0, 0], [1, 1], [2, 0], [3, 0], [4, 1], [5, 0]];
const street = (cls, waiting) => `<g class="${cls}">${HOUSES.map(([i]) => { const x = 14 + i * 104, up = i % 2 ? 24 : 0, y = 250 - up, wait = waiting.includes(i); return `<path class="${wait ? 'fy' : 'fo'}" d="M${x - 8} ${y}l54-46 54 46z"/><path d="M${x} ${y}h92v${120 + up}h-92z" class="fw"/><path class="fd" d="M${x + 36} ${y + 62 + up}h22v58h-22z"/><path class="${wait ? 'fy' : 'fp'}" d="M${x + 12} ${y + 20}h18v20h-18zM${x + 62} ${y + 20}h18v20h-18z"/><g transform="translate(${x + 46} ${y - 86})"><path class="${wait ? 'fy' : 'fw'}" d="M-22-22h44v32h-14l-8 10-8-10h-14z"/>${wait ? '<path class="sd w2 fx rd" d="M0-15v11M0 3v0.500"/>' : '<path class="sd w2 fx rd" d="M-9-6l6 6L9-13"/>'}</g>`; }).join('')}</g>`;
const roofArt = pick('roof', 'Compare the day after a storm', ['Phones only', 'With AI answering'],
  svg(640, 380, `<g class="sw w2 rd" opacity=".55">${times(34, (i) => { const x = (i * 97) % 640, y = (i * 53) % 130; return `<path d="M${x} ${y}l-7 18"/>`; })}</g>${street('o1', [0, 1, 3, 4, 5])}${street('o2', [])}<path class="sw w3" d="M0 371h640"/>`) +
  panels(['<p class="n-say"><b>One caller reached you. Five are phoning the next roofer.</b></p>', '<p class="n-say"><b>Six calls, six inspections on the calendar.</b> Address, damage and photos collected.</p>']) + `<p class="n-key"><span>${EX}</span></p>`);

/* ---- HVAC: a thermostat ---- */
const dial = (cls, temp, a, word) => { const r = 150, p = (d) => [200 + r * Math.cos((d * Math.PI) / 180), 200 + r * Math.sin((d * Math.PI) / 180)], [x, y] = p(135 + a), [sx, sy] = p(135); return `<g class="${cls}"><path class="fx so rd" style="stroke-width:20" d="M${sx} ${sy}A${r} ${r} 0 ${a > 180 ? 1 : 0} 1 ${x} ${y}"/><circle cx="${x}" cy="${y}" r="17" class="fw"/>${t(200, 232, temp + '°', 'fw hv', 104, 'middle')}${t(200, 280, word, 'fw', 24, 'middle')}</g>`; };
const thermo = pick('season', 'Pick the weather', ['Heat wave', 'Mild week', 'Hard freeze'],
  svg(400, 400, `<circle cx="200" cy="200" r="194" class="fd"/><circle cx="200" cy="200" r="194" class="fx sw w1" opacity=".3"/><path class="fx sw" opacity=".2" style="stroke-width:20;stroke-linecap:round" d="M94 306A150 150 0 1 1 306 306"/>${dial('o1', 96, 236, 'outside')}${dial('o2', 68, 130, 'outside')}${dial('o3', 14, 28, 'outside')}`, '', 'n-th') +
  panels(['<p class="n-say"><b>Every no-cooling call gets picked up.</b> Homes with small children or older people go to the top of your list.</p>', '<p class="n-say"><b>Tune-up reminders go out.</b> Quiet weeks fill with members who are due.</p>', '<p class="n-say"><b>No-heat calls go straight to whoever is on call.</b> The rest get a morning slot.</p>']), 'n-mid');

const bars = (inner, label) => `<div class="h-year" role="img" aria-label="${label}">${inner}</div>`;

/* ---- plumbing: calls through pipes ---- */
const pipes = svg(560, 470, `<g class="fx rd"><path class="sa" style="stroke-width:30" d="M280 0v110M280 200v40H110v110M280 240h170v110"/><path class="sw" opacity=".35" style="stroke-width:5" d="M272 0v110M272 200v32H102v118M288 232h154v118"/></g>
<g class="fi"><rect x="252" y="96" width="56" height="16" rx="3"/><rect x="252" y="198" width="56" height="16" rx="3"/><rect x="82" y="340" width="56" height="16" rx="3"/><rect x="422" y="340" width="56" height="16" rx="3"/></g>
<rect x="150" y="112" width="260" height="86" rx="10" class="fi"/>${t(280, 149, 'Is water running?', 'fw hv', 25, 'middle')}${t(280, 178, 'AI asks first', 'fo', 20, 'middle')}
${t(74, 306, 'Yes', 'fi hv', 26, 'end')}${t(486, 306, 'No', 'fi hv', 26)}
<rect x="4" y="358" width="212" height="104" rx="10" class="fy"/>${t(110, 402, 'Wake the plumber', 'fi hv', 23, 'middle')}${t(110, 432, 'on call, right now', 'fi', 20, 'middle')}
<rect x="344" y="358" width="212" height="104" rx="10" class="fa"/>${t(450, 402, 'Book tomorrow', 'fw hv', 23, 'middle')}${t(450, 432, 'and let them sleep', 'fw', 20, 'middle')}`, 'A call comes in. If water is running, the plumber on call is woken. If not, the visit is booked for tomorrow.');

/* ---- electrical: a breaker panel you can flip ---- */
const breaker = `<div class="n-brk"><p>Office panel. Go on, flip one.</p>${[['Answer calls', 1], ['Draft quotes', 1], ['Chase quotes', 1], ['Permit forms', 0], ['Review requests', 1], ['Invoice reminders', 0]].map(([w, on]) => `<label>${w}<input type="checkbox"${on ? ' checked' : ''}></label>`).join('')}<p>You decide what’s on. Any job can be switched off, any day.</p></div>`;

/* ---- foundation repair: below ground ---- */
const ground = svg(560, 470, `<path class="fw" d="M120 90h320v150H120z"/><path class="fi" d="M96 96L280 6l184 90z"/><path class="fp" d="M160 130h60v56h-60zM340 130h60v56h-60zM256 140h50v100h-50z"/>
<path d="M0 240h560v230H0z" class="fd"/><path d="M0 330h560v140H0z" fill="#000" opacity=".22"/><path d="M0 410h560v60H0z" fill="#000" opacity=".3"/><path class="fp" d="M120 240h320v34H120z"/>
<path class="fx sa w3 rd" d="M206 90l-12 34 16 26-14 34 18 30-10 26 12 34"/>
<g class="so" style="stroke-width:12"><path d="M150 274v150M410 274v150"/></g><g class="fo"><path d="M126 316h48l-24 16zM126 366h48l-24 16zM386 316h48l-24 16zM386 366h48l-24 16z"/></g>
${t(280, 316, 'They see a crack', 'fw hv', 23, 'middle')}${t(280, 376, 'You find', 'fw hv', 23, 'middle')}${t(280, 404, 'what’s under it', 'fw hv', 23, 'middle')}`, 'A house with a crack in the wall, and piers under the ground that hold it up.');

/* ---- remodeling: a floor plan ---- */
const room = (n, x, y, w, h, name) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="fw si w3"/><rect x="${x + 5}" y="${y + 5}" width="${w - 10}" height="${h - 10}" class="fa o${n}"/>${t(x + 20, y + 40, name, 'fi hv', 24)}<g class="o${n}">${t(x + 20, y + 40, name, 'fw hv', 24)}</g>`;
const plan = pick('room', 'Pick a room', ['Kitchen', 'Bath', 'Basement'], `<div class="n-frame">${svg(560, 380, `${room(1, 10, 10, 330, 220, 'Kitchen')}${room(2, 340, 10, 210, 220, 'Bath')}${room(3, 10, 230, 540, 140, 'Basement')}
<g class="fx si w1"><path d="M30 60h28v150H30zM60 182h180v28H60z"/><circle cx="44" cy="100" r="8"/><circle cx="44" cy="126" r="8"/><rect x="150" y="90" width="120" height="50"/><rect x="450" y="60" width="80" height="150" rx="30"/><rect x="362" y="160" width="46" height="50" rx="20"/><path d="M250 368V320a48 48 0 0 1 48 48"/><path d="M430 250v100M450 250v100M470 250v100M490 250v100M510 250v100"/></g>`)}</div>` +
  panels([card('Kitchen, week 3', [['Countertop', 'Chosen'], ['Backsplash', 'Reminder sent Monday'], ['Pendant lights', 'Client hasn’t picked yet', 1]]), card('Bath, week 5', [['Tile', 'Ordered, lands May 9'], ['Vanity', 'Two options sent'], ['Shower glass', 'You confirm the size', 1]]), card('Basement, week 8', [['Permit', 'Form filled in'], ['Egress window', 'Inspector’s note flagged', 1], ['Flooring', 'Samples requested']])], 'n-gap'));

/* ---- construction: paperwork by floor ---- */
const FLOORS = [['Lien waivers', 1], ['Submittals', 0], ['RFIs', 0], ['Change orders', 1], ['Daily logs', 0]];
const tower = svg(600, 480, `<g class="fx so w3"><path d="M520 470V30M548 470V30M520 30h28M520 80l28 40M548 80l-28 40M520 150l28 40M548 150l-28 40M520 220l28 40M548 220l-28 40M520 290l28 40M548 290l-28 40M520 360l28 40M548 360l-28 40M160 34h436M534 4L200 34M534 4l56 30"/><path class="sw w2" d="M230 34v46"/></g>
${FLOORS.map(([f, y], i) => `<g transform="translate(40 ${84 + i * 78})"><rect width="430" height="68" class="${y ? 'fy' : 'fw'}"/>${t(24, 43, f, 'fi hv', 28)}${t(406, 42, y ? 'needs you' : 'drafted', 'fi', 21, 'end')}</g>`).join('')}<path class="sw w3" d="M0 474h600"/>`, 'A building where each floor is a type of paperwork. Lien waivers and change orders need you. Submittals, RFIs and daily logs are drafted.');

export default {
  roofing: {
    face: 'cond', who: 'For roofing companies', h1: 'The storm hit. Every caller gets an answer.', lead: 'We set up AI that picks up, books inspections and chases estimates. Your people climb the roof and set the price.',
    colors: { ink: '#1B232C', ink2: '#4F565E', ground: '#F3F0EA', panel: '#E5DFD4', acc: '#B23C1B', accH: '#8F2E13', accS: '#F9E3DA', deep: '#1E2A37', pop: '#FFA26B', r: '4px' },
    hero: { mode: 'big', tone: 'dark', art: roofArt },
    jobs: { look: 'cut', h: 'Four jobs off your plate', p: 'Start with one. Most roofers start with the phone.', list: [['phone', 'Calls you can’t take', 'Answers, asks about the damage and books the inspection.', 'voice'], ['photo', 'Photo reports', 'Sorts roof photos by slope and drafts the captions.', 'agents'], ['loop', 'Quiet estimates', 'Follows up politely until you get a yes or a no.', 'follow'], ['star', 'Review requests', 'Asks when the final invoice is paid.', 'follow']] },
    scene: () => duo('An estimate isn’t sent and forgotten', 'Homeowners compare a few bids. The one who stays in touch is easy to remember.', svg(600, 372, `<path class="fa" d="M0 90L600 330v42H0z"/><path class="fx sw w1" opacity=".5" d="M0 130l600 240M0 170l500 200M0 210l400 160"/>${[[70, 'Day 0', 'Sent'], [215, 'Day 2', 'Any questions?'], [360, 'Day 6', 'Shingle colors'], [505, 'Day 12', 'You call', 1]].map(([x, d, w, y]) => `<g transform="translate(${x} ${90 + x * 0.4})"><circle r="13" class="${y ? 'fy' : 'fw'} si w2"/>${t(0, -50, d, 'fi hv', 25, 'middle')}${t(0, -24, w, 'fi', 21, 'middle')}</g>`).join('')}`, 'Follow-up along a roof slope: sent on day 0, a question on day 2, shingle colors on day 6, and your call on day 12.')),
    keep: { look: 'over', h: 'Still yours', list: ['Getting on the roof', 'The price and the scope', 'What you tell the insurance adjuster'] },
    found: { q: 'Who can look at hail damage on my roof this week?', h: 'Be a name it gives', p: 'We make your towns, license and roofing work clear online, so AI assistants have the right facts about you. Nobody can promise they’ll name you.' },
    faqs: [['Will callers know it’s AI?', 'Yes. It says so, and passes them to a person whenever they ask.'], ['Can it handle an insurance claim?', 'No. It collects photos and dates. You and the homeowner deal with the insurer.']],
    book: ['How many calls did the last storm cost you?', 'Tell us what happened to the phone that week.', 'Example: calling back everyone after a storm'],
  },
  hvac: {
    face: 'cond', who: 'For heating and cooling companies', h1: '96 degrees out. No call goes to voicemail.', lead: 'We set up AI that answers in the rush, books the visit and fills the slow weeks with tune-ups. Your techs do the fixing.',
    colors: { ink: '#0D2B38', ink2: '#46606B', ground: '#EEF5F6', panel: '#DCE9EC', acc: '#0B6E8A', accH: '#07566D', accS: '#D3EBF1', deep: '#0C3140', pop: '#FFB067', r: '16px' },
    hero: { mode: 'split', tone: 'tint', art: thermo },
    jobs: { look: 'tint', h: 'What we’d take off your office', list: [['phone', 'The phone in a heat wave', 'Picks up every call and books by urgency.', 'voice'], ['cal', 'Tune-up season', 'Messages members who are due and fills the calendar.', 'follow'], ['doc', 'Repair or replace quotes', 'Drafts both options from the tech’s notes.', 'agents'], ['list', 'Unit records', 'Keeps model, age and service history in one place.', 'crm']] },
    order: ['scene', 'jobs', 'keep', 'found'],
    scene: () => wide('Work for all twelve months', 'When it’s mild, AI goes looking for the visits.', bars(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i) => { const c = [190, 170, 90, 60, 80, 170, 220, 210, 100, 60, 100, 180][i], f = [0, 0, 70, 100, 80, 0, 0, 0, 70, 100, 60, 0][i]; return `<div>${f ? `<i class="ai" style="height:${f}px"></i>` : ''}<i style="height:${c}px"></i><b>${m}</b></div>`; }).join(''), 'Calls peak in winter and summer. Tune-ups booked by AI fill spring and autumn.') + '<p class="n-key"><span><i style="background:var(--ink)"></i>Calls that come to you</span><span><i class="ai"></i>Tune-ups AI books</span><span>Example year</span></p>'),
    keep: { look: 'flip', h: 'Your techs still call it', list: ['The diagnosis', 'Anything involving gas or refrigerant', 'Which jobs jump the line'] },
    found: { q: 'My AC is blowing warm air. Who can come today?', h: 'Have the facts ready before they ask', p: 'Your hours, service area and brands, stated plainly wherever AI assistants look.' },
    faqs: [['What if someone smells gas?', 'It tells them to leave the house and call the gas company or 911, then alerts you. You approve that wording before it goes live.']],
    tools: { q: 'Will it work with our booking and dispatch software?', a: 'Often, yes. On the first call we check how you book and dispatch. If there is no clean connection, we tell you before you pay for anything.' },
    cost: { q: 'What does it cost?', a: 'The first call is free. Before we start, you get the price in writing for one agreed job, such as answering and booking calls.' },
    book: ['What does your phone do in July?', 'Walk us through your busiest day last summer.', 'Example: booking no-cooling calls after 5 PM'],
  },
  plumbing: {
    face: 'cond', who: 'For plumbing companies', h1: 'Burst pipe at 2&nbsp;AM? Someone picks up.', lead: 'We set up AI that answers day and night, works out what’s urgent and books the rest. Your plumber only wakes for real emergencies.',
    colors: { ink: '#10233F', ink2: '#4B5A70', ground: '#F2F5F9', panel: '#DFE7F0', acc: '#1C5BB8', accH: '#154791', accS: '#DCE8F9', deep: '#10233F', pop: '#FFC46B', r: '10px' },
    hero: { mode: 'flip', tone: 'panel', art: pipes },
    jobs: { look: 'pair', h: 'Four leaks in your day, fixed', list: [['phone', 'Night and weekend calls', 'Answers, sorts by urgency, wakes the right person.', 'voice'], ['chat', 'Where’s my plumber?', 'Texts the customer when you’re on the way.', 'process'], ['money', 'Unpaid invoices', 'Sends friendly reminders and tells you who’s late.', 'process'], ['loop', 'Water heater follow-up', 'Checks back on quotes nobody answered.', 'follow']] },
    scene: () => duo('What the call sounds like', 'Two minutes later, the job is on your board.', `<div class="n-cells c2 one">${chat('2:07 AM', [['Caller', 'There’s water coming through the ceiling!'], ['AI assistant', 'I’ll get the plumber on call. First, do you know where your main shutoff is?', 'us'], ['Caller', 'By the water heater. OK, it’s off.'], ['Sam, on call', 'I’m 25 minutes away.', 'you']])}${card('New job', [['What', 'Leak above kitchen'], ['Water off?', 'Yes, at 2:09'], ['Access', 'Side door, one dog'], ['Price', 'Sam decides on site', 1]])}</div>`, { tone: 'deep' }),
    keep: { look: 'side', h: 'Stays with your crew', list: ['What the job costs', 'Whether it’s a repair or a replacement', 'Every hour on the tools'] },
    found: { q: 'Is there an emergency plumber open now near me?', h: 'Open at 2 AM? Say so', p: 'We put your real hours, areas and emergency policy where AI assistants can read them.' },
    faqs: [['What counts as an emergency?', 'You write the list. We build the questions around it and test them with you.'], ['Can a caller reach a person?', 'Always. They can ask at any point in the call.']],
    book: ['Who answers your phone at 2 AM?', 'If it’s you, let’s talk.', 'Example: sorting night calls'],
  },
  electricians: {
    face: 'cond', who: 'For electrical contractors', h1: 'Send the quote before you leave the driveway.', lead: 'We set up AI that turns your photos and notes into quotes, permit forms and follow-ups. You check it, sign it and do the wiring.',
    colors: { ink: '#1E2125', ink2: '#54585E', ground: '#F5F4F0', panel: '#E8E6DD', acc: '#8A5A00', accH: '#6B4500', accS: '#FBEBC4', deep: '#23272C', pop: '#FFC526', r: '6px' },
    hero: { mode: 'split', tone: 'dark', art: breaker },
    jobs: { look: 'rows', h: 'The circuits we run', p: 'Each one is separate. Switch on what you need.', list: [['doc', 'Same-day quotes', 'Panel photo and voice note in, draft quote out.', 'agents'], ['list', 'Permit paperwork', 'Fills in the city form and lists what’s missing.', 'process'], ['phone', 'Calls while you’re up a ladder', 'Answers, asks the right questions, books the visit.', 'voice'], ['bell', 'Quotes gone quiet', 'Follows up on day 2 and day 7, then stops.', 'follow']] },
    scene: () => duo('From panel photo to quote', 'Say what you see while you pack the van.', `<div class="n-two"><div class="n-raw"><small>Voice note, 4:12 PM ${EX}</small>“100 amp panel, full. She wants a car charger in the garage. Needs 200. Forty feet of run, one wall to open.”</div>${icon('pen', 40)}${card('Quote draft', [['Panel', '200 amp upgrade'], ['Charger circuit', '40 ft, garage'], ['Permit', 'City form filled in'], ['Drywall patch', 'Include it or not?', 1], ['Price', 'You set it', 1]])}</div>`, { flip: true }),
    keep: { look: 'note', h: 'A license isn’t software', list: ['Load calculations and code decisions', 'Your signature on the permit', 'Every price'] },
    order: ['scene', 'jobs', 'found', 'keep'],
    found: { q: 'Do I need a new panel for an EV charger, and who does that here?', h: 'Answer it before they call', p: 'A clear page on panels, chargers and permits gives AI assistants something true to quote.' },
    faqs: [['Does AI do load calculations?', 'No. It gathers the numbers. A licensed electrician does the calculation.'], ['Can I use it from my phone?', 'Yes. A photo and a voice note are enough to start a draft.']],
    book: ['How late do you write quotes?', 'Tell us what happens between the visit and the price.', 'Example: turning site photos into quotes'],
  },
  'foundation-repair': {
    face: 'cond', who: 'For foundation repair companies', h1: 'Small crack. Big worry. Fast answer.', lead: 'We set up AI that replies to worried homeowners, books the inspection and drafts a report they can follow. Your inspector decides what’s wrong.',
    colors: { ink: '#2B241C', ink2: '#625749', ground: '#F4EFE6', panel: '#E6DCCB', acc: '#8C4A1F', accH: '#6E3815', accS: '#F2DFCC', deep: '#3C2F23', pop: '#F0B97A', r: '2px' },
    hero: { mode: 'big', tone: 'panel', art: ground },
    jobs: { look: 'tiles', h: 'What we hold up for you', list: [['chat', 'First replies', 'Asks for photos and explains what happens next.', 'voice'], ['cal', 'Inspection booking', 'Groups visits by area, so there’s less driving.', 'process'], ['pen', 'Plain-English reports', 'Turns field notes into a draft the owner can read.', 'agents'], ['loop', 'Slow decisions', 'Stays in touch while the family thinks it over.', 'follow']] },
    scene: () => wide('Your notes. Their language.', 'Same facts, fewer phone calls asking what it means.', `<div class="n-two"><div class="n-raw"><small>Inspector’s notes ${EX}</small>NE corner 1.5" low. Stair-step crack, brick, 1/4". Doors stick, BR2. Downspout dumps at footing. Rec 4 push piers + extend DS.</div>${icon('loop', 40)}<div class="n-raw pl"><small>Draft for the homeowner</small>The back right corner of your home has sunk about an inch and a half. That’s why the bedroom door sticks. We suggest four steel supports, and moving one downspout away from the wall.</div></div>`, 'tint'),
    keep: { look: 'side', h: 'Your inspector’s call', list: ['Whether the house is safe', 'The repair and the number of piers', 'The warranty'] },
    found: { q: 'Is a stair-step crack in brick serious?', h: 'Be the calm answer', p: 'We help you publish honest answers to the questions people type at night, so AI assistants can point to you.' },
    faqs: [['Will AI tell owners their house is fine?', 'No. It never judges a crack. It books someone who can.'], ['Can it work from photos?', 'It can sort and label them for your inspector. It doesn’t diagnose.']],
    book: ['How long do worried owners wait?', 'Tell us what happens after someone sends you a photo of a crack.', 'Example: writing inspection reports'],
  },
  remodeling: {
    face: 'sans', who: 'For remodelers and design-build firms', h1: 'Keep every client sure, from sketch to last tile.', lead: 'We set up AI that tracks choices, drafts change orders and sends the Friday update. You design, build and approve.',
    colors: { ink: '#22302B', ink2: '#53635C', ground: '#F3F5F0', panel: '#E1E7DC', acc: '#2F6B52', accH: '#23533F', accS: '#DCEBE2', deep: '#22302B', pop: '#F3C98B', r: '0px' },
    hero: { mode: 'split', tone: 'light', art: plan },
    jobs: { look: 'pair', h: 'We keep the project talking', list: [['list', 'Client choices', 'Reminds people what to pick, and by when.', 'process'], ['money', 'Change orders', 'Drafts the price and the wording before anyone lifts a hammer.', 'agents'], ['chat', 'Friday updates', 'Writes the week in plain words, with photos.', 'agents'], ['find', 'First inquiries', 'Asks about budget, timing and scope before you drive out.', 'voice']] },
    order: ['scene', 'jobs', 'keep', 'found'],
    scene: () => wide('“While you’re at it…” gets a price', 'A small ask stays friendly when it’s written down the same day.', `<ol class="n-line"><li><small>Tuesday, 9:10</small><h3>The ask</h3><p>“Could we move that outlet?”</p></li><li><small>9:14</small><h3>The draft</h3><p>AI writes it up: one outlet, one patch, half a day.</p></li><li class="you"><small>9:40</small><h3>Your OK</h3><p>You set the price and send it.</p></li><li class="you"><small>12:05</small><h3>Their yes</h3><p>Signed on a phone. Then the wall opens.</p></li></ol><p class="n-key"><span>${EX}</span></p>`, 'deep'),
    keep: { look: 'over', h: 'The craft is yours', list: ['Design and taste', 'Prices and schedule promises', 'The awkward conversations'] },
    found: { q: 'How long does a kitchen remodel really take?', h: 'Buyers read for months. Be what they read', p: 'Real timelines and honest price factors from you give AI assistants something worth quoting.' },
    faqs: [['Will my clients talk to a robot?', 'Only if you want that. Most updates go out in your name after you read them.'], ['Can it price a change order?', 'It drafts from your own price list. You set the final number.']],
    book: ['Where do your projects go quiet?', 'Tell us about the last client who had to ask for news.', 'Example: chasing tile and fixture choices'],
  },
  construction: {
    face: 'cond', who: 'For general contractors and builders', h1: 'You run the site. We’ll stack the paperwork.', lead: 'We set up AI that drafts logs, RFIs and submittals and shows who’s holding things up. Your project manager reviews and sends.',
    colors: { ink: '#1C1C1A', ink2: '#575650', ground: '#F4F3EE', panel: '#E6E4DA', acc: '#94480A', accH: '#743706', accS: '#FBE5CC', deep: '#26292B', pop: '#FFB020', r: '0px' },
    hero: { mode: 'big', tone: 'dark', art: tower },
    jobs: { look: 'band', h: 'Paperwork we carry', p: 'Pick the floor that’s heaviest.', list: [['pen', 'Daily logs', 'Built from texts, photos and the weather.', 'agents'], ['doc', 'RFIs and submittals', 'Drafted, numbered and chased.', 'process'], ['money', 'Pay apps and lien waivers', 'Lists what’s missing before the deadline.', 'process'], ['find', 'Bid invitations', 'Reads the documents and pulls out the dates and scope.', 'agents']] },
    scene: () => duo('Who has the ball?', 'Every open item, how long it’s been open, and whose turn it is.', `<div class="n-trk"><p class="n-ch"><b>Open this morning</b>${EX}</p><ul>${[['RFI 014, stair rail', 70, 'Architect, 6 days'], ['Submittal 22, glazing', 40, 'Supplier, 3 days'], ['Waiver, drywall', 90, 'You, 9 days', 1], ['Change order 7', 55, 'You, 4 days', 1]].map(([a, w, c, y]) => `<li><b>${a}</b><span class="n-bar"><i class="${y ? 'you' : ''}" style="width:${w}%"></i></span><span>${c}</span></li>`).join('')}</ul></div>${key('AI is chasing them', 'Waiting for you')}`),
    keep: { look: 'over', h: 'Decided on site, by people', list: ['Safety', 'Means, methods and schedule', 'What gets signed'] },
    found: { q: 'Which general contractors near me build medical offices?', h: 'Get on the shortlist earlier', p: 'We make your project types, size range and regions easy for AI assistants to read.' },
    faqs: [['Our foremen won’t type.', 'They don’t have to. A photo or a voice message is enough.'], ['Will AI send things to the owner?', 'Only if you allow it. By default your project manager sends.']],
    book: ['Which form is three weeks behind?', 'Tell us. We’ll look at how it gets made today.', 'Example: writing daily logs'],
  },
};
