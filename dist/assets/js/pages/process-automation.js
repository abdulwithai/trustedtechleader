ui.page(class extends ui.Page {
  constructor(root) {
    super(root);
    this.tabs = { tl: 2 };
    Object.assign(this.state, { ho: 6, wa: 5, mi: 60 });
  }

  more(s) {
    return {
      ho: s.ho, wa: s.wa, mi: s.mi, hoT: s.ho, waT: s.wa, miT: s.mi, hoSet: (e) => this.set({ ho: +e.target.value }), waSet: (e) => this.set({ wa: +e.target.value }), miSet: (e) => this.set({ mi: +e.target.value }),
      wT: s.ho * s.wa, wm: s.ho * s.wa * 60, dT: (() => { const d = Math.round(s.ho * s.wa / 8 * 10) / 10; return d + (d === 1 ? ' working day' : ' working days'); })(), mT: s.mi < 60 ? s.mi + ' minutes' : (() => { const h = Math.round(s.mi / 6) / 10; return h + (h === 1 ? ' hour' : ' hours'); })()
    };
  }
});
