const JOBS = [
  { h: 'Order by email, 6:42 AM', a: 'Read the email and the PDF', b: 'Matched 12 items to your stock list', c: 'Filled in the order', ask: 'One item is low. Ship the other 11 today?', ok: 'Order entered', okd: '11 items ship today and one follows. Nobody retyped a thing.' },
  { h: 'Invoice 1184, 9 days late', a: 'Checked for a payment', b: 'Checked for a dispute', c: 'Drafted a friendly reminder', ask: 'Send the reminder?', ok: 'Reminder sent', okd: 'It’s logged on the account. You didn’t have to remember.' },
  { h: 'Quote request, 7:02 AM', a: 'Read the request and four photos', b: 'Found three similar past jobs', c: 'Drafted the quote', ask: 'The draft price is $1,840. Send it?', ok: 'Quote sent, 7:20 AM', okd: 'You set the price. The customer has it before most shops open.' },
  { h: 'Phone call, 12:40 PM', a: 'Picked up while your team was at lunch', b: 'Answered two questions', c: 'Found a free slot on Thursday', ask: 'Confirm Thursday at 10 AM?', ok: 'Visit booked', okd: 'The caller got an answer, not a voicemail.' },
  { h: 'Shared inbox, 43 new', a: 'Read and sorted all 43', b: 'Sent 37 to the right person', c: 'Drafted replies to the other six', ask: 'Approve the six replies?', ok: 'Inbox clear', okd: 'Done before your first coffee. You made the call.' }
];
const DAY = [
  { x: '0%', name: 'The inbox', g1: '43 unread', g2: 'Sorted', hand: 'Someone starts the day digging through emails.', auto: 'Every email is sorted. Six replies wait for a yes.' },
  { x: '15%', name: 'The quote', g1: 'Not started', g2: 'Sent', hand: 'The request is still buried in the inbox.', auto: 'AI drafted it. A person checked it and sent it.' },
  { x: '30%', name: 'Yesterday’s orders', g1: 'Being retyped', g2: 'In the system', hand: 'Someone copies them from email, one by one.', auto: 'They were filled in overnight and approved first thing.' },
  { x: '60%', name: 'The phone', g1: 'Voicemail', g2: 'Visit booked', hand: 'The customer calls at lunch. Nobody picks up.', auto: 'The assistant answers and books the visit.' },
  { x: '95%', name: 'The customer', g1: 'Just got the quote', g2: 'Already said yes', hand: 'The quote finally goes out, at the end of the day.', auto: 'They had their answer before lunch.' }
];
const NEED = ['Retyping orders', 'Chasing unpaid invoices', 'Writing quotes', 'Answering calls', 'Sorting the shared inbox'];

ui.page(class extends ui.Page {
  constructor(root) {
    super(root);
    this.tabs = { sit: 7, day: 5 };
    Object.assign(this.state, { day: 3, job: 0, rc: [1,0,0,1,0,0], ap: 0, slip: 'waiting', ppl: 4, hrs: 6, pay: 28, playing: false });
    this.video = root.querySelector('[data-video]');
    if (this.video) {
      this.video.addEventListener('play', () => this.set({ playing: true }));
      this.video.addEventListener('pause', () => this.set({ playing: false }));
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator.connection && navigator.connection.saveData)) this.video.play().catch(() => {});
    }
  }

  more(s) {
    const job = (i) => ({ on: s.job === i, cls: s.job === i ? 'on' : '', pick: () => this.set({ job: i, slip: 'waiting' }) });
    const usd = (n) => '$' + Math.round(n).toLocaleString('en-US');
    const slide = (k) => (e) => this.set({ [k]: +e.target.value });
    const hours = s.ppl * s.hrs * 50;
    const go = (slip) => () => this.set({ slip });
    const RC = [["Sends mail in your name", "Drafts it. A person sends it."], ["Pays a fake invoice", "Asks before any payment"], ["Changes what buyers see", "Asks before it publishes"], ["Copies names and phone numbers", "Still reads it. Share less."], ["Reads contracts and pay records", "Still reads them. Share fewer folders."], ["Sees who you meet, and when", "Still sees it. Low risk alone."]];
    const rn = s.rc.filter(Boolean).length, acts = s.rc[0] || s.rc[1] || s.rc[2], R = {};
    RC.forEach((x, i) => { R['r' + i] = { on: s.rc[i] ? 'true' : 'false', cls: s.rc[i] ? (s.ap ? 'on ok' : 'on') : '', t: s.rc[i] ? x[s.ap] : 'Not connected', tap: () => this.set({ rc: s.rc.map((v, k) => k === i ? 1 - v : v) }) }; });
    return {
      ...R, apOn: s.ap ? 'true' : 'false', apTap: () => this.set({ ap: 1 - s.ap }),
      rcH: !rn ? 'Nothing connected, so nothing to steal.' : !s.ap ? 'One trick email could reach ' + rn + ' of 6 things.' : acts ? 'Now it has to ask before it sends, pays or publishes.' : 'It can only look. Share less, and it sees less.',
      job0: job(0), job1: job(1), job2: job(2), job3: job(3), job4: job(4),
      jt: { ...JOBS[s.job], j: 'j' + (s.job % 2) }, dt: DAY[s.day], dayX: DAY[s.day].x,
      talk: () => { const f = document.querySelector('[data-book-form]').elements.namedItem('need'); if (!f.value || NEED.includes(f.value)) f.value = NEED[s.job]; },
      ppl: s.ppl, hrs: s.hrs, pay: s.pay, pplT: s.ppl, hrsT: s.hrs, payT: usd(s.pay), pplSet: slide('ppl'), hrsSet: slide('hrs'), paySet: slide('pay'),
      hoursYear: hours.toLocaleString('en-US'), costYear: usd(hours * s.pay), costMonth: usd(hours * s.pay / 12), weeksYear: Math.round(hours / 40).toLocaleString('en-US'),
      waiting: s.slip === 'waiting', approved: s.slip === 'approved', sentBack: s.slip === 'back', approve: go('approved'), back: go('back'), reset: go('waiting'),
      playing: s.playing, paused: !s.playing, playLabel: s.playing ? 'Pause video' : 'Play video',
      playTap: () => { if (this.video.paused) this.video.play().catch(() => {}); else this.video.pause(); }
    };
  }
});

// The logo slider. It loops slowly, can be swiped, and stops on hover, focus or the pause button.
// Without scripts, or when the visitor asks for less motion, it stays a plain row you can scroll.
(() => {
  const view = document.querySelector('[data-logos]'), btn = document.querySelector('[data-logos-btn]');
  if (!view || !btn || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const set = view.firstElementChild, SPEED = 36;
  for (let i = 0; i < 3; i++) {
    const copy = set.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    copy.querySelectorAll('a').forEach((a) => { a.tabIndex = -1; });
    copy.querySelectorAll('img').forEach((img) => { img.alt = ''; });
    view.append(copy);
  }
  view.classList.add('run');
  btn.hidden = false;
  let off = false, hover = false, seen = false, rest = 0, last = 0, x = 0, frame = 0;
  const step = (now) => {
    const dt = Math.min(now - last, 50);
    last = now;
    if (!hover && now > rest && !view.contains(document.activeElement)) {
      // Pick up from wherever a swipe or the keyboard left the row.
      if (Math.abs(view.scrollLeft - x) > 2) x = view.scrollLeft;
      x = (x + SPEED * dt / 1000) % set.offsetWidth;
      view.scrollLeft = x;
    }
    frame = requestAnimationFrame(step);
  };
  const sync = () => {
    cancelAnimationFrame(frame);
    if (seen && !off) { last = performance.now(); frame = requestAnimationFrame(step); }
  };
  const hold = () => { rest = performance.now() + 2500; };
  view.addEventListener('pointerenter', (e) => { hover = e.pointerType === 'mouse'; });
  view.addEventListener('pointerleave', () => { hover = false; });
  for (const type of ['touchstart', 'touchmove', 'touchend', 'wheel']) view.addEventListener(type, hold, { passive: true });
  btn.addEventListener('click', () => {
    off = !off;
    btn.classList.toggle('off', off);
    btn.setAttribute('aria-label', off ? 'Play the logos' : 'Pause the logos');
    sync();
  });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }).observe(view);
})();
