ui.page(class extends ui.Page {
  constructor(root) {
    super(root);
    this.tabs = { stg: 4 };
    Object.assign(this.state, { ba: 50 });
  }

  more(s) {
    return {
      ba: s.ba, baP: s.ba + '%', baSet: (e) => this.set({ ba: +e.target.value })
    };
  }
});
