const JOBS = [
  { s: 's1', cap: 'Order by noon. It ships today.', h: 'Your video, remade', a: 'Moved the best moment to the front', b: 'Added captions', c: 'Ended on a clear next step', ask: 'Post it today at 5 PM?', ok: 'Video scheduled', okd: 'It goes out at 5 PM, with your number on it.' },
  { s: 's1', cap: 'How we pack 40 orders a day', h: 'Next week’s posts', a: 'Planned three posts around what you sell', b: 'Edited two videos from your phone clips', c: 'Wrote the captions', ask: 'Approve the week?', ok: 'Week approved', okd: 'All five go out on time. You didn’t have to open the app.' },
  { s: 's2', cap: 'Need it by Friday? Ask us.', h: 'New lead, 8:15 PM', a: 'Read the website form', b: 'Added them to your CRM', c: 'Drafted a reply', ask: 'Offer a call at 9 AM tomorrow?', ok: 'Reply sent', okd: 'They saw your video at night and heard back the same night.' },
  { s: 's2', cap: 'Call us. We pick up.', h: 'Phone call, 12:40 PM', a: 'Picked up while your team was at lunch', b: 'Answered two questions', c: 'Found a free slot on Thursday', ask: 'Confirm Thursday at 10 AM?', ok: 'Visit booked', okd: 'The caller got an answer, not a voicemail.' },
  { s: 's3', cap: 'Send a photo. Get a quote.', h: 'Quote request, 7:02 AM', a: 'Read the request and four photos', b: 'Found three similar past jobs', c: 'Drafted the quote', ask: 'The draft price is $1,840. Send it?', ok: 'Quote sent, 7:20 AM', okd: 'You set the price. The customer has it before most shops open.' }
];
const NEED = ['Remaking a video', 'Posting every week', 'Following up on leads', 'Answering calls', 'Writing quotes'];

ui.page(class extends ui.Page {
  constructor(root) {
    super(root);
    Object.assign(this.state, { job: 0, slip: 'waiting', playing: false });
    this.video = root.querySelector('[data-video]');
    if (this.video) {
      this.video.addEventListener('play', () => this.set({ playing: true }));
      this.video.addEventListener('pause', () => this.set({ playing: false }));
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator.connection && navigator.connection.saveData)) this.video.play().catch(() => {});
    }
  }

  more(s) {
    const job = (i) => ({ on: s.job === i, cls: s.job === i ? 'on' : '', pick: () => this.set({ job: i, slip: 'waiting' }) });
    const go = (slip) => () => this.set({ slip });
    return {
      job0: job(0), job1: job(1), job2: job(2), job3: job(3), job4: job(4),
      jt: { ...JOBS[s.job], j: 'j' + (s.job % 2) },
      talk: () => { const f = document.querySelector('[data-book-form]').elements.namedItem('need'); if (!f.value || NEED.includes(f.value)) f.value = NEED[s.job]; },
      waiting: s.slip === 'waiting', approved: s.slip === 'approved', sentBack: s.slip === 'back', approve: go('approved'), back: go('back'), reset: go('waiting'),
      playing: s.playing, paused: !s.playing, playLabel: s.playing ? 'Pause video' : 'Play video',
      playTap: () => { if (this.video.paused) this.video.play().catch(() => {}); else this.video.pause(); }
    };
  }
});
