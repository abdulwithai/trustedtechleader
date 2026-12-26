ui.page(class extends ui.Page {
  constructor(root) {
    super(root);
    this.tabs = { desk: 4, rope: 3 };
    Object.assign(this.state, { ok: [0,0,0,0] });
  }

  more(s) {
    return {
      left: s.ok.filter((x) => !x).length ? s.ok.filter((x) => !x).length + ' waiting for you' : 'all clear',
      d0w: !s.ok[0], d0x: !!s.ok[0], d0dot: s.ok[0] ? 'ok' : '', d0y: () => this.set({ ok: s.ok.map((v, k) => k === 0 ? 1 : v) }), d0n: () => this.set({ ok: s.ok.map((v, k) => k === 0 ? 0 : v) }),
      d1w: !s.ok[1], d1x: !!s.ok[1], d1dot: s.ok[1] ? 'ok' : '', d1y: () => this.set({ ok: s.ok.map((v, k) => k === 1 ? 1 : v) }), d1n: () => this.set({ ok: s.ok.map((v, k) => k === 1 ? 0 : v) }),
      d2w: !s.ok[2], d2x: !!s.ok[2], d2dot: s.ok[2] ? 'ok' : '', d2y: () => this.set({ ok: s.ok.map((v, k) => k === 2 ? 1 : v) }), d2n: () => this.set({ ok: s.ok.map((v, k) => k === 2 ? 0 : v) }),
      d3w: !s.ok[3], d3x: !!s.ok[3], d3dot: s.ok[3] ? 'ok' : '', d3y: () => this.set({ ok: s.ok.map((v, k) => k === 3 ? 1 : v) }), d3n: () => this.set({ ok: s.ok.map((v, k) => k === 3 ? 0 : v) })
    };
  }
});
