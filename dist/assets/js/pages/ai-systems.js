ui.page(class extends ui.Page {
  constructor(root) {
    super(root);
    this.tabs = { call: 4 };
    Object.assign(this.state, { open: 9, days: 5 });
  }

  more(s) {
    const from = Math.max(0, Math.min(8, 24 - s.open));
    return {
      open: s.open, days: s.days, openT: s.open + ' hours', daysT: s.days, openSet: (e) => this.set({ open: +e.target.value }), daysSet: (e) => this.set({ days: +e.target.value }),
      openT2: s.open * s.days, shutT: 168 - s.open * s.days, wkL: 'A week of 168 hours. Your team answers for ' + (s.open * s.days) + '.',
      week: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n, d) => ({ n, h: Array.from({ length: 24 }, (_, h) => ({ c: d < s.days && h >= from && h < from + s.open ? 'op' : '' })) }))
    };
  }
});
