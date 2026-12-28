// Clinics and practices. The medical limits on these pages matter: AI never advises, diagnoses or decides.
import { svg, t, times, icon, card, chat, pick, panels, duo, wide, key, EX } from './kit.mjs';

const PRIVACY = ['How do you handle patient privacy?', 'Before anything is connected, we agree in writing what AI may see and where data is kept. Bring your HIPAA questions to the first call.'];

/* ---- dental: a chart where each tooth is a slot ---- */
const arch = () => { const n = 14; return svg(620, 470, times(n, (i) => { const a = Math.PI * (1.04 + (0.92 * i) / (n - 1)) , cx = 310 + 240 * Math.cos(a) , cy = 400 + 330 * Math.sin(a), d = (a * 180) / Math.PI + 90, open = i === 5, was = i === 9, w = [52, 52, 48, 42, 40, 42, 50, 50, 42, 40, 42, 48, 52, 52][i]; return `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${d.toFixed(1)})"><path class="${open ? 'fy' : was ? 'fa' : 'fw'} sa w2" d="M${-w / 2} -28q${w / 4} -14 ${w / 2} 0q${w / 4} -14 ${w / 2} 0q6 34 -8 62q-${w / 2 - 8} 14 -${w - 16} 0q-14 -28 -8 -62z"/></g>`; }) + `${t(310, 286, 'Tomorrow, hour by hour', 'fi hv', 26, 'middle')}${t(310, 324, '1 just opened', 'fi', 23, 'middle')}${t(310, 356, '1 refilled from', 'fi', 23, 'middle')}${t(310, 384, 'the waitlist', 'fi', 23, 'middle')}`, 'A dental chart where each tooth is an hour tomorrow. One hour just opened and one was refilled from the waitlist.'); };

/* ---- orthodontics: brackets on a wire ---- */
const WIRE = [['First question', 'Answered tonight'], ['Consult', 'Booked'], ['Payment plan', 'Explained in writing'], ['Braces on', 'You do this', 1], ['Check-ups', 'Reminders sent'], ['Retainer', 'Asked after']];
const wire = `<div class="o-wire">${WIRE.map(([a, b, y]) => `<div${y ? ' class="you"' : ''}><i></i><b>${a}</b><span>${b}</span></div>`).join('')}</div>`;

/* ---- medical practice: letter trays ---- */
const trays = `<div class="m-in"><p class="n-ch"><b>This morning’s 46 messages, sorted</b>${EX}</p>${[['Chest pain, short of breath', 1, 'A nurse, at once', 1], ['Refill requests', 14, 'Prepared for the doctor', 1], ['Booking and moving visits', 19, 'Done'], ['Forms and records', 8, 'Done'], ['Billing questions', 4, 'Billing has them']].map(([a, n, w, y]) => `<div class="tr${y ? ' you' : ''}"><b class="n-big">${n}</b><span>${a}</span><small>${w}</small></div>`).join('')}</div>`;

/* ---- med spa: a treatment ring ---- */
const ring = svg(520, 520, `<circle cx="260" cy="260" r="248" class="fx sa w1"/><circle cx="260" cy="260" r="188" class="fx sa w1"/>${times(12, (i) => { const a = (i * 30 - 90) * Math.PI / 180, on = [0, 2, 10, 11].includes(i), x = 260 + 218 * Math.cos(a), y = 260 + 218 * Math.sin(a); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${on ? 27 : 20}" class="${i === 11 ? 'fy' : on ? 'fa' : 'fw'}"/>${t(x.toFixed(1), (y + 7).toFixed(1), i + 1, i === 11 ? 'fi hv' : on ? 'fw hv' : 'fi', 20, 'middle')}`; })}${t(260, 226, 'Twelve weeks', 'fi', 30, 'middle')}${t(260, 264, 'Treated, checked on,', 'fi', 21, 'middle')}${t(260, 292, 'then invited back', 'fi', 21, 'middle')}${t(260, 320, 'at the right time', 'fi', 21, 'middle')}`, 'A ring of twelve weeks. AI writes in weeks 1, 3 and 11. In week 12 the client comes back to you.');

/* ---- plastic surgery: a contour ---- */
const contour = svg(520, 560, `<g class="fx so rd">${times(9, (i) => `<path style="stroke-width:${i ? 1.2 : 3.5}" opacity="${(1 - i * 0.1).toFixed(2)}" d="M${210 + i * 26} 20C${150 + i * 26} 90 ${150 + i * 26} 150 ${168 + i * 25} 196C${160 + i * 25} 236 ${112 + i * 25} 270 ${108 + i * 25} 292C${110 + i * 25} 308 ${146 + i * 24} 304 ${148 + i * 24} 318C${148 + i * 24} 330 ${126 + i * 24} 336 ${130 + i * 24} 350C${134 + i * 24} 360 ${148 + i * 23} 358 ${146 + i * 23} 372C${146 + i * 23} 384 ${134 + i * 23} 392 ${140 + i * 22} 416C${150 + i * 22} 452 ${210 + i * 20} 444 ${238 + i * 18} 462C${256 + i * 18} 480 ${252 + i * 18} 520 ${250 + i * 18} 556"/>`)}</g>`);

/* ---- chiropractic: a spine of visits ---- */
const spine = svg(520, 560, times(12, (i) => { const x = 170 + 34 * Math.sin(i / 1.9), y = 26 + i * 44, w = 74 + i * 4, miss = i === 6, done = i < 6; return `<g transform="translate(${x.toFixed(1)} ${y})"><rect x="${-w / 2}" y="-15" width="${w}" height="30" rx="13" class="${miss ? 'fy' : done ? 'fa' : 'fw'} ${done || miss ? '' : 'sa w2'}"/><path class="sa w3 rd" d="M${w / 2 + 2} 0h22M${-w / 2 - 2} 0h-14"/></g>${[0, 3, 6, 8, 11].includes(i) ? t(300, y + 8, ['Visit 1', '', '', 'Visit 4', '', '', 'Visit 7, missed', '', 'Text sent, booked', '', '', 'Visit 12, re-exam'][i], miss ? 'fi hv' : 'fi', 23) : ''}`; }), 'A spine of twelve visits. Six are done. Visit seven was missed, so a text went out and it was rebooked.');

/* ---- healthcare: tomorrow, behind six doors ---- */
const DOORS = [['8:30', 'New patient', 'Ready'], ['9:00', 'Follow-up', 'Ready'], ['9:30', 'New patient', 'Insurance ID is a digit short', 1], ['10:15', 'Referral', 'Records not here yet', 1], ['11:00', 'Yearly check', 'Ready'], ['11:30', 'Open slot', 'Offered to 3 patients']];
const doors = `<div class="h-hall">${DOORS.map(([h, w, s, y]) => `<div class="${y ? 'you' : ''}"><b class="n-big">${h}</b><span>${w}</span><small>${s}</small><i></i></div>`).join('')}</div><p class="n-key"><span><i class="ai"></i>Ready or being handled</span><span><i class="you"></i>Front desk checks it</span><span>Example day</span></p>`;

export default {
  dental: {
    face: 'sans', who: 'For dental offices', eyebrow: 'AI Dental Receptionist & Answering', metaTitle: 'AI Receptionist for Dental Practices | TrustedTechLeader', h1: 'Fill tomorrow’s empty chair tonight.', lead: 'Our AI receptionist for dental practices answers calls, takes patient intake and texts your waitlist to refill cancellations. Your team cares for patients.',
    colors: { ink: '#0F3338', ink2: '#48656A', ground: '#F0F8F7', panel: '#DCEDEB', acc: '#086661', accH: '#054F4B', accS: '#CFEBE7', deep: '#0F3338', pop: '#8DE3D6', r: '20px' },
    hero: { mode: 'split', tone: 'tint', art: arch() },
    jobs: { look: 'tint', h: 'What we’d take from the front desk', list: [['cal', 'Last-minute gaps', 'Texts the waitlist until the chair is full.', 'process'], ['bell', 'Overdue cleanings', 'Reaches patients who slipped past six months.', 'follow'], ['shield', 'Insurance checks', 'Collects plan details before the visit.', 'agents'], ['phone', 'Calls at lunch', 'Answers, books and takes messages.', 'voice']] },
    scene: () => duo('Cancelled at 4:40. Full by 5:10.', 'Nobody at the desk had to pick up the phone.', chat('Tomorrow, 9:00 AM', [['Office assistant', 'Hi Rosa, a cleaning opened tomorrow at 9. Would you like it?', 'us'], ['Rosa', 'Yes please! Do you still take my insurance?'], ['Office assistant', 'You’re booked for 9. Our front desk will confirm your plan in the morning.', 'us'], ['Kim, front desk', 'Checked. You’re covered for the cleaning.', 'you']])),
    keep: { look: 'flip', h: 'Only your team', list: ['Looking in a mouth', 'Treatment plans', 'What a procedure costs a patient'] },
    found: { q: 'Which dentist near me takes my insurance and is open Saturday?', h: 'Three facts decide it', p: 'Plans, hours and new-patient openings. We keep them right wherever AI assistants look.' },
    faqs: [PRIVACY, ['What if a patient is in pain?', 'It never judges symptoms. It alerts your team at once and gives the emergency steps you wrote.']],
    book: ['How many chairs sat empty last week?', 'Tell us what happens when someone cancels.', 'Example: filling last-minute cancellations'],
  },
  orthodontists: {
    face: 'sans', who: 'For orthodontists', h1: 'From “how much are braces?” to braces on.', lead: 'We set up AI that answers families, books consults and keeps two years of visits on track. You plan the smile.',
    colors: { ink: '#2A1F4A', ink2: '#5E5578', ground: '#F6F3FC', panel: '#E8E1F6', acc: '#6A3FC0', accH: '#54309C', accS: '#E9E0FB', deep: '#2A1F4A', pop: '#FFC8E3', r: '26px' },
    hero: { mode: 'center', tone: 'light', art: wire },
    jobs: { look: 'tiles', h: 'Four ways we keep families moving', list: [['chat', 'Parents’ questions', 'Answers at 9 PM, when parents have time to ask.', 'voice'], ['money', 'Payment plans', 'Sends the options you offer, in plain words.', 'agents'], ['loop', 'Consults who said “maybe”', 'Checks in kindly after two weeks.', 'follow'], ['bell', 'Long treatment', 'Reminders for visits, elastics and retainers.', 'process']] },
    scene: () => wide('Two years is a long time to remember', 'AI keeps count. You see only the ones who drift.', `<div class="n-frame o-mon">${times(24, (i) => `<i class="${i === 13 ? 'you' : i < 13 ? 'ai' : ''}">${i + 1}</i>`)}</div><p class="n-key"><span><i class="ai"></i>Visit kept</span><span><i class="you"></i>Month 14: missed twice, so your team calls</span><span>${EX}</span></p>`, 'tint'),
    keep: { look: 'side', h: 'Always the orthodontist', list: ['Whether a child needs braces yet', 'Braces or aligners', 'The treatment plan'] },
    found: { q: 'Are clear aligners okay for a 12-year-old?', h: 'Parents ask AI first', p: 'Your careful answers, published under your name, give it something better to go on.' },
    faqs: [PRIVACY, ['Can it quote a price?', 'It can share the price range you publish. The real number comes after the consult.']],
    book: ['Where do families go quiet?', 'After the call? After the consult? Tell us where.', 'Example: following up after consults'],
    order: ['scene', 'jobs', 'found', 'keep'],
  },
  'medical-practices': {
    face: 'sans', who: 'For medical practices', h1: 'Give your front desk its morning back.', lead: 'We set up AI that sorts messages, books visits and prepares refill requests. Your clinicians read, decide and care.',
    colors: { ink: '#132A4A', ink2: '#4C5F7A', ground: '#F3F6FB', panel: '#E0E8F3', acc: '#2458A6', accH: '#1B4583', accS: '#DDE8F8', deep: '#132A4A', pop: '#A9CBFF', r: '8px' },
    hero: { mode: 'split', tone: 'light', art: trays },
    jobs: { look: 'rows', h: 'Off the front desk, starting Monday', list: [['sort', 'The message pile', 'Sorts by need and sends each one to the right person.', 'agents'], ['phone', 'Hold music', 'Answers booking calls, so the desk can look up.', 'voice'], ['doc', 'Refill requests', 'Gathers the details for the doctor to approve.', 'process'], ['list', 'New patient forms', 'Sends, checks and files them before the visit.', 'process']] },
    order: ['keep', 'jobs', 'scene', 'found'],
    scene: () => duo('One rule comes before all the others', 'If a message sounds urgent, AI stops sorting and gets a person.', chat('8:02 AM', [['Patient', 'I need to move Thursday. Also my chest has felt tight since last night.'], ['Office assistant', 'If this is an emergency, call 911 now. I’m getting a nurse for you.', 'us'], ['Nurse Diaz', 'Hi, this is Ana Diaz. I’m calling you right now.', 'you']]), { flip: true }),
    keep: { look: 'note', h: 'Medicine stays with people', list: ['Advice, results and diagnosis', 'Approving a refill', 'Deciding who’s seen today'] },
    found: { q: 'Is there a family doctor near me taking new patients?', h: 'Say yes where it counts', p: 'We keep your openings, plans and doctors’ names correct for AI assistants and search.' },
    faqs: [PRIVACY, ['Will it give medical advice?', 'No. Medical questions go to your staff, with the message attached.']],
    book: ['What’s in the inbox at 8 AM?', 'Tell us. Please leave out patient details.', 'Example: sorting portal messages'],
  },
  'med-spas': {
    face: 'didone', who: 'For med spas', h1: 'The right client back in the right week.', lead: 'We set up AI that answers questions, books consults and remembers who’s due. Your providers do the treatments.',
    colors: { ink: '#3A2028', ink2: '#745660', ground: '#FBF4F1', panel: '#F2E3DD', acc: '#9A4458', accH: '#7C3344', accS: '#F6E0E0', deep: '#3A2028', pop: '#F3C5B5', r: '200px' },
    hero: { mode: 'flip', tone: 'panel', art: ring },
    jobs: { look: 'rows', h: 'Quietly taken care of', list: [['chat', 'Shy questions', 'Answers what people don’t like asking out loud.', 'voice'], ['cal', 'Consults', 'Books with the right provider and sends the forms.', 'process'], ['clock', 'Coming back', 'Invites each client when their treatment is due.', 'follow'], ['star', 'After-care', 'Sends your instructions, and passes worries to a nurse.', 'process']] },
    scene: () => duo('A note, not a promotion', 'It sounds like you, because you approve the words.', `<div class="n-raw pl s-note"><small>Week 11 ${EX}</small>Hi Dana,<br><br>It’s been almost three months since you saw Nurse Lily. If you’d like to keep things as they are, the next two weeks are a good time.<br><br>Would Thursday at noon suit you?</div>`, { flip: true, tone: 'tint' }),
    keep: { look: 'flip', h: 'In your providers’ hands', list: ['Who is a good candidate', 'Dose, product and technique', 'Any reaction after treatment'] },
    found: { q: 'Which med spas here have nurse injectors?', h: 'People want to know who’s holding the needle', p: 'We make your providers and their licenses easy for AI assistants to find.' },
    faqs: [['Will it push treatments?', 'No. It answers, books and reminds. You approve the wording.'], PRIVACY],
    book: ['Who should have been back by now?', 'Tell us how you keep track today.', 'Example: reminding clients who are due'],
  },
  'plastic-surgery': {
    face: 'didone', who: 'For plastic surgeons', h1: 'Every question answered before they sit down.', lead: 'We set up AI that handles the long wait between curious and certain. Every medical question goes to you or your nurse.',
    colors: { ink: '#1F1C24', ink2: '#5D5866', ground: '#F7F5F3', panel: '#E9E4E0', acc: '#6B4A6E', accH: '#533856', accS: '#EDE3EE', deep: '#211B27', pop: '#E9C9A6', r: '0px' },
    hero: { mode: 'split', tone: 'dark', art: contour },
    jobs: { look: 'band', h: 'Between the first click and the consult', list: [['chat', 'Private questions', 'Replies about process, timing and cost ranges you publish.', 'voice'], ['doc', 'Consult preparation', 'Collects history forms and photos in the place you approve.', 'process'], ['loop', 'Months of thinking', 'Stays available without pressing.', 'follow'], ['list', 'Before and after surgery', 'Sends your checklists on the right day.', 'process']] },
    scene: () => wide('The right note on the right day', 'Your instructions, sent when they matter.', `<ol class="n-line"><li><small>14 days before</small><h3>What to stop taking</h3><p>Your list, with a reply button.</p></li><li><small>The night before</small><h3>When to stop eating</h3><p>And who’s driving them home.</p></li><li class="you"><small>The day</small><h3>Surgery</h3><p>You and your team.</p></li><li class="you"><small>Day 1</small><h3>A nurse calls</h3><p>A person, not a message.</p></li><li><small>Day 7</small><h3>Follow-up visit</h3><p>Booked and confirmed.</p></li></ol><p class="n-key"><span>Example schedule. Yours follows your own protocol.</span></p>`),
    keep: { look: 'over', h: 'Never automated', list: ['Whether surgery is a good idea', 'Risks, consent and recovery advice', 'Showing a patient’s photos'] },
    found: { q: 'How do I check if a plastic surgeon is board certified?', h: 'Make it easy to check you', p: 'Your certification, hospital privileges and training, stated clearly and linked to the source.' },
    faqs: [PRIVACY, ['Can it show what I’d look like?', 'No. We don’t build tools that promise a result.']],
    book: ['How long from inquiry to consult?', 'Tell us where people wait, or give up.', 'Example: answering first inquiries'],
    order: ['scene', 'jobs', 'keep', 'found'],
  },
  chiropractic: {
    face: 'sans', who: 'For chiropractic offices', h1: 'Keep every care plan moving.', lead: 'We set up AI that notices missed visits, rebooks them and handles the intake forms. You do the adjusting.',
    colors: { ink: '#1F3324', ink2: '#52665A', ground: '#F3F7F0', panel: '#E0EADA', acc: '#3A7040', accH: '#2B5730', accS: '#DCEDD9', deep: '#1F3324', pop: '#BFE5A6', r: '14px' },
    hero: { mode: 'split', tone: 'panel', art: spine },
    jobs: { look: 'pair', h: 'The backbone of your office', list: [['bell', 'Missed visits', 'Texts the same day and offers a new time.', 'process'], ['doc', 'Intake forms', 'Sent, filled in and checked before the first visit.', 'process'], ['shield', 'Insurance details', 'Collects the plan and flags what’s missing.', 'agents'], ['phone', 'Calls during adjustments', 'Answers while your hands are busy.', 'voice']] },
    scene: () => duo('One missed visit, caught early', 'A friendly text the same day is easier than a call next month.', chat('Wednesday, 5:20 PM', [['Office assistant', 'Hi Marcus, we missed you at 4. Everything all right?', 'us'], ['Marcus', 'Stuck at work, sorry. Friday?'], ['Office assistant', 'Friday at 7:30 or 12:15?', 'us'], ['Marcus', '12:15 works']]), { flip: true, tone: 'deep' }),
    keep: { look: 'side', h: 'In your hands', list: ['The exam and the care plan', 'When a plan should end', 'Every question about pain'] },
    found: { q: 'What happens at a first chiropractor visit?', h: 'Settle the nerves early', p: 'A plain answer from your office helps AI assistants describe you well.' },
    faqs: [PRIVACY, ['Will it nag my patients?', 'No. You set how many messages go out, and anyone can stop them.']],
    book: ['Who didn’t come back this month?', 'Tell us how you find out today.', 'Example: rebooking missed visits'],
  },
  healthcare: {
    face: 'sans', who: 'For clinics, dental offices and specialists', h1: 'Tomorrow’s patients, ready tonight.', lead: 'We set up AI that chases forms, records and reminders before the visit. Your staff check the few that need a person.',
    colors: { ink: '#0C2F33', ink2: '#466065', ground: '#F1F7F6', panel: '#DBE9E7', acc: '#0E6B73', accH: '#09535A', accS: '#D0E9E9', deep: '#0A3A40', pop: '#8BE0D4', r: '12px' },
    hero: { mode: 'wide', tone: 'dark', art: doors },
    jobs: { look: 'pair', h: 'What we handle for a healthcare team', list: [['list', 'Forms before the visit', 'Sends them, spots what’s missing, asks again.', 'process'], ['doc', 'Outside records', 'Requests them early and tracks who hasn’t answered.', 'agents'], ['loop', 'Referrals', 'Follows each one until both offices have closed it.', 'agents'], ['phone', 'Booking calls', 'Books, moves and reminds, day and night.', 'voice']] },
    scene: () => duo('No referral gets lost between two offices', 'Every open referral, how long it’s been waiting, and whose move it is.', `<div class="n-trk"><p class="n-ch"><b>Open referrals</b>${EX}</p><ul>${[['Cardiology', 15, 'Reminder drafted'], ['Imaging', 43, 'Doctor signs the form', 1], ['Physical therapy', 64, 'Text sent'], ['Dermatology', 100, 'Your staff call', 1]].map(([a, w, c, y], i) => `<li><b>${a}</b><span class="n-bar"><i class="${y ? 'you' : ''}" style="width:${w}%"></i></span><span>${[2, 6, 9, 14][i]} days. ${c}</span></li>`).join('')}</ul></div>`, { tone: 'tint' }),
    keep: { look: 'over', h: 'There’s a line, and AI stays on its side', list: ['Only clinicians give medical advice', 'Only clinicians read results to a patient', 'Only clinicians decide and sign'] },
    more: () => wide('One visit, and the paperwork around it', 'The visit itself is untouched.', `<ol class="n-line"><li><small>Days before</small><h3>Getting ready</h3><p>Forms sent, records requested, gaps spotted.</p></li><li class="you"><small>In the room</small><h3>The visit</h3><p>You, your patient, your judgment.</p></li><li><small>After</small><h3>Closing the loop</h3><p>Referral letter and insurance form drafted.</p></li><li class="you"><small>Same day</small><h3>Your signature</h3><p>You review it. Then it goes.</p></li></ol>`),
    found: { q: 'Which clinic near me can see me this week?', h: 'Clear answers for patients and assistants', p: 'Short, accurate answers with reviewer names and dates, so AI assistants quote the right information.' },
    faqs: [['Will AI talk to our patients?', 'Only if you want it to, and only about things like booking and directions. It says it’s an assistant, and passes medical questions to your staff.'], PRIVACY],
    book: ['Which form does everyone dread?', 'Tell us, and we’ll talk through how it could prepare itself.', 'Example: new patient intake forms'],
    order: ['jobs', 'scene', 'keep', 'more', 'proof', 'found'],
  },
};
